// =============================================================================
// Campus Lost & Found Registry — Items & Item Claims Routes
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import express from 'express';
import {
  listItems,
  getItemById,
  createItem,
  updateItem,
  deleteItem,
} from '../controllers/itemController.js';
import { getItemClaims } from '../controllers/claimController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadItemImage } from '../middleware/upload.js';

const router = express.Router();

// Public item listing and detail endpoints
router.get('/', listItems);
router.get('/:id', getItemById);

// Protected item mutation endpoints
router.post('/', protect, uploadItemImage, createItem);
router.patch('/:id', protect, uploadItemImage, updateItem);
router.delete('/:id', protect, deleteItem);

// Protected item-scoped claims review listing (item owner or admin only)
router.get('/:id/claims', protect, getItemClaims);

export default router;
