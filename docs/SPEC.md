# Our Museum — Product Specification (v0.10)

## 1. Purpose
**Our Museum** is a mobile-first 3D web app where one person (the **creator**) turns personal pictures and videos into a themed 3D museum, writes messages on its walls, and sends a private link so two people far apart can walk through it together on their phones with separate avatars (male/female), first- and third-person views, and voice chat.

## 2. Core User Flows
1. **Creator flow (wizard):**
   - Answers one free-text question about who the museum is for and the occasion (AI returns optional suggestion cards with rule-based fallback).
   - Types the exact number of pictures freely (no preset buckets) and chooses yes/no for videos (+ exact count if yes).
   - Picks a visual theme pack, uploads photos/videos (EXIF/GPS stripped client-side before upload), arranges artworks on generated wall slots, adds wall messages in English and/or Arabic (RTL), previews in 3D, and creates a private share link.
2. **Guest flow:**
   - Opens the direct `*.hf.space` link, sees a friendly waking screen if Spaces are asleep, unwraps a gift-box reveal, picks her avatar, and walks through the museum alongside the creator with voice chat, emotes, and guestbook notes.

## 3. Non-Negotiable Requirements
- **Mobile-first 3D:** 30+ FPS on a mid-range phone, first load < 8 MB, < 150 draw calls, GPU texture memory < 256 MB, max 2 concurrent videos (`playsinline`, muted until user tap).
- **Deterministic layout:** `generateLayout(inputs, seed)` runs once, stores the output in the museum document, and both phones load identical geometry.
- **Data-driven themes & avatars:** Adding a theme requires only a theme JSON pack + licensed/CC0 assets under `apps/web/src/themes/packs/<id>/`, no code changes. Phase 9 ships 16 validated themes (including Theme 16 `ottoman-turkish-palace` / Turkish Palace / القصر التركي) across Classic, Modern, Cultural, and Dreamy categories with Cycles-baked meshopt GLB packs, engine-captured previews, live 3D preview switching, procedural textures & WebAudio recipes, customizable stylized male & female avatars (8 skin tones, 8 hair colors, 10 outfit colors, 5 male hair styles, 5 female hair styles + `f-hijab`, 5 male + 5 female outfits, 6 presets per base), synchronized body emotes (`wave`, `heart`, `happy`, `dance`, `sit`), and server-authoritative Hold hands (see `docs/THEMES_AND_AVATARS.md`).
- **English + Arabic (RTL):** Every user-visible string lives in i18n files; wall text supports genuine connected Arabic shaping, RTL/BiDi, mixed AR+EN, diacritics, and color emoji across 11 data-driven visual styles and 9 occasion templates (see `docs/PHASE7_WALL_TEXTS.md`).
- **Privacy:** Private bucket, EXIF/GPS stripped, short-lived signed URLs, unguessable >= 128-bit share tokens, `X-Robots-Tag: noindex`, explicit default-OFF consent boundary for any future photo-based AI (`photoAiConsent: false`, ordinary text recommendations via Groq `qwen/qwen3.8-27b` + rule-based fallback never transmit photos — see `docs/PHASE8_AI_RECOMMENDATIONS.md`).
- **Quiet, non-technical UX (D32 + Phase 10):** Warm paper neutrals, self-hosted Fraunces/Inter & Amiri/IBM Plex Sans Arabic, `>= 44 px` touch targets (`48 px` primary), visual onboarding (`Hint`, `GuideSheet`, recaptured EN/AR Landing "How it works" frames, `om.guide.v1`), optional default-OFF procedural UI sounds & haptics (`om.feedback.v1`), shared `InvitationSeal` + direct-gesture native Web Share, canonical empty/loading/error/10s-slow-wait states with zero raw codes, and WCAG 2.2 AA compliance (see `docs/phase10/FINAL_REPORT.md`).

## 4. Phased Delivery & Zero-Cost Hosting Note
Delivery follows [TASKS.md](../TASKS.md) strictly one phase at a time. To keep the entire platform strictly \$0/month with no credit card, the frontend runs on a free Hugging Face Static Space (`AliiiS/museum-web`), the Museum API + private media + ticket/voice minting + Phase 8 Groq AI recommendations (`POST /api/ai/recommend`, `qwen/qwen3.8-27b` + EN/AR rule-based fallback) run on **Cloudflare Workers Free + D1 + Private KV** (`apps/api-edge`), production multiplayer runs on **Cloudflare Workers Free + SQLite-backed Durable Objects** (`apps/realtime-edge`, with `apps/realtime` Colyseus preserved as a local reference per `D28`), and voice chat targets the **LiveKit Cloud Free Build plan** with graceful text-chat fallback when voice is unavailable.
