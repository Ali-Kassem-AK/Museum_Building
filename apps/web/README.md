---
title: Our Museum Web
emoji: 🏛️
colorFrom: pink
colorTo: purple
sdk: static
---

# Our Museum — Web Client (`apps/web`)

Mobile-first Vite + React + React Three Fiber + Three.js frontend (English & Arabic RTL), deployed as a zero-cost Hugging Face Static Space (`AliiiS/museum-web` → `https://aliiis-museum-web.static.hf.space`).

## Key Modules

- `src/landing/` — Quiet-gallery landing page (`57.8 kB` gzip JS, `0 B` Three.js upfront).
- `src/creator/` — Multi-step Creator Wizard (`#create`): story/AI suggestions, free photo/video counts, 16-theme Look picker + 3D preview, EXIF-stripped uploads, floor-plan arrangement, wall lettering, avatar customizer, and private publish/share controls.
- `src/guest/` — Private share-link guest flow (`#visit/<token>`): waking screen, passcode unlock, gift-box reveal, character picker, and 3D walk entry.
- `src/walk/` — 1P/3P spring-arm camera, capsule-vs-OBB collision (1:1 visual parity), mobile virtual joystick + drag-look, adaptive quality tiers (`low`/`medium`/`high`), and sculpture inspection modal.
- `src/themes/` — 16 declarative JSON theme packs with Blender 5.3 Meshopt WebP GLBs, GPU instancing, room-proximity lazy loading, procedural textures, WebAudio recipes, and architectural walkway/photo-clearance anchor placement (`anchorPlacement.ts`).
- `src/artwork/` — 6 frame styles, pooled spotlights, progressive texture streaming (`BlurHash -> thumb -> 1K`), max-2 global `playsinline` video manager, cinema screen, and Look Closer modal.
- `src/wallText/` — Native Canvas2D EN + AR (RTL) 3D wall lettering across 11 styles + live persistent guestbook.
- `src/avatar/` & `src/multiplayer/` — Stylized male/female avatars (with `f-hijab`), synchronized emotes, server-authoritative Hold hands IK, Durable Object realtime client, LiveKit voice client, and Selfie Together keepsakes.

## Development & Build

```bash
pnpm --filter @our-museum/web dev
pnpm --filter @our-museum/web build
```
