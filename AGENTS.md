# AGENTS.md — "Our Museum"

You are the coding agent for **Our Museum**: a mobile-first 3D web app where one person builds a museum out of a loved one's pictures (and videos), then shares a link so the two of them can walk through it together online, from two phones, each with their own character (he is male, she is female), with first-person and third-person views, voice chat, and words written on the walls.

The human is the **supervisor**. You propose, they approve. Read this file at the start of EVERY session, then read `TASKS.md` and `DECISIONS.md`.

---

## 1. How we work (non-negotiable)

1. **Plan before code.** At the start of each phase, write a short plan (max 1 page): goal, files you will touch, risks, how you will test. Wait for approval.
2. **One phase at a time.** Never start the next phase until every "Done when" check in `TASKS.md` passes and the supervisor says so.
3. **Small vertical slices.** Prefer a thin working feature over a big half-working one. No big-bang rewrites.
4. **Always deployable.** `main` must always build, run, and open on a phone.
5. **Measure, don't guess.** For anything about performance, latency, or memory, report real numbers from a real phone, not "it should be fine".
6. **Be honest.** If something doesn't work, can't be verified, or you are unsure, say so plainly. Never claim a check passed if you didn't run it.
7. **Verify external facts.** Hugging Face Spaces limits, LiveKit pricing, library APIs, and browser behavior change. Check current docs before relying on memory, and write what you found in `DECISIONS.md`.
8. **Update memory files every session.** At the end of each session update `TASKS.md` (tick items, add new ones) and `DECISIONS.md` (new decisions and why). Chat context is lost; these files are the memory.
9. **Ask when blocked.** If a requirement is ambiguous, ask ONE clear question instead of guessing on something expensive to undo.
10. **No scope creep.** Ideas go into the "Parking lot" in `TASKS.md`, not into the code.

---

## 2. Product summary

- **Creator (supervisor's persona):** builds the museum in a friendly wizard, uploads pictures/videos, arranges them, writes on walls, previews, then sends a link.
- **Guest (her):** opens the link, sees a gift-box reveal, picks her character, enters, and walks around together with the creator, talking by voice.
- **Both** appear as separate characters (male / female, customizable), can switch first-person / third-person, use emotes, chat, take selfies together.

### Key requirements
- 3D, first-person AND third-person, smooth toggle.
- Works on phones (iOS Safari, Android Chrome) and desktop. Mobile is the primary target.
- Online for two people far apart, each on their own device and network.
- Museum is full of framed artworks = the user's uploaded pictures; user can insert, remove, and arrange them before sharing.
- **Museum size and layout are generated automatically from the numbers the user types.** The user types the number of pictures freely (no preset buckets), and chooses yes/no for videos (and types how many). Never force the user to pick from fixed choices for these.
- MANY visual themes/styles (classic, modern, cultural, dreamy, occasion). Themes are data packs, not code.
- Friendly, cute, non-technical UI. No jargon, no raw error text.
- Users can write words/letters/messages on walls in beautiful styles (birthday, Christmas, Valentine, anniversary, custom). Arabic and English (RTL supported).
- AI assistant: the very first wizard question is free text about the museum's topic/occasion; AI returns suggestions (themes, palette, wall quotes, room names, ordering). AI must never be required for the app to work.
- Backend is spread across multiple Hugging Face Spaces that combine into one system.

---

## 3. Tech stack (locked unless supervisor approves a change)

| Area | Choice |
|---|---|
| Language | TypeScript everywhere (Python only inside the AI/media reference services) |
| Client | Vite + React + React Three Fiber + drei, Zustand, Tailwind, Framer Motion (served via Cloudflare Workers Static Assets inside `our-museum-api`) |
| Text on walls | Canvas2D native HarfBuzz/CoreText/DirectWrite textures + 3D accents (Arabic shaping + RTL) |
| Realtime | Cloudflare Workers Free + SQLite Durable Objects (`apps/realtime-edge`), max 2 players/room (Colyseus `apps/realtime` preserved as local reference) |
| Voice / video call | LiveKit Cloud Free Build (audio-only WebRTC, minted server-side) |
| API & Auth | Cloudflare Workers Free (`apps/api-edge`) + Better Auth (Google & GitHub OAuth only) + D1 (`apps/api` Fastify preserved as local reference) |
| AI service | Groq `qwen/qwen3.8-27b` via `apps/api-edge` + deterministic EN/AR rule-based fallback (`apps/ai` FastAPI reference) |
| Media service | Browser resize/compression/BlurHash + server-side binary EXIF/GPS stripping (`mediaSanitizer.ts`; `apps/media` FastAPI parity) |
| Storage | Private Hugging Face Storage Bucket `AliiiS/our-museum-media` via server-side AWS SigV4 (never store user media on Space disks or in git) |
| Database | Cloudflare D1 SQLite (`our-museum-db`, additive migrations `0001`, `0002`) |
| Models/assets | glTF/GLB, Meshopt + WebP; original Blender 5.3 or CC0 assets only (`docs/CREDITS.md`) |
| i18n | English + Arabic from day one |
| Tests | Vitest (unit/integration), Playwright (e2e), real-device checklist |

Avoid hard dependencies on services that may disappear (e.g. Ready Player Me). Use original/CC0 characters.

---

## 4. Repo layout

```
/apps
  /web            # client (Vite + R3F)  -> HF Space: museum-web
  /realtime       # Colyseus server       -> HF Space: museum-realtime
  /api            # Fastify API           -> HF Space: museum-api
  /ai             # FastAPI recommender   -> HF Space: museum-ai
  /media          # FastAPI media tools   -> HF Space: museum-media
  /assetlab       # dev-time asset gen    -> HF Space: museum-assetlab (optional)
/packages
  /shared         # types, zod schemas, museum.schema.json, constants
  /layout         # generateLayout() pure function + tests
  /themes         # theme packs (JSON + asset manifests)
  /ui             # shared UI components + design tokens
/docs             # SPEC.md, ARCHITECTURE.md, API.md
AGENTS.md  TASKS.md  DECISIONS.md
```

Each `/apps/*` folder is deployed to its own Hugging Face Space (Spaces are git repos) via a GitHub Action. Every service exposes `GET /health`.

---

## 5. Hugging Face Spaces rules

- One job per Space. Do NOT split the realtime server across Spaces.
- All services share types from `/packages/shared`. A change to the contract requires updating the schema AND all consumers in the same PR.
- Service-to-service calls use short-lived signed JWTs. CORS is explicit allow-list, never `*` in production.
- Secrets live in Space Secrets, never in the repo.
- Docker Spaces must listen on the port declared in the Space README (default 7860).
- Free Spaces sleep after inactivity. The app must (a) ping `/health` of all services on load, (b) show a cute "Opening the museum doors…" screen while waking, (c) retry with backoff.
- Give users the direct `*.hf.space` URL (or a short link redirecting to it), not the huggingface.co page. Iframes can block microphone permissions.
- Verify current HF limits (sleep time, storage, hardware, WebSocket support) in official docs before each infra decision and record in `DECISIONS.md`.

---

## 6. Performance budgets (enforced in CI where possible)

- First load: under 8 MB transferred; interactive in under 6 s on 4G mid-range phone.
- 30+ FPS on a mid-range Android (the "test phone" named in `DECISIONS.md`); 60 FPS on desktop.
- Under 150 draw calls per frame; use instancing, merged geometry, texture atlases.
- Texture memory budget on phones: keep GPU texture memory under ~256 MB (tier-bounded artwork caps: 24 MB low / 64 MB medium / 128 MB high). Stream screen-space aware: BlurHash -> thumbnail (<=512 px) -> high-res wall (up to 2048 px on med/high, 1024 px on low) -> private master (<=4096 px) on Look Closer -> unload when far.
- Max 2 videos playing at once. Videos start muted; unmute needs a user tap (iOS rule). Use `playsinline`.
- Adaptive quality: auto-lower pixel ratio, shadows, and effects when FPS drops.
- Realtime: send position ~10–15 Hz, interpolate on the receiver. Target round-trip under 250 ms on mobile data.
- Soft cap on items (e.g. 500) with a friendly message.

---

## 7. UI / UX rules (updated per supervisor-authorized quiet-gallery redesign, D32)

- **Concept ("A quiet private gallery"):** Warm paper neutrals (`#F7F4EE`, `#FFFFFF`, `#EFEAE2`), near-black ink (`#1D1B19`), hairline dividers (`#E2DCD2`), single oxblood accent (`#8E2F2F`) reserved for primary CTAs, links, focus rings, selected states, and progress fills. Chrome is light-theme only; dark translucent surfaces exist for the in-museum HUD, and the Shared Music panel (`--mu-*` tokens, `D45`) is always dark in both Library and Player modes.
- **Tone & copy:** Warm, short, adult, direct sentences (max 22 words), sentence case, verb buttons, zero mascot, zero emoji in app chrome or app-generated defaults (user-authored emoji preserved in wall texts, guestbook, chat, and captions), zero exclamation marks, zero hype words ("magic", "AI-powered", "smart", "instant", "amazing", "let's"). Never show stack traces, status codes, or technical words to the user.
- **Typography & shape:** Self-hosted OFL fonts — Fraunces + Inter (English) and Amiri + IBM Plex Sans Arabic (Arabic, Western digits `0-9`, Arabic punctuation `، ؛ ؟`). Tight radii (`6px` controls, `10px` cards/sheets/dialogs; circular only for avatars and joystick), zero pill buttons, zero gradients (except the 96px top HUD scrim), zero shadows on page cards. Signature museum placard (`Placard`) and archival mat frame (`MatFrame`) system.
- **Mobile-first & accessibility:** Design phone-first (`min-width` CSS, logical properties only, `100dvh`/`100svh`, safe areas, `>= 44px` targets, `48px` primary CTA in thumb zone, sheets for secondary content, `prefers-reduced-motion`, `forced-colors: active`, WCAG AA verified by `scripts/check-contrast.mjs`, axe-core verified, RTL mirrored).
- All user-visible strings go through `packages/ui/src/i18n/{en,ar}.json`. No hardcoded text or inline color/spacing/type styles in components.
- Every empty state, loading state, and error state has a designed, quiet, helpful version.

---

## 8. Data and architecture rules

- **Data-driven everything.** Themes, text styles, layouts, emotes, and occasion templates are JSON + assets. Adding a theme must not need code changes.
- **Deterministic generator.** `generateLayout(inputs, seed)` is a pure function in `/packages/layout`. Same inputs + seed = identical output. The result is stored once and loaded by both phones, so both see identical geometry.
- **Server-authoritative realtime** for room membership and state; clients predict their own movement and interpolate others.
- **Museum schema** (`museum.schema.json`) is the single contract: meta, theme, layout (rooms, walls, colliders, slots, spawn points), artworks, wall texts, audio notes. Validate with zod on every boundary.
- **Collisions:** simple capsule-vs-AABB/segment from generator-produced colliders. No heavy physics engine.
- Keep React render loop light: never store per-frame data in React state; use refs / Zustand transient updates.
- Dispose of textures, geometries, and materials when unloading. Memory must stay flat when walking the whole museum.

---

## 9. Privacy and security (these are private personal photos)

- Strip EXIF/GPS from every image on upload (client-side before upload AND verified server-side).
- Media served only via short-lived signed URLs. Bucket is private.
- Share links use unguessable tokens (>= 128 bits). Optional passcode, optional expiry, "stop sharing" and "delete everything" buttons that really delete.
- Add `X-Robots-Tag: noindex` and robots rules; never expose museums in sitemaps.
- Rate-limit uploads, link creation, and AI calls. Validate file type/size/dimensions server-side. Reject non-image/video payloads.
- Realtime server validates the token on connect and caps room size at 2 (plus reconnect of same identity).
- **Do not send photos to any AI model** unless the creator explicitly opts in on a clear, friendly consent screen. Default AI input is text only.
- No analytics that identify people or capture photo content. Privacy-friendly analytics only.
- Never commit secrets. Never log tokens or signed URLs.

---

## 10. AI recommender rules

- First wizard question (free text): "Tell me about this museum. Who is it for, and what's the occasion?"
- Service returns **validated JSON** (theme top-3 with reasons, palette, fonts, music mood, room names, wall quotes, welcome message, ordering strategy, optional captions).
- Timeouts (e.g. 8 s) and a **rule-based fallback** (keyword -> theme mapping and canned templates) so the app never depends on AI being up.
- Suggestions appear as cards the user can accept, tweak, or ignore. AI never changes the museum without the user's tap.
- Respect the user's language (Arabic or English) in outputs.

---

## 11. Definition of Done (for every task)

- [ ] Works on a real phone (iOS + Android) on mobile data, not just desktop
- [ ] Meets performance budgets (numbers recorded in the PR)
- [ ] English + Arabic (RTL) checked
- [ ] Friendly loading / empty / error states exist
- [ ] Unit tests for logic; e2e test for the user flow where applicable
- [ ] No secrets, no console errors, lint + typecheck pass
- [ ] `TASKS.md` and `DECISIONS.md` updated
- [ ] Short demo notes for the supervisor: what changed, how to try it, known issues

---

## 12. Session routine

**Start:** read AGENTS.md -> TASKS.md -> DECISIONS.md. Restate the current phase and next 3 tasks in 3 lines.
**During:** commit small, with clear messages. Run tests often.
**End:** write a "Session report" (below), update TASKS.md and DECISIONS.md.

```
## Session report — <date>
Done: ...
Measured: ... (FPS, load size, latency, memory, device)
Broken / risky: ...
Needs supervisor decision: ...
Next: ...
```

---

## 13. Things you must NOT do

- Don't start a later phase early "to save time".
- Don't hardcode themes, strings, or layouts.
- Don't store user media on Space disks or in git.
- Don't add heavy libraries (physics engines, huge UI kits) without approval; check bundle impact first.
- Don't use copyrighted assets, brand characters, or lyrics/artworks without a license. Use original or CC0/CC-BY with attribution recorded in `docs/CREDITS.md`.
- Don't invent facts about third-party services; check docs.
- Don't leave TODOs hidden in code; put them in `TASKS.md`.
