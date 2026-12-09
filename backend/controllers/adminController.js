// =============================================================================
// Campus Lost & Found Registry — Admin Dashboard Controller
// =============================================================================
// All routes are protected by `protect` + `authorizeRoles('admin')`.
// Reads authoritative roles from PostgreSQL (`req.user.role`) and never
// exposes passwords, tokens, or API keys.
// =============================================================================

import prisma from '../config/prisma.js';
import { attachSignedImageUrls } from '../services/storageService.js';
import { uuidParamSchema } from '../utils/member2Validators.js';
import {
  adminItemsQuerySchema,
  adminClaimsQuerySchema,
  adminUsersQuerySchema,
  adminMatchesQuerySchema,
  updateUserRoleSchema,
  updateMatchStatusSchema,
} from '../utils/member3Validators.js';

/**
 * GET /api/admin/stats
 * Returns real-time database statistics and recent platform activity.
 */
export const getAdminStats = async (_req, res, next) => {
  try {
    const [
      totalUsers,
      totalLostItems,
      totalFoundItems,
      openItems,
      claimedItems,
      archivedItems,
      totalClaims,
      pendingClaims,
      approvedClaims,
      rejectedClaims,
      totalMatches,
      pendingMatches,
      confirmedMatches,
      recentItems,
      recentClaims,
    ] = await Promise.all([
      prisma.profile.count(),
      prisma.item.count({ where: { type: 'lost' } }),
      prisma.item.count({ where: { type: 'found' } }),
      prisma.item.count({ where: { status: 'Open' } }),
      prisma.item.count({ where: { status: 'Claimed' } }),
      prisma.item.count({ where: { status: 'Archived' } }),
      prisma.claim.count(),
      prisma.claim.count({ where: { status: 'Pending' } }),
      prisma.claim.count({ where: { status: 'Approved' } }),
      prisma.claim.count({ where: { status: 'Rejected' } }),
      prisma.lostFoundMatch.count(),
      prisma.lostFoundMatch.count({ where: { matchStatus: 'Pending' } }),
      prisma.lostFoundMatch.count({ where: { matchStatus: 'Confirmed' } }),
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
        archivedItems,
        totalClaims,
        pendingClaims,
        approvedClaims,
        rejectedClaims,
        totalMatches,
        pendingMatches,
        confirmedMatches,
        successfulMatches: confirmedMatches,
        recentActivity,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/admin/items
 * Paginated, searchable, filterable list of all lost & found items.
 */
export const listAdminItems = async (req, res, next) => {
  try {
    const query = adminItemsQuerySchema.parse(req.query);
    const where = {};

    if (query.type && query.type !== 'all') {
      where.type = query.type;
    }
    if (query.category && query.category !== 'all') {
      where.category = { equals: query.category, mode: 'insensitive' };
    }
    if (query.status && query.status !== 'all') {
      where.status = query.status;
    }
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
        { location: { contains: query.search, mode: 'insensitive' } },
        { category: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, items] = await Promise.all([
      prisma.item.count({ where }),
      prisma.item.findMany({
        where,
        include: {
          createdBy: { select: { id: true, name: true, email: true } },
          _count: { select: { claims: true } },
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
 * GET /api/admin/claims
 * Paginated, filterable list of claims for admin inspection and review.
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
 * Paginated, searchable list of registered campus users (safe fields only).
 */
export const listAdminUsers = async (req, res, next) => {
  try {
    const query = adminUsersQuerySchema.parse(req.query);
    const where = {};

    if (query.role && query.role !== 'all') {
      where.role = query.role;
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
          avatarUrl: true,
          emailVerified: true,
          createdAt: true,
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

    return res.status(200).json({
      success: true,
      data: users,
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
 * PATCH /api/admin/users/:id/role
 * Securely updates a user's role (`user` | `admin`).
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

    const updated = await prisma.profile.update({
      where: { id: userId },
      data: { role },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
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
 * GET /api/admin/matches
 * Paginated list of AI/keyword LostFoundMatch pairs.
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
 * Updates a LostFoundMatch status (`Pending` | `Confirmed` | `Dismissed`).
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

    return res.status(200).json({
      success: true,
      message: `Match marked as ${matchStatus}.`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};
