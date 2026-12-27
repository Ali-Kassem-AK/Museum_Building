---
title: Our Museum Realtime
emoji: 💞
colorFrom: pink
colorTo: red
sdk: docker
app_port: 7860
---

# Our Museum — Realtime Multiplayer Service (`apps/realtime`)

Colyseus + Express Node reference server preserved for local/container deployments (see `DECISIONS.md` `D15`, `D28`).

Production zero-cost multiplayer runs on **Cloudflare Workers Free + SQLite-backed Durable Objects** in `apps/realtime-edge` (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`), supporting isolated per-museum rooms, HMAC ticket auth, Protocol v2 delta pose sync, avatar profile sync, synchronized emotes, server-authoritative Hold hands, and live guestbook/revocation broadcasts.
