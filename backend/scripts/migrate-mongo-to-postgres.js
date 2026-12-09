// =============================================================================
// Campus Lost & Found Registry — MongoDB Export -> Supabase PostgreSQL Migrator
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Usage:
//   1. Export old MongoDB collections on a machine with MongoDB access:
//        mongoexport --db campus_lost_found --collection users --out migration-data/users.json --jsonArray
//        mongoexport --db campus_lost_found --collection items --out migration-data/items.json --jsonArray
//        mongoexport --db campus_lost_found --collection claims --out migration-data/claims.json --jsonArray
//   2. Run dry-run first:
//        node backend/scripts/migrate-mongo-to-postgres.js --dir=./migration-data --dry-run
//   3. Execute live migration (creates Supabase Auth users + public.profiles and
//      outputs mapped items/claims JSON for Pukhraj's schema migration):
//        node backend/scripts/migrate-mongo-to-postgres.js --dir=./migration-data
// =============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { validateEnv } from '../config/env.js';
import prisma from '../config/prisma.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { getSupabaseAdmin } from '../config/supabase.js';

function parseArgs(argv) {
  const args = { dir: './migration-data', dryRun: false };
  for (const arg of argv.slice(2)) {
    if (arg === '--dry-run') args.dryRun = true;
    if (arg.startsWith('--dir=')) args.dir = arg.split('=')[1];
  }
  return args;
}

function readJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function extractMongoId(val) {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && typeof val.$oid === 'string') return val.$oid;
  return String(val);
}

function normalizeRole(rawRole) {
  return String(rawRole || '').toLowerCase() === 'admin' ? 'admin' : 'user';
}

async function runMigration() {
  const { dir, dryRun } = parseArgs(process.argv);
  const absDir = path.resolve(process.cwd(), dir);

  console.log(`[Migrate] Reading MongoDB exports from: ${absDir} (dryRun=${dryRun})`);

  const users = readJsonArray(path.join(absDir, 'users.json'));
  const items = readJsonArray(path.join(absDir, 'items.json'));
  const claims = readJsonArray(path.join(absDir, 'claims.json'));

  const report = {
    users: { total: users.length, migrated: 0, deduplicated: 0, invalid: 0 },
    items: { total: items.length, validReferences: 0, orphanedOwner: 0 },
    claims: { total: claims.length, validReferences: 0, invalidReferences: 0 },
    failures: [],
  };

  if (!dryRun) {
    validateEnv();
    await connectDB();
  }

  const supabaseAdmin = dryRun ? null : getSupabaseAdmin();
  const userIdMap = {}; // oldMongoId -> newSupabaseUuid
  const seenEmails = new Map(); // normalizedEmail -> newUuid

  // 1. Migrate Users -> Supabase Auth + PostgreSQL profiles
  for (const u of users) {
    const oldId = extractMongoId(u._id);
    const email = String(u.email || '').toLowerCase().trim();
    const name = String(u.name || '').trim() || email.split('@')[0];

    if (!oldId || !email || !/^\S+@\S+\.\S+$/.test(email)) {
      report.users.invalid++;
      report.failures.push({ collection: 'users', oldId, reason: 'Missing or invalid email/id' });
      continue;
    }

    if (seenEmails.has(email)) {
      userIdMap[oldId] = seenEmails.get(email);
      report.users.deduplicated++;
      continue;
    }

    const role = normalizeRole(u.role);

    if (dryRun) {
      const syntheticUuid = crypto.randomUUID();
      seenEmails.set(email, syntheticUuid);
      userIdMap[oldId] = syntheticUuid;
      report.users.migrated++;
      continue;
    }

    try {
      // Check existing PostgreSQL profile first
      const existingProfile = await prisma.profile.findUnique({ where: { email } });
      if (existingProfile) {
        seenEmails.set(email, existingProfile.id);
        userIdMap[oldId] = existingProfile.id;
        report.users.deduplicated++;
        continue;
      }

      // Create user in Supabase Auth (password reset required since bcrypt hashes differ)
      const tempPassword = crypto.randomBytes(24).toString('hex');
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { name, migratedFromMongoId: oldId },
      });

      if (error || !data?.user) {
        report.users.invalid++;
        report.failures.push({
          collection: 'users',
          oldId,
          email,
          reason: error?.message || 'Supabase createUser failed',
        });
        continue;
      }

      await prisma.profile.create({
        data: {
          id: data.user.id,
          email,
          name: name.slice(0, 60),
          role,
          avatarUrl: typeof u.avatar === 'string' && u.avatar.startsWith('http') ? u.avatar : null,
          emailVerified: true,
          welcomeEmailSent: false,
        },
      });

      seenEmails.set(email, data.user.id);
      userIdMap[oldId] = data.user.id;
      report.users.migrated++;
    } catch (err) {
      report.users.invalid++;
      report.failures.push({ collection: 'users', oldId, email, reason: err.message });
    }
  }

  // 2. Validate & Remap Items for Pukhraj's Item migration
  const mappedItems = [];
  const validItemIds = new Set();

  for (const item of items) {
    const oldItemId = extractMongoId(item._id);
    const oldCreatorId = extractMongoId(item.createdBy);
    const mappedCreatorUuid = oldCreatorId ? userIdMap[oldCreatorId] || null : null;

    if (!oldItemId || !mappedCreatorUuid) {
      report.items.orphanedOwner++;
      report.failures.push({
        collection: 'items',
        oldId: oldItemId,
        reason: `Orphaned createdBy reference (${oldCreatorId || 'null'})`,
      });
      continue;
    }

    validItemIds.add(oldItemId);
    report.items.validReferences++;
    mappedItems.push({
      legacyMongoId: oldItemId,
      createdByUuid: mappedCreatorUuid,
      type: item.type,
      title: item.title,
      category: item.category,
      description: item.description,
      location: item.location,
      date: item.date,
      image: item.image || '',
      status: item.status || 'Open',
    });
  }

  // 3. Validate & Remap Claims for Pukhraj's Claim migration
  const mappedClaims = [];
  for (const claim of claims) {
    const oldClaimId = extractMongoId(claim._id);
    const oldItemId = extractMongoId(claim.item);
    const oldClaimantId = extractMongoId(claim.claimant);
    const mappedClaimantUuid = oldClaimantId ? userIdMap[oldClaimantId] || null : null;

    if (!oldClaimId || !oldItemId || !validItemIds.has(oldItemId)) {
      report.claims.invalidReferences++;
      report.failures.push({
        collection: 'claims',
        oldId: oldClaimId,
        reason: `Missing or orphaned item reference (${oldItemId || 'null'})`,
      });
      continue;
    }

    report.claims.validReferences++;
    mappedClaims.push({
      legacyMongoId: oldClaimId,
      legacyItemId: oldItemId,
      claimantUuid: mappedClaimantUuid,
      claimType: claim.claimType,
      status: claim.status,
      verificationAnswers: claim.verificationAnswers || {},
      reviewNotes: claim.reviewNotes || '',
    });
  }

  if (fs.existsSync(absDir)) {
    fs.writeFileSync(
      path.join(absDir, 'migrated-output.json'),
      JSON.stringify({ userIdMap, mappedItems, mappedClaims, report }, null, 2)
    );
  }

  console.log('\n=== MongoDB -> PostgreSQL Migration Report ===');
  console.log(JSON.stringify(report, null, 2));

  if (!dryRun) {
    await disconnectDB();
  }
}

runMigration().catch(async (err) => {
  console.error('[Migrate] Fatal error:', err.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
