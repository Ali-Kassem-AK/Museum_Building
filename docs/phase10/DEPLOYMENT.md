# Phase 10 — Production Deployment & Rollback Record (`docs/phase10/DEPLOYMENT.md`)

Recorded **before** deploying Phase 10 changes (Section 12). Zero Cloudflare Worker files (`apps/api-edge`, `apps/realtime-edge`) changed in Phase 10, so only `AliiiS/museum-web` (Hugging Face Static Space) was deployed.

## 1. Pre-Deploy Baseline Versions & Rollback Commands

| Service | Live URL | Pre-Phase 10 Live Version / Commit | Rollback Command |
|---|---|---|---|
| `AliiiS/museum-web` (HF Static Space) | `https://aliiis-museum-web.static.hf.space` | `180c83fac59cddea8d9f7c9ec2a89f929ee161c8` | Clone `https://huggingface.co/spaces/AliiiS/museum-web`, `git revert --no-edit HEAD`, `git push origin main` (no force-push), or rebuild `a0871a1e022d956eebae8dc57b1d743fee5ce72a` with `VITE_API_URL` + `VITE_REALTIME_URL` and `hf upload AliiiS/museum-web .stage-web . --repo-type space` |
| `our-museum-api` (`apps/api-edge`, unchanged) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `0abe663a-8304-4d8b-98bd-a433fda94c7b` | `cd apps/api-edge && npx wrangler rollback 0abe663a-8304-4d8b-98bd-a433fda94c7b --yes` |
| `our-museum-realtime` (`apps/realtime-edge`, unchanged) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` | `cd apps/realtime-edge && npx wrangler rollback f2b2afce-c171-4b4b-873d-dfce49c60e00 --yes` |

## 2. Phase 10 Deployed Versions

| Service | Live URL | Deployed Version / Commit | Notes |
|---|---|---|---|
| `AliiiS/museum-web` (HF Static Space) | `https://aliiis-museum-web.static.hf.space` | `b101c2df73c1233b0fce5517cee8a67a41029428` (`https://huggingface.co/spaces/AliiiS/museum-web/commit/b101c2df73c1233b0fce5517cee8a67a41029428`) | Built with `VITE_API_URL` & `VITE_REALTIME_URL`; staged via `scripts/stage-static-web.mjs`; bundle `index-CxWmXVB1.js` |
| `our-museum-api` | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `0abe663a-8304-4d8b-98bd-a433fda94c7b` | Unchanged in Phase 10; `/health` verified (`qwen/qwen3.8-27b`, `voiceConfigured: true`) |
| `our-museum-realtime` | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` | Unchanged in Phase 10; `/health` verified |

## 3. Post-Deploy Live Production Verification (2026-12-27)

All 5 live E2E suites passed against `https://aliiis-museum-web.static.hf.space` + live Cloudflare Workers, with clean deletion of all created test museums and zero token leaks or unexpected console errors:

1. **Phase 10 Live E2E (`python tests/e2e/phase10_ux_polish_e2e.py`):** **6/6 PASS** — EN & AR Landing, Creator first-visit Hint + `Hide all guides`, `GuideSheet` + default-OFF Feedback prefs, real cloud publish + `InvitationSeal` + Share link (`#visit/<token>` only, zero token in `om.guide.v1`/logs), isolated Guest context (shared `InvitationSeal`, AR RTL with LTR `"O"`, character, portrait & landscape Walk, Walk Menu Feedback & Guide), clean `Delete Everything`, `0` token leaks, `0` console errors.
2. **Phase 9 Live E2E (`python tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke`):** **10/10 PASS** — `/health` (`qwen/qwen3.8-27b`), 3 live Groq smoke calls (incl. `ottoman-turkish-palace`), all 16 themes API create+delete, Egyptian Temple publish + Guest hijab avatar sync, reconnect avatar replay, all 5 emotes, Hold hands full cycle, all 16 themes live web load, 17/17 test museums cleaned, `0` console errors.
3. **Phase 8 Live E2E (`python tests/e2e/phase8_ai_e2e.py`):** **PASS** — EN (`3.85 s`) & AR (`3.18 s`) live Groq `qwen/qwen3.8-27b`, forced fallback, CORS `403`, photo reject `400`, accept/tweak/ignore/undo/redo, photo consent opt-in & withdraw, mobile `390x844` `0 px` overflow, `0` console errors.
4. **Phase 7 Live E2E (`python tests/e2e/phase7_wall_texts_e2e.py`):** **23/23 PASS** — 9 occasions, bilingual welcome/final walls, live guestbook sync, refresh persistence, XSS safety, disable/enable, owner delete sync, stop sharing eviction, clean D1 deletion.
5. **Phase 6 Live E2E (`python tests/e2e/phase6_multiplayer_e2e.py --voice-mode live`):** **16/16 PASS** — 2-player connect (`male` + `female`), bidirectional movement, view sync, bilingual+emoji chat, emotes & hearts, Follow-Me, Point-at-Artwork, Selfie Together (`128,075 B`, `0` server uploads), **LIVE LiveKit voice** (`outPkts=313`, `inBytes=34,451`, `playing=1`, `energy=0.8212`), reconnect (`130 ms` / `166 ms` RTT), Stop Sharing live eviction, Delete Everything, `0` unexpected console errors.
