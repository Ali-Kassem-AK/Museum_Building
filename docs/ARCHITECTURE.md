# Our Museum — System Architecture (v0.2)

## 1. Intended Five-Service Target Topology
Our Museum is structured as a pnpm monorepo designed for five independent services (each exposing `GET /health` and sharing types from `@our-museum/shared`), backed by external private object storage, external database, and LiveKit WebRTC voice:

```text
Phones (iOS Safari / Android Chrome) & Desktop
   │
   ├── HTTPS ──────────────▶ museum-web      (Vite + React + R3F frontend)
   ├── WSS (Colyseus) ─────▶ museum-realtime (Node + Colyseus, max 2 players/room)
   ├── HTTPS (REST) ───────▶ museum-api      (Node + Fastify, Phase 5+)
   │                           ├── JWT ────▶ museum-ai    (Python FastAPI, Phase 8+)
   │                           ├── JWT ────▶ museum-media (Python FastAPI, Phase 5+)
   │                           ├── SQL ────▶ External DB  (Supabase Postgres or Turso)
   │                           └── S3/API ─▶ Private Object Storage (Cloudflare R2 or Supabase Storage)
   └── WebRTC (UDP/TURN) ──▶ LiveKit Cloud   (voice chat, Phase 6+)
```

## 2. Phase 0 Zero-Cost Hosting Architecture (Active)
Because Hugging Face Docker Spaces on `cpu-basic` require a HF PRO subscription (\$9/mo), Phase 0 uses a **\$0/month** split while preserving full Docker support for all five services:
- **Frontend (`museum-web`):** Free **Hugging Face Static Space** (`AliiiS/museum-web`, `sdk: static`, live origin `https://aliiis-museum-web.static.hf.space`). Built with Vite (`base: "./"`) and staged via `scripts/stage-static-web.mjs` (writes static `README.md`, `robots.txt`, `/health`, and `/health.json`).
- **Realtime (`museum-realtime`):** **Render Free** Docker Web Service (`our-museum-realtime` defined in `render.yaml`), built from `apps/realtime/Dockerfile`, health check at `GET /health`, listening on `0.0.0.0:$PORT`, serving Colyseus over `WSS`.
- **Not deployed in Phase 0:** `apps/api`, `apps/ai`, and `apps/media` remain tested monorepo skeletons ready for later phases.

### Known Phase 0 Hosting Limitations
- **Render Free cold starts:** Spins down after 15 minutes of inactivity and takes ~45–60 seconds to wake. `apps/web` implements a friendly ~90-second retry/backoff loop (`wakeServer()`) against `HTTPS /health`.
- **Render Free memory:** 512 MB RAM / 0.1 CPU (sufficient for 2-player Colyseus Spike B; monitor during soak tests).
- **HF Static Space `/health` & `robots.txt`:** `/health.json` returns JSON (`200 OK`); `/health` returns `200 OK` without a JSON content-type header; Hugging Face overrides `robots.txt` on `.static.hf.space` (`Allow: /`), so `<meta name="robots" content="noindex, nofollow" />` in `index.html` provides page-level noindex.

## 3. Environment Variables
| Service / Workflow | Variable | Purpose |
|---|---|---|
| `apps/web` (build time) | `VITE_REALTIME_URL` | Render HTTPS/WSS URL for `museum-realtime` (normalized to `wss://` + `https://.../health`; no silent fallback to dead HF Docker URLs) |
| `apps/realtime` (runtime) | `PORT` | Injected by Render (defaults to `7860` locally / on Docker) |
| `apps/realtime` (runtime) | `CORS_ORIGINS` | Comma-separated origin allow-list (includes `https://aliiis-museum-web.static.hf.space`) |
| GitHub Actions (`deploy-spaces.yml`) | `HF_TOKEN` (Secret) | Hugging Face write token for uploading `AliiiS/museum-web` |
| GitHub Actions (`deploy-spaces.yml`) | `VITE_REALTIME_URL` (Repo Variable) | Passed into Vite production build during static deploy |
| GitHub Actions (`deploy-spaces.yml`) | `RENDER_DEPLOY_HOOK_URL` (Optional Secret) | Optional manual deploy trigger for Render (auto-deploys on `main` via GitHub integration) |

## 4. Shared Contract & Workspace Build Ordering
- Single source of truth: `packages/shared/schemas/museum.schema.json` and `theme.schema.json` (`schemaVersion: "1.0.0"`), mirrored in Zod inside `@our-museum/shared`.
- Root scripts (`typecheck`, `test`, `build`) run `pnpm run build:packages` (`@our-museum/shared` → `@our-museum/ui`) first, backed by TypeScript project references (`composite: true`), guaranteeing clean-checkout CI runs succeed without weakening `strict` or `noUncheckedIndexedAccess`.

## 5. Deployment Procedures
- **Phase 0 Static Web + Render:** Use `.github/workflows/deploy-spaces.yml` (`workflow_dispatch`) or run `VITE_REALTIME_URL=wss://<render-host> pnpm --filter @our-museum/web build && node scripts/stage-static-web.mjs /tmp/space-web-static` followed by `hf upload AliiiS/museum-web /tmp/space-web-static . --repo-type space --delete="*"`. Connect `render.yaml` once in Render to deploy `our-museum-realtime` on the Free plan.
- **Future 5-Docker-Space HF Deployment:** Preserved in `scripts/stage-space.mjs`, per-app `Dockerfile`s, and `.github/workflows/deploy-hf-docker-future.yml`.

## 6. Security & Privacy Boundaries
- Explicit CORS allow-lists per service (no `*` in production).
- `X-Robots-Tag: noindex, nofollow` and `Disallow: /` `robots.txt` on every service.
- Secrets stored exclusively in GitHub Actions Secrets, Render Environment Variables, or HF Space Secrets.
