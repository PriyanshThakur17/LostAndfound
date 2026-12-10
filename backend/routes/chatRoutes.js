// =============================================================================
// Campus Lost & Found Registry — Private Match Chat Routes
// =============================================================================

import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import {
  listMyConversations,
  getConversationById,
  sendMessage,
  markConversationRead,
  resolveConversation,
  toggleBlockConversation,
  reportConversationMessage,
} from '../controllers/chatController.js';

const router = express.Router();

router.use(protect);

router.get('/', listMyConversations);
router.get('/:id', getConversationById);
router.post('/:id/messages', sendMessage);
router.patch('/:id/read', markConversationRead);
router.patch('/:id/resolve', resolveConversation);
router.patch('/:id/block', toggleBlockConversation);
router.post('/:id/report', reportConversationMessage);

export default router;
