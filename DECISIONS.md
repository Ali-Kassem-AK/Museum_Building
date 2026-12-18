# DECISIONS.md

Log every decision with date, reason, and alternatives. Newest at the bottom.

## Locked at project start
| # | Decision | Reason |
|---|---|---|
| D1 | Web app (PWA), no native install | Opens from a link on any phone |
| D2 | TypeScript monorepo; Python only for AI/media | One language for most code, shared types |
| D3 | React Three Fiber + drei for 3D | Mature, declarative, good mobile support |
| D4 | Colyseus for realtime (2-player rooms) | Simple rooms/state sync over WebSocket |
| D5 | LiveKit for voice | HF Spaces cannot host WebRTC UDP media; LiveKit handles TURN |
| D6 | Cloudflare R2 or Supabase Storage for media | HF free disks are ephemeral; R2 has no egress fees |
| D7 | Original/CC0 low-poly avatars | Avoid dependence on third-party avatar services |
| D8 | EN + AR (RTL) from day one | Core audience needs Arabic |
| D9 | Layout generated once, stored, shared | Both phones must see identical geometry |
| D10 | Data-driven themes (JSON + asset packs) | Add many museum styles without code changes |
| D11 | AI is optional with rule-based fallback | App must never break if AI is down |
| D12 | Photos never sent to AI without explicit opt-in | Privacy |

## To fill in during Phase 0 (agent: verify against current docs, then record here)
- [x] Test phones (updated 2026-12-18):
  - **Android:** Android 10 (Chrome 159 Mobile, DPR 2.8125 — ~1080×2326+ class FHD+ display)
  - **iPhone / iOS:** **NOT TESTED** (no iPhone currently available; not marked failed)
- [x] Hugging Face Spaces (verified 2026-12-18 via official HF Hub docs + live `hf repos create` API):
  - **Account gate (LIVE VERIFIED 2026-12-18):** `hf repos create --type space --sdk docker --flavor cpu-basic` returned HTTP `402 Payment Required`: *"Static Spaces are free for everyone, but hosting Gradio and Docker Spaces on free cpu-basic requires a PRO subscription ($9/mo)."* Static Spaces remain free for all accounts; Docker Spaces require HF PRO (or an alternative host for backend Docker containers).
  - **Sleep policy:** Free `cpu-basic` (2 vCPU, 16 GB RAM, 50 GB ephemeral disk — with PRO) sleeps after **48 hours** of inactivity and wakes automatically on incoming HTTP request. Paid hardware does not auto-sleep unless `sleep_time` is set.
  - **WebSockets:** Supported on Spaces over standard HTTPS/WSS (`app_port: 7860` in `README.md` YAML frontmatter).
  - **Always-on CPU pricing:** `cpu-upgrade` (8 vCPU, 32 GB RAM, 50 GB ephemeral disk) is **$0.03/hr** (~$22/mo if running 24/7); billing is per-minute while running/starting, $0 while sleeping.
  - **Storage:** Container disk is strictly ephemeral (wiped on restart/sleep); legacy per-Space persistent storage was discontinued in favor of HF Storage Buckets, reinforcing D6 (keep all user media in external private object storage).
- [x] LiveKit (verified 2026-12-18 via LiveKit docs):
  - **Cloud Free tier (Build plan):** $0/mo, no credit card required; includes managed global edge network + built-in TURN/STUN (handles restrictive mobile NATs without self-hosting TURN). Hard caps pause service until next cycle.
  - **Region choice:** Global edge auto-routes to nearest PoP; region pinning requires Scale ($500/mo). User is in **Egypt (Alexandria)**; partner location TBD.
- [x] Storage choice — R2 vs Supabase (verified 2026-12-18; final pick deferred to Phase 5):
  - **Cloudflare R2 (recommended):** 10 GB/mo free storage, 1M Class A + 10M Class B ops/mo free, **$0 egress fees**, S3-compatible presigned URLs, global routing. (Paid Standard storage moving from $0.015 to $0.0185/GB-mo starting Jan 2027.)
  - **Supabase Storage:** 1 GB free storage, 5 GB egress/mo, signed URLs supported, free projects pause after 7 days of inactivity.
- [x] Database choice — Supabase vs Turso (verified 2026-12-18; final pick deferred to Phase 5):
  - **Turso (libSQL/SQLite):** Free tier gives 5 GB storage, 500M row reads/mo, 10M row writes/mo, 1-day backups, no 7-day auto-pause; Developer tier ~$4.99/mo.
  - **Supabase Postgres:** Free tier gives 500 MB DB, full Postgres + RLS, **auto-pauses after 7 days of inactivity** (Pro is $25/mo).
- [ ] Short-link domain (if any): TBD (Phase 12)
- [ ] App name and mascot concept: working title "Our Museum" (final mascot TBD)
- [~] Spike results (updated 2026-12-18):
  - **Spike A (Android Chrome — PROVISIONAL PASS, pending sustained test; iOS NOT TESTED):** `FPS current=61, avg=59, allTimeMin=5`, `frameTime=16.6 ms`, `drawCalls=51`, `triangles=312`, `textures=20`, `geometries=69`, `JS Heap=11.2 MB`, `Viewport=827x232 @ DPR 2.8125`.
    - *Root-cause notes:* (1) `allTimeMin=5` reflects the initial cold-mount 250ms bucket when 20 synchronous 512×512 procedural `CanvasTexture`s are generated & uploaded plus shader compilation (`minFpsRef` never resets, while `avgFps` uses a ~10s rolling window). Both `allTimeMin` and `rollingMin(10s)` + `durationSec` are now reported transparently. (2) `827x232 @ DPR 2.8125` (~2326×652 physical px) indicates landscape viewport with compressed vertical height (e.g., landscape browser chrome/keyboard or embedded HF Space iframe); telemetry now records physical screen resolution, `visualViewport`, orientation, and `inIframe`.
  - **Spike B (2-phone latency on Render Frankfurt Free):** ____ ms (pending live Render deploy + real-phone test)

## Decision log
<!-- Add entries below: ### D13 — Title (date) / Decision / Why / Alternatives / Impact -->

### D13 — Contract Tightening & Workspace Package Name (2026-12-18)
- **Decision:** Keep `schemaVersion` at `1.0.0`, rename `packages/shared` package to `@our-museum/shared` with Zod schemas + TypeScript build scripts, and tighten `museum.schema.json`, `theme.schema.json`, and `scripts/validate.mjs` with supervisor-approved rules:
  - `videosEnabled: true` requires `videoCount >= 1`.
  - `theme.schema.json`: enforce shared `occasion` and `roomKind` enums, require `assetId` for `hdri`/`cubemap` skyboxes and `colorTop`/`colorBottom` for `gradient` skyboxes, require `lighting.fog.far > near`, and require exactly one `default: true` frame.
  - Cross-reference checks added in both `validate.mjs` and Zod: duplicate IDs across all collections, connector room refs, placed prop refs, all theme asset refs (`previewAssetId`, `lightmapAssetId`, `skybox.assetId`, `audio.ambient`, `audio.footsteps`), museum `settings` audio refs, bidirectional `artwork.audioNoteId <-> audioNote.artworkId`, and `wallTexts.length <= generation.inputs.textWallCount`.
- **Why:** Prevents silent typos in theme packs and broken references across services before layout/editor code depends on the contract.
- **Alternatives:** Leave schemas loose and only check in app code (rejected: violates single-contract rule).
- **Impact:** Example JSON files remain valid; Vitest suite covers negative tests for every new rule.

### D14 — Spike B on Colyseus & Monorepo Space Staging (2026-12-18)
- **Decision:** Build Spike B directly on Colyseus (`apps/realtime`) rather than a throwaway raw `ws` server, and preserve `scripts/stage-space.mjs` + `.github/workflows/deploy-hf-docker-future.yml` for future Docker Space packaging.
- **Why:** Validates our locked realtime stack (D4) immediately and solves isolated Docker build contexts cleanly for monorepo shared packages.
- **Alternatives:** Publish `@our-museum/shared` to npm (unnecessary overhead) or duplicate schemas per app (violates `AGENTS.md` §5).
- **Impact:** All 5 services remain cleanly packaged for future Docker deployment.

### D15 — Zero-Cost Phase 0 Hosting (HF Static Space + Render Free Realtime) & Clean CI Ordering (2026-12-18)
- **Decision:**
  1. **Hosting (Phase 0):** Do NOT subscribe to HF PRO yet. Host `museum-web` on a free **Hugging Face Static Space** (`AliiiS/museum-web`, `sdk: static`, live host verified as `https://aliiis-museum-web.static.hf.space`, staged via `scripts/stage-static-web.mjs`) and deploy ONLY `museum-realtime` to **Render Free** (Docker web service via `render.yaml` and `apps/realtime/Dockerfile`, health check `/health`, `CORS_ORIGINS=https://aliiis-museum-web.static.hf.space,https://aliiis-museum-web.hf.space`). Keep `api`, `ai`, and `media` as monorepo skeletons until later phases.
  2. **Frontend-to-Realtime Wiring:** Inject the Render WebSocket/HTTPS URL at build time via `VITE_REALTIME_URL` (normalized to `wss://` + `https://.../health`, never silently falling back to a dead HF Docker URL), and increase `wakeServer()` wait budget to ~90 seconds with bounded backoff for Render Free ~60s cold starts.
  3. **CI Clean-Checkout Ordering:** Run `pnpm run build:packages` (`@our-museum/shared` then `@our-museum/ui`) before `typecheck` and `test` in root `package.json`, with TypeScript `composite: true` project references, preserving full `strict` and `noUncheckedIndexedAccess` checks.
- **Why:** Live `hf repos create` returned `402 Payment Required` for Docker `cpu-basic` Spaces (requires HF PRO \$9/mo), whereas HF Static Spaces + Render Free cost \$0/mo while testing real mobile WebGL (Spike A) and cross-network Colyseus WSS (Spike B). Clean CI runners had no prebuilt `dist/*.d.ts` files, causing `TS2307` in `packages/ui`.
- **Alternatives:** Subscribe to HF PRO immediately (rejected for Phase 0 to keep early validation \$0/mo); weaken TypeScript strict settings (rejected).
- **Impact:** Zero-cost Phase 0 deployment; Render Free sleeps after 15 min idle (~60s cold start, 512 MB RAM), mitigated by the 90s client wake screen. Original 5-service topology remains the target architecture for full production.
