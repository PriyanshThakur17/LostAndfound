// =============================================================================
// Campus Lost & Found Registry — Supabase Authentication Context
// Author: Parth | Roll Number: 2410998556
// =============================================================================

import { useEffect, useState, useCallback } from 'react';
import { AuthContext } from './authContextInstance';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  syncProfileApi,
  loginUser,
  logoutUser,
  requestForgotPassword,
} from '../services/api';

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(isSupabaseConfigured && supabase));
  const [authError, setAuthError] = useState('');

  const syncUserProfile = useCallback(async (activeSession, attempt = 0) => {
    if (!activeSession?.access_token) {
      setProfile(null);
      return null;
    }

    try {
      const synced = await syncProfileApi();
      setProfile(synced);
      setAuthError('');
      return synced;
    } catch (err) {
      if ((err.status === 429 || err.status >= 500) && attempt < 1) {
        await new Promise((r) => setTimeout(r, 600));
        return syncUserProfile(activeSession, attempt + 1);
      }

      setAuthError(err.message || 'Failed to load user profile.');
      if (err.status === 401 && supabase) {
        await supabase.auth.signOut().catch(() => {});
        setSession(null);
        setProfile(null);
      } else {
        setProfile((prev) => (prev?.id === activeSession.user?.id ? prev : null));
      }
      return null;
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    if (!isSupabaseConfigured || !supabase) {
      return undefined;
    }

    async function initSession() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (!mounted) return;
        const currentSession = data?.session || null;
        setSession(currentSession);
        if (currentSession) {
          await syncUserProfile(currentSession);
        }
      } catch (err) {
        if (mounted) {
          setAuthError(err.message || 'Unable to restore session.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession || null);
      if (nextSession) {
        await syncUserProfile(nextSession);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, [syncUserProfile]);

  const signUp = async ({ name, email, password }) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        data: { name: name.trim() },
        emailRedirectTo: `${window.location.origin}/auth/confirm`,
      },
    });

    if (error) {
      throw new Error(error.message || 'Registration failed.');
    }

    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('An account with that email address already exists.');
    }

    if (data?.session) {
      setSession(data.session);
      await syncUserProfile(data.session);
    }

    return {
      user: data?.user || null,
      session: data?.session || null,
      requiresEmailVerification: !data?.session,
    };
  };

  // Step 1 of Email + Password + OTP login:
  // Verifies password via backend (revokes pre-OTP token) & dispatches Email OTP.
  // Never sets an active session until Step 2 OTP verification succeeds.
  const signIn = async ({ email, password }) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const res = await loginUser({ email: normalizedEmail, password });
    return {
      requiresOtp: true,
      email: res?.data?.email || normalizedEmail,
      message:
        res?.message ||
        'Password verified. A 6-digit verification code has been sent to your email.',
    };
  };

  // Dispatches a passwordless one-time login code via Supabase Email OTP
  const requestPasswordlessOtp = async (email) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: {
        shouldCreateUser: false,
      },
    });

    if (error) {
      const msg = String(error.message || '');
      if (error.status === 429 || /rate limit|only request this after|too many/i.test(msg)) {
        throw new Error(msg || 'Please wait before requesting another verification code.');
      }
      if (/signups not allowed for otp|user not found|not allowed/i.test(msg)) {
        throw new Error('No registered confirmed account was found for that email address.');
      }
      throw new Error(msg || 'Unable to send one-time verification code.');
    }

    return {
      otpSent: true,
      email: normalizedEmail,
      message: 'A 6-digit login code has been sent to your email.',
    };
  };

  const resendVerificationEmail = async (email) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.toLowerCase().trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirm`,
      },
    });

    if (error) {
      throw new Error(error.message || 'Unable to resend verification email.');
    }
  };

  const forgotPassword = async (email) => {
    if (!supabase) {
      return requestForgotPassword(email);
    }

    const { error } = await supabase.auth.resetPasswordForEmail(
      email.toLowerCase().trim(),
      { redirectTo: `${window.location.origin}/reset-password` }
    );

    if (error) {
      throw new Error(error.message || 'Unable to send password reset email.');
    }

    return {
      success: true,
      message: 'If an account with that email exists, a password recovery link has been sent.',
    };
  };

  const updatePassword = async (newPassword) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(error.message || 'Failed to update password.');
    }
  };

  const verifyEmailOtp = async ({ email, token, type = 'signup' }) => {
    if (!supabase) {
      throw new Error('Supabase frontend environment variables are not configured.');
    }

    const { data, error } = await supabase.auth.verifyOtp({
      email: email.toLowerCase().trim(),
      token: token.trim(),
      type,
    });

    if (error) {
      const msg = String(error.message || '');
      if (/expired/i.test(msg)) {
        throw new Error('Verification code has expired. Please request a new code.');
      }
      if (error.status === 429 || /rate limit|too many/i.test(msg)) {
        throw new Error('Too many verification attempts. Please wait a moment and request a new code.');
      }
      throw new Error(msg || 'Invalid or expired verification code.');
    }

    if (data?.session) {
      setSession(data.session);
      await syncUserProfile(data.session);
    }

    return data;
  };

  const refreshProfile = useCallback(async () => {
    if (!supabase) return syncUserProfile(session);
    const { data } = await supabase.auth.getSession();
    const activeSession = data?.session || session;
    if (activeSession) {
      setSession(activeSession);
    }
    return syncUserProfile(activeSession);
  }, [session, syncUserProfile]);

  const signOut = async () => {
    try {
      if (session?.access_token) {
        await logoutUser().catch(() => {});
      }
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      setSession(null);
      setProfile(null);
    }
  };

  const value = {
    session,
    user: session?.user || null,
    profile,
    loading,
    authError,
    isConfigured: isSupabaseConfigured,
    isAuthenticated: Boolean(session?.access_token),
    isAdmin: profile?.role === 'admin',
    signUp,
    signIn,
    requestPasswordlessOtp,
    signOut,
    resendVerificationEmail,
    verifyEmailOtp,
    forgotPassword,
    updatePassword,
    refreshProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
