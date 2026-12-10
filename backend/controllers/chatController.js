// =============================================================================
// Campus Lost & Found Registry — Private Match Chat Controller
// =============================================================================

import prisma from '../config/prisma.js';
import { uuidParamSchema } from '../utils/member2Validators.js';
import {
  sendMessageSchema,
  reportMessageSchema,
  blockConversationSchema,
} from '../utils/chatValidators.js';
import {
  buildSanitizedConversation,
  buildSanitizedMessage,
  toSafeDisplayName,
} from '../services/chatService.js';
import {
  notifyNewChatMessage,
  notifyInAppEvent,
} from '../services/notificationService.js';

async function loadAuthorizedConversation(conversationId, userId) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      match: {
        select: { id: true, matchScore: true, matchTier: true, matchStatus: true },
      },
      participants: {
        include: {
          user: { select: { id: true, name: true } }, // Never select email or phone
        },
      },
    },
  });

  if (!conversation) {
    return { errorStatus: 404, errorMessage: 'Conversation not found.' };
  }

  const me = conversation.participants.find((p) => p.userId === userId);
  if (!me) {
    return {
      errorStatus: 403,
      errorMessage: 'Forbidden. Only the two matched students can access this private conversation.',
    };
  }

  const peer = conversation.participants.find((p) => p.userId !== userId) || null;
  return { conversation, me, peer };
}

/**
 * GET /api/chats (Protected)
 * Lists private conversations for the authenticated student participant only.
 */
export const listMyConversations = async (req, res, next) => {
  try {
    const conversations = await prisma.conversation.findMany({
      where: {
        participants: {
          some: { userId: req.user.id },
        },
      },
      include: {
        match: {
          select: { id: true, matchScore: true, matchTier: true, matchStatus: true },
        },
        participants: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
          take: 25,
          select: {
            id: true,
            conversationId: true,
            senderId: true,
            body: true,
            isHidden: true,
            createdAt: true,
          },
        },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
    });

    const sanitized = await Promise.all(
      conversations.map(async (conv) => {
        const me = conv.participants.find((p) => p.userId === req.user.id);
        const unreadCount = await prisma.message.count({
          where: {
            conversationId: conv.id,
            senderId: { not: req.user.id },
            isHidden: false,
            ...(me?.lastReadAt ? { createdAt: { gt: me.lastReadAt } } : {}),
          },
        });
        return buildSanitizedConversation(conv, req.user.id, unreadCount);
      })
    );

    const totalUnread = sanitized.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

    return res.status(200).json({
      success: true,
      data: {
        conversations: sanitized,
        totalUnread,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/chats/:id (Protected — strict 2-participant access only)
 * Fetches conversation metadata and message history without peer private contact info.
 */
export const getConversationById = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { conversation, errorStatus, errorMessage } = await loadAuthorizedConversation(
      id,
      req.user.id
    );

    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    const messages = await prisma.message.findMany({
      where: { conversationId: id },
      include: {
        sender: { select: { id: true, name: true } }, // Never select email
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });

    // Automatically update participant lastReadAt on viewing
    await prisma.conversationParticipant.updateMany({
      where: { conversationId: id, userId: req.user.id },
      data: { lastReadAt: new Date() },
    });

    const sanitizedConversation = buildSanitizedConversation(
      conversation,
      req.user.id,
      0
    );
    const sanitizedMessages = messages.map((msg) =>
      buildSanitizedMessage(msg, req.user.id, conversation.participants)
    );

    return res.status(200).json({
      success: true,
      data: {
        conversation: sanitizedConversation,
        messages: sanitizedMessages,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/chats/:id/messages (Protected — strict participant-only send)
 */
export const sendMessage = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { content } = sendMessageSchema.parse(req.body);

    const { conversation, me, peer, errorStatus, errorMessage } =
      await loadAuthorizedConversation(id, req.user.id);

    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    if (conversation.status !== 'Active') {
      return res.status(409).json({
        success: false,
        message: `This conversation is ${conversation.status.toLowerCase()} and no longer accepts new messages.`,
      });
    }

    if (me.isBlocked) {
      return res.status(403).json({
        success: false,
        message: 'You have blocked messaging in this conversation. Unblock it to reply.',
      });
    }

    if (peer?.isBlocked) {
      return res.status(403).json({
        success: false,
        message: 'Messaging has been restricted by the other participant.',
      });
    }

    const now = new Date();
    const [message] = await prisma.$transaction([
      prisma.message.create({
        data: {
          conversationId: id,
          senderId: req.user.id,
          body: content,
        },
        include: {
          sender: { select: { id: true, name: true } },
        },
      }),
      prisma.conversation.update({
        where: { id },
        data: { lastMessageAt: now },
      }),
      prisma.conversationParticipant.update({
        where: { id: me.id },
        data: { lastReadAt: now },
      }),
    ]);

    if (peer?.userId) {
      const snapshotTitle =
        me.roleLabel === 'lost_reporter'
          ? conversation.itemSnapshot?.foundTitle || conversation.itemSnapshot?.lostTitle
          : conversation.itemSnapshot?.lostTitle || conversation.itemSnapshot?.foundTitle;

      try {
        await notifyNewChatMessage({
          conversationId: id,
          recipientId: peer.userId,
          senderName: toSafeDisplayName(req.user, 'Matched Student'),
          itemTitle: snapshotTitle,
          messageId: message.id,
          preview: content,
        });
      } catch {
        // Non-blocking notification failure
      }
    }

    return res.status(201).json({
      success: true,
      data: buildSanitizedMessage(message, req.user.id, conversation.participants),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/chats/:id/read (Protected — participant-only read cursor)
 */
export const markConversationRead = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { me, errorStatus, errorMessage } = await loadAuthorizedConversation(id, req.user.id);

    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    const updated = await prisma.conversationParticipant.update({
      where: { id: me.id },
      data: { lastReadAt: new Date() },
    });

    return res.status(200).json({
      success: true,
      data: { lastReadAt: updated.lastReadAt },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/chats/:id/resolve (Protected — participant-only)
 * Marks the conversation as Resolved when an item is returned or issue concluded.
 */
export const resolveConversation = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const markOwnItemReturned = Boolean(req.body?.markItemReturned);

    const { conversation, me, peer, errorStatus, errorMessage } =
      await loadAuthorizedConversation(id, req.user.id);

    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    const updated = await prisma.conversation.update({
      where: { id },
      data: {
        status: 'Resolved',
        resolvedById: req.user.id,
        resolvedAt: new Date(),
      },
      include: {
        match: { select: { id: true, matchScore: true, matchTier: true, matchStatus: true } },
        participants: { include: { user: { select: { id: true, name: true } } } },
      },
    });

    if (markOwnItemReturned) {
      const ownItemId =
        me.roleLabel === 'lost_reporter' ? conversation.lostItemId : conversation.foundItemId;
      if (ownItemId) {
        await prisma.item.updateMany({
          where: { id: ownItemId, createdById: req.user.id },
          data: { status: 'Returned' },
        });
      }
    }

    if (peer?.userId) {
      const itemLabel =
        conversation.itemSnapshot?.lostTitle ||
        conversation.itemSnapshot?.foundTitle ||
        'matched item';
      try {
        await notifyInAppEvent({
          userId: peer.userId,
          type: 'chat_resolved',
          title: `Conversation marked resolved for "${itemLabel}"`,
          message: 'The other student marked this match conversation as resolved / item returned.',
          conversationId: id,
          dedupeKey: `chat_resolved:${id}:${peer.userId}`,
        });
      } catch {
        // Non-blocking
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Conversation marked as resolved.',
      data: buildSanitizedConversation(updated, req.user.id, 0),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/chats/:id/block (Protected — participant-only)
 * Blocks or unblocks messaging within this private conversation.
 */
export const toggleBlockConversation = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { blocked } = blockConversationSchema.parse(req.body);

    const { me, errorStatus, errorMessage } = await loadAuthorizedConversation(
      id,
      req.user.id
    );

    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    await prisma.conversationParticipant.update({
      where: { id: me.id },
      data: { isBlocked: blocked },
    });

    const refreshed = await prisma.conversation.findUnique({
      where: { id },
      include: {
        match: { select: { id: true, matchScore: true, matchTier: true, matchStatus: true } },
        participants: { include: { user: { select: { id: true, name: true } } } },
      },
    });

    return res.status(200).json({
      success: true,
      message: blocked ? 'User blocked in this conversation.' : 'Conversation unblocked.',
      data: buildSanitizedConversation(refreshed, req.user.id, 0),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/chats/:id/report (Protected — participant-only)
 * Files a moderation report for inappropriate messages or behavior so an admin
 * can inspect ONLY the reported conversation with audit logging.
 */
export const reportConversationMessage = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const parsed = reportMessageSchema.parse(req.body);

    const { errorStatus, errorMessage } = await loadAuthorizedConversation(id, req.user.id);
    if (errorStatus) {
      return res.status(errorStatus).json({ success: false, message: errorMessage });
    }

    let messageExcerpt = parsed.details || null;
    if (parsed.messageId) {
      const msg = await prisma.message.findFirst({
        where: { id: parsed.messageId, conversationId: id },
      });
      if (!msg) {
        return res.status(404).json({
          success: false,
          message: 'Reported message not found in this conversation.',
        });
      }
      if (!messageExcerpt && msg.body) {
        messageExcerpt = msg.body.slice(0, 200);
      }
    }

    const report = await prisma.messageReport.create({
      data: {
        conversationId: id,
        messageId: parsed.messageId || null,
        reporterId: req.user.id,
        reason: parsed.reason,
        messageExcerpt,
        status: 'Open',
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Report submitted for administrator moderation review.',
      data: {
        id: report.id,
        conversationId: report.conversationId,
        status: report.status,
        createdAt: report.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
};
