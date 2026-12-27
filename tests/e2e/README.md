# End-to-End Browser Verification (`tests/e2e`)

This directory contains **reproducible Python Playwright E2E scripts** that verify the full deployed stack across isolated Chromium contexts (Host + Guest):
- `phase6_multiplayer_e2e.py` — dual-context publish, share link, live multiplayer sync, chat, guestbook, voice fallback / live LiveKit voice, Stop Sharing eviction, and Delete Everything.
- `phase7_wall_texts_e2e.py` — Arabic (RTL) & English wall messages, 11 visual styles, 9 occasion templates, 3D walk verification, and refresh persistence.
- `phase8_ai_e2e.py` — live Groq `qwen/qwen3.8-27b` recommendation smoke test, manifest validation, EN+AR rule-based fallback, and zero photo transmission.
- `phase9_themes_avatars_e2e.py` — all 16 themes (including Turkish Palace), Look step & 3D preview modal, stylized avatar customization & reconnect replay, 5 synchronized emotes, and server-authoritative Hold hands.

## Separation from Deterministic CI

| Suite | Command | Runs in GitHub CI? | Requires Live Cloud Services / Credentials? |
|---|---|---|---|
| Deterministic TS unit & integration tests | `pnpm run test` | Yes | **No** (100% offline / in-process) |
| Deterministic Python FastAPI tests | `pytest apps/ai` & `pytest apps/media` | Yes | **No** (100% offline / in-process) |
| Phase 6 live dual-context browser E2E (voice fallback) | `pnpm run test:e2e:phase6` | **No** (manual / pre-release) | Yes — live `museum-web`, `our-museum-api`, `our-museum-realtime` (no LiveKit creds needed) |
| Phase 6 live dual-context browser E2E (with live LiveKit voice) | `python tests/e2e/phase6_multiplayer_e2e.py --voice-mode live` | **No** (supervisor gate) | Yes — requires `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` configured on `our-museum-api` |
| Phase 7 wall texts live E2E | `python tests/e2e/phase7_wall_texts_e2e.py` | **No** (manual / pre-release) | Yes — live `museum-web` & `our-museum-api` |
| Phase 8 AI recommendations live E2E | `python tests/e2e/phase8_ai_e2e.py` | **No** (manual / pre-release) | Yes — live `museum-web` & `our-museum-api` (`GROQ_API_KEY` optional; fallback tested too) |
| Phase 9 themes, avatars & emotes live E2E | `python tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke` | **No** (manual / pre-release) | Yes — live `museum-web`, `our-museum-api`, `our-museum-realtime` |

## One-Time Setup

```bash
pip install -r tests/e2e/requirements.txt
python -m playwright install chromium
```

## Running the Phase 6 Dual-Context E2E Test

Default run against the deployed Hugging Face Static Space (creates a synthetic painting in `tests/e2e/.artifacts/`, tests all 16 multiplayer/security checks, and deletes the temporary museum cleanly at the end):

```bash
pnpm run test:e2e:phase6
```

Targeting a custom staging/local URL or running headed:

```bash
python tests/e2e/phase6_multiplayer_e2e.py --base-url https://aliiis-museum-web.static.hf.space --headed
```

Running opt-in LiveKit voice verification after LiveKit Cloud Build secrets are set on `our-museum-api`:

```bash
python tests/e2e/phase6_multiplayer_e2e.py --voice-mode live
```

## Security & Privacy Notes

- Never pass secrets on the command line or commit `.artifacts/`.
- The test script generates a synthetic geometric JPEG locally and never logs share tokens, owner tokens, or authorization headers.
- `tests/e2e/.artifacts/` is ignored in `.gitignore`.
