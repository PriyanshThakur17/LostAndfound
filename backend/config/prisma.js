// =============================================================================
// Campus Lost & Found Registry — Shared Prisma Client Singleton
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Single shared PrismaClient instance across the entire backend.
// Limits per-process pool connections cleanly for Supabase Session Pooler
// (default Supabase Nano session pool_size = 15).
// =============================================================================

import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

function buildDatabaseUrl() {
  const rawUrl = (process.env.DATABASE_URL || '').trim();
  if (!rawUrl) return undefined;

  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connection_limit')) {
      const defaultLimit = process.env.NODE_ENV === 'test' ? '3' : '4';
      parsed.searchParams.set('connection_limit', defaultLimit);
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function createPrismaClient() {
  const datasourceUrl = buildDatabaseUrl();
  return new PrismaClient({
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma = globalForPrisma.__prisma || createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__prisma = prisma;
}

export default prisma;
