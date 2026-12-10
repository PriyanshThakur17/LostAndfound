// =============================================================================
// Campus Lost & Found Registry — AI-Powered Lost & Found Matching Service
// =============================================================================
// Features:
// - Configurable multi-factor 0–100 similarity scoring (text, category, brand/model,
//   color, distinguishing details, visual tags, location, and date proximity).
// - Pre-filters candidates deterministically before expensive Gemini API requests.
// - Never matches an item against itself or the same reporter.
// - Classifies matches into Strong potential match (>=80), Possible match (>=60),
//   Weak match (<60), Confirmed, or Rejected.
// - Weak matches NEVER create student conversations or notifications.
// - Qualifying matches create/activate 1 private 2-party conversation and send
//   deduplicated in-app notifications to BOTH reporters (never Resend emails).
// =============================================================================

import prisma from '../config/prisma.js';
import {
  extractKeywords,
  notifyMatchParties,
} from './notificationService.js';
import { compareItemsWithGemini } from './geminiService.js';
import { ensureMatchConversation } from './chatService.js';
import { downloadItemImageBuffer } from './storageService.js';

export const DEFAULT_SCORING_WEIGHTS = {
  category: 20,
  brandModel: 15,
  color: 10,
  textAndDescription: 25,
  distinguishingAndVisual: 15,
  locationAndDate: 15,
};

const MAX_GEMINI_CANDIDATES = 8;

export function getMatchingThresholds() {
  const rawMatch = Number(process.env.AI_MATCH_THRESHOLD);
  const rawStrong = Number(process.env.AI_STRONG_MATCH_THRESHOLD);
  const rawNotify = Number(process.env.AI_MATCH_NOTIFY_THRESHOLD);

  const matchThreshold = Number.isFinite(rawMatch) ? Math.min(100, Math.max(0, rawMatch)) : 60;
  const strongMatchThreshold = Number.isFinite(rawStrong)
    ? Math.min(100, Math.max(matchThreshold, rawStrong))
    : Math.max(matchThreshold, 80);
  const notifyThreshold = Number.isFinite(rawNotify)
    ? Math.min(100, Math.max(0, rawNotify))
    : matchThreshold;

  return {
    matchThreshold,
    strongMatchThreshold,
    notifyThreshold,
  };
}

export function classifyMatchTier(
  score,
  thresholds = getMatchingThresholds()
) {
  if (score >= thresholds.strongMatchThreshold) return 'Strong potential match';
  if (score >= thresholds.matchThreshold) return 'Possible match';
  return 'Weak match';
}

function normalizeStr(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function tokenOverlap(tokensA, tokensB) {
  return [...tokensA].filter((t) => tokensB.has(t));
}

function computeDateProximityPoints(lostDate, foundDate, maxPoints = 5) {
  if (!lostDate || !foundDate) return 0;
  const t1 = new Date(lostDate).getTime();
  const t2 = new Date(foundDate).getTime();
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;

  const diffDays = Math.abs(t1 - t2) / (1000 * 60 * 60 * 24);
  if (diffDays <= 1) return maxPoints;
  if (diffDays <= 3) return Math.round(maxPoints * 0.8);
  if (diffDays <= 7) return Math.round(maxPoints * 0.5);
  if (diffDays <= 14) return 1;
  return 0;
}

/**
 * Computes a documented, configurable 0–100 deterministic similarity score
 * with detailed breakdown and human-readable reasons.
 */
export function computeDeterministicMatchScore(lostItem, foundItem, metadata = {}) {
  const weights = {
    ...DEFAULT_SCORING_WEIGHTS,
    ...(metadata.weights || {}),
  };
  const reasons = [];
  const breakdown = {
    category: 0,
    brandModel: 0,
    color: 0,
    textAndDescription: 0,
    distinguishingAndVisual: 0,
    locationAndDate: 0,
  };

  // 1. Category agreement
  const lostCat = normalizeStr(lostItem.category);
  const foundCat = normalizeStr(foundItem.category);
  const sameCategory = Boolean(lostCat && foundCat && lostCat === foundCat);
  if (sameCategory) {
    breakdown.category = weights.category;
    reasons.push('Same item category');
  }

  // 2. Brand & Model agreement (check explicit brand/model fields + text tokens)
  const lostBrandText = normalizeStr(`${lostItem.brand || ''} ${lostItem.model || ''}`);
  const foundBrandText = normalizeStr(`${foundItem.brand || ''} ${foundItem.model || ''}`);
  const hasExplicitBrandModel = Boolean(lostBrandText && foundBrandText);
  const explicitBrandMatch =
    normalizeStr(lostItem.brand) &&
    normalizeStr(foundItem.brand) &&
    normalizeStr(lostItem.brand) === normalizeStr(foundItem.brand);
  const explicitModelMatch =
    normalizeStr(lostItem.model) &&
    normalizeStr(foundItem.model) &&
    (normalizeStr(lostItem.model) === normalizeStr(foundItem.model) ||
      normalizeStr(lostItem.model).includes(normalizeStr(foundItem.model)) ||
      normalizeStr(foundItem.model).includes(normalizeStr(lostItem.model)));

  if (explicitBrandMatch && explicitModelMatch) {
    breakdown.brandModel = weights.brandModel;
    reasons.push('Same brand and model');
  } else if (explicitBrandMatch) {
    breakdown.brandModel = Math.round(weights.brandModel * 0.75);
    reasons.push('Same brand');
  } else if (hasExplicitBrandModel) {
    const bmOverlap = tokenOverlap(extractKeywords(lostBrandText), extractKeywords(foundBrandText));
    if (bmOverlap.length > 0) {
      breakdown.brandModel = Math.min(weights.brandModel, bmOverlap.length * 6);
      reasons.push('Matching brand/model details');
    }
  }

  // 3. Color agreement (explicit color field OR recognized color tokens in title/description)
  const COLOR_WORDS = new Set([
    'black', 'white', 'blue', 'red', 'green', 'silver', 'grey', 'gray',
    'gold', 'yellow', 'orange', 'pink', 'purple', 'brown', 'beige', 'navy',
  ]);
  const lostColorSet = new Set([
    ...extractKeywords(lostItem.color || ''),
    ...[...extractKeywords(`${lostItem.title || ''} ${lostItem.description || ''}`)].filter((w) =>
      COLOR_WORDS.has(w)
    ),
  ]);
  const foundColorSet = new Set([
    ...extractKeywords(foundItem.color || ''),
    ...[...extractKeywords(`${foundItem.title || ''} ${foundItem.description || ''}`)].filter((w) =>
      COLOR_WORDS.has(w)
    ),
  ]);
  const colorMatch = tokenOverlap(lostColorSet, foundColorSet);
  if (colorMatch.length > 0) {
    breakdown.color = weights.color;
    reasons.push('Matching color');
  }

  // 4. Text, title & description similarity
  const lostTitleTokens = extractKeywords(lostItem.title);
  const foundTitleTokens = extractKeywords(foundItem.title);
  const titleOverlap = tokenOverlap(lostTitleTokens, foundTitleTokens);

  const lostDescTokens = extractKeywords(`${lostItem.title} ${lostItem.description || ''}`);
  const foundDescTokens = extractKeywords(`${foundItem.title} ${foundItem.description || ''}`);
  const descOverlap = tokenOverlap(lostDescTokens, foundDescTokens);

  // Dynamically allocate unused optional-metadata ceiling when items only have basic fields
  const textCeiling =
    weights.textAndDescription +
    (!hasExplicitBrandModel ? weights.brandModel : 0) +
    (!lostItem.distinguishingFeatures && !foundItem.distinguishingFeatures && !lostItem.aiTags && !foundItem.aiTags ? 10 : 0);

  if (titleOverlap.length > 0 || descOverlap.length > 0) {
    const titleRatio =
      titleOverlap.length / Math.max(1, Math.min(lostTitleTokens.size, foundTitleTokens.size));
    const descRatio =
      descOverlap.length / Math.max(1, Math.min(lostDescTokens.size, foundDescTokens.size));
    const textPoints = Math.min(
      textCeiling,
      Math.round(
        titleRatio * (textCeiling * 0.5) +
          descRatio * (textCeiling * 0.5) +
          (descOverlap.length >= 2 ? 4 : 0)
      )
    );
    breakdown.textAndDescription = textPoints;
    if (textPoints >= 10) {
      reasons.push('Similar item description and title');
    }
  }

  // 5. Distinguishing characteristics & AI visual tags/summary
  const lostVisualTags = [
    ...(Array.isArray(lostItem.aiTags) ? lostItem.aiTags : []),
    ...(Array.isArray(metadata.lostTags) ? metadata.lostTags : []),
  ].join(' ');
  const foundVisualTags = [
    ...(Array.isArray(foundItem.aiTags) ? foundItem.aiTags : []),
    ...(Array.isArray(metadata.foundTags) ? metadata.foundTags : []),
  ].join(' ');

  const lostDistTokens = extractKeywords(
    `${lostItem.distinguishingFeatures || ''} ${lostItem.aiSummary || ''} ${lostVisualTags}`
  );
  const foundDistTokens = extractKeywords(
    `${foundItem.distinguishingFeatures || ''} ${foundItem.aiSummary || ''} ${foundVisualTags}`
  );
  const distOverlap = tokenOverlap(lostDistTokens, foundDistTokens);

  // Also allow cross-matching distinguishing features with item descriptions
  const crossDistOverlap = tokenOverlap(
    extractKeywords(`${lostItem.distinguishingFeatures || ''} ${lostVisualTags} ${lostItem.description || ''}`),
    extractKeywords(`${foundItem.distinguishingFeatures || ''} ${foundVisualTags} ${foundItem.description || ''}`)
  );

  if (distOverlap.length > 0) {
    breakdown.distinguishingAndVisual = Math.min(
      weights.distinguishingAndVisual,
      5 + distOverlap.length * 4
    );
    reasons.push('Similar distinguishing details and image features');
  } else if (crossDistOverlap.length >= 3 && (lostDistTokens.size > 0 || foundDistTokens.size > 0)) {
    breakdown.distinguishingAndVisual = Math.min(weights.distinguishingAndVisual, 6);
    reasons.push('Matching visual characteristics');
  }

  // 6. Location & date supporting signals
  const lostLoc = normalizeStr(lostItem.location);
  const foundLoc = normalizeStr(foundItem.location);
  let locPoints = 0;
  if (lostLoc && foundLoc) {
    if (lostLoc === foundLoc) {
      locPoints = Math.round(weights.locationAndDate * 0.67);
      reasons.push('Same campus location');
    } else if (lostLoc.includes(foundLoc) || foundLoc.includes(lostLoc)) {
      locPoints = Math.round(weights.locationAndDate * 0.4);
      reasons.push('Nearby campus location');
    }
  }
  const datePoints = computeDateProximityPoints(
    lostItem.date,
    foundItem.date,
    Math.round(weights.locationAndDate * 0.33)
  );
  if (datePoints >= 4) {
    reasons.push('Reported around the same time');
  }
  breakdown.locationAndDate = Math.min(weights.locationAndDate, locPoints + datePoints);

  let rawScore = Object.values(breakdown).reduce((sum, val) => sum + val, 0);

  // Guard against false positives when category differs and core text overlap is weak
  if (!sameCategory && rawScore > 55 && titleOverlap.length < 2 && descOverlap.length < 3) {
    rawScore = 45;
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(rawScore)));
  const matchedKeywords = [
    ...new Set([...titleOverlap, ...descOverlap, ...distOverlap, ...colorMatch]),
  ];

  const thresholds = getMatchingThresholds();
  return {
    matchScore: clampedScore,
    matchTier: classifyMatchTier(clampedScore, thresholds),
    reasons: reasons.length > 0 ? reasons : ['Low text and category similarity'],
    scoreBreakdown: {
      ...breakdown,
      deterministicTotal: clampedScore,
      weights,
    },
    matchedKeywords,
  };
}

/**
 * Scores a lost/found item pair, enforcing self-match prevention and optional
 * Gemini semantic + visual comparison.
 */
export async function scoreItemPair(lostItem, foundItem, options = {}) {
  const thresholds = getMatchingThresholds();
  const threshold = options.threshold ?? thresholds.matchThreshold;

  if (!lostItem || !foundItem) {
    return {
      matchScore: 0,
      matchTier: 'Weak match',
      matchStatus: 'no_match',
      reasons: ['Missing item data'],
      scoreBreakdown: null,
      matchedKeywords: [],
    };
  }

  if (lostItem.id && foundItem.id && lostItem.id === foundItem.id) {
    return {
      matchScore: 0,
      matchTier: 'Weak match',
      matchStatus: 'no_match',
      reasons: ['Cannot match an item against itself'],
      scoreBreakdown: null,
      matchedKeywords: [],
    };
  }

  if (lostItem.createdById && foundItem.createdById && lostItem.createdById === foundItem.createdById) {
    return {
      matchScore: 0,
      matchTier: 'Weak match',
      matchStatus: 'no_match',
      reasons: ['Items belong to the same user'],
      scoreBreakdown: null,
      matchedKeywords: [],
    };
  }

  const deterministic = options.precomputedDeterministic || computeDeterministicMatchScore(lostItem, foundItem, options);
  let finalScore = deterministic.matchScore;
  const reasons = [...deterministic.reasons];
  const scoreBreakdown = { ...deterministic.scoreBreakdown };

  if (options.useGemini !== false) {
    let lostImageBuffer = options.lostImageBuffer || null;
    let foundImageBuffer = options.foundImageBuffer || null;

    if (options.includeImages && !lostImageBuffer && lostItem.imagePath) {
      lostImageBuffer = await downloadItemImageBuffer(lostItem.imagePath);
    }
    if (options.includeImages && !foundImageBuffer && foundItem.imagePath) {
      foundImageBuffer = await downloadItemImageBuffer(foundItem.imagePath);
    }

    const aiResult = await compareItemsWithGemini(lostItem, foundItem, {
      client: options.geminiClient,
      lostImageBuffer,
      foundImageBuffer,
    });

    if (aiResult) {
      scoreBreakdown.aiSemanticScore = aiResult.matchScore;
      if (aiResult.imageSimilarityScore !== undefined) {
        scoreBreakdown.imageSimilarityScore = aiResult.imageSimilarityScore;
      }
      finalScore = Math.round(deterministic.matchScore * 0.45 + aiResult.matchScore * 0.55);
      for (const r of aiResult.reasons) {
        if (!reasons.includes(r)) reasons.push(r);
      }
    }
  }

  finalScore = Math.min(100, Math.max(0, finalScore));
  const matchTier = classifyMatchTier(finalScore, {
    ...thresholds,
    matchThreshold: threshold,
  });
  const matchStatus = finalScore >= threshold ? 'potential_match' : 'low_confidence';

  return {
    matchScore: finalScore,
    matchTier,
    matchStatus,
    reasons: reasons.slice(0, 6),
    scoreBreakdown,
    matchedKeywords: deterministic.matchedKeywords,
  };
}

/**
 * Finds eligible opposite-type Open/Active/Matched items for `sourceItem`,
 * pre-filters candidates before Gemini calls, persists `LostFoundMatch` records
 * (never creating duplicates or auto-confirming), activates 1 private conversation
 * per qualifying match (>= matchThreshold), and notifies BOTH reporters in-app.
 *
 * Weak matches (< matchThreshold) NEVER create student conversations or notifications.
 */
export async function findAndSaveMatchesForItem(sourceItem, options = {}) {
  const eligibleStatuses = ['Open', 'Active', 'Matched'];
  if (!sourceItem || !eligibleStatuses.includes(sourceItem.status)) return [];

  const thresholds = getMatchingThresholds();
  const threshold = options.threshold ?? thresholds.matchThreshold;
  const targetType = sourceItem.type === 'found' ? 'lost' : 'found';

  const candidates = await prisma.item.findMany({
    where: {
      type: targetType,
      status: { in: eligibleStatuses },
      id: { not: sourceItem.id },
      createdById: { not: sourceItem.createdById },
    },
    include: {
      createdBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 60,
  });

  if (candidates.length === 0) return [];

  const existingMatches = await prisma.lostFoundMatch.findMany({
    where:
      sourceItem.type === 'lost'
        ? { lostItemId: sourceItem.id }
        : { foundItemId: sourceItem.id },
    select: { id: true, lostItemId: true, foundItemId: true, matchStatus: true },
  });

  const existingMap = new Map(
    existingMatches.map((m) => [`${m.lostItemId}:${m.foundItemId}`, m])
  );

  // Stage 1: Deterministic pre-filtering & ranking
  const prefiltered = [];
  for (const candidate of candidates) {
    const lostItem = sourceItem.type === 'lost' ? sourceItem : candidate;
    const foundItem = sourceItem.type === 'found' ? sourceItem : candidate;
    const pairKey = `${lostItem.id}:${foundItem.id}`;
    const existing = existingMap.get(pairKey);

    if (options.skipExisting !== false && existing) {
      continue;
    }
    if (existing?.matchStatus === 'Dismissed') {
      continue;
    }

    const det = computeDeterministicMatchScore(lostItem, foundItem, {
      lostTags: options.lostTags,
      foundTags: options.foundTags,
    });

    const sameCategory =
      normalizeStr(lostItem.category) &&
      normalizeStr(lostItem.category) === normalizeStr(foundItem.category);

    // Pre-filter before Gemini: require at least category alignment or keyword/token overlap
    if (det.matchScore < 20 && !sameCategory && det.matchedKeywords.length === 0) {
      continue;
    }

    prefiltered.push({
      candidate,
      lostItem,
      foundItem,
      existing,
      deterministic: det,
    });
  }

  prefiltered.sort((a, b) => b.deterministic.matchScore - a.deterministic.matchScore);

  const savedMatches = [];
  let geminiCallsUsed = 0;

  // Stage 2: Score ranked candidates, limit expensive Gemini API calls to top candidates
  for (const entry of prefiltered) {
    const { candidate, lostItem, foundItem, existing, deterministic } = entry;
    const allowGeminiForCandidate =
      options.useGemini !== false && geminiCallsUsed < MAX_GEMINI_CANDIDATES;

    if (allowGeminiForCandidate && (process.env.GEMINI_API_KEY || options.geminiClient)) {
      geminiCallsUsed += 1;
    }

    const scored = await scoreItemPair(lostItem, foundItem, {
      threshold,
      useGemini: allowGeminiForCandidate ? options.useGemini : false,
      geminiClient: options.geminiClient,
      includeImages: Boolean(options.includeImages),
      precomputedDeterministic: deterministic,
      lostTags: options.lostTags,
      foundTags: options.foundTags,
    });

    const isQualifying = scored.matchScore >= threshold;

    // Weak matches do not create conversations or notifications, and are not saved
    // unless an existing match record already needs updating
    if (!isQualifying && !existing) {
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
        matchTier: scored.matchTier,
        reasons: scored.reasons,
        scoreBreakdown: scored.scoreBreakdown,
      },
      create: {
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        matchScore: scored.matchScore,
        matchTier: scored.matchTier,
        reasons: scored.reasons,
        scoreBreakdown: scored.scoreBreakdown,
        matchStatus: 'Pending',
      },
    });

    let conversationId = null;

    if (isQualifying && saved.matchStatus !== 'Dismissed') {
      const lostOwnerId = lostItem.createdById || (sourceItem.type === 'lost' ? sourceItem.createdById : candidate.createdBy?.id);
      const foundOwnerId = foundItem.createdById || (sourceItem.type === 'found' ? sourceItem.createdById : candidate.createdBy?.id);

      const { conversation } = await ensureMatchConversation({
        match: saved,
        lostItem,
        foundItem,
        lostOwnerId,
        foundOwnerId,
        matchTier: scored.matchTier,
      });

      conversationId = conversation?.id || null;

      await notifyMatchParties({
        lostItem,
        foundItem,
        lostOwnerId,
        foundOwnerId,
        conversationId,
        matchScore: scored.matchScore,
        matchTier: scored.matchTier,
        reasons: scored.reasons,
      });
    }

    savedMatches.push({
      ...saved,
      conversationId,
      reasons: scored.reasons,
      scoreBreakdown: scored.scoreBreakdown,
    });
  }

  return savedMatches;
}
