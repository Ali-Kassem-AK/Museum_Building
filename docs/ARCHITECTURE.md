# Our Museum — System Architecture (v0.3)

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

## 2. Active Zero-Cost, No-Card Hosting Architecture (Phase 0–5)
Both Hugging Face Docker Spaces (requires HF PRO \$9/mo), Render (required a \$1 card verification hold), and Cloudflare R2 (`code 10042`, requires dashboard payment method) were rejected to keep the project strictly **\$0/month with no credit card**:
- **Frontend (`museum-web`):** Free **Hugging Face Static Space** (`AliiiS/museum-web`, `sdk: static`, live origin `https://aliiis-museum-web.static.hf.space`), built with Vite (`base: "./"`) and staged via `scripts/stage-static-web.mjs`.
- **Phase 5 Museum API & Private Media (`apps/api-edge` → `our-museum-api`):** **Cloudflare Workers Free** + **Cloudflare D1 Free** (`our-museum-db`, SQLite) + **Private Cloudflare Workers KV** (`MUSEUM_MEDIA_KV`, zero public URL, max 24 MiB/object), deployed on free `*.workers.dev`:
  `https://our-museum-api.our-museum-realtime-edge.workers.dev`
  *(Shares pure Web-Standard core `apps/api/src/core/` with Fastify `apps/api`; Python FastAPI `apps/media` provides local/container media sanitization parity.)*
- **Realtime (`apps/realtime-edge` → `our-museum-realtime`):** **Cloudflare Workers Free** + **SQLite-backed Durable Objects** (`MuseumRoom`) with **Hibernatable WebSockets** (`ctx.acceptWebSocket` + `ws.serializeAttachment`), deployed on free `*.workers.dev`:
  `https://our-museum-realtime.our-museum-realtime-edge.workers.dev`
- **Not deployed in cloud yet:** `apps/realtime` (Colyseus local reference), `apps/api` (Fastify Node mirror), `apps/ai` (Phase 8), and `apps/media` (FastAPI parity) remain tested in CI.

## 3. Cloudflare Workers Free Quotas, Guardrails & Security Note (Not Unlimited)
- **Workers Free:** **100,000 requests/day**, **10 ms CPU/request**, **128 MB RAM/isolate** (resets 00:00 UTC).
- **D1 Free (`our-museum-db`):** **5 GB** total storage (500 MB/DB), **5 million row reads/day**, **100,000 row writes/day**.
- **Private Workers KV Free (`MUSEUM_MEDIA_KV`):** **1 GB** private binary storage, **25 MiB** max object size, **100,000 reads/day**, **1,000 writes/day**, **1,000 deletes/day** — zero public HTTP access.
- **Durable Objects Free (SQLite backend only):** **100,000 requests/day** (incoming WebSocket messages counted at the documented **20:1 ratio**; outgoing messages not billed), **13,000 GB-seconds/day** duration, **5 million SQLite row reads/day**, **100,000 SQLite row writes/day**, **5 GB SQLite storage**.
- **When exceeded:** Hard error until 00:00 UTC reset — **no automatic overages or billing** on the Free plan.
- **Phase 5 security model (`our-museum-api`):** Separate 256-bit owner capability token (`Authorization: Bearer`, SHA-256 hashed in D1, kept privately on creator device) vs 160-bit read-only guest share token (`#visit/<token>` fragment only, sent in `POST` bodies), 5-min HMAC-SHA256 signed upload/download tokens (`X-Upload-Token` / `X-Media-Token`), server-side binary magic-byte validation & JPEG/PNG/WebP EXIF/GPS stripping, PBKDF2-SHA256 passcodes with 5-attempt/15-min lockout, immediate revocation, delete-everything cascade, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, and explicit CORS allow-list.
- **Phase 0 realtime prototype note:** `our-museum-realtime` still uses Origin-check only until Phase 6 wires signed room tokens.
- **HF Static Space notes:** `/health.json` serves `application/json`; HF overrides `robots.txt` (`Allow: /`), so `<meta name="robots" content="noindex, nofollow" />` and `<meta name="referrer" content="no-referrer" />` in `index.html` provide page-level privacy protections.

## 4. Environment Variables
| Service / Workflow | Variable | Purpose |
|---|---|---|
| `apps/web` (build time) | `VITE_API_URL` | Phase 5 Cloudflare Workers API HTTPS URL (`https://our-museum-api.our-museum-realtime-edge.workers.dev`) |
| `apps/web` (build time) | `VITE_REALTIME_URL` | Cloudflare Workers Realtime HTTPS/WSS URL (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`) |
| `apps/api-edge` | `API_SIGNING_SECRET` (Worker Secret), `CORS_ORIGINS` | 256-bit HMAC signing secret + explicit origin allow-list |
| `apps/realtime-edge` | `CORS_ORIGINS` (`wrangler.jsonc`) | Explicit origin allow-list (`https://aliiis-museum-web.static.hf.space`, etc.) |
| GitHub Actions (`deploy-spaces.yml`) | `HF_TOKEN` (Secret), `VITE_API_URL` / `VITE_REALTIME_URL` (Vars), `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` (Optional Secrets) | CI deployment for HF Static Space & Cloudflare Workers |

## 5. Shared Contract & Workspace Build Ordering
- Single contract: `packages/shared/schemas/museum.schema.json` + `theme.schema.json` (`1.0.0`), mirrored in Zod inside `@our-museum/shared`.
- Root scripts (`typecheck`, `test`, `build`) run `pnpm run build:packages` first with TypeScript `composite: true` project references so clean-checkout CI runs pass under full `strict` and `noUncheckedIndexedAccess`.
