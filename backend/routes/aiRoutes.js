// =============================================================================
// Campus Lost & Found Registry — AI Routes (/api/ai)
// =============================================================================

import express from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { uploadItemImage } from '../middleware/upload.js';
import {
  classifyImage,
  runItemMatching,
  getItemMatches,
} from '../controllers/aiController.js';

const router = express.Router();

router.post('/classify', protect, uploadItemImage, classifyImage);
router.post('/match/:itemId', protect, runItemMatching);
router.get('/matches/:itemId', protect, getItemMatches);

export default router;
