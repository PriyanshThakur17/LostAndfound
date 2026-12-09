// =============================================================================
// Campus Lost & Found Registry — Member 2 Request Validation Schemas (Zod)
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================

import { z } from 'zod';

export const uuidParamSchema = z.string().uuid('Invalid identifier format.');

const notFutureDate = (dateVal) => {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return dateVal.getTime() <= endOfToday.getTime();
};

export const createItemSchema = z.object({
  type: z.enum(['lost', 'found'], {
    error: 'Item type must be either "lost" or "found".',
  }),
  title: z
    .string({ error: 'Item title is required.' })
    .trim()
    .min(2, 'Title must be at least 2 characters.')
    .max(120, 'Title cannot exceed 120 characters.'),
  category: z
    .string({ error: 'Category is required.' })
    .trim()
    .min(2, 'Category must be at least 2 characters.')
    .max(60, 'Category cannot exceed 60 characters.'),
  description: z
    .string({ error: 'Description is required.' })
    .trim()
    .min(10, 'Description must be at least 10 characters.')
    .max(2000, 'Description cannot exceed 2000 characters.'),
  location: z
    .string({ error: 'Location is required.' })
    .trim()
    .min(2, 'Location must be at least 2 characters.')
    .max(120, 'Location cannot exceed 120 characters.'),
  date: z.coerce
    .date({ error: 'Please provide a valid date.' })
    .refine(notFutureDate, 'Item date cannot be in the future.'),
});

export const updateItemSchema = z
  .object({
    type: z.enum(['lost', 'found']).optional(),
    title: z
      .string()
      .trim()
      .min(2, 'Title must be at least 2 characters.')
      .max(120, 'Title cannot exceed 120 characters.')
      .optional(),
    category: z
      .string()
      .trim()
      .min(2, 'Category must be at least 2 characters.')
      .max(60, 'Category cannot exceed 60 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .min(10, 'Description must be at least 10 characters.')
      .max(2000, 'Description cannot exceed 2000 characters.')
      .optional(),
    location: z
      .string()
      .trim()
      .min(2, 'Location must be at least 2 characters.')
      .max(120, 'Location cannot exceed 120 characters.')
      .optional(),
    date: z.coerce
      .date({ error: 'Please provide a valid date.' })
      .refine(notFutureDate, 'Item date cannot be in the future.')
      .optional(),
    status: z.enum(['Open', 'Claimed', 'Archived']).optional(),
    removeImage: z
      .union([z.boolean(), z.literal('true'), z.literal('false')])
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field must be provided.',
  });

export const listItemsQuerySchema = z.object({
  type: z.enum(['lost', 'found', 'all']).optional(),
  category: z.string().trim().max(60).optional(),
  location: z.string().trim().max(120).optional(),
  status: z.enum(['Open', 'Claimed', 'Archived', 'all']).optional(),
  search: z.string().trim().max(120).optional(),
  q: z.string().trim().max(120).optional(),
  sort: z.enum(['newest', 'oldest', 'az', 'za']).optional().default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});

export const createClaimSchema = z.object({
  itemId: z.string().uuid('A valid itemId is required.'),
  claimType: z.enum(['ownership_claim', 'found_report']).optional(),
  verificationAnswers: z
    .record(z.string(), z.unknown())
    .refine(
      (answers) =>
        Object.values(answers).some((val) =>
          typeof val === 'string' ? val.trim().length > 0 : Boolean(val)
        ),
      'Please provide verification details.'
    ),
});

export const reviewClaimSchema = z.object({
  status: z.enum(['Approved', 'Rejected'], {
    error: 'Review status must be either "Approved" or "Rejected".',
  }),
  reviewNotes: z.string().trim().max(1000).optional(),
});

export const updateNotificationSchema = z.object({
  isRead: z.boolean().optional().default(true),
});
