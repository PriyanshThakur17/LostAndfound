// =============================================================================
// Campus Lost & Found Registry — Claims Workflow Controller
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import prisma from '../config/prisma.js';
import { attachSignedImageUrls } from '../services/storageService.js';
import {
  notifyClaimSubmitted,
  notifyClaimReviewed,
} from '../services/notificationService.js';
import {
  uuidParamSchema,
  createClaimSchema,
  reviewClaimSchema,
} from '../utils/member2Validators.js';

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/**
 * POST /api/claims (Protected)
 * Submits a claim in `Pending` status. Always uses `req.user.id` as claimantId.
 * Never automatically marks the target item as `Claimed`.
 */
export const createClaim = async (req, res, next) => {
  try {
    const parsed = createClaimSchema.parse(req.body);
    const claimantId = req.user.id;

    const item = await prisma.item.findUnique({
      where: { id: parsed.itemId },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Target item not found.',
      });
    }

    if (item.status !== 'Open') {
      return res.status(400).json({
        success: false,
        message: `Claims cannot be submitted because this item is already ${item.status}.`,
      });
    }

    if (item.createdById === claimantId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot submit a claim for your own reported item.',
      });
    }

    const existingClaim = await prisma.claim.findUnique({
      where: {
        itemId_claimantId: {
          itemId: item.id,
          claimantId,
        },
      },
    });

    if (existingClaim) {
      return res.status(409).json({
        success: false,
        message: 'You have already submitted a claim for this item.',
      });
    }

    const derivedClaimType =
      parsed.claimType || (item.type === 'found' ? 'ownership_claim' : 'found_report');

    const claim = await prisma.claim.create({
      data: {
        itemId: item.id,
        claimantId,
        claimType: derivedClaimType,
        verificationAnswers: parsed.verificationAnswers,
        status: 'Pending',
      },
      include: {
        item: { select: { id: true, title: true, type: true, status: true } },
        claimant: { select: { id: true, name: true, email: true } },
      },
    });

    // Notify item owner (persistent notification + Resend email); errors do not roll back DB
    try {
      await notifyClaimSubmitted({
        claim,
        item,
        claimant: req.user,
        itemOwner: item.createdBy,
      });
    } catch (notifErr) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Claims] Owner notification warning:', notifErr.message);
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Verification claim submitted and is pending review.',
      data: claim,
      claim,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/claims/mine (Protected)
 * Returns all claims submitted by the authenticated user.
 */
export const getMyClaims = async (req, res, next) => {
  try {
    const claims = await prisma.claim.findMany({
      where: { claimantId: req.user.id },
      include: {
        item: {
          select: {
            id: true,
            type: true,
            title: true,
            category: true,
            location: true,
            date: true,
            status: true,
            imagePath: true,
            createdBy: { select: { id: true, name: true } },
          },
        },
        reviewedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const itemsWithUrls = await attachSignedImageUrls(
      claims.map((c) => c.item).filter(Boolean)
    );
    const itemMap = new Map(itemsWithUrls.map((it) => [it.id, it]));

    const enrichedClaims = claims.map((claim) => ({
      ...claim,
      item: claim.item ? itemMap.get(claim.item.id) || claim.item : null,
    }));

    return res.status(200).json({
      success: true,
      data: enrichedClaims,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/items/:id/claims (Protected — item owner or admin only)
 * Returns full claim details for an item so the owner/admin can review them.
 */
export const getItemClaims = async (req, res, next) => {
  try {
    const itemId = uuidParamSchema.parse(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Item not found.',
      });
    }

    const isOwner = item.createdById === req.user.id;
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only the item creator or an administrator can view item claims.',
      });
    }

    const claims = await prisma.claim.findMany({
      where: { itemId },
      include: {
        claimant: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.status(200).json({
      success: true,
      data: claims,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/claims/:id (Protected — item owner or admin only)
 * Approves or rejects a pending claim. Approval atomically marks the item
 * `Claimed` and rejects all competing pending claims in a single transaction.
 */
export const reviewClaim = async (req, res, next) => {
  try {
    const claimId = uuidParamSchema.parse(req.params.id);
    const { status, reviewNotes } = reviewClaimSchema.parse(req.body);

    const existingClaim = await prisma.claim.findUnique({
      where: { id: claimId },
      include: {
        item: true,
        claimant: { select: { id: true, name: true, email: true } },
      },
    });

    if (!existingClaim) {
      return res.status(404).json({
        success: false,
        message: 'Claim not found.',
      });
    }

    const isOwner = existingClaim.item.createdById === req.user.id;
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only the item owner or an administrator can review this claim.',
      });
    }

    if (existingClaim.claimantId === req.user.id && !isOwner) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Users cannot approve or reject their own claims.',
      });
    }

    const now = new Date();

    if (status === 'Approved') {
      const { updatedClaim, rejectedCompetingClaims } = await prisma.$transaction(
        async (tx) => {
          // 1. Atomically claim the item only if it is currently Open
          const itemUpdate = await tx.item.updateMany({
            where: { id: existingClaim.itemId, status: 'Open' },
            data: { status: 'Claimed' },
          });

          if (itemUpdate.count === 0) {
            throw createHttpError(
              409,
              'This item has already been claimed or is no longer Open.'
            );
          }

          // 2. Atomically approve this claim only if it is still Pending
          const claimUpdate = await tx.claim.updateMany({
            where: { id: existingClaim.id, status: 'Pending' },
            data: {
              status: 'Approved',
              reviewedById: req.user.id,
              reviewNotes: reviewNotes || null,
              reviewedAt: now,
            },
          });

          if (claimUpdate.count === 0) {
            throw createHttpError(409, 'This claim has already been reviewed.');
          }

          // 3. Gather competing pending claims for notification after commit
          const competingPending = await tx.claim.findMany({
            where: {
              itemId: existingClaim.itemId,
              id: { not: existingClaim.id },
              status: 'Pending',
            },
            include: {
              claimant: { select: { id: true, name: true, email: true } },
            },
          });

          // 4. Reject all competing pending claims atomically
          if (competingPending.length > 0) {
            await tx.claim.updateMany({
              where: {
                itemId: existingClaim.itemId,
                id: { not: existingClaim.id },
                status: 'Pending',
              },
              data: {
                status: 'Rejected',
                reviewedById: req.user.id,
                reviewNotes:
                  'Automatically rejected because another claim for this item was approved.',
                reviewedAt: now,
              },
            });
          }

          const approvedRecord = await tx.claim.findUnique({
            where: { id: existingClaim.id },
            include: {
              item: true,
              claimant: { select: { id: true, name: true, email: true } },
              reviewedBy: { select: { id: true, name: true } },
            },
          });

          return {
            updatedClaim: approvedRecord,
            rejectedCompetingClaims: competingPending,
          };
        }
      );

      // Dispatch notifications & emails outside transaction (never roll back on email error)
      try {
        await notifyClaimReviewed({
          claim: updatedClaim,
          item: updatedClaim.item,
          claimant: updatedClaim.claimant,
          status: 'Approved',
          reviewNotes: updatedClaim.reviewNotes,
        });

        for (const comp of rejectedCompetingClaims) {
          await notifyClaimReviewed({
            claim: comp,
            item: updatedClaim.item,
            claimant: comp.claimant,
            status: 'Rejected',
            reviewNotes:
              'Another claim for this item was approved by the owner/administrator.',
          });
        }
      } catch (notifErr) {
        if (process.env.NODE_ENV !== 'test') {
          console.warn('[Claims] Approval notification warning:', notifErr.message);
        }
      }

      return res.status(200).json({
        success: true,
        message: 'Claim approved and item marked as Claimed.',
        data: updatedClaim,
      });
    }

    // Rejection flow
    const rejectResult = await prisma.claim.updateMany({
      where: { id: existingClaim.id, status: 'Pending' },
      data: {
        status: 'Rejected',
        reviewedById: req.user.id,
        reviewNotes: reviewNotes || null,
        reviewedAt: now,
      },
    });

    if (rejectResult.count === 0) {
      return res.status(409).json({
        success: false,
        message: 'This claim has already been reviewed.',
      });
    }

    const updatedClaim = await prisma.claim.findUnique({
      where: { id: existingClaim.id },
      include: {
        item: true,
        claimant: { select: { id: true, name: true, email: true } },
        reviewedBy: { select: { id: true, name: true } },
      },
    });

    try {
      await notifyClaimReviewed({
        claim: updatedClaim,
        item: updatedClaim.item,
        claimant: updatedClaim.claimant,
        status: 'Rejected',
        reviewNotes: updatedClaim.reviewNotes,
      });
    } catch (notifErr) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Claims] Rejection notification warning:', notifErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Claim rejected.',
      data: updatedClaim,
    });
  } catch (err) {
    return next(err);
  }
};
