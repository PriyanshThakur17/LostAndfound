// =============================================================================
// Campus Lost & Found Registry — Authentication & Authorization Middleware
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// - Verifies Supabase-issued Bearer JWTs via Supabase Auth (`getUser`).
// - Loads authoritative user role from PostgreSQL (`public.profiles`).
// - Never trusts user IDs or roles sent by the client.
// - Enforces Role-Based Access Control (`user`, `admin`).
// =============================================================================

import prisma from '../config/prisma.js';
import { getSupabaseAdmin } from '../config/supabase.js';

/**
 * Decodes the JWT payload after Supabase has verified signature and expiry.
 * Returns null for non-JWT test tokens or malformed strings.
 */
function decodeVerifiedJwtPayload(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Verifies the Bearer access token from Authorization header using Supabase Auth
 * and attaches `req.user` and `req.profile` from PostgreSQL.
 * Blocks password-only Supabase JWTs that have not completed email OTP verification.
 */
export const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Missing Bearer access token.',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Empty Bearer access token.',
      });
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data, error } = await supabaseAdmin.auth.getUser(token);

    if (error || !data?.user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired access token. Please sign in again.',
      });
    }

    const jwtPayload = decodeVerifiedJwtPayload(token);
    if (jwtPayload && Array.isArray(jwtPayload.amr)) {
      const methods = jwtPayload.amr.map((entry) => entry?.method).filter(Boolean);
      const hasOtpOrSecondFactor =
        jwtPayload.aal === 'aal2' ||
        methods.some((m) => ['otp', 'recovery', 'mfa', 'magiclink'].includes(m));
      const isPasswordOnly = methods.includes('password') && !hasOtpOrSecondFactor;

      if (isPasswordOnly) {
        return res.status(401).json({
          success: false,
          code: 'OTP_VERIFICATION_REQUIRED',
          message: 'Email OTP verification is required before accessing protected resources.',
        });
      }
    }

    const supabaseUser = data.user;
    const isVerified = Boolean(supabaseUser.email_confirmed_at);

    let profile = await prisma.profile.findUnique({
      where: { id: supabaseUser.id },
    });

    // Safe JIT profile provisioning if user signed up via Supabase frontend directly
    // Always defaults role strictly to 'user' — never reads client metadata for role.
    if (!profile) {
      const normalizedEmail = (supabaseUser.email || '').toLowerCase().trim();
      const rawName = supabaseUser.user_metadata?.name;
      const derivedName =
        typeof rawName === 'string' && rawName.trim().length >= 2
          ? rawName.trim().slice(0, 60)
          : normalizedEmail.split('@')[0] || 'Campus Member';

      profile = await prisma.profile.create({
        data: {
          id: supabaseUser.id,
          email: normalizedEmail,
          name: derivedName,
          role: 'user',
          emailVerified: isVerified,
          welcomeEmailSent: false,
        },
      });
    } else if (profile.emailVerified !== isVerified) {
      profile = await prisma.profile.update({
        where: { id: profile.id },
        data: { emailVerified: isVerified },
      });
    }

    if (profile.isActive === false) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_DEACTIVATED',
        message: 'Your account has been suspended or deactivated by an administrator.',
      });
    }

    req.user = {
      id: profile.id,
      email: profile.email,
      name: profile.name,
      role: profile.role,
      emailVerified: profile.emailVerified,
      isActive: profile.isActive !== false,
    };
    req.profile = profile;
    req.accessToken = token;

    return next();
  } catch (err) {
    return next(err);
  }
};

/**
 * Role-based authorization middleware. Must run AFTER `protect`.
 * Returns 403 Forbidden if the authenticated user's PostgreSQL role is not permitted.
 *
 * @param {...('user'|'admin')} allowedRoles
 */
export const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access forbidden. Role '${req.user.role}' is not authorized for this action.`,
      });
    }

    return next();
  };
};

// Convenience aliases for Pukhraj & Asnsh route definitions
export const authenticate = protect;
export const requireAuth = protect;
export default protect;
