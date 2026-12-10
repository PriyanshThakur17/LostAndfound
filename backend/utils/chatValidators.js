// =============================================================================
// Campus Lost & Found Registry — Chat Request Validation Schemas (Zod)
// =============================================================================

import { z } from 'zod';

export const sendMessageSchema = z.object({
  content: z
    .string({ error: 'Message text is required.' })
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(2000, 'Message cannot exceed 2000 characters.'),
});

export const reportMessageSchema = z.object({
  messageId: z.string().uuid('Invalid messageId format.').optional().nullable(),
  reason: z
    .string({ error: 'Report reason is required.' })
    .trim()
    .min(3, 'Please provide a brief reason (at least 3 characters).')
    .max(120, 'Reason cannot exceed 120 characters.'),
  details: z
    .string()
    .trim()
    .max(1000, 'Details cannot exceed 1000 characters.')
    .optional()
    .nullable(),
});

export const blockConversationSchema = z.object({
  blocked: z.boolean({ error: 'blocked boolean flag is required.' }),
});
