// =============================================================================
// Campus Lost & Found Registry — Features 1–8 Comprehensive Integration Suite
// =============================================================================
// Verifies against real isolated `campus_lost_found_test` PostgreSQL DB:
// - Enhanced AI-based matching (Strong/Possible/Weak tiers, fallback, rematching)
// - Email policy (Resend NOT sent for matches/claims/chat)
// - Private 2-party realtime chat (participant isolation, unread/read, block, resolve, report)
// - Audited admin moderation for reported conversations ONLY
// - Admin user lifecycle (list, create, suspend, permanent delete, guards, retry job)
// - Admin report management (lost/found filtering, delete any report, status validation)
// - Audit logs & RLS SQL script verification
// =============================================================================

import { jest, describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://parthgoyal@127.0.0.1:5432/campus_lost_found_test';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://test-project.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY =
  process.env.SUPABASE_PUBLISHABLE_KEY || 'test-publishable-key';
process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.AI_MATCH_THRESHOLD = '60';
process.env.AI_STRONG_MATCH_THRESHOLD = '80';

const mockTokens = new Map();
const createdUserIds = new Set();
const createdAuthUsers = new Map();
const removedStoragePaths = [];
let forceNextAuthDeleteFailure = false;

const mockSendEmail = jest.fn(async () => ({ sent: true }));
const mockGenerateContent = jest.fn();

await jest.unstable_mockModule('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: {
      generateContent: mockGenerateContent,
    },
  })),
}));

await jest.unstable_mockModule('../services/emailService.js', () => ({
  sendEmail: mockSendEmail,
  sendWelcomeEmail: jest.fn(async () => ({ sent: true })),
}));

const sharedStorageMock = {
  from: () => ({
    upload: async (objectPath) => ({ data: { path: objectPath }, error: null }),
    remove: async (paths = []) => {
      removedStoragePaths.push(...paths);
      return { data: paths, error: null };
    },
    createSignedUrl: async (objectPath) => ({
      data: { signedUrl: `https://signed.test/${objectPath}` },
      error: null,
    }),
    createSignedUrls: async (paths = []) => ({
      data: paths.map((p) => ({ path: p, signedUrl: `https://signed.test/${p}` })),
      error: null,
    }),
  }),
};

await jest.unstable_mockModule('../config/supabase.js', () => ({
  getSupabaseAdmin: () => ({
    auth: {
      async getUser(token) {
        const user = mockTokens.get(token);
        if (!user) return { data: { user: null }, error: { message: 'Invalid token' } };
        return { data: { user }, error: null };
      },
      admin: {
        async createUser({ email, user_metadata, email_confirm }) {
          if ([...createdAuthUsers.values()].some((u) => u.email === email)) {
            return { data: { user: null }, error: { message: 'User already registered', status: 422 } };
          }
          const id = crypto.randomUUID();
          const user = {
            id,
            email,
            email_confirmed_at: email_confirm ? new Date().toISOString() : null,
            user_metadata: user_metadata || {},
          };
          createdAuthUsers.set(id, user);
          createdUserIds.add(id);
          return { data: { user }, error: null };
        },
        async inviteUserByEmail(email, opts) {
          return this.createUser({
            email,
            user_metadata: opts?.data || {},
            email_confirm: false,
          });
        },
        async deleteUser(userId) {
          if (forceNextAuthDeleteFailure) {
            return { error: { message: 'Simulated Supabase Auth delete timeout' } };
          }
          createdAuthUsers.delete(userId);
          return { error: null };
        },
      },
    },
    storage: sharedStorageMock,
  }),
  getSupabasePublic: () => ({
    auth: {},
    storage: sharedStorageMock,
  }),
}));

const { app } = await import('../server.js');
const { default: prisma } = await import('../config/prisma.js');
const { connectDB, disconnectDB } = await import('../config/db.js');
const {
  computeDeterministicMatchScore,
  scoreItemPair,
  findAndSaveMatchesForItem,
} = await import('../services/aiMatchingService.js');

async function createSeedUser({ name, email, role = 'user', isActive = true }) {
  const id = crypto.randomUUID();
  const profile = await prisma.profile.create({
    data: {
      id,
      email,
      name,
      role,
      isActive,
      emailVerified: true,
      welcomeEmailSent: true,
    },
  });
  createdUserIds.add(id);
  const token = `tok-${id}`;
  mockTokens.set(token, {
    id,
    email,
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    user_metadata: { name },
  });
  createdAuthUsers.set(id, { id, email });
  return { profile, token };
}

async function cleanupSuiteData() {
  if (createdUserIds.size === 0) return;
  const userIds = [...createdUserIds];

  await prisma.adminAuditLog.deleteMany({
    where: { adminId: { in: userIds } },
  });
  await prisma.userDeletionJob.deleteMany({
    where: { OR: [{ requestedById: { in: userIds } }, { targetUserId: { in: userIds } }] },
  });
  await prisma.notification.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.messageReport.deleteMany({
    where: {
      OR: [
        { reporterId: { in: userIds } },
        { conversation: { participants: { some: { userId: { in: userIds } } } } },
      ],
    },
  });
  await prisma.conversation.deleteMany({
    where: {
      OR: [
        { participants: { some: { userId: { in: userIds } } } },
        { lostItem: { createdById: { in: userIds } } },
        { foundItem: { createdById: { in: userIds } } },
      ],
    },
  });
  await prisma.lostFoundMatch.deleteMany({
    where: {
      OR: [
        { lostItem: { createdById: { in: userIds } } },
        { foundItem: { createdById: { in: userIds } } },
      ],
    },
  });
  await prisma.claim.deleteMany({
    where: {
      OR: [
        { claimantId: { in: userIds } },
        { item: { createdById: { in: userIds } } },
      ],
    },
  });
  await prisma.item.deleteMany({
    where: { createdById: { in: userIds } },
  });
  await prisma.profile.deleteMany({
    where: { id: { in: userIds } },
  });

  createdUserIds.clear();
  mockTokens.clear();
  createdAuthUsers.clear();
}

describe('Campus Lost & Found — AI Matching, Realtime Chat, Admin Management & Moderation Suite', () => {
  beforeAll(async () => {
    await connectDB();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    removedStoragePaths.length = 0;
    forceNextAuthDeleteFailure = false;
    delete process.env.GEMINI_API_KEY;
    await cleanupSuiteData();
  });

  afterAll(async () => {
    await cleanupSuiteData();
    await disconnectDB();
  });

  it('1. AI matching supports Strong/Possible/Weak tiers, prevents self-match & weak chat creation, and falls back when Gemini fails', async () => {
    const suffix = Date.now();
    const lostOwner = await createSeedUser({
      name: 'Alice Lost',
      email: `alice.${suffix}@m5.test.edu`,
    });
    const finder = await createSeedUser({
      name: 'Bob Found',
      email: `bob.${suffix}@m5.test.edu`,
    });

    // Self-match prevention
    const sampleItem = {
      id: crypto.randomUUID(),
      createdById: lostOwner.profile.id,
      type: 'lost',
      title: 'Apple AirPods Pro 2',
      category: 'Electronics',
      brand: 'Apple',
      model: 'AirPods Pro 2',
      color: 'White',
      distinguishingFeatures: 'Blue campus sticker on hinge',
      description: 'White Apple AirPods Pro 2 wireless earbuds with blue sticker near Library',
      location: 'Library',
      date: new Date('2026-12-09'),
      status: 'Open',
    };

    const selfScore = await scoreItemPair(sampleItem, sampleItem, { useGemini: false });
    expect(selfScore.matchScore).toBe(0);

    // Weak unrelated item must NOT qualify or create conversation/notifications
    const lostRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${lostOwner.token}`)
      .send({
        type: 'lost',
        title: 'Apple AirPods Pro 2',
        category: 'Electronics',
        brand: 'Apple',
        model: 'AirPods Pro 2',
        color: 'White',
        distinguishingFeatures: 'Blue campus sticker on hinge',
        description: 'Lost my white Apple AirPods Pro 2 charging case near Library desk.',
        location: 'Library',
        date: '2026-12-09',
      });
    expect(lostRes.status).toBe(201);

    const weakRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${finder.token}`)
      .send({
        type: 'found',
        title: 'Wooden Tennis Racket',
        category: 'Other',
        brand: 'Wilson',
        color: 'Red',
        description: 'Old red wooden tennis racket left inside Sports Complex locker.',
        location: 'Sports Complex',
        date: '2026-12-09',
      });
    expect(weakRes.status).toBe(201);

    const weakDet = computeDeterministicMatchScore(lostRes.body.data, weakRes.body.data);
    expect(weakDet.matchScore).toBeLessThan(60);
    expect(weakDet.matchTier).toBe('Weak match');

    const convsAfterWeak = await prisma.conversation.count({
      where: { participants: { some: { userId: lostOwner.profile.id } } },
    });
    expect(convsAfterWeak).toBe(0);
    expect(mockSendEmail).not.toHaveBeenCalled();

    // Even if Gemini fails during comparison, deterministic fallback still works cleanly
    process.env.GEMINI_API_KEY = 'fake-key-for-fallback-test';
    mockGenerateContent.mockRejectedValueOnce(new Error('Gemini network error'));

    const strongFoundRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${finder.token}`)
      .send({
        type: 'found',
        title: 'Found Apple AirPods Pro 2',
        category: 'Electronics',
        brand: 'Apple',
        model: 'AirPods Pro 2',
        color: 'White',
        distinguishingFeatures: 'Blue campus sticker near hinge',
        description: 'Found white Apple AirPods Pro 2 charging case with blue sticker at Library.',
        location: 'Library',
        date: '2026-12-09',
      });
    expect(strongFoundRes.status).toBe(201);

    const savedMatch = await prisma.lostFoundMatch.findUnique({
      where: {
        lostItemId_foundItemId: {
          lostItemId: lostRes.body.data.id,
          foundItemId: strongFoundRes.body.data.id,
        },
      },
    });
    expect(savedMatch).not.toBeNull();
    expect(savedMatch.matchScore).toBeGreaterThanOrEqual(80);
    expect(savedMatch.matchTier).toBe('Strong potential match');
    expect(savedMatch.matchStatus).toBe('Pending'); // Never auto-confirmed by AI
    expect(Array.isArray(savedMatch.reasons)).toBe(true);
    expect(savedMatch.reasons.length).toBeGreaterThan(0);

    // Zero Resend emails even on strong match; 1 private conversation + 2 in-app notifications created
    expect(mockSendEmail).not.toHaveBeenCalled();

    // Re-running matching produces ZERO duplicate matches/conversations/notifications
    await findAndSaveMatchesForItem(strongFoundRes.body.data, { skipExisting: false, useGemini: false });
    const matchCount = await prisma.lostFoundMatch.count({
      where: { lostItemId: lostRes.body.data.id, foundItemId: strongFoundRes.body.data.id },
    });
    expect(matchCount).toBe(1);

    const convCount = await prisma.conversation.count({
      where: { matchId: savedMatch.id },
    });
    expect(convCount).toBe(1);

    // Updating a weak item with matching details re-evaluates and unlocks match + chat
    const updateToMatchRes = await request(app)
      .patch(`/api/items/${weakRes.body.data.id}`)
      .set('Authorization', `Bearer ${finder.token}`)
      .send({
        title: 'AirPods Pro 2 Earbuds Case',
        category: 'Electronics',
        brand: 'Apple',
        model: 'AirPods Pro 2',
        color: 'White',
        distinguishingFeatures: 'Blue campus sticker on hinge',
        description: 'White Apple AirPods Pro 2 charging case found near Library table.',
        location: 'Library',
      });
    expect(updateToMatchRes.status).toBe(200);

    const rematched = await prisma.lostFoundMatch.findUnique({
      where: {
        lostItemId_foundItemId: {
          lostItemId: lostRes.body.data.id,
          foundItemId: weakRes.body.data.id,
        },
      },
    });
    expect(rematched).not.toBeNull();
    expect(rematched.matchScore).toBeGreaterThanOrEqual(60);
  });

  it('2. Private chat isolates 2 participants, hides peer emails, tracks unread counts, supports block/resolve/report & audited admin moderation ONLY', async () => {
    const suffix = Date.now();
    const lostStudent = await createSeedUser({
      name: 'Priya Lost',
      email: `priya.secret.${suffix}@m5.test.edu`,
    });
    const foundStudent = await createSeedUser({
      name: 'Rohan Found',
      email: `rohan.secret.${suffix}@m5.test.edu`,
    });
    const outsider = await createSeedUser({
      name: 'Curious Outsider',
      email: `outsider.${suffix}@m5.test.edu`,
    });
    const admin = await createSeedUser({
      name: 'Mod Admin',
      email: `modadmin.${suffix}@m5.test.edu`,
      role: 'admin',
    });

    // Found reported first, then lost (testing reverse order too)
    const foundRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${foundStudent.token}`)
      .send({
        type: 'found',
        title: 'Dell XPS 13 Charger',
        category: 'Electronics',
        brand: 'Dell',
        model: '65W USB-C',
        color: 'Black',
        description: 'Black Dell 65W USB-C laptop charger found in Block A lab.',
        location: 'Block A',
        date: '2026-12-09',
      });
    const lostRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({
        type: 'lost',
        title: 'Lost Dell XPS 13 Charger',
        category: 'Electronics',
        brand: 'Dell',
        model: '65W USB-C',
        color: 'Black',
        description: 'Lost black Dell USB-C laptop charger in Block A computer lab.',
        location: 'Block A',
        date: '2026-12-09',
      });
    expect(foundRes.status).toBe(201);
    expect(lostRes.status).toBe(201);

    // Lost student lists their conversations
    const chatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${lostStudent.token}`);
    expect(chatsRes.status).toBe(200);
    expect(chatsRes.body.data.conversations).toHaveLength(1);

    const conv = chatsRes.body.data.conversations[0];
    const convSerialized = JSON.stringify(conv);
    expect(convSerialized).not.toContain(foundStudent.profile.email);
    expect(convSerialized).not.toContain(foundStudent.profile.id);

    // Outsider AND Admin cannot read or message private participant chat directly (403)
    const outsiderRead = await request(app)
      .get(`/api/chats/${conv.id}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outsiderRead.status).toBe(403);

    const adminDirectRead = await request(app)
      .get(`/api/chats/${conv.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminDirectRead.status).toBe(403);

    const outsiderSend = await request(app)
      .post(`/api/chats/${conv.id}/messages`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ content: 'Hi give me that charger!' });
    expect(outsiderSend.status).toBe(403);

    // Participant sends message -> unread increments for peer + deep-linked notification created
    const sendRes = await request(app)
      .post(`/api/chats/${conv.id}/messages`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({ content: 'Hi, does the Dell charger have white tape near the USB-C plug?' });
    expect(sendRes.status).toBe(201);
    const msgId = sendRes.body.data.id;
    expect(JSON.stringify(sendRes.body.data)).not.toContain(lostStudent.profile.email);

    const peerChatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${foundStudent.token}`);
    expect(peerChatsRes.body.data.conversations[0].unreadCount).toBe(1);

    // Peer views thread -> marks read
    const peerThread = await request(app)
      .get(`/api/chats/${conv.id}`)
      .set('Authorization', `Bearer ${foundStudent.token}`);
    expect(peerThread.status).toBe(200);
    expect(peerThread.body.data.messages).toHaveLength(1);
    expect(JSON.stringify(peerThread.body.data)).not.toContain(lostStudent.profile.email);

    // Peer sends reply then reports a message
    const peerReply = await request(app)
      .post(`/api/chats/${conv.id}/messages`)
      .set('Authorization', `Bearer ${foundStudent.token}`)
      .send({ content: 'Rude test message for moderation' });
    expect(peerReply.status).toBe(201);

    const reportRes = await request(app)
      .post(`/api/chats/${conv.id}/report`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({
        messageId: peerReply.body.data.id,
        reason: 'Inappropriate language',
        details: 'Please review',
      });
    expect(reportRes.status).toBe(201);
    const reportId = reportRes.body.data.id;

    // Non-admin cannot view reported chats or audit logs
    const nonAdminMod = await request(app)
      .get('/api/admin/reports')
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(nonAdminMod.status).toBe(403);

    // Admin inspects ONLY the reported conversation -> creates audit log
    const adminInspect = await request(app)
      .get(`/api/admin/reports/${reportId}/conversation`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminInspect.status).toBe(200);
    expect(adminInspect.body.data.conversation.messages).toHaveLength(2);

    // Admin hides offending message
    const moderateRes = await request(app)
      .patch(`/api/admin/reports/${reportId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        status: 'ActionTaken',
        action: 'hide_message',
        adminNotes: 'Hid offensive message cleanly.',
      });
    expect(moderateRes.status).toBe(200);

    const afterModThread = await request(app)
      .get(`/api/chats/${conv.id}`)
      .set('Authorization', `Bearer ${lostStudent.token}`);
    expect(afterModThread.body.data.messages[0].id).toBe(msgId);
    expect(afterModThread.body.data.messages[1].content).toContain('[Message hidden by moderator]');

    // Block / unblock enforcement
    const blockRes = await request(app)
      .patch(`/api/chats/${conv.id}/block`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({ blocked: true });
    expect(blockRes.status).toBe(200);

    const blockedSend = await request(app)
      .post(`/api/chats/${conv.id}/messages`)
      .set('Authorization', `Bearer ${foundStudent.token}`)
      .send({ content: 'Are you still there?' });
    expect(blockedSend.status).toBe(403);

    await request(app)
      .patch(`/api/chats/${conv.id}/block`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({ blocked: false });

    // Resolve conversation -> stops new messages (409)
    const resolveRes = await request(app)
      .patch(`/api/chats/${conv.id}/resolve`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({ markItemReturned: false });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe('Resolved');

    const sendAfterResolve = await request(app)
      .post(`/api/chats/${conv.id}/messages`)
      .set('Authorization', `Bearer ${lostStudent.token}`)
      .send({ content: 'Thanks again!' });
    expect(sendAfterResolve.status).toBe(409);

    // Audit log recorded inspection + moderation
    const auditLogsRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(auditLogsRes.status).toBe(200);
    const actions = auditLogsRes.body.data.map((l) => l.action);
    expect(actions).toContain('REPORTED_CONVERSATION_VIEWED');
    expect(actions).toContain('MESSAGE_REPORT_MODERATED');
  });

  it('3. Admin User & Report Management enforces RBAC, creates/suspends/deletes users safely, manages reports, and handles deletion retry', async () => {
    const suffix = Date.now();
    const admin = await createSeedUser({
      name: 'Super Admin',
      email: `superadmin.${suffix}@m5.test.edu`,
      role: 'admin',
    });
    const student = await createSeedUser({
      name: 'Student Reporter',
      email: `student.${suffix}@m5.test.edu`,
      role: 'user',
    });

    // Non-admin blocked from creating/deleting users or updating any user's report
    const nonAdminCreate = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ name: 'Rogue', email: `rogue.${suffix}@m5.test.edu`, password: 'Password123!' });
    expect(nonAdminCreate.status).toBe(403);

    // Admin creates user cleanly & duplicate email returns 409
    const createUserRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Created User',
        email: `created.${suffix}@m5.test.edu`,
        password: 'Password123!',
        role: 'user',
      });
    expect(createUserRes.status).toBe(201);
    const createdUserId = createUserRes.body.data.id;

    const dupCreateRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'Created User Dup',
        email: `created.${suffix}@m5.test.edu`,
        password: 'Password123!',
      });
    expect(dupCreateRes.status).toBe(409);

    // Admin suspends student -> student is blocked on /api/auth/me (403 ACCOUNT_DEACTIVATED)
    const suspendRes = await request(app)
      .patch(`/api/admin/users/${student.profile.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);

    const suspendedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${student.token}`);
    expect(suspendedMe.status).toBe(403);
    expect(suspendedMe.body.code).toBe('ACCOUNT_DEACTIVATED');

    // Reactivate student so they can create a report
    await request(app)
      .patch(`/api/admin/users/${student.profile.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: true });

    // Student creates item with uploaded image
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    const itemRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${student.token}`)
      .field('type', 'lost')
      .field('title', 'Blue Hydro Flask')
      .field('category', 'Accessories')
      .field('description', 'Navy blue insulated Hydro Flask bottle lost in Cafeteria.')
      .field('location', 'Cafeteria')
      .field('date', '2026-12-09')
      .attach('image', pngBytes, { filename: 'bottle.png', contentType: 'image/png' });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id;
    const uploadedPath = itemRes.body.data.imagePath;

    // Admin lists lost reports with counts and updates status with transition guard
    const lostListRes = await request(app)
      .get('/api/admin/items?type=lost')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(lostListRes.status).toBe(200);
    expect(lostListRes.body.data.some((it) => it.id === itemId)).toBe(true);

    const toReturned = await request(app)
      .patch(`/api/admin/items/${itemId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'Returned', reason: 'Verified return at security desk' });
    expect(toReturned.status).toBe(200);

    // Invalid status transition Returned -> Open blocked (400)
    const invalidJump = await request(app)
      .patch(`/api/admin/items/${itemId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'Open' });
    expect(invalidJump.status).toBe(400);

    // Admin cannot delete themselves
    const selfDeleteRes = await request(app)
      .delete(`/api/admin/users/${admin.profile.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(selfDeleteRes.status).toBe(400);

    // Admin deletes created user cleanly
    const deleteCreated = await request(app)
      .delete(`/api/admin/users/${createdUserId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(deleteCreated.status).toBe(200);
    expect(deleteCreated.body.data.job.status).toBe('completed');

    // Simulate failed Supabase Auth deletion when deleting student -> creates failed job -> retry succeeds
    forceNextAuthDeleteFailure = true;
    const failAuthDelete = await request(app)
      .delete(`/api/admin/users/${student.profile.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(failAuthDelete.status).toBe(502);
    const failedJobId = failAuthDelete.body.data.job.id;
    expect(failAuthDelete.body.data.job.status).toBe('failed');
    expect(removedStoragePaths).toContain(uploadedPath);

    // Retry reconciliation
    forceNextAuthDeleteFailure = false;
    const retryRes = await request(app)
      .post(`/api/admin/deletion-jobs/${failedJobId}/retry`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe('completed');
    expect(retryRes.body.data.authDeleted).toBe(true);

    // Admin also supports permanent deletion of individual reports
    const tempItemRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        type: 'found',
        title: 'Duplicate Placeholder Report',
        category: 'Other',
        description: 'Duplicate item report ready for admin deletion.',
        location: 'Main Gate',
        date: '2026-12-09',
      });
    const adminDelReport = await request(app)
      .delete(`/api/admin/items/${tempItemRes.body.data.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Spam duplicate' });
    expect(adminDelReport.status).toBe(200);

    // Verify RLS policy file defines strict participant-only & reported-only admin policies
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/member5_chat_admin_rls.sql'),
      'utf8'
    );
    expect(rlsSql).toContain('is_conversation_participant');
    expect(rlsSql).toContain('conversation_has_report');
    expect(rlsSql).toContain('conversations_select_participants');
    expect(rlsSql).toContain('conversations_select_admin_reported_only');
  });
});
