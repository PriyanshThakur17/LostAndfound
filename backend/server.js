// =============================================================================
// Campus Lost & Found Registry — Express Server Entry Point
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Database: Supabase PostgreSQL via Prisma (`backend/config/prisma.js`)
// Auth: Supabase Auth JWT verification (`backend/middleware/authMiddleware.js`)
//
// Startup Rule: Express does NOT accept requests until PostgreSQL connectivity
// is verified. If PostgreSQL is unavailable, startup fails clearly.
// =============================================================================

import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { validateEnv, getEnv } from './config/env.js';
import { connectDB, checkDatabaseHealth } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import itemRoutes from './routes/itemRoutes.js';
import claimRoutes from './routes/claimRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Builds and configures the Express application without starting the HTTP listener.
 */
export function createApp() {
  const env = getEnv();
  const app = express();

  // Trust Render / Netlify reverse-proxy headers so rate limiting isolates each client IP
  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Strict origin CORS configuration
  const allowedOrigins = env.frontendUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server / curl / test requests without Origin header
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        const corsErr = new Error('Origin not allowed by CORS policy.');
        corsErr.statusCode = 403;
        return callback(corsErr);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // Request rate limiters (disabled during automated Jest tests)
  if (env.nodeEnv !== 'test') {
    const apiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 1000,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) =>
        req.path === '/health' ||
        req.path === '/auth/me' ||
        req.path === '/auth/sync-profile',
      message: { success: false, message: 'Too many requests. Please try again later.' },
    });

    const authActionLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, message: 'Too many authentication attempts. Please try again later.' },
    });

    app.use('/api', apiLimiter);
    app.use('/api/auth/login', authActionLimiter);
    app.use('/api/auth/register', authActionLimiter);
    app.use('/api/auth/otp/send', authActionLimiter);
    app.use('/api/auth/otp/verify', authActionLimiter);
    app.use('/api/auth/forgot-password', authActionLimiter);
  }

  // Body parsing
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Health check endpoint — reports live PostgreSQL readiness via Prisma
  app.get('/api/health', async (_req, res) => {
    const dbConnected = await checkDatabaseHealth();
    const status = dbConnected ? 200 : 503;

    return res.status(status).json({
      success: dbConnected,
      status: dbConnected ? 'healthy' : 'unhealthy',
      server: 'running',
      database: dbConnected ? 'connected' : 'disconnected',
      orm: 'prisma',
      provider: 'postgresql',
      timestamp: new Date().toISOString(),
      service: 'Campus Lost & Found Registry API',
    });
  });

  // Mounted API routes (Parth foundation & auth)
  app.use('/api/auth', authRoutes);

  // Mounted API routes (Pukhraj — items, claims & notifications)
  app.use('/api/items', itemRoutes);
  app.use('/api/claims', claimRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/chats', chatRoutes);

  // Mounted API routes (Asnsh — Gemini AI & Admin Dashboard)
  app.use('/api/ai', aiRoutes);
  app.use('/api/admin', adminRoutes);

  // Unknown API route handler + centralized error handler
  app.use('/api/*', notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();

/**
 * Validates env, connects PostgreSQL via Prisma (fail-fast), and starts listening.
 */
export async function startServer() {
  validateEnv();
  await connectDB();

  const { port, nodeEnv } = getEnv();
  return app.listen(port, () => {
    console.log(`[Server] Running in ${nodeEnv} mode on port ${port}`);
  });
}

// Start server only when executed directly (never on import in Jest)
const isMain =
  process.argv[1] && path.resolve(__filename) === path.resolve(process.argv[1]);

if (isMain && process.env.NODE_ENV !== 'test') {
  startServer().catch((err) => {
    console.error(`[Startup Failed] ${err.message}`);
    process.exit(1);
  });
}

export default app;
