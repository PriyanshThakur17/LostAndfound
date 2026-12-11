// =============================================================================
// Campus Lost & Found Registry — Member 4 Integration QA & Security Suite (5 Tests)
// Member: Priyansh Thakur (Roll No: 2410998564)
// Module: Integration QA, Auth/OTP fixes, Private Chat Security, Tests & Docs
// =============================================================================

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import fs from 'fs';
import path from 'path';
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
const OUTSIDER_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN_ID = '33333333-3333-4333-8333-333333333333';
const LOST_ITEM_ID = 'aaaa1111-1111-4111-8111-111111111111';
const FOUND_ITEM_ID = 'bbbb2222-2222-4222-8222-222222222222';
const MATCH_ID = 'cccc3333-3333-4333-8333-333333333333';
const CLAIM_ID = 'dddd4444-4444-4444-8444-444444444444';
const NOTIF_ID = 'eeee5555-5555-4555-8555-555555555555';
const CONV_ID = '77771111-1111-4111-8111-111111111111';
const MSG_ID = '66661111-1111-4111-8111-111111111111';
const REPORT_ID = '55551111-1111-4111-8111-111111111111';

const mockUsers = {
  user1Token: { id: USER_1_ID, email: 'student1@campus.edu', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Student One' } },
  user2Token: { id: USER_2_ID, email: 'student2@campus.edu', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Student Two' } },
  outsiderToken: { id: OUTSIDER_ID, email: 'outsider@campus.edu', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Outsider' } },
  adminToken: { id: ADMIN_ID, email: 'admin@campus.edu', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Campus Admin' } },
};

const mockProfiles = new Map();
const mockItems = new Map();
const mockClaims = new Map();
const mockMatches = new Map();
const mockNotifications = new Map();
const mockConversations = new Map();
const mockMessages = new Map();
const mockMessageReports = new Map();
const mockAuditLogs = [];

const mockGenerateContent = jest.fn();
const mockSendEmail = jest.fn(async () => ({ sent: true, id: 'mock-email-1' }));
const mockSendWelcomeEmail = jest.fn(async () => ({ sent: true, id: 'mock-welcome-1' }));

function makeMockSupabaseJwt(userId, methods = ['otp']) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      amr: methods.map((method) => ({ method, timestamp: Math.floor(Date.now() / 1000) })),
    })
  ).toString('base64url');
  return `${header}.${payload}.mock-sig`;
}

const mockDynamicSessions = new Map();
const mockOtpStore = new Map();
const mockResetCalls = [];
const mockAuthAccounts = new Map();

await jest.unstable_mockModule('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({ models: { generateContent: mockGenerateContent } })),
}));

await jest.unstable_mockModule('../services/emailService.js', () => ({
  sendEmail: mockSendEmail,
  sendWelcomeEmail: mockSendWelcomeEmail,
}));

const mockPrisma = {
  $queryRaw: jest.fn(async () => [{ '?column?': 1 }]),
  $transaction: jest.fn(async (arg) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    return arg(mockPrisma);
  }),
  profile: {
    findUnique: jest.fn(async ({ where }) => {
      if (where.id) return mockProfiles.get(where.id) || null;
      if (where.email) return [...mockProfiles.values()].find((p) => p.email === where.email) || null;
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
    count: jest.fn(async () => mockItems.size),
    findUnique: jest.fn(async ({ where }) => mockItems.get(where.id) || null),
    findMany: jest.fn(async ({ where } = {}) => {
      return [...mockItems.values()].filter((it) => {
        if (where?.type && it.type !== where.type) return false;
        if (where?.status) {
          if (typeof where.status === 'string' && it.status !== where.status) return false;
          if (where.status?.in && !where.status.in.includes(it.status)) return false;
        }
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
        (m) => m.lostItemId === where.lostItemId_foundItemId.lostItemId && m.foundItemId === where.lostItemId_foundItemId.foundItemId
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
        return [...mockNotifications.values()].find(
          (n) => n.userId === where.userId_dedupeKey.userId && n.dedupeKey === where.userId_dedupeKey.dedupeKey
        ) || null;
      }
      return null;
    }),
    findMany: jest.fn(async ({ where } = {}) => [...mockNotifications.values()].filter((n) => n.userId === where?.userId)),
    count: jest.fn(async ({ where } = {}) => [...mockNotifications.values()].filter((n) => n.userId === where?.userId && (where?.isRead === undefined || n.isRead === where.isRead)).length),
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
  conversation: {
    findUnique: jest.fn(async ({ where }) => {
      const conv = where.id
        ? mockConversations.get(where.id)
        : [...mockConversations.values()].find((c) => c.matchId === where.matchId);
      if (!conv) return null;
      return {
        ...conv,
        match: mockMatches.get(conv.matchId) || null,
        participants: conv.participants.map((p) => ({ ...p, user: mockProfiles.get(p.userId) })),
      };
    }),
    findMany: jest.fn(async ({ where } = {}) => {
      const uid = where?.participants?.some?.userId;
      return [...mockConversations.values()]
        .filter((c) => !uid || c.participants.some((p) => p.userId === uid))
        .map((conv) => ({
          ...conv,
          match: mockMatches.get(conv.matchId) || null,
          participants: conv.participants.map((p) => ({ ...p, user: mockProfiles.get(p.userId) })),
          messages: [...mockMessages.values()].filter((m) => m.conversationId === conv.id),
        }));
    }),
    create: jest.fn(async ({ data }) => {
      const id = CONV_ID;
      const participants = (data.participants?.create || []).map((p, idx) => ({
        id: `part-${idx + 1}`,
        conversationId: id,
        isBlocked: false,
        lastReadAt: null,
        ...p,
      }));
      const conv = { id, ...data, participants };
      mockConversations.set(id, conv);
      return conv;
    }),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockConversations.get(where.id);
      const updated = { ...existing, ...data };
      mockConversations.set(where.id, updated);
      return {
        ...updated,
        match: mockMatches.get(updated.matchId) || null,
        participants: updated.participants.map((p) => ({ ...p, user: mockProfiles.get(p.userId) })),
      };
    }),
  },
  conversationParticipant: {
    update: jest.fn(async ({ where, data }) => {
      for (const conv of mockConversations.values()) {
        const part = conv.participants.find((p) => p.id === where.id);
        if (part) {
          Object.assign(part, data);
          return part;
        }
      }
      return null;
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      const conv = mockConversations.get(where.conversationId);
      if (conv) {
        for (const p of conv.participants) {
          if (p.userId === where.userId) {
            Object.assign(p, data);
            count++;
          }
        }
      }
      return { count };
    }),
  },
  message: {
    count: jest.fn(async ({ where } = {}) => {
      return [...mockMessages.values()].filter((m) => {
        if (where?.conversationId && m.conversationId !== where.conversationId) return false;
        if (where?.senderId?.not && m.senderId === where.senderId.not) return false;
        if (where?.isHidden !== undefined && m.isHidden !== where.isHidden) return false;
        return true;
      }).length;
    }),
    findMany: jest.fn(async ({ where } = {}) =>
      [...mockMessages.values()]
        .filter((m) => m.conversationId === where?.conversationId)
        .map((m) => ({ ...m, sender: mockProfiles.get(m.senderId) || null }))
    ),
    findFirst: jest.fn(async ({ where }) =>
      [...mockMessages.values()].find((m) => m.id === where.id && m.conversationId === where.conversationId) || null
    ),
    create: jest.fn(async ({ data }) => {
      const msg = { id: MSG_ID, isHidden: false, createdAt: new Date(), ...data, sender: mockProfiles.get(data.senderId) };
      mockMessages.set(msg.id, msg);
      return msg;
    }),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockMessages.get(where.id);
      const updated = { ...existing, ...data };
      mockMessages.set(where.id, updated);
      return updated;
    }),
  },
  messageReport: {
    create: jest.fn(async ({ data }) => {
      const rep = { id: REPORT_ID, createdAt: new Date(), ...data };
      mockMessageReports.set(rep.id, rep);
      return rep;
    }),
    findUnique: jest.fn(async ({ where }) => mockMessageReports.get(where.id) || null),
    update: jest.fn(async ({ where, data }) => {
      const existing = mockMessageReports.get(where.id);
      const updated = { ...existing, ...data };
      mockMessageReports.set(where.id, updated);
      return updated;
    }),
  },
  adminAuditLog: {
    create: jest.fn(async ({ data }) => {
      const entry = { id: `audit-${mockAuditLogs.length + 1}`, ...data };
      mockAuditLogs.push(entry);
      return entry;
    }),
  },
};

await jest.unstable_mockModule('../config/prisma.js', () => ({
  default: mockPrisma,
  prisma: mockPrisma,
}));

const createSharedSupabaseMock = () => ({
  auth: {
    async getUser(token) {
      const user = mockUsers[token] || mockDynamicSessions.get(token);
      if (!user) return { data: { user: null }, error: { message: 'Invalid JWT' } };
      return { data: { user }, error: null };
    },
    async signInWithPassword({ email, password }) {
      const account = mockAuthAccounts.get(email.toLowerCase().trim());
      if (!account || account.password !== password) {
        return { data: { user: null, session: null }, error: { status: 400, message: 'Invalid login credentials' } };
      }
      if (!account.email_confirmed_at) {
        return { data: { user: null, session: null }, error: { status: 400, message: 'Email not confirmed' } };
      }
      const pwToken = makeMockSupabaseJwt(account.id, ['password']);
      mockDynamicSessions.set(pwToken, account);
      return { data: { user: account, session: { access_token: pwToken, user: account } }, error: null };
    },
    async signInWithOtp({ email, options }) {
      const normalized = email.toLowerCase().trim();
      const account = mockAuthAccounts.get(normalized);
      if (!account || options?.shouldCreateUser === false) {
        if (!account) return { data: {}, error: { status: 400, message: 'Signups not allowed for otp' } };
      }
      const prev = mockOtpStore.get(normalized);
      const sendCount = (prev?.sendCount || 0) + 1;
      if (sendCount > 3) {
        return { data: {}, error: { status: 429, message: 'Email rate limit exceeded' } };
      }
      mockOtpStore.set(normalized, {
        code: String(100000 + sendCount).slice(0, 6),
        expiresAt: Date.now() + 60_000,
        sendCount,
      });
      return { data: { user: null, session: null }, error: null };
    },
    async verifyOtp({ email, token }) {
      const normalized = email.toLowerCase().trim();
      const entry = mockOtpStore.get(normalized);
      const account = mockAuthAccounts.get(normalized);
      if (!entry || !account) {
        return { data: { user: null, session: null }, error: { status: 401, message: 'Token has expired or is invalid' } };
      }
      if (Date.now() > entry.expiresAt) {
        return { data: { user: null, session: null }, error: { status: 401, message: 'Token has expired' } };
      }
      if (entry.code !== token) {
        return { data: { user: null, session: null }, error: { status: 401, message: 'Invalid verification code' } };
      }
      mockOtpStore.delete(normalized);
      const otpToken = makeMockSupabaseJwt(account.id, ['otp']);
      mockDynamicSessions.set(otpToken, account);
      return { data: { user: account, session: { access_token: otpToken, user: account } }, error: null };
    },
    async resetPasswordForEmail(email, opts) {
      mockResetCalls.push({ email, redirectTo: opts?.redirectTo });
      return { data: {}, error: null };
    },
    admin: {
      async signOut(token) {
        if (token) mockDynamicSessions.delete(token);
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
      createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed.test/${p}` }, error: null }),
    }),
  },
});

await jest.unstable_mockModule('../config/supabase.js', () => ({
  getSupabaseAdmin: () => createSharedSupabaseMock(),
  getSupabasePublic: () => createSharedSupabaseMock(),
}));

const { app } = await import('../server.js');
const { processItemKeywordMatches } = await import('../services/notificationService.js');
const { findAndSaveMatchesForItem } = await import('../services/aiMatchingService.js');

describe('Priyansh Thakur (Member 4 | 2410998564) — Integration QA, Auth/OTP, Private Chat & Security (5 Tests)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProfiles.clear();
    mockItems.clear();
    mockClaims.clear();
    mockMatches.clear();
    mockNotifications.clear();
    mockConversations.clear();
    mockMessages.clear();
    mockMessageReports.clear();
    mockAuditLogs.length = 0;
    mockDynamicSessions.clear();
    mockOtpStore.clear();
    mockResetCalls.length = 0;
    mockAuthAccounts.clear();

    mockAuthAccounts.set('student1@campus.edu', { id: USER_1_ID, email: 'student1@campus.edu', password: 'Password123!', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Student One' } });
    mockAuthAccounts.set('student2@campus.edu', { id: USER_2_ID, email: 'student2@campus.edu', password: 'Password123!', email_confirmed_at: '2026-01-01T00:00:00.000Z', user_metadata: { name: 'Student Two' } });

    const p1 = { id: USER_1_ID, email: 'student1@campus.edu', name: 'Student One', role: 'user', isActive: true, emailVerified: true, welcomeEmailSent: true };
    const p2 = { id: USER_2_ID, email: 'student2@campus.edu', name: 'Student Two', role: 'user', isActive: true, emailVerified: true, welcomeEmailSent: true };
    const pOutsider = { id: OUTSIDER_ID, email: 'outsider@campus.edu', name: 'Outsider', role: 'user', isActive: true, emailVerified: true, welcomeEmailSent: true };
    const pAdmin = { id: ADMIN_ID, email: 'admin@campus.edu', name: 'Campus Admin', role: 'admin', isActive: true, emailVerified: true, welcomeEmailSent: true };

    mockProfiles.set(USER_1_ID, p1);
    mockProfiles.set(USER_2_ID, p2);
    mockProfiles.set(OUTSIDER_ID, pOutsider);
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

  it('1. API health, error handling & privilege-escalation checks reject malformed payloads, role tampering, and deactivated accounts', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body).toMatchObject({ success: true, status: 'healthy', database: 'connected', orm: 'prisma', provider: 'postgresql' });

    expect((await request(app).get('/api/does-not-exist')).status).toBe(404);

    const malformed = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": "broken"');
    expect(malformed.status).toBe(400);
    expect(malformed.body.stack).toBeUndefined();

    const regTamper = await request(app).post('/api/auth/register').send({ name: 'Attacker', email: 'attacker@campus.edu', password: 'Password123!', role: 'admin' });
    expect(regTamper.status).toBe(403);

    const patchTamper = await request(app).patch('/api/auth/me').set('Authorization', 'Bearer user1Token').send({ role: 'admin' });
    expect(patchTamper.status).toBe(403);

    mockProfiles.get(USER_1_ID).isActive = false;
    const suspendedRes = await request(app).get('/api/auth/me').set('Authorization', 'Bearer user1Token');
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.code).toBe('ACCOUNT_DEACTIVATED');
  });

  it('2. Two-step Password+OTP & passwordless OTP flows enforce pre-OTP blocks, invalid/expired/replay guards & rate limits', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'student1@campus.edu', password: 'WrongPassword!' })).status).toBe(401);

    const step1 = await request(app).post('/api/auth/login').send({ email: 'student1@campus.edu', password: 'Password123!' });
    expect(step1.status).toBe(200);
    expect(step1.body.data.requiresOtp).toBe(true);
    expect(step1.body.data.session).toBeUndefined();

    const pwOnlyJwt = makeMockSupabaseJwt(USER_1_ID, ['password']);
    mockDynamicSessions.set(pwOnlyJwt, mockAuthAccounts.get('student1@campus.edu'));
    const preOtpMe = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${pwOnlyJwt}`);
    expect(preOtpMe.status).toBe(401);
    expect(preOtpMe.body.code).toBe('OTP_VERIFICATION_REQUIRED');

    const pwOtpCode = mockOtpStore.get('student1@campus.edu').code;
    const step2 = await request(app).post('/api/auth/otp/verify').send({ email: 'student1@campus.edu', token: pwOtpCode, type: 'email' });
    expect(step2.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${step2.body.data.session.access_token}`)).status).toBe(200);

    expect((await request(app).post('/api/auth/otp/send').send({ email: 'nobody@campus.edu' })).status).toBe(400);
    expect((await request(app).post('/api/auth/otp/send').send({ email: 'student2@campus.edu' })).status).toBe(200);
    expect((await request(app).post('/api/auth/otp/verify').send({ email: 'student2@campus.edu', token: '000000' })).body.code).toBe('OTP_INVALID');

    const activeOtp = mockOtpStore.get('student2@campus.edu');
    activeOtp.expiresAt = Date.now() - 1000;
    expect((await request(app).post('/api/auth/otp/verify').send({ email: 'student2@campus.edu', token: activeOtp.code })).body.code).toBe('OTP_EXPIRED');

    expect((await request(app).post('/api/auth/otp/send').send({ email: 'student2@campus.edu' })).status).toBe(200);
    expect((await request(app).post('/api/auth/otp/send').send({ email: 'student2@campus.edu' })).status).toBe(200);
    expect((await request(app).post('/api/auth/otp/send').send({ email: 'student2@campus.edu' })).status).toBe(429);

    const freshCode = mockOtpStore.get('student2@campus.edu').code;
    expect((await request(app).post('/api/auth/otp/verify').send({ email: 'student2@campus.edu', token: freshCode })).status).toBe(200);
    expect((await request(app).post('/api/auth/otp/verify').send({ email: 'student2@campus.edu', token: freshCode })).status).toBe(401);
  });

  it('3. Session sync sends welcome email once, logout revokes sessions server-side & forgot-password dispatches recovery redirect', async () => {
    mockProfiles.get(USER_1_ID).welcomeEmailSent = false;

    await request(app).post('/api/auth/otp/send').send({ email: 'student1@campus.edu' });
    const code = mockOtpStore.get('student1@campus.edu').code;
    const loginRes = await request(app).post('/api/auth/otp/verify').send({ email: 'student1@campus.edu', token: code });
    const token = loginRes.body.data.session.access_token;

    await request(app).post('/api/auth/sync-profile').set('Authorization', `Bearer ${token}`);
    await request(app).post('/api/auth/sync-profile').set('Authorization', `Bearer ${token}`);
    expect(mockSendWelcomeEmail).toHaveBeenCalledTimes(1);

    expect((await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);

    const forgotRes = await request(app).post('/api/auth/forgot-password').send({ email: 'student1@campus.edu' });
    expect(forgotRes.status).toBe(200);
    expect(mockResetCalls[0].redirectTo).toContain('/reset-password');
  });

  it('4. AI classification, match chat creation, notification deduplication & private 2-party chat preserve zero peer email exposure', async () => {
    const validImg = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect((await request(app).post('/api/ai/classify')).status).toBe(401);
    expect((await request(app).post('/api/ai/classify').set('Authorization', 'Bearer user1Token')).status).toBe(400);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({ category: 'Electronics', description: 'Black Sony headphones', tags: ['sony', 'black'], confidence: 0.91 }),
    });
    const aiOk = await request(app).post('/api/ai/classify').set('Authorization', 'Bearer user1Token').attach('image', validImg, { filename: 'hp.png', contentType: 'image/png' });
    expect(aiOk.status).toBe(200);

    mockNotifications.clear();
    mockSendEmail.mockClear();
    const lostItem = mockItems.get(LOST_ITEM_ID);
    await processItemKeywordMatches(lostItem);
    await findAndSaveMatchesForItem(lostItem, { useGemini: false });
    expect(mockNotifications.size).toBe(2);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockConversations.size).toBe(1);

    // Non-participant outsider & admin blocked from reading/sending directly in participant chat
    expect((await request(app).get(`/api/chats/${CONV_ID}`).set('Authorization', 'Bearer outsiderToken')).status).toBe(403);
    expect((await request(app).get(`/api/chats/${CONV_ID}`).set('Authorization', 'Bearer adminToken')).status).toBe(403);
    expect((await request(app).post(`/api/chats/${CONV_ID}/messages`).set('Authorization', 'Bearer outsiderToken').send({ content: 'Mine' })).status).toBe(403);

    // Matched student lists and messages without exposing peer emails
    const listChats = await request(app).get('/api/chats').set('Authorization', 'Bearer user1Token');
    expect(listChats.status).toBe(200);
    expect(JSON.stringify(listChats.body)).not.toContain('student2@campus.edu');

    const sentMsg = await request(app).post(`/api/chats/${CONV_ID}/messages`).set('Authorization', 'Bearer user1Token').send({ content: 'Meet at Library Help Desk?' });
    expect(sentMsg.status).toBe(201);
    expect(JSON.stringify(sentMsg.body)).not.toContain('student1@campus.edu');

    // Peer blocks, unblocks, reports, and resolves conversation
    expect((await request(app).patch(`/api/chats/${CONV_ID}/block`).set('Authorization', 'Bearer user2Token').send({ blocked: true })).status).toBe(200);
    expect((await request(app).post(`/api/chats/${CONV_ID}/messages`).set('Authorization', 'Bearer user1Token').send({ content: 'Ping' })).status).toBe(403);
    expect((await request(app).patch(`/api/chats/${CONV_ID}/block`).set('Authorization', 'Bearer user2Token').send({ blocked: false })).status).toBe(200);
    expect((await request(app).post(`/api/chats/${CONV_ID}/report`).set('Authorization', 'Bearer user2Token').send({ messageId: MSG_ID, reason: 'Safety check' })).status).toBe(201);
    expect((await request(app).patch(`/api/chats/${CONV_ID}/resolve`).set('Authorization', 'Bearer user1Token').send({ markItemReturned: false })).body.data.status).toBe('Resolved');
    expect((await request(app).post(`/api/chats/${CONV_ID}/messages`).set('Authorization', 'Bearer user1Token').send({ content: 'After resolve' })).status).toBe(409);
  });

  it('5. Admin RBAC, self-claim guard, notification privacy & strict RLS policy checks remain intact', async () => {
    expect((await request(app).get('/api/admin/users').set('Authorization', 'Bearer user1Token')).status).toBe(403);
    expect((await request(app).patch(`/api/admin/users/${ADMIN_ID}/role`).set('Authorization', 'Bearer adminToken').send({ role: 'user' })).status).toBe(400);
    expect((await request(app).patch(`/api/claims/${CLAIM_ID}`).set('Authorization', 'Bearer adminToken').send({ status: 'Approved' })).status).toBe(403);
    expect((await request(app).patch(`/api/notifications/${NOTIF_ID}`).set('Authorization', 'Bearer user2Token').send({ isRead: true })).status).toBe(403);
    expect((await request(app).patch('/api/notifications/read-all').set('Authorization', 'Bearer user1Token')).status).toBe(200);

    mockMatches.set(MATCH_ID, { id: MATCH_ID, lostItemId: LOST_ITEM_ID, foundItemId: FOUND_ITEM_ID, matchScore: 88, matchStatus: 'Pending' });
    const confirmMatch = await request(app).patch(`/api/admin/matches/${MATCH_ID}`).set('Authorization', 'Bearer adminToken').send({ matchStatus: 'Confirmed' });
    expect(confirmMatch.status).toBe(200);
    expect(confirmMatch.body.data.matchStatus).toBe('Confirmed');

    const rlsSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/member5_chat_admin_rls.sql'), 'utf8');
    expect(rlsSql).toContain('is_conversation_participant');
    expect(rlsSql).toContain('conversation_has_report');
    expect(rlsSql).toContain('conversations_select_admin_reported_only');
  });
});
