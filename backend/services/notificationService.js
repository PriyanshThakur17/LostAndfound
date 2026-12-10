// =============================================================================
// Campus Lost & Found Registry — Persistent In-App Notification Service
// =============================================================================
// - Stores persistent in-app notifications in PostgreSQL (`notifications`).
// - Deduplicates alerts using `(userId, dedupeKey)` so repeated processing
//   never spams users.
// - Per project policy, Resend emails are NOT sent for lost/found matches,
//   claims, chat messages, or admin actions. Supabase Auth handles auth emails.
// =============================================================================

import prisma from '../config/prisma.js';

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
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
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
  const lostAllTokens = extractKeywords(
    `${lostItem.title} ${lostItem.brand || ''} ${lostItem.model || ''} ${lostItem.color || ''} ${lostItem.distinguishingFeatures || ''} ${lostItem.description}`
  );
  const foundAllTokens = extractKeywords(
    `${foundItem.title} ${foundItem.brand || ''} ${foundItem.model || ''} ${foundItem.color || ''} ${foundItem.distinguishingFeatures || ''} ${foundItem.description}`
  );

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
    Math.min(
      1,
      titleOverlap.length * 0.4 + bodyOverlap.length * 0.15 + (sameCategory ? 0.15 : 0)
    ).toFixed(2)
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
  conversationId = null,
  dedupeKey = null,
}) {
  if (!userId) return { created: false, notification: null };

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
      if (conversationId && !existing.conversationId) {
        const updated = await prisma.notification.update({
          where: { id: existing.id },
          data: { conversationId },
        });
        return { created: false, notification: updated };
      }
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
        conversationId,
        dedupeKey,
      },
    });
    return { created: true, notification };
  } catch (err) {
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
 * Sends persistent in-app notifications (no email) to both the lost-item
 * reporter and found-item reporter for a qualifying match, linking directly to
 * the private chat conversation when available.
 */
export async function notifyMatchParties({
  lostItem,
  foundItem,
  lostOwnerId,
  foundOwnerId,
  conversationId = null,
  matchScore,
  matchTier = 'Possible match',
  reasons = [],
}) {
  if (!lostItem || !foundItem) return [];
  const dedupeKey = `match:${lostItem.id}:${foundItem.id}`;
  const reasonPreview = reasons.length > 0 ? ` Reasons: ${reasons.slice(0, 2).join('; ')}.` : '';
  const created = [];

  if (lostOwnerId) {
    const res = await createNotificationOnce({
      userId: lostOwnerId,
      type: 'ai_match',
      title: `${matchTier} (${matchScore}%) for "${lostItem.title}"`,
      message: `Found item "${foundItem.title}" (${foundItem.location}) matched (${matchScore}%).${reasonPreview}`,
      itemId: lostItem.id,
      matchedItemId: foundItem.id,
      conversationId,
      dedupeKey,
    });
    if (res.created && res.notification) created.push(res.notification);
  }

  if (foundOwnerId && foundOwnerId !== lostOwnerId) {
    const res = await createNotificationOnce({
      userId: foundOwnerId,
      type: 'ai_match',
      title: `${matchTier} (${matchScore}%) for "${foundItem.title}"`,
      message: `Lost item "${lostItem.title}" (${lostItem.location}) matched (${matchScore}%).${reasonPreview}`,
      itemId: foundItem.id,
      matchedItemId: lostItem.id,
      conversationId,
      dedupeKey,
    });
    if (res.created && res.notification) created.push(res.notification);
  }

  return created;
}

/**
 * Legacy helper retained for backward compatibility — now creates deduplicated
 * in-app notifications ONLY (no Resend email) for strong keyword overlap.
 */
export async function processItemKeywordMatches(newItem) {
  if (!newItem || !['Open', 'Active', 'Matched'].includes(newItem.status)) return [];

  const targetType = newItem.type === 'found' ? 'lost' : 'found';
  const candidates = await prisma.item.findMany({
    where: {
      type: targetType,
      status: { in: ['Open', 'Active', 'Matched'] },
      createdById: { not: newItem.createdById },
    },
    include: {
      createdBy: {
        select: { id: true, name: true },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  if (candidates.length === 0) return [];

  const createdNotifications = [];

  for (const candidate of candidates) {
    const lostItem = newItem.type === 'lost' ? newItem : candidate;
    const foundItem = newItem.type === 'found' ? newItem : candidate;
    const { matchedKeywords, score } = computeKeywordOverlap(lostItem, foundItem);
    if (matchedKeywords.length === 0 || score < 0.4) continue;

    const dedupeKey = `match:${lostItem.id}:${foundItem.id}`;
    const topKeywords = matchedKeywords.slice(0, 5);

    if (lostItem.createdById) {
      const { created, notification } = await createNotificationOnce({
        userId: lostItem.createdById,
        type: 'keyword_match',
        title: `Possible keyword match for "${lostItem.title}"`,
        message: `A found item "${foundItem.title}" (${foundItem.location}) matched keywords: ${topKeywords.join(', ')}.`,
        itemId: lostItem.id,
        matchedItemId: foundItem.id,
        dedupeKey,
      });
      if (created && notification) createdNotifications.push(notification);
    }

    if (foundItem.createdById && foundItem.createdById !== lostItem.createdById) {
      const { created, notification } = await createNotificationOnce({
        userId: foundItem.createdById,
        type: 'keyword_match',
        title: `Possible owner keyword match for "${foundItem.title}"`,
        message: `A lost item "${lostItem.title}" (${lostItem.location}) matched keywords: ${topKeywords.join(', ')}.`,
        itemId: foundItem.id,
        matchedItemId: lostItem.id,
        dedupeKey,
      });
      if (created && notification) createdNotifications.push(notification);
    }
  }

  return createdNotifications;
}

/**
 * Notifies item owner (in-app only, no email) when a new claim is submitted.
 */
export async function notifyClaimSubmitted({ claim, item, claimant }) {
  const dedupeKey = `claim_submitted:${claim.id}`;
  const claimantName = claimant?.name || 'A campus member';
  const title = `New claim on "${item.title}"`;
  const message = `${claimantName} submitted a ${item.type === 'lost' ? 'found report' : 'ownership claim'} for "${item.title}".`;

  await createNotificationOnce({
    userId: item.createdById,
    type: 'claim_submitted',
    title,
    message,
    itemId: item.id,
    claimId: claim.id,
    dedupeKey,
  });
}

/**
 * Notifies claimant (in-app only, no email) when a claim is approved or rejected.
 */
export async function notifyClaimReviewed({ claim, item, status, reviewNotes }) {
  const isApproved = status === 'Approved';
  const type = isApproved ? 'claim_approved' : 'claim_rejected';
  const dedupeKey = `claim_status:${claim.id}:${status}`;
  const title = isApproved
    ? `Claim approved for "${item.title}"`
    : `Claim rejected for "${item.title}"`;
  const message = isApproved
    ? `Your claim for "${item.title}" was approved.`
    : `Your claim for "${item.title}" was rejected.${reviewNotes ? ` Reason: ${reviewNotes}` : ''}`;

  await createNotificationOnce({
    userId: claim.claimantId,
    type,
    title,
    message,
    itemId: item.id,
    claimId: claim.id,
    dedupeKey,
  });
}

/**
 * Notifies recipient participant (in-app only) about a new private chat message.
 */
export async function notifyNewChatMessage({
  conversationId,
  recipientId,
  senderName,
  itemTitle,
  messageId,
  preview,
}) {
  if (!recipientId || !conversationId) return null;
  const snippet = String(preview || '').trim().slice(0, 80);
  const dedupeKey = messageId ? `chat_msg:${messageId}:${recipientId}` : null;

  const { notification } = await createNotificationOnce({
    userId: recipientId,
    type: 'chat_message',
    title: `New message regarding "${itemTitle || 'Matched Item'}"`,
    message: `${senderName || 'Matched Student'}: ${snippet}`,
    conversationId,
    dedupeKey,
  });

  return notification;
}

/**
 * Notifies participant (in-app only) when a private chat is initiated or resolved,
 * or an admin performs a moderation/report update.
 */
export async function notifyInAppEvent({
  userId,
  type,
  title,
  message,
  itemId = null,
  matchedItemId = null,
  claimId = null,
  conversationId = null,
  dedupeKey = null,
}) {
  if (!userId) return null;
  const { notification } = await createNotificationOnce({
    userId,
    type,
    title,
    message,
    itemId,
    matchedItemId,
    claimId,
    conversationId,
    dedupeKey,
  });
  return notification;
}
