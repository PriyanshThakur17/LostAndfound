// =============================================================================
// Campus Lost & Found Registry — Member 4 Final Integration & Security QA Suite
// =============================================================================
// Uses isolated mocks for Prisma, Supabase Auth/Storage, Gemini AI, and Resend
// so tests never touch production databases, send real emails, or call paid AI APIs.
// =============================================================================

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/campus_lost_found_test';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = 'test-publishable-key';
process.env.SUPABASE_SECRET_KEY = 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.GEMINI_API_KEY = 'test-gemini-key-placeholder';

const USER_1_ID = '11111111-1111-4111-8111-111111111111';
const USER_2_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const LOST_ITEM_ID = 'aaaa1111-1111-4111-8111-111111111111';
const FOUND_ITEM_ID = 'bbbb2222-2222-4222-8222-222222222222';
const MATCH_ID = 'cccc3333-3333-4333-8333-333333333333';
const CLAIM_ID = 'dddd4444-4444-4444-8444-444444444444';
const NOTIF_ID = 'eeee5555-5555-4555-8555-555555555555';

const mockUsers = {
  user1Token: {
    id: USER_1_ID,
    email: 'student1@campus.edu',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    user_metadata: { name: 'Student One' },
  },
  user2Token: {
    id: USER_2_ID,
    email: 'student2@campus.edu',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    user_metadata: { name: 'Student Two' },
  },
  adminToken: {
    id: ADMIN_ID,
    email: 'admin@campus.edu',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    user_metadata: { name: 'Campus Admin' },
  },
};

const mockProfiles = new Map();
const mockItems = new Map();
const mockClaims = new Map();
const mockMatches = new Map();
const mockNotifications = new Map();

const mockGenerateContent = jest.fn();
const mockSendEmail = jest.fn(async () => ({ sent: true, id: 'mock-email-1' }));

await jest.unstable_mockModule('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({
    models: {
      generateContent: mockGenerateContent,
    },
  })),
}));

await jest.unstable_mockModule('../services/emailService.js', () => ({
  sendEmail: mockSendEmail,
  sendWelcomeEmail: jest.fn(async () => ({ sent: true, id: 'mock-welcome-1' })),
}));

const mockPrisma = {
  $queryRaw: jest.fn(async () => [{ '?column?': 1 }]),
  profile: {
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return mockProfiles.get(where.id) || null;
      if (where.email) {
        return [...mockProfiles.values()].find((p) => p.email === where.email) || null;
      }
      return null;
    }),
    count: jest.fn(async () => mockProfiles.size),
    findMany: jest.fn(async () => [...mockProfiles.values()]),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockProfiles.get(where.id);
      if (!existing) return null;
      const updated = { ...existing, ...data };
      mockProfiles.set(where.id, updated);
      return updated;
    }),
  },
  item: {
    count: jest.fn(async ({ where } = {}) => {
      const list = [...mockItems.values()];
      if (!where) return list.length;
      return list.filter((it) => {
        if (where.type && it.type !== where.type) return false;
        if (where.status && it.status !== where.status) return false;
        return true;
      }).length;
    }),
    findUnique: jest.fn(async ({ where }) => mockItems.get(where.id) || null),
    findMany: jest.fn(async ({ where } = {}) => {
      return [...mockItems.values()].filter((it) => {
        if (where?.type && it.type !== where.type) return false;
        if (where?.status && it.status !== where.status) return false;
        if (where?.id?.not && it.id === where.id.not) return false;
        if (where?.createdById?.not && it.createdById === where.createdById.not) return false;
        return true;
      });
    }),
  },
  claim: {
    count: jest.fn(async () => mockClaims.size),
    findUnique: jest.fn(async ({ where }) => mockClaims.get(where.id) || null),
    findMany: jest.fn(async () => [...mockClaims.values()]),
  },
  lostFoundMatch: {
    count: jest.fn(async () => mockMatches.size),
    findUnique: jest.fn(async ({ where }) => mockMatches.get(where.id) || null),
    findMany: jest.fn(async ({ where } = {}) => {
      return [...mockMatches.values()].filter((m) => {
        if (where?.lostItemId && m.lostItemId !== where.lostItemId) return false;
        if (where?.foundItemId && m.foundItemId !== where.foundItemId) return false;
        return true;
      });
    }),
    upsert: jest.fn(async ({ where, create, update }) => {
      const existing = [...mockMatches.values()].find(
        (m) =>
          m.lostItemId === where.lostItemId_foundItemId.lostItemId &&
          m.foundItemId === where.lostItemId_foundItemId.foundItemId
      );
      if (existing) {
        const updated = { ...existing, ...update };
        mockMatches.set(updated.id, updated);
        return updated;
      }
      const created = {
        id: MATCH_ID,
        ...create,
        lostItem: mockItems.get(create.lostItemId) || null,
        foundItem: mockItems.get(create.foundItemId) || null,
      };
      mockMatches.set(created.id, created);
      return created;
    }),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockMatches.get(where.id);
      const updated = { ...existing, ...data };
      mockMatches.set(where.id, updated);
      return updated;
    }),
  },
  notification: {
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return mockNotifications.get(where.id) || null;
      if (where.userId_dedupeKey) {
        return (
          [...mockNotifications.values()].find(
            (n) =>
              n.userId === where.userId_dedupeKey.userId &&
              n.dedupeKey === where.userId_dedupeKey.dedupeKey
          ) || null
        );
      }
      return null;
    }),
    findMany: jest.fn(async ({ where } = {}) => {
      return [...mockNotifications.values()].filter((n) => n.userId === where?.userId);
    }),
    count: jest.fn(async ({ where } = {}) => {
      return [...mockNotifications.values()].filter((n) => {
        if (where?.userId && n.userId !== where.userId) return false;
        if (where?.isRead !== undefined && n.isRead !== where.isRead) return false;
        return true;
      }).length;
    }),
    create: jest.fn(async ({ data }) => {
      const id = `notif-${mockNotifications.size + 1}`;
      const record = { id, isRead: false, ...data };
      mockNotifications.set(id, record);
      return record;
    }),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockNotifications.get(where.id);
      const updated = { ...existing, ...data };
      mockNotifications.set(where.id, updated);
      return updated;
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      for (const [id, n] of mockNotifications.entries()) {
        if (n.userId === where.userId && (where.isRead === undefined || n.isRead === where.isRead)) {
          mockNotifications.set(id, { ...n, ...data });
          count++;
        }
      }
      return { count };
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
        const user = mockUsers[token];
        if (!user) return { data: { user: null }, error: { message: 'Invalid JWT' } };
        return { data: { user }, error: null };
      },
      admin: {
        async signOut() {
          return { error: null };
        },
      },
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths) => ({
          data: (paths || []).map((p) => ({ path: p, signedUrl: `https://signed.test/${p}` })),
          error: null,
        }),
        createSignedUrl: async (p) => ({
          data: { signedUrl: `https://signed.test/${p}` },
          error: null,
        }),
      }),
    },
  }),
  getSupabasePublic: () => ({}),
}));

const { app } = await import('../server.js');
const { processItemKeywordMatches } = await import('../services/notificationService.js');
const { findAndSaveMatchesForItem } = await import('../services/aiMatchingService.js');

describe('Member 4 — Final Integration, Security & QA Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProfiles.clear();
    mockItems.clear();
    mockClaims.clear();
    mockMatches.clear();
    mockNotifications.clear();

    const p1 = {
      id: USER_1_ID,
      email: 'student1@campus.edu',
      name: 'Student One',
      role: 'user',
      emailVerified: true,
      welcomeEmailSent: true,
    };
    const p2 = {
      id: USER_2_ID,
      email: 'student2@campus.edu',
      name: 'Student Two',
      role: 'user',
      emailVerified: true,
      welcomeEmailSent: true,
    };
    const pAdmin = {
      id: ADMIN_ID,
      email: 'admin@campus.edu',
      name: 'Campus Admin',
      role: 'admin',
      emailVerified: true,
      welcomeEmailSent: true,
    };
    mockProfiles.set(USER_1_ID, p1);
    mockProfiles.set(USER_2_ID, p2);
    mockProfiles.set(ADMIN_ID, pAdmin);

    mockItems.set(LOST_ITEM_ID, {
      id: LOST_ITEM_ID,
      type: 'lost',
      title: 'Black Sony Wireless Headphones',
      category: 'Electronics',
      description: 'Black Sony WH1000XM5 headphones lost in Library 2nd floor.',
      location: 'Library',
      status: 'Open',
      date: new Date('2026-12-08'),
      imagePath: null,
      createdById: USER_1_ID,
      createdBy: p1,
    });

    mockItems.set(FOUND_ITEM_ID, {
      id: FOUND_ITEM_ID,
      type: 'found',
      title: 'Found Black Sony Headphones',
      category: 'Electronics',
      description: 'Found black Sony wireless headphones at Library reading room.',
      location: 'Library',
      status: 'Open',
      date: new Date('2026-12-08'),
      imagePath: 'items/2222/headphones.png',
      createdById: USER_2_ID,
      createdBy: p2,
    });

    mockClaims.set(CLAIM_ID, {
      id: CLAIM_ID,
      itemId: FOUND_ITEM_ID,
      claimantId: ADMIN_ID,
      claimType: 'ownership_claim',
      status: 'Pending',
      verificationAnswers: { itemColor: 'Black', uniqueFeature: 'Scratch on left cup' },
      item: mockItems.get(FOUND_ITEM_ID),
      claimant: pAdmin,
    });

    mockNotifications.set(NOTIF_ID, {
      id: NOTIF_ID,
      userId: USER_1_ID,
      type: 'keyword_match',
      title: 'Possible match',
      message: 'A found item matched your lost report.',
      isRead: false,
      dedupeKey: `match:${LOST_ITEM_ID}:${FOUND_ITEM_ID}`,
    });
  });

  // 1. Health & API error handling
  it('1. GET /api/health returns healthy PostgreSQL/Prisma status and unknown routes return 404', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({
      success: true,
      status: 'healthy',
      database: 'connected',
      orm: 'prisma',
      provider: 'postgresql',
    });

    const notFoundRes = await request(app).get('/api/does-not-exist');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.success).toBe(false);
  });

  it('2. Rejects malformed JSON payloads with 400 without exposing stack traces', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.stack).toBeUndefined();
  });

  // 2. Auth role tampering & privilege escalation protection
  it('3. Blocks privilege escalation during registration and profile updates', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Attacker',
      email: 'attacker@campus.edu',
      password: 'Password123!',
      role: 'admin',
    });
    expect(regRes.status).toBe(403);
    expect(regRes.body.success).toBe(false);

    const patchRes = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', 'Bearer user1Token')
      .send({ role: 'admin' });
    expect(patchRes.status).toBe(403);
    expect(patchRes.body.success).toBe(false);
  });

  // 3. AI Classification endpoint (mocked Gemini)
  it('4. POST /api/ai/classify requires auth, validates file presence, and handles valid + invalid Gemini responses', async () => {
    const unauth = await request(app).post('/api/ai/classify');
    expect(unauth.status).toBe(401);

    const noFile = await request(app)
      .post('/api/ai/classify')
      .set('Authorization', 'Bearer user1Token');
    expect(noFile.status).toBe(400);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        category: 'Electronics',
        description: 'Black Sony over-ear wireless headphones.',
        tags: ['sony', 'black', 'headphones'],
        confidence: 0.91,
      }),
    });

    const validImg = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const okRes = await request(app)
      .post('/api/ai/classify')
      .set('Authorization', 'Bearer user1Token')
      .attach('image', validImg, { filename: 'hp.png', contentType: 'image/png' });

    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);
    expect(okRes.body.data).toMatchObject({
      category: 'Electronics',
      confidence: 0.91,
    });

    mockGenerateContent.mockResolvedValueOnce({ text: 'invalid-non-json' });
    const badAiRes = await request(app)
      .post('/api/ai/classify')
      .set('Authorization', 'Bearer user1Token')
      .attach('image', validImg, { filename: 'hp.png', contentType: 'image/png' });

    expect(badAiRes.status).toBe(502);
    expect(badAiRes.body.code).toBe('GEMINI_INVALID_JSON');
    expect(badAiRes.body.fallbackAvailable).toBe(true);
  });

  // 4. AI Matching authorization & scoring
  it('5. AI matching endpoints enforce owner/admin authorization and return scored matches', async () => {
    // Non-owner user2 cannot inspect or trigger matches for user1's lost item
    const forbiddenGet = await request(app)
      .get(`/api/ai/matches/${LOST_ITEM_ID}`)
      .set('Authorization', 'Bearer user2Token');
    expect(forbiddenGet.status).toBe(403);

    const forbiddenPost = await request(app)
      .post(`/api/ai/match/${LOST_ITEM_ID}`)
      .set('Authorization', 'Bearer user2Token');
    expect(forbiddenPost.status).toBe(403);

    // Owner user1 can trigger matching and retrieve signed match records
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({ matchScore: 92, reasons: ['Same Sony model and Library location'] }),
    });

    const runRes = await request(app)
      .post(`/api/ai/match/${LOST_ITEM_ID}`)
      .set('Authorization', 'Bearer user1Token');
    expect(runRes.status).toBe(200);
    expect(runRes.body.data.matches).toHaveLength(1);
    expect(runRes.body.data.matches[0].matchScore).toBeGreaterThanOrEqual(75);

    const getRes = await request(app)
      .get(`/api/ai/matches/${LOST_ITEM_ID}`)
      .set('Authorization', 'Bearer user1Token');
    expect(getRes.status).toBe(200);
    expect(getRes.body.data).toHaveLength(1);
    expect(getRes.body.data[0].foundItem.imageUrl).toContain('https://signed.test/');
  });

  // 5. Notification deduplication between Member 2 keyword match & Member 3 AI match
  it('6. Keyword match + AI match share dedupeKey and do not send duplicate notifications or emails', async () => {
    mockNotifications.clear();
    const lostItem = mockItems.get(LOST_ITEM_ID);

    await processItemKeywordMatches(lostItem);
    expect(mockNotifications.size).toBe(2);
    expect(mockSendEmail).toHaveBeenCalledTimes(2);

    await findAndSaveMatchesForItem(lostItem, { useGemini: false });
    // No duplicate notifications created beyond the 2 already stored
    expect(mockNotifications.size).toBe(2);
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
  });

  // 6. Notification privacy isolation & mark-all-read
  it('7. Users cannot update another user notification and can mark their own notifications read', async () => {
    const otherUserPatch = await request(app)
      .patch(`/api/notifications/${NOTIF_ID}`)
      .set('Authorization', 'Bearer user2Token')
      .send({ isRead: true });
    expect(otherUserPatch.status).toBe(403);

    const markAllRes = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', 'Bearer user1Token');
    expect(markAllRes.status).toBe(200);
    expect(markAllRes.body.data.updatedCount).toBe(1);
  });

  // 7. Admin authorization, role restrictions, and self-review prevention
  it('8. Admin endpoints enforce admin role, block self-demotion, and block self-claim approval', async () => {
    const userUsersRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', 'Bearer user1Token');
    expect(userUsersRes.status).toBe(403);

    const userMatchesRes = await request(app)
      .patch(`/api/admin/matches/${MATCH_ID}`)
      .set('Authorization', 'Bearer user1Token')
      .send({ matchStatus: 'Confirmed' });
    expect(userMatchesRes.status).toBe(403);

    // Admin cannot demote themselves
    const selfDemote = await request(app)
      .patch(`/api/admin/users/${ADMIN_ID}/role`)
      .set('Authorization', 'Bearer adminToken')
      .send({ role: 'user' });
    expect(selfDemote.status).toBe(400);

    // Admin can promote another user
    const promoteRes = await request(app)
      .patch(`/api/admin/users/${USER_1_ID}/role`)
      .set('Authorization', 'Bearer adminToken')
      .send({ role: 'admin' });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.role).toBe('admin');

    // Admin cannot approve a claim they submitted themselves
    const selfApproveClaim = await request(app)
      .patch(`/api/claims/${CLAIM_ID}`)
      .set('Authorization', 'Bearer adminToken')
      .send({ status: 'Approved' });
    expect(selfApproveClaim.status).toBe(403);

    // Admin can confirm/dismiss matches
    mockMatches.set(MATCH_ID, {
      id: MATCH_ID,
      lostItemId: LOST_ITEM_ID,
      foundItemId: FOUND_ITEM_ID,
      matchScore: 88,
      matchStatus: 'Pending',
    });
    const confirmMatch = await request(app)
      .patch(`/api/admin/matches/${MATCH_ID}`)
      .set('Authorization', 'Bearer adminToken')
      .send({ matchStatus: 'Confirmed' });
    expect(confirmMatch.status).toBe(200);
    expect(confirmMatch.body.data.matchStatus).toBe('Confirmed');
  });
});
