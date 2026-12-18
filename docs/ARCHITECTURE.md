# Our Museum — System Architecture (v0.1)

## 1. High-Level Topology
Our Museum is a pnpm monorepo split across five independent **Hugging Face Docker Spaces** (all listening on port `7860` and exposing `GET /health`), backed by external object storage, database, and LiveKit WebRTC voice:

```text
Phones (iOS Safari / Android Chrome) & Desktop
   │
   ├── HTTPS ──────────────▶ museum-web      (Vite + React + R3F + nginx, Docker Space)
   ├── WSS (Colyseus) ─────▶ museum-realtime (Node + Colyseus, max 2 players/room, Docker Space)
   ├── HTTPS (REST) ───────▶ museum-api      (Node + Fastify, Docker Space)
   │                           ├── JWT ────▶ museum-ai    (Python FastAPI, HF Inference + fallback)
   │                           ├── JWT ────▶ museum-media (Python FastAPI, EXIF/thumb/BlurHash)
   │                           ├── SQL ────▶ External DB  (Supabase Postgres or Turso)
   │                           └── S3/API ─▶ Private Object Storage (Cloudflare R2 or Supabase Storage)
   └── WebRTC (UDP/TURN) ──▶ LiveKit Cloud   (voice chat; HF Spaces cannot host UDP media)
```

## 2. Shared Contract
- Single source of truth: `packages/shared/schemas/museum.schema.json` and `theme.schema.json` (`schemaVersion: "1.0.0"`), mirrored in Zod inside `@our-museum/shared` (`packages/shared/src/`).
- No URLs, share tokens, or passcodes appear inside museum documents; media is referenced by `mediaId` and resolved via short-lived signed URLs at runtime.
- Both Ajv strict JSON Schema checks (`scripts/validate.mjs`) and Zod semantic cross-reference checks run in CI.

## 3. Monorepo-to-Space Packaging
Because each HF Docker Space builds in its own isolated git repository, `scripts/stage-space.mjs` (invoked by `.github/workflows/deploy-spaces.yml`) packages each service into a minimal self-contained Space folder:
- **Node/TS services (`web`, `realtime`, `api`):** root workspace manifests + `packages/shared` (+ `packages/ui` for `web`) + `apps/<service>` + root `Dockerfile` & HF `README.md`.
- **Python services (`ai`, `media`):** `apps/<service>` directly.

## 4. Security & Privacy Boundaries
- Explicit CORS allow-lists per service (no `*` in production).
- `X-Robots-Tag: noindex, nofollow` and `Disallow: /` `robots.txt` on every Space.
- Non-root container compatibility on port `7860` (e.g., nginx temp/pid files under `/tmp`).
- Secrets stored exclusively in GitHub Actions Secrets and HF Space Secrets.
