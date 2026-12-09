// =============================================================================
// Campus Lost & Found Registry — Supabase Authentication & Profile Controller
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Uses Supabase Auth as the sole identity provider and PostgreSQL (`profiles`)
// via Prisma for application role & profile storage.
// =============================================================================

import prisma from '../config/prisma.js';
import { getSupabaseAdmin, getSupabasePublic } from '../config/supabase.js';
import { sendWelcomeEmail } from '../services/emailService.js';
import {
  registerSchema,
  loginSchema,
  sendOtpSchema,
  verifyOtpSchema,
  forgotPasswordSchema,
  updateProfileSchema,
} from '../utils/validators.js';

function mapOtpDispatchError(otpError) {
  const msg = String(otpError?.message || '');
  const status = otpError?.status || otpError?.statusCode || 400;

  if (status === 429 || /rate limit|only request this after|too many/i.test(msg)) {
    return {
      status: 429,
      message: msg || 'Please wait before requesting another verification code.',
    };
  }
  if (/signups not allowed for otp|user not found|not allowed/i.test(msg)) {
    return {
      status: 400,
      message: 'No registered confirmed account was found for that email address.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 400,
    message: msg || 'Unable to send verification code. Please try again.',
  };
}

/**
 * POST /api/auth/register
 * Registers a user in Supabase Auth and creates a corresponding Profile row
 * with strictly the `user` role. Prevents self-promotion and duplicate emails.
 */
export const register = async (req, res, next) => {
  try {
    // Reject explicit privilege escalation attempts immediately
    if (req.body?.role !== undefined && req.body.role !== 'user') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Users cannot self-assign administrative or elevated roles.',
      });
    }

    const parsed = registerSchema.parse(req.body);
    const { name, email, password } = parsed;

    // 1. Check PostgreSQL profiles for existing account
    const existingProfile = await prisma.profile.findUnique({
      where: { email },
    });

    if (existingProfile) {
      return res.status(409).json({
        success: false,
        message: 'An account with that email address already exists.',
      });
    }

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const supabaseClient = process.env.SUPABASE_PUBLISHABLE_KEY
      ? getSupabasePublic()
      : getSupabaseAdmin();

    // 2. Create user in Supabase Auth (handles password hashing + email confirmation)
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        data: { name },
        emailRedirectTo: `${frontendUrl}/auth/confirm`,
      },
    });

    if (error) {
      const isDuplicate =
        error.status === 422 ||
        /already registered|already exists|duplicate/i.test(error.message || '');

      return res.status(isDuplicate ? 409 : error.status || 400).json({
        success: false,
        message: isDuplicate
          ? 'An account with that email address already exists.'
          : error.message || 'Registration failed.',
      });
    }

    // Supabase returns obfuscated user with empty `identities` when email is already registered
    if (!data?.user || (Array.isArray(data.user.identities) && data.user.identities.length === 0)) {
      return res.status(409).json({
        success: false,
        message: 'An account with that email address already exists.',
      });
    }

    const supabaseUser = data.user;
    const isVerified = Boolean(supabaseUser.email_confirmed_at);

    // 3. Create application profile linked to Supabase auth.users.id (UUID)
    const profile = await prisma.profile.create({
      data: {
        id: supabaseUser.id,
        email,
        name,
        role: 'user',
        emailVerified: isVerified,
        welcomeEmailSent: false,
      },
    });

    // 4. Send Resend welcome email only once and only when welcome emails are enabled.
    //    If email confirmation is pending, syncProfile() sends it after confirmation so
    //    we do not send duplicate emails during registration + confirmation.
    let welcomeEmailResult = { sent: false, reason: 'PENDING_EMAIL_VERIFICATION' };
    if (isVerified && process.env.SEND_WELCOME_EMAIL !== 'false') {
      try {
        welcomeEmailResult = await sendWelcomeEmail({ to: profile.email, name: profile.name });
        if (welcomeEmailResult.sent) {
          await prisma.profile.update({
            where: { id: profile.id },
            data: { welcomeEmailSent: true },
          });
          profile.welcomeEmailSent = true;
        }
      } catch (emailErr) {
        console.warn('[Auth] Welcome email delivery failed:', emailErr.message);
      }
    }

    return res.status(201).json({
      success: true,
      message: isVerified
        ? 'Account created successfully.'
        : 'Registration successful. Please check your email to verify your account before signing in.',
      data: {
        profile,
        requiresEmailVerification: !isVerified,
        welcomeEmailSent: Boolean(profile.welcomeEmailSent),
        ...(data.session ? { session: data.session } : {}),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/login
 * Step 1 of Email + Password + OTP login:
 * Verifies password via Supabase Auth, immediately revokes the password-only
 * session so no pre-OTP session exists, and dispatches a Supabase Email OTP.
 */
export const login = async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const supabasePublic = getSupabasePublic();
    const supabaseAdmin = getSupabaseAdmin();

    const { data, error } = await supabasePublic.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data?.user || !data?.session) {
      const unverified = /email not confirmed/i.test(error?.message || '');
      return res.status(unverified ? 403 : 401).json({
        success: false,
        message: unverified
          ? 'Please verify your email address before signing in.'
          : 'Invalid email or password.',
      });
    }

    const supabaseUser = data.user;
    const isVerified = Boolean(supabaseUser.email_confirmed_at);

    // Revoke the temporary password-only session immediately so full access
    // is never granted prior to Email OTP verification.
    if (data.session?.access_token && supabaseAdmin.auth?.admin?.signOut) {
      await supabaseAdmin.auth.admin.signOut(data.session.access_token).catch(() => {});
    }

    let profile = await prisma.profile.findUnique({
      where: { id: supabaseUser.id },
    });

    if (!profile) {
      const derivedName =
        supabaseUser.user_metadata?.name?.trim() || email.split('@')[0];
      profile = await prisma.profile.create({
        data: {
          id: supabaseUser.id,
          email,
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

    // Dispatch one-time Supabase Email OTP for Step 2 verification
    const { error: otpError } = await supabasePublic.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });

    if (otpError) {
      const mapped = mapOtpDispatchError(otpError);
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Password verified. A one-time verification code has been sent to your email.',
      data: {
        requiresOtp: true,
        otpSent: true,
        email: profile.email,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/otp/send
 * Dispatches a passwordless Supabase Email OTP to an existing registered account.
 */
export const sendLoginOtp = async (req, res, next) => {
  try {
    const { email } = sendOtpSchema.parse(req.body);
    const supabasePublic = getSupabasePublic();

    const { error } = await supabasePublic.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });

    if (error) {
      const mapped = mapOtpDispatchError(error);
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'A 6-digit verification code has been sent to your email.',
      data: {
        otpSent: true,
        email,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/otp/verify
 * Verifies a 6-digit Supabase Email OTP and returns the authenticated session
 * together with the authoritative PostgreSQL profile.
 */
export const verifyLoginOtp = async (req, res, next) => {
  try {
    const { email, token, type } = verifyOtpSchema.parse(req.body);
    const supabasePublic = getSupabasePublic();

    const { data, error } = await supabasePublic.auth.verifyOtp({
      email,
      token,
      type,
    });

    if (error || !data?.user || !data?.session) {
      const isExpired = /expired/i.test(error?.message || '');
      return res.status(401).json({
        success: false,
        code: isExpired ? 'OTP_EXPIRED' : 'OTP_INVALID',
        message: isExpired
          ? 'Verification code has expired. Please request a new code.'
          : 'Invalid verification code. Please check the 6-digit code and try again.',
      });
    }

    const supabaseUser = data.user;
    const isVerified = Boolean(supabaseUser.email_confirmed_at);

    let profile = await prisma.profile.findUnique({
      where: { id: supabaseUser.id },
    });

    if (!profile) {
      const derivedName =
        supabaseUser.user_metadata?.name?.trim() || email.split('@')[0];
      profile = await prisma.profile.create({
        data: {
          id: supabaseUser.id,
          email,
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

    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      data: {
        profile,
        session: data.session,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/sync-profile (Protected)
 * Syncs an authenticated Supabase user (e.g. after frontend signUp or email confirmation)
 * into PostgreSQL `profiles` and dispatches the welcome email once if appropriate.
 */
export const syncProfile = async (req, res, next) => {
  try {
    let profile = req.profile;

    if (
      profile.emailVerified &&
      !profile.welcomeEmailSent &&
      process.env.SEND_WELCOME_EMAIL !== 'false'
    ) {
      try {
        const emailResult = await sendWelcomeEmail({
          to: profile.email,
          name: profile.name,
        });
        if (emailResult.sent) {
          profile = await prisma.profile.update({
            where: { id: profile.id },
            data: { welcomeEmailSent: true },
          });
        }
      } catch (emailErr) {
        console.warn('[Auth] Welcome email sync warning:', emailErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      data: { profile },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/auth/me (Protected)
 * Returns only the authenticated user's own profile (profile isolation).
 */
export const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    data: { profile: req.profile },
  });
};

/**
 * PATCH /api/auth/me (Protected)
 * Updates only safe profile fields (`name`, `avatarUrl`) for the current user.
 * Explicitly blocks role or identity tampering.
 */
export const updateMe = async (req, res, next) => {
  try {
    if (req.body?.role !== undefined) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. Users cannot modify their own role.',
      });
    }

    const updates = updateProfileSchema.parse(req.body);

    const updatedProfile = await prisma.profile.update({
      where: { id: req.user.id },
      data: updates,
    });

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      data: { profile: updatedProfile },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/forgot-password
 * Triggers Supabase password recovery email without disclosing account existence.
 */
export const forgotPassword = async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const supabasePublic = getSupabasePublic();

    const { error } = await supabasePublic.auth.resetPasswordForEmail(email, {
      redirectTo: `${frontendUrl}/reset-password`,
    });

    if (error) {
      console.warn('[Auth] Password reset dispatch warning:', error.message);
    }

    return res.status(200).json({
      success: true,
      message: 'If an account with that email exists, a password recovery link has been sent.',
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/auth/logout
 * Revokes the Supabase session server-side when a Bearer token is provided.
 */
export const logout = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (token) {
      const supabaseAdmin = getSupabaseAdmin();
      await supabaseAdmin.auth.admin.signOut(token).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  } catch {
    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
    });
  }
};

/**
 * GET /api/auth/admin/verify (Protected + Admin Only)
 * Verification route demonstrating strict admin RBAC enforcement.
 */
export const verifyAdminAccess = async (req, res) => {
  return res.status(200).json({
    success: true,
    message: 'Admin authorization verified.',
    data: { profile: req.profile },
  });
};
