// =============================================================================
// Campus Lost & Found Registry — Fail-Fast PostgreSQL Database Connection
// Author: Parth | Roll Number: 2410998556
// =============================================================================

import prisma from './prisma.js';

/**
 * Verifies connectivity to Supabase PostgreSQL via Prisma before Express
 * accepts HTTP requests. Fails clearly if PostgreSQL is unreachable.
 */
export const connectDB = async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      '[DB] DATABASE_URL is not configured. Copy backend/.env.example to backend/.env and set your Supabase Pooler URI.'
    );
  }

  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    console.log('[DB] PostgreSQL connected via Prisma.');
    return prisma;
  } catch (error) {
    console.error(`[DB] PostgreSQL connection failed: ${error.message}`);
    throw error;
  }
};

/**
 * Checks whether PostgreSQL is currently reachable.
 * Used by GET /api/health.
 */
export const checkDatabaseHealth = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
};

/**
 * Gracefully closes the shared Prisma connection pool.
 */
export const disconnectDB = async () => {
  await prisma.$disconnect();
};

export default connectDB;
