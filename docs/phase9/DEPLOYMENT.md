# Phase 9 — Production Deployment & Rollback Record (`docs/phase9/DEPLOYMENT.md`)

Recorded **before** deploying Phase 9 changes, strictly obeying Section 0.4 and Section 13 ordering (`our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web`).

## Pre-Deploy Baseline Versions (Rollback Targets)

| Service | Live URL | Previous Version / Commit | Rollback Command |
|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f8fded40-b1a1-48bc-b1b2-b4f515914cc0` (2026-12-20T18:43:14Z) | `cd apps/realtime-edge && npx wrangler rollback f8fded40-b1a1-48bc-b1b2-b4f515914cc0 --yes` |
| `our-museum-api` (`apps/api-edge`) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `bba0b7bf-73a0-4726-9ae1-6b879196aaf5` (2026-12-21T11:46:15Z) | `cd apps/api-edge && npx wrangler rollback bba0b7bf-73a0-4726-9ae1-6b879196aaf5 --yes` |
| `AliiiS/museum-web` (HF Static Space, pre-Blender rebuild) | `https://aliiis-museum-web.static.hf.space` | `8b1b60b47e57aebcc39ae4b3973220f211d6f0fb` (pre-rebuild rollback target) | Clone `https://huggingface.co/spaces/AliiiS/museum-web`, `git revert --no-edit HEAD`, `git push origin main` (no force-push) |

## Phase 9 Deployed Versions (Current Live Production — 2026-12-26)

Deployed in prescribed backward-compatible order: `our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web` (built with `VITE_API_URL` and `VITE_REALTIME_URL`).

| Service | Live URL | Live Version / Commit | Health Verification |
|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` (unchanged since Phase 9 Slice G) | `GET /health` -> `200`, `ok: true`, `ticketAuthConfigured: true` |
| `our-museum-api` (`apps/api-edge`) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `4d1805a1-6457-43d7-99bd-6ed1127a45ed` (unchanged since Phase 9 Slice G) | `GET /health` -> `200`, `ok: true`, `aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"`, `voiceConfigured: true` |
| `AliiiS/museum-web` (HF Static Space — 15 Blender 3D themes + B10 avatars) | `https://aliiis-museum-web.static.hf.space` | `055ba351d5cbe2768e7ad8d8d4e49c7fe3c1f80e` | `GET /health.json` -> `200`, `GET /robots.txt` -> `200`, `GET /avatars/part_head_male.glb` -> `200`, `GET /themes/egyptian-temple/preview.webp` -> `200` |

*(Interim upload `fe420525ad65eeed658ccadc6680ff14ab927387` lacked `VITE_API_URL`/`VITE_REALTIME_URL` and was immediately superseded by `055ba351d5cbe2768e7ad8d8d4e49c7fe3c1f80e`.)*

## Live Post-Deploy Verification Results

### 2026-12-26 (Post Blender 5.3 Part B Rebuild — `055ba351d5cbe2768e7ad8d8d4e49c7fe3c1f80e`)
- **Live 15-Theme GLB & B10 Avatar Customizer Check (`docs/phase9/e2e/live_web_15themes_check.json`):** **PASS** — all **15/15** live themes loaded **100%** of their GLBs (`glbFailed: 0` on all 15), Look picker shows `15` theme cards, Character Customizer mounts B10 Blender avatar GLBs and transitions cleanly from Save -> `share-publish-btn`, **`0` console errors**.
- **Phase 8 Live AI Regression (`tests/e2e/phase8_ai_e2e.py`):** **PASS** — `GET /health` `200` (`qwen/qwen3.8-27b`, `aiConfigured: true`), CORS `403`, photo payload `400`, live Groq EN `1,913.5 ms` / AR `2,126.8 ms` (`source: "ai"`, 4 cards each), forced fallback `597.4 ms`, desktop EN/AR RTL + Accept/Tweak/Ignore/Undo/Redo + photo consent PASS, mobile `390×844` `44 px` CTA & `0 px` overflow, **`0` console errors**.
- **Phase 9 Dual-Context Live E2E (`tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke`):** Steps `[1/9]` `/health`, `[2/9]` 3 live Groq AI smoke calls, `[3/9]` 15/15 API create+delete, `[4/9]` 15 Look picker cards **PASS**. Re-running `[5/9]` publish immediately afterward hit the live API per-IP `429 RATE_LIMITED` creation cap (`Too many museum creations. Please wait.`), confirming rate-limit enforcement as designed (full dual-context publish/sync/emotes/Hold hands/cleanup previously passed on the identical Worker versions on `2026-12-23` below).
- **Physical Phone Testing:** **NOT TESTED** (see `docs/phase9/PHONE_TEST_CHECKLIST.md`).

### 2026-12-23 (Prior Live Backend + Dual-Context E2E Baseline — Same Worker Versions)
- **Phase 9 Dual-Context Live E2E:** **PASS** (`docs/phase9/e2e/phase9_e2e_report.json`) — all 15 themes, bidirectional avatar sync, Guest reconnect replay, all 5 emotes, Hold hands (decline/accept/holding/Let go), Delete Everything & revoked-link rejection, `0` console errors.
- **Phase 6 Live Multiplayer + Voice (`--voice-mode live`):** **16/16 PASS** (LiveKit mic publish, `avgRttMs: 70/81`, Selfie `631 KB`, test museum deleted).
- **Phase 7 Live Words-on-Walls:** **23/23 PASS** (11 styles, EN+AR RTL, persistent D1 guestbook, XSS check, test museum deleted).
