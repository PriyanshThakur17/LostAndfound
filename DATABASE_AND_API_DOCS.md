# 🎓 Campus Lost & Found Registry — Database, Auth, AI & REST API Documentation

**Active Stack:** Supabase PostgreSQL + Prisma ORM (`prisma/schema.prisma`) + Supabase Auth + Supabase Private Storage + Resend + Google Gemini AI.

---

## 1. PostgreSQL & Prisma Data Model

Schema source of truth: [prisma/schema.prisma](./prisma/schema.prisma)

### Enums
- `UserRole`: `user` | `admin`
- `ItemType`: `lost` | `found`
- `ItemStatus`: `Open` | `Claimed` | `Archived`
- `ClaimStatus`: `Pending` | `Approved` | `Rejected`
- `MatchStatus`: `Pending` | `Confirmed` | `Dismissed`

### Tables
1. **`profiles`** (`Profile`)
   - `id` (`UUID`, PK, linked to Supabase `auth.users.id`)
   - `email` (unique), `name`, `role` (`UserRole`, default `user`), `avatar_url`, `email_verified`, `welcome_email_sent`, `created_at`, `updated_at`
2. **`items`** (`Item`)
   - `id` (`UUID`, PK), `type` (`lost` | `found`), `title`, `category`, `description`, `location`, `date`, `image_path` (Supabase Storage object path), `status` (`Open` | `Claimed` | `Archived`), `created_by_id` (`UUID` FK → `profiles.id`)
3. **`claims`** (`Claim`)
   - `id` (`UUID`, PK), `item_id`, `claimant_id`, `claim_type` (`ownership_claim` | `found_report`), `verification_answers` (`JSONB`), `status` (`Pending` | `Approved` | `Rejected`), `reviewed_by_id`, `review_notes`, `reviewed_at`
   - Unique constraint on `(item_id, claimant_id)`
4. **`notifications`** (`Notification`)
   - `id` (`UUID`, PK), `user_id`, `type`, `title`, `message`, `item_id`, `matched_item_id`, `claim_id`, `dedupe_key`, `is_read`, `read_at`
   - Unique constraint on `(user_id, dedupe_key)` to guarantee zero duplicate notifications/emails
5. **`lost_found_matches`** (`LostFoundMatch`)
   - `id` (`UUID`, PK), `lost_item_id`, `found_item_id`, `match_score` (`Float`), `match_status` (`Pending` | `Confirmed` | `Dismissed`)
   - Unique constraint on `(lost_item_id, found_item_id)`

### Row Level Security & Storage Policies
- `supabase/rls_and_auth_link.sql` — Foreign key link to `auth.users`, `handle_new_auth_user()` trigger, `is_admin()` / `current_user_role()` helpers, and `profiles` RLS.
- `supabase/member2_rls_and_storage.sql` — Private `campus-items` bucket (5 MB limit, `image/jpeg`, `image/png`, `image/webp`) and RLS policies for `items`, `claims`, `notifications`, and `lost_found_matches`.

---

## 2. REST API Specification

Base URL: `/api` (proxied in dev from `http://localhost:5173/api` → `http://localhost:5000/api`)

### Health
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Live PostgreSQL connectivity check (`SELECT 1` via Prisma) |

### Authentication & Profile
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Registers user in Supabase Auth + `profiles` (`role` locked to `user`) |
| `POST` | `/api/auth/login` | Public | Signs in via Supabase Auth and returns session + profile |
| `POST` | `/api/auth/logout` | Public/Bearer | Revokes Supabase session server-side |
| `POST` | `/api/auth/forgot-password` | Public | Triggers Supabase recovery email (`redirectTo: FRONTEND_URL/reset-password`) |
| `POST` | `/api/auth/sync-profile` | Bearer | Syncs verified profile and sends one-time welcome email |
| `GET` | `/api/auth/me` | Bearer | Returns authenticated user's own profile |
| `PATCH` | `/api/auth/me` | Bearer | Updates `name` or `avatarUrl` only (rejects `role` tampering) |
| `GET` | `/api/auth/admin/verify` | Bearer + `admin` | Verifies admin RBAC authorization |

### Items & Private Image Storage
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/items` | Public | Paginated list (`type`, `category`, `location`, `status`, `search`/`q`, `sort`, `page`, `limit`) with signed image URLs |
| `GET` | `/api/items/:id` | Public | Item details with short-lived signed `imageUrl` |
| `POST` | `/api/items` | Bearer | Multipart/JSON item creation; uploads image to `campus-items`, runs keyword + AI matching |
| `PATCH` | `/api/items/:id` | Bearer (Owner/Admin) | Updates Open item or archives; blocks direct `Claimed` assignment |
| `DELETE` | `/api/items/:id` | Bearer (Owner/Admin) | Transactional delete of dependent records + storage object cleanup |

### Claims Workflow
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/claims` | Bearer | Submits `Pending` claim (blocks self-claims & non-Open items); notifies item owner |
| `GET` | `/api/claims/mine` | Bearer | Lists claims submitted by current user |
| `GET` | `/api/items/:id/claims` | Bearer (Owner/Admin) | Lists submitted claims for an item |
| `PATCH` | `/api/claims/:id` | Bearer (Owner/Admin) | Approves or rejects claim (blocks self-review); approval atomically marks item `Claimed` and rejects competing pending claims |

### Notifications
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/notifications` | Bearer | Lists authenticated user's notifications + `unreadCount` |
| `PATCH` | `/api/notifications/read-all` | Bearer | Marks all unread notifications read |
| `PATCH` | `/api/notifications/:id` | Bearer (Owner) | Marks single notification read/unread |

### Gemini AI (Backend Only)
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/ai/classify` | Bearer | Multipart `image` → `{ category, description, tags, confidence }` |
| `POST` | `/api/ai/match/:itemId` | Bearer (Owner/Admin) | Runs deterministic + Gemini semantic matching and persists `LostFoundMatch` |
| `GET` | `/api/ai/matches/:itemId` | Bearer (Owner/Admin) | Lists persisted `LostFoundMatch` records with signed item URLs |

### Admin Dashboard APIs (`protect` + `authorizeRoles('admin')`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/admin/stats` | Aggregated user, item, claim, match counts and recent activity |
| `GET` | `/api/admin/items` | Paginated/filtered item management list |
| `GET` | `/api/admin/claims` | Paginated/filtered claim management list |
| `GET` | `/api/admin/users` | Paginated user directory with item/claim counts |
| `PATCH` | `/api/admin/users/:id/role` | Updates user role (`user` \| `admin`); prevents self-demotion |
| `GET` | `/api/admin/matches` | Paginated `LostFoundMatch` list |
| `PATCH` | `/api/admin/matches/:id` | Updates match status (`Pending` \| `Confirmed` \| `Dismissed`) |

---

## 3. Environment Variables Reference (Placeholders Only)

- Root `.env.local` (Frontend): `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- `backend/.env` (Backend): `PORT`, `NODE_ENV`, `FRONTEND_URL`, `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `SEND_WELCOME_EMAIL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_MATCH_THRESHOLD`, `AI_MATCH_NOTIFY_THRESHOLD`
