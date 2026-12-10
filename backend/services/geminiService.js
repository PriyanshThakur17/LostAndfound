// =============================================================================
// Campus Lost & Found Registry — Gemini AI Vision & Semantic Service
// =============================================================================
// Uses the official `@google/genai` SDK strictly on the backend.
// Never logs API keys or sends them to the browser.
// =============================================================================

import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
} from '../middleware/upload.js';
import {
  ALLOWED_CATEGORIES,
  geminiClassificationSchema,
  geminiPairComparisonSchema,
} from '../utils/member3Validators.js';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_TIMEOUT_MS = 15000;

function createServiceError(statusCode, message, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

/**
 * Normalizes a category string from Gemini to one of the project's canonical categories.
 *
 * @param {string} rawCategory
 * @returns {string}
 */
export function normalizeCategory(rawCategory) {
  if (!rawCategory || typeof rawCategory !== 'string') return 'Other';
  const trimmed = rawCategory.trim().toLowerCase();
  const exact = ALLOWED_CATEGORIES.find((c) => c.toLowerCase() === trimmed);
  if (exact) return exact;

  if (trimmed.includes('electron') || trimmed.includes('phone') || trimmed.includes('laptop')) {
    return 'Electronics';
  }
  if (trimmed.includes('doc') || trimmed.includes('id') || trimmed.includes('card')) {
    return 'Documents';
  }
  if (trimmed.includes('access') || trimmed.includes('watch') || trimmed.includes('glass')) {
    return 'Accessories';
  }
  if (trimmed.includes('book') || trimmed.includes('notebook')) {
    return 'Books';
  }
  if (trimmed.includes('cloth') || trimmed.includes('jacket') || trimmed.includes('shirt')) {
    return 'Clothing';
  }
  if (trimmed.includes('bag') || trimmed.includes('backpack') || trimmed.includes('wallet')) {
    return 'Bags';
  }
  if (trimmed.includes('key')) {
    return 'Keys';
  }
  return 'Other';
}

/**
 * Strips markdown code fences if the model wrapped JSON in ```json ... ```.
 *
 * @param {string} rawText
 * @returns {string}
 */
function extractJsonText(rawText) {
  const text = String(rawText || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : text;
}

function getClient(clientOverride) {
  if (clientOverride) return clientOverride;

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw createServiceError(
      503,
      'Gemini AI service is not configured on the server.',
      'GEMINI_NOT_CONFIGURED'
    );
  }

  return new GoogleGenAI({ apiKey });
}

async function withTimeout(promise, timeoutMs) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(
        createServiceError(504, 'Gemini AI request timed out. Please try again.', 'GEMINI_TIMEOUT')
      );
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    clearTimeout(timerId);
  }
}

function mapGeminiError(err) {
  if (err?.statusCode) return err;

  const status = err?.status || err?.statusCode;
  const message = String(err?.message || '');

  if (status === 429 || message.toLowerCase().includes('quota') || message.includes('429')) {
    return createServiceError(
      429,
      'AI classification quota temporarily exceeded. You can still submit the form manually.',
      'GEMINI_QUOTA_EXCEEDED'
    );
  }

  if (status === 401 || status === 403 || message.toLowerCase().includes('api key')) {
    return createServiceError(
      503,
      'AI classification service is temporarily unavailable.',
      'GEMINI_AUTH_ERROR'
    );
  }

  return createServiceError(
    502,
    'AI classification failed to analyze the image. You can still fill in the details manually.',
    'GEMINI_API_ERROR'
  );
}

/**
 * Validates an uploaded image buffer and classifies it using Gemini Vision.
 *
 * @param {Express.Multer.File} file
 * @param {Object} [options]
 * @param {Object} [options.client] - Optional injected GoogleGenAI-compatible client (for tests)
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ category: string, description: string, tags: string[], confidence: number }>}
 */
export async function classifyItemImage(file, options = {}) {
  if (!file || !file.buffer) {
    throw createServiceError(400, 'An image file is required for AI classification.', 'INVALID_IMAGE');
  }

  const mime = (file.mimetype || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mime)) {
    throw createServiceError(
      400,
      'Invalid image format. Allowed MIME types are image/jpeg, image/png, and image/webp.',
      'UNSUPPORTED_IMAGE_FORMAT'
    );
  }

  const fileSize = file.size ?? file.buffer.length ?? 0;
  if (fileSize <= 0 || fileSize > MAX_IMAGE_SIZE_BYTES) {
    throw createServiceError(
      400,
      'Image size must be between 1 byte and 5 MB.',
      'INVALID_IMAGE_SIZE'
    );
  }

  const client = getClient(options.client);
  const model = (process.env.GEMINI_MODEL || '').trim() || DEFAULT_MODEL;
  const timeoutMs = Number(options.timeoutMs || process.env.GEMINI_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);

  const prompt = [
    'Analyze this lost or found campus item image and return ONLY valid JSON.',
    `Allowed categories: ${ALLOWED_CATEGORIES.join(', ')}.`,
    'JSON schema:',
    '{',
    '  "category": "<one of the allowed categories>",',
    '  "description": "<concise 1-sentence description of the item, color, brand/type if visible>",',
    '  "brand": "<visible brand name or null>",',
    '  "model": "<visible model name/number or null>",',
    '  "color": "<primary color(s) or null>",',
    '  "distinguishingFeatures": "<notable marks, stickers, wear, accessories or null>",',
    '  "tags": ["<3 to 6 short lowercase visual keywords>"],',
    '  "confidence": <number between 0 and 1>',
    '}',
  ].join('\n');

  let response;
  try {
    response = await withTimeout(
      client.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: mime,
                  data: file.buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
      timeoutMs
    );
  } catch (err) {
    throw mapGeminiError(err);
  }

  const rawText =
    (typeof response?.text === 'function' ? response.text() : response?.text) ??
    response?.candidates?.[0]?.content?.parts?.[0]?.text ??
    '';
  let parsedJson;
  try {
    parsedJson = JSON.parse(extractJsonText(rawText));
  } catch {
    throw createServiceError(
      502,
      'AI returned an invalid classification format. Please enter item details manually.',
      'GEMINI_INVALID_JSON'
    );
  }

  const validated = geminiClassificationSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw createServiceError(
      502,
      'AI classification response did not match the expected structure.',
      'GEMINI_INVALID_SCHEMA'
    );
  }

  const normalizedTags = [
    ...new Set(
      validated.data.tags
        .map((t) => t.toLowerCase().trim())
        .filter((t) => t.length > 0)
    ),
  ].slice(0, 8);

  const cleanOpt = (val) => (typeof val === 'string' && val.trim() ? val.trim() : null);
  const itemBrand = cleanOpt(validated.data.brand);
  const itemModel = cleanOpt(validated.data.model);
  const itemColor = cleanOpt(validated.data.color);
  const distinguishingFeatures = cleanOpt(validated.data.distinguishingFeatures);

  return {
    category: normalizeCategory(validated.data.category),
    description: validated.data.description,
    ...(itemBrand ? { brand: itemBrand } : {}),
    ...(itemModel ? { model: itemModel } : {}),
    ...(itemColor ? { color: itemColor } : {}),
    ...(distinguishingFeatures ? { distinguishingFeatures } : {}),
    tags: normalizedTags,
    confidence: Number(validated.data.confidence.toFixed(2)),
  };
}

/**
 * Optional semantic comparison between a lost item and found item using Gemini.
 * Accepts text fields, distinguishing metadata, and optional image buffers.
 * Returns null if Gemini is not configured or fails, so deterministic matching
 * continues seamlessly.
 *
 * @param {Object} lostItem
 * @param {Object} foundItem
 * @param {Object} [options]
 * @returns {Promise<{ matchScore: number, reasons: string[], imageSimilarityScore?: number } | null>}
 */
export async function compareItemsWithGemini(lostItem, foundItem, options = {}) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!options.client && !apiKey) {
    return null;
  }

  try {
    const client = getClient(options.client);
    const model = (process.env.GEMINI_MODEL || '').trim() || DEFAULT_MODEL;
    const timeoutMs = Number(options.timeoutMs || process.env.GEMINI_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);

    const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'unknown');
    const fmtTags = (tags) => (Array.isArray(tags) && tags.length > 0 ? tags.join(', ') : 'none');

    const prompt = [
      'Compare a lost item and a found item from a campus lost & found registry.',
      'Return ONLY valid JSON: { "matchScore": <0-100 integer>, "reasons": ["<short reason>"], "imageSimilarityScore": <0-100 integer optional> }.',
      'Score represents similarity (never claim certainty that items are physically identical).',
      `Lost Item: title="${lostItem.title}", category="${lostItem.category}", brand="${lostItem.brand || ''}", model="${lostItem.model || ''}", color="${lostItem.color || ''}", distinguishing="${lostItem.distinguishingFeatures || ''}", description="${lostItem.description}", aiTags="${fmtTags(lostItem.aiTags)}", aiSummary="${lostItem.aiSummary || ''}", location="${lostItem.location}", date="${fmtDate(lostItem.date)}"`,
      `Found Item: title="${foundItem.title}", category="${foundItem.category}", brand="${foundItem.brand || ''}", model="${foundItem.model || ''}", color="${foundItem.color || ''}", distinguishing="${foundItem.distinguishingFeatures || ''}", description="${foundItem.description}", aiTags="${fmtTags(foundItem.aiTags)}", aiSummary="${foundItem.aiSummary || ''}", location="${foundItem.location}", date="${fmtDate(foundItem.date)}"`,
    ].join('\n');

    const parts = [{ text: prompt }];
    if (options.lostImageBuffer?.buffer && options.lostImageBuffer?.mimeType) {
      parts.push({ text: 'Lost Item Image:' });
      parts.push({
        inlineData: {
          mimeType: options.lostImageBuffer.mimeType,
          data: options.lostImageBuffer.buffer.toString('base64'),
        },
      });
    }
    if (options.foundImageBuffer?.buffer && options.foundImageBuffer?.mimeType) {
      parts.push({ text: 'Found Item Image:' });
      parts.push({
        inlineData: {
          mimeType: options.foundImageBuffer.mimeType,
          data: options.foundImageBuffer.buffer.toString('base64'),
        },
      });
    }

    const contents =
      parts.length > 1 ? [{ role: 'user', parts }] : prompt;

    const response = await withTimeout(
      client.models.generateContent({
        model,
        contents,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
      timeoutMs
    );

    const rawText =
      (typeof response?.text === 'function' ? response.text() : response?.text) ??
      response?.candidates?.[0]?.content?.parts?.[0]?.text ??
      '';
    const parsed = JSON.parse(extractJsonText(rawText));
    const validated = geminiPairComparisonSchema.safeParse(parsed);
    if (!validated.success) return null;

    return {
      matchScore: Math.round(validated.data.matchScore),
      reasons: validated.data.reasons,
      ...(validated.data.imageSimilarityScore !== undefined
        ? { imageSimilarityScore: Math.round(validated.data.imageSimilarityScore) }
        : {}),
    };
  } catch {
    return null;
  }
}
