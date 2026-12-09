// =============================================================================
// Campus Lost & Found Registry — Member 3 Request & AI Validation Schemas (Zod)
// =============================================================================

import { z } from 'zod';

export const ALLOWED_CATEGORIES = [
  'Electronics',
  'Documents',
  'Accessories',
  'Books',
  'Clothing',
  'Bags',
  'Keys',
  'Other',
];

/**
 * Validates structured JSON returned by Gemini image classification.
 */
export const geminiClassificationSchema = z.object({
  category: z.string().trim().min(1),
  description: z.string().trim().min(3).max(500),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .min(1)
    .max(10)
    .default([]),
  confidence: z.coerce.number().min(0).max(1),
});

/**
 * Validates structured JSON returned by Gemini semantic pair comparison.
 */
export const geminiPairComparisonSchema = z.object({
  matchScore: z.coerce.number().min(0).max(100),
  reasons: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
});

export const adminPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminItemsQuerySchema = adminPaginationSchema.extend({
  type: z.enum(['lost', 'found', 'all']).optional().default('all'),
  category: z.string().trim().max(60).optional(),
  status: z.enum(['Open', 'Claimed', 'Archived', 'all']).optional().default('all'),
  search: z.string().trim().max(120).optional(),
});

export const adminClaimsQuerySchema = adminPaginationSchema.extend({
  status: z
    .enum(['Pending', 'Approved', 'Rejected', 'resolved', 'all'])
    .optional()
    .default('all'),
  search: z.string().trim().max(120).optional(),
});

export const adminUsersQuerySchema = adminPaginationSchema.extend({
  role: z.enum(['user', 'admin', 'all']).optional().default('all'),
  search: z.string().trim().max(120).optional(),
});

export const adminMatchesQuerySchema = adminPaginationSchema.extend({
  status: z.enum(['Pending', 'Confirmed', 'Dismissed', 'all']).optional().default('all'),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(['user', 'admin'], {
    error: 'Role must be either "user" or "admin".',
  }),
});

export const updateMatchStatusSchema = z.object({
  matchStatus: z.enum(['Pending', 'Confirmed', 'Dismissed'], {
    error: 'Match status must be "Pending", "Confirmed", or "Dismissed".',
  }),
});
