// =============================================================================
// Campus Lost & Found Registry — Notifications Controller
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import prisma from '../config/prisma.js';
import {
  uuidParamSchema,
  updateNotificationSchema,
} from '../utils/member2Validators.js';

/**
 * GET /api/notifications (Protected)
 * Lists persistent notifications belonging only to the authenticated user.
 */
export const getMyNotifications = async (req, res, next) => {
  try {
    const unreadOnly = req.query.unreadOnly === 'true';
    const rawLimit = Number(req.query.limit) || 30;
    const limit = Math.min(Math.max(rawLimit, 1), 100);

    const where = {
      userId: req.user.id,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [notifications, unreadCount, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        include: {
          item: { select: { id: true, title: true, type: true, status: true } },
          matchedItem: { select: { id: true, title: true, type: true, location: true } },
          claim: { select: { id: true, status: true } },
          conversation: { select: { id: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.notification.count({
        where: { userId: req.user.id, isRead: false },
      }),
      prisma.notification.count({
        where: { userId: req.user.id },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        notifications,
        unreadCount,
        total,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/notifications/read-all (Protected)
 * Marks all unread notifications belonging to the authenticated user as read.
 */
export const markAllNotificationsRead = async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: req.user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read.',
      data: { updatedCount: result.count },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/notifications/:id (Protected)
 * Marks a single notification owned by the authenticated user as read/unread.
 */
export const updateNotificationReadStatus = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { isRead } = updateNotificationSchema.parse(req.body || {});

    const existing = await prisma.notification.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found.',
      });
    }

    if (existing.userId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You cannot update another user’s notification.',
      });
    }

    const updated = await prisma.notification.update({
      where: { id },
      data: {
        isRead,
        readAt: isRead ? new Date() : null,
      },
    });

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};
