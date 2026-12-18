# TASKS.md

Legend: [ ] todo  [~] in progress  [x] done  [!] blocked
**Current phase: 0**   (agent: update this line each session)

---

## Phase 0 — Foundations + risk spikes
- [x] Monorepo (pnpm workspaces), TypeScript config, ESLint, Prettier, Vitest
- [x] CI: lint, typecheck, test, build (clean-checkout package ordering fixed); Phase 0 deploy workflow (HF Static Web + Render Realtime) + future HF Docker workflow
- [x] Create the Space skeletons (web, realtime, api, ai, media) each with `/health` (all 5 skeletons in monorepo; Phase 0 deploys `web` as HF Static Space and `realtime` on Render Free)
- [x] `docs/SPEC.md`, `docs/ARCHITECTURE.md`, `packages/shared/schemas/museum.schema.json` & `theme.schema.json` + zod types
- [x] Design tokens (colors, fonts, radius, shadows, spacing) in `/packages/ui`
- [x] i18n scaffolding (en, ar, RTL switch)
- [~] **Spike A:** one room, 20 textured picture frames, 30+ FPS on a real mid-range phone (**PROVISIONAL PASS on Android Chrome:** current 61 / avg 59 / all-time min 5 FPS, 16.6 ms, 51 draw calls, 20 textures, 11.2 MB JS heap, viewport 827x232 @ DPR 2.8125; pending sustained Android test with rollingMin + physical screen telemetry; **iOS: NOT TESTED**)
- [~] **Spike B:** two browsers (different networks) moving in a shared room through Colyseus WS server (Render Free Docker service configured; awaiting real-phone latency + reconnect numbers)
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

### Session report — 2026-12-18 (Zero-cost Phase 0 deployment & CI fix)
- **Done:** Fixed clean-checkout CI failure by adding `build:packages` (`@our-museum/shared` → `@our-museum/ui`) before `typecheck`/`test`/`build`, TypeScript project references (`composite: true`), and strict-safe dictionary lookup in `packages/ui/src/i18n/index.ts`. Fixed `apps/web/src/lib/endpoints.ts` (`VITE_REALTIME_URL` normalized to `wss://` + `https://.../health`, no silent dead HF Docker fallback) and upgraded `wakeServer()` to a ~90s bounded-backoff loop for Render Free cold starts. Added `scripts/stage-static-web.mjs`, `render.yaml` (`our-museum-realtime` Free plan only), updated `apps/realtime/Dockerfile` + `.dockerignore`, split deploy workflows (`deploy-spaces.yml` for Phase 0 static + Render, `deploy-hf-docker-future.yml` for future Docker Spaces), and updated `DECISIONS.md`, `docs/ARCHITECTURE.md`, and `docs/SPEC.md`. Created and deployed free HF Static Space `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space`), discovered the live `.static.hf.space` origin, and updated backend CORS allow-lists + `render.yaml` + disconnect/reconnect integration tests accordingly.
- **Measured:**
  - *Local:* Clean-checkout (0 `dist/` dirs) passed all 7 checks (`pnpm install --frozen-lockfile`, `validate`, `lint`, `typecheck`, 22/22 Vitest including 2-client Colyseus sync + RTT + maxClients=2 + disconnect/reconnect + static-origin CORS, `build` ~307 KB gzipped, and both Python pytest suites) plus Render Docker build simulation (`pnpm deploy --prod --legacy`).
  - *Cloud:* GitHub Actions CI passed completely; HF Static Space `https://aliiis-museum-web.static.hf.space/` live (`HTTP 200`, `/health.json` `HTTP 200`); browser check verified 0 console errors, EN/AR RTL toggle, Spike A 3D canvas + stats overlay + mobile `390x844` responsiveness (desktop WebGL ~60 FPS / 30 draw calls), and Spike B friendly unconfigured state.
  - *Real phones:* NOT yet measured (awaiting supervisor testing).
- **Broken / risky:** (1) Render CLI/account is not authenticated in this terminal and I must not open a browser on your accounts, so connecting `render.yaml` on Render Free requires one manual click-through by the supervisor (after which I will redeploy `AliiiS/museum-web` with the live `VITE_REALTIME_URL` and run a live 2-client Spike B verification against Render). (2) `HF_TOKEN` is still not set in GitHub Actions repo secrets (`Ali-Kassem-AK/Museum_Building`), so GitHub Actions static deploy needs that secret added before running `deploy-spaces.yml` from CI (local `hf` CLI upload works today).
- **Needs supervisor decision:** Connect `render.yaml` on Render Free and send the resulting `https://<service>.onrender.com` URL (plus optionally add `HF_TOKEN` secret & `VITE_REALTIME_URL` repo variable in GitHub).
- **Next:** Rebuild & re-upload `AliiiS/museum-web` with `VITE_REALTIME_URL`, run live 2-client cloud verification of Spike B against Render, then hand over both live URLs for real-phone testing.
