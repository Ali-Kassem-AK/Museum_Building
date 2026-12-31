# Our Museum

**A quiet, private, mobile-first 3D museum built out of photos and videos of someone you love — then walked through together online from two phones.**

- **Live App (Cloudflare Workers + Static Assets):** https://our-museum-api.our-museum-realtime-edge.workers.dev/
- **Legacy Redirect (Hugging Face Static Space):** https://aliiis-museum-web.static.hf.space/ (redirects to the Cloudflare Workers URL; displays a retired-link notice for legacy `#visit` links)
- **Privacy Notice:** https://our-museum-api.our-museum-realtime-edge.workers.dev/privacy
- **Languages:** English & Arabic (`RTL` supported throughout UI and 3D wall lettering)
- **Hosting Cost:** \$0/month (Cloudflare Workers Free + Static Assets + D1 + Durable Objects + Private Hugging Face Storage Bucket + LiveKit Cloud Free Build + Groq Free Tier)

---

## Features

- **Accounts, Ownership & Sharing:** Google and GitHub OAuth sign-in via Better Auth + Cloudflare D1 (no passwords, zero stored OAuth tokens, explicit-only provider linking, strict `404` multi-user isolation, `/museums` dashboard, `/shared` view, `/settings` profile/sessions/account deletion, single-use 7-day `/invite#<token>` invitations, up to 5 view-only `/visit#<token>` links with immediate realtime revocation, and public `/privacy`).
- **Creator Wizard (`/create`):** Free-text occasion & story prompt with optional AI suggestions (Groq `qwen/qwen3.8-27b` + deterministic EN/AR rule-based fallback; photos are never sent to AI), free photo & video counts, client-side + server-side image EXIF/GPS stripping, drag/tap slot arrangement, per-photo frame styles/captions/voice notes, 3D wall messages in 11 styles, live 3D preview, and editing existing museums.
- **16 Original 3D Gallery Themes:** Classic (`grand-gallery`, `greek-roman-marble`, `renaissance-palazzo`, `gothic-cathedral`), Modern (`white-cube`, `industrial-loft`, `art-deco`, `scandinavian-cozy`), Cultural (`egyptian-temple`, `islamic-geometric-courtyard`, `japanese-zen`, `moroccan-riad`, `ottoman-turkish-palace`), and Dreamy (`cherry-blossom-garden`, `starry-night`, `cozy-cottage`) — data-driven JSON packs with Blender 5.3 Cycles-baked Meshopt WebP GLBs, procedural textures, and WebAudio soundscapes.
- **Photo-First Museum Layout:** Deterministic single-level generator (`@our-museum/layout`) + architectural anchor placement keeping continuous `~2.0 m` walkways, `2.0 m` clear viewing space in front of every framed photo, wall-flush ornaments, curated entry vistas facing ahead of spawn, and 1:1 visual-to-collider accuracy.
- **Walk Together Online (`/museums/:id` & `/visit#<token>`):** Gift-box reveal, customizable male & female stylized avatars (including `f-hijab`), smooth first-person & third-person camera toggle, realtime multiplayer sync over Cloudflare Durable Objects, LiveKit WebRTC voice chat (with graceful text-chat fallback), synchronized emotes (`wave`, `heart`, `happy`, `dance`, `sit`), server-authoritative **Hold hands**, persistent guestbook wall, and **Selfie Together** local keepsakes.
- **Shared Music in the Museum:** Owner-managed song library (MP3/M4A/AAC up to 30 MB/song, 50 songs/museum, SHA-256 duplicate check, 6 s delete + Undo, unsaved IndexedDB drafts uploading under the single publish bar), private HF bucket `Range 206` streaming (`om_share_media` 1 h `HttpOnly; SameSite=Lax` cookie re-checking share links on every request), server-authoritative Durable Object playback sync (shared queue, server-side shuffle, repeat, drift correction `> 1.5 s`, visitor `"Pause for me"` / `"Rejoin"`), theme ambient pause keeping footsteps, voice ducking (`30%`), Media Session API, and always-dark `--mu-*` Music panel in EN & AR RTL (`D45`).
- **Mobile-First Performance:** Unified `low`/`medium`/`high` quality tiers, GPU instancing for repeated architecture/GLBs, room-proximity lazy loading, progressive artwork texture streaming (`BlurHash -> thumb -> 2K wall -> 4K master`), max 2 concurrent `playsinline` videos, single compact upload progress panel (zero exposed storage capacity), and `64.4 kB` gzip Landing JS (`0 B` Three.js upfront).

---

## Repository Layout

```text
apps/
  web/            Vite + React + React Three Fiber client (served by Cloudflare Workers Static Assets via apps/api-edge)
  api-edge/       Production Cloudflare Workers + Static Assets + Better Auth + D1 + Private HF Storage Bucket API
  realtime-edge/  Production Cloudflare Workers + SQLite Durable Objects realtime rooms
  api/            Shared core (src/core/) + Fastify Node reference server
  realtime/       Colyseus Node reference server
  ai/             FastAPI + Groq Python SDK reference recommender
  media/          FastAPI + Pillow media sanitization parity service
packages/
  shared/         Single contract: JSON Schemas, Zod validators, avatar/wall-text/AI/realtime types, theme manifest
  layout/         Pure deterministic generateLayout() engine + property/reachability tests
  ui/             Quiet-gallery design tokens, primitives, EN + AR (RTL) i18n
docs/             Architecture, spec, design system, themes & avatars, credits, phase guides & deployment log
tools/blender/    Reproducible Blender 5.3 Python builders for hero renders, all 16 themes, and avatars
tests/e2e/        Live dual-context Playwright E2E suites (Phases 6–9)
```

---

## Quick Start

Requires **Node.js `>= 20`** and **pnpm**.

```bash
pnpm install
pnpm run build:packages
pnpm run dev:web
```

### Common Commands

```bash
pnpm run validate          # Schemas, all 16 theme packs, WCAG AA contrast, zero inline styles
pnpm run verify:richness   # Theme geometry/material/download budgets across all 16 maps
pnpm run typecheck         # TypeScript strict check across all workspaces
pnpm run lint              # ESLint
pnpm run test              # Vitest across all packages and apps
pnpm run build             # Production build
pnpm run check:budgets     # Mobile bundle & first-load budget check
pnpm run test:stability    # 360° & walk-through vanishing stability check
```

---

## Documentation Index

- [AGENTS.md](./AGENTS.md) — Engineering workflow, budgets, privacy rules, and tech stack
- [TASKS.md](./TASKS.md) — Phase roadmap, checklist, and session reports
- [DECISIONS.md](./DECISIONS.md) — Architecture and product decision log (`D1`–`D45`)
- [docs/SHARED_MUSIC.md](./docs/SHARED_MUSIC.md) — Shared Music in the Museum architecture, permissions, `0002` migration, `om_share_media` cookie, sync, rollback & phone checklist
- [docs/AUTH_ACCOUNTS_SHARING.md](./docs/AUTH_ACCOUNTS_SHARING.md) — Accounts, Better Auth + D1, OAuth setup, access rules, sharing, privacy, CPU measurements & deployment/rollback
- [docs/phase11/FINAL_REPORT.md](./docs/phase11/FINAL_REPORT.md) — Phase 11 Hardening report (performance, loading, security, backup/restore, Delete Everything, soak & manual phone guide)
- [docs/SPEC.md](./docs/SPEC.md) — Product specification
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Active zero-cost system topology, quotas, and security model
- [docs/DESIGN_SYSTEM.md](./docs/DESIGN_SYSTEM.md) — "A Quiet Private Gallery" UI system & tokens
- [docs/THEMES_AND_AVATARS.md](./docs/THEMES_AND_AVATARS.md) — 16 theme packs, avatars, emotes, and Hold hands protocol
- [docs/CREATOR_WIZARD.md](./docs/CREATOR_WIZARD.md) — Creator editor & local storage seam
- [docs/API_PHASE5.md](./docs/API_PHASE5.md) — Private museum API, signed uploads/downloads, and share tokens
- [docs/PHASE6_MULTIPLAYER_VOICE.md](./docs/PHASE6_MULTIPLAYER_VOICE.md) — Realtime sync & LiveKit voice architecture
- [docs/PHASE7_WALL_TEXTS.md](./docs/PHASE7_WALL_TEXTS.md) — 3D wall typography (EN + AR RTL) & persistent guestbook
- [docs/PHASE8_AI_RECOMMENDATIONS.md](./docs/PHASE8_AI_RECOMMENDATIONS.md) — Groq `qwen/qwen3.8-27b` recommendations & photo privacy boundary
- [docs/phase9/DEPLOYMENT.md](./docs/phase9/DEPLOYMENT.md) — Live deployed versions, health checks, and rollback commands
- [docs/CREDITS.md](./docs/CREDITS.md) — Fonts, icons, CC0 plates, and original Blender 3D asset attributions
