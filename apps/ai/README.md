---
title: Our Museum AI
emoji: ✨
colorFrom: pink
colorTo: purple
sdk: docker
app_port: 7860
---

# Our Museum — AI Recommender Service (`apps/ai`)

Phase 8 FastAPI reference implementation powered by the official **Groq Python SDK** (`groq`) and pinned by default to **`qwen/qwen3.8-27b`**, sharing the exact same `1.0.0` request/response JSON contract, strict validation, and EN+AR multi-signal rule-based fallback as the production Cloudflare Worker endpoint (`POST /api/ai/recommend` in `apps/api-edge`).

## Endpoints

- `GET /health` — Service health, `aiConfigured`, `aiDisabled`, `aiModel` (`qwen/qwen3.8-27b`), and privacy-safe `aiMetrics`.
- `POST /recommend` — Text-only creator museum recommendations (`photoAnalysisUsed: false`), with automatic rule-based fallback on missing key, timeout, `429`, `5xx`, or invalid output.

## Environment Variables (Server-Side Only)

- `GROQ_API_KEY` — Rotated Groq API key (optional; rule-based fallback runs immediately if unset). Never commit or expose to browsers.
- `GROQ_MODEL` — Defaults to `qwen/qwen3.8-27b`.
- `AI_DISABLED` — Set to `true` or `1` to force rule-based fallback mode.
- `CORS_ORIGINS` — Comma-separated explicit browser origin allow-list.

## Local Development & Tests

```bash
pip install -r apps/ai/requirements.txt
pytest apps/ai/test_ai.py -v
uvicorn app:app --app-dir apps/ai --host 0.0.0.0 --port 7860
```
