// =============================================================================
// Campus Lost & Found Registry — Member 2 Transactional Email Templates
// Author: Pukhraj (Member 2 in Sequential Handover)
// =============================================================================
// Reuses Parth's `sendEmail` helper from `backend/services/emailService.js`.
// All dynamic values are HTML-escaped and email errors are safely caught so
// database transactions never roll back due to email delivery failures.
// =============================================================================

import { sendEmail } from './emailService.js';

/**
 * Escapes HTML special characters to prevent XSS/HTML injection in emails.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFrontendUrl() {
  return (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
}

async function safeSendEmail({ to, subject, html, text }) {
  if (!to) {
    return { sent: false, reason: 'MISSING_RECIPIENT' };
  }

  try {
    return await sendEmail({ to, subject, html, text });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[EmailTemplate] Email delivery warning: ${err.message}`);
    }
    return { sent: false, reason: err.message || 'EMAIL_DELIVERY_FAILED' };
  }
}

function wrapEmailLayout(heading, bodyHtml, ctaLabel, ctaUrl) {
  return `
    <div style="font-family: Inter, Arial, sans-serif; max-width: 580px; margin: 0 auto; color: #0F172A; border: 1px solid #E2E8F0; border-radius: 10px; padding: 24px; background: #FFFFFF;">
      <h2 style="color: #1E3A8A; margin-top: 0;">${heading}</h2>
      ${bodyHtml}
      ${
        ctaLabel && ctaUrl
          ? `<p style="margin: 24px 0 12px;">
              <a href="${escapeHtml(ctaUrl)}" style="background: #1E3A8A; color: #FFFFFF; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600; display: inline-block;">
                ${escapeHtml(ctaLabel)}
              </a>
            </p>`
          : ''
      }
      <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 20px 0;" />
      <p style="font-size: 12px; color: #64748B; margin: 0;">
        Campus Lost &amp; Found Registry — Automated Notification
      </p>
    </div>
  `;
}

/**
 * 1. New claim submitted -> sent to the item owner.
 */
export async function sendNewClaimOwnerEmail({
  to,
  ownerName,
  claimantName,
  itemTitle,
  itemType,
  itemId,
}) {
  const safeOwner = escapeHtml(ownerName || 'Campus Member');
  const safeClaimant = escapeHtml(claimantName || 'A campus user');
  const safeTitle = escapeHtml(itemTitle);
  const actionPhrase =
    itemType === 'lost'
      ? 'submitted a found report for your lost item'
      : 'submitted an ownership claim for your found item';
  const itemUrl = `${getFrontendUrl()}/item/${encodeURIComponent(itemId)}`;

  const html = wrapEmailLayout(
    'New Claim Submitted on Your Item',
    `
      <p>Hi ${safeOwner},</p>
      <p><strong>${safeClaimant}</strong> has ${actionPhrase}: <strong>${safeTitle}</strong>.</p>
      <p>The claim is currently <strong>Pending</strong> your review. Please inspect the verification details and approve or reject the claim.</p>
    `,
    'Review Claim',
    itemUrl
  );

  const text = `Hi ${ownerName || 'Campus Member'}, ${claimantName || 'A campus user'} has ${actionPhrase}: "${itemTitle}". Review it at ${itemUrl}.`;

  return safeSendEmail({
    to,
    subject: `New Claim Submitted: ${String(itemTitle).slice(0, 80)}`,
    html,
    text,
  });
}

/**
 * 2. Claim approved -> sent to the claimant.
 */
export async function sendClaimApprovedEmail({
  to,
  claimantName,
  itemTitle,
  itemId,
  reviewNotes,
}) {
  const safeClaimant = escapeHtml(claimantName || 'Campus Member');
  const safeTitle = escapeHtml(itemTitle);
  const safeNotes = reviewNotes ? `<p><strong>Reviewer Notes:</strong> ${escapeHtml(reviewNotes)}</p>` : '';
  const itemUrl = `${getFrontendUrl()}/item/${encodeURIComponent(itemId)}`;

  const html = wrapEmailLayout(
    'Your Claim Was Approved',
    `
      <p>Hi ${safeClaimant},</p>
      <p>Good news! Your claim for <strong>${safeTitle}</strong> has been <strong>Approved</strong>.</p>
      ${safeNotes}
      <p>The item status has been updated to <strong>Claimed</strong>.</p>
    `,
    'View Item Details',
    itemUrl
  );

  const text = `Hi ${claimantName || 'Campus Member'}, your claim for "${itemTitle}" has been Approved.${reviewNotes ? ` Notes: ${reviewNotes}` : ''} View item: ${itemUrl}`;

  return safeSendEmail({
    to,
    subject: `Claim Approved: ${String(itemTitle).slice(0, 80)}`,
    html,
    text,
  });
}

/**
 * 3. Claim rejected -> sent to the claimant.
 */
export async function sendClaimRejectedEmail({
  to,
  claimantName,
  itemTitle,
  itemId,
  reviewNotes,
}) {
  const safeClaimant = escapeHtml(claimantName || 'Campus Member');
  const safeTitle = escapeHtml(itemTitle);
  const safeNotes = reviewNotes ? `<p><strong>Reviewer Notes:</strong> ${escapeHtml(reviewNotes)}</p>` : '';
  const itemUrl = `${getFrontendUrl()}/item/${encodeURIComponent(itemId)}`;

  const html = wrapEmailLayout(
    'Update on Your Submitted Claim',
    `
      <p>Hi ${safeClaimant},</p>
      <p>Your claim for <strong>${safeTitle}</strong> was <strong>Rejected</strong> after review.</p>
      ${safeNotes}
      <p>You can continue browsing other reported items on the Campus Lost &amp; Found Registry.</p>
    `,
    'View Item',
    itemUrl
  );

  const text = `Hi ${claimantName || 'Campus Member'}, your claim for "${itemTitle}" was Rejected.${reviewNotes ? ` Notes: ${reviewNotes}` : ''} View item: ${itemUrl}`;

  return safeSendEmail({
    to,
    subject: `Claim Update: ${String(itemTitle).slice(0, 80)}`,
    html,
    text,
  });
}

/**
 * 4. Matching keyword alert -> sent to the owner of the matching lost report.
 */
export async function sendKeywordMatchAlertEmail({
  to,
  ownerName,
  lostItemTitle,
  foundItemTitle,
  foundLocation,
  foundItemId,
  matchedKeywords,
}) {
  const safeOwner = escapeHtml(ownerName || 'Campus Member');
  const safeLostTitle = escapeHtml(lostItemTitle);
  const safeFoundTitle = escapeHtml(foundItemTitle);
  const safeLocation = escapeHtml(foundLocation || 'Campus');
  const safeKeywords = Array.isArray(matchedKeywords) && matchedKeywords.length > 0
    ? `<p><strong>Matched Keywords:</strong> ${escapeHtml(matchedKeywords.join(', '))}</p>`
    : '';
  const itemUrl = `${getFrontendUrl()}/item/${encodeURIComponent(foundItemId)}`;

  const html = wrapEmailLayout(
    'Possible Match Found for Your Lost Item',
    `
      <p>Hi ${safeOwner},</p>
      <p>A newly reported found item (<strong>${safeFoundTitle}</strong> at <strong>${safeLocation}</strong>) shares keywords with your lost item report: <strong>${safeLostTitle}</strong>.</p>
      ${safeKeywords}
      <p>Please inspect the found item details and submit a verification claim if it belongs to you.</p>
    `,
    'View Found Item',
    itemUrl
  );

  const text = `Hi ${ownerName || 'Campus Member'}, a found item "${foundItemTitle}" (${foundLocation}) matches keywords from your lost report "${lostItemTitle}". View it at ${itemUrl}.`;

  return safeSendEmail({
    to,
    subject: `Potential Match Found: ${String(foundItemTitle).slice(0, 80)}`,
    html,
    text,
  });
}

/**
 * 5. Matching keyword alert -> sent to the reporter of the matching found item.
 */
export async function sendFoundReporterMatchAlertEmail({
  to,
  finderName,
  lostItemTitle,
  lostLocation,
  foundItemTitle,
  lostItemId,
  matchedKeywords,
}) {
  const safeFinder = escapeHtml(finderName || 'Campus Member');
  const safeLostTitle = escapeHtml(lostItemTitle);
  const safeFoundTitle = escapeHtml(foundItemTitle);
  const safeLocation = escapeHtml(lostLocation || 'Campus');
  const safeKeywords = Array.isArray(matchedKeywords) && matchedKeywords.length > 0
    ? `<p><strong>Matched Keywords:</strong> ${escapeHtml(matchedKeywords.join(', '))}</p>`
    : '';
  const itemUrl = `${getFrontendUrl()}/item/${encodeURIComponent(lostItemId)}`;

  const html = wrapEmailLayout(
    'Possible Owner Match for Your Found Item',
    `
      <p>Hi ${safeFinder},</p>
      <p>A lost item report (<strong>${safeLostTitle}</strong> near <strong>${safeLocation}</strong>) shares keywords with the found item you reported: <strong>${safeFoundTitle}</strong>.</p>
      ${safeKeywords}
      <p>The lost-item reporter has been notified and may submit a verification claim on your found report soon.</p>
    `,
    'View Lost Report',
    itemUrl
  );

  const text = `Hi ${finderName || 'Campus Member'}, a lost report "${lostItemTitle}" (${lostLocation}) matches keywords with your found item "${foundItemTitle}". View it at ${itemUrl}.`;

  return safeSendEmail({
    to,
    subject: `Possible Owner Match: ${String(lostItemTitle).slice(0, 80)}`,
    html,
    text,
  });
}
