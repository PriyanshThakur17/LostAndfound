// =============================================================================
// Campus Lost & Found Registry — Member 3 Test Suite (5 Tests)
// Member: Ansh Walia (Roll No: 2410998512)
// Module: Gemini AI Classification, AI Matching & Admin Dashboard
// =============================================================================

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/campus_lost_found_test';
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.AI_MATCH_THRESHOLD = '60';
process.env.AI_STRONG_MATCH_THRESHOLD = '80';

const mockUsers = {
  userToken: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'student@campus.edu',
    name: 'Campus Student',
    role: 'user',
    isActive: true,
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
  },
  adminToken: {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'admin@campus.edu',
    name: 'Campus Admin',
    role: 'admin',
    isActive: true,
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
  },
};

const mockProfiles = new Map();
const mockItemsStore = new Map();
const mockNotificationsStore = new Map();
const mockMatchesStore = new Map();
const mockConversationsStore = new Map();
const mockMessageReportsStore = new Map();
const mockAuditLogs = [];
const mockSendEmail = jest.fn(async () => ({ sent: false, reason: 'TEST_MODE' }));

const ITEM_ID = 'aaaa1111-1111-4111-8111-111111111111';
const REPORT_ID = '99999999-9999-4999-8999-999999999999';
const CONV_ID = '88888888-8888-4888-8888-888888888888';

const mockPrisma = {
  profile: {
    findUnique: jest.fn(async ({ where }) => mockProfiles.get(where.id) || null),
    count: jest.fn(async () => mockProfiles.size),
    findMany: jest.fn(async () => [...mockProfiles.values()].map((p) => ({ ...p, items: [], _count: { items: 0, claims: 0 } }))),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockProfiles.get(where.id);
      if (!existing) return null;
      const updated = { ...existing, ...data };
      mockProfiles.set(where.id, updated);
      return updated;
    }),
  },
  item: {
    count: jest.fn(async () => 5),
    findMany: jest.fn(async () => [...mockItemsStore.values()]),
    findUnique: jest.fn(async ({ where }) => mockItemsStore.get(where.id) || null),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockItemsStore.get(where.id);
      if (!existing) return null;
      const updated = { ...existing, ...data, createdBy: mockProfiles.get(existing.createdById) };
      mockItemsStore.set(where.id, updated);
      return updated;
    }),
  },
  claim: {
    count: jest.fn(async () => 3),
    findMany: jest.fn(async () => []),
  },
  lostFoundMatch: {
    count: jest.fn(async () => mockMatchesStore.size),
    findMany: jest.fn(async () => [...mockMatchesStore.values()]),
    findUnique: jest.fn(async ({ where }) => mockMatchesStore.get(where.id) || null),
    upsert: jest.fn(async ({ where, create, update }) => {
      const key = `${where.lostItemId_foundItemId.lostItemId}:${where.lostItemId_foundItemId.foundItemId}`;
      const existing = mockMatchesStore.get(key);
      if (existing) {
        const updated = { ...existing, ...update };
        mockMatchesStore.set(key, updated);
        return updated;
      }
      const created = { id: `match-${mockMatchesStore.size + 1}`, ...create };
      mockMatchesStore.set(key, created);
      return created;
    }),
    update: jest.fn(async ({ where, data }) => ({ id: where.id, ...data })),
  },
  notification: {
    findUnique: jest.fn(async ({ where }) => {
      const key = `${where.userId_dedupeKey.userId}:${where.userId_dedupeKey.dedupeKey}`;
      return mockNotificationsStore.get(key) || null;
    }),
    create: jest.fn(async ({ data }) => {
      const key = `${data.userId}:${data.dedupeKey}`;
      const record = { id: `notif-${mockNotificationsStore.size + 1}`, ...data };
      mockNotificationsStore.set(key, record);
      return record;
    }),
  },
  conversation: {
    count: jest.fn(async () => mockConversationsStore.size),
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return mockConversationsStore.get(where.id) || null;
      if (where.matchId) return [...mockConversationsStore.values()].find((c) => c.matchId === where.matchId) || null;
      return null;
    }),
    create: jest.fn(async ({ data }) => {
      const conv = {
        id: CONV_ID,
        ...data,
        participants: (data.participants?.create || []).map((p, i) => ({ id: `part-${i}`, ...p })),
      };
      mockConversationsStore.set(conv.id, conv);
      return conv;
    }),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockConversationsStore.get(where.id);
      const updated = { ...existing, ...data };
      mockConversationsStore.set(where.id, updated);
      return updated;
    }),
  },
  messageReport: {
    count: jest.fn(async () => mockMessageReportsStore.size),
    findMany: jest.fn(async () => [...mockMessageReportsStore.values()]),
    findUnique: jest.fn(async ({ where }) => mockMessageReportsStore.get(where.id) || null),
  },
  adminAuditLog: {
    count: jest.fn(async () => mockAuditLogs.length),
    findMany: jest.fn(async () => [...mockAuditLogs].reverse()),
    create: jest.fn(async ({ data }) => {
      const entry = {
        id: `audit-${mockAuditLogs.length + 1}`,
        createdAt: new Date().toISOString(),
        admin: mockProfiles.get(data.adminId) || null,
        ...data,
      };
      mockAuditLogs.push(entry);
      return entry;
    }),
  },
};

await jest.unstable_mockModule('../config/prisma.js', () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

await jest.unstable_mockModule('../config/supabase.js', () => ({
  getSupabaseAdmin: () => ({
    auth: {
      async getUser(token) {
        const u = mockUsers[token];
        if (!u) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        return { data: { user: u }, error: null };
      },
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths) => ({
          data: (paths || []).map((p) => ({ path: p, signedUrl: `https://signed.test/${p}` })),
          error: null,
        }),
        createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed.test/${p}` }, error: null }),
      }),
    },
  }),
  getSupabasePublic: () => ({}),
}));

await jest.unstable_mockModule('../services/emailService.js', () => ({
  sendEmail: mockSendEmail,
  sendWelcomeEmail: jest.fn(async () => ({ sent: false })),
}));

const { classifyItemImage } = await import('../services/geminiService.js');
const { scoreItemPair, findAndSaveMatchesForItem } = await import('../services/aiMatchingService.js');
const { app } = await import('../server.js');

describe('Ansh Walia (Member 3 | 2410998512) — Gemini AI, AI Matching & Admin Dashboard (5 Tests)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationsStore.clear();
    mockMatchesStore.clear();
    mockConversationsStore.clear();
    mockMessageReportsStore.clear();
    mockAuditLogs.length = 0;

    mockProfiles.set(mockUsers.userToken.id, { ...mockUsers.userToken, emailVerified: true });
    mockProfiles.set(mockUsers.adminToken.id, { ...mockUsers.adminToken, emailVerified: true });

    mockItemsStore.set(ITEM_ID, {
      id: ITEM_ID,
      type: 'lost',
      title: 'Black wireless headphones',
      category: 'Electronics',
      description: 'Black Sony wireless headphones lost near Library',
      location: 'Library',
      status: 'Open',
      createdById: mockUsers.userToken.id,
      createdBy: mockProfiles.get(mockUsers.userToken.id),
    });

    mockMessageReportsStore.set(REPORT_ID, {
      id: REPORT_ID,
      conversationId: CONV_ID,
      reason: 'Harassment check',
      status: 'Open',
      conversation: {
        id: CONV_ID,
        status: 'Active',
        participants: [],
        messages: [{ id: 'msg-1', body: 'Reported test message', createdAt: new Date().toISOString(), sender: mockProfiles.get(mockUsers.userToken.id) }],
      },
    });
  });

  it('1. Gemini image classification handles valid responses and rejects invalid JSON, API failures, missing keys & bad uploads', async () => {
    const validFile = { mimetype: 'image/jpeg', size: 1024, buffer: Buffer.from('fake-jpeg-bytes') };

    const validClient = {
      models: {
        generateContent: jest.fn(async () => ({
          text: JSON.stringify({
            category: 'Electronics',
            description: 'Black wireless headphones in a carrying case',
            tags: ['headphones', 'black', 'wireless'],
            confidence: 0.94,
          }),
        })),
      },
    };
    const result = await classifyItemImage(validFile, { client: validClient });
    expect(result).toEqual({
      category: 'Electronics',
      description: 'Black wireless headphones in a carrying case',
      tags: ['headphones', 'black', 'wireless'],
      confidence: 0.94,
    });

    const invalidJsonClient = { models: { generateContent: jest.fn(async () => ({ text: 'bad {{{' })) } };
    await expect(classifyItemImage(validFile, { client: invalidJsonClient })).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEMINI_INVALID_JSON',
    });

    const errClient = { models: { generateContent: jest.fn(async () => { throw new Error('Network error'); }) } };
    await expect(classifyItemImage(validFile, { client: errClient })).rejects.toMatchObject({
      statusCode: 502,
      code: 'GEMINI_API_ERROR',
    });

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    await expect(classifyItemImage(validFile)).rejects.toMatchObject({
      statusCode: 503,
      code: 'GEMINI_NOT_CONFIGURED',
    });
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;

    await expect(
      classifyItemImage({ mimetype: 'application/pdf', size: 500, buffer: Buffer.from('pdf') })
    ).rejects.toMatchObject({ statusCode: 400, code: 'UNSUPPORTED_IMAGE_FORMAT' });

    await expect(
      classifyItemImage({ mimetype: 'image/png', size: 6 * 1024 * 1024, buffer: Buffer.from('x') })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_IMAGE_SIZE' });
  });

  it('2. AI matching computes tiered scores, scores unrelated items low, prevents self-matching & falls back deterministically', async () => {
    const lostHeadphones = {
      id: ITEM_ID,
      type: 'lost',
      title: 'Apple AirPods Pro 2 headphones',
      category: 'Electronics',
      brand: 'Apple',
      model: 'AirPods Pro 2',
      color: 'White',
      distinguishingFeatures: 'Blue campus sticker on hinge',
      description: 'White Apple AirPods Pro wireless headphones lost near Library',
      location: 'Library',
      date: new Date('2026-12-09'),
      status: 'Open',
      createdById: mockUsers.userToken.id,
    };
    const foundHeadphones = {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      type: 'found',
      title: 'Found Apple AirPods Pro 2 headphones',
      category: 'Electronics',
      brand: 'Apple',
      model: 'AirPods Pro 2',
      color: 'White',
      distinguishingFeatures: 'Blue campus sticker near hinge',
      description: 'Found white Apple AirPods Pro wireless headphones in carrying case at Library',
      location: 'Library',
      date: new Date('2026-12-09'),
      status: 'Open',
      createdById: mockUsers.adminToken.id,
    };
    const unrelatedBottle = {
      id: 'cccc3333-3333-4333-8333-333333333333',
      type: 'found',
      title: 'Green metal water bottle',
      category: 'Other',
      description: 'Stainless steel bottle found in Cafeteria',
      location: 'Cafeteria',
      status: 'Open',
      createdById: mockUsers.adminToken.id,
    };

    const strong = await scoreItemPair(lostHeadphones, foundHeadphones, { useGemini: false });
    expect(strong.matchScore).toBeGreaterThanOrEqual(80);
    expect(strong.matchTier).toBe('Strong potential match');
    expect(strong.matchStatus).toBe('potential_match');
    expect(strong.reasons).toContain('Same item category');

    const weak = await scoreItemPair(lostHeadphones, unrelatedBottle, { useGemini: false });
    expect(weak.matchScore).toBeLessThan(50);
    expect(weak.matchTier).toBe('Weak match');
    expect(weak.matchStatus).toBe('low_confidence');

    const selfItem = await scoreItemPair(lostHeadphones, lostHeadphones, { useGemini: false });
    expect(selfItem.matchScore).toBe(0);
    const sameOwner = await scoreItemPair(
      lostHeadphones,
      { ...foundHeadphones, createdById: lostHeadphones.createdById },
      { useGemini: false }
    );
    expect(sameOwner.matchScore).toBe(0);
  });

  it('3. AI matching prevents duplicate matches, skips weak chats, creates 1 conversation & notifies without sending Resend emails', async () => {
    const lostItem = mockItemsStore.get(ITEM_ID);
    const foundMatch = {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      type: 'found',
      title: 'Black wireless headphones found',
      category: 'Electronics',
      description: 'Found black Sony wireless headphones at Library',
      location: 'Library',
      status: 'Open',
      createdById: mockUsers.adminToken.id,
      createdBy: mockProfiles.get(mockUsers.adminToken.id),
    };
    const weakItem = {
      id: 'cccc3333-3333-4333-8333-333333333333',
      type: 'found',
      title: 'Wooden racket',
      category: 'Other',
      description: 'Tennis racket at Sports Complex',
      location: 'Sports Complex',
      status: 'Open',
      createdById: mockUsers.adminToken.id,
      createdBy: mockProfiles.get(mockUsers.adminToken.id),
    };

    mockPrisma.item.findMany.mockResolvedValueOnce([foundMatch, weakItem]);
    const firstRun = await findAndSaveMatchesForItem(lostItem, { useGemini: false });
    expect(firstRun).toHaveLength(1);
    expect(mockMatchesStore.size).toBe(1);
    expect(mockConversationsStore.size).toBe(1);
    expect(mockNotificationsStore.size).toBe(2);
    expect(mockSendEmail).not.toHaveBeenCalled();

    mockPrisma.item.findMany.mockResolvedValueOnce([foundMatch]);
    const secondRun = await findAndSaveMatchesForItem(lostItem, { useGemini: false });
    expect(secondRun).toHaveLength(0);
    expect(mockNotificationsStore.size).toBe(2);
  });

  it('4. Admin APIs enforce 401/403 RBAC, reject bad params with 400, and serve stats & paginated reports/claims', async () => {
    expect((await request(app).get('/api/admin/stats')).status).toBe(401);

    const nonAdmin = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', 'Bearer userToken');
    expect(nonAdmin.status).toBe(403);

    const statsRes = await request(app)
      .get('/api/admin/stats')
      .set('Authorization', 'Bearer adminToken');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data).toMatchObject({ totalUsers: 2, totalLostItems: 5, totalClaims: 3 });

    const itemsRes = await request(app)
      .get('/api/admin/items?page=1&limit=10&status=Open')
      .set('Authorization', 'Bearer adminToken');
    expect(itemsRes.status).toBe(200);
    expect(itemsRes.body.pagination).toMatchObject({ page: 1, limit: 10 });

    const claimsRes = await request(app)
      .get('/api/admin/claims?page=1&limit=10&status=Pending')
      .set('Authorization', 'Bearer adminToken');
    expect(claimsRes.status).toBe(200);

    const badParams = await request(app)
      .get('/api/admin/items?page=-5&limit=9999&status=INVALID')
      .set('Authorization', 'Bearer adminToken');
    expect(badParams.status).toBe(400);
  });

  it('5. Admin user suspension, report status transition rules & audited reported-chat inspection log actions safely', async () => {
    const suspendRes = await request(app)
      .patch(`/api/admin/users/${mockUsers.userToken.id}/status`)
      .set('Authorization', 'Bearer adminToken')
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.isActive).toBe(false);

    const toReturned = await request(app)
      .patch(`/api/admin/items/${ITEM_ID}/status`)
      .set('Authorization', 'Bearer adminToken')
      .send({ status: 'Returned', reason: 'Verified return' });
    expect(toReturned.status).toBe(200);
    expect(toReturned.body.data.status).toBe('Returned');

    const invalidTransition = await request(app)
      .patch(`/api/admin/items/${ITEM_ID}/status`)
      .set('Authorization', 'Bearer adminToken')
      .send({ status: 'Open' });
    expect(invalidTransition.status).toBe(400);

    const inspectReported = await request(app)
      .get(`/api/admin/reports/${REPORT_ID}/conversation`)
      .set('Authorization', 'Bearer adminToken');
    expect(inspectReported.status).toBe(200);
    expect(inspectReported.body.data.conversation.messages).toHaveLength(1);

    const logsRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Authorization', 'Bearer adminToken');
    expect(logsRes.status).toBe(200);
    const actions = logsRes.body.data.map((l) => l.action);
    expect(actions).toContain('USER_SUSPENDED');
    expect(actions).toContain('REPORT_STATUS_UPDATED');
    expect(actions).toContain('REPORTED_CONVERSATION_VIEWED');
  });
});
