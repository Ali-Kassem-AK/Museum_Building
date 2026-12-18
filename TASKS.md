# TASKS.md

Legend: [ ] todo  [~] in progress  [x] done  [!] blocked
**Current phase: 0**   (agent: update this line each session)

---

## Phase 0 — Foundations + risk spikes
- [x] Monorepo (pnpm workspaces), TypeScript config, ESLint, Prettier, Vitest
- [x] CI: lint, typecheck, test, build; deploy-per-Space GitHub Action (`deploy-spaces.yml`, currently `workflow_dispatch` until hosting/HF_TOKEN is ready)
- [x] Create the Space skeletons (web, realtime, api, ai, media) each with `/health` (code + Dockerfiles ready; HF Docker Space creation blocked on HF 402 PRO requirement)
- [x] `docs/SPEC.md`, `docs/ARCHITECTURE.md`, `packages/shared/schemas/museum.schema.json` & `theme.schema.json` + zod types
- [x] Design tokens (colors, fonts, radius, shadows, spacing) in `/packages/ui`
- [x] i18n scaffolding (en, ar, RTL switch)
- [~] **Spike A:** one room, 20 textured picture frames, 30+ FPS on a real mid-range phone (built & verified locally; awaiting deploy + real-phone measurement)
- [~] **Spike B:** two browsers (different networks) moving in a shared room through a Node WS server on a HF Docker Space (built & verified locally with 2-client Colyseus integration test; awaiting deploy + real-phone measurement)
- [~] Fill in the "Phase 0 verify" list in DECISIONS.md (external docs verified & logged; awaiting test phone models, partner city, and real-phone spike numbers)
- **Done when:** both spikes pass on real phones, numbers are recorded, supervisor approves. If a spike fails, propose a plan change.

## Phase 1 — Walking around (single player)
- [ ] First-person camera + third-person spring-arm camera (no wall clipping), smooth toggle
- [ ] Desktop: WASD + mouse look; Mobile: virtual joystick + drag-look (+ optional gyro)
- [ ] Capsule vs wall collision from collider data
- [ ] Placeholder male + female characters with idle/walk/run
- [ ] Footsteps + soft ambient sound (mutable)
- **Done when:** walk a test room on phone in both views, 30+ FPS, no wall clipping.

## Phase 2 — Smart museum generator
- [ ] `generateLayout(inputs, seed)` pure function in `/packages/layout`
- [ ] Inputs: photoCount (free number), videosEnabled (bool), videoCount (free number), textWallCount (auto ~10%, adjustable), themeId, seed
- [ ] Size tiers: 1–8 cozy room; 9–25 small gallery; 26–80 multi-room + hall; 81–200 wings + 2nd floor; 200+ campus + streaming
- [ ] Layout shapes: corridor, loop, hub-and-spoke, grid, spiral, rotunda+wings (theme-driven preference)
- [ ] Always: lobby with welcome wall, main hall for favorite picture, cinema room if videos, benches/rest nooks
- [ ] Output: walls, floors, doors, colliders, slots (with wall normal + width), spawn points, minimap data
- [ ] ~2.4 m wall per artwork; salon (double-row) option for dense collections
- [ ] Reachability check (every room reachable, max walking distance cap)
- [ ] Soft cap + friendly message
- [ ] Property tests: no overlaps, all reachable, deterministic per seed, slots >= items
- [ ] Debug top-down viewer (dev-only)
- **Done when:** 3, 25, 80, 250 photos each generate valid, sensible museums; same seed = same output.

## Phase 3 — Artwork system
- [ ] Auto-fit frames for portrait/landscape/square, eye-level hanging, spotlight per piece
- [ ] Frame styles as data (gold, wood, thin modern, floral, polaroid, none)
- [ ] Texture streaming: BlurHash -> thumb -> 1K near -> unload far; KTX2 where possible
- [ ] Video: poster until near, then play; max 2 concurrent; iOS-safe (playsinline, muted, tap-to-unmute)
- [ ] Cinema room screen
- [ ] "Look closer" tap/click interaction showing caption
- **Done when:** 100 photos + 5 videos run on test phone; memory flat after walking the whole museum; no crashes on iOS.

## Phase 4 — Creator editor (wizard)
- [ ] Wizard shell, one question per screen, mascot guide
- [ ] Step: purpose (free text), counts (type numbers; yes/no videos)
- [ ] Upload from phone gallery; client-side compression, EXIF/GPS strip, thumbnails, progress hearts
- [ ] Arrange mode: top-down floor plan, drag pictures between wall slots, swap, remove
- [ ] Auto-arrange: by date, by color, story order, shuffle
- [ ] Per-picture: frame style, caption, optional voice note
- [ ] Undo/redo, autosave draft, resume later
- [ ] "Walk it in 3D" preview
- **Done when:** a non-technical person builds a 20-photo museum in under 5 minutes unaided (test with a real person).

## Phase 5 — Backend + share link
- [ ] API: create/save/load museum, signed upload URLs, delete
- [ ] Media service: thumbnails, compression, BlurHash, EXIF verify
- [ ] Share token (>=128-bit), passcode, expiry, stop-sharing, delete-everything
- [ ] Signed, short-lived media URLs; noindex headers; rate limits
- [ ] Guest flow: link -> gift-box reveal -> pick character -> enter
- [ ] Wake-up screen for sleeping Spaces
- **Done when:** create on phone A, send link, open on phone B (different network) and see the same museum.

## Phase 6 — Multiplayer + voice
- [ ] Colyseus room: host + guest, token auth, 2-player cap, reconnect
- [ ] Position sync 10–15 Hz + interpolation; sync emotes, chat, view mode name tags
- [ ] LiveKit voice: mute, push-to-talk, connection indicator, text-chat fallback
- [ ] Follow-me, point-at-artwork, shared tour mode
- [ ] Emote wheel, hearts reactions, selfie together (saved keepsake)
- **Done when:** two phones on different networks walk, talk, and see each other for 30 min without desync or crash.

## Phase 7 — Words on the walls
- [ ] Text engine: SDF/canvas, Arabic shaping + RTL, emoji
- [ ] Styles: golden engraved, neon, chalkboard, handwritten ink, calligraphy, animated brush, flower wreath, string lights, balloons, carved stone, confetti
- [ ] Occasion templates: Birthday, Valentine, Christmas/New Year, Anniversary, "I miss you", Eid, Graduation, custom
- [ ] Placement UI: tap a wall, live preview, size/color/font
- [ ] Special spots: lobby welcome wall, final message wall, guestbook wall (guest can write back)
- **Done when:** Arabic + English text renders correctly on phone in 5+ styles; guest can write on guestbook and creator sees it live.

## Phase 8 — AI recommendations
- [ ] `museum-ai` service: prompt, JSON schema, validation, timeouts
- [ ] Rule-based fallback (keywords -> themes/quotes/rooms)
- [ ] Suggestion cards UI (accept / tweak / ignore)
- [ ] Opt-in consent screen for any photo-based AI (default off)
- [ ] Arabic + English outputs
- **Done when:** free-text topic produces useful cards in under 8 s; with AI disabled, fallback still gives cards.

## Phase 9 — Themes + avatars
- [ ] Theme-pack format + loader + validator + docs on how to add a theme
- [ ] Launch 12–15 themes (see list below), each: palette, lighting, skybox, wall/floor/ceiling kit, frames, props, music, layout preferences
- [ ] Avatar customization (skin, hair, outfit, colors), male + female bases
- [ ] Full emote set (wave, heart, dance, sit, hold hands)
- **Done when:** themes switch live without code changes; each theme hits perf budgets on phone.

### Theme launch list (pick 12–15 for v1, rest = backlog)
Classic: Greek/Roman marble, Renaissance palazzo, Baroque ballroom, Grand gallery, Gothic cathedral, Parisian salon
Modern: White cube, Industrial loft, Brutalist concrete, Art Deco, Scandinavian cozy, Curvy futuristic
Cultural: Egyptian temple, Islamic geometric courtyard, Japanese zen, Moroccan riad
Dreamy: Cherry-blossom garden, Enchanted forest, Starry night, Underwater, Space station, Candy dreamland, Cozy cottage, Winter wonderland, Beach sunset, Victorian greenhouse, Neon cyberpunk
Occasions: Valentine, Birthday party, Christmas/New Year, Wedding/Anniversary, Eid/Ramadan lanterns, Graduation

## Phase 10 — Cute-UX polish
- [ ] Mascot animations, onboarding, tutorials as visuals not text walls
- [ ] Sounds + haptics (mutable), micro-interactions
- [ ] Friendly empty/error/loading states everywhere
- [ ] Gift-wrap send animation; copy link / native share sheet
- [ ] Accessibility pass (reduced motion, contrast, touch targets, captions)
- **Done when:** a first-time non-technical user completes the full flow and describes it as "cute" and "easy" without help.

## Phase 11 — Hardening
- [ ] Perf: instancing, atlases, KTX2, meshopt/Draco, baked light, adaptive quality
- [ ] Playwright e2e for the full flow; device matrix; throttled-network tests
- [ ] 30-minute soak test with 2 phones (memory, FPS, reconnects)
- [ ] Security review: token validation, upload abuse, rate limits, CORS, headers
- [ ] Backup/restore, delete-everything verification
- **Done when:** all budgets met on test phones; no critical issues in security review.

## Phase 12 — Launch
- [ ] Short-link/domain redirect to hf.space URL
- [ ] Always-on hardware for realtime + api if needed
- [ ] Privacy-friendly analytics, feedback button
- [ ] README, credits (`docs/CREDITS.md`), privacy note in plain language
- **Done when:** supervisor and partner complete a real 30-minute visit from two countries/networks.

---

## Parking lot (ideas, NOT in scope until approved)
- Surprise mode: secret rooms, countdown reveal ("opens on her birthday")
- Voice notes per picture (basic version is Phase 4; richer later)
- Day/night + seasonal lighting, ambient music per room
- Movie-night cinema with synced playback
- Exportable video tour, printable keepsake album
- Edit museum after sharing (live updates)
- Offline-friendly PWA caching
- Visit-alone mode: she leaves hearts/notes for you

## Session reports
<!-- Agent: paste each session report here, newest at the bottom -->

### Session report — 2026-12-18
- **Done:** Tightened `museum.schema.json`, `theme.schema.json`, `scripts/validate.mjs`, and `packages/shared/README.md`; renamed package to `@our-museum/shared` with Zod schemas + 14 unit/Ajv tests. Set up pnpm monorepo, ESLint, Prettier, Vitest, GitHub Actions CI + Space deploy workflow (`scripts/stage-space.mjs`), `@our-museum/ui` design tokens + EN/AR (RTL) i18n, `docs/SPEC.md`, `docs/ARCHITECTURE.md`, and all 5 Docker Space skeletons (`web`, `realtime`, `api`, `ai`, `media`) with `GET /health`. Built Spike A (20-frame R3F room + stats overlay + Copy results) and Spike B (Colyseus 2-player room + latency/reconnect overlay + Copy results). Logged verified HF/LiveKit/R2/Supabase/Turso findings in `DECISIONS.md`.
- **Measured:** Web production bundle ~307 KB gzipped (`index.js` 303.38 KB + `index.css` 3.84 KB). Local tests: 21/21 Vitest + 2/2 Python pytest + Ajv strict validation + ESLint + TypeScript typecheck passed. Real-phone FPS/memory/latency NOT yet measured (blocked on deployment).
- **Broken / risky:** (1) `hf repos create --type space --sdk docker --flavor cpu-basic` failed with HTTP `402 Payment Required` because Hugging Face now requires a **PRO subscription (\$9/mo)** to create Docker/Gradio Spaces on `cpu-basic` (only Static Spaces are free without PRO). (2) `gh secret list` returned empty (`HF_TOKEN` not detected in GitHub repo secrets yet).
- **Needs supervisor decision:** Choose hosting path for Docker backends: (A) Subscribe to HF PRO (\$9/mo) and keep all 5 Docker Spaces on HF, or (B) Host `museum-web` on a free HF Static Space (Spike A works immediately at \$0) + host backend Docker services (`realtime`, `api`, `ai`, `media`) on a free external host (e.g., Render free tier, 15-min idle sleep / 512 MB RAM). Also confirm `HF_TOKEN` in GitHub Secrets and share test phone models + partner location.
- **Next:** Once hosting choice is approved, deploy Spike A & Spike B, verify live `/health` endpoints, and hand over live URLs for real-phone testing.
