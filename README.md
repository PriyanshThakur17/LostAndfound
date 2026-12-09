# 🎓 Campus Lost & Found Registry

A full-stack **Campus Lost & Found Registry** built with **React (Vite)**, **Node.js / Express**, **PostgreSQL (Supabase + Prisma ORM)**, **Supabase Auth & Private Storage**, **Resend Transactional Email**, and **Google Gemini AI**.

---

## 1. Project Overview

The platform replaces manual campus lost-and-found registers with a secure, authenticated digital workflow where students and staff can:

- Register, verify email (confirmation link or 6-digit OTP), and reset passwords via **Supabase Auth**
- Report **Lost** and **Found** belongings with image uploads stored in private **Supabase Storage** (`campus-items`)
- Use **Gemini AI Vision** (`POST /api/ai/classify`) to suggest item categories, descriptions, and visual tags
- Search, filter, sort, and paginate reported items
- Receive deduplicated **in-app notifications** and **Resend email alerts** for keyword/AI matches and claim updates
- Submit and review **ownership verification claims** with atomic approval and competing-claim rejection
- Manage items, claims, users/roles, and AI matches through a role-protected **Admin Dashboard**

---

## 2. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, Axios, `@supabase/supabase-js` |
| Backend | Node.js (ESM), Express 4, Helmet, CORS, `express-rate-limit`, Multer, Zod |
| Database & ORM | PostgreSQL (Supabase), Prisma 6 (`prisma/schema.prisma`) |
| Auth & Storage | Supabase Auth (JWT + RLS), Supabase Storage (private `campus-items` bucket + signed URLs) |
| Email | Resend (`resend`) |
| AI | Google Gemini (`@google/genai`, backend-only) |
| Testing & Lint | Jest 30, Supertest 7, Oxlint |

---

## 3. Architecture

```text
React SPA (Vite)
   ├── Supabase JS Client (Auth signup/login/OTP/reset via publishable key)
   └── Axios API Client (/api/* with Bearer JWT)
            │
            ▼
Express REST API (backend/server.js)
   ├── authMiddleware.js (Supabase JWT verification + PostgreSQL Profile RBAC)
   ├── Routes: /api/auth, /api/items, /api/claims, /api/notifications, /api/ai, /api/admin, /api/health
   ├── Prisma Client -> Supabase PostgreSQL (profiles, items, claims, notifications, lost_found_matches)
   ├── Supabase Admin Client -> Private Storage (`campus-items`, signed URLs)
   ├── Gemini Service (@google/genai) -> Image classification & semantic matching
   └── Resend Service -> Welcome, match, and claim lifecycle emails
```

> PostgreSQL via Supabase and Prisma is the sole active database.

---

## 4. Installation & Local Development Setup

### Prerequisites
- Node.js 20+ and npm
- A Supabase project (PostgreSQL database, Auth, and private `campus-items` bucket)
- Optional for full features: Resend API key and Google AI Studio Gemini API key

### Install Dependencies
```bash
npm install
```

### Environment Configuration
1. Copy `.env.example` to `.env.local` (frontend) and optionally `.env` (for Prisma CLI):
   - `VITE_API_URL=http://localhost:5000`
   - `VITE_SUPABASE_URL=https://your-project-ref.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key`
2. Copy `backend/.env.example` to `backend/.env` and configure:
   - `PORT=5000`
   - `NODE_ENV=development`
   - `FRONTEND_URL=http://localhost:5173`
   - `DATABASE_URL=your_supabase_session_pooler_postgres_url`
   - `DIRECT_URL=your_supabase_direct_postgres_url`
   - `SUPABASE_URL=https://your-project-ref.supabase.co`
   - `SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key`
   - `SUPABASE_SECRET_KEY=your_supabase_secret_service_role_key`
   - `RESEND_API_KEY=your_resend_api_key`
   - `EMAIL_FROM=Campus Lost & Found <onboarding@resend.dev>`
   - `SEND_WELCOME_EMAIL=true`
   - `GEMINI_API_KEY=your_gemini_api_key`
   - `GEMINI_MODEL=gemini-2.5-flash`
   - `AI_MATCH_THRESHOLD=65`
   - `AI_MATCH_NOTIFY_THRESHOLD=75`

> **Security Rule:** Never expose `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `GEMINI_API_KEY`, or `DATABASE_URL` in `VITE_*` variables or commit `.env` files.

### Database & Supabase Setup
```bash
npm run prisma:generate
npm run migrate:deploy
```
Then execute the idempotent SQL scripts in the Supabase SQL Editor (against `DIRECT_URL`) in order:
1. `supabase/rls_and_auth_link.sql` (links `public.profiles` to `auth.users`, auto-provision trigger, and RLS policies)
2. `supabase/member2_rls_and_storage.sql` (creates/secures private `campus-items` bucket and RLS policies for `items`, `claims`, `notifications`, and `lost_found_matches`)

### Supabase Auth & Resend Configuration Checklist
- **Supabase Auth Redirect URLs** (Authentication → URL Configuration):
  - Site URL: `http://localhost:5173` (or production frontend URL)
  - Allowed Redirect URLs:
    - `http://localhost:5173/auth/confirm`
    - `http://localhost:5173/reset-password`
    - Add production equivalents (`https://your-domain.com/auth/confirm`, `https://your-domain.com/reset-password`)
- **Email Confirmation / OTP**: Supports confirmation links (`?code=` or `?token_hash=&type=signup` or `#access_token=`) as well as 6-digit OTP verification on `/auth/confirm` and `/register`.
- **Resend Domain**: `onboarding@resend.dev` only delivers to your own Resend account email in sandbox mode; verify a custom domain in Resend before production rollout and set `SEND_WELCOME_EMAIL=false` if Supabase's confirmation template already serves as the welcome email.

### Run Locally
```bash
# Terminal 1 — Express backend (port 5000)
npm run server:dev

# Terminal 2 — React frontend (port 5173)
npm run dev
```

---

## 5. Backend API Endpoints

See [DATABASE_AND_API_DOCS.md](./DATABASE_AND_API_DOCS.md) for full request/response contracts.

- **Health:** `GET /api/health`
- **Auth:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/forgot-password`, `POST /api/auth/sync-profile`, `GET /api/auth/me`, `PATCH /api/auth/me`, `GET /api/auth/admin/verify`
- **Items:** `GET /api/items`, `GET /api/items/:id`, `POST /api/items`, `PATCH /api/items/:id`, `DELETE /api/items/:id`, `GET /api/items/:id/claims`
- **Claims:** `POST /api/claims`, `GET /api/claims/mine`, `PATCH /api/claims/:id`
- **Notifications:** `GET /api/notifications`, `PATCH /api/notifications/read-all`, `PATCH /api/notifications/:id`
- **AI (Protected):** `POST /api/ai/classify`, `POST /api/ai/match/:itemId`, `GET /api/ai/matches/:itemId`
- **Admin (Protected + `admin` role):** `GET /api/admin/stats`, `GET /api/admin/items`, `GET /api/admin/claims`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `GET /api/admin/matches`, `PATCH /api/admin/matches/:id`

---

## 6. Frontend Routes

- `/` — Home landing page
- `/items`, `/lost-items`, `/found-items` — Browse, search, filter, sort, and paginate items
- `/item/:id` — Item details, ownership/found claim submission, owner/admin claim review, and AI match suggestions
- `/report-lost`, `/report-found` — Protected item reporting with image preview & Gemini AI suggestions
- `/my-claims` — Protected personal claim tracker
- `/admin` — Admin-only dashboard (Overview, Items, Claims, Users, AI Matches)
- `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/confirm` — Authentication & callback routes

---

## 7. Testing & Quality Checks

```bash
# Lint frontend & backend source
npm run lint

# Build production frontend bundle
npm run build

# Run Jest tests (set TEST_DATABASE_URL to an isolated local test PostgreSQL DB for DB integration suites)
npm test
```

> Never set `TEST_DATABASE_URL` to a production Supabase database.

---

## 8. Deployment Preparation

- **Frontend (e.g., Vercel / Netlify):** Build command `npm run build`, output `dist`, set `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and configure SPA rewrite to `index.html`.
- **Backend (e.g., Render / Railway / Fly.io):** Start command `npm run server` (or `cd backend && npm start`), set all backend environment variables, run `npx prisma migrate deploy --schema=prisma/schema.prisma`, and verify `GET /api/health` returns `200` with `database: "connected"`.
- **Legacy Note:** `backend/scripts/migrate-mongo-to-postgres.js` is retained solely as a one-time CLI utility for migrating legacy MongoDB exports into Supabase Auth and PostgreSQL.
