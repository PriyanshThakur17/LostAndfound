// =============================================================================
// Campus Lost & Found Registry — Member 3 & Admin Validation Schemas (Zod)
// =============================================================================

import { z } from 'zod';
import { ITEM_STATUS_VALUES } from './member2Validators.js';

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
  brand: z.string().trim().max(80).optional().nullable(),
  model: z.string().trim().max(80).optional().nullable(),
  color: z.string().trim().max(60).optional().nullable(),
  distinguishingFeatures: z.string().trim().max(300).optional().nullable(),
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
  imageSimilarityScore: z.coerce.number().min(0).max(100).optional(),
});

export const adminPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminItemsQuerySchema = adminPaginationSchema.extend({
  type: z.enum(['lost', 'found', 'all']).optional().default('all'),
  category: z.string().trim().max(60).optional(),
  status: z.enum([...ITEM_STATUS_VALUES, 'all']).optional().default('all'),
  search: z.string().trim().max(120).optional(),
  reporter: z.string().trim().max(120).optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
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
  status: z.enum(['active', 'inactive', 'all']).optional().default('all'),
  search: z.string().trim().max(120).optional(),
});

export const adminMatchesQuerySchema = adminPaginationSchema.extend({
  status: z.enum(['Pending', 'Confirmed', 'Dismissed', 'all']).optional().default('all'),
});

export const createAdminUserSchema = z.object({
  name: z
    .string({ error: 'Name is required.' })
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(60, 'Name cannot exceed 60 characters.'),
  email: z
    .string({ error: 'Valid email is required.' })
    .trim()
    .email('Please provide a valid email address.')
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(100, 'Password cannot exceed 100 characters.')
    .optional()
    .or(z.literal('')),
  role: z.enum(['user', 'admin']).default('user'),
  sendInvite: z.boolean().optional().default(false),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(['user', 'admin'], {
    error: 'Role must be either "user" or "admin".',
  }),
});

export const updateUserStatusSchema = z.object({
  isActive: z.boolean({ error: 'isActive boolean flag is required.' }),
});

export const updateMatchStatusSchema = z.object({
  matchStatus: z.enum(['Pending', 'Confirmed', 'Dismissed'], {
    error: 'Match status must be "Pending", "Confirmed", or "Dismissed".',
  }),
});

export const adminUpdateItemStatusSchema = z.object({
  status: z.enum(ITEM_STATUS_VALUES, {
    error: `Status must be one of: ${ITEM_STATUS_VALUES.join(', ')}.`,
  }),
  reason: z.string().trim().max(300).optional(),
});

export const adminReportsQuerySchema = adminPaginationSchema.extend({
  status: z
    .enum(['Open', 'Reviewed', 'Dismissed', 'ActionTaken', 'all'])
    .optional()
    .default('all'),
});

export const adminModerateReportSchema = z.object({
  status: z.enum(['Open', 'Reviewed', 'Dismissed', 'ActionTaken']),
  action: z.enum(['none', 'hide_message', 'close_conversation']).optional().default('none'),
  adminNotes: z.string().trim().max(500).optional().nullable(),
});

export const adminAuditLogsQuerySchema = adminPaginationSchema.extend({
  action: z.string().trim().max(80).optional(),
  targetType: z.string().trim().max(40).optional(),
});
