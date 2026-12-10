// =============================================================================
// Campus Lost & Found Registry — Items Controller
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import prisma from '../config/prisma.js';
import {
  uploadItemImageToStorage,
  deleteItemImageFromStorage,
  createSignedImageUrl,
  attachSignedImageUrls,
} from '../services/storageService.js';
import { processItemKeywordMatches } from '../services/notificationService.js';
import { findAndSaveMatchesForItem } from '../services/aiMatchingService.js';
import { classifyItemImage } from '../services/geminiService.js';
import { archiveItemConversationsTx } from '../services/chatService.js';
import {
  uuidParamSchema,
  createItemSchema,
  updateItemSchema,
  listItemsQuerySchema,
} from '../utils/member2Validators.js';

const ITEM_OWNER_SELECT = {
  id: true,
  name: true,
  avatarUrl: true,
};

function buildSortOrder(sort) {
  switch (sort) {
    case 'oldest':
      return [{ date: 'asc' }, { createdAt: 'asc' }];
    case 'az':
      return [{ title: 'asc' }, { createdAt: 'desc' }];
    case 'za':
      return [{ title: 'desc' }, { createdAt: 'desc' }];
    case 'newest':
    default:
      return [{ createdAt: 'desc' }, { date: 'desc' }];
  }
}

/**
 * GET /api/items (Public)
 * Supports search, type, category, location, status filtering, sorting, and pagination.
 */
export const listItems = async (req, res, next) => {
  try {
    const query = listItemsQuerySchema.parse(req.query);
    const searchTerm = (query.search || query.q || '').trim();

    const where = {};

    if (query.type && query.type !== 'all') {
      where.type = query.type;
    }

    if (query.category && query.category !== 'all') {
      where.category = { equals: query.category, mode: 'insensitive' };
    }

    if (query.location && query.location !== 'all') {
      where.location = { equals: query.location, mode: 'insensitive' };
    }

    if (query.status && query.status !== 'all') {
      where.status = query.status;
    }

    if (searchTerm) {
      where.OR = [
        { title: { contains: searchTerm, mode: 'insensitive' } },
        { description: { contains: searchTerm, mode: 'insensitive' } },
        { brand: { contains: searchTerm, mode: 'insensitive' } },
        { model: { contains: searchTerm, mode: 'insensitive' } },
        { color: { contains: searchTerm, mode: 'insensitive' } },
        { distinguishingFeatures: { contains: searchTerm, mode: 'insensitive' } },
        { location: { contains: searchTerm, mode: 'insensitive' } },
        { category: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, items] = await Promise.all([
      prisma.item.count({ where }),
      prisma.item.findMany({
        where,
        include: {
          createdBy: { select: ITEM_OWNER_SELECT },
        },
        orderBy: buildSortOrder(query.sort),
        skip,
        take: query.limit,
      }),
    ]);

    const enrichedItems = await attachSignedImageUrls(items);

    return res.status(200).json({
      success: true,
      data: enrichedItems,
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
 * GET /api/items/:id (Public)
 * Returns full item details with a short-lived signed image URL.
 */
export const getItemById = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);

    const item = await prisma.item.findUnique({
      where: { id },
      include: {
        createdBy: { select: ITEM_OWNER_SELECT },
      },
    });

    if (!item) {
      return res.status(404).json({
        success: false,
        message: 'Item not found.',
      });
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
 * POST /api/items (Protected)
 * Creates a lost or found item report. Always derives `createdById` from `req.user.id`.
 */
export const createItem = async (req, res, next) => {
  let uploadedImagePath = null;

  try {
    const parsed = createItemSchema.parse(req.body);

    if (req.file) {
      uploadedImagePath = await uploadItemImageToStorage(req.file, req.user.id);
    }

    let aiTags = [];
    let aiSummary = null;
    if (req.file && process.env.GEMINI_API_KEY) {
      try {
        const aiMeta = await classifyItemImage(req.file);
        aiTags = Array.isArray(aiMeta?.tags) ? aiMeta.tags : [];
        aiSummary = aiMeta?.description || null;
      } catch {
        // Non-blocking: item creation succeeds with deterministic fallback
      }
    }

    const createdItem = await prisma.item.create({
      data: {
        type: parsed.type,
        title: parsed.title,
        category: parsed.category,
        description: parsed.description,
        brand: parsed.brand || null,
        model: parsed.model || null,
        color: parsed.color || null,
        distinguishingFeatures: parsed.distinguishingFeatures || null,
        aiTags,
        aiSummary,
        location: parsed.location,
        date: parsed.date,
        imagePath: uploadedImagePath,
        status: 'Open',
        createdById: req.user.id,
      },
      include: {
        createdBy: { select: ITEM_OWNER_SELECT },
      },
    });

    // Generate keyword-based in-app notifications safely (never fails item creation)
    try {
      await processItemKeywordMatches(createdItem);
    } catch (notifErr) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Items] Keyword match alert warning:', notifErr.message);
      }
    }

    // Run AI-powered matching & persist LostFoundMatch + private chats safely
    try {
      await findAndSaveMatchesForItem(createdItem, {
        includeImages: Boolean(createdItem.imagePath),
      });
    } catch (aiMatchErr) {
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Items] AI match warning:', aiMatchErr.message);
      }
    }

    const signedUrl = await createSignedImageUrl(createdItem.imagePath);

    return res.status(201).json({
      success: true,
      message: `${createdItem.type === 'lost' ? 'Lost' : 'Found'} item reported successfully.`,
      data: {
        ...createdItem,
        imageUrl: signedUrl,
        image: signedUrl,
      },
    });
  } catch (err) {
    if (uploadedImagePath) {
      await deleteItemImageFromStorage(uploadedImagePath);
    }
    return next(err);
  }
};

/**
 * PATCH /api/items/:id (Protected — item owner or admin only)
 */
export const updateItem = async (req, res, next) => {
  let newUploadedPath = null;

  try {
    const id = uuidParamSchema.parse(req.params.id);

    const existing = await prisma.item.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Item not found.',
      });
    }

    const isOwner = existing.createdById === req.user.id;
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only the item creator or an administrator can modify this item.',
      });
    }

    const hasBodyUpdates = req.body && Object.keys(req.body).length > 0;
    if (!hasBodyUpdates && !req.file) {
      return res.status(400).json({
        success: false,
        message: 'No update fields or image provided.',
      });
    }

    const parsed = hasBodyUpdates ? updateItemSchema.parse(req.body) : {};
    const { removeImage, status: requestedStatus, ...detailUpdates } = parsed;
    const hasDetailEdits =
      Object.keys(detailUpdates).length > 0 ||
      Boolean(req.file) ||
      removeImage === true ||
      removeImage === 'true';

    // Non-admin owners cannot edit Claimed or Archived items via normal edit requests
    if (!isAdmin && existing.status !== 'Open') {
      return res.status(403).json({
        success: false,
        message:
          existing.status === 'Claimed'
            ? 'Forbidden. Claimed items cannot be reopened or modified by the owner.'
            : 'Forbidden. Archived items cannot be reopened or edited by the owner; contact an administrator.',
      });
    }

    if (requestedStatus !== undefined) {
      if (requestedStatus === 'Claimed') {
        return res.status(403).json({
          success: false,
          message:
            'Forbidden. Item status cannot be set to Claimed directly; an approved claim is required.',
        });
      }

      if (requestedStatus === 'Open' && existing.status !== 'Open') {
        if (!isAdmin) {
          return res.status(403).json({
            success: false,
            message: 'Forbidden. Only an administrator can reopen an item.',
          });
        }
        if (existing.status === 'Claimed') {
          return res.status(403).json({
            success: false,
            message: 'Forbidden. Claimed items cannot be arbitrarily reopened.',
          });
        }
        if (hasDetailEdits) {
          return res.status(400).json({
            success: false,
            message:
              'Reopening an archived item must be submitted as a dedicated status-only action without arbitrary detail edits.',
          });
        }
      }

      if (requestedStatus === 'Archived' && existing.status === 'Claimed' && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden. Only an administrator can archive a claimed item.',
        });
      }
    }

    const updateData = {
      ...detailUpdates,
      ...(requestedStatus !== undefined ? { status: requestedStatus } : {}),
    };

    if (req.file) {
      newUploadedPath = await uploadItemImageToStorage(req.file, existing.createdById);
      updateData.imagePath = newUploadedPath;
      if (process.env.GEMINI_API_KEY) {
        try {
          const aiMeta = await classifyItemImage(req.file);
          updateData.aiTags = Array.isArray(aiMeta?.tags) ? aiMeta.tags : [];
          updateData.aiSummary = aiMeta?.description || null;
        } catch {
          // Graceful fallback
        }
      }
    } else if (removeImage === true || removeImage === 'true') {
      updateData.imagePath = null;
      updateData.aiTags = [];
      updateData.aiSummary = null;
    }

    const updated = await prisma.item.update({
      where: { id },
      data: updateData,
      include: {
        createdBy: { select: ITEM_OWNER_SELECT },
      },
    });

    // Clean up replaced or explicitly removed storage object after DB commit
    if (
      existing.imagePath &&
      (newUploadedPath || removeImage === true || removeImage === 'true')
    ) {
      await deleteItemImageFromStorage(existing.imagePath);
    }

    // Re-evaluate matches when relevant report details change
    if (hasDetailEdits && ['Open', 'Active', 'Matched'].includes(updated.status)) {
      try {
        await findAndSaveMatchesForItem(updated, {
          skipExisting: false,
          includeImages: Boolean(updated.imagePath),
        });
      } catch (aiMatchErr) {
        if (process.env.NODE_ENV !== 'test') {
          console.warn('[Items] AI rematch on update warning:', aiMatchErr.message);
        }
      }
    }

    const signedUrl = await createSignedImageUrl(updated.imagePath);

    return res.status(200).json({
      success: true,
      message: 'Item updated successfully.',
      data: {
        ...updated,
        imageUrl: signedUrl,
        image: signedUrl,
      },
    });
  } catch (err) {
    if (newUploadedPath) {
      await deleteItemImageFromStorage(newUploadedPath);
    }
    return next(err);
  }
};

/**
 * DELETE /api/items/:id (Protected — item owner or admin only)
 * Safely cleans up dependent records in PostgreSQL and removes any stored image.
 */
export const deleteItem = async (req, res, next) => {
  try {
    const id = uuidParamSchema.parse(req.params.id);

    const existing = await prisma.item.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: 'Item not found.',
      });
    }

    const isOwner = existing.createdById === req.user.id;
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Only the item creator or an administrator can delete this item.',
      });
    }

    await prisma.$transaction(async (tx) => {
      await archiveItemConversationsTx(tx, existing, 'Reported item was deleted.');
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

    return res.status(200).json({
      success: true,
      message: 'Item deleted successfully.',
    });
  } catch (err) {
    return next(err);
  }
};
