// =============================================================================
// Campus Lost & Found Registry — Supabase Authentication Page
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Supports:
//   - /login            (Email + Password sign-in)
//   - /register         (Registration with automatic 'user' role)
//   - /forgot-password  (Send Supabase recovery email)
//   - /reset-password   (Set new password from recovery session)
//   - /auth/confirm     (Handle email confirmation redirect & profile sync)
// =============================================================================

import { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { supabase } from '../lib/supabase';

function parseSupabaseCallbackParams(search, hash) {
  const searchParams = new URLSearchParams(search || '');
  const hashString = (hash || '').startsWith('#') ? hash.slice(1) : hash || '';
  const hashParams = new URLSearchParams(hashString);
  const get = (key) => searchParams.get(key) || hashParams.get(key) || '';
  return {
    error: get('error'),
    errorCode: get('error_code'),
    errorDescription: get('error_description'),
    code: get('code'),
    tokenHash: get('token_hash'),
    type: get('type'),
    accessToken: get('access_token'),
    refreshToken: get('refresh_token'),
  };
}

const Auth = ({ defaultMode = 'login' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    isAuthenticated,
    isConfigured,
    profile,
    user,
    loading: authLoading,
    signUp,
    signIn,
    requestPasswordlessOtp,
    signOut,
    resendVerificationEmail,
    verifyEmailOtp,
    forgotPassword,
    updatePassword,
    refreshProfile,
  } = useAuth();

  const deriveMode = () => {
    if (location.pathname === '/register') return 'register';
    if (location.pathname === '/forgot-password') return 'forgot-password';
    if (location.pathname === '/reset-password') return 'reset-password';
    if (location.pathname === '/auth/confirm') return 'confirm';
    if (location.pathname === '/login') return 'login';
    return defaultMode;
  };

  const mode = deriveMode();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [confirmChecking, setConfirmChecking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Two-step Password+OTP and Alternative Passwordless Email OTP state (on /login)
  const [loginMethod, setLoginMethod] = useState('password'); // 'password' | 'passwordless'
  const [otpChallenge, setOtpChallenge] = useState(null); // { email, flow: 'password-otp' | 'passwordless-otp' }
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Handle Supabase email confirmation & password recovery callbacks (/auth/confirm, /reset-password)
  useEffect(() => {
    if (mode !== 'confirm' && mode !== 'reset-password') return;

    let active = true;
    async function handleCallback() {
      const cb = parseSupabaseCallbackParams(location.search, location.hash);

      if (cb.error || cb.errorCode) {
        const isExpired =
          cb.errorCode === 'otp_expired' || /expired/i.test(cb.errorDescription || '');
        if (active) {
          setSuccessMessage('');
          setServerError(
            isExpired
              ? mode === 'reset-password'
                ? 'This password reset link has expired or was already used. Please request a new reset link.'
                : 'This email verification link has expired or was already used. Request a new verification email or enter your 6-digit OTP code below.'
              : cb.errorDescription || 'Verification link is invalid or has expired.'
          );
        }
        return;
      }

      if (!supabase) {
        if (active && mode === 'confirm') {
          setServerError('Supabase configuration is missing.');
        }
        return;
      }

      const hasCallbackTokens = Boolean(
        cb.code || (cb.tokenHash && cb.type) || (cb.accessToken && cb.refreshToken)
      );

      if (mode === 'confirm') setConfirmChecking(true);

      try {
        if (cb.code) {
          const { error } = await supabase.auth.exchangeCodeForSession(cb.code);
          if (error) throw error;
        } else if (cb.tokenHash && cb.type) {
          const { error } = await supabase.auth.verifyOtp({
            token_hash: cb.tokenHash,
            type: cb.type,
          });
          if (error) throw error;
        } else if (cb.accessToken && cb.refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: cb.accessToken,
            refresh_token: cb.refreshToken,
          });
          if (error) throw error;
        }

        if (mode === 'confirm') {
          const { data: sessionData } = await supabase.auth.getSession();
          if (sessionData?.session?.access_token) {
            await refreshProfile();
            if (active) {
              setSuccessMessage('Email verified successfully! Your account is now active.');
            }
          } else if (!hasCallbackTokens && active) {
            setServerError(
              'No active verification token was found in this link. Enter your email and 6-digit OTP code below, or resend the verification link.'
            );
          }
        }
      } catch (err) {
        if (active) {
          setSuccessMessage('');
          setServerError(err.message || 'Verification link is invalid or has expired.');
        }
      } finally {
        if (active && mode === 'confirm') setConfirmChecking(false);
      }
    }

    handleCallback();
    return () => {
      active = false;
    };
  }, [mode, location.search, location.hash, refreshProfile]);

  const handleSwitchMode = (targetPath) => {
    setErrors({});
    setServerError('');
    setSuccessMessage('');
    setPendingConfirmationEmail('');
    setOtpChallenge(null);
    setLoginOtpCode('');
    setLoginMethod('password');
    navigate(targetPath);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
    if (serverError) setServerError('');
    if (successMessage) setSuccessMessage('');
  };

  const validate = () => {
    const newErrors = {};

    if (mode === 'register') {
      if (!formData.name.trim()) {
        newErrors.name = 'Full name is required.';
      } else if (formData.name.trim().length < 2) {
        newErrors.name = 'Name must be at least 2 characters.';
      }
    }

    if (mode === 'login' || mode === 'register' || mode === 'forgot-password') {
      if (!formData.email.trim()) {
        newErrors.email = 'Email address is required.';
      } else if (!/^\S+@\S+\.\S+$/.test(formData.email.trim())) {
        newErrors.email = 'Please provide a valid email address.';
      }
    }

    if (mode === 'login' && loginMethod === 'password') {
      if (!formData.password) {
        newErrors.password = 'Password is required.';
      }
    }

    if (mode === 'register' || mode === 'reset-password') {
      if (!formData.password) {
        newErrors.password = 'Password is required.';
      } else if (formData.password.length < 8) {
        newErrors.password = 'Password must be at least 8 characters.';
      }
    }

    if (mode === 'register' || mode === 'reset-password') {
      if (!formData.confirmPassword) {
        newErrors.confirmPassword = 'Please confirm your password.';
      } else if (formData.password !== formData.confirmPassword) {
        newErrors.confirmPassword = 'Passwords do not match.';
      }
    }

    return newErrors;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    setSuccessMessage('');

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'register') {
        const result = await signUp({
          name: formData.name,
          email: formData.email,
          password: formData.password,
        });

        if (result.requiresEmailVerification) {
          setPendingConfirmationEmail(formData.email.toLowerCase().trim());
          setSuccessMessage(
            'Account created! Please open the verification link sent to your email before signing in.'
          );
        } else {
          setSuccessMessage('Account registered successfully!');
          const destination = location.state?.from?.pathname || '/items';
          setTimeout(() => navigate(destination, { replace: true }), 600);
        }
      } else if (mode === 'login') {
        if (loginMethod === 'password') {
          const result = await signIn({
            email: formData.email,
            password: formData.password,
          });
          setOtpChallenge({ email: result.email, flow: 'password-otp' });
          setLoginOtpCode('');
          setResendCooldown(60);
          setSuccessMessage(
            result.message ||
              `Password verified. A 6-digit verification code has been sent to ${result.email}.`
          );
        } else {
          const result = await requestPasswordlessOtp(formData.email);
          setOtpChallenge({ email: result.email, flow: 'passwordless-otp' });
          setLoginOtpCode('');
          setResendCooldown(60);
          setSuccessMessage(
            result.message || `A 6-digit login code has been sent to ${result.email}.`
          );
        }
      } else if (mode === 'forgot-password') {
        const res = await forgotPassword(formData.email);
        setSuccessMessage(res.message);
      } else if (mode === 'reset-password') {
        await updatePassword(formData.password);
        await signOut();
        setSuccessMessage('Password updated successfully! Please sign in with your new password.');
        setTimeout(() => navigate('/login', { replace: true }), 1000);
      }
    } catch (err) {
      const msg = err.message || 'Authentication request failed.';
      if (/email not confirmed/i.test(msg)) {
        setPendingConfirmationEmail(formData.email.toLowerCase().trim());
      }
      setServerError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const emailToResend = pendingConfirmationEmail || otpEmail.trim() || formData.email.trim();
    if (!emailToResend) {
      setServerError('Please enter your email address to resend the verification email.');
      return;
    }

    setIsSubmitting(true);
    setServerError('');
    try {
      await resendVerificationEmail(emailToResend);
      setSuccessMessage(`Verification email resent to ${emailToResend}.`);
    } catch (err) {
      setServerError(err.message || 'Could not resend verification email.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const emailToVerify = pendingConfirmationEmail || otpEmail.trim() || formData.email.trim();
    const token = otpCode.trim();

    if (!emailToVerify) {
      setServerError('Please enter the email address associated with your account.');
      return;
    }
    if (!/^\d{6}$/.test(token)) {
      setServerError('Please enter the 6-digit verification code from your email.');
      return;
    }

    setIsSubmitting(true);
    setServerError('');
    try {
      await verifyEmailOtp({ email: emailToVerify, token, type: 'signup' });
      setSuccessMessage('Email verified successfully! Your account is now active.');
      setPendingConfirmationEmail('');
      setOtpCode('');
    } catch (err) {
      setServerError(err.message || 'Invalid or expired 6-digit verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyLoginOtp = async (e) => {
    e.preventDefault();
    if (!otpChallenge?.email) return;

    const cleanCode = loginOtpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setServerError('Please enter the valid 6-digit numeric verification code sent to your email.');
      return;
    }

    setIsSubmitting(true);
    setServerError('');
    setSuccessMessage('');
    try {
      await verifyEmailOtp({
        email: otpChallenge.email,
        token: cleanCode,
        type: 'email',
      });
      setOtpChallenge(null);
      setLoginOtpCode('');
      const destination = location.state?.from?.pathname || '/items';
      navigate(destination, { replace: true });
    } catch (err) {
      setServerError(err.message || 'Invalid or expired 6-digit verification code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendLoginOtp = async () => {
    if (!otpChallenge?.email || resendCooldown > 0) return;
    setIsSubmitting(true);
    setServerError('');
    setSuccessMessage('');
    try {
      await requestPasswordlessOtp(otpChallenge.email);
      setResendCooldown(60);
      setSuccessMessage(`A fresh 6-digit verification code has been sent to ${otpChallenge.email}.`);
    } catch (err) {
      setServerError(err.message || 'Could not resend verification code. Please try again later.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setIsSubmitting(true);
    await signOut();
    setIsSubmitting(false);
    setSuccessMessage('Signed out successfully.');
  };

  if (mode === 'confirm') {
    return (
      <main className="page auth-page">
        <div className="auth-card">
          <div className="auth-header">
            <h1 className="auth-title">Email Verification</h1>
            <p className="auth-subtitle">Confirming your campus account with Supabase Auth.</p>
          </div>
          {confirmChecking && (
            <div className="alert alert-info" role="status" style={{ marginBottom: '1rem' }}>
              <span className="alert-text">Verifying your confirmation link…</span>
            </div>
          )}
          {serverError && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
              <span className="alert-icon">⚠️</span>
              <span className="alert-text">{serverError}</span>
            </div>
          )}
          {successMessage && (
            <div className="alert alert-success" role="alert" style={{ marginBottom: '1rem' }}>
              <span className="alert-icon">✓</span>
              <span className="alert-text">{successMessage}</span>
            </div>
          )}

          {!isAuthenticated && !successMessage && (
            <form onSubmit={handleVerifyOtp} className="auth-form" style={{ marginTop: '0.75rem' }}>
              <div className="form-field">
                <label htmlFor="confirm-otp-email" className="form-label">
                  Email Address
                </label>
                <input
                  id="confirm-otp-email"
                  type="email"
                  className="form-input"
                  placeholder="name@campus.edu"
                  value={otpEmail}
                  onChange={(e) => setOtpEmail(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
              <div className="form-field">
                <label htmlFor="confirm-otp-code" className="form-label">
                  6-Digit Verification Code (if provided in email)
                </label>
                <input
                  id="confirm-otp-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="form-input"
                  placeholder="123456"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={isSubmitting || !isConfigured}
                >
                  {isSubmitting ? 'Verifying…' : 'Verify 6-Digit Code'}
                </button>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={handleResendVerification}
                  disabled={isSubmitting || !isConfigured}
                >
                  📧 Resend Link
                </button>
              </div>
            </form>
          )}

          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', marginTop: '1.25rem' }}>
            <Link to={isAuthenticated ? '/items' : '/login'} className="btn btn--primary">
              {isAuthenticated ? 'Browse Campus Items' : 'Proceed to Sign In'}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page auth-page">
      <div className="auth-card">
        {!isConfigured && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1.25rem' }}>
            <span className="alert-icon">⚠️</span>
            <span className="alert-text">
              Supabase environment variables are missing. Configure <code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in <code>.env.local</code>.
            </span>
          </div>
        )}

        {!authLoading && isAuthenticated && (
          <div
            className="auth-signed-in-banner"
            style={{
              background: '#EFF6FF',
              border: '1px solid #BFDBFE',
              borderRadius: '8px',
              padding: '0.85rem 1rem',
              marginBottom: '1.5rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: '0.9rem', color: '#1E40AF' }}>
              <span>👤 Signed in as: </span>
              <strong>{profile?.name || user?.email}</strong> ({profile?.email || user?.email})
            </div>
            <button
              type="button"
              className="btn btn--outline"
              style={{ padding: '0.25rem 0.65rem', fontSize: '0.8rem', borderColor: '#93C5FD' }}
              onClick={handleLogout}
              disabled={isSubmitting}
            >
              Sign Out
            </button>
          </div>
        )}

        {(mode === 'login' || mode === 'register') && (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              id="tab-login"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'auth-tab--active' : ''}`}
              onClick={() => handleSwitchMode('/login')}
            >
              🔐 Sign In
            </button>
            <button
              type="button"
              role="tab"
              id="tab-register"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'auth-tab--active' : ''}`}
              onClick={() => handleSwitchMode('/register')}
            >
              ✨ Create Account
            </button>
          </div>
        )}

        <div className="auth-header">
          <h1 className="auth-title">
            {mode === 'register' && 'Create Campus Account'}
            {mode === 'login' && (otpChallenge ? 'Verify One-Time Code' : loginMethod === 'passwordless' ? 'Passwordless Email Login' : 'Welcome Back')}
            {mode === 'forgot-password' && 'Recover Password'}
            {mode === 'reset-password' && 'Set New Password'}
          </h1>
          <p className="auth-subtitle">
            {mode === 'register' && 'Register with your email to report and claim lost campus items.'}
            {mode === 'login' &&
              (otpChallenge
                ? `Enter the 6-digit verification code sent to ${otpChallenge.email}.`
                : loginMethod === 'passwordless'
                ? 'Sign in without a password using a one-time email verification code.'
                : 'Enter your password, then confirm with a one-time email verification code.')}
            {mode === 'forgot-password' && 'Enter your email address to receive a password reset link.'}
            {mode === 'reset-password' && 'Choose a new password of at least 8 characters.'}
          </p>
        </div>

        {successMessage && (
          <div className="alert alert-success" role="alert" style={{ marginBottom: '1.25rem' }}>
            <span className="alert-icon">✓</span>
            <span className="alert-text">{successMessage}</span>
          </div>
        )}

        {serverError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: '1.25rem' }}>
            <span className="alert-icon">⚠️</span>
            <span className="alert-text">{serverError}</span>
          </div>
        )}

        {pendingConfirmationEmail && (
          <div
            style={{
              marginBottom: '1.25rem',
              padding: '0.9rem',
              borderRadius: '8px',
              border: '1px solid #BFDBFE',
              background: '#F8FAFC',
            }}
          >
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.65rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                aria-label="6-digit email verification code"
                className="form-input"
                placeholder="Enter 6-digit OTP code (optional)"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                disabled={isSubmitting}
                style={{ flex: '1 1 180px' }}
              />
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleVerifyOtp}
                disabled={isSubmitting || !otpCode.trim()}
              >
                Verify OTP
              </button>
            </div>
            <button
              type="button"
              className="btn btn--outline btn--full"
              onClick={handleResendVerification}
              disabled={isSubmitting}
            >
              📧 Resend Verification Email
            </button>
          </div>
        )}

        {mode === 'login' && otpChallenge ? (
          <form onSubmit={handleVerifyLoginOtp} id="login-otp-panel" className="auth-form" noValidate>
            <div
              style={{
                padding: '0.85rem 1rem',
                borderRadius: '8px',
                border: '1px solid #BFDBFE',
                background: '#EFF6FF',
                color: '#1E3A8A',
                fontSize: '0.88rem',
                marginBottom: '1rem',
              }}
            >
              {otpChallenge.flow === 'password-otp'
                ? 'Step 2 of 2: Password verified. Session access will be granted only after OTP verification.'
                : 'Passwordless OTP Login: Enter the 6-digit code sent to your email.'}
            </div>

            <div className="form-field">
              <label htmlFor="login-otp-code" className="form-label">
                6-Digit Verification Code <span className="form-required">*</span>
              </label>
              <input
                id="login-otp-code"
                name="loginOtpCode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                className="form-input"
                placeholder="123456"
                value={loginOtpCode}
                onChange={(e) => {
                  setLoginOtpCode(e.target.value);
                  if (serverError) setServerError('');
                }}
                disabled={isSubmitting}
              />
            </div>

            <button
              type="submit"
              id="verify-login-otp-btn"
              className="btn btn--primary btn--full auth-submit-btn"
              disabled={isSubmitting || !isConfigured}
            >
              {isSubmitting ? 'Verifying Code…' : '✓ Verify & Sign In'}
            </button>

            <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                id="resend-login-otp-btn"
                className="btn btn--outline"
                style={{ flex: '1 1 160px' }}
                onClick={handleResendLoginOtp}
                disabled={isSubmitting || resendCooldown > 0}
              >
                {resendCooldown > 0 ? `Resend Code (${resendCooldown}s)` : '📧 Resend Code'}
              </button>
              <button
                type="button"
                id="cancel-login-otp-btn"
                className="btn btn--outline"
                style={{ flex: '1 1 120px' }}
                onClick={() => {
                  setOtpChallenge(null);
                  setLoginOtpCode('');
                  setServerError('');
                  setSuccessMessage('');
                }}
                disabled={isSubmitting}
              >
                ← Back
              </button>
            </div>
          </form>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              {mode === 'register' && (
                <div className={`form-field ${errors.name ? 'form-field--error' : ''}`}>
                  <label htmlFor="auth-name" className="form-label">
                    Full Name <span className="form-required">*</span>
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    className="form-input"
                    placeholder="Your full name"
                    value={formData.name}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    autoComplete="name"
                  />
                  {errors.name && <p className="form-error">⚠️ {errors.name}</p>}
                </div>
              )}

              {(mode === 'login' || mode === 'register' || mode === 'forgot-password') && (
                <div className={`form-field ${errors.email ? 'form-field--error' : ''}`}>
                  <label htmlFor="auth-email" className="form-label">
                    Email Address <span className="form-required">*</span>
                  </label>
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    className="form-input"
                    placeholder="name@campus.edu"
                    value={formData.email}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    autoComplete="email"
                  />
                  {errors.email && <p className="form-error">⚠️ {errors.email}</p>}
                </div>
              )}

              {((mode === 'login' && loginMethod === 'password') ||
                mode === 'register' ||
                mode === 'reset-password') && (
                <div className={`form-field ${errors.password ? 'form-field--error' : ''}`}>
                  <label htmlFor="auth-password" className="form-label">
                    Password <span className="form-required">*</span>
                  </label>
                  <input
                    id="auth-password"
                    name="password"
                    type="password"
                    className="form-input"
                    placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                    value={formData.password}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                  {errors.password && <p className="form-error">⚠️ {errors.password}</p>}
                </div>
              )}

              {(mode === 'register' || mode === 'reset-password') && (
                <div className={`form-field ${errors.confirmPassword ? 'form-field--error' : ''}`}>
                  <label htmlFor="auth-confirm-password" className="form-label">
                    Confirm Password <span className="form-required">*</span>
                  </label>
                  <input
                    id="auth-confirm-password"
                    name="confirmPassword"
                    type="password"
                    className="form-input"
                    placeholder="Re-enter your password"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    disabled={isSubmitting}
                    autoComplete="new-password"
                  />
                  {errors.confirmPassword && (
                    <p className="form-error">⚠️ {errors.confirmPassword}</p>
                  )}
                </div>
              )}

              {mode === 'login' && loginMethod === 'password' && (
                <div style={{ textAlign: 'right', marginBottom: '0.75rem' }}>
                  <Link
                    to="/forgot-password"
                    className="auth-switch-link"
                    style={{ fontSize: '0.85rem' }}
                  >
                    Forgot password?
                  </Link>
                </div>
              )}

              <button
                type="submit"
                id="auth-submit"
                className="btn btn--primary btn--full auth-submit-btn"
                disabled={isSubmitting || !isConfigured}
              >
                {isSubmitting
                  ? 'Processing...'
                  : mode === 'register'
                  ? 'Create Account'
                  : mode === 'login'
                  ? loginMethod === 'passwordless'
                    ? '📧 Send Login OTP Code'
                    : 'Continue with Email OTP →'
                  : mode === 'forgot-password'
                  ? 'Send Reset Link'
                  : 'Update Password'}
              </button>
            </form>

            {mode === 'login' && (
              <div style={{ marginTop: '1rem', textAlign: 'center' }}>
                <div className="auth-demo-divider">
                  <span>or</span>
                </div>
                {loginMethod === 'password' ? (
                  <button
                    type="button"
                    id="try-another-way-btn"
                    className="btn btn--outline btn--full"
                    onClick={() => {
                      setLoginMethod('passwordless');
                      setErrors({});
                      setServerError('');
                      setSuccessMessage('');
                    }}
                    disabled={isSubmitting}
                  >
                    🔑 Try another way to log in
                  </button>
                ) : (
                  <button
                    type="button"
                    id="use-password-login-btn"
                    className="btn btn--outline btn--full"
                    onClick={() => {
                      setLoginMethod('password');
                      setErrors({});
                      setServerError('');
                      setSuccessMessage('');
                    }}
                    disabled={isSubmitting}
                  >
                    🔐 Use password + verification code instead
                  </button>
                )}
              </div>
            )}
          </>
        )}

        <div className="auth-footer">
          {mode === 'login' && (
            <p>
              Don&apos;t have an account yet?{' '}
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => handleSwitchMode('/register')}
              >
                Register here
              </button>
            </p>
          )}
          {mode === 'register' && (
            <p>
              Already registered?{' '}
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => handleSwitchMode('/login')}
              >
                Sign in here
              </button>
            </p>
          )}
          {(mode === 'forgot-password' || mode === 'reset-password') && (
            <p>
              Remembered your password?{' '}
              <button
                type="button"
                className="auth-switch-link"
                onClick={() => handleSwitchMode('/login')}
              >
                Back to Sign In
              </button>
            </p>
          )}
        </div>
      </div>
    </main>
  );
};

export default Auth;
