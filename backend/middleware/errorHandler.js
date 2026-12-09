// =============================================================================
// Campus Lost & Found Registry — Centralized Express Error Handling Middleware
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Formats Zod, Prisma, malformed JSON, and application errors cleanly without
// leaking secrets, database URLs, or production stack traces.
// =============================================================================

import { ZodError } from 'zod';

/**
 * 404 handler for unknown /api/* endpoints.
 */
export const notFound = (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint '${req.method} ${req.originalUrl}' not found.`,
  });
};

/**
 * Global Express error middleware.
 */
export const errorHandler = (err, _req, res, _next) => {
  if (process.env.NODE_ENV !== 'test') {
    console.error('[API Error]:', err.message || 'Unknown error');
  }

  // Zod validation error
  if (err instanceof ZodError) {
    const messages = err.issues.map((issue) => issue.message);
    return res.status(400).json({
      success: false,
      message: messages.join(' '),
      errors: messages,
    });
  }

  // Malformed JSON request body
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON request payload.',
    });
  }

  // Prisma known request errors
  if (err.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'field';
    return res.status(409).json({
      success: false,
      message: `A record with that ${target} already exists.`,
    });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      message: 'Requested resource was not found.',
    });
  }

  if (err.code === 'P2003') {
    return res.status(400).json({
      success: false,
      message: 'Invalid reference ID provided.',
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error.'
      : err.message || 'Internal server error.';

  return res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
