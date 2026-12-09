// =============================================================================
// Campus Lost & Found Registry — Shared Prisma Client Singleton
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Single shared PrismaClient instance across the entire backend.
// Pukhraj & Asnsh: Import `prisma` from this module — never instantiate
// `new PrismaClient()` in controllers or services.
// =============================================================================

import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__prisma = prisma;
}

export default prisma;
