// =============================================================================
// Campus Lost & Found Registry — Notifications Routes
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import express from 'express';
import {
  getMyNotifications,
  markAllNotificationsRead,
  updateNotificationReadStatus,
} from '../controllers/notificationController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect);

router.get('/', getMyNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:id', updateNotificationReadStatus);

export default router;
