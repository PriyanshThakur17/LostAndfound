// =============================================================================
// Campus Lost & Found Registry — Admin Dashboard, User & Moderation Controller
// =============================================================================
// All routes are protected by `protect` + `authorizeRoles('admin')`.
// Reads authoritative roles from PostgreSQL (`req.user.role`) and never
// exposes passwords, tokens, or API keys.
// =============================================================================

import crypto from 'crypto';
import prisma from '../config/prisma.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import {
  attachSignedImageUrls,
  createSignedImageUrl,
  deleteItemImageFromStorage,
  deleteMultipleStorageObjects,
} from '../services/storageService.js';
import { archiveItemConversationsTx } from '../services/chatService.js';
import { notifyInAppEvent } from '../services/notificationService.js';
import { recordAdminAuditLog } from '../services/adminAuditService.js';
import { uuidParamSchema } from '../utils/member2Validators.js';
import {
  adminItemsQuerySchema,
  adminClaimsQuerySchema,
  adminUsersQuerySchema,
  adminMatchesQuerySchema,
  createAdminUserSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  updateMatchStatusSchema,
  adminUpdateItemStatusSchema,
  adminReportsQuerySchema,
  adminModerateReportSchema,
  adminAuditLogsQuerySchema,
} from '../utils/member3Validators.js';

const ADMIN_ITEM_STATUS_TRANSITIONS = {
  Open: ['Active', 'Matched', 'Claimed', 'Returned', 'Closed', 'Rejected', 'Archived'],
  Active: ['Open', 'Matched', 'Claimed', 'Returned', 'Closed', 'Rejected', 'Archived'],
  Matched: ['Open', 'Active', 'Claimed', 'Returned', 'Closed', 'Rejected', 'Archived'],
  Claimed: ['Returned', 'Closed', 'Archived'],
  Returned: ['Archived', 'Closed'],
  Closed: ['Open', 'Active', 'Archived'],
  Rejected: ['Open', 'Archived'],
  Archived: ['Open', 'Active', 'Closed'],
};

/**
 * GET /api/admin/stats
 */
export const getAdminStats = async (_req, res, next) => {
  try {
    // Batch queries in small groups so Supabase Session Pooler connections stay bounded
    const [totalUsers, totalLostItems, totalFoundItems, openItems] = await Promise.all([
      prisma.profile.count(),
      prisma.item.count({ where: { type: 'lost' } }),
      prisma.item.count({ where: { type: 'found' } }),
      prisma.item.count({ where: { status: 'Open' } }),
    ]);

    const [claimedItems, returnedItems, archivedItems, totalClaims] = await Promise.all([
      prisma.item.count({ where: { status: 'Claimed' } }),
      prisma.item.count({ where: { status: 'Returned' } }),
      prisma.item.count({ where: { status: 'Archived' } }),
      prisma.claim.count(),
    ]);

    const [pendingClaims, approvedClaims, rejectedClaims, totalMatches] = await Promise.all([
      prisma.claim.count({ where: { status: 'Pending' } }),
      prisma.claim.count({ where: { status: 'Approved' } }),
      prisma.claim.count({ where: { status: 'Rejected' } }),
      prisma.lostFoundMatch.count(),
    ]);

    const [pendingMatches, confirmedMatches, pendingMessageReports, activeConversations] =
      await Promise.all([
        prisma.lostFoundMatch.count({ where: { matchStatus: 'Pending' } }),
        prisma.lostFoundMatch.count({ where: { matchStatus: 'Confirmed' } }),
        prisma.messageReport?.count ? prisma.messageReport.count({ where: { status: 'Open' } }) : 0,
        prisma.conversation?.count ? prisma.conversation.count({ where: { status: 'Active' } }) : 0,
      ]);

    const [recentItems, recentClaims] = await Promise.all([
      prisma.item.findMany({
        select: {
          id: true,
          type: true,
          title: true,
          category: true,
          status: true,
          createdAt: true,
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.claim.findMany({
        select: {
          id: true,
          status: true,
          claimType: true,
          createdAt: true,
          item: { select: { id: true, title: true } },
          claimant: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    const recentActivity = [
      ...recentItems.map((it) => ({
        id: `item-${it.id}`,
        kind: 'item',
        title: `${it.type === 'lost' ? 'Lost' : 'Found'} item: ${it.title}`,
        actor: it.createdBy?.name || 'Member',
        status: it.status,
        createdAt: it.createdAt,
        targetId: it.id,
      })),
      ...recentClaims.map((cl) => ({
        id: `claim-${cl.id}`,
        kind: 'claim',
        title: `Claim on "${cl.item?.title || 'Item'}"`,
        actor: cl.claimant?.name || 'Member',
        status: cl.status,
        createdAt: cl.createdAt,
        targetId: cl.item?.id || null,
      })),
    ]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 8);

    return res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalLostItems,
        totalFoundItems,
        openItems,
        claimedItems,
        returnedItems,
        archivedItems,
        totalClaims,
        pendingClaims,
        approvedClaims,
        rejectedClaims,
        totalMatches,
        pendingMatches,
        confirmedMatches,
        successfulMatches: confirmedMatches,
        pendingMessageReports,
        activeConversations,
        recentActivity,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/items
 */
export const listAdminItems = async (req, res, next) => {
  try {
    const query = adminItemsQuerySchema.parse(req.query);
    const andConditions = [];

    if (query.type && query.type !== 'all') {
      andConditions.push({ type: query.type });
    }
    if (query.category && query.category !== 'all') {
      andConditions.push({ category: { equals: query.category, mode: 'insensitive' } });
    }
    if (query.status && query.status !== 'all') {
      andConditions.push({ status: query.status });
    }
    if (query.reporter) {
      andConditions.push({
        createdBy: {
          OR: [
            { name: { contains: query.reporter, mode: 'insensitive' } },
            { email: { contains: query.reporter, mode: 'insensitive' } },
          ],
        },
      });
    }
    if (query.dateFrom || query.dateTo) {
      andConditions.push({
        date: {
          ...(query.dateFrom ? { gte: query.dateFrom } : {}),
          ...(query.dateTo ? { lte: query.dateTo } : {}),
        },
      });
    }
    if (query.search) {
      andConditions.push({
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { description: { contains: query.search, mode: 'insensitive' } },
          { brand: { contains: query.search, mode: 'insensitive' } },
          { model: { contains: query.search, mode: 'insensitive' } },
          { location: { contains: query.search, mode: 'insensitive' } },
          { category: { contains: query.search, mode: 'insensitive' } },
          { createdBy: { name: { contains: query.search, mode: 'insensitive' } } },
          { createdBy: { email: { contains: query.search, mode: 'insensitive' } } },
        ],
      });
    }

    const where = andConditions.length > 0 ? { AND: andConditions } : {};
    const skip = (query.page - 1) * query.limit;

    const [total, items] = await Promise.all([
      prisma.item.count({ where }),
      prisma.item.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true, email: true, role: true, isActive: true } },
          _count: {
            select: {
              claims: true,
              lostMatches: true,
              foundMatches: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    const enriched = await attachSignedImageUrls(items);

    return res.status(200).json({
      success: true,
      data: enriched,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/items/:id
 * Full administrative report inspection including owner, claims, matches, and signed URL.
 */
export const getAdminItemById = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);

    const item = await prisma.item.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, name: true, email: true, role: true, isActive: true } },
        claims: {
          include: {
            claimant: { select: { id: true, name: true, email: true } },
            reviewedBy: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        lostMatches: {
          include: {
            foundItem: { select: { id: true, title: true, status: true, location: true } },
            conversation: { select: { id: true, status: true } },
          },
          orderBy: { matchScore: 'desc' },
        },
        foundMatches: {
          include: {
            lostItem: { select: { id: true, title: true, status: true, location: true } },
            conversation: { select: { id: true, status: true } },
          },
          orderBy: { matchScore: 'desc' },
        },
      },
    });

    if (!item) {
      return res.status(404).json({ success: false, message: 'Item report not found.' });
    }

    const signedUrl = await createSignedImageUrl(item.imagePath);

    return res.status(200).json({
      success: true,
      data: {
        ...item,
        imageUrl: signedUrl,
        image: signedUrl,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/admin/items/:id/status
 * Updates item report status with strict transition validation, audit logging, and notification.
 */
export const updateAdminItemStatus = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const { status: newStatus, reason } = adminUpdateItemStatusSchema.parse(req.body);

    const existing = await prisma.item.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Item report not found.' });
    }

    if (existing.status === newStatus) {
      return res.status(200).json({
        success: true,
        message: `Item report is already marked as ${newStatus}.`,
        data: existing,
      });
    }

    const allowedNext = ADMIN_ITEM_STATUS_TRANSITIONS[existing.status] || [];
    if (!allowedNext.includes(newStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from "${existing.status}" to "${newStatus}". Allowed targets: ${allowedNext.join(', ') || 'none'}.`,
      });
    }

    const updated = await prisma.item.update({
      where: { id },
      data: { status: newStatus },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: 'REPORT_STATUS_UPDATED',
      targetType: 'item',
      targetId: id,
      details: {
        previousStatus: existing.status,
        newStatus,
        reason: reason || null,
        itemTitle: existing.title,
      },
    });

    await notifyInAppEvent({
      userId: existing.createdById,
      type: 'admin_report_status',
      title: `Report "${existing.title}" updated to ${newStatus}`,
      message: reason
        ? `An administrator updated your report status from ${existing.status} to ${newStatus}. Note: ${reason}`
        : `An administrator updated your report status from ${existing.status} to ${newStatus}.`,
      itemId: id,
    });

    return res.status(200).json({
      success: true,
      message: `Report status updated to ${newStatus}.`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * DELETE /api/admin/items/:id
 * Permanently deletes any item report, removes storage image, archives related
 * conversations safely without wiping moderation evidence, and records audit log.
 */
export const deleteAdminItem = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : null;

    const existing = await prisma.item.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Item report not found.' });
    }

    await prisma.$transaction(async (tx) => {
      await archiveItemConversationsTx(
        tx,
        existing,
        reason || 'Report permanently removed by an administrator.'
      );
      await tx.notification.deleteMany({
        where: { OR: [{ itemId: id }, { matchedItemId: id }] },
      });
      await tx.lostFoundMatch.deleteMany({
        where: { OR: [{ lostItemId: id }, { foundItemId: id }] },
      });
      await tx.claim.deleteMany({ where: { itemId: id } });
      await tx.item.delete({ where: { id } });
    });

    if (existing.imagePath) {
      await deleteItemImageFromStorage(existing.imagePath);
    }

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: 'REPORT_DELETED',
      targetType: 'item',
      targetId: id,
      details: {
        title: existing.title,
        type: existing.type,
        ownerId: existing.createdById,
        reason: reason || null,
      },
    });

    if (existing.createdById && existing.createdById !== req.user.id) {
      await notifyInAppEvent({
        userId: existing.createdById,
        type: 'admin_report_deleted',
        title: `Report "${existing.title}" removed by administrator`,
        message: reason
          ? `Your ${existing.type} item report was removed by an administrator. Reason: ${reason}`
          : `Your ${existing.type} item report was permanently removed by an administrator.`,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Item report and associated media permanently deleted.',
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/claims
 */
export const listAdminClaims = async (req, res, next) => {
  try {
    const query = adminClaimsQuerySchema.parse(req.query);
    const where = {};

    if (query.status === 'resolved') {
      where.status = { in: ['Approved', 'Rejected'] };
    } else if (query.status && query.status !== 'all') {
      where.status = query.status;
    }

    if (query.search) {
      where.OR = [
        { item: { title: { contains: query.search, mode: 'insensitive' } } },
        { claimant: { name: { contains: query.search, mode: 'insensitive' } } },
        { claimant: { email: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, claims] = await Promise.all([
      prisma.claim.count({ where }),
      prisma.claim.findMany({
        where,
        include: {
          item: {
            select: {
              id: true,
              type: true,
              title: true,
              category: true,
              location: true,
              status: true,
            },
          },
          claimant: { select: { id: true, name: true, email: true } },
          reviewedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: claims,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/users
 * Lists users with status (`isActive`), role filter, search, and lost/found/claim counts.
 */
export const listAdminUsers = async (req, res, next) => {
  try {
    const query = adminUsersQuerySchema.parse(req.query);
    const where = {};

    if (query.role && query.role !== 'all') {
      where.role = query.role;
    }
    if (query.status === 'active') {
      where.isActive = true;
    } else if (query.status === 'inactive') {
      where.isActive = false;
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, users] = await Promise.all([
      prisma.profile.count({ where }),
      prisma.profile.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          avatarUrl: true,
          emailVerified: true,
          createdAt: true,
          items: {
            select: { type: true },
          },
          _count: {
            select: {
              items: true,
              claims: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    const enrichedUsers = users.map(({ items, ...u }) => {
      const itemList = Array.isArray(items) ? items : [];
      const lostReportsCount = itemList.filter((i) => i.type === 'lost').length;
      const foundReportsCount = itemList.filter((i) => i.type === 'found').length;
      return {
        ...u,
        lostReportsCount,
        foundReportsCount,
        claimsCount: u._count?.claims || 0,
      };
    });

    return res.status(200).json({
      success: true,
      data: enrichedUsers,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/admin/users
 * Creates a new user account securely via Supabase Auth Admin API + `profiles`.
 */
export const createAdminUser = async (req, res, next) => {
  let createdAuthUserId = null;
  try {
    const parsed = createAdminUserSchema.parse(req.body);

    const existingProfile = await prisma.profile.findUnique({
      where: { email: parsed.email },
    });
    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: 'A user with this email address already exists.',
      });
    }

    const supabaseAdmin = getSupabaseAdmin();
    let authUser = null;

    if (parsed.sendInvite || !parsed.password) {
      if (typeof supabaseAdmin.auth.admin.inviteUserByEmail === 'function') {
        const { data, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(parsed.email, {
          data: { name: parsed.name },
        });
        if (error) {
          const msg = String(error.message || '');
          const status = msg.toLowerCase().includes('already') || error.status === 422 ? 409 : 400;
          return res.status(status).json({ success: false, message: msg || 'Failed to invite user.' });
        }
        authUser = data?.user || null;
      } else {
        const tempPassword = crypto.randomBytes(18).toString('base64url');
        const { data, error } = await supabaseAdmin.auth.admin.createUser({
          email: parsed.email,
          password: tempPassword,
          email_confirm: false,
          user_metadata: { name: parsed.name },
        });
        if (error) {
          const msg = String(error.message || '');
          const status = msg.toLowerCase().includes('already') || error.status === 422 ? 409 : 400;
          return res.status(status).json({ success: false, message: msg || 'Failed to create user.' });
        }
        authUser = data?.user || null;
      }
    } else {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email: parsed.email,
        password: parsed.password,
        email_confirm: true,
        user_metadata: { name: parsed.name },
      });
      if (error) {
        const msg = String(error.message || '');
        const status = msg.toLowerCase().includes('already') || error.status === 422 ? 409 : 400;
        return res.status(status).json({ success: false, message: msg || 'Failed to create user.' });
      }
      authUser = data?.user || null;
    }

    if (!authUser?.id) {
      return res.status(502).json({
        success: false,
        message: 'Supabase Auth did not return a valid user record.',
      });
    }

    createdAuthUserId = authUser.id;

    const profile = await prisma.profile.create({
      data: {
        id: authUser.id,
        email: parsed.email,
        name: parsed.name,
        role: parsed.role,
        isActive: true,
        emailVerified: Boolean(authUser.email_confirmed_at),
        welcomeEmailSent: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: 'USER_CREATED',
      targetType: 'profile',
      targetId: profile.id,
      details: { email: profile.email, role: profile.role, invited: Boolean(parsed.sendInvite || !parsed.password) },
    });

    return res.status(201).json({
      success: true,
      message: `User ${profile.email} created successfully.`,
      data: {
        ...profile,
        lostReportsCount: 0,
        foundReportsCount: 0,
        claimsCount: 0,
      },
    });
  } catch (err) {
    if (createdAuthUserId) {
      try {
        await getSupabaseAdmin().auth.admin.deleteUser(createdAuthUserId);
      } catch {
        // Best-effort rollback
      }
    }
    return next(err);
  }
};

/**
 * PATCH /api/admin/users/:id/role
 */
export const updateUserRole = async (req, res, next) => {
  try {
    const userId = uuidParamSchema.parse(req.params.id);
    const { role } = updateUserRoleSchema.parse(req.body);

    if (userId === req.user.id && role !== 'admin') {
      return res.status(400).json({
        success: false,
        message: 'Administrators cannot remove their own admin role.',
      });
    }

    const existing = await prisma.profile.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'User profile not found.',
      });
    }

    if (existing.role === 'admin' && role !== 'admin') {
      const otherAdmins = await prisma.profile.count({
        where: { role: 'admin', isActive: true, id: { not: userId } },
      });
      if (otherAdmins === 0) {
        return res.status(400).json({
          success: false,
          message: 'Cannot demote the last active administrator.',
        });
      }
    }

    const updated = await prisma.profile.update({
      where: { id: userId },
      data: { role },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: 'USER_ROLE_UPDATED',
      targetType: 'profile',
      targetId: userId,
      details: { previousRole: existing.role, newRole: role },
    });

    return res.status(200).json({
      success: true,
      message: `User role updated to ${role}.`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/admin/users/:id/status
 * Activates or suspends a user account.
 */
export const updateUserStatus = async (req, res, next) => {
  try {
    const userId = uuidParamSchema.parse(req.params.id);
    const { isActive } = updateUserStatusSchema.parse(req.body);

    if (userId === req.user.id && !isActive) {
      return res.status(400).json({
        success: false,
        message: 'Administrators cannot deactivate their own account.',
      });
    }

    const existing = await prisma.profile.findUnique({ where: { id: userId } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'User profile not found.' });
    }

    if (existing.role === 'admin' && !isActive) {
      const otherAdmins = await prisma.profile.count({
        where: { role: 'admin', isActive: true, id: { not: userId } },
      });
      if (otherAdmins === 0) {
        return res.status(400).json({
          success: false,
          message: 'Cannot deactivate the last active administrator.',
        });
      }
    }

    const updated = await prisma.profile.update({
      where: { id: userId },
      data: { isActive },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: isActive ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
      targetType: 'profile',
      targetId: userId,
      details: { isActive },
    });

    return res.status(200).json({
      success: true,
      message: `User account ${isActive ? 'activated' : 'suspended'}.`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * DELETE /api/admin/users/:id
 * Permanently deletes a user cleanly:
 * - Guards against self-deletion and deleting the last active admin.
 * - Cleans up uploaded storage objects in `campus-items`.
 * - Cleans up dependent DB rows safely inside a transaction while preserving
 *   flagged moderation conversations/reports via SetNull snapshots.
 * - Deletes Supabase Auth account, recording UserDeletionJob status + AdminAuditLog.
 */
export const deleteAdminUser = async (req, res, next) => {
  try {
    const userId = uuidParamSchema.parse(req.params.id);

    if (userId === req.user.id) {
      return res.status(400).json({
        success: false,
        message: 'Administrators cannot delete their own account.',
      });
    }

    const target = await prisma.profile.findUnique({ where: { id: userId } });
    if (!target) {
      return res.status(404).json({ success: false, message: 'User profile not found.' });
    }

    if (target.role === 'admin') {
      const remainingAdmins = await prisma.profile.count({
        where: { role: 'admin', isActive: true, id: { not: userId } },
      });
      if (remainingAdmins === 0) {
        return res.status(400).json({
          success: false,
          message: 'Cannot delete the last active administrator account.',
        });
      }
    }

    const userItems = await prisma.item.findMany({
      where: { createdById: userId },
      select: { id: true, imagePath: true, title: true },
    });

    const imagePaths = userItems.map((it) => it.imagePath).filter(Boolean);

    const deletionJob = await prisma.userDeletionJob.create({
      data: {
        targetUserId: target.id,
        targetEmail: target.email,
        requestedById: req.user.id,
        status: 'processing',
        storagePaths: imagePaths,
      },
    });

    const { errors: storageErrors } = await deleteMultipleStorageObjects(imagePaths);

    await prisma.$transaction(async (tx) => {
      // Preserve flagged conversations cleanly before deleting items/matches/profile
      const flaggedConversations = await tx.conversation.findMany({
        where: {
          reports: { some: {} },
          OR: [
            { participants: { some: { userId } } },
            { lostItem: { createdById: userId } },
            { foundItem: { createdById: userId } },
          ],
        },
      });

      for (const conv of flaggedConversations) {
        const snapshot =
          conv.itemSnapshot && typeof conv.itemSnapshot === 'object' ? conv.itemSnapshot : {};
        await tx.conversation.update({
          where: { id: conv.id },
          data: {
            status: 'Closed',
            matchId: null,
            itemSnapshot: {
              ...snapshot,
              closedReason: 'A participant account was deleted (flagged moderation evidence retained).',
              closedAt: new Date().toISOString(),
            },
          },
        });
      }

      // Delete non-flagged conversations belonging to this user cleanly
      await tx.conversation.deleteMany({
        where: {
          reports: { none: {} },
          OR: [
            { participants: { some: { userId } } },
            { lostItem: { createdById: userId } },
            { foundItem: { createdById: userId } },
          ],
        },
      });

      await tx.notification.deleteMany({
        where: {
          OR: [
            { userId },
            { item: { createdById: userId } },
            { matchedItem: { createdById: userId } },
          ],
        },
      });

      await tx.claim.deleteMany({
        where: {
          OR: [{ claimantId: userId }, { item: { createdById: userId } }],
        },
      });

      await tx.claim.updateMany({
        where: { reviewedById: userId },
        data: { reviewedById: null },
      });

      await tx.lostFoundMatch.deleteMany({
        where: {
          OR: [{ lostItem: { createdById: userId } }, { foundItem: { createdById: userId } }],
        },
      });

      await tx.item.deleteMany({ where: { createdById: userId } });

      await tx.profile.delete({ where: { id: userId } });
    });

    // Attempt Supabase Auth user deletion and track partial failures for reconciliation
    let authDeleted = false;
    let authErrorMessage = null;
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const { error: authDeleteErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (authDeleteErr && !String(authDeleteErr.message || '').toLowerCase().includes('not found')) {
        authErrorMessage = authDeleteErr.message || 'Supabase Auth user removal failed.';
      } else {
        authDeleted = true;
      }
    } catch (authErr) {
      authErrorMessage = authErr?.message || 'Supabase Auth request failed.';
    }

    const storageDeleted = storageErrors.length === 0;
    const jobStatus = authDeleted ? 'completed' : 'failed';

    const finalizedJob = await prisma.userDeletionJob.update({
      where: { id: deletionJob.id },
      data: {
        status: jobStatus,
        lastError: authErrorMessage || (storageErrors.length ? storageErrors.join('; ') : null),
        completedAt: authDeleted ? new Date() : null,
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: authDeleted ? 'USER_DELETED' : 'USER_DELETION_PARTIAL_FAILED',
      targetType: 'profile',
      targetId: userId,
      details: {
        targetEmail: target.email,
        itemsDeleted: userItems.length,
        storageObjectsRemoved: imagePaths.length,
        authDeleted,
        lastError: authErrorMessage,
        jobId: finalizedJob.id,
      },
    });

    const jobResponse = {
      ...finalizedJob,
      authDeleted,
      dbDeleted: true,
      storageDeleted,
    };

    if (!authDeleted) {
      return res.status(502).json({
        success: false,
        message:
          'Application data removed, but Supabase Auth account deletion failed. Retry deletion reconciliation from Admin -> User Management.',
        data: { job: jobResponse },
      });
    }

    return res.status(200).json({
      success: true,
      message: `User ${target.email} permanently deleted across database, storage, and authentication.`,
      data: { job: jobResponse },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/deletion-jobs
 */
export const listDeletionJobs = async (_req, res, next) => {
  try {
    const jobs = await prisma.userDeletionJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return res.status(200).json({ success: true, data: jobs });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/admin/deletion-jobs/:id/retry
 * Retries a failed Supabase Auth user deletion step safely.
 */
export const retryDeletionJob = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);
    const job = await prisma.userDeletionJob.findUnique({ where: { id } });
    if (!job) {
      return res.status(404).json({ success: false, message: 'Deletion job not found.' });
    }

    if (job.status === 'completed') {
      return res.status(200).json({
        success: true,
        message: 'Deletion job is already completed.',
        data: { ...job, authDeleted: true },
      });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { error } = await supabaseAdmin.auth.admin.deleteUser(job.targetUserId);
    if (error && !String(error.message || '').toLowerCase().includes('not found')) {
      const updatedFail = await prisma.userDeletionJob.update({
        where: { id },
        data: {
          attempts: (job.attempts || 1) + 1,
          lastError: error.message || 'Retry failed.',
        },
      });
      return res.status(502).json({
        success: false,
        message: error.message || 'Retry failed.',
        data: { ...updatedFail, authDeleted: false },
      });
    }

    const completed = await prisma.userDeletionJob.update({
      where: { id },
      data: {
        status: 'completed',
        attempts: (job.attempts || 1) + 1,
        lastError: null,
        completedAt: new Date(),
      },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: 'USER_DELETION_RETRIED',
      targetType: 'user_deletion_job',
      targetId: id,
      details: { targetUserId: job.targetUserId, targetEmail: job.targetEmail },
    });

    return res.status(200).json({
      success: true,
      message: 'User deletion reconciliation completed.',
      data: { ...completed, authDeleted: true },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/matches
 */
export const listAdminMatches = async (req, res, next) => {
  try {
    const query = adminMatchesQuerySchema.parse(req.query);
    const where = {};

    if (query.status && query.status !== 'all') {
      where.matchStatus = query.status;
    }

    const skip = (query.page - 1) * query.limit;

    const [total, matches] = await Promise.all([
      prisma.lostFoundMatch.count({ where }),
      prisma.lostFoundMatch.findMany({
        where,
        include: {
          conversation: { select: { id: true, status: true } },
          lostItem: {
            select: {
              id: true,
              title: true,
              category: true,
              location: true,
              status: true,
              createdBy: { select: { id: true, name: true } },
            },
          },
          foundItem: {
            select: {
              id: true,
              title: true,
              category: true,
              location: true,
              status: true,
              createdBy: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ matchScore: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: matches,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/admin/matches/:id
 */
export const updateMatchStatus = async (req, res, next) => {
  try {
    const matchId = uuidParamSchema.parse(req.params.id);
    const { matchStatus } = updateMatchStatusSchema.parse(req.body);

    const existing = await prisma.lostFoundMatch.findUnique({ where: { id: matchId } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Match record not found.',
      });
    }

    const updated = await prisma.lostFoundMatch.update({
      where: { id: matchId },
      data: { matchStatus },
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      action: 'MATCH_STATUS_UPDATED',
      targetType: 'match',
      targetId: matchId,
      details: { previousStatus: existing.matchStatus, matchStatus },
    });

    return res.status(200).json({
      success: true,
      message: `Match marked as ${matchStatus}.`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/reports
 * Lists reported messages/conversations ONLY (no arbitrary private chat browsing).
 */
export const listMessageReports = async (req, res, next) => {
  try {
    const query = adminReportsQuerySchema.parse(req.query);
    const where = {};
    if (query.status && query.status !== 'all') {
      where.status = query.status;
    }

    const skip = (query.page - 1) * query.limit;

    const [total, reports] = await Promise.all([
      prisma.messageReport.count({ where }),
      prisma.messageReport.findMany({
        where,
        include: {
          reporter: { select: { id: true, name: true, email: true } },
          message: { select: { id: true, body: true, isHidden: true, createdAt: true } },
          conversation: {
            select: {
              id: true,
              status: true,
              itemSnapshot: true,
              lastMessageAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: reports,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/reports/:id/conversation
 * Audited moderation access to inspect a conversation ONLY because a MessageReport exists.
 */
export const getReportedConversation = async (req, res, next) => {
  try {
    const reportId = uuidParamSchema.parse(req.params.id);

    const report = await prisma.messageReport.findUnique({
      where: { id: reportId },
      include: {
        reporter: { select: { id: true, name: true, email: true } },
        conversation: {
          include: {
            participants: {
              include: {
                user: { select: { id: true, name: true, email: true } },
              },
            },
            messages: {
              include: {
                sender: { select: { id: true, name: true, email: true } },
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        },
      },
    });

    if (!report) {
      return res.status(404).json({ success: false, message: 'Message report not found.' });
    }

    await recordAdminAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: 'REPORTED_CONVERSATION_VIEWED',
      targetType: 'conversation',
      targetId: report.conversationId,
      details: { reportId, reason: report.reason },
    });

    const formattedReport = {
      ...report,
      conversation: report.conversation
        ? {
            ...report.conversation,
            messages: (report.conversation.messages || []).map((m) => ({
              ...m,
              content: m.body,
            })),
          }
        : null,
    };

    return res.status(200).json({
      success: true,
      data: formattedReport,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/admin/reports/:id
 * Moderates a reported message/conversation (dismiss, hide message, or close conversation).
 */
export const moderateMessageReport = async (req, res, next) => {
  try {
    const reportId = uuidParamSchema.parse(req.params.id);
    const parsed = adminModerateReportSchema.parse(req.body);

    const existing = await prisma.messageReport.findUnique({
      where: { id: reportId },
      include: {
        conversation: { include: { participants: true } },
      },
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Message report not found.' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.action === 'hide_message' && existing.messageId) {
        await tx.message.update({
          where: { id: existing.messageId },
          data: { isHidden: true },
        });
      }

      if (parsed.action === 'close_conversation') {
        await tx.conversation.update({
          where: { id: existing.conversationId },
          data: { status: 'Closed' },
        });
      }

      return tx.messageReport.update({
        where: { id: reportId },
        data: {
          status: parsed.status,
          moderationNotes: parsed.adminNotes ?? existing.moderationNotes,
          moderatorId: req.user.id,
          reviewedAt: new Date(),
        },
      });
    });

    await recordAdminAuditLog({
      adminId: req.user.id,
      adminEmail: req.user.email,
      action: 'MESSAGE_REPORT_MODERATED',
      targetType: 'message_report',
      targetId: reportId,
      details: {
        conversationId: existing.conversationId,
        status: parsed.status,
        action: parsed.action,
        moderationNotes: parsed.adminNotes || null,
      },
    });

    if (parsed.status === 'ActionTaken' && existing.conversation?.participants) {
      for (const participant of existing.conversation.participants) {
        await notifyInAppEvent({
          userId: participant.userId,
          type: 'chat_moderation',
          title: 'Moderation action taken on reported conversation',
          message:
            parsed.action === 'close_conversation'
              ? 'An administrator closed a conversation following a safety/moderation review.'
              : 'An administrator reviewed a report and moderated content in your conversation.',
          conversationId: existing.conversationId,
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: `Report updated (${parsed.status}).`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/audit-logs
 */
export const listAdminAuditLogs = async (req, res, next) => {
  try {
    const query = adminAuditLogsQuerySchema.parse(req.query);
    const where = {};
    if (query.action) where.action = { contains: query.action, mode: 'insensitive' };
    if (query.targetType) where.targetType = query.targetType;

    const skip = (query.page - 1) * query.limit;

    const [total, logs] = await Promise.all([
      prisma.adminAuditLog.count({ where }),
      prisma.adminAuditLog.findMany({
        where,
        include: {
          admin: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: logs,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};
