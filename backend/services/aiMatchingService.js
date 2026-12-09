// =============================================================================
// Campus Lost & Found Registry — AI-Powered Lost & Found Matching Service
// =============================================================================
// Enhances Member 2's deterministic keyword matching with multi-factor scoring,
// optional Gemini semantic comparison, persistent `LostFoundMatch` storage,
// and deduplicated two-party notifications.
// =============================================================================

import prisma from '../config/prisma.js';
import {
  extractKeywords,
  createNotificationOnce,
} from './notificationService.js';
import {
  sendKeywordMatchAlertEmail,
  sendFoundReporterMatchAlertEmail,
} from './emailTemplates.js';
import { compareItemsWithGemini } from './geminiService.js';

export function getMatchingThresholds() {
  const matchThreshold = Number(process.env.AI_MATCH_THRESHOLD);
  const notifyThreshold = Number(process.env.AI_MATCH_NOTIFY_THRESHOLD);
  return {
    matchThreshold: Number.isFinite(matchThreshold) ? Math.min(100, Math.max(0, matchThreshold)) : 65,
    notifyThreshold: Number.isFinite(notifyThreshold) ? Math.min(100, Math.max(0, notifyThreshold)) : 75,
  };
}

/**
 * Computes a deterministic 0–100 similarity score between a lost item and a found item,
 * considering category, title, description, visual tags, and location.
 *
 * @param {Object} lostItem
 * @param {Object} foundItem
 * @param {Object} [metadata]
 * @param {string[]} [metadata.lostTags]
 * @param {string[]} [metadata.foundTags]
 * @returns {{ matchScore: number, reasons: string[], matchedKeywords: string[] }}
 */
export function computeDeterministicMatchScore(lostItem, foundItem, metadata = {}) {
  const reasons = [];
  let score = 0;

  const lostCat = String(lostItem.category || '').trim().toLowerCase();
  const foundCat = String(foundItem.category || '').trim().toLowerCase();
  const sameCategory = Boolean(lostCat && foundCat && lostCat === foundCat);

  if (sameCategory) {
    score += 30;
    reasons.push('Same item category');
  }

  const lostTitleTokens = extractKeywords(lostItem.title);
  const foundTitleTokens = extractKeywords(foundItem.title);
  const titleOverlap = [...lostTitleTokens].filter((t) => foundTitleTokens.has(t));

  if (titleOverlap.length > 0) {
    const titleRatio =
      titleOverlap.length / Math.max(1, Math.min(lostTitleTokens.size, foundTitleTokens.size));
    const titlePoints = Math.min(35, Math.round(15 + titleRatio * 20));
    score += titlePoints;
    reasons.push('Similar item titles');
  }

  const lostTags = Array.isArray(metadata.lostTags) ? metadata.lostTags.join(' ') : '';
  const foundTags = Array.isArray(metadata.foundTags) ? metadata.foundTags.join(' ') : '';

  const lostBodyTokens = extractKeywords(`${lostItem.title} ${lostItem.description} ${lostTags}`);
  const foundBodyTokens = extractKeywords(`${foundItem.title} ${foundItem.description} ${foundTags}`);
  const bodyOverlap = [...lostBodyTokens].filter((t) => foundBodyTokens.has(t));

  if (bodyOverlap.length > 0) {
    const bodyPoints = Math.min(25, bodyOverlap.length * 6);
    score += bodyPoints;
    reasons.push('Matching visual keywords and description');
  }

  const lostLoc = String(lostItem.location || '').trim().toLowerCase();
  const foundLoc = String(foundItem.location || '').trim().toLowerCase();
  if (lostLoc && foundLoc && lostLoc === foundLoc) {
    score += 10;
    reasons.push('Same campus location');
  }

  // Different categories with weak text overlap should not produce false positives
  if (!sameCategory && score > 55 && titleOverlap.length < 2 && bodyOverlap.length < 3) {
    score = 45;
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(score)));
  const matchedKeywords = [...new Set([...titleOverlap, ...bodyOverlap])];

  return {
    matchScore: clampedScore,
    reasons: reasons.length > 0 ? reasons : ['Low text and category similarity'],
    matchedKeywords,
  };
}

/**
 * Scores a lost/found item pair, enforcing self-match prevention and optional
 * Gemini semantic comparison.
 *
 * @param {Object} lostItem
 * @param {Object} foundItem
 * @param {Object} [options]
 * @returns {Promise<{ matchScore: number, matchStatus: string, reasons: string[], matchedKeywords: string[] }>}
 */
export async function scoreItemPair(lostItem, foundItem, options = {}) {
  const { matchThreshold } = getMatchingThresholds();
  const threshold = options.threshold ?? matchThreshold;

  if (!lostItem || !foundItem) {
    return {
      matchScore: 0,
      matchStatus: 'no_match',
      reasons: ['Missing item data'],
      matchedKeywords: [],
    };
  }

  if (lostItem.id && foundItem.id && lostItem.id === foundItem.id) {
    return {
      matchScore: 0,
      matchStatus: 'no_match',
      reasons: ['Cannot match an item against itself'],
      matchedKeywords: [],
    };
  }

  if (lostItem.createdById && foundItem.createdById && lostItem.createdById === foundItem.createdById) {
    return {
      matchScore: 0,
      matchStatus: 'no_match',
      reasons: ['Items belong to the same user'],
      matchedKeywords: [],
    };
  }

  const deterministic = computeDeterministicMatchScore(lostItem, foundItem, options);
  let finalScore = deterministic.matchScore;
  const reasons = [...deterministic.reasons];

  if (options.useGemini !== false) {
    const aiResult = await compareItemsWithGemini(lostItem, foundItem, {
      client: options.geminiClient,
    });
    if (aiResult) {
      finalScore = Math.round(deterministic.matchScore * 0.4 + aiResult.matchScore * 0.6);
      for (const r of aiResult.reasons) {
        if (!reasons.includes(r)) reasons.push(r);
      }
    }
  }

  const matchStatus = finalScore >= threshold ? 'potential_match' : 'low_confidence';

  return {
    matchScore: Math.min(100, Math.max(0, finalScore)),
    matchStatus,
    reasons: reasons.slice(0, 6),
    matchedKeywords: deterministic.matchedKeywords,
  };
}

/**
 * Finds eligible opposite-type Open items for `sourceItem`, computes AI/keyword
 * match scores, persists new `LostFoundMatch` records (avoiding duplicates), and
 * dispatches deduplicated notifications + emails when above `notifyThreshold`.
 *
 * @param {Object} sourceItem
 * @param {Object} [options]
 * @returns {Promise<Array<Object>>}
 */
export async function findAndSaveMatchesForItem(sourceItem, options = {}) {
  if (!sourceItem || sourceItem.status !== 'Open') return [];

  const { matchThreshold, notifyThreshold } = getMatchingThresholds();
  const threshold = options.threshold ?? matchThreshold;
  const alertThreshold = options.notifyThreshold ?? notifyThreshold;
  const targetType = sourceItem.type === 'found' ? 'lost' : 'found';

  const candidates = await prisma.item.findMany({
    where: {
      type: targetType,
      status: 'Open',
      id: { not: sourceItem.id },
      createdById: { not: sourceItem.createdById },
    },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  if (candidates.length === 0) return [];

  const sourceOwner = await prisma.profile.findUnique({
    where: { id: sourceItem.createdById },
    select: { id: true, name: true, email: true },
  });

  // Fetch existing matches for this item to skip redundant pair processing
  const existingMatches = await prisma.lostFoundMatch.findMany({
    where:
      sourceItem.type === 'lost'
        ? { lostItemId: sourceItem.id }
        : { foundItemId: sourceItem.id },
    select: { lostItemId: true, foundItemId: true },
  });

  const existingPairKeys = new Set(
    existingMatches.map((m) => `${m.lostItemId}:${m.foundItemId}`)
  );

  const savedMatches = [];

  for (const candidate of candidates) {
    const lostItem = sourceItem.type === 'lost' ? sourceItem : candidate;
    const foundItem = sourceItem.type === 'found' ? sourceItem : candidate;
    const pairKey = `${lostItem.id}:${foundItem.id}`;

    if (options.skipExisting !== false && existingPairKeys.has(pairKey)) {
      continue;
    }

    const scored = await scoreItemPair(lostItem, foundItem, {
      threshold,
      useGemini: options.useGemini,
      geminiClient: options.geminiClient,
      lostTags: options.lostTags,
      foundTags: options.foundTags,
    });

    if (scored.matchScore < threshold) {
      continue;
    }

    const saved = await prisma.lostFoundMatch.upsert({
      where: {
        lostItemId_foundItemId: {
          lostItemId: lostItem.id,
          foundItemId: foundItem.id,
        },
      },
      update: {
        matchScore: scored.matchScore,
      },
      create: {
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        matchScore: scored.matchScore,
        matchStatus: 'Pending',
      },
    });

    savedMatches.push({
      ...saved,
      reasons: scored.reasons,
    });

    if (scored.matchScore >= alertThreshold) {
      const lostOwner = sourceItem.type === 'lost' ? sourceOwner : candidate.createdBy;
      const foundOwner = sourceItem.type === 'found' ? sourceOwner : candidate.createdBy;
      const dedupeKey = `match:${lostItem.id}:${foundItem.id}`;
      const topKeywords =
        scored.matchedKeywords.length > 0
          ? scored.matchedKeywords.slice(0, 5)
          : [lostItem.category];

      if (lostOwner) {
        const { created } = await createNotificationOnce({
          userId: lostOwner.id,
          type: 'ai_match',
          title: `AI match (${scored.matchScore}%) for "${lostItem.title}"`,
          message: `A found item "${foundItem.title}" (${foundItem.location}) scored ${scored.matchScore}% match.`,
          itemId: lostItem.id,
          matchedItemId: foundItem.id,
          dedupeKey,
        });

        if (created && lostOwner.email && process.env.NODE_ENV !== 'test') {
          await sendKeywordMatchAlertEmail({
            to: lostOwner.email,
            ownerName: lostOwner.name,
            lostItemTitle: lostItem.title,
            foundItemTitle: foundItem.title,
            foundLocation: foundItem.location,
            foundItemId: foundItem.id,
            matchedKeywords: topKeywords,
          });
        }
      }

      if (foundOwner && foundOwner.id !== lostOwner?.id) {
        const { created } = await createNotificationOnce({
          userId: foundOwner.id,
          type: 'ai_match',
          title: `AI owner match (${scored.matchScore}%) for "${foundItem.title}"`,
          message: `A lost item "${lostItem.title}" (${lostItem.location}) scored ${scored.matchScore}% match.`,
          itemId: foundItem.id,
          matchedItemId: lostItem.id,
          dedupeKey,
        });

        if (created && foundOwner.email && process.env.NODE_ENV !== 'test') {
          await sendFoundReporterMatchAlertEmail({
            to: foundOwner.email,
            finderName: foundOwner.name,
            lostItemTitle: lostItem.title,
            lostLocation: lostItem.location,
            foundItemTitle: foundItem.title,
            lostItemId: lostItem.id,
            matchedKeywords: topKeywords,
          });
        }
      }
    }
  }

  return savedMatches;
}
