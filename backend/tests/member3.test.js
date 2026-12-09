// =============================================================================
// Campus Lost & Found Registry — Member 3 Jest Test Suite
// =============================================================================
// Covers:
//   1. Gemini AI image classification (valid, invalid JSON, API failure, missing key, format, size)
//   2. AI matching service (pair scoring, different categories, duplicate & self-match prevention, notification dedup)
//   3. Admin API security & endpoints (401, 403, stats, items/claims lists, invalid pagination/filters)
// =============================================================================

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:5432/campus_lost_found_test';
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';

const mockUsers = {
  userToken: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'student@campus.edu',
    name: 'Campus Student',
    role: 'user',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
  },
  adminToken: {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'admin@campus.edu',
    name: 'Campus Admin',
    role: 'admin',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
  },
};

const mockProfiles = new Map([
  [
    mockUsers.userToken.id,
    {
      id: mockUsers.userToken.id,
      email: mockUsers.userToken.email,
      name: mockUsers.userToken.name,
      role: 'user',
      emailVerified: true,
    },
  ],
  [
    mockUsers.adminToken.id,
    {
      id: mockUsers.adminToken.id,
      email: mockUsers.adminToken.email,
      name: mockUsers.adminToken.name,
      role: 'admin',
      emailVerified: true,
    },
  ],
]);

const mockNotificationsStore = new Map();
const mockMatchesStore = new Map();
const mockSendEmail = jest.fn(async () => ({ sent: false, reason: 'TEST_MODE' }));

const mockPrisma = {
  profile: {
    findUnique: jest.fn(async ({ where }) => mockProfiles.get(where.id) || null),
    count: jest.fn(async () => 12),
    findMany: jest.fn(async () => [...mockProfiles.values()]),
    update: jest.fn(async ({ where, data }) => ({ ...mockProfiles.get(where.id), ...data })),
  },
  item: {
    count: jest.fn(async () => 5),
    findMany: jest.fn(async () => []),
    findUnique: jest.fn(async () => null),
  },
  claim: {
    count: jest.fn(async () => 3),
    findMany: jest.fn(async () => []),
  },
  lostFoundMatch: {
    count: jest.fn(async () => 2),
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

describe('Member 3 — Gemini AI Classification, AI Matching & Admin Dashboard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationsStore.clear();
    mockMatchesStore.clear();
  });

  // =========================================================================
  // 1. Gemini Image Classification Tests
  // =========================================================================
  describe('Gemini Classification Service', () => {
    const validFile = {
      mimetype: 'image/jpeg',
      size: 1024,
      buffer: Buffer.from('fake-jpeg-bytes'),
    };

    it('returns structured classification for a valid Gemini JSON response', async () => {
      const mockClient = {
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

      const result = await classifyItemImage(validFile, { client: mockClient });
      expect(result).toEqual({
        category: 'Electronics',
        description: 'Black wireless headphones in a carrying case',
        tags: ['headphones', 'black', 'wireless'],
        confidence: 0.94,
      });
    });

    it('rejects invalid Gemini JSON response safely', async () => {
      const mockClient = {
        models: {
          generateContent: jest.fn(async () => ({
            text: 'not valid json {{{',
          })),
        },
      };

      await expect(classifyItemImage(validFile, { client: mockClient })).rejects.toMatchObject({
        statusCode: 502,
        code: 'GEMINI_INVALID_JSON',
      });
    });

    it('handles Gemini API failure gracefully', async () => {
      const mockClient = {
        models: {
          generateContent: jest.fn(async () => {
            throw new Error('Upstream network error');
          }),
        },
      };

      await expect(classifyItemImage(validFile, { client: mockClient })).rejects.toMatchObject({
        statusCode: 502,
        code: 'GEMINI_API_ERROR',
      });
    });

    it('throws 503 when GEMINI_API_KEY is missing', async () => {
      const prev = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;

      await expect(classifyItemImage(validFile)).rejects.toMatchObject({
        statusCode: 503,
        code: 'GEMINI_NOT_CONFIGURED',
      });

      if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    });

    it('rejects unsupported image formats', async () => {
      const badFile = {
        mimetype: 'application/pdf',
        size: 500,
        buffer: Buffer.from('pdf-data'),
      };

      await expect(classifyItemImage(badFile)).rejects.toMatchObject({
        statusCode: 400,
        code: 'UNSUPPORTED_IMAGE_FORMAT',
      });
    });

    it('rejects oversized images (> 5 MB)', async () => {
      const oversizedFile = {
        mimetype: 'image/png',
        size: 6 * 1024 * 1024,
        buffer: Buffer.from('x'),
      };

      await expect(classifyItemImage(oversizedFile)).rejects.toMatchObject({
        statusCode: 400,
        code: 'INVALID_IMAGE_SIZE',
      });
    });
  });

  // =========================================================================
  // 2. AI Matching Tests
  // =========================================================================
  describe('AI Matching Service', () => {
    const lostHeadphones = {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      type: 'lost',
      title: 'Black wireless headphones',
      category: 'Electronics',
      description: 'Black Sony wireless headphones lost near Library',
      location: 'Library',
      status: 'Open',
      createdById: mockUsers.userToken.id,
    };

    const foundHeadphones = {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      type: 'found',
      title: 'Black Bluetooth headphones in a case',
      category: 'Electronics',
      description: 'Found black wireless headphones in carrying case at Library',
      location: 'Library',
      status: 'Open',
      createdById: mockUsers.adminToken.id,
      createdBy: mockProfiles.get(mockUsers.adminToken.id),
    };

    const foundWaterBottle = {
      id: 'cccc3333-3333-4333-8333-333333333333',
      type: 'found',
      title: 'Green metal water bottle',
      category: 'Other',
      description: 'Stainless steel bottle found in Cafeteria',
      location: 'Cafeteria',
      status: 'Open',
      createdById: mockUsers.adminToken.id,
      createdBy: mockProfiles.get(mockUsers.adminToken.id),
    };

    it('calculates high match score for matching lost and found items', async () => {
      const result = await scoreItemPair(lostHeadphones, foundHeadphones, { useGemini: false });
      expect(result.matchScore).toBeGreaterThanOrEqual(75);
      expect(result.matchStatus).toBe('potential_match');
      expect(result.reasons).toContain('Same item category');
    });

    it('scores unrelated items in different categories low', async () => {
      const result = await scoreItemPair(lostHeadphones, foundWaterBottle, { useGemini: false });
      expect(result.matchScore).toBeLessThan(50);
      expect(result.matchStatus).toBe('low_confidence');
    });

    it('prevents self-matching (same item or same owner)', async () => {
      const selfItem = await scoreItemPair(lostHeadphones, lostHeadphones, { useGemini: false });
      expect(selfItem.matchScore).toBe(0);
      expect(selfItem.matchStatus).toBe('no_match');

      const sameOwnerFound = { ...foundHeadphones, createdById: lostHeadphones.createdById };
      const sameOwnerResult = await scoreItemPair(lostHeadphones, sameOwnerFound, {
        useGemini: false,
      });
      expect(sameOwnerResult.matchScore).toBe(0);
      expect(sameOwnerResult.matchStatus).toBe('no_match');
    });

    it('prevents duplicate LostFoundMatch rows and deduplicates notifications without sending real emails', async () => {
      mockPrisma.item.findMany.mockResolvedValueOnce([foundHeadphones]);
      const firstRun = await findAndSaveMatchesForItem(lostHeadphones, { useGemini: false });
      expect(firstRun).toHaveLength(1);
      expect(mockPrisma.lostFoundMatch.upsert).toHaveBeenCalledTimes(1);
      expect(mockNotificationsStore.size).toBe(2); // 1 for lost owner, 1 for found owner
      expect(mockSendEmail).not.toHaveBeenCalled();

      // Running again with skipExisting: true skips already-stored pairs
      mockPrisma.item.findMany.mockResolvedValueOnce([foundHeadphones]);
      const secondRun = await findAndSaveMatchesForItem(lostHeadphones, { useGemini: false });
      expect(secondRun).toHaveLength(0);
      expect(mockNotificationsStore.size).toBe(2);
    });
  });

  // =========================================================================
  // 3. Admin API Security & Endpoint Tests
  // =========================================================================
  describe('Admin APIs', () => {
    it('returns 401 for unauthenticated requests', async () => {
      const res = await request(app).get('/api/admin/stats');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('returns 403 for authenticated non-admin users', async () => {
      const res = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', 'Bearer userToken');
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('allows admin to access dashboard statistics', async () => {
      const res = await request(app)
        .get('/api/admin/stats')
        .set('Authorization', 'Bearer adminToken');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        totalUsers: 12,
        totalLostItems: 5,
        totalFoundItems: 5,
        totalClaims: 3,
      });
    });

    it('allows admin to retrieve paginated items and claims lists', async () => {
      const itemsRes = await request(app)
        .get('/api/admin/items?page=1&limit=10&status=Open')
        .set('Authorization', 'Bearer adminToken');
      expect(itemsRes.status).toBe(200);
      expect(itemsRes.body.success).toBe(true);
      expect(itemsRes.body.pagination).toMatchObject({ page: 1, limit: 10 });

      const claimsRes = await request(app)
        .get('/api/admin/claims?page=1&limit=10&status=Pending')
        .set('Authorization', 'Bearer adminToken');
      expect(claimsRes.status).toBe(200);
      expect(claimsRes.body.success).toBe(true);
      expect(claimsRes.body.pagination).toMatchObject({ page: 1, limit: 10 });
    });

    it('rejects invalid pagination and filter parameters safely with 400', async () => {
      const res = await request(app)
        .get('/api/admin/items?page=-5&limit=9999&status=INVALID')
        .set('Authorization', 'Bearer adminToken');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });
});
