// =============================================================================
// Campus Lost & Found Registry — Admin Audit Logging Service
// =============================================================================

import prisma from '../config/prisma.js';

/**
 * Records an immutable audit trail entry for sensitive administrative actions.
 */
export async function recordAdminAuditLog({
  adminId,
  adminEmail,
  action,
  targetType,
  targetId = null,
  details = null,
}) {
  if (!adminId || !action || !targetType) return null;
  if (!prisma.adminAuditLog || typeof prisma.adminAuditLog.create !== 'function') {
    return null;
  }

  try {
    let resolvedEmail = adminEmail;
    if (!resolvedEmail && prisma.profile?.findUnique) {
      const adminProfile = await prisma.profile.findUnique({
        where: { id: adminId },
        select: { email: true },
      });
      resolvedEmail = adminProfile?.email || 'admin@campus.local';
    }

    return await prisma.adminAuditLog.create({
      data: {
        adminId,
        adminEmail: resolvedEmail || 'admin@campus.local',
        action,
        targetType,
        targetId,
        details: details || undefined,
      },
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[AdminAudit] Failed to record audit log:', err.message);
    }
    return null;
  }
}
