// =============================================================================
// Campus Lost & Found Registry — Reusable Transactional Email Service (Resend)
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Shared interface for:
//  - Parth: Welcome email after verified registration (with duplicate guard).
//  - Pukhraj: Automated lost/found keyword match alerts & claim updates.
//
// Production Note: Sending to arbitrary recipients in Resend requires a verified
// custom sender domain configured in EMAIL_FROM.
// =============================================================================

import { Resend } from 'resend';

let resendInstance = null;

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  if (!resendInstance) {
    resendInstance = new Resend(apiKey);
  }
  return resendInstance;
}

/**
 * Reusable email dispatch helper.
 * @param {Object} params
 * @param {string|string[]} params.to - Recipient email address(es)
 * @param {string} params.subject - Email subject line
 * @param {string} params.html - HTML email body
 * @param {string} [params.text] - Plaintext fallback body
 * @returns {Promise<{ sent: boolean, id?: string, reason?: string }>}
 */
export async function sendEmail({ to, subject, html, text }) {
  if (!to || !subject || (!html && !text)) {
    throw new Error('sendEmail requires `to`, `subject`, and `html` or `text`.');
  }

  const client = getResendClient();
  const from = process.env.EMAIL_FROM;

  if (!client || !from) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Email] RESEND_API_KEY or EMAIL_FROM is not configured; skipping email delivery.');
    }
    return { sent: false, reason: 'RESEND_NOT_CONFIGURED' };
  }

  const { data, error } = await client.emails.send({
    from,
    to,
    subject,
    html,
    ...(text ? { text } : {}),
  });

  if (error) {
    throw new Error(`Resend delivery error: ${error.message || 'Unknown error'}`);
  }

  return { sent: true, id: data?.id };
}

/**
 * Sends a one-time welcome email after registration/confirmation.
 * Guarded by Profile.welcomeEmailSent in authController to avoid duplicates.
 */
export async function sendWelcomeEmail({ to, name }) {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const safeName = String(name || 'Campus Member').replace(/[<>]/g, '');

  const html = `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F172A;">
      <h2 style="color: #1E3A8A;">Welcome to Campus Lost &amp; Found Registry</h2>
      <p>Hi ${safeName},</p>
      <p>Your campus account has been created successfully. You can now sign in to report lost or found belongings and track ownership claims securely.</p>
      <p style="margin: 24px 0;">
        <a href="${frontendUrl}/login" style="background: #1E3A8A; color: #FFFFFF; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600;">
          Open Campus Registry
        </a>
      </p>
      <p style="font-size: 12px; color: #64748B;">
        If you did not create this account, please ignore this email.
      </p>
    </div>
  `;

  const text = `Welcome to Campus Lost & Found Registry, ${safeName}. Sign in at ${frontendUrl}/login.`;

  return sendEmail({
    to,
    subject: 'Welcome to Campus Lost & Found Registry',
    html,
    text,
  });
}
