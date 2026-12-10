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
  getAdminItemById,
  updateAdminItemStatus,
  deleteAdminItem,
  listAdminClaims,
  listAdminUsers,
  createAdminUser,
  updateUserRole,
  updateUserStatus,
  deleteAdminUser,
  listDeletionJobs,
  retryDeletionJob,
  listAdminMatches,
  updateMatchStatus,
  listMessageReports,
  getReportedConversation,
  moderateMessageReport,
  listAdminAuditLogs,
} from '../controllers/adminController.js';

const router = express.Router();

router.use(protect, authorizeRoles('admin'));

router.get('/stats', getAdminStats);

// Admin Report Management (Lost / Found / Status / Delete)
router.get('/items', listAdminItems);
router.get('/items/:id', getAdminItemById);
router.patch('/items/:id/status', updateAdminItemStatus);
router.delete('/items/:id', deleteAdminItem);

// Admin Claim Management
router.get('/claims', listAdminClaims);

// Admin User Management & Deletion Reconciliation
router.get('/users', listAdminUsers);
router.post('/users', createAdminUser);
router.patch('/users/:id/role', updateUserRole);
router.patch('/users/:id/status', updateUserStatus);
router.delete('/users/:id', deleteAdminUser);
router.get('/deletion-jobs', listDeletionJobs);
router.post('/deletion-jobs/:id/retry', retryDeletionJob);

// AI Match Management
router.get('/matches', listAdminMatches);
router.patch('/matches/:id', updateMatchStatus);

// Audited Chat Moderation (Reported Conversations Only)
router.get('/reports', listMessageReports);
router.get('/reports/:id/conversation', getReportedConversation);
router.patch('/reports/:id', moderateMessageReport);

// Admin Audit Logs
router.get('/audit-logs', listAdminAuditLogs);

export default router;
