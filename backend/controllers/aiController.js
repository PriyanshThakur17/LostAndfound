// =============================================================================
// Campus Lost & Found Registry — AI Classification & Matching Controller
// =============================================================================

import prisma from '../config/prisma.js';
import { classifyItemImage } from '../services/geminiService.js';
import {
  findAndSaveMatchesForItem,
  getMatchingThresholds,
} from '../services/aiMatchingService.js';
import { uuidParamSchema } from '../utils/member2Validators.js';
import { attachSignedImageUrls } from '../services/storageService.js';

/**
 * POST /api/ai/classify (Protected)
 * Accepts a multipart image under `image` and returns structured Gemini suggestions:
 * { category, description, tags, confidence }.
 */
export const classifyImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please attach an image file under the "image" field.',
      });
    }

    const result = await classifyItemImage(req.file);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code || 'AI_CLASSIFICATION_ERROR',
        message: err.message,
        fallbackAvailable: true,
      });
    }
    return next(err);
  }
};

/**
 * POST /api/ai/match/:itemId (Protected — item owner or admin)
 * Runs AI matching for an existing Open item and stores new LostFoundMatch rows.
 */
export const runItemMatching = async (req, res, next) => {
  try {
    const itemId = uuidParamSchema.parse(req.params.itemId);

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
        message: 'Forbidden. Only the item owner or an administrator can trigger AI matching.',
      });
    }

    const matches = await findAndSaveMatchesForItem(item, {
      skipExisting: false,
    });

    return res.status(200).json({
      success: true,
      data: {
        itemId: item.id,
        matches,
        thresholds: getMatchingThresholds(),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/ai/matches/:itemId (Protected — item owner or admin)
 * Returns persisted LostFoundMatch records for an item without exposing
 * private owner contact info.
 */
export const getItemMatches = async (req, res, next) => {
  try {
    const itemId = uuidParamSchema.parse(req.params.itemId);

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
        message: 'Forbidden. Only the item owner or an administrator can view item matches.',
      });
    }

    const rawMatches = await prisma.lostFoundMatch.findMany({
      where: item.type === 'lost' ? { lostItemId: item.id } : { foundItemId: item.id },
      include: {
        conversation: {
          select: { id: true, status: true },
        },
        lostItem: {
          select: {
            id: true,
            type: true,
            title: true,
            category: true,
            brand: true,
            model: true,
            color: true,
            location: true,
            status: true,
            date: true,
            imagePath: true,
          },
        },
        foundItem: {
          select: {
            id: true,
            type: true,
            title: true,
            category: true,
            brand: true,
            model: true,
            color: true,
            location: true,
            status: true,
            date: true,
            imagePath: true,
          },
        },
      },
      orderBy: { matchScore: 'desc' },
      take: 25,
    });

    const allItems = rawMatches
      .flatMap((m) => [m.lostItem, m.foundItem])
      .filter(Boolean);
    const signedItems = await attachSignedImageUrls(allItems);
    const signedMap = new Map(signedItems.map((it) => [it.id, it]));

    const matches = rawMatches.map((m) => ({
      ...m,
      lostItem: m.lostItem ? signedMap.get(m.lostItem.id) || m.lostItem : null,
      foundItem: m.foundItem ? signedMap.get(m.foundItem.id) || m.foundItem : null,
    }));

    return res.status(200).json({
      success: true,
      data: matches,
    });
  } catch (err) {
    return next(err);
  }
};
