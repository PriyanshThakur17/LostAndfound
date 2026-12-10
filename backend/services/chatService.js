// =============================================================================
// Campus Lost & Found Registry — Private Match Chat Service
// =============================================================================
// Enforces privacy and security:
// - Strictly 1 conversation per qualifying LostFoundMatch.
// - Strictly 2 participants (lost reporter + found reporter).
// - Never exposes peer email, phone numbers, or unnecessary raw UUIDs.
// =============================================================================

import prisma from '../config/prisma.js';

/**
 * Formats a privacy-safe display name from profile info.
 * Never returns email addresses or internal metadata.
 */
export function toSafeDisplayName(profile, fallbackLabel = 'Campus Student') {
  const raw = String(profile?.name || '').trim();
  if (!raw || raw.includes('@')) return fallbackLabel;
  return raw;
}

/**
 * Creates or activates the single private conversation for a qualifying match.
 * Only adds the lost-item reporter and found-item reporter as participants.
 * Never duplicates conversations for the same matchId.
 */
export async function ensureMatchConversation({
  match,
  lostItem,
  foundItem,
  lostOwnerId,
  foundOwnerId,
  matchTier = 'Possible match',
}) {
  if (
    !match?.id ||
    !lostOwnerId ||
    !foundOwnerId ||
    lostOwnerId === foundOwnerId ||
    !prisma.conversation ||
    typeof prisma.conversation.findUnique !== 'function'
  ) {
    return { conversation: null, created: false };
  }

  const snapshot = {
    lostItemId: lostItem?.id || match.lostItemId,
    lostTitle: lostItem?.title || 'Lost Item',
    lostCategory: lostItem?.category || null,
    lostLocation: lostItem?.location || null,
    foundItemId: foundItem?.id || match.foundItemId,
    foundTitle: foundItem?.title || 'Found Item',
    foundCategory: foundItem?.category || null,
    foundLocation: foundItem?.location || null,
    matchScore: match.matchScore,
    matchTier,
  };

  const existing = await prisma.conversation.findUnique({
    where: { matchId: match.id },
    include: { participants: true },
  });

  if (existing) {
    const updated = await prisma.conversation.update({
      where: { id: existing.id },
      data: {
        itemSnapshot: snapshot,
      },
      include: { participants: true },
    });
    return { conversation: updated, created: false };
  }

  try {
    const conversation = await prisma.conversation.create({
      data: {
        matchId: match.id,
        lostItemId: lostItem?.id || match.lostItemId,
        foundItemId: foundItem?.id || match.foundItemId,
        lostUserId: lostOwnerId,
        foundUserId: foundOwnerId,
        status: 'Active',
        itemSnapshot: snapshot,
        participants: {
          create: [
            { userId: lostOwnerId, roleLabel: 'lost_reporter' },
            { userId: foundOwnerId, roleLabel: 'found_reporter' },
          ],
        },
      },
      include: { participants: true },
    });
    return { conversation, created: true };
  } catch (err) {
    if (err?.code === 'P2002') {
      const concurrent = await prisma.conversation.findUnique({
        where: { matchId: match.id },
        include: { participants: true },
      });
      return { conversation: concurrent, created: false };
    }
    throw err;
  }
}

/**
 * Strips private identifiers (email, phone, Supabase UUIDs of peer) from
 * conversation payloads returned to the frontend.
 */
export function buildSanitizedConversation(conv, currentUserId, unreadCount = 0) {
  const participants = Array.isArray(conv.participants) ? conv.participants : [];
  const me = participants.find((p) => p.userId === currentUserId) || null;
  const peer = participants.find((p) => p.userId !== currentUserId) || null;

  const peerRoleReadable =
    peer?.roleLabel === 'lost_reporter' ? 'Lost Item Reporter' : 'Found Item Reporter';
  const myRoleReadable =
    me?.roleLabel === 'lost_reporter' ? 'Lost Item Reporter' : 'Found Item Reporter';

  const peerName = peer
    ? toSafeDisplayName(peer.user, peerRoleReadable)
    : 'Former Campus Member';

  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;

  return {
    id: conv.id,
    matchId: conv.matchId,
    lostItemId: conv.lostItemId,
    foundItemId: conv.foundItemId,
    status: conv.status,
    itemSnapshot: conv.itemSnapshot || null,
    matchScore: conv.match?.matchScore ?? conv.itemSnapshot?.matchScore ?? null,
    matchTier: conv.match?.matchTier ?? conv.itemSnapshot?.matchTier ?? null,
    matchStatus: conv.match?.matchStatus ?? null,
    lastMessageAt: conv.lastMessageAt,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    myRole: me?.roleLabel || null,
    myRoleLabel: myRoleReadable,
    isBlockedByMe: Boolean(me?.isBlocked),
    isBlockedByPeer: Boolean(peer?.isBlocked),
    unreadCount,
    peer: {
      displayName: peerName,
      roleLabel: peerRoleReadable,
    },
    lastMessage: latestMessage
      ? {
          id: latestMessage.id,
          preview: latestMessage.isHidden
            ? '[Message removed by moderator]'
            : String(latestMessage.body ?? latestMessage.content ?? '').slice(0, 100),
          isMine: latestMessage.senderId === currentUserId,
          createdAt: latestMessage.createdAt,
        }
      : null,
  };
}

/**
 * Sanitizes a single message without exposing sender email or unnecessary UUIDs.
 */
export function buildSanitizedMessage(msg, currentUserId, participants = []) {
  const senderParticipant = participants.find((p) => p.userId === msg.senderId);
  const roleLabel =
    senderParticipant?.roleLabel === 'lost_reporter'
      ? 'Lost Item Reporter'
      : 'Found Item Reporter';
  const rawBody = msg.body ?? msg.content ?? '';

  return {
    id: msg.id,
    conversationId: msg.conversationId,
    content: msg.isHidden ? '[Message hidden by moderator]' : rawBody,
    isHidden: Boolean(msg.isHidden),
    isMine: msg.senderId === currentUserId,
    senderDisplayName: msg.sender
      ? toSafeDisplayName(msg.sender, roleLabel)
      : roleLabel,
    senderRoleLabel: roleLabel,
    createdAt: msg.createdAt,
  };
}

/**
 * Safely closes active conversations associated with a deleted or returned item
 * while preserving the conversation snapshot (and any moderation reports).
 */
export async function archiveItemConversationsTx(tx, item, reasonNote = 'Item report removed') {
  if (!item?.id || !tx.conversation?.findMany) return;

  const conversations = await tx.conversation.findMany({
    where: {
      OR: [{ lostItemId: item.id }, { foundItemId: item.id }],
    },
  });

  for (const conv of conversations) {
    const existingSnapshot =
      conv.itemSnapshot && typeof conv.itemSnapshot === 'object' ? conv.itemSnapshot : {};
    await tx.conversation.update({
      where: { id: conv.id },
      data: {
        status: 'Closed',
        matchId: null,
        lostItemId: conv.lostItemId === item.id ? null : conv.lostItemId,
        foundItemId: conv.foundItemId === item.id ? null : conv.foundItemId,
        itemSnapshot: {
          ...existingSnapshot,
          closedReason: reasonNote,
          closedAt: new Date().toISOString(),
        },
      },
    });
  }
}
