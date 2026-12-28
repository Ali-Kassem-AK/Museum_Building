# Our Museum — System Architecture (v0.11 — Phase 11 Hardened)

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

## 2. Active Zero-Cost, No-Card Hosting Architecture (Phase 0–10)
Both Hugging Face Docker Spaces (requires HF PRO \$9/mo), Render (required a \$1 card verification hold), and Cloudflare R2 (`code 10042`, requires dashboard payment method) were rejected to keep the project strictly **\$0/month with no credit card**:
- **Frontend (`museum-web`):** Free **Hugging Face Static Space** (`AliiiS/museum-web`, `sdk: static`, live origin `https://aliiis-museum-web.static.hf.space`), built with Vite (`base: "./"`) and staged via `scripts/stage-static-web.mjs`, carrying `<meta http-equiv="Content-Security-Policy">`, `<meta name="robots" content="noindex, nofollow">`, and `<meta name="referrer" content="no-referrer">`. Heavy subsystems (`livekit-client`, `WallTextLayer`, `WallTextPreview3D`, `GuestbookModal`, `CreatorWizard`, `ArtworkLayer`, `ThemePreviewModal`, `CharacterCustomizer`, `CreatorGuideModal`, `WalkGuideModal`, `FeedbackPreferencesSection`, and all 16 `theme.json` packs via `import.meta.glob`) are dynamically code-split (`57.8 kB` gz Landing JS, `0 B` Three.js) and web fonts load lazily on demand. Client-only UX preferences live strictly in `localStorage` (`om.guide.v1`, `om.feedback.v1`, `om_graphics_mode_v1`, `om_learned_quality_tier_v1`, zero secrets/tokens). Phone quality tiers (`apps/web/src/walk/qualityTier.ts`) probe real WebGL capabilities (zero UA sniffing), enforce DPR `[1, 1.25]` low / `[1, 1.35]` medium / `[1, 1.5]` high, non-destructive adaptive step-down & cautious hysteresis step-up, manual Graphics selection, `frameloop="never"` when hidden or context-lost, and full WebGL context-loss pose recovery (`om_walk_pose_recovery_v1`). All 16 themed 3D environments use Blender 5.3 Meshopt+WebP GLB packs (`ThemeGlbLayer.tsx`) with room-first priority concurrency queues (`glbAssetLoader.ts`), GPU instancing (`THREE.InstancedMesh`), `medium`-tier `LOD1`-first with close-range `LOD0` upgrade, `48/48` 360° stability, unmount GLB cache disposal, D32 honest-stage gallery loading screen (`loadingTelemetry.ts`), and 1:1 visual-to-collider parity (`D36`).
- **Phase 5–11 Museum API, Private Media, Ticket/Voice Minting, Persistent Guestbook & AI Recommendations (`apps/api-edge` → `our-museum-api`):** **Cloudflare Workers Free** + **Cloudflare D1 Free** (`our-museum-db`, SQLite with optimistic-concurrency CAS on `revision`, 7-day Time Travel retention, and atomic rate limiting) + **Private Cloudflare Workers KV** (`MUSEUM_MEDIA_KV`, zero public URL, 10 MiB chunked video up to 150 MiB / 500 MiB museum quota; strongly consistent D1 checks gate all KV reads so revoked/deleted media is unreachable immediately) + **Service Binding** (`REALTIME_SERVICE` → `our-museum-realtime`) + server-side **Groq `qwen/qwen3.8-27b` adapter** (`POST /api/ai/recommend`, `6.5 s` timeout, manifest-derived 16-theme JSON Schema + Zod validation dropping invalid IDs, EN+AR pack-tag fallback, zero photo transmission), deployed on free `*.workers.dev`:
  `https://our-museum-api.our-museum-realtime-edge.workers.dev`
  *(Phase 11 security hardening: 25 MP decompression bomb cap, `Cache-Control: private, no-store, no-transform` on signed media, `X-Frame-Options: DENY` & `CSP: default-src 'none'; frame-ancestors 'none'` on all Worker responses, `HEAD /health`, `workerd`-compliant `limits.ts` module separation, and off-platform AES-256-GCM binary KV + external Deletion Ledger backup/restore tooling in `scripts/backup-restore-tool.mjs`.)*
- **Phase 6–9 Production Realtime (`apps/realtime-edge` → `our-museum-realtime`):** **Cloudflare Workers Free** + **SQLite-backed Durable Objects** (`MuseumRoom`) with **Hibernatable WebSockets** (`ctx.acceptWebSocket` + `ws.serializeAttachment`), isolated per-museum rooms (`museum:<museumId>`), short-lived HMAC ticket auth inside the first WS `auth` frame (zero tokens in URLs), Protocol v2 compact delta `pose`/`poses` (0 SQLite hot-path ops, scalable 2–32 players), post-auth validated `profile` avatar sync (`<= 1 KB`, 1/2 s rate limit, SQLite `avatar_json` reconnect replay), synchronized `(emoteId, startedAt)` emotes, server-authoritative Hold hands (`hold_request`/`hold_respond`/`hold_cancel`/`hold_end` -> `hold_state`, `<= 1.6 m` + LOS, 15 s expiry, 3/30 s rate limit, `> 2.2 m` 0.8 s auto-end), 60 s hibernation-safe reconnect restore, and authenticated internal endpoints (`/internal/rooms/:id/(revoke-guest|close|guestbook-added|guestbook-deleted)`):
  `https://our-museum-realtime.our-museum-realtime-edge.workers.dev`
- **Voice (`LiveKit Cloud Free Build Plan`):** \$0/month, no credit card, hard monthly cap (~5,000 participant min / ~50 GB). Configured strictly via `our-museum-api` Worker Secrets (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`); when unconfigured or quota-exhausted, the API returns typed errors (`VOICE_NOT_CONFIGURED` / `VOICE_QUOTA_EXCEEDED`) and the UI falls back cleanly to ephemeral text chat.
- **Not deployed in cloud yet:** `apps/realtime` (Colyseus local reference per `D28`), `apps/api` (Fastify Node mirror), `apps/ai` (Python FastAPI `groq` SDK reference per `D31`), and `apps/media` (FastAPI parity) remain tested in CI.

## 3. Cloudflare Workers Free Quotas, Guardrails & Security Note (Not Unlimited)
- **Workers Free:** **100,000 requests/day**, **10 ms CPU/request**, **128 MB RAM/isolate** (resets 00:00 UTC).
- **D1 Free (`our-museum-db`):** **5 GB** total storage (500 MB/DB), **5 million row reads/day**, **100,000 row writes/day**.
- **Private Workers KV Free (`MUSEUM_MEDIA_KV`):** **1 GB** private binary storage, **25 MiB** max object size, **100,000 reads/day**, **1,000 writes/day**, **1,000 deletes/day** — zero public HTTP access.
- **Durable Objects Free (SQLite backend only):** **100,000 requests/day** (incoming WebSocket messages counted at the documented **20:1 ratio**; outgoing messages not billed), **13,000 GB-seconds/day** duration, **5 million SQLite row reads/day**, **100,000 SQLite row writes/day**, **5 GB SQLite storage**.
- **When exceeded:** Hard error until 00:00 UTC reset — **no automatic overages or billing** on the Free plan.
- **Phase 5 security model (`our-museum-api`):** Separate 256-bit owner capability token (`Authorization: Bearer`, SHA-256 hashed in D1, kept privately on creator device) vs 160-bit read-only guest share token (`#visit/<token>` fragment only, sent in `POST` bodies), 5-min HMAC-SHA256 signed upload/download tokens (`X-Upload-Token` / `X-Media-Token`), server-side binary magic-byte validation & JPEG/PNG/WebP EXIF/GPS stripping, PBKDF2-SHA256 passcodes with 5-attempt/15-min lockout, immediate revocation, delete-everything cascade, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and explicit CORS allow-list.
- **Phase 6 realtime & voice security model (`our-museum-api` + `our-museum-realtime`):** Short-lived (60 s) single-use HMAC-SHA256 room tickets (`REALTIME_TICKET_SECRET`) sent exclusively inside the initial WebSocket `auth` JSON frame (never in URLs); SQLite `rt_used_tickets` replay defense; strict 2-player cap (`host` + `guest`); server-side `artworkId` & coordinate bounds validation; Service Binding + HMAC `X-Internal-Auth` live guest eviction on Stop Sharing and room closure on Delete Everything; server-side LiveKit HS256 JWT minting with audio-only microphone grants and `maxParticipants: 2`. Legacy Phase 0 Spike B (`/ws`) remains isolated under separate DO names.
- **HF Static Space notes:** `/health.json` serves `application/json`; HF overrides `robots.txt` (`Allow: /`), so `<meta name="robots" content="noindex, nofollow" />` and `<meta name="referrer" content="no-referrer" />` in `index.html` provide page-level privacy protections.

## 4. Environment Variables
| Service / Workflow | Variable | Purpose |
|---|---|---|
| `apps/web` (build time) | `VITE_API_URL` | Phase 5 Cloudflare Workers API HTTPS URL (`https://our-museum-api.our-museum-realtime-edge.workers.dev`) |
| `apps/web` (build time) | `VITE_REALTIME_URL` | Cloudflare Workers Realtime HTTPS/WSS URL (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`) |
| `apps/api-edge` | `API_SIGNING_SECRET`, `REALTIME_TICKET_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GROQ_API_KEY` (Worker Secrets); `GROQ_MODEL=qwen/qwen3.8-27b`, optional `AI_DISABLED`, `CORS_ORIGINS`, `REALTIME_SERVICE` Service Binding | 256-bit HMAC media/ticket secrets, LiveKit Cloud Build voice token minting & Twirp RoomService, Groq `qwen/qwen3.8-27b` server-side AI recommendations (`POST /api/ai/recommend`), explicit CORS allow-list, and Worker-to-Worker realtime revocation |
| `apps/realtime-edge` | `REALTIME_TICKET_SECRET` (Worker Secret), `CORS_ORIGINS` (`wrangler.jsonc`) | Shared 256-bit HMAC ticket/internal-auth verification + explicit origin allow-list |
| GitHub Actions (`deploy-spaces.yml`) | `HF_TOKEN` (Secret), `VITE_API_URL` / `VITE_REALTIME_URL` (Vars), `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` (Optional Secrets) | CI deployment for HF Static Space & Cloudflare Workers |

## 5. Shared Contract & Workspace Build Ordering
- Single contract: `packages/shared/schemas/museum.schema.json` + `theme.schema.json` (`1.0.0`), mirrored in Zod inside `@our-museum/shared`.
- Root scripts (`typecheck`, `test`, `build`) run `pnpm run build:packages` first with TypeScript `composite: true` project references so clean-checkout CI runs pass under full `strict` and `noUncheckedIndexedAccess`.
