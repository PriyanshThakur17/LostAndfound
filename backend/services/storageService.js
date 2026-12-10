// =============================================================================
// Campus Lost & Found Registry — Private Supabase Storage Service
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================
// Manages uploads, deletions, and short-lived signed URLs for the private
// `campus-items` Supabase Storage bucket.
// =============================================================================

import crypto from 'crypto';
import path from 'path';
import { getSupabaseAdmin } from '../config/supabase.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
} from '../middleware/upload.js';

export const STORAGE_BUCKET = 'campus-items';
export const SIGNED_URL_TTL_SECONDS = 300; // 5 minutes

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

/**
 * Validates a multer memory file buffer and uploads it to the private bucket.
 * Returns the storage object path (never a public URL or binary).
 *
 * @param {Express.Multer.File} file
 * @param {string} userId
 * @returns {Promise<string>}
 */
export async function uploadItemImageToStorage(file, userId) {
  if (!file) {
    throw new Error('No image file provided for upload.');
  }

  const mime = (file.mimetype || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime)) {
    const err = new Error(
      'Invalid image format. Allowed MIME types are image/jpeg, image/png, and image/webp.'
    );
    err.statusCode = 400;
    throw err;
  }

  const fileSize = file.size ?? file.buffer?.length ?? 0;
  if (fileSize <= 0 || fileSize > MAX_IMAGE_SIZE_BYTES) {
    const err = new Error('Image size must be between 1 byte and 5 MB.');
    err.statusCode = 400;
    throw err;
  }

  const ext =
    MIME_TO_EXT[mime] ||
    path.extname(file.originalname || '').toLowerCase() ||
    '.jpg';
  const objectPath = `items/${userId}/${Date.now()}-${crypto.randomUUID()}${ext}`;

  const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
  const { data, error } = await bucket.upload(objectPath, file.buffer, {
    contentType: mime,
    upsert: false,
  });

  if (error) {
    const err = new Error(`Failed to upload image to storage: ${error.message}`);
    err.statusCode = 502;
    throw err;
  }

  return data?.path || objectPath;
}

/**
 * Deletes an object from the private `campus-items` bucket safely.
 * Used during item deletion, image replacement, or rollback cleanup.
 *
 * @param {string|null|undefined} objectPath
 */
export async function deleteItemImageFromStorage(objectPath) {
  if (!objectPath) return;

  try {
    const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
    const { error } = await bucket.remove([objectPath]);
    if (error && process.env.NODE_ENV !== 'test') {
      console.warn(`[Storage] Failed to remove object '${objectPath}': ${error.message}`);
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[Storage] Cleanup warning for '${objectPath}': ${err.message}`);
    }
  }
}

/**
 * Generates a short-lived signed URL for a single private storage object path.
 *
 * @param {string|null|undefined} imagePath
 * @param {number} [expiresIn=SIGNED_URL_TTL_SECONDS]
 * @returns {Promise<string|null>}
 */
export async function createSignedImageUrl(imagePath, expiresIn = SIGNED_URL_TTL_SECONDS) {
  if (!imagePath) return null;

  try {
    const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
    const { data, error } = await bucket.createSignedUrl(imagePath, expiresIn);
    if (error || !data?.signedUrl) {
      return null;
    }
    return data.signedUrl;
  } catch {
    return null;
  }
}

/**
 * Enriches an array of item records with short-lived `imageUrl` (and `image`
 * compatibility alias) while preserving `imagePath`.
 *
 * @param {Array<Object>} items
 * @param {number} [expiresIn=SIGNED_URL_TTL_SECONDS]
 * @returns {Promise<Array<Object>>}
 */
export async function attachSignedImageUrls(items, expiresIn = SIGNED_URL_TTL_SECONDS) {
  if (!Array.isArray(items) || items.length === 0) return items || [];

  const paths = [...new Set(items.map((item) => item.imagePath).filter(Boolean))];
  const urlMap = new Map();

  if (paths.length > 0) {
    try {
      const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
      if (typeof bucket.createSignedUrls === 'function') {
        const { data, error } = await bucket.createSignedUrls(paths, expiresIn);
        if (!error && Array.isArray(data)) {
          for (const entry of data) {
            if (entry?.path && entry?.signedUrl) {
              urlMap.set(entry.path, entry.signedUrl);
            }
          }
        }
      }
    } catch {
      // Fallback to individual signing below
    }

    if (urlMap.size === 0) {
      await Promise.all(
        paths.map(async (p) => {
          const signed = await createSignedImageUrl(p, expiresIn);
          if (signed) urlMap.set(p, signed);
        })
      );
    }
  }

  return items.map((item) => {
    const signedUrl = item.imagePath ? urlMap.get(item.imagePath) || null : null;
    return {
      ...item,
      imageUrl: signedUrl,
      image: signedUrl,
    };
  });
}

/**
 * Deletes multiple storage objects cleanly in batches (used by Admin user deletion jobs).
 * Returns { deletedPaths, errors }.
 */
export async function deleteMultipleStorageObjects(objectPaths = []) {
  const uniquePaths = [...new Set((objectPaths || []).filter(Boolean))];
  if (uniquePaths.length === 0) return { deletedPaths: [], errors: [] };

  const deletedPaths = [];
  const errors = [];
  try {
    const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
    if (typeof bucket.remove !== 'function') {
      return { deletedPaths: [], errors: [] };
    }
    const { error } = await bucket.remove(uniquePaths);
    if (error) {
      errors.push(error.message || 'Storage batch delete failed');
    } else {
      deletedPaths.push(...uniquePaths);
    }
  } catch (err) {
    errors.push(err?.message || 'Storage batch delete failed');
  }
  return { deletedPaths, errors };
}

/**
 * Downloads an item image buffer from private storage for backend AI inspection.
 * Returns null safely if unavailable or outside live Supabase storage.
 */
export async function downloadItemImageBuffer(imagePath) {
  if (!imagePath) return null;
  try {
    const bucket = getSupabaseAdmin().storage.from(STORAGE_BUCKET);
    if (typeof bucket.download !== 'function') return null;
    const { data, error } = await bucket.download(imagePath);
    if (error || !data) return null;
    const arrayBuffer = typeof data.arrayBuffer === 'function' ? await data.arrayBuffer() : null;
    if (!arrayBuffer) return null;
    const ext = path.extname(imagePath).toLowerCase();
    const mimeType =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType,
    };
  } catch {
    return null;
  }
}
