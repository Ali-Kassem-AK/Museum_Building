# Accounts, Authentication, Sharing, Privacy & Deployment Guide

This document describes the production authentication, ownership, sharing, privacy, database schema, Worker CPU optimization, and deployment architecture implemented on `feat/auth-accounts-sharing`.

---

## 1. Live URLs & Hosting Topology

- **Primary Web App & API (Cloudflare Workers + Static Assets):**
  `https://our-museum-api.our-museum-realtime-edge.workers.dev`
  - Serves the Vite React SPA (`apps/web/dist`) directly from Cloudflare Workers Static Assets with `run_worker_first: ["/api/*", "/health", "/robots.txt"]`, so API routes, OAuth callbacks, health checks, and `robots.txt` are never intercepted by the SPA fallback.
  - Unknown `/api/*` paths return JSON `404`; unknown app routes render the gallery 404 screen (`"Page not found"`).
  - Security headers (`X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict `Content-Security-Policy` allowing `lh3.googleusercontent.com` and `avatars.githubusercontent.com` avatars) are set on static HTML/assets as well as API responses.
- **Realtime Server (Cloudflare Workers + SQLite Durable Objects):**
  `https://our-museum-realtime.our-museum-realtime-edge.workers.dev`
  - Connected from `our-museum-api` via Worker Service Binding `REALTIME_SERVICE` for immediate live grant eviction on share-link revocation, viewer removal, and museum/account deletion.
  - Unauthenticated legacy `/ws?room=` route is disabled (`404`).
- **Legacy Hugging Face Static Space (`AliiiS/museum-web`):**
  `https://aliiis-museum-web.static.hf.space/`
  - Serves `deploy/hf-space-redirect/index.html`, which auto-redirects ordinary visitors to `https://our-museum-api.our-museum-realtime-edge.workers.dev/` and shows a bilingual (EN/AR) retired-link notice while scrubbing any legacy `#visit/...` token from the address bar.
- **Private Media Storage:**
  Hugging Face Storage Bucket `AliiiS/our-museum-media` (private, S3 SigV4 gateway). Credentials remain strictly server-side in Worker Secrets; browsers fetch media only through server-checked `/api/media/object/:objectKey`.

---

## 2. Authentication (Better Auth + Cloudflare D1)

- **Library versions (pinned in `apps/api-edge/package.json`):** `better-auth@1.7.32`, `kysely-d1@0.4.0`.
- **Providers:** Google OAuth and GitHub OAuth only. No passwords, no email sending, no paid services, no credit card.
- **Minimal scopes:**
  - Google: `openid`, `email`, `profile`
  - GitHub: `read:user`, `user:email`
- **Registration & linking:**
  - Signing in with a new Google or GitHub account registers a user automatically.
  - Implicit account linking by matching email is explicitly disabled (`account.accountLinking.disableImplicitLinking: true`, `trustedProviders: []`).
  - Linking a second provider happens only from `/settings` while already signed in; disconnecting the sole remaining sign-in method is blocked.
- **Zero OAuth token persistence:**
  - Provider tokens (`accessToken`, `refreshToken`, `idToken`, expiry timestamps) are nulled in the Better Auth `databaseHooks.account.{create,update}.before` hooks because the app never calls Google/GitHub APIs after sign-in.
- **Session cookie & lifetime:**
  - `__Secure-better-auth.session_token` (HTTPS) / `better-auth.session_token` (local HTTP): `HttpOnly; Secure; SameSite=Lax`, 7-day lifetime, refreshed once every 24 hours on active use.
  - No stateless cookie cache — every authenticated request checks D1 directly so sign-out, remote session revocation, and account deletion take effect immediately.
  - `POST /api/auth/sign-out` deletes the session row in D1 and clears the cookie.
- **CSRF, open-redirect & rate limiting:**
  - State-changing routes enforce `Origin` + `Sec-Fetch-Site` + session-bound HMAC-SHA256 `X-CSRF-Token` (and `X-Requested-With: our-museum` on anonymous share/invite `POST` routes).
  - Post-sign-in return URLs accept only same-site relative paths (`/…`, rejecting `//`, protocol-relative, and external URLs).
  - Sign-in, invitation, share-link, AI, upload, media, and guestbook routes enforce D1-backed rate limits shared across Worker isolates.

### Worker CPU Architecture (Cloudflare Workers Free — 10 ms CPU Budget)

- **Per-isolate Better Auth cache (`apps/api-edge/src/auth.ts`):** Caches the Better Auth instance per isolate using an `AsyncLocalStorage<D1Database>` proxy so `kysely-d1` always binds to the active request's `env.MUSEUM_DB` without cross-request I/O leaks.
- **Direct D1 session lookup (`resolveAuthSession`):** Session reads (`GET /api/session`, `GET /api/museums`, etc.) verify the Better Auth cookie HMAC-SHA256 signature directly via WebCrypto (`crypto.subtle.verify`, constant-time), enforce `__Secure-` on HTTPS, query `session JOIN user` directly in D1, reject expired/revoked rows immediately, and perform the 24-hour sliding refresh without initializing Better Auth's full router. All sign-in, OAuth callback, linking, unlinking, and sign-out flows stay inside Better Auth.
- **Measured live production CPU (`our-museum-api` version `2494171a-a0dd-45d6-9253-c2b4139152ba`):**
  - `GET /api/session` (16 live cold & warm requests, authenticated & unauthenticated): `0–3 ms` CPU (median `1 ms`)
  - `GET /api/museums` (4 live authenticated requests): `1–2 ms` CPU
  - `DELETE /api/account`: `5 ms` CPU
  - `POST /api/auth/sign-in/social`: `4–6 ms` warm (`36 ms` cold isolate)
  - `POST /api/auth/sign-out`: `10 ms` CPU
  - `GET /api/auth/callback/github`: `12 ms` CPU (`302`, `outcome: ok`)
  - `GET /api/auth/callback/google`: `17 ms` warm / `32 ms` first-registration (`302`, `outcome: ok`)

---

## 3. OAuth App Setup & Environment Variables

### OAuth Callback URLs

| Provider | Environment | Callback URL |
|---|---|---|
| Google | Production | `https://our-museum-api.our-museum-realtime-edge.workers.dev/api/auth/callback/google` |
| Google | Local dev | `http://localhost:8788/api/auth/callback/google` |
| GitHub | Production | `https://our-museum-api.our-museum-realtime-edge.workers.dev/api/auth/callback/github` |
| GitHub | Local dev | `http://localhost:8788/api/auth/callback/github` |

### Worker Secrets (`our-museum-api`)

Set via `pnpm --filter @our-museum/api-edge exec wrangler secret put <NAME>` (never committed or logged):

| Secret | Purpose |
|---|---|
| `BETTER_AUTH_SECRET` | Signs Better Auth session cookies and OAuth state |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client credentials |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth app credentials |
| `API_SIGNING_SECRET` | Signs CSRF, upload, and media download tokens |
| `REALTIME_TICKET_SECRET` | Shared HMAC secret with `our-museum-realtime` |
| `HF_S3_ACCESS_KEY_ID` / `HF_S3_SECRET_ACCESS_KEY` | Scoped Hugging Face Storage Bucket S3 SigV4 credentials |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | LiveKit Cloud voice room token minting |
| `GROQ_API_KEY` | Server-side Groq `qwen/qwen3.8-27b` recommendations |

---

## 4. Database Schema & Migrations

Versioned D1 migrations live in `apps/api-edge/migrations/`:
- `0001_auth_and_sharing.sql`:
  - Better Auth tables: `user`, `session`, `account`, `verification` (with `ON DELETE CASCADE` FKs to `user(id)`).
  - Domain tables: `museums` (`owner_id NOT NULL REFERENCES user(id) ON DELETE CASCADE`, `title`, `cover_media_key`, `document_json`, `revision`, `deleting_at`), `media_objects`, `share_links` (multi-link, `share_token_hash UNIQUE`, `expires_at`, `revoked_at`), `museum_invitations` (single-use, 7-day expiry, `label`, `token_hash UNIQUE`), `museum_memberships` (`role = 'viewer'`, `UNIQUE (museum_id, user_id)`).
  - Operational tables preserved: `rate_limits`, `pending_object_deletions`.
- `0002_museum_music.sql` (strictly additive):
  - `museum_songs` (`museum_id REFERENCES museums(id) ON DELETE CASCADE`, metadata, `sha256`, `audio_object_key`, `cover_object_key`, `position`, `deleted_at` for 6-second Undo window).
  - `museum_music_settings` (`museum_id PRIMARY KEY REFERENCES museums(id) ON DELETE CASCADE`, `start_on_enter`, `allow_visitor_control`, `first_song_id`, `default_visitor_volume`, `revision`).
- Legacy `owner_token_hash` and `passcode_hash` columns and routes have been permanently removed.
- **Automatic cleanup (6-hour cron `0 */6 * * *`):** `reconcileStorage()` prunes expired `session`, `verification`, and `rate_limits` rows in bounded batches (500 rows/run, up to 5 batches/table) alongside orphan/pending media deletion reconciliation.

Apply migrations locally or remotely:
```bash
pnpm --filter @our-museum/api-edge exec wrangler d1 migrations apply our-museum-db --local
pnpm --filter @our-museum/api-edge exec wrangler d1 migrations apply our-museum-db --remote -y
```

---

## 5. Access Control, Ownership & Sharing Rules

Every read, write, media, AI, voice, guestbook, and realtime route checks access on the server using the session's `userId` (never from request parameters). Requests for a museum the caller cannot access return **`404`**, never `403`.

| Role | View & Media | Realtime & Voice | Sign Guestbook | Edit / Rename / Upload / Delete Guestbook | Share / Manage People | Delete Museum |
|---|---|---|---|---|---|---|
| **Owner** | Yes | Yes | Yes | Yes | Yes | Yes |
| **Invited viewer** | Yes | Yes | Yes | No (`404`) | No (`404`) | No (`404`) |
| **Valid share link holder** | Yes | Yes | Yes | No (`404`) | No (`404`) | No (`404`) |
| **Anyone else** | No (`404`) | No (`404`) | No (`404`) | No (`404`) | No (`404`) | No (`404`) |

- **Invitations (`/invite#<token>`):** 32 random bytes, stored only as SHA-256 hash, shown once at creation, single-use, 7-day expiry. Token stays in the URL fragment (`#`) and in `sessionStorage` during sign-in so it never enters server logs. Never auto-accepted on page load; the user must tap `"Accept invitation"`.
- **View-only share links (`/visit#<token>`):** 32 random bytes, stored only as SHA-256 hash, shown once at creation. No sign-in required, no passcodes. Expiry options: `1d`, `7d` (default), `30d`, `never`. Maximum **5 active links** per museum (`409 MAX_SHARE_LINKS_REACHED`).
- **Immediate revocation:** Revoking a share link or removing a viewer takes effect on the next HTTP request (`404`) and invokes `our-museum-realtime` via `REALTIME_SERVICE` to close matching active WebSockets immediately (`4003 share_revoked` / `viewer_revoked`).
- **Authenticated-only utility endpoints & hidden storage capacity:**
  - `POST /api/ai/recommend` requires a signed-in session (`401` when signed out; never sends photos).
  - Storage limits remain enforced atomically on the server in D1, but total budget, available space, and storage backend details are never exposed in UI screens or user-facing API responses/errors (`/api/storage/summary` and `/api/museums/:id/storage` removed -> `404`). Space rejection returns only `"This file couldn't be uploaded. Storage is full."` / `"تعذّر رفع هذا الملف. مساحة التخزين ممتلئة."`.

---

## 6. Privacy & Account Deletion

- Public `/privacy` page requires no sign-in (EN & AR, light & dark, linked from `/sign-in`) and states accurately:
  - What data is stored, why, and which services process it (Cloudflare, Hugging Face, Groq, LiveKit, Google, GitHub).
  - Image EXIF/GPS metadata is stripped on upload; uploaded videos and audio files (including songs) are stored as uploaded without metadata stripping unless stripped before upload, and carry a visible disclosure under upload controls.
  - Museum music (uploaded song files, titles, artists, and cover art) is stored privately; anyone with access to the museum can hear it and may copy it.
  - Cookies used: essential cookies only — the login session cookie, temporary OAuth state cookies, and a short-lived private media access cookie (`om_share_media`: `HttpOnly; Secure; SameSite=Lax; Path=/api/media/object`, 1 h TTL renewed every 45 min, scoped to a single museum and re-checking the share link on every Range request) when opening a share link.
  - Retention: expired sessions, sign-in verification records, and rate-limit records are deleted automatically by the 6-hour cron; deleted D1 records can remain in Cloudflare Time Travel recovery for up to 7 days.
  - Account deletion (`DELETE /api/account` with `{ confirm: "DELETE" }`) requires a sign-in from the last 10 minutes (`REAUTH_REQUIRED` otherwise), removes sessions, provider links, museums, invitations, share links, memberships, and only that user's museum media from Hugging Face (recording failed object deletes in `pending_object_deletions` for safe retry while keeping data inaccessible). Guestbook notes authored on other users' museums remain part of those museums unless removed by the museum owner.

---

## 7. Deployment & Rollback

```bash
# 1. Build packages + web SPA with production realtime URL (bundled into apps/api-edge Static Assets)
pnpm run build:packages
VITE_REALTIME_URL=https://our-museum-realtime.our-museum-realtime-edge.workers.dev pnpm --filter @our-museum/web build

# 2. Deploy realtime Worker (if changed)
pnpm --filter @our-museum/realtime-edge exec wrangler deploy

# 3. Deploy primary API + Static Assets Worker
pnpm --filter @our-museum/api-edge exec wrangler deploy
```

### Rollback
- Roll back a Worker release immediately without touching D1:
  ```bash
  pnpm --filter @our-museum/api-edge exec wrangler rollback <version-id>
  pnpm --filter @our-museum/realtime-edge exec wrangler rollback <version-id>
  ```
- Inspect recent Worker versions with `wrangler versions list`.
- Do **not** restore pre-cutover D1 snapshots over live user accounts unless explicitly instructed.
