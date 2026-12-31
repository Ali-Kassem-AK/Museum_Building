# Our Museum — System Architecture (v0.12 — Accounts, Sharing & Single-Origin Workers Hosting)

## 1. Intended Five-Service Logical Topology
Our Museum is organized as a pnpm monorepo around five logical services (each exposing `GET /health` and sharing types from `@our-museum/shared`), backed by private object storage, database, and LiveKit WebRTC voice:

```text
Phones (Android Chrome / iOS Safari) & Desktop
   │
   ├── HTTPS ──────────────▶ museum-web            (Vite + React + R3F frontend)
   ├── WSS ────────────────▶ museum-realtime-edge  (Cloudflare Workers + SQLite Durable Objects, max 2 players/room)
   │                         [apps/realtime (Node + Colyseus) preserved as local/container reference]
   ├── HTTPS (REST) ───────▶ museum-api            (Node + Fastify skeleton, Phase 5+)
   │                           ├── JWT ────▶ museum-ai    (Python FastAPI skeleton, Phase 8+)
   │                           ├── JWT ────▶ museum-media (Python FastAPI skeleton, Phase 5+)
   │                           ├── SQL ────▶ External DB  (Phase 5+)
   │                           └── S3/API ─▶ Private Object Storage (Phase 5+)
   └── WebRTC (UDP/TURN) ──▶ LiveKit Cloud         (voice chat, Phase 6+)
```

*(Some backend services may later consolidate onto Cloudflare Workers where appropriate while preserving these logical boundaries.)*

## 2. Active Zero-Cost, No-Card Hosting Architecture (Current Production)
Hugging Face Docker Spaces (requires HF PRO \$9/mo), Render (required a \$1 card verification hold), and Cloudflare R2 (`code 10042`, requires dashboard payment method) were rejected to keep the project strictly **\$0/month with no credit card**:
- **Primary Web Client + API (`apps/web` + `apps/api-edge` → `our-museum-api`):** Single-origin **Cloudflare Workers Free + Workers Static Assets** at `https://our-museum-api.our-museum-realtime-edge.workers.dev` with `run_worker_first: ["/api/*", "/health", "/robots.txt"]` so SPA fallback never intercepts API routes or OAuth callbacks. Security headers (`X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict `Content-Security-Policy` allowing `lh3.googleusercontent.com` and `avatars.githubusercontent.com`) are enforced on both static assets and API responses. Heavy 3D subsystems remain dynamically code-split (`0 B` Three.js on landing/account pages) and all 16 Blender 5.3 Meshopt+WebP theme packs, quality tiers, and screen-space artwork streaming remain unchanged (`D40`, `D41`).
- **Legacy Hugging Face Static Space (`AliiiS/museum-web`):** `https://aliiis-museum-web.static.hf.space` now serves `deploy/hf-space-redirect/index.html`, auto-redirecting visitors to `https://our-museum-api.our-museum-realtime-edge.workers.dev/` and displaying a retired-link notice while scrubbing legacy `#visit` URL fragments.
- **Authentication, Ownership & Database (`apps/api-edge` + Cloudflare D1 `our-museum-db`):** **Better Auth (`better-auth@1.7.32`)** with **Google and GitHub OAuth only** (no passwords, zero stored OAuth tokens, explicit-only account linking via `disableImplicitLinking: true`), 7-day `HttpOnly; Secure; SameSite=Lax` sessions refreshed daily, per-isolate Better Auth caching via `AsyncLocalStorage<D1Database>` proxy, and direct WebCrypto HMAC-SHA256 + D1 session lookup (`0–3 ms` live CPU, zero cookie cache, immediate sign-out and revocation). Versioned D1 migration `0001_auth_and_sharing.sql` enforces non-null `museums.owner_id`, single-use 7-day `museum_invitations`, `museum_memberships`, and up to 5 view-only `share_links` per museum. Every unauthorized museum/media route returns `404` (never `403`). Legacy `ownerToken` and passcodes are permanently removed. See [AUTH_ACCOUNTS_SHARING.md](./AUTH_ACCOUNTS_SHARING.md).
- **Private Media Storage (Hugging Face Storage Bucket `AliiiS/our-museum-media`):** Pluggable `HfBucketPrivateObjectStore` using zero-dep WebCrypto AWS SigV4 over `https://AliiiS.s3.hf.co` (`~94.73 GB` verified safe free ceiling after `5 GB` headroom and untouched `AliiiS/ttm-persistent-backups`, `D43`). Bucket credentials remain strictly in Worker Secrets; browsers fetch media exclusively via server-checked `/api/media/object/:objectKey`. Periodic 6-hour cron (`0 */6 * * *`) reconciles failed/expired media deletions and prunes expired `session`, `verification`, and `rate_limits` rows in bounded batches.
- **Production Realtime (`apps/realtime-edge` → `our-museum-realtime`):** **Cloudflare Workers Free** + **SQLite-backed Durable Objects** (`MuseumRoom`) with **Hibernatable WebSockets**, short-lived HMAC ticket auth inside the first WS `auth` frame (zero tokens in URLs), Protocol v2 compact delta `pose`/`poses`, synchronized emotes, server-authoritative Hold hands, and authenticated internal grant-eviction endpoints (`/internal/rooms/:id/(revoke-guest|revoke-grant|close|guestbook-added|guestbook-deleted)`) called over `REALTIME_SERVICE`. Unauthenticated legacy `/ws?room=` route is disabled (`404`):
  `https://our-museum-realtime.our-museum-realtime-edge.workers.dev`
- **Voice (`LiveKit Cloud Free Build Plan`):** \$0/month, no credit card, hard monthly cap (~5,000 participant min / ~50 GB), minted strictly server-side via Worker Secrets (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`).
- **AI Recommendations (Groq Free Tier):** Server-side `POST /api/ai/recommend` (authenticated session required, text-only, `photoAnalysisUsed: false`) using Groq `qwen/qwen3.8-27b` with deterministic EN/AR fallback.
- **Reference Services:** `apps/realtime`, `apps/api`, `apps/ai`, and `apps/media` remain tested in CI as local/container reference implementations.

## 3. Cloudflare Workers Free Quotas, Guardrails & Security Note (Not Unlimited)
- **Workers Free:** **100,000 requests/day**, **10 ms CPU/request**, **128 MB RAM/isolate** (resets 00:00 UTC).
- **D1 Free (`our-museum-db`):** **5 GB** total storage (500 MB/DB), **5 million row reads/day**, **100,000 row writes/day**.
- **Private Workers KV Free (`MUSEUM_MEDIA_KV`):** **1 GB** private binary storage, **25 MiB** max object size, **100,000 reads/day**, **1,000 writes/day**, **1,000 deletes/day** — zero public HTTP access.
- **Durable Objects Free (SQLite backend only):** **100,000 requests/day** (incoming WebSocket messages counted at the documented **20:1 ratio**; outgoing messages not billed), **13,000 GB-seconds/day** duration, **5 million SQLite row reads/day**, **100,000 SQLite row writes/day**, **5 GB SQLite storage**.
- **When exceeded:** Hard error until 00:00 UTC reset — **no automatic overages or billing** on the Free plan.
- **Current Auth & Sharing Security Model (`our-museum-api`):** Better Auth OAuth sessions (Google & GitHub only; `HttpOnly; Secure; SameSite=Lax`; 7-day lifetime refreshed daily; server-verified in D1 with zero cookie cache), CSRF (`Origin` + `Sec-Fetch-Site` + session-bound HMAC `X-CSRF-Token`), D1-backed rate limits, 32-byte SHA-256-hashed single-use invitations (`/invite#<token>`) and view-only share links (`/visit#<token>`, max 5 active/museum), strict `404` multi-user isolation, 5-min signed upload/download tokens (`X-Upload-Token` / `X-Media-Token`), binary magic-byte validation & JPEG/PNG/WebP EXIF/GPS stripping, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and explicit CORS allow-list. Legacy `ownerToken` and passcodes are completely removed.
- **Realtime & Voice Security Model (`our-museum-api` + `our-museum-realtime`):** Short-lived (60 s) single-use HMAC-SHA256 room tickets (`REALTIME_TICKET_SECRET`) sent exclusively inside the initial WebSocket `auth` JSON frame (never in URLs); SQLite `rt_used_tickets` replay defense; strict 2-player cap (`host` + `guest`); server-side `artworkId` & coordinate bounds validation; Service Binding + HMAC `X-Internal-Auth` live grant eviction (`revoke-grant` on share-link revoke or viewer removal) and room closure on museum/account deletion; server-side LiveKit HS256 JWT minting with audio-only microphone grants and `maxParticipants: 2`. Legacy `/ws?room=` route is disabled (`404`).
- **Legacy HF Static Space notes:** `AliiiS/museum-web` now serves only the static redirect page; HF edge overrides `/robots.txt` (`Allow: /`), while `<meta name="robots" content="noindex, nofollow" />` and `<meta name="referrer" content="no-referrer" />` remain in `index.html`.

## 4. Environment Variables
| Service / Workflow | Variable | Purpose |
|---|---|---|
| `apps/web` (build time) | `VITE_API_URL` | Phase 5 Cloudflare Workers API HTTPS URL (`https://our-museum-api.our-museum-realtime-edge.workers.dev`) |
| `apps/web` (build time) | `VITE_REALTIME_URL` | Cloudflare Workers Realtime HTTPS/WSS URL (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`) |
| `apps/api-edge` | `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `API_SIGNING_SECRET`, `REALTIME_TICKET_SECRET`, `HF_S3_ACCESS_KEY_ID`, `HF_S3_SECRET_ACCESS_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GROQ_API_KEY` (Worker Secrets); `BETTER_AUTH_URL`, `STORAGE_PROVIDER=hf-bucket`, `HF_BUCKET_NAMESPACE=AliiiS`, `HF_BUCKET_NAME=our-museum-media`, `HF_ACCOUNT_OTHER_USAGE_BYTES=265671163`, `PROJECT_STORAGE_BUDGET_BYTES=100000000000`, `GROQ_MODEL=qwen/qwen3.8-27b`, `CORS_ORIGINS`, `REALTIME_SERVICE` Service Binding, `ASSETS` Static Assets Binding | Better Auth OAuth + session signing, private HF Storage Bucket SigV4 proxy, signed media/ticket secrets, LiveKit Cloud Build voice token minting, Groq `qwen/qwen3.8-27b` recommendations, explicit CORS allow-list, SPA static serving (`run_worker_first`), and Worker-to-Worker realtime grant eviction |
| `apps/realtime-edge` | `REALTIME_TICKET_SECRET` (Worker Secret), `CORS_ORIGINS` (`wrangler.jsonc`) | Shared 256-bit HMAC ticket/internal-auth verification + explicit origin allow-list |
| GitHub Actions (`deploy-spaces.yml`) | `HF_TOKEN` (Secret), `VITE_API_URL` / `VITE_REALTIME_URL` (Vars), `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` (Optional Secrets) | CI deployment for HF Static Space & Cloudflare Workers |

## 5. Shared Contract & Workspace Build Ordering
- Single contract: `packages/shared/schemas/museum.schema.json` + `theme.schema.json` (`1.0.0`), mirrored in Zod inside `@our-museum/shared`.
- Root scripts (`typecheck`, `test`, `build`) run `pnpm run build:packages` first with TypeScript `composite: true` project references so clean-checkout CI runs pass under full `strict` and `noUncheckedIndexedAccess`.
