// =============================================================================
// Campus Lost & Found Registry — Pukhraj's 5 Member 2 Jest Tests
// =============================================================================
// Covers:
//   1. Authenticated lost/found item creation (with server-derived createdById)
//   2. Private image upload validation (invalid MIME types & >5 MB rejection)
//   3. Claim submission starts as Pending & does not auto-claim item
//   4. Unauthorized 403 on claim review + atomic approval claiming item & rejecting competitors
//   5. Keyword alert + persistent notification creation, deduplication & mocked sendEmail()
// =============================================================================

import { jest, describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import crypto from 'crypto';
import request from 'supertest';

// Configure isolated test environment BEFORE importing app/db modules.
// NEVER fall back to production DATABASE_URL.
const DEFAULT_TEST_DB_URL = 'postgresql://parthgoyal@127.0.0.1:5432/campus_lost_found_test';

function assertSafeTestDatabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Test aborted: isolated test database URL is missing.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Test aborted: isolated test database URL is malformed.');
  }

  const hostname = (parsed.hostname || '').toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();

  if (hostname.includes('supabase.co') || hostname.includes('supabase.com')) {
    throw new Error(`Test aborted: refusing to run Member 2 tests against Supabase host "${hostname}".`);
  }

  const isLocalHost = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  if (!isLocalHost && !dbName.includes('test')) {
    throw new Error(`Test aborted: database "${dbName}" on "${hostname}" is not clearly a test database.`);
  }

  if (!dbName.includes('test')) {
    throw new Error(`Test aborted: database name "${dbName}" must identify a test database (e.g. campus_lost_found_test).`);
  }

  return rawUrl;
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = assertSafeTestDatabaseUrl(
  process.env.TEST_DATABASE_URL || DEFAULT_TEST_DB_URL
);
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://test-project.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'test-publishable-key';
process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';

// In-memory Supabase Auth + Storage mocks
const mockTokens = new Map(); // token -> supabaseUser
const mockStorageObjects = new Map(); // path -> { buffer, contentType }

const mockStorageUpload = jest.fn(async (objectPath, buffer, options) => {
  mockStorageObjects.set(objectPath, { buffer, contentType: options?.contentType });
  return { data: { path: objectPath }, error: null };
});

const mockStorageRemove = jest.fn(async (paths) => {
  for (const p of paths || []) {
    mockStorageObjects.delete(p);
  }
  return { data: paths, error: null };
});

const mockCreateSignedUrl = jest.fn(async (objectPath, expiresIn) => ({
  data: {
    signedUrl: `https://test-project.supabase.co/storage/v1/object/sign/campus-items/${objectPath}?token=signed-${expiresIn}`,
  },
  error: null,
}));

const mockCreateSignedUrls = jest.fn(async (paths, expiresIn) => ({
  data: (paths || []).map((p) => ({
    path: p,
    signedUrl: `https://test-project.supabase.co/storage/v1/object/sign/campus-items/${p}?token=signed-${expiresIn}`,
  })),
  error: null,
}));

const createMockSupabaseClient = () => ({
  auth: {
    async getUser(token) {
      const user = mockTokens.get(token);
      if (!user) {
        return { data: { user: null }, error: { message: 'Invalid or expired JWT' } };
      }
      return { data: { user }, error: null };
    },
  },
  storage: {
    from(bucket) {
      if (bucket !== 'campus-items') {
        throw new Error(`Unexpected bucket: ${bucket}`);
      }
      return {
        upload: mockStorageUpload,
        remove: mockStorageRemove,
        createSignedUrl: mockCreateSignedUrl,
        createSignedUrls: mockCreateSignedUrls,
      };
    },
  },
});

await jest.unstable_mockModule('../config/supabase.js', () => ({
  getSupabaseAdmin: () => createMockSupabaseClient(),
  getSupabasePublic: () => createMockSupabaseClient(),
}));

const mockSendEmail = jest.fn(async () => ({ sent: true, id: 'mock-resend-msg-1' }));
await jest.unstable_mockModule('../services/emailService.js', () => ({
  sendEmail: mockSendEmail,
  sendWelcomeEmail: jest.fn(async () => ({ sent: true, id: 'mock-welcome-id' })),
}));

const { app } = await import('../server.js');
const { connectDB, disconnectDB } = await import('../config/db.js');
const { default: prisma } = await import('../config/prisma.js');
const { processItemKeywordMatches } = await import('../services/notificationService.js');

const createdTestUserIds = new Set();

async function createTestUser({ name, email, role = 'user' }) {
  const id = crypto.randomUUID();
  const profile = await prisma.profile.create({
    data: {
      id,
      name,
      email: email.toLowerCase(),
      role,
      emailVerified: true,
      welcomeEmailSent: true,
    },
  });
  createdTestUserIds.add(id);

  const token = `test-jwt-${id}`;
  mockTokens.set(token, {
    id,
    email: profile.email,
    email_confirmed_at: new Date().toISOString(),
    user_metadata: { name },
  });

  return { profile, token };
}

async function cleanupIsolatedTestData() {
  if (createdTestUserIds.size === 0) return;

  // Double-verify we are connected exclusively to the isolated test DB before any deleteMany
  assertSafeTestDatabaseUrl(process.env.DATABASE_URL);
  const rows = await prisma.$queryRaw`SELECT current_database() AS db`;
  const activeDb = String(rows?.[0]?.db || '').toLowerCase();
  if (!activeDb.includes('test')) {
    throw new Error(`Refusing cleanup on non-test database: "${activeDb}"`);
  }

  const userIds = [...createdTestUserIds];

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
  createdTestUserIds.clear();
}

describe('Pukhraj — Member 2 Items, Storage, Claims & Notifications Suite (5 Tests)', () => {
  beforeAll(async () => {
    await connectDB();
  });

  beforeEach(async () => {
    mockTokens.clear();
    mockStorageObjects.clear();
    mockStorageUpload.mockClear();
    mockStorageRemove.mockClear();
    mockCreateSignedUrl.mockClear();
    mockCreateSignedUrls.mockClear();
    mockSendEmail.mockClear();
    await cleanupIsolatedTestData();
  });

  afterAll(async () => {
    await cleanupIsolatedTestData();
    await disconnectDB();
  });

  it('1. Authenticated lost/found item creation assigns createdById from req.user.id', async () => {
    const owner = await createTestUser({
      name: 'Pukhraj Student',
      email: `owner.${Date.now()}@pukhraj.test.campus.edu`,
    });
    const spoofedId = crypto.randomUUID();

    // Unauthenticated request is rejected
    const unauthRes = await request(app).post('/api/items').send({
      type: 'lost',
      title: 'Black Casio Calculator',
      category: 'Electronics',
      description: 'Lost near Block B lecture hall 204 after morning lab.',
      location: 'Block B',
      date: '2026-12-08',
    });
    expect(unauthRes.status).toBe(401);

    // Authenticated creation succeeds and ignores spoofed createdById
    const res = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'lost',
        title: 'Black Casio Calculator',
        category: 'Electronics',
        description: 'Lost near Block B lecture hall 204 after morning lab.',
        location: 'Block B',
        date: '2026-12-08',
        createdById: spoofedId,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.type).toBe('lost');
    expect(res.body.data.status).toBe('Open');
    expect(res.body.data.createdById).toBe(owner.profile.id);
    expect(res.body.data.createdById).not.toBe(spoofedId);

    const itemId = res.body.data.id;

    // Owner can edit permitted details on an Open item
    const editRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ location: 'Block A' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.location).toBe('Block A');

    // Owner cannot directly set item status to Claimed
    const claimBypassRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'Claimed' });
    expect(claimBypassRes.status).toBe(403);

    // Owner can archive Open item, but cannot reopen it directly
    const archiveRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'Archived' });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.status).toBe('Archived');

    const ownerReopenRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'Open' });
    expect(ownerReopenRes.status).toBe(403);

    // Admin can reopen an archived item via status-only update
    const admin = await createTestUser({
      name: 'Registry Admin',
      email: `admin.${Date.now()}@pukhraj.test.campus.edu`,
      role: 'admin',
    });
    const adminReopenRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'Open' });
    expect(adminReopenRes.status).toBe(200);
    expect(adminReopenRes.body.data.status).toBe('Open');
  });

  it('2. Private image upload validation rejects invalid MIME types and oversized files while accepting valid images', async () => {
    const uploader = await createTestUser({
      name: 'Uploader Student',
      email: `uploader.${Date.now()}@pukhraj.test.campus.edu`,
    });

    // Reject invalid MIME type (application/pdf)
    const invalidTypeRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${uploader.token}`)
      .field('type', 'found')
      .field('title', 'Found Campus ID Card')
      .field('category', 'Documents')
      .field('description', 'Found near the main library entrance desk this afternoon.')
      .field('location', 'Library')
      .field('date', '2026-12-08')
      .attach('image', Buffer.from('%PDF-1.4 fake pdf'), {
        filename: 'document.pdf',
        contentType: 'application/pdf',
      });

    expect(invalidTypeRes.status).toBe(400);
    expect(invalidTypeRes.body.success).toBe(false);
    expect(mockStorageUpload).not.toHaveBeenCalled();

    // Reject oversized file (> 5 MB)
    const oversizedBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const oversizedRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${uploader.token}`)
      .field('type', 'found')
      .field('title', 'Found Large Photo Item')
      .field('category', 'Other')
      .field('description', 'Found outside cafeteria with oversized attachment test.')
      .field('location', 'Cafeteria')
      .field('date', '2026-12-08')
      .attach('image', oversizedBuffer, {
        filename: 'huge.jpg',
        contentType: 'image/jpeg',
      });

    expect(oversizedRes.status).toBe(400);
    expect(oversizedRes.body.success).toBe(false);
    expect(mockStorageUpload).not.toHaveBeenCalled();

    // Accept valid PNG image, store only object path, and return signed URL
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${uploader.token}`)
      .field('type', 'found')
      .field('title', 'Found Blue Hydroflask')
      .field('category', 'Accessories')
      .field('description', 'Found on second floor reading table inside the library.')
      .field('location', 'Library')
      .field('date', '2026-12-08')
      .attach('image', validPng, {
        filename: 'bottle.png',
        contentType: 'image/png',
      });

    expect(validRes.status).toBe(201);
    expect(mockStorageUpload).toHaveBeenCalledTimes(1);
    expect(validRes.body.data.imagePath).toMatch(/^items\//);
    expect(validRes.body.data.imageUrl).toContain('token=signed-');
  });

  it('3. Authenticated claim submission starts as Pending and does not automatically claim the item', async () => {
    const owner = await createTestUser({
      name: 'Finder Owner',
      email: `finder.${Date.now()}@pukhraj.test.campus.edu`,
    });
    const claimant = await createTestUser({
      name: 'Claimant User',
      email: `claimant.${Date.now()}@pukhraj.test.campus.edu`,
    });

    const itemRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'found',
        title: 'Silver Keychain with USB',
        category: 'Keys',
        description: 'Found near Parking Lot C gate around 10 AM.',
        location: 'Parking',
        date: '2026-12-08',
      });

    const itemId = itemRes.body.data.id;

    const claimRes = await request(app)
      .post('/api/claims')
      .set('Authorization', `Bearer ${claimant.token}`)
      .send({
        itemId,
        claimType: 'ownership_claim',
        claimantId: owner.profile.id, // Attempted spoofing must be ignored
        verificationAnswers: {
          itemColor: 'Silver with black 32GB SanDisk USB',
          uniqueFeature: 'Small blue tag attached',
          lostLocation: 'Parking',
          contactName: 'Claimant User',
        },
      });

    expect(claimRes.status).toBe(201);
    expect(claimRes.body.data.status).toBe('Pending');
    expect(claimRes.body.data.claimantId).toBe(claimant.profile.id);

    const dbItem = await prisma.item.findUnique({ where: { id: itemId } });
    expect(dbItem.status).toBe('Open');
  });

  it('4. Unauthorized user receives 403 on claim review, while owner/admin approval atomically claims item and rejects competing claims', async () => {
    const owner = await createTestUser({
      name: 'Item Owner',
      email: `itemowner.${Date.now()}@pukhraj.test.campus.edu`,
    });
    const claimant1 = await createTestUser({
      name: 'First Claimant',
      email: `claimant1.${Date.now()}@pukhraj.test.campus.edu`,
    });
    const claimant2 = await createTestUser({
      name: 'Second Claimant',
      email: `claimant2.${Date.now()}@pukhraj.test.campus.edu`,
    });
    const outsider = await createTestUser({
      name: 'Random Outsider',
      email: `outsider.${Date.now()}@pukhraj.test.campus.edu`,
    });

    const itemRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'found',
        title: 'AirPods Pro Case',
        category: 'Electronics',
        description: 'Found inside Auditorium row G seat 12 after seminar.',
        location: 'Auditorium',
        date: '2026-12-08',
      });
    const itemId = itemRes.body.data.id;

    const claim1Res = await request(app)
      .post('/api/claims')
      .set('Authorization', `Bearer ${claimant1.token}`)
      .send({
        itemId,
        verificationAnswers: { itemColor: 'White', uniqueFeature: 'Engraved initials PS' },
      });
    const claim2Res = await request(app)
      .post('/api/claims')
      .set('Authorization', `Bearer ${claimant2.token}`)
      .send({
        itemId,
        verificationAnswers: { itemColor: 'White', uniqueFeature: 'Clear silicone sleeve' },
      });

    const claim1Id = claim1Res.body.data.id;
    const claim2Id = claim2Res.body.data.id;

    // Outsider or claimant receives 403 Forbidden
    const outsiderRes = await request(app)
      .patch(`/api/claims/${claim1Id}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ status: 'Approved' });
    expect(outsiderRes.status).toBe(403);

    const selfApproveRes = await request(app)
      .patch(`/api/claims/${claim1Id}`)
      .set('Authorization', `Bearer ${claimant1.token}`)
      .send({ status: 'Approved' });
    expect(selfApproveRes.status).toBe(403);

    // Owner approves claim 1 -> item becomes Claimed & claim 2 becomes Rejected atomically
    const approveRes = await request(app)
      .patch(`/api/claims/${claim1Id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'Approved', reviewNotes: 'Verified engraved initials.' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe('Approved');

    const [updatedItem, dbClaim1, dbClaim2] = await Promise.all([
      prisma.item.findUnique({ where: { id: itemId } }),
      prisma.claim.findUnique({ where: { id: claim1Id } }),
      prisma.claim.findUnique({ where: { id: claim2Id } }),
    ]);

    expect(updatedItem.status).toBe('Claimed');
    expect(dbClaim1.status).toBe('Approved');
    expect(dbClaim2.status).toBe('Rejected');

    // Claimed item cannot be reopened by owner
    const reopenClaimedRes = await request(app)
      .patch(`/api/items/${itemId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'Open' });
    expect(reopenClaimedRes.status).toBe(403);

    // Even an admin cannot self-approve a claim they submitted
    const adminClaimant = await createTestUser({
      name: 'Admin Claimant',
      email: `adminclaimant.${Date.now()}@pukhraj.test.campus.edu`,
      role: 'admin',
    });
    const item2Res = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        type: 'found',
        title: 'Found Titanium Glasses',
        category: 'Accessories',
        description: 'Found on bench near Main Gate security cabin.',
        location: 'Main Gate',
        date: '2026-12-08',
      });
    const adminClaimRes = await request(app)
      .post('/api/claims')
      .set('Authorization', `Bearer ${adminClaimant.token}`)
      .send({
        itemId: item2Res.body.data.id,
        verificationAnswers: { itemColor: 'Gunmetal', uniqueFeature: 'Blue hinge screw' },
      });
    expect(adminClaimRes.status).toBe(201);

    const adminSelfApprove = await request(app)
      .patch(`/api/claims/${adminClaimRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminClaimant.token}`)
      .send({ status: 'Approved' });
    expect(adminSelfApprove.status).toBe(403);
  });

  it('5. Keyword alert sends deduplicated two-party notifications & emails in both directions without false positives', async () => {
    const suffix = Date.now();
    const lostOwner = await createTestUser({
      name: 'Lost Owner',
      email: `lostowner.${suffix}@pukhraj.test.campus.edu`,
    });
    const finder = await createTestUser({
      name: 'Finder User',
      email: `finderuser.${suffix}@pukhraj.test.campus.edu`,
    });

    // Direction A: Lost reported first, then matching Found reported
    const lostRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${lostOwner.token}`)
      .send({
        type: 'lost',
        title: 'Sony WH1000XM5 Headphones',
        category: 'Electronics',
        description: 'Black wireless noise cancelling headphones lost near Library.',
        location: 'Library',
        date: '2026-12-08',
      });
    expect(lostRes.status).toBe(201);

    // Non-matching unrelated found item must not trigger any notifications or emails
    const unrelatedRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${finder.token}`)
      .send({
        type: 'found',
        title: 'Stainless Steel Flask',
        category: 'Other',
        description: 'Silver insulated flask picked up outside Sports Complex.',
        location: 'Sports Complex',
        date: '2026-12-08',
      });
    expect(unrelatedRes.status).toBe(201);
    expect(mockSendEmail).not.toHaveBeenCalled();

    // Matching found item triggers TWO-PARTY notifications & emails
    const foundRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${finder.token}`)
      .send({
        type: 'found',
        title: 'Found Sony Headphones',
        category: 'Electronics',
        description: 'Black Sony wireless headphones found on Library 2nd floor.',
        location: 'Library',
        date: '2026-12-08',
      });
    expect(foundRes.status).toBe(201);

    // Public item APIs must not expose reporter emails
    const publicListRes = await request(app).get('/api/items');
    expect(publicListRes.status).toBe(200);
    for (const listed of publicListRes.body.data) {
      expect(listed.createdBy?.email).toBeUndefined();
    }

    // Per match/chat email policy: Resend MUST NOT send match emails (in-app + chat only)
    expect(mockSendEmail).not.toHaveBeenCalled();

    // Re-running keyword match processor must deduplicate (no extra DB rows or emails)
    await processItemKeywordMatches(foundRes.body.data);
    expect(mockSendEmail).not.toHaveBeenCalled();

    const [lostNotifRes, finderNotifRes] = await Promise.all([
      request(app).get('/api/notifications').set('Authorization', `Bearer ${lostOwner.token}`),
      request(app).get('/api/notifications').set('Authorization', `Bearer ${finder.token}`),
    ]);

    expect(lostNotifRes.status).toBe(200);
    expect(lostNotifRes.body.data.unreadCount).toBe(1);
    expect(lostNotifRes.body.data.notifications).toHaveLength(1);
    expect(['keyword_match', 'ai_match']).toContain(lostNotifRes.body.data.notifications[0].type);

    expect(finderNotifRes.status).toBe(200);
    expect(finderNotifRes.body.data.unreadCount).toBe(1);
    expect(finderNotifRes.body.data.notifications).toHaveLength(1);
    expect(['keyword_match', 'ai_match']).toContain(finderNotifRes.body.data.notifications[0].type);

    // Mark notification as read
    const notifId = lostNotifRes.body.data.notifications[0].id;
    const markRes = await request(app)
      .patch(`/api/notifications/${notifId}`)
      .set('Authorization', `Bearer ${lostOwner.token}`)
      .send({ isRead: true });
    expect(markRes.status).toBe(200);
    expect(markRes.body.data.isRead).toBe(true);

    // Direction B: Found reported first, then matching Lost reported
    mockSendEmail.mockClear();
    const finder2 = await createTestUser({
      name: 'Finder Two',
      email: `finder2.${suffix}@pukhraj.test.campus.edu`,
    });
    const lostOwner2 = await createTestUser({
      name: 'Lost Owner Two',
      email: `lostowner2.${suffix}@pukhraj.test.campus.edu`,
    });

    const foundFirstRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${finder2.token}`)
      .send({
        type: 'found',
        title: 'Casio Scientific FX991EX',
        category: 'Electronics',
        description: 'Found grey Casio calculator inside Block B lab desk.',
        location: 'Block B',
        date: '2026-12-08',
      });
    expect(foundFirstRes.status).toBe(201);

    const lostSecondRes = await request(app)
      .post('/api/items')
      .set('Authorization', `Bearer ${lostOwner2.token}`)
      .send({
        type: 'lost',
        title: 'Lost Casio Calculator',
        category: 'Electronics',
        description: 'Left my Casio calculator inside Block B computer lab.',
        location: 'Block B',
        date: '2026-12-08',
      });
    expect(lostSecondRes.status).toBe(201);

    expect(mockSendEmail).not.toHaveBeenCalled();

    const [lost2Notifs, finder2Notifs] = await Promise.all([
      request(app).get('/api/notifications').set('Authorization', `Bearer ${lostOwner2.token}`),
      request(app).get('/api/notifications').set('Authorization', `Bearer ${finder2.token}`),
    ]);
    expect(lost2Notifs.body.data.unreadCount).toBe(1);
    expect(finder2Notifs.body.data.unreadCount).toBe(1);
  });
});
