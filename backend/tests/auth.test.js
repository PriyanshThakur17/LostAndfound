// =============================================================================
// Campus Lost & Found Registry — Parth's 5 Authentication & Security Jest Tests
// =============================================================================
// Runs against an isolated PostgreSQL test database (`campus_lost_found_test`)
// using real Express routes, Prisma Client, validation, and RBAC middleware.
// External network calls (Supabase Auth HTTP API & Resend API) are mocked
// cleanly via jest.unstable_mockModule.
// =============================================================================

import { jest, describe, it, expect, beforeAll, beforeEach, afterAll } from '@jest/globals';
import crypto from 'crypto';
import request from 'supertest';

// Configure isolated test environment BEFORE importing app/db modules
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://parthgoyal@127.0.0.1:5432/campus_lost_found_test';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://test-project.supabase.co';
process.env.SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'test-publishable-key';
process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'test-secret-key';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.SEND_WELCOME_EMAIL = 'true';

// In-memory Supabase Auth user & token registry for the external Supabase boundary
const mockAuthUsers = new Map(); // email -> { id, email, password, name, email_confirmed_at }
const mockTokens = new Map(); // token -> user

// Mock external Resend SDK delivery
const mockResendSend = jest.fn(async () => ({ data: { id: 'mock-email-id' }, error: null }));
await jest.unstable_mockModule('resend', () => ({
  Resend: jest.fn(() => ({
    emails: {
      send: mockResendSend,
    },
  })),
}));

// Mock external Supabase HTTP client calls cleanly while preserving full Express + Prisma logic
const createMockSupabaseClient = () => ({
  auth: {
    async signUp({ email, password, options }) {
      const normalized = email.toLowerCase().trim();
      if (mockAuthUsers.has(normalized)) {
        return {
          data: { user: { id: mockAuthUsers.get(normalized).id, identities: [] }, session: null },
          error: null,
        };
      }
      const user = {
        id: crypto.randomUUID(),
        email: normalized,
        password,
        user_metadata: { name: options?.data?.name || '' },
        email_confirmed_at: new Date().toISOString(),
        identities: [{ id: 'identity-1' }],
      };
      const accessToken = `valid-token-${user.id}`;
      mockAuthUsers.set(normalized, user);
      mockTokens.set(accessToken, user);
      createdAuthUserIds.add(user.id);
      return {
        data: { user, session: { access_token: accessToken } },
        error: null,
      };
    },
    async getUser(token) {
      const user = mockTokens.get(token);
      if (!user) {
        return { data: { user: null }, error: { message: 'Invalid or expired JWT' } };
      }
      return { data: { user }, error: null };
    },
    admin: {
      async signOut() {
        return { error: null };
      },
    },
  },
});

await jest.unstable_mockModule('../config/supabase.js', () => ({
  getSupabaseAdmin: () => createMockSupabaseClient(),
  getSupabasePublic: () => createMockSupabaseClient(),
}));

const { app } = await import('../server.js');
const { connectDB, disconnectDB } = await import('../config/db.js');
const { default: prisma } = await import('../config/prisma.js');

const AUTH_SUITE_EMAILS = [
  'parth.test@campus.edu',
  'duplicate@campus.edu',
  'verified@campus.edu',
  'normal.user@campus.edu',
];
const createdAuthUserIds = new Set();

async function cleanupAuthSuiteProfiles() {
  const dbName = new URL(process.env.DATABASE_URL).pathname.replace(/^\//, '').toLowerCase();
  if (!dbName.includes('test')) {
    throw new Error(`Refusing cleanup on non-test database: "${dbName}"`);
  }

  const ids = [...createdAuthUserIds];
  await prisma.profile.deleteMany({
    where: {
      OR: [
        { email: { in: AUTH_SUITE_EMAILS } },
        ...(ids.length > 0 ? [{ id: { in: ids } }] : []),
      ],
    },
  });
  createdAuthUserIds.clear();
}

describe('Parth — PostgreSQL, Prisma & Supabase Auth Security Suite (5 Tests)', () => {
  beforeAll(async () => {
    await connectDB();
    await cleanupAuthSuiteProfiles();
  });

  beforeEach(async () => {
    mockAuthUsers.clear();
    mockTokens.clear();
    mockResendSend.mockClear();
    await cleanupAuthSuiteProfiles();
  });

  afterAll(async () => {
    await cleanupAuthSuiteProfiles();
    await disconnectDB();
  });

  it('1. Valid registration successfully creates the corresponding application profile', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Parth Goyal',
      email: 'parth.test@campus.edu',
      password: 'SecurePassword123!',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.profile.email).toBe('parth.test@campus.edu');
    expect(res.body.data.profile.role).toBe('user');

    const dbProfile = await prisma.profile.findUnique({
      where: { email: 'parth.test@campus.edu' },
    });
    expect(dbProfile).not.toBeNull();
    expect(dbProfile.id).toBe(res.body.data.profile.id);
    expect(dbProfile.role).toBe('user');
  });

  it('2. Duplicate email registration is rejected safely', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'First Student',
      email: 'duplicate@campus.edu',
      password: 'SecurePassword123!',
    });

    const duplicateRes = await request(app).post('/api/auth/register').send({
      name: 'Second Student',
      email: 'DUPLICATE@campus.edu',
      password: 'AnotherPassword123!',
    });

    expect(duplicateRes.status).toBe(409);
    expect(duplicateRes.body.success).toBe(false);

    const count = await prisma.profile.count({
      where: { email: 'duplicate@campus.edu' },
    });
    expect(count).toBe(1);
  });

  it('3. A valid authenticated Supabase user can access a protected endpoint', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Verified Student',
      email: 'verified@campus.edu',
      password: 'SecurePassword123!',
    });

    const token = regRes.body.data.session.access_token;
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.success).toBe(true);
    expect(meRes.body.data.profile.email).toBe('verified@campus.edu');
    expect(meRes.body.data.profile.role).toBe('user');
  });

  it('4. An invalid or expired access token is rejected', async () => {
    const invalidRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer expired.or.tampered.jwt');

    expect(invalidRes.status).toBe(401);
    expect(invalidRes.body.success).toBe(false);

    const missingRes = await request(app).get('/api/auth/me');
    expect(missingRes.status).toBe(401);
    expect(missingRes.body.success).toBe(false);
  });

  it('5. A normal authenticated user cannot access an admin-only endpoint', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'Standard Student',
      email: 'normal.user@campus.edu',
      password: 'SecurePassword123!',
    });

    const userToken = regRes.body.data.session.access_token;
    const adminRes = await request(app)
      .get('/api/auth/admin/verify')
      .set('Authorization', `Bearer ${userToken}`);

    expect(adminRes.status).toBe(403);
    expect(adminRes.body.success).toBe(false);
    expect(adminRes.body.message).toMatch(/forbidden|not authorized/i);
  });
});
