# Phase 9 — Production Deployment & Rollback Record (`docs/phase9/DEPLOYMENT.md`)

Recorded **before** deploying Phase 9 changes, strictly obeying Section 0.4 and Section 13 ordering (`our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web`).

## Pre-Deploy Baseline Versions (Rollback Targets)

| Service | Live URL | Previous Version / Commit | Rollback Command |
|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f8fded40-b1a1-48bc-b1b2-b4f515914cc0` (pre-Phase 9) | `cd apps/realtime-edge && npx wrangler rollback f8fded40-b1a1-48bc-b1b2-b4f515914cc0 --yes` |
| `our-museum-api` (`apps/api-edge`) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `4d1805a1-6457-43d7-99bd-6ed1127a45ed` (pre-Theme 16) | `cd apps/api-edge && npx wrangler rollback 4d1805a1-6457-43d7-99bd-6ed1127a45ed --yes` |
| `AliiiS/museum-web` (HF Static Space) | `https://aliiis-museum-web.static.hf.space` | `055ba351d5cbe2768e7ad8d8d4e49c7fe3c1f80e` (pre-Enrichment 15-theme build) | Clone `https://huggingface.co/spaces/AliiiS/museum-web`, `git revert --no-edit HEAD`, `git push origin main` (no force-push) |

## Phase 9 Deployed Versions (Current Live Production — 2026-12-26 Enrichment + 16 Themes + Vanishing Fix)

Deployed in prescribed backward-compatible order: `our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web` (built from `8fdf5a3` with `VITE_API_URL` and `VITE_REALTIME_URL`).

| Service | Live URL | Live Version / Commit | Health Verification |
|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` | `GET /health` -> `200`, `ok: true`, `ticketAuthConfigured: true` |
| `our-museum-api` (`apps/api-edge`, 16-theme manifest incl. Turkish Palace) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `0abe663a-8304-4d8b-98bd-a433fda94c7b` | `GET /health` -> `200`, `ok: true`, `aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"`, `voiceConfigured: true` |
| `AliiiS/museum-web` (HF Static Space — all 16 enriched Blender 3D themes, vanishing fix, B10 avatars) | `https://aliiis-museum-web.static.hf.space` | `f80db652af4b01af84a7bbfa800acc77865341e1` | `GET /health.json` -> `200`, `GET /robots.txt` -> `200`, `GET /themes/ottoman-turkish-palace/preview.webp` -> `200` (`48.7 KB`), `GET /themes/ottoman-turkish-palace/models/tr_fountain_lod0.glb` -> `200` (`250.5 KB`) |

## Live Post-Deploy Verification Results

### 2026-12-26 (Post Correction & Enrichment Deploy — `0abe663a` / `f80db652`)
- **Live Phase 8 AI E2E (`tests/e2e/phase8_ai_e2e.py`):** **PASS** — live Groq `qwen/qwen3.8-27b` EN `3,948.8 ms` / AR `1,976.0 ms` (`source: "ai"`), CORS `403`, photo payload `400`, RTL verified, mobile `390×844` `0 px` overflow, `0` console errors.
- **Live Phase 9 Partial Checks (`tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke`):** `[1/9]` `/health` **PASS**; `[2/9]` 3 live Groq AI smoke calls (incl. Ottoman Turkish Palace) **PASS**; `[3/9]` **16/16** API museum create+delete (incl. `ottoman-turkish-palace`) **PASS**; `[4/9]` Look picker `16` themes **PASS**; `[5/9]` Host avatar customization + Egyptian Temple publish + 3D connect **PASS**. `[6/9]` timed out at 15 s on cold HTTPS lazy-load of `CharacterCustomizer` under dual-SwiftShader (bumped to 45 s; re-run pending 60-min IP `create` rate-limit reset at `25/hr`).
- **Live Phase 6 (`--voice-mode live`):** `[1/16]`–`[3/16]` publish + dual-context connect **PASS**; `[4/16]` hit a newly added `grand-gallery` sculpture when clicking `(200, 200)` on canvas (updated test focus click to `window.focus()`; re-run pending rate-limit reset).
- **Live Phase 7 (`phase7_wall_texts_e2e.py`):** Steps `01`–`16` **PASS** (incl. live guestbook delivery & D1 refresh persistence); Step `17` timed out waiting for `creator_page` post-refresh `guestbook.count === 2` (added diagnostic snap logging; investigation & re-run pending rate-limit reset).
- **Live 16-Theme 360° Stability (`scripts/test-walk-stability-360.mjs --url=...`):** First 5/16 live high-tier themes (`grand-gallery`, `greek-roman-marble`, `renaissance-palazzo`, `gothic-cathedral`, `white-cube`) all **PASS** (`hidden=0, mae360=0, maeWalk=0`) before pausing at supervisor's request; local dist build passed **48/48** (`16 themes × 3 tiers`).
- **Physical Phone Testing:** **NOT TESTED** (see `docs/phase9/PHONE_TEST_CHECKLIST.md`).
- **Branch Status:** Pushed to `phase9/themes-avatars` (NOT yet merged to `main` pending final live E2E & full live 360° completion).

### 2026-12-23 (Prior Live Backend + Dual-Context E2E Baseline — Same Worker Versions)
- **Phase 9 Dual-Context Live E2E:** **PASS** (`docs/phase9/e2e/phase9_e2e_report.json`) — all 15 themes, bidirectional avatar sync, Guest reconnect replay, all 5 emotes, Hold hands (decline/accept/holding/Let go), Delete Everything & revoked-link rejection, `0` console errors.
- **Phase 6 Live Multiplayer + Voice (`--voice-mode live`):** **16/16 PASS** (LiveKit mic publish, `avgRttMs: 70/81`, Selfie `631 KB`, test museum deleted).
- **Phase 7 Live Words-on-Walls:** **23/23 PASS** (11 styles, EN+AR RTL, persistent D1 guestbook, XSS check, test museum deleted).
