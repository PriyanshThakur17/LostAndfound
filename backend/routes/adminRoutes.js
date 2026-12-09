// =============================================================================
// Campus Lost & Found Registry — Admin Routes (/api/admin)
// =============================================================================
// Every endpoint requires authenticated session + PostgreSQL `admin` role.
// =============================================================================

import express from 'express';
import { protect, authorizeRoles } from '../middleware/authMiddleware.js';
import {
  getAdminStats,
  listAdminItems,
  listAdminClaims,
  listAdminUsers,
  updateUserRole,
  listAdminMatches,
  updateMatchStatus,
} from '../controllers/adminController.js';

const router = express.Router();

router.use(protect, authorizeRoles('admin'));

router.get('/stats', getAdminStats);
router.get('/items', listAdminItems);
router.get('/claims', listAdminClaims);
router.get('/users', listAdminUsers);
router.patch('/users/:id/role', updateUserRole);
router.get('/matches', listAdminMatches);
router.patch('/matches/:id', updateMatchStatus);

export default router;
