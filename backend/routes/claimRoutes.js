// =============================================================================
// Campus Lost & Found Registry — Claims Workflow Routes
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import express from 'express';
import {
  createClaim,
  getMyClaims,
  reviewClaim,
} from '../controllers/claimController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/', protect, createClaim);
router.get('/mine', protect, getMyClaims);
router.patch('/:id', protect, reviewClaim);

export default router;
