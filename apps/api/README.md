---
title: Our Museum API
emoji: 🏛️
colorFrom: pink
colorTo: indigo
sdk: docker
app_port: 7860
---

# Our Museum — Core API Service (`apps/api`)

Shared Web-Standard domain core (`src/core/`) and Fastify Node reference server powering:

- Museum CRUD, 256-bit owner capability tokens, and 160-bit read-only share links with optional PBKDF2-SHA256 passcode & expiry
- Signed 5-minute upload/download tokens, server-side binary validation & JPEG/PNG/WebP EXIF/GPS stripping, chunked private video streaming (`Range 206`), atomic upload claims, and durable deletion outbox
- Optimistic-concurrency persistent Guestbook endpoints & signed realtime broadcast hooks
- Short-lived HMAC realtime room tickets & LiveKit voice token minting
- Server-side Groq `qwen/qwen3.8-27b` AI recommendations (`POST /api/ai/recommend`) with EN/AR rule-based fallback

In zero-cost production, `apps/api-edge` deploys this exact `src/core/` onto **Cloudflare Workers Free + D1 + Private KV** (`https://our-museum-api.our-museum-realtime-edge.workers.dev`). See `docs/API_PHASE5.md` and `docs/ARCHITECTURE.md`.
