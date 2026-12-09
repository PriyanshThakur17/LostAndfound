// =============================================================================
// Campus Lost & Found Registry — In-Memory Upload Validation Middleware
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================
// Validates image uploads in memory (max 5 MB, JPEG/PNG/WebP only) before
// forwarding buffers to private Supabase Storage (`campus-items`).
// =============================================================================

import multer from 'multer';
import path from 'path';

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const mime = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  const validMime = ALLOWED_IMAGE_MIME_TYPES.includes(mime);
  const validExt = !ext || ALLOWED_IMAGE_EXTENSIONS.includes(ext);

  if (validMime && validExt) {
    return cb(null, true);
  }

  req.fileValidationError =
    'Invalid image format. Allowed MIME types are image/jpeg, image/png, and image/webp.';
  return cb(null, false);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
});

/**
 * Express middleware to parse and validate a single optional image under `image`.
 * Leaves `req.file.buffer` in memory for Supabase Storage upload.
 */
export const uploadItemImage = (req, res, next) => {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.includes('multipart/form-data')) {
    return next();
  }

  const uploadSingle = upload.single('image');

  uploadSingle(req, res, (err) => {
    if (req.fileValidationError) {
      return res.status(400).json({
        success: false,
        message: req.fileValidationError,
      });
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'Image size exceeds the 5 MB maximum limit.',
        });
      }
      return res.status(400).json({
        success: false,
        message: `Upload error: ${err.message}`,
      });
    }

    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Failed to process image upload.',
      });
    }

    if (req.file && (!req.file.buffer || req.file.size === 0)) {
      return res.status(400).json({
        success: false,
        message: 'Uploaded image file cannot be empty.',
      });
    }

    return next();
  });
};

export default uploadItemImage;
