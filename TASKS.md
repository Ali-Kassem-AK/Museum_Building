# TASKS.md

Legend: [ ] todo  [~] in progress  [x] done  [!] blocked
**Current phase: 4 (Implementation complete — awaiting human usability, physical phone testing & supervisor acceptance; Phase 5 next)**   *(Phase 1 accepted & closed; Phase 2 accepted & closed at `dc16dff`; Phase 3 implementation complete at `5e66601`; Phase 4 Creator Wizard implemented, unit-tested, E2E-verified in headless Chromium on production build; real-person <5 min usability test & physical Android/iOS testing remain **NOT TESTED**)*

---

## Phase 0 — Foundations + risk spikes (Accepted by supervisor with documented follow-up caveats)
- [x] Monorepo (pnpm workspaces), TypeScript config, ESLint, Prettier, Vitest
- [x] CI: lint, typecheck, test, build (clean-checkout package ordering fixed); Phase 0 deploy workflow (HF Static Web + Cloudflare Workers Free) + future HF Docker workflow
- [x] Create the Space skeletons (web, realtime, api, ai, media) each with `/health` (all 5 skeletons in monorepo + `apps/realtime-edge` Cloudflare Workers DO; Phase 0 deploys `web` to HF Static Space and `realtime-edge` to Cloudflare Workers Free)
- [x] `docs/SPEC.md`, `docs/ARCHITECTURE.md`, `packages/shared/schemas/museum.schema.json` & `theme.schema.json` + zod types
- [x] Design tokens (colors, fonts, radius, shadows, spacing) in `/packages/ui`
- [x] i18n scaffolding (en, ar, RTL switch)
- [~] **Spike A:** one room, 20 textured picture frames, 30+ FPS on a real mid-range phone (**PROVISIONAL PASS on Android Chrome:** current 61 / avg 59 / all-time min 5 FPS, 16.6 ms, 51 draw calls, 20 textures, 11.2 MB JS heap, viewport 827x232 @ DPR 2.8125; sustained-test telemetry with `rollingMin` still pending; **iOS: NOT TESTED**)
- [~] **Spike B:** two browsers (different networks) moving in a shared room through Cloudflare Workers Free + SQLite Durable Objects (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`; supervisor physically tested the movement fix on PC + Android and qualitatively confirmed movement works correctly — no new numeric telemetry supplied; desktop live 34.4s 2-browser test passed with `0` backward snaps, `0.0` final convergence error, `65 ms` avg RTT; zombie-socket eviction + `pagehide` close deployed at `7e7a44d`; **iOS: NOT TESTED**)
- [~] Fill in the "Phase 0 verify" list in DECISIONS.md (external docs verified & logged; Spike A sustained telemetry and iOS testing remain open follow-up items)
- **Done when:** Phase 0 accepted by supervisor (2026-12-18) to unlock Phase 1, with Spike A sustained Android telemetry and iOS testing explicitly preserved as follow-up caveats.

## Phase 1 — Walking around (single player) (Accepted and closed by supervisor)
- [x] First-person camera + third-person spring-arm camera (no wall clipping), smooth toggle
- [x] Desktop: WASD + mouse look; Mobile: virtual joystick + drag-look (+ optional gyro deferred)
- [x] Capsule vs wall collision from collider data (axis-aligned & rotated OBB walls, corners, doorways + volume-aware 3P camera collision)
- [x] Placeholder male + female characters with idle/walk/run
- [x] Footsteps + soft ambient sound (mutable, procedural Web Audio API with autoplay-safe unlock)
- [x] Mobile-first immersive `100dvh` UX, phone-only portrait orientation gate, `?debug=1` diagnostics separation, and fullscreen installable PWA
- **Done when:** Supervisor completed required testing and confirmed Phase 1 acceptance and closure (2026-12-18).

## Phase 2 — Smart museum generator (Completed & formally accepted by supervisor)
- [x] `generateLayout(inputs, seed)` pure function in `/packages/layout` *(Step A ACCEPTED by supervisor at `785bb42`)*
- [x] Inputs: photoCount (free number), videosEnabled (bool), videoCount (free number), textWallCount (auto ~10%, adjustable), themeId, seed
- [x] Size tiers by `mediaItemCount = photoCount + videoCount`: 0–8 cozy; 9–25 small; 26–80 multi; 81–200 horizontal wings (single level; 2nd floor/stairs moved to Parking lot); 201+ campus (approved 6 hops / 140 m cap)
- [x] Layout shapes: single, corridor, loop, hub-and-spoke, grid (rotunda mapped to hubSpoke, spiral deferred; theme-driven preference)
- [x] Always: lobby with welcome wall, main hall for favorite picture, cinema room if videos, benches/rest nooks (props emitted only when `benchPropId` is provided)
- [x] Output: walls, floors, doors, colliders, slots (with wall normal + width, walking-tour ordered), spawn points, minimap data
- [x] ~2.4 m wall per artwork; salon (double-row) option for dense collections (when `roomHeight >= 3.2 m`)
- [x] Reachability check (every room graph + physically reachable, max walking distance cap on 0.2 m capsule-dilated grid)
- [x] Soft cap + friendly typed error codes (`INVALID_INPUT`, `INVALID_VIDEO_CONFIG`, `TOO_MANY_ITEMS`, `LAYOUT_INFEASIBLE`)
- [x] Property tests: no overlaps (including 3D slot rectangles), all reachable, deterministic per seed (in-process & cross-process), slots >= items, real Phase 1 collision door/spawn passability, SVG + PNG previews in `docs/layout-previews/`
- [x] Debug top-down viewer (dev-only `#layout-debug`) *(Step B ACCEPTED and CLOSED by supervisor at `61a6277`, CI run `50377873515`)*
- [x] Optional 3D "Walk it" integration into Phase 1 scene *(Step C ACCEPTED by supervisor at `745fa9d`, CI run `50382592209`; verified across automated tests, 6-size profiling, headless Chromium desktop/emulated-mobile 3D walkthroughs, and production bundle isolation; physical Android/iOS testing of generated layouts remains **NOT TESTED** and is tracked as a separate QA follow-up)*
- **Done when:** 3, 25, 80, 250 photos each generate valid, sensible museums; same seed = same output. *(Phase 2 formally ACCEPTED and CLOSED by supervisor on 2026-12-18 at `745fa9d`; physical Android/iOS testing of generated layouts remains **NOT TESTED** as a separate QA follow-up.)*

## Phase 3 — Artwork system (Implementation complete — awaiting physical phone verification & supervisor acceptance)
- [x] Auto-fit frames for portrait/landscape/square, eye-level hanging, spotlight per piece (`artworkLayout.ts`, `ArtworkLayer.tsx`: exact aspect ratio preservation, zero slot/salon overlap, batched instanced 4-bar frames + overhead fixtures/cones + 3 pooled shadow-less `THREE.SpotLight`s)
- [x] Frame styles as data (gold, wood, thin modern, floral, polaroid, none in `frameStyles.ts`, theme default + per-artwork overrides via `@our-museum/shared` `ArtworkSchema`)
- [x] Texture streaming: BlurHash -> thumb -> 1K near -> unload far (`blurhash.ts`, `textureStreamer.ts`: distance hysteresis, concurrent download/decode caps, stale abort + disposal, `maxVisibleArtworkPlanes = 72`, `<= 69` draw calls at 500 photos; KTX2/Basis transcoding deferred to Phase 5/11 `apps/media` encoder with pluggable adapter hook documented in `D21`)
- [x] Video: poster until near, then play; max 2 concurrent; iOS-safe (playsinline, muted, tap-to-unmute) (`videoManager.ts` centralized global manager across wall videos + cinema screen)
- [x] Cinema room screen (dynamic placement from generated `cinemaScreen` slot, 16:9 fit, poster & empty-video fallbacks, Play/Pause & Mute/Unmute controls sharing global max-2 cap)
- [x] "Look closer" tap/click interaction showing caption (`LookCloserModal.tsx`: EN + AR RTL, real metadata only without inventing missing fields, keyboard `Escape`, clean `WalkInputController` pause/resume, deliberate tap vs drag disambiguation)
- **Done when:** 100 photos + 5 videos run on test phone; memory flat after walking the whole museum; no crashes on iOS. *(Automated tests + headless Chromium desktop & emulated mobile verification passed with flat `30.6–30.9 MB` JS heap on `100 photos + 5 videos`; **physical Android & iOS phone testing: NOT TESTED** — awaiting supervisor real-device test & final acceptance.)*

## Phase 4 — Creator editor (wizard) (Implementation complete — awaiting real-person usability, physical phone testing & supervisor acceptance)
- [x] Wizard shell, one question per screen, mascot guide (`CreatorWizard.tsx`, `MascotGuide.tsx`, bilingual EN + AR RTL, code-split `#create` route)
- [x] Step: purpose (free text), counts (type numbers; yes/no videos) (`StepPurpose.tsx`, `StepSize.tsx` — zero preset buckets, friendly validation, plus `StepTheme.tsx` backed by 5 `ThemePackSchema`-validated theme packs with optional rule-based keyword suggestions)
- [x] Upload from phone gallery; client-side compression, EXIF/GPS strip, thumbnails, progress hearts (`mediaProcessor.ts`, `StepUpload.tsx`, `storageAdapter.ts` IndexedDB + Memory fallback — clean Phase 4→5 adapter seam, duplicate detection, cancel/retry, zero fake remote uploads)
- [x] Arrange mode: top-down floor plan, drag pictures between wall slots, swap, remove (`arrangeEngine.ts`, `StepArrange.tsx` — real Phase 2 `MuseumLayout.slots`, desktop drag-and-drop + mobile-safe tap-to-place/swap, unassigned tray, invalid-slot rejection)
- [x] Auto-arrange: by date, by color, story order, shuffle (`computeAutoArrangePreview` + confirmation preview before replacing manual arrangement, 100% deterministic)
- [x] Per-picture: frame style, caption, optional voice note (`ArtworkInspector.tsx`, `voiceRecorder.ts` — all 6 Phase 3 frame styles, caption, favorite toggle, feature-detected voice note record/play/replace/delete with graceful permission-denied & unsupported-browser fallback)
- [x] Undo/redo, autosave draft, resume later (`BoundedHistory` capped at 40 entries, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`, debounced IndexedDB autosave, reload/resume banner, safe recovery from corrupt/partial drafts)
- [x] "Walk it in 3D" preview (`StepPreview.tsx`, `localMediaResolver.ts`, `enterCreatorPreview` — renders the creator's actual local uploaded photos, videos, frames, captions & voice notes inside the real Phase 1 + Phase 2 + Phase 3 3D scene and returns cleanly to `#create`)
- **Done when:** a non-technical person builds a 20-photo museum in under 5 minutes unaided (test with a real person). *(Automated tests + production Chromium E2E across desktop & emulated mobile EN/AR passed with 0 errors; **real-person < 5 min usability test and physical Android/iOS testing: NOT TESTED** — awaiting supervisor review & testing.)*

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
- Second floor, stairs, and ramps (multi-level collision + layout connectors; deferred from Phase 2 single-level generator)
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

### Session report — 2026-12-18 (Cloudflare Workers Free + SQLite Durable Objects Pivot)
- **Done:** Rejected Render due to its mandatory \$1 Stripe card verification hold and removed `render.yaml`. Created `apps/realtime-edge` (`@our-museum/realtime-edge`) using Cloudflare Workers Free + SQLite-backed Durable Objects (`MuseumRoom`, `new_sqlite_classes`) with Hibernatable WebSockets (`ctx.acceptWebSocket` + `ws.serializeAttachment`, 0 SQLite writes on movement), preserving `apps/realtime` (Colyseus + Express) untouched as local reference. Adapted `apps/web` Spike B to native `WebSocket` against `/ws` (shrinking gzipped web bundle to ~286 KB) and enhanced Spike A telemetry (`rollingMin(10s)`, `allTimeMin`, `durationSec`, physical screen, `visualViewport`, orientation, `inIframe`). Verified Cloudflare account is strictly on **Workers Free (\$0/mo, no card)**, deployed `our-museum-realtime` to `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` (`7 ms` startup), rebuilt & uploaded `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space`), and updated `DECISIONS.md`, `TASKS.md`, `docs/ARCHITECTURE.md`, `docs/SPEC.md`, and `deploy-spaces.yml`.
- **Measured:**
  - *Local:* All 28 Vitest tests across 6 workspaces passed (including 6 tests for `apps/realtime-edge` covering 2-client sync, RTT, 3rd-player rejection, malformed messages, disconnect/reconnect restoration, simulated DO hibernation, and origin/CORS validation), plus Ajv, ESLint, TypeScript, Vite build (~286 KB gzipped), and both Python pytest suites.
  - *Cloud:* Live Cloudflare Workers `/health` `HTTP 200` (CORS `.static.hf.space`, `noindex`), disallowed origin `403`, 2-client live WSS sync, **55 ms avg RTT** (`[56, 56, 55, 56, 54] ms`), 3rd-client rejected (`4001 room_full`), disconnect & reconnect state restoration (`restored: true`, exact saved coords).
  - *Real device:* Android Chrome Spike A **PROVISIONAL PASS** (`current=61`, `avg=59`, `allTimeMin=5`, `16.6 ms`, `51 draw calls`, `20 textures`, `11.2 MB` JS heap); **iOS: NOT TESTED**; real Android + PC cross-network Spike B test pending supervisor run.
- **Broken / risky:** Cloudflare Workers Free has hard daily caps (Workers 100k req/day @ 10 ms CPU; DO 100k req/day with 20:1 incoming WS message ratio, 13k GB-s/day, 5M SQLite row reads/day, 100k SQLite row writes/day, 5 GB storage; resets 00:00 UTC, no automatic billing). Phase 0 realtime is a public testing prototype (Origin check is not authentication). `HF_TOKEN` and optional `CLOUDFLARE_API_TOKEN` are not set in GitHub Actions Secrets yet (local CLI deploys work today).
- **Needs supervisor decision:** Run sustained Android Spike A test (with new telemetry) + Android + PC cross-network Spike B test and send back both "Copy results" outputs to approve Phase 0 completion.
- **Next:** Review supervisor's Android + PC Spike B + sustained Spike A results; keep Phase 1 locked until supervisor approves Phase 0.

### Session report — 2026-12-18 (Spike B Movement Rubber-Banding, Remote Interpolation & Touch Pointer-Capture Fix)
- **Done:** Verified both root causes in `apps/web/src/spikes/SpikeB.tsx` (`setPlayers(msg.players)` overwriting local predicted pose with older server echoes + 66ms `setInterval` updating local visuals at ~15 Hz via React state). Added shared realtime WebSocket protocol with optional monotonic `seq` / `lastAckSeq` in `packages/shared/src/realtime.ts` and updated `apps/realtime-edge` (`MuseumRoomController`) with monotonic sequence tracking + jitter-tolerant token-bucket rate limiting (`18 Hz` sustained, burst `3`, 0 SQLite writes on movement). Built `apps/web/src/spikes/movementEngine.ts` (`LocalMovementController`, `RemotePlayerInterpolator`, `MovementInputController`, `MovementDiagnostics`, `formatSpikeBReport`) and wired R3F `useFrame` local prediction, throttled ~15 Hz sends while moving, buffered remote interpolation with orientation preservation, pointer-capture D-pad controls (`setPointerCapture`, `touch-none`, no `onPointerLeave` cancel, blur/visibility/disconnect input reset), and expanded Copy Results diagnostics. Redeployed existing Cloudflare Worker (`our-museum-realtime`, Version `e7eeccf7-cad8-4cf3-9e84-5c04457cdf34`) and Hugging Face Static Space (`AliiiS/museum-web`, commit `8caf6c846c933932351dd32307cb9058f3cd9730`).
- **Measured:**
  - *Automated tests:* 40/40 Vitest tests across 6 workspaces passed (`apps/web/test/movement.test.ts`: 9 tests covering 30/60/120 FPS continuity, diagonal normalization, bounds, stale echo immunity, sequential acks, jittered remote interpolation, touch pointer capture, report formatting, and a 30s dual-client 50–100ms delay + jitter stress test with `0` backward snaps; `apps/realtime-edge/test/room.test.ts`: 9 tests including monotonic `seq`, jittered 30s dual-client 0-SQLite-write run, flood throttling, 2-player cap, and DO eviction restore), plus Ajv, ESLint, TypeScript, and Vite build (`302.51 kB` gzipped).
  - *Live cloud BEFORE (6s, 2 headless Chromium contexts on `aliiis-museum-web.static.hf.space`):* `35` backward snaps from server overwrite (`max_backward_pull_units = 0.44`), ~15 Hz local visual stepping.
  - *Live cloud AFTER (34.4s simultaneous movement, 2 independent headless Chromium contexts, room `verify-1797611699`):* `0` backward local snaps on both clients (`backwardLocalCorrections = 0`), `410` stale local echoes safely ignored per client, `431/431` (P1) and `411/411` (P2) moves acknowledged with `0` server errors and `0` console/page errors, `localMoveUpdateRateHz = 36.7 Hz` matching `36 FPS` software WebGL (`networkMoveSendRateHz = 12.6 Hz`), `0.0` unit final remote convergence error both ways, `avg RTT = 65 ms` (`p95 = 72 ms / 86 ms`), pointer-capture drag outside button verified (`true`), SQLite reconnect restoration verified (`restored: true`, `0.0` unit error), 3rd client rejected (`room_full`).
  - *Real Android device:* **NOT YET RETESTED** — awaiting supervisor physical Android + PC retest.
- **Broken / risky:** Physical Android touch feel and cross-network smoothness cannot be declared fixed until the supervisor retests on the actual phone.
- **Needs supervisor decision:** Retest Spike B on physical Android + PC at `https://aliiis-museum-web.static.hf.space/` and share Copy Results from both devices to confirm the movement fix and unlock Phase 1.
- **Next:** Await supervisor physical Android + PC verification results; Phase 1 remains locked.

### Session report — 2026-12-18 (Phase 1 — Walking Around Single Player)
- **Done:** Reconciled Phase 0 acceptance status in `TASKS.md` and `DECISIONS.md` (recording supervisor's qualitative PC + Android confirmation of Spike B movement while preserving Spike A's provisional status and iOS `NOT TESTED`). Built the Phase 1 playable two-zone museum test room (`#walk`, preserving `#spike-a` and `#spike-b` untouched): static `MuseumCollider`-compliant test room with open doorway, 32° rotated interior partition, bench, 45° alcove plinth, and ceiling (`apps/web/src/walk/testRoomFixture.ts`); substepped multi-pass capsule-vs-OBB wall/corner/doorway collision + volume-aware 5-probe Minkowski-expanded third-person spring-arm camera collision (`collision.ts`); frame-rate-independent dual 1P/3P `WalkController` + dual-pointer `WalkInputController` with `onClear` visual-reset hooks (`walkController.ts`); articulated low-poly male & female placeholder characters with `idle`/`walk`/`run` animation state machine (`characterAnimation.ts`, `CharacterRig.tsx`); autoplay-safe procedural Web Audio footsteps + soft ambient pad with mute control (`walkAudio.ts`); pointer-captured mobile virtual joystick (auto-resets visual knob to neutral on `clearAll`) + independent drag-to-look (`TouchControls.tsx`, `WalkDemo.tsx`); complete Copy Results telemetry (matching Spike A: FPS current/avg/rollingMin/allTimeMin, duration, frame time, draw calls, triangles, textures, geometries, feature-detected JS heap MB or N/A, viewport/visualViewport, physical screen/DPR, orientation, iframe, camera mode, character, audio muted/footsteps, UserAgent) + `pagehide` / `pageshow` (bfcache) / `blur` / `visibilitychange` input cleanup; full EN + AR (RTL) i18n (`packages/ui/src/i18n/en.json`, `ar.json`); and 10 unit test suites in `apps/web/test/walk.test.ts`. Deployed to existing HF Static Space (`AliiiS/museum-web`).
- **Measured:**
  - *Automated CI:* All 51/51 Vitest tests across 6 workspaces passed (`packages/shared` 14, `packages/ui` 3, `apps/realtime-edge` 10, `apps/api` 1, `apps/realtime` 2, `apps/web` 21), plus Ajv contract validation, ESLint, TypeScript typecheck, and Vite build (`313.76 kB` gzipped; 0 new npm packages; 0 external models/audio files).
  - *Live desktop browser (headless Chromium + SwiftShader on `https://aliiis-museum-web.static.hf.space/#walk`):* 1P wall collision clamped accurately (`z = -4.04` against `-4.38` wall face with `0.34m` capsule), smooth 1P ↔ 3P blend (`1.0`), doorway traversed into Side Alcove (`x = 8.647`), joystick moved `2.002m` and reset cleanly to neutral on `pagehide` / `pageshow`, drag-look rotated `-0.418 rad`, Web Audio unlocked & played footsteps + mute/unmute verified, complete Copy Results telemetry verified (all 20 fields including geometries, JS heap, screen/DPR, orientation, iframe), `42` draw calls, `0` external textures, `37 FPS` in software WebGL, Arabic `dir="rtl"` verified cleanly, `#spike-a` & `#spike-b` intact, `0` console/page errors.
  - *Real physical Android & iOS:* **NOT TESTED** — Phase 1 remains IN PROGRESS awaiting supervisor physical Android phone acceptance test (iOS remains untested).
- **Broken / risky:** Optional mobile gyroscope look is not enabled (intentionally deferred per approved plan to keep touch controls clean); physical Android FPS, touch ergonomics, and mobile Web Audio playback still need real-phone confirmation.
- **Needs supervisor decision:** Test `https://aliiis-museum-web.static.hf.space/#walk` on the physical Android phone (1P, 3P, doorway/wall collision, joystick + drag-look, audio, and tap Copy results for real-phone FPS) and approve Phase 1 before Phase 2 starts.
- **Next:** Await supervisor Phase 1 real-phone test and review; keep Phase 2 locked until approved.

### Session report — 2026-12-18 (Phase 1 Mobile UX Overhaul & Landscape Gate)
- **Done:** Audited live mobile layout at `800×360` / `844×390` (finding the `64px` header + `182px` debug card overlapped the joystick by 20–50px). Built phone-only portrait orientation welcome gate (`apps/web/src/walk/LandscapeGate.tsx`, `apps/web/src/lib/viewport.ts`) with animated SVG phone rotation, EN + AR (RTL) support, zero reliance on `screen.orientation.lock()`, and unmounted `<Canvas>` while gated. Converted `#walk` to an immersive `100dvh` full-bleed layout (`viewport-fit=cover`, safe-area insets, restored `html`/`body` scroll lock on exit) with a sleek single-row `44px` floating top HUD (`Exit`, Language, `1st/3rd`, `Her/Him`, `Sound/Muted`, desktop-only `Mouse Look`), safe-area bottom-left walk-only virtual joystick, dismissible first-use guidance pill, responsive 3P full-body framing, and separated developer telemetry behind `?debug=1` / `#walk?debug=1` while preserving `window.__WALK_DIAGNOSTICS__`. Visual screenshot inspection caught and fixed a `null === null` `pointerLockElement` guard while the portrait gate was active. Added `apps/web/test/viewport.test.ts` and deployed to `AliiiS/museum-web`.
- **Measured:**
  - *Automated CI:* All 54/54 Vitest tests across 6 workspaces passed (`apps/web`: 24 tests across 4 files), plus Ajv contract validation, ESLint, TypeScript typecheck, and Vite build (`317.09 kB` gzipped; 0 new npm dependencies).
  - *Live deployed browser verification (Playwright Chromium across `360×800`, `800×360`, `800×280`, `844×390`, `932×430`, `1080×480`, `1365×768`, and `768×1024` tablet):* Portrait phone `360×800` shows EN/AR gate with `canvasCount = 0`; rotating to `800×360` dismisses gate and mounts full `800×360` canvas via R3F ResizeObserver; rotating back re-gates and unmounts canvas; Exit restores `html`/`body` overflow; `0` HUD/joystick/hint overlaps, `0` page scroll (`scrollH === innerH`), `minButtonHeight = 44px`, full-body 3P framing verified visually in every landscape viewport, production UI shows zero debug text while `#walk?debug=1` exposes full telemetry + Copy Results, `0` console/page errors.
  - *Real physical Android & iOS:* **NOT TESTED** — Phase 1 remains IN PROGRESS until supervisor verifies on the physical Android phone.
- **Broken / risky:** Real Android Chrome URL-bar collapse/expand feel, physical thumb ergonomics, and hardware-GPU FPS still require real-phone confirmation.
- **Needs supervisor decision:** Retest `https://aliiis-museum-web.static.hf.space/#walk` (and `https://aliiis-museum-web.static.hf.space/#walk?debug=1` for Copy Results telemetry) on the physical Android phone in **both ordinary browser mode and installed PWA mode** (verifying whether top/bottom browser bars disappear when launched from the Home Screen) to confirm Phase 1 acceptance before unlocking Phase 2.
- **Next:** Await supervisor physical Android browser + installed PWA test and Phase 1 sign-off; Phase 2 remains locked.

### Session report — 2026-12-18 (Phase 1 Fullscreen Installable PWA)
- **Done:** Added zero-dependency PWA installability to `apps/web` without forcing orientation or adding npm packages: `public/manifest.webmanifest` (`display: "fullscreen"`, `display_override: ["fullscreen", "standalone"]`, `start_url: "/#walk"`, `scope: "/"`, `#FFEFF4` / `#FFF9F5`), 5 custom PNG icons (`192×192` & `512×512` regular + maskable, plus `180×180` `apple-touch-icon.png`), minimal network-first `public/sw.js` (safe for fresh deploys, never intercepts cross-origin realtime WS/HTTP), full Android + iOS metadata in `apps/web/index.html`, early `beforeinstallprompt`/`appinstalled` listener & display-mode helper (`apps/web/src/lib/pwa.ts`), and tasteful dismissible EN/AR `InstallBanner` on Home & Portrait Gate (`apps/web/src/components/InstallBanner.tsx`, never shown on 3D walk canvas, when already installed, or after dismissal; honest iOS Home Screen guidance without false fullscreen claims). Added `apps/web/test/pwa.test.ts` and deployed to `AliiiS/museum-web`.
- **Measured:**
  - *Automated CI:* All 57/57 Vitest tests across 6 workspaces passed (`apps/web`: 27 tests across 5 files), plus Ajv, ESLint, TypeScript, and Vite build (`318.87 kB` gzipped).
  - *Live deployed PWA verification (`https://aliiis-museum-web.static.hf.space/`):* HTTP `200` on `manifest.webmanifest`, `sw.js`, and all 5 PNG icons; Service Worker active (`scope: https://aliiis-museum-web.static.hf.space/`); Chromium CDP `Page.getManifestErrors = []` and **`Page.getInstallabilityErrors = []`**; install banner verified on EN/AR portrait gate and Home, persisted dismissal verified across reload, `0` banners on 3D walk canvas, `0` console/page errors.
  - *Real physical Android (ordinary browser + installed PWA) & iOS:* **NOT TESTED** — awaiting supervisor physical Android install + screenshot verification confirming browser chrome removal in installed PWA mode.
- **Broken / risky:** Actual fullscreen bar removal (`display: "fullscreen"`) depends on the physical Android browser / OS launcher and must be confirmed on the real phone; iOS Safari only supports `standalone` (status bar remains).
- **Needs supervisor decision:** Install Our Museum on the physical Android phone from `https://aliiis-museum-web.static.hf.space/`, test both normal browser and installed Home Screen modes, and share screenshots + `#walk?debug=1` Copy Results to approve Phase 1.
- **Next:** Await supervisor physical Android browser + installed PWA verification; Phase 2 remains locked.

### Session report — 2026-12-18 (Phase 2 Step A — Pure Deterministic Museum Layout Generator)
- **Done:** Created new zero-dependency workspace package `packages/layout` (`@our-museum/layout`, no DOM/Three.js/`Math.random`/`Date`, zero schema edits): `types.ts`, `prng.ts` (FNV-1a + Mulberry32 + `1e-3` rounding), `names.ts` (EN/AR templates), `planner.ts` (validation, typed errors, auto `textWallCount = max(2, ceil(10% of photos+videos))` plus mandatory `welcome`/`guestbook`/`message` slots, total-slot tiering, room sizing up to 18 m), `shapes.ts` (non-overlapping axis-aligned `single`, `corridor`, `loop`, `hubSpoke`, `grid`), `geometry.ts` (deduplicated shared walls with both faces eligible for slots, door splitting, gapless corner-sealed wall/lintel/ceiling colliders, optional bench props emitted only when `benchPropId` is passed, salon 2-row hanging only for `roomHeight >= 3.2 m` with `maxHeight = 0.9 m`, floor `>= 0.45 m`, gap `>= 0.10 m`, ceiling clearance `>= 0.80 m`, walking-tour slot ordering), `verify.ts` (BFS door hops + `0.2 m` capsule-dilated `0.34 m` occupancy-grid Dijkstra true walking path), `svg.ts` (pure zero-dep `layoutToSvg(layout)`), and `scripts/generate-previews.mjs` generating 5 SVG floor plans in `docs/layout-previews/`. Updated `TASKS.md`, `DECISIONS.md` (`D19`), root `package.json`, `apps/web/package.json`, and `pnpm-lock.yaml`. Added 24 tests in `packages/layout/test/layout.test.ts` (full-JSON golden snapshot for 3 photos; sha256 + stats digests for 25, 25+5v, 80, 250, 500; cross-process determinism; 3D rectangle slot overlap & salon clearance checks; property sweep across spacings `1.5/2.4/4.0`, heights `2.5/3.6/12`, all 7 shapes, and 500-item cases) plus 4 real Phase 1 `resolveCapsuleMovement` door/spawn passability tests in `apps/web/test/layoutCollision.test.ts`.
- **Measured:**
  - *Automated CI:* 85/85 Vitest tests passed (`packages/shared` 14, `packages/layout` 24, `packages/ui` 3, `apps/api` 1, `apps/realtime` 2, `apps/realtime-edge` 10, `apps/web` 31), plus `pnpm run validate`, `pnpm run lint`, `pnpm run typecheck`, and `pnpm run build` (0 errors, 0 warnings).
  - *Benchmarks (cherry-blossom-garden prefs, `benchPropId: "prop_bench"`):* 3 photos (`2.5 ms`, `4.6 KB`, `1` hop, `7.21 m`, `13` colliders); 25 photos (`7.9 ms`, `17.6 KB`, `4` hops, `36.31 m`, `52` colliders); 25+5 videos (`9.5 ms`, `20.2 KB`, `4` hops, `37.35 m`, `59` colliders); 80 photos (`8.4 ms`, `32.5 KB`, `5` hops, `59.17 m`, `75` colliders); 250 photos (`11.0 ms`, `64.6 KB`, `5` hops, `74.20 m`, `81` colliders); 500 photos (`21.2 ms`, `121.1 KB`, `6` hops, `88.53 m`, `127` colliders); 500+30 videos (`25.2 ms`, `130.5 KB`, `6` hops, `88.92 m`, `145` colliders — and `4` hops / `66.52 m` under `hubSpoke`).
  - *Infeasible sweep combinations (thrown cleanly as `LAYOUT_INFEASIBLE`):* `500 photos, 0 videos, spacing=4.0m, roomHeight=2.5m` (`7` hops > `6`) and `500 photos, 30 videos, spacing=4.0m, roomHeight=2.5m` (`7` hops > `6`).
  - *Not verified:* Step B `#layout-debug` viewer (NOT STARTED), Step C 3D walking of generated layouts & collider profiling on mobile (NOT STARTED), Phase 1 physical Android browser/PWA & iOS testing (NOT TESTED).
- **Broken / risky:** Collider counts reach `75` (80 photos), `81` (250 photos), `127` (500 photos), and `145` (500+30 videos); Step C will profile Phase 1 `collision.ts` at those counts and propose a non-behavioral spatial-grid broadphase if needed.
- **Needs supervisor decision:** Review Step A report, 500+30 feasibility numbers, infeasible combinations, and the five SVG previews in `docs/layout-previews/`, then approve Step B (`#layout-debug` viewer).
- **Next:** Stop after Step A and await supervisor review before starting Step B.

### Session report — 2026-12-18 (Phase 2 Step A Correction Pass — Media-Item Tiering, Strict Boundaries, 9-Cell Matrix & Visual Verification)
- **Done:** Corrected `packages/layout/src/planner.ts` & `types.ts` so tier classification (`0–8` cozy, `9–25` small, `26–80` multi, `81–200` wings, `201+` campus) and hop/walking-distance caps (`<= 200` media items: max `5` hops / `90 m`; `> 200`: provisional `6` hops / `140 m` pending supervisor confirmation) depend strictly on `mediaItemCount = photoCount + videoCount` — never on auto-generated text walls, welcome/message/guestbook slots, or cinema screens. Refined `estimateRoomSlotCapacity` for centered doors so small/multi/wings rooms stay compact. Added physical per-room occupancy-grid reachability verification (`allRoomsPhysicallyReachable`) to `verify.ts` and `index.ts`. Strengthened `packages/layout/test/layout.test.ts` to 44 tests covering all 12 photo boundaries (`0, 1, 8, 9, 25, 26, 80, 81, 199, 200, 201, 500`), 8 mixed photo+video boundaries, text-wall tier independence, `200`-photo `wings` under `5/90`, deterministic 9-cell `500+30` feasibility matrix (asserting exact expected outcome per cell), updated golden digests including `500_photos_30_videos` (keeping full JSON golden only for 3 photos), monotonic walking-tour room order, shared-wall dual-face opposite inward normals, and salon row 0/1 3D clearance & `< 3.2 m` disable checks. Updated `DECISIONS.md` (`D19`), regenerated all 5 SVGs in `docs/layout-previews/` (with crisp label contrast), and rendered PNG visual verification screenshots.
- **Measured:**
  - *Automated CI:* 105/105 Vitest tests passed (`packages/layout` 44, `apps/web` 31, `packages/shared` 14, `apps/realtime-edge` 10, `packages/ui` 3, `apps/realtime` 2, `apps/api` 1), plus `pnpm run validate`, `pnpm run lint`, `pnpm run typecheck`, and `pnpm run build`.
  - *200-photo wings museum (`5/90` standard cap):* `tier=wings`, `shape=loop`, `salon=true`, `9` rooms, `223` slots, `61` colliders, **`4` hops**, **`61.044 m`** true occupancy-grid path (`12.8 ms`).
  - *500 photos + 30 videos 9-cell matrix (`spacing ∈ {1.5, 2.4, 4.0}` × `roomHeight ∈ {2.5, 3.6, 12}`):* 8 FEASIBLE (`5–6` hops, `74.735–102.549 m`), 1 `LAYOUT_INFEASIBLE` (`spacing=4.0m, roomHeight=2.5m` → `7` hops > `6` approved campus cap).
  - *Not verified:* Step B `#layout-debug` viewer (NOT STARTED), Step C 3D walk & collider profiling (NOT STARTED), Phase 1 physical Android browser/PWA & iOS (NOT TESTED).
- **Needs supervisor decision:** Final visual inspection of the five committed PNG floor plans in `docs/layout-previews/` to formally close Step A and unlock Step B.
- **Next:** Stop after Step A final evidence commit and await supervisor approval before starting Step B.

### Session report — 2026-12-18 (Phase 2 Step B — Dev-Only `#layout-debug` Top-Down Viewer)
- **Done:** Updated `TASKS.md` to close Phase 1 as supervisor-accepted and Step A as accepted (`785bb42`). Implemented the strictly dev-only `#layout-debug` top-down layout inspector in `apps/web/src/debug/layoutDebugModel.ts` and `apps/web/src/debug/LayoutDebugView.tsx`, wired in `apps/web/src/store.ts` and `apps/web/src/App.tsx` behind `import.meta.env.DEV` + `React.lazy()` with zero links/buttons on Home, Header, or `#walk`. All controls map 1:1 to real `@our-museum/layout` APIs (`generateLayoutWithStats`, `layoutToSvg`): free-typed `photoCount`, `videosEnabled` + `videoCount`, auto/free-typed `textWallCount`, free `seed` + deterministic `Next seed`, theme profiles (grounded in exact `theme.cherry-blossom-garden.json`), `preferredShape` override, `wallSpacingPerArtwork`, `roomHeight`, `salonMode`, `showColliders`, `showRoomLabels`, `includeBenches` (`prop_bench`), CSS-transform pan/zoom SVG stage, dedicated `layout.minimap.bounds` inset, complete live stats panel (tier, media items, rooms/doors, colliders/props, slots breakdown, floor area, wall length, max hops vs `5`/`6` cap, true occupancy-grid path vs `90 m`/`140 m` cap, physical reachability, generation ms, JSON size), typed error banner for all 4 `LayoutGenerationError` codes, and deterministic `Download JSON` + `Copy JSON`. Added 12 unit tests in `apps/web/test/layoutDebug.test.ts` and committed 7 Playwright verification screenshots in `docs/layout-previews/step-b/`.
- **Measured:**
  - *Automated CI:* 117/117 Vitest tests passed (`packages/layout` 44, `apps/web` 43, `packages/shared` 14, `apps/realtime-edge` 10, `packages/ui` 3, `apps/realtime` 2, `apps/api` 1), plus `pnpm run validate`, `pnpm run lint`, `pnpm run typecheck`, and `pnpm run build`.
  - *Production bundle isolation (`apps/web/dist/assets/`):* Only 1 JS chunk emitted (`index-*.js`, `652` modules, `1,151.04 kB` / `318.66 kB` gzip — identical to pre-Step B); verified `0` occurrences of `layout-debug`, `LayoutDebugView`, `layoutDebugModel`, `generateLayoutWithStats`, `layoutToSvg`, and `LAYOUT_INFEASIBLE` anywhere in production `dist/assets/*.js`.
  - *Headless Chromium browser verification (`vite dev :5173` & `vite preview :7860`, 0 console/page errors):* Verified `3`, `25`, `80`, `250`, and `500` photo layouts, pan/zoom (`100% -> 125% -> drag -> Reset`), layer toggles (`Colliders`, `Labels`, `Benches`), byte-identical deterministic `Download JSON` (`museum-layout-small-loop-25p-202625.json`, `33,496 B`), all 4 error states including documented `500p + 30v` at `4.0 m` / `2.5 m` (`LAYOUT_INFEASIBLE`), emulated mobile viewports (`390×844` & `844×390`, `0` horizontal overflow), Home zero debug links, and production preview `:7860/#layout-debug` falling back cleanly to Home without exposing the viewer.
  - *Not verified:* Physical-phone testing of `#layout-debug` (dev-only tool; tested only in emulated mobile Chromium, NOT tested on a real phone); Phase 2 Step C `"Walk it"` integration (NOT STARTED — locked pending Step B approval).
- **Needs supervisor decision:** Review Step B implementation, production bundle verification, and screenshots, then approve Step B to unlock Step C (`Walk it`).
- **Next:** Stop after Step B and await supervisor review before starting Step C.

### Session report — 2026-12-18 (Phase 2 Complete — Step C "Walk It" 3D Integration & Full Phase 2 Verification)
- **Done:** Implemented Phase 2 Step C connecting any generated `MuseumLayout` in dev-only `#layout-debug` directly into the real Phase 1 3D walking experience (`WalkDemo`) without modifying `collision.ts`, schemas, or adding npm dependencies:
  - Added pure 3D geometry/instance builder (`apps/web/src/walk/generatedLayoutMeshData.ts`: single-level `floorY = 0` room floors/ceilings, 1:1 collider-derived walls & doorway lintels with genuine open passages, z-fight-free wooden door trims, kind-distinguishable placeholder image/video/text/special wall panels, optional theme-linked benches, and exact schema-to-controller spawn conversion `yawRad = normalizeAngleRad(rotationY * π/180 - π)`).
  - Added low-draw-call `InstancedMesh` renderer (`apps/web/src/walk/GeneratedLayoutGeometry.tsx`) with explicit geometry/material `.dispose()` cleanup on unmount and `frustumCulled={false}` for wide campuses.
  - Added in-memory Zustand handoff (`walkSession`, `walkReturnView`, `enterGeneratedWalk`, `exitWalk`, `syncViewFromHash` in `apps/web/src/store.ts`), dev-only `"Walk it (3D)"` button + lightweight form-only `sessionStorage` restore in `LayoutDebugView.tsx` (never storing `MuseumLayout` in URL/storage), clean `WalkController.resetPose` on layout switch, and compile-time `import.meta.env.DEV` + `React.lazy()` isolation in `WalkDemo.tsx`.
  - Added 15 tests in `apps/web/test/generatedWalk.test.ts` proving all 4 cardinal spawn vectors, 1:1 mesh/collider parity, wall/corner/rotated-wall/lintel blocking, wall sliding, 3P spring-arm clamping, in-memory handoff, and complete step-by-step physical multi-room 3D capsule navigation reaching every single room across `3, 25, 80, 250, 500`, and `500p + 30v` layouts using unmodified `resolveCapsuleMovement`.
  - Committed 7 3D verification screenshots in `docs/layout-previews/step-c/`.
- **Measured:**
  - *Automated CI:* 133/133 Vitest tests passed (`apps/web` 59, `packages/layout` 44, `packages/shared` 14, `apps/realtime-edge` 10, `packages/ui` 3, `apps/realtime` 2, `apps/api` 1), plus `pnpm run validate`, `pnpm run lint`, `pnpm run typecheck`, and `pnpm run build`.
  - *External Node CPU collision benchmark (unmodified `resolveCapsuleMovement` + `resolveSpringArmCamera`, 5,000 steps):* Phase 1 Test Room (`14` cols): `12.3 µs/frame`; `3p` (`13` cols): `12.5 µs/frame`; `25p` (`48` cols): `29.6 µs/frame`; `80p` (`40` cols): `28.0 µs/frame`; `250p` (`66` cols): `52.6 µs/frame`; `500p` (`106` cols): `69.4 µs/frame`; `500p + 30v` (`124` cols): `76.0 µs/frame` (`0.076 ms/frame`).
  - *Headless Chromium 3D browser verification (`vite dev :5173`, SwiftShader software WebGL, 0 console/page errors):* Phase 1 baseline (`17` draw calls, `178` tris, `27` avg FPS); `3p` (`12` draw calls, `2,822` tris, `19` avg FPS); `25p` (`17` draw calls, `4,562` tris, `12` avg FPS); `80p` (`17` draw calls, `5,858` tris, `13` avg FPS); `250p` (`17` draw calls, `10,862` tris, `12` avg FPS); `500p` (`17` draw calls, `18,314` tris, `11` avg FPS); `500p + 30v` (`17` draw calls, `19,490` tris, `10` avg FPS). All 6 layouts passed forward doorway traversal (`2.54–4.73 m`), wall collision stop (`wallCollided=true`), 3P camera obstruction (`camObstructed=true`), footsteps (`5–9`), Exit back to `#layout-debug` with preserved form state, and `#walk` reload restoring original Phase 1 test room. Emulated mobile `844×390` (`joystickMoved=1.84m`, `dragLookYaw=0.587rad`) and `800×360` (`joystickMoved=1.78m`, `dragLookYaw=0.557rad`) passed cleanly.
  - *Production bundle isolation (`apps/web/dist/assets/`):* Single JS chunk (`652` modules, `319.03 kB` gzip) with `0` occurrences of `GeneratedLayoutGeometry`, `generatedLayoutMeshData`, `buildGeneratedSceneData`, `resolveHostSpawn`, `generated-museum-layout`, `layout-debug`, `LayoutDebugView`, `layoutDebugModel`, `generateLayoutWithStats`, `layoutToSvg`, or `LAYOUT_INFEASIBLE`. Production preview (`:7860`) blocks `#layout-debug` and loads original Phase 1 `#walk`.
  - *Not verified:* Physical-phone GPU FPS and touch walkthrough of generated 3D museums (`NOT TESTED` — awaiting supervisor real-device testing or waiver); Phase 3 artwork streaming (`NOT STARTED`).
- **System summary (end of Phase 2):** Users can now generate deterministic, single-level museums from any freely typed photo/video/text counts, theme preferences, and seed (`@our-museum/layout`), inspect floor plans, doors, minimaps, stats, typed errors, and JSON exports in dev-only `#layout-debug`, and click `Walk it (3D)` to step straight into the generated museum with the real Phase 1 first-person/third-person cameras, capsule wall collision, doorway traversal, character animation, footsteps audio, and mobile controls — while keeping production builds completely free of dev-only debugger/generator code.
- **Formal acceptance (2026-12-18):** Phase 2 (Step A `785bb42`, Step B `61a6277`, Step C `745fa9d`, CI run `50382592209`) formally ACCEPTED and CLOSED by supervisor. Physical Android/iOS testing of generated layouts remains **NOT TESTED** and is explicitly tracked as a separate QA follow-up (not claimed passed).
- **Next:** Await supervisor authorization before starting Phase 3 planning.

### Session report — 2026-12-18 (Phase 3 — Complete Artwork System: Frames, Streaming, Video, Cinema & Look Closer)
- **Done:** Implemented and integrated the complete Phase 3 artwork system directly into the generated 3D museum (`apps/web/src/artwork/`) with **zero schema changes**, **zero new npm dependencies**, **zero edits to `collision.ts`**, and **zero changes to `packages/layout`**:
  - Pure zero-dep BlurHash Base83/DCT decoder + encoder (`apps/web/src/artwork/blurhash.ts`).
  - Data-driven catalog of all 6 required frame styles (`gold`, `wood`, `thinModern`, `floral`, `polaroid`, `none` in `frameStyles.ts`) resolving theme defaults + per-artwork overrides (`frameStyleId`, `matColor`) directly from `@our-museum/shared` `MuseumArtwork`.
  - Pure aspect-preserving auto-fit & spotlight placement builder (`artworkLayout.ts`) handling portrait/landscape/square ratios, eye-level & salon double-row clearances, wall-normal standoff, dynamic cinema room screen placement (`cinemaScreen` slot), and overhead spotlight fixtures/cones (avoiding duplicate arms between stacked salon rows).
  - Real distance-based progressive texture streamer (`textureStreamer.ts`: `BlurHash -> Thumbnail -> 1K -> Unload` with hysteresis, atomic concurrent download/decode caps `4`/`2`, `AbortController` stale-request cancellation + immediate GPU disposal, `maxVisibleArtworkPlanes = 72` so 500-photo campuses stay well below 150 draw calls, and zero retained 1K textures after leaving range).
  - Centralized global `VideoPlaybackManager` (`videoManager.ts`) enforcing hard `maxConcurrentPlaying <= 2` globally across wall videos AND cinema screen, iOS-safe muted + `playsInline` startup, deliberate gesture unmute, poster-only when far, full `<video>`/`VideoTexture` disposal on leaving range, and safe handling of rejected `play()` promises & unsupported codecs.
  - Deterministic offline procedural artwork & MediaRecorder WebM fixture provider (`demoArtworks.ts`), batched `InstancedMesh` + 3 pooled shadow-less `THREE.SpotLight`s 3D renderer (`ArtworkLayer.tsx`), bilingual EN + AR (RTL) accessible `LookCloserModal.tsx` (never inventing missing captions/dates), nearby video HUD controls, and deliberate tap-vs-drag raycasting wired cleanly into `WalkDemo.tsx`, `GeneratedLayoutGeometry.tsx`, `store.ts`, `LayoutDebugView.tsx`, and `@our-museum/ui` EN/AR i18n.
  - Added 20 new Vitest tests across `artworkFrames.test.ts`, `textureStreamer.test.ts`, `videoManager.test.ts`, and `lookCloser.test.ts`, plus 8 verified screenshots in `docs/artwork-previews/phase-3/`.
- **Measured:**
  - *Automated CI:* 153/153 Vitest tests passed (`apps/web` 79 across 12 files, `packages/layout` 44, `packages/shared` 14, `apps/realtime-edge` 10, `packages/ui` 3, `apps/realtime` 2, `apps/api` 1), plus `validate`, `lint`, `typecheck`, and `build` (`652` modules, `320.03 kB` gzip; `0` dev-only symbols leaked into `dist/assets/*.js`).
  - *Headless Chromium + SwiftShader browser profiling (`vite dev :5173`, `0` console errors, `0` page errors):*
    - `20 photos`: `27` draw calls, `3,264` tris, `25` WebGL textures, `27.1 MB` heap, `11` avg FPS (`126.6 ms` frame).
    - `100 photos`: `39` draw calls, `13,232` tris, `39` WebGL textures, `34.6 MB` heap, `11` avg FPS (`76.8 ms` frame).
    - `250 photos`: `46` draw calls, `24,414` tris, `51` WebGL textures, `42.3 MB` heap, `10` avg FPS (`105.5 ms` frame).
    - `500 photos`: `69` draw calls (`< 150` budget!), `52,342` tris, `48` WebGL textures (`8` active 1K), `58.1 MB` heap, `8` avg FPS (`185.0 ms` frame).
    - `100 photos + 5 videos`: `22` draw calls, `13,932` tris, `53` WebGL textures, `30.7 -> 30.6 -> 30.9 -> 30.6 MB` flat JS heap across 4-step gallery walk (`116` streaming transitions, `107` disposed textures, `0` failed loads, `videoPeak = 2` under 3 requested videos, cinema screen verified).
    - Emulated mobile `844×390` (`30` draw calls, `0` horizontal overflow) and portrait `360×800` (`canvasCount = 0`, portrait gate active), Look Closer EN (`dir="ltr"`) & AR (`dir="rtl"`), `Escape` close & walking resume verified.
  - *Physical Android & iOS devices:* **NOT TESTED** — real-phone GPU FPS, physical touch ergonomics, iOS Safari `playsInline` / unmute, and sustained real-device memory on `100 photos + 5 videos` remain unverified until supervisor tests on physical hardware.
- **Broken / risky:** KTX2/Basis GPU-compressed texture transcoding is not yet active because no `apps/media` encoder/transcoder exists in Phase 3 (standard WebP/JPEG/Canvas textures are used today; documented in `D21`). Procedural offline demo videos rely on `MediaRecorder` (`video/webm`/`video/mp4`) and fall back cleanly to posters when unavailable; real uploaded MP4/H.264 media arrives in Phase 4/5.
- **Needs supervisor decision:** Review Phase 3 implementation, profiling numbers, screenshots in `docs/artwork-previews/phase-3/`, and run physical Android/iOS testing of `100 photos + 5 videos` before approving Phase 3 closure and authorizing Phase 4.
- **Next:** Stop after Phase 3 and await supervisor review. Do not start Phase 4.

### Session report — 2026-12-18 (Phase 4 — Complete Creator Editor Wizard)
- **Done:** Implemented and integrated the complete mobile-first, bilingual (EN + AR RTL) Phase 4 Creator Wizard (`#create`, code-split via `React.lazy()`) with **zero schema changes**, **zero new npm dependencies**, **zero changes to `collision.ts` or `packages/layout`**, and **Phase 5 strictly untouched**:
  - Schema-validated theme catalog (`apps/web/src/creator/themeCatalog.ts`: 5 `ThemePackSchema`-validated themes + pure EN/AR rule-based keyword suggestion matcher shown only when purpose text matches real theme `occasions`/`tags`).
  - Client-side media preparation & privacy processor (`mediaProcessor.ts`: MIME/size/dimension/duration validation, duplicate fingerprinting, 1K/256px canvas compression + binary JPEG APP1/EXIF/GPS/COM segment stripper, BlurHash & dominant HSL color extraction, bounded batch concurrency `3`, cancel & retry).
  - Local persistent storage adapter (`storageAdapter.ts`: `CreatorStorageAdapter` interface backed by IndexedDB `our-museum-creator-v1` + `MemoryCreatorStorage` fallback — clean seam for Phase 5 signed-URL remote storage without rewriting the wizard).
  - Pure draft model, arrangement & deterministic auto-arrange engine (`creatorDraft.ts`, `arrangeEngine.ts`: real Phase 2 `generateLayoutWithStats` integration, slot compatibility checks, drag/drop & tap-to-swap, unassigned tray, all 4 deterministic auto-arrange modes `date`, `color`, `story`, `shuffle` with confirmation preview before overwriting manual edits, and `ArtworkSchema`-validated 3D artwork projection).
  - Bounded Undo/Redo history (`history.ts`, `maxEntries = 40`) & feature-detected basic voice note recorder (`voiceRecorder.ts`, `<= 60 s`, graceful unsupported/permission-denied fallback).
  - Modular consumer-grade UI (`MascotGuide.tsx`, `StepPurpose.tsx`, `StepSize.tsx`, `StepTheme.tsx`, `StepUpload.tsx`, `StepArrange.tsx`, `ArtworkInspector.tsx`, `StepPreview.tsx`, `CreatorWizard.tsx`) + full EN/AR i18n (`packages/ui/src/i18n/{en,ar}.json`) + real 3D preview handoff (`localMediaResolver.ts` wired into `ArtworkLayer.tsx`, `LookCloserModal.tsx`, `WalkDemo.tsx`, `store.ts`, `App.tsx`).
  - Added 15 new Vitest tests across `creatorMedia.test.ts`, `creatorArrange.test.ts`, and `creatorWizard.test.ts`, plus `docs/CREATOR_WIZARD.md` and 10 production Chromium screenshots in `docs/creator-previews/phase-4/`.
- **Measured:**
  - *Automated CI:* **168/168** Vitest tests passed (`apps/web` 94 across 15 files, `packages/layout` 44, `packages/shared` 14, `apps/realtime-edge` 10, `packages/ui` 3, `apps/realtime` 2, `apps/api` 1) + Ajv `validate`, `lint`, `typecheck`, Vite production `build` (`CreatorWizard` code-split chunk `38.22 kB` gzip; `0` dev-only `#layout-debug` symbols in `dist/assets/*.js`), and Python `apps/ai` (`1/1`) & `apps/media` (`1/1`) pytest suites.
  - *Production Chromium E2E (`vite preview :7860`, SwiftShader WebGL, `0` console/page errors):* Verified `#layout-debug` blocked in production, Steps 1–6 end-to-end (`501` friendly error, `100` & `500` free-typed counts, `20`-photo museum), theme suggestion & override, 6 real PNG uploads + duplicate skip + invalid `.txt` error/dismiss, floor-plan swap, Gold frame + caption + favorite customization, Move-to-tray + Undo/Redo, Auto-arrange confirmation preview, IndexedDB autosave + full page reload resume (`6` artworks restored), Arabic `dir="rtl"` (`0` horizontal overflow), mobile portrait `390×844` & landscape `844×390` (`0` horizontal overflow), real 3D preview (`17` draw calls, `1,952` tris, `11` WebGL textures, `17.8 MB` JS heap, Look Closer displaying exact customized caption & frame), and clean Exit back to `#create`.
  - *Not verified:* Physical Android & iOS phone testing (**NOT TESTED**); real-person non-technical `< 5 min` usability test (**NOT TESTED**); real microphone hardware recording in headless CI (**NOT TESTED** — unsupported-browser & permission-denied paths unit-tested).
- **Broken / risky:** All creator drafts and private media Blobs remain strictly local on-device in IndexedDB until Phase 5 implements `museum-api` + signed object storage + share tokens.
- **Needs supervisor decision:** Review Phase 4 implementation, tests, screenshots in `docs/creator-previews/phase-4/`, and run physical phone + human usability verification before formally closing Phase 4 and authorizing Phase 5.
- **Next:** Stop after Phase 4. Phase 5 has NOT been started.
