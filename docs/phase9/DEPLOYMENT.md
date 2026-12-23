# Phase 9 — Production Deployment & Rollback Record (`docs/phase9/DEPLOYMENT.md`)

Recorded **before** deploying Phase 9 changes, strictly obeying Section 0.4 and Section 13 ordering (`our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web`).

## Pre-Deploy Baseline Versions (Rollback Targets)

| Service | Live URL | Previous Version / Commit | Rollback Command |
|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f8fded40-b1a1-48bc-b1b2-b4f515914cc0` (2026-12-20T18:43:14Z) | `cd apps/realtime-edge && npx wrangler rollback f8fded40-b1a1-48bc-b1b2-b4f515914cc0 --yes` |
| `our-museum-api` (`apps/api-edge`) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `bba0b7bf-73a0-4726-9ae1-6b879196aaf5` (2026-12-21T11:46:15Z) | `cd apps/api-edge && npx wrangler rollback bba0b7bf-73a0-4726-9ae1-6b879196aaf5 --yes` |
| `AliiiS/museum-web` (HF Static Space) | `https://aliiis-museum-web.static.hf.space` | `c7df3bb5687ff9499eb4860b171b208286607e81` | Clone `https://huggingface.co/spaces/AliiiS/museum-web`, `git revert --no-edit HEAD`, `git push origin main` (no force-push) |

## Phase 9 Deployed Versions

Deployed in prescribed backward-compatible order: `our-museum-realtime` -> `our-museum-api` -> `AliiiS/museum-web`.

| Service | Live URL | Phase 9 Version / Commit | Deployed (UTC) | Health Verification |
|---|---|---|---|---|
| `our-museum-realtime` (`apps/realtime-edge`) | `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` (63.97 KiB gz, 9 ms startup) | 2026-12-23T19:19:19Z | `GET /health` -> `200`, `ok: true`, `ticketAuthConfigured: true` |
| `our-museum-api` (`apps/api-edge`) | `https://our-museum-api.our-museum-realtime-edge.workers.dev` | `4d1805a1-6457-43d7-99bd-6ed1127a45ed` (92.64 KiB gz, 15 ms startup) | 2026-12-23T19:19:31Z | `GET /health` -> `200`, `ok: true`, `aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"`, `voiceConfigured: true` |
| `AliiiS/museum-web` (HF Static Space) | `https://aliiis-museum-web.static.hf.space` | `8b1b60b47e57aebcc39ae4b3973220f211d6f0fb` | 2026-12-23 | `GET /health.json` -> `200`, `ok: true`; `themes/egyptian-temple/preview.webp` -> `200` (15,908 B) |

## Live Post-Deploy Verification Results (2026-12-23)

All four live verification suites passed against production with zero rollbacks and zero orphaned test museums:

- **Phase 9 Dual-Context Live E2E (`tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke`):** **PASS** (`docs/phase9/e2e/phase9_e2e_report.json`)
  - `/health` across Web, API (`aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"`, `voiceConfigured: true`), and Realtime (`ok: true`, `ticketAuthConfigured: true`).
  - 3 live Groq AI theme smoke calls: Egyptian (`source: "ai"`, `qwen/qwen3.8-27b` -> `egyptian-temple`), Japanese (`source: "ai"`, `qwen/qwen3.8-27b` -> `japanese-zen`), Art Deco (`rule-based-v1` -> `art-deco`).
  - API create + immediate delete verified across all **15/15** theme IDs (`15` test museums created and deleted).
  - Creator published `egyptian-temple` with custom male avatar (`m-long-coat`, `#8E2F2F`, `Ali`); isolated mobile Guest customized female `f-hijab` (`#F2EEE6`) + `f-abaya-modern` (`#2F4B6E`, `Nour`), verified identical theme + bidirectional avatar sync + Guest reconnect avatar replay + all 5 emotes (`wave`, `heart`, `happy`, `dance`, `sit`) + Hold hands (decline, accept, holding chip, Let go; live screenshots in `docs/phase9/e2e/phase9-hold-{incoming-phone,active-desktop}.png`) + Delete Everything & revoked-link rejection + all **15/15** live Web 3D theme loads with `0` console errors.
- **Phase 6 Live Multiplayer + Voice Regression (`tests/e2e/phase6_multiplayer_e2e.py --voice-mode live`):** **16/16 PASS** (`avgRttMs: 70/81`, LiveKit live mic publish `252` packets / `28,967 B` received / `energy: 0.7467`, Selfie Together `631 KB` / `0` server uploads, `0` console errors, test museum deleted).
- **Phase 7 Live Words-on-Walls Regression (`tests/e2e/phase7_wall_texts_e2e.py`):** **23/23 PASS** (all 11 styles, EN+AR RTL, live persistent D1 guestbook, XSS plain-text check, moderation, eviction, `20` draw calls, `14.5 MB` heap, test museum deleted).
- **Phase 8 Live AI Regression (`tests/e2e/phase8_ai_e2e.py`):** **PASS** (`ok: true`, `aiModel: "qwen/qwen3.8-27b"`, CORS `403`, photo payload `400`, desktop EN/AR RTL + mobile `390x844` `0 px` overflow, `0` console errors).
