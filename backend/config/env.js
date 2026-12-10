// =============================================================================
// Campus Lost & Found Registry — Environment Configuration & Validation
// Author: Parth | Roll Number: 2410998556
// =============================================================================

import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env first, then root .env without overwriting already-set env vars
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  FRONTEND_URL: z
    .string()
    .default('http://localhost:5173')
    .refine(
      (val) =>
        val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .every((origin) => {
            try {
              const parsed = new URL(origin);
              return parsed.protocol === 'http:' || parsed.protocol === 'https:';
            } catch {
              return false;
            }
          }),
      'FRONTEND_URL must contain valid http(s) URL(s)'
    ),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().optional(),
  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1, 'SUPABASE_SECRET_KEY is required'),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  SEND_WELCOME_EMAIL: z.enum(['true', 'false']).default('true'),
  ENABLE_MATCH_CLAIM_EMAILS: z.enum(['true', 'false']).default('false'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  AI_MATCH_THRESHOLD: z.coerce.number().min(0).max(100).default(60),
  AI_STRONG_MATCH_THRESHOLD: z.coerce.number().min(0).max(100).default(80),
  AI_MATCH_NOTIFY_THRESHOLD: z.coerce.number().min(0).max(100).default(60),
});

/**
 * Validates required environment variables on startup.
 * Fails fast in development/production without exposing secret values.
 */
export function validateEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const missingKeys = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`
    );
    throw new Error(
      `[Env] Invalid or missing backend environment configuration:\n  - ${missingKeys.join('\n  - ')}`
    );
  }
  return parsed.data;
}

export const getEnv = () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL || '',
  directUrl: process.env.DIRECT_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'Campus Lost & Found <onboarding@resend.dev>',
  sendWelcomeEmail: process.env.SEND_WELCOME_EMAIL !== 'false',
  enableMatchClaimEmails: process.env.ENABLE_MATCH_CLAIM_EMAILS === 'true',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: (process.env.GEMINI_MODEL || '').trim() || 'gemini-3.5-flash-lite',
  aiMatchThreshold: Number(process.env.AI_MATCH_THRESHOLD) || 60,
  aiStrongMatchThreshold: Number(process.env.AI_STRONG_MATCH_THRESHOLD) || 80,
  aiMatchNotifyThreshold: Number(process.env.AI_MATCH_NOTIFY_THRESHOLD) || 60,
});
