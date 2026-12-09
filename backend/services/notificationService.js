// =============================================================================
// Campus Lost & Found Registry — Persistent Notification & Keyword Alert Service
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================
// - Stores persistent notifications in PostgreSQL (`notifications`).
// - Generates deterministic keyword-based alerts (no Gemini/AI matching).
// - Deduplicates alerts using `(userId, dedupeKey)` so repeated processing
//   never spams users or sends duplicate Resend emails.
// =============================================================================

import prisma from '../config/prisma.js';
import {
  sendKeywordMatchAlertEmail,
  sendFoundReporterMatchAlertEmail,
  sendNewClaimOwnerEmail,
  sendClaimApprovedEmail,
  sendClaimRejectedEmail,
} from './emailTemplates.js';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'was',
  'were',
  'are',
  'this',
  'that',
  'from',
  'into',
  'near',
  'have',
  'has',
  'had',
  'item',
  'lost',
  'found',
  'campus',
  'please',
  'help',
  'around',
  'someone',
  'very',
  'some',
]);

/**
 * Extracts normalized searchable keywords from item text fields.
 *
 * @param {string} text
 * @returns {Set<string>}
 */
export function extractKeywords(text) {
  if (!text) return new Set();
  const tokens = String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return new Set(tokens);
}

/**
 * Computes keyword overlap between a lost item and a found item.
 *
 * @param {Object} lostItem
 * @param {Object} foundItem
 * @returns {{ matchedKeywords: string[], score: number }}
 */
export function computeKeywordOverlap(lostItem, foundItem) {
  const lostTitleTokens = extractKeywords(lostItem.title);
  const foundTitleTokens = extractKeywords(foundItem.title);
  const lostAllTokens = extractKeywords(`${lostItem.title} ${lostItem.description}`);
  const foundAllTokens = extractKeywords(`${foundItem.title} ${foundItem.description}`);

  const titleOverlap = [...lostTitleTokens].filter((t) => foundTitleTokens.has(t));
  const bodyOverlap = [...lostAllTokens].filter((t) => foundAllTokens.has(t));
  const sameCategory =
    String(lostItem.category || '').toLowerCase() ===
    String(foundItem.category || '').toLowerCase();

  const isMatch =
    titleOverlap.length >= 1 ||
    bodyOverlap.length >= 2 ||
    (sameCategory && bodyOverlap.length >= 1);

  if (!isMatch) {
    return { matchedKeywords: [], score: 0 };
  }

  const score = Number(
    Math.min(1, titleOverlap.length * 0.4 + bodyOverlap.length * 0.15 + (sameCategory ? 0.15 : 0)).toFixed(2)
  );

  return {
    matchedKeywords: [...new Set([...titleOverlap, ...bodyOverlap])],
    score,
  };
}

/**
 * Creates a persistent notification once per `(userId, dedupeKey)`.
 * Returns `{ created: boolean, notification: Object|null }`.
 */
export async function createNotificationOnce({
  userId,
  type,
  title,
  message,
  itemId = null,
  matchedItemId = null,
  claimId = null,
  dedupeKey = null,
}) {
  if (dedupeKey) {
    const existing = await prisma.notification.findUnique({
      where: {
        userId_dedupeKey: {
          userId,
          dedupeKey,
        },
      },
    });
    if (existing) {
      return { created: false, notification: existing };
    }
  }

  try {
    const notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        itemId,
        matchedItemId,
        claimId,
        dedupeKey,
      },
    });
    return { created: true, notification };
  } catch (err) {
    // Handle concurrent duplicate insert cleanly
    if (err?.code === 'P2002' && dedupeKey) {
      const existing = await prisma.notification.findUnique({
        where: {
          userId_dedupeKey: {
            userId,
            dedupeKey,
          },
        },
      });
      return { created: false, notification: existing };
    }
    throw err;
  }
}

/**
 * Generates keyword-based alerts when a new lost or found item is created.
 * - Notifies and emails BOTH the matching lost-item reporter and found-item reporter.
 * - Works regardless of whether the lost or found item was created first.
 * - Deduplicates alerts via `(userId, dedupeKey)` and prevents duplicate copies
 *   if both records belong to the same user.
 *
 * @param {Object} newItem
 * @returns {Promise<Array<Object>>} Newly created notifications
 */
export async function processItemKeywordMatches(newItem) {
  if (!newItem || newItem.status !== 'Open') return [];

  const targetType = newItem.type === 'found' ? 'lost' : 'found';
  const candidates = await prisma.item.findMany({
    where: {
      type: targetType,
      status: 'Open',
      createdById: { not: newItem.createdById },
    },
    include: {
      createdBy: {
        select: { id: true, name: true, email: true },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  if (candidates.length === 0) return [];

  const newItemOwner = await prisma.profile.findUnique({
    where: { id: newItem.createdById },
    select: { id: true, name: true, email: true },
  });

  if (!newItemOwner) return [];

  const createdNotifications = [];

  for (const candidate of candidates) {
    const lostItem = newItem.type === 'lost' ? newItem : candidate;
    const foundItem = newItem.type === 'found' ? newItem : candidate;
    const lostOwner = newItem.type === 'lost' ? newItemOwner : candidate.createdBy;
    const foundOwner = newItem.type === 'found' ? newItemOwner : candidate.createdBy;

    const { matchedKeywords } = computeKeywordOverlap(lostItem, foundItem);
    if (matchedKeywords.length === 0) continue;

    const topKeywords = matchedKeywords.slice(0, 5);
    const dedupeKey = `match:${lostItem.id}:${foundItem.id}`;

    // 1. Notify and email the lost-item reporter
    if (lostOwner) {
      const { created, notification } = await createNotificationOnce({
        userId: lostOwner.id,
        type: 'keyword_match',
        title: `Possible match for "${lostItem.title}"`,
        message: `A found item "${foundItem.title}" (${foundItem.location}) matched keywords: ${topKeywords.join(', ')}.`,
        itemId: lostItem.id,
        matchedItemId: foundItem.id,
        dedupeKey,
      });

      if (created && notification) {
        createdNotifications.push(notification);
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

    // 2. Notify and email the found-item reporter (avoid duplicate delivery if same user)
    if (foundOwner && foundOwner.id !== lostOwner?.id) {
      const { created, notification } = await createNotificationOnce({
        userId: foundOwner.id,
        type: 'keyword_match',
        title: `Possible owner match for "${foundItem.title}"`,
        message: `A lost item "${lostItem.title}" (${lostItem.location}) matched keywords: ${topKeywords.join(', ')}.`,
        itemId: foundItem.id,
        matchedItemId: lostItem.id,
        dedupeKey,
      });

      if (created && notification) {
        createdNotifications.push(notification);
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

  return createdNotifications;
}

/**
 * Notifies item owner (DB + email) when a new claim is submitted.
 */
export async function notifyClaimSubmitted({ claim, item, claimant, itemOwner }) {
  const dedupeKey = `claim_submitted:${claim.id}`;
  const claimantName = claimant?.name || 'A campus member';
  const title = `New claim on "${item.title}"`;
  const message = `${claimantName} submitted a ${item.type === 'lost' ? 'found report' : 'ownership claim'} for "${item.title}".`;

  const { created } = await createNotificationOnce({
    userId: item.createdById,
    type: 'claim_submitted',
    title,
    message,
    itemId: item.id,
    claimId: claim.id,
    dedupeKey,
  });

  if (created && itemOwner?.email) {
    await sendNewClaimOwnerEmail({
      to: itemOwner.email,
      ownerName: itemOwner.name,
      claimantName,
      itemTitle: item.title,
      itemType: item.type,
      itemId: item.id,
    });
  }
}

/**
 * Notifies claimant (DB + email) when a claim is approved or rejected.
 */
export async function notifyClaimReviewed({ claim, item, claimant, status, reviewNotes }) {
  const isApproved = status === 'Approved';
  const type = isApproved ? 'claim_approved' : 'claim_rejected';
  const dedupeKey = `claim_status:${claim.id}:${status}`;
  const title = isApproved
    ? `Claim approved for "${item.title}"`
    : `Claim rejected for "${item.title}"`;
  const message = isApproved
    ? `Your claim for "${item.title}" was approved.`
    : `Your claim for "${item.title}" was rejected.${reviewNotes ? ` Reason: ${reviewNotes}` : ''}`;

  const { created } = await createNotificationOnce({
    userId: claim.claimantId,
    type,
    title,
    message,
    itemId: item.id,
    claimId: claim.id,
    dedupeKey,
  });

  if (created && claimant?.email) {
    if (isApproved) {
      await sendClaimApprovedEmail({
        to: claimant.email,
        claimantName: claimant.name,
        itemTitle: item.title,
        itemId: item.id,
        reviewNotes,
      });
    } else {
      await sendClaimRejectedEmail({
        to: claimant.email,
        claimantName: claimant.name,
        itemTitle: item.title,
        itemId: item.id,
        reviewNotes,
      });
    }
  }
}
