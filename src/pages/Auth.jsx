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
    signOut,
    resendVerificationEmail,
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
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Handle Supabase email confirmation callback (/auth/confirm)
  useEffect(() => {
    if (mode !== 'confirm') return;

    let active = true;
    async function confirmEmailSession() {
      if (!supabase) {
        setServerError('Supabase configuration is missing.');
        return;
      }

      try {
        const params = new URLSearchParams(location.search);
        const code = params.get('code');
        const tokenHash = params.get('token_hash');
        const type = params.get('type');

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else if (tokenHash && type) {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (error) throw error;
        }

        await refreshProfile();
        if (active) {
          setSuccessMessage('Email verified successfully! Your account is now active.');
        }
      } catch (err) {
        if (active) {
          setServerError(err.message || 'Email confirmation link is invalid or has expired.');
        }
      }
    }

    confirmEmailSession();
    return () => {
      active = false;
    };
  }, [mode, location.search, refreshProfile]);

  const handleSwitchMode = (targetPath) => {
    setErrors({});
    setServerError('');
    setSuccessMessage('');
    setPendingConfirmationEmail('');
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

    if (mode === 'login' || mode === 'register' || mode === 'reset-password') {
      if (!formData.password) {
        newErrors.password = 'Password is required.';
      } else if ((mode === 'register' || mode === 'reset-password') && formData.password.length < 8) {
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
        await signIn({
          email: formData.email,
          password: formData.password,
        });
        const destination = location.state?.from?.pathname || '/items';
        navigate(destination, { replace: true });
      } else if (mode === 'forgot-password') {
        const res = await forgotPassword(formData.email);
        setSuccessMessage(res.message);
      } else if (mode === 'reset-password') {
        await updatePassword(formData.password);
        setSuccessMessage('Password updated successfully! Redirecting to sign in...');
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
    const emailToResend = pendingConfirmationEmail || formData.email.trim();
    if (!emailToResend) return;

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
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', marginTop: '1rem' }}>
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
            {mode === 'login' && 'Welcome Back'}
            {mode === 'forgot-password' && 'Recover Password'}
            {mode === 'reset-password' && 'Set New Password'}
          </h1>
          <p className="auth-subtitle">
            {mode === 'register' && 'Register with your email to report and claim lost campus items.'}
            {mode === 'login' && 'Sign in with your verified campus credentials.'}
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
          <div style={{ marginBottom: '1.25rem', textAlign: 'center' }}>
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

          {(mode === 'login' || mode === 'register' || mode === 'reset-password') && (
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
              {errors.confirmPassword && <p className="form-error">⚠️ {errors.confirmPassword}</p>}
            </div>
          )}

          {mode === 'login' && (
            <div style={{ textAlign: 'right', marginBottom: '0.75rem' }}>
              <Link to="/forgot-password" className="auth-switch-link" style={{ fontSize: '0.85rem' }}>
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
              ? 'Sign In'
              : mode === 'forgot-password'
              ? 'Send Reset Link'
              : 'Update Password'}
          </button>
        </form>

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
