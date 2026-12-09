// =============================================================================
// Campus Lost & Found Registry — Authentication & Profile Routes
// Author: Parth | Roll Number: 2410998556
// =============================================================================

import express from 'express';
import {
  register,
  login,
  sendLoginOtp,
  verifyLoginOtp,
  logout,
  getMe,
  updateMe,
  syncProfile,
  forgotPassword,
  verifyAdminAccess,
} from '../controllers/authController.js';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public authentication endpoints
router.post('/register', register);
router.post('/login', login);
router.post('/otp/send', sendLoginOtp);
router.post('/otp/verify', verifyLoginOtp);
router.post('/logout', logout);
router.post('/forgot-password', forgotPassword);

// Protected authenticated user endpoints
router.post('/sync-profile', protect, syncProfile);
router.get('/me', protect, getMe);
router.patch('/me', protect, updateMe);

// Admin-only authorization verification endpoint
router.get('/admin/verify', protect, authorizeRoles('admin'), verifyAdminAccess);

export default router;
