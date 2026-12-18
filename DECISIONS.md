# DECISIONS.md

Log every decision with date, reason, and alternatives. Newest at the bottom.

## Locked at project start
| # | Decision | Reason |
|---|---|---|
| D1 | Web app (PWA), no native install | Opens from a link on any phone |
| D2 | TypeScript monorepo; Python only for AI/media | One language for most code, shared types |
| D3 | React Three Fiber + drei for 3D | Mature, declarative, good mobile support |
| D4 | Colyseus for realtime (2-player rooms) | Simple rooms/state sync over WebSocket |
| D5 | LiveKit for voice | HF Spaces cannot host WebRTC UDP media; LiveKit handles TURN |
| D6 | Cloudflare R2 or Supabase Storage for media | HF free disks are ephemeral; R2 has no egress fees |
| D7 | Original/CC0 low-poly avatars | Avoid dependence on third-party avatar services |
| D8 | EN + AR (RTL) from day one | Core audience needs Arabic |
| D9 | Layout generated once, stored, shared | Both phones must see identical geometry |
| D10 | Data-driven themes (JSON + asset packs) | Add many museum styles without code changes |
| D11 | AI is optional with rule-based fallback | App must never break if AI is down |
| D12 | Photos never sent to AI without explicit opt-in | Privacy |

## To fill in during Phase 0 (agent: verify against current docs, then record here)
- [x] Test phones (updated 2026-12-18):
  - **Android:** Android 10 (Chrome 159 Mobile, DPR 2.8125 — ~1080×2326+ class FHD+ display)
  - **iPhone / iOS:** **NOT TESTED** (no iPhone currently available; not marked failed)
- [x] Hugging Face Spaces (verified 2026-12-18 via official HF Hub docs + live `hf repos create` API):
  - **Account gate (LIVE VERIFIED 2026-12-18):** `hf repos create --type space --sdk docker --flavor cpu-basic` returned HTTP `402 Payment Required`: *"Static Spaces are free for everyone, but hosting Gradio and Docker Spaces on free cpu-basic requires a PRO subscription ($9/mo)."* Static Spaces remain free for all accounts; Docker Spaces require HF PRO (or an alternative host for backend Docker containers).
  - **Sleep policy:** Free `cpu-basic` (2 vCPU, 16 GB RAM, 50 GB ephemeral disk — with PRO) sleeps after **48 hours** of inactivity and wakes automatically on incoming HTTP request. Paid hardware does not auto-sleep unless `sleep_time` is set.
  - **WebSockets:** Supported on Spaces over standard HTTPS/WSS (`app_port: 7860` in `README.md` YAML frontmatter).
  - **Always-on CPU pricing:** `cpu-upgrade` (8 vCPU, 32 GB RAM, 50 GB ephemeral disk) is **$0.03/hr** (~$22/mo if running 24/7); billing is per-minute while running/starting, $0 while sleeping.
  - **Storage:** Container disk is strictly ephemeral (wiped on restart/sleep); legacy per-Space persistent storage was discontinued in favor of HF Storage Buckets, reinforcing D6 (keep all user media in external private object storage).
- [x] LiveKit (verified 2026-12-18 via LiveKit docs):
  - **Cloud Free tier (Build plan):** $0/mo, no credit card required; includes managed global edge network + built-in TURN/STUN (handles restrictive mobile NATs without self-hosting TURN). Hard caps pause service until next cycle.
  - **Region choice:** Global edge auto-routes to nearest PoP; region pinning requires Scale ($500/mo). User is in **Egypt (Alexandria)**; partner location TBD.
- [x] Storage choice — R2 vs Supabase (verified 2026-12-18; final pick deferred to Phase 5):
  - **Cloudflare R2 (recommended):** 10 GB/mo free storage, 1M Class A + 10M Class B ops/mo free, **$0 egress fees**, S3-compatible presigned URLs, global routing. (Paid Standard storage moving from $0.015 to $0.0185/GB-mo starting Jan 2027.)
  - **Supabase Storage:** 1 GB free storage, 5 GB egress/mo, signed URLs supported, free projects pause after 7 days of inactivity.
- [x] Database choice — Supabase vs Turso (verified 2026-12-18; final pick deferred to Phase 5):
  - **Turso (libSQL/SQLite):** Free tier gives 5 GB storage, 500M row reads/mo, 10M row writes/mo, 1-day backups, no 7-day auto-pause; Developer tier ~$4.99/mo.
  - **Supabase Postgres:** Free tier gives 500 MB DB, full Postgres + RLS, **auto-pauses after 7 days of inactivity** (Pro is $25/mo).
- [ ] Short-link domain (if any): TBD (Phase 12)
- [ ] App name and mascot concept: working title "Our Museum" (final mascot TBD)
- [~] Spike results (updated 2026-12-18):
  - **Spike A (Android Chrome — PROVISIONAL PASS, pending sustained test; iOS NOT TESTED):** `FPS current=61, avg=59, allTimeMin=5`, `frameTime=16.6 ms`, `drawCalls=51`, `triangles=312`, `textures=20`, `geometries=69`, `JS Heap=11.2 MB`, `Viewport=827x232 @ DPR 2.8125`.
    - *Root-cause notes:* (1) `allTimeMin=5` reflects the initial cold-mount 250ms bucket when 20 synchronous 512×512 procedural `CanvasTexture`s are generated & uploaded plus shader compilation (`minFpsRef` never resets, while `avgFps` uses a ~10s rolling window). Both `allTimeMin` and `rollingMin(10s)` + `durationSec` are now reported transparently. (2) `827x232 @ DPR 2.8125` (~2326×652 physical px) indicates landscape viewport with compressed vertical height (e.g., landscape browser chrome/keyboard or embedded HF Space iframe); telemetry now records physical screen resolution, `visualViewport`, orientation, and `inIframe`.
  - **Spike B (Cloudflare Workers Free + SQLite DO):**
    - *Before movement fix (6s live 2-client desktop baseline):* `35` backward local snaps (`max pullback = 0.44 units`) caused by `setPlayers(msg.players)` overwriting local prediction + 15 Hz `setInterval` visual stepping.
    - *After movement fix (34.4s live 2-client desktop cloud test, room `verify-1797611699`):* `0` backward local snaps/corrections on both clients, `410` stale local echoes safely filtered per client, `431/431` & `411/411` moves acknowledged (`0` server/console errors), `0.0` final remote convergence error, `avg RTT = 65 ms` (`p95 = 72/86 ms`), pointer-capture drag verified, SQLite reconnect restoration (`0.0` error) & 3rd-client `room_full` rejection verified.
    - *Physical Android + PC retest:* Supervisor physically tested the movement fix on PC and Android and **qualitatively confirmed that movement works correctly** (no new numerical measurements supplied; **iOS: NOT TESTED**).
    - *Phase 0 disposition:* Phase 0 accepted by supervisor (2026-12-18) to authorize Phase 1, with Spike A sustained Android telemetry and iOS testing explicitly preserved as open follow-up caveats.

## Decision log
<!-- Add entries below: ### D13 — Title (date) / Decision / Why / Alternatives / Impact -->

### D13 — Contract Tightening & Workspace Package Name (2026-12-18)
- **Decision:** Keep `schemaVersion` at `1.0.0`, rename `packages/shared` package to `@our-museum/shared` with Zod schemas + TypeScript build scripts, and tighten `museum.schema.json`, `theme.schema.json`, and `scripts/validate.mjs` with supervisor-approved rules:
  - `videosEnabled: true` requires `videoCount >= 1`.
  - `theme.schema.json`: enforce shared `occasion` and `roomKind` enums, require `assetId` for `hdri`/`cubemap` skyboxes and `colorTop`/`colorBottom` for `gradient` skyboxes, require `lighting.fog.far > near`, and require exactly one `default: true` frame.
  - Cross-reference checks added in both `validate.mjs` and Zod: duplicate IDs across all collections, connector room refs, placed prop refs, all theme asset refs (`previewAssetId`, `lightmapAssetId`, `skybox.assetId`, `audio.ambient`, `audio.footsteps`), museum `settings` audio refs, bidirectional `artwork.audioNoteId <-> audioNote.artworkId`, and `wallTexts.length <= generation.inputs.textWallCount`.
- **Why:** Prevents silent typos in theme packs and broken references across services before layout/editor code depends on the contract.
- **Alternatives:** Leave schemas loose and only check in app code (rejected: violates single-contract rule).
- **Impact:** Example JSON files remain valid; Vitest suite covers negative tests for every new rule.

### D14 — Spike B on Colyseus & Monorepo Space Staging (2026-12-18)
- **Decision:** Build Spike B directly on Colyseus (`apps/realtime`) rather than a throwaway raw `ws` server, and preserve `scripts/stage-space.mjs` + `.github/workflows/deploy-hf-docker-future.yml` for future Docker Space packaging.
- **Why:** Validates our locked realtime stack (D4) immediately and solves isolated Docker build contexts cleanly for monorepo shared packages.
- **Alternatives:** Publish `@our-museum/shared` to npm (unnecessary overhead) or duplicate schemas per app (violates `AGENTS.md` §5).
- **Impact:** All 5 services remain cleanly packaged for future Docker deployment.

### D15 — Render Rejected (Mandatory Card Gate); Cloudflare Workers Free + SQLite Durable Objects Selected for Phase 0 Realtime (2026-12-18)
- **Decision:**
  1. **Render Rejected:** Render Free required a credit/debit card (`$1` temporary identity-verification authorization via Stripe) before creating a Blueprint on this account. Rejected permanently under our strict no-card, zero-cost policy (`render.yaml` removed).
  2. **Phase 0 Zero-Cost Hosting Architecture:**
     - **Frontend (`museum-web`):** Free **Hugging Face Static Space** (`AliiiS/museum-web`, `sdk: static`, live URL `https://aliiis-museum-web.static.hf.space`, staged via `scripts/stage-static-web.mjs`).
     - **Realtime (`apps/realtime-edge` → `our-museum-realtime`):** **Cloudflare Workers Free (\$0/mo, no card)** + **SQLite-backed Durable Objects** (`new_sqlite_classes: ["MuseumRoom"]`) with **Hibernatable WebSockets** (`ctx.acceptWebSocket` + `ws.serializeAttachment()`), deployed on free `*.workers.dev` (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`).
     - **Preserved Reference & Skeletons:** `apps/realtime` (Node + Express + Colyseus) is preserved untouched as a local/container reference; `apps/api`, `apps/ai`, and `apps/media` remain monorepo skeletons for later phases.
  3. **Colyseus Compatibility Investigation:**
     - *Not compatible unchanged with Cloudflare Workers:* Node `http.createServer`, `express`, `ws` server listening on a TCP port, Colyseus's in-process `matchMaker` singleton, and timer-driven `setPatchRate` loops assume a long-lived stateful Node process rather than stateless V8 isolates + hibernatable Durable Objects.
     - *Compatible:* `@our-museum/shared` (pure TypeScript + Zod), JSON/WebSocket protocol, 15 Hz position updates, 2-player server-authoritative cap, RTT ping/pong, and reconnect restoration.
     - *Why Durable Objects & Permanent Outlook:* One SQLite-backed Durable Object per room code gives single-threaded authoritative room state, ~7 ms edge cold start (vs ~60s on container free tiers), 0 GB-s idle memory billing via Hibernatable WebSockets, and a clear path to becoming our permanent realtime architecture if mobile latency and Free-tier daily quotas prove sufficient.
  4. **Published Cloudflare Free Quotas & Guardrails (verified 2026-12-18 against official docs — NOT unlimited):**
     - **Workers Free:** **100,000 requests/day**, **10 ms CPU/request**, **128 MB RAM/isolate** (resets 00:00 UTC).
     - **Durable Objects Free (SQLite backend only):** **100,000 requests/day** (incoming WebSocket messages counted at the documented **20:1 ratio** — 100 incoming messages = 5 requests; outgoing messages are not billed), **13,000 GB-seconds/day** compute duration, **5 million SQLite row reads/day**, **100,000 SQLite row writes/day**, **5 GB SQLite storage**.
     - Exceeding Free limits returns errors (hard cap, **no automatic overages/billing**).
     - *Quota protections built in:* **Zero SQLite writes for ordinary movement updates** (active player state lives strictly in WebSocket attachments via `serializeAttachment`; SQLite is written only once on unexpected disconnect to persist a 60s reconnect snapshot and deleted on restore), client transmits movement only while moving (capped at 15 Hz), RTT ping spaced to 2s, and no artwork/media ever sent through realtime.
     - *Phase 0 security note:* WebSocket upgrades reject missing or unapproved `Origin` headers (`403`). **Origin validation is not authentication** (custom non-browser clients can spoof `Origin`); this Phase 0 realtime service is a **public testing prototype**, not a secured private museum (token-based room auth arrives in Phase 5/6).
  5. **CI Clean-Checkout Ordering:** Root `package.json` runs `pnpm run build:packages` (`@our-museum/shared` → `@our-museum/ui`) before `typecheck`, `test`, and `build` with `composite: true` project references.
- **Why:** Achieves a genuine \$0/mo, zero-card global deployment with ~7 ms startup and verifiable real-phone multiplayer testing.
- **Alternatives:** HF PRO (\$9/mo) or Render (\$1 card verification hold) — both rejected under the supervisor's zero-card rule.
- **Impact:** All 5 original logical services remain documented as the target architecture (with potential future consolidation onto Cloudflare Workers where appropriate).

### D16 — Frame-Rate Local Prediction, Monotonic Sequence Reconciliation & Buffered Remote Interpolation (2026-12-18)
- **Decision:** Decouple visual movement from the ~15 Hz network send rate in Spike B:
  1. Share the realtime WebSocket protocol in `@our-museum/shared` (`packages/shared/src/realtime.ts`) with optional monotonic `seq` on `move` and `lastAckSeq` on `RealtimePlayerSnapshot` (backward compatible with legacy clients omitting `seq`).
  2. In `apps/realtime-edge` (`MuseumRoomController`), ignore out-of-order `seq <= lastSeq`, use a per-socket token bucket (`18 Hz` sustained, burst `3`) stored solely on hibernatable WebSocket attachments (0 SQLite writes on movement) so normal 15 Hz packets under network jitter are never falsely dropped while floods remain capped.
  3. In `apps/web`, drive local movement continuously in R3F `useFrame` via `LocalMovementController` (delta-time based, diagonal-normalized, zero React state updates per frame), reconcile server `state` strictly against acknowledged sequences (never snapping backward on stale/peer echoes; blending genuine corrections smoothly), interpolate remote players via buffered timeline + exponential smoothing (`RemotePlayerInterpolator`), and use pointer capture (`setPointerCapture`, `touch-none`, no `onPointerLeave` cancel, blur/visibility/disconnect resets) on touch controls.
- **Why:** Eliminates backward rubber-banding, 15 Hz local visual stepping, remote jitter/duplicate-echo stutter, and Android finger-drift movement interruption without increasing network message volume or violating Cloudflare Free quotas.
- **Alternatives:** Increasing send frequency to 60 Hz (rejected: wastes Cloudflare Free quota and still rubber-bands without sequence reconciliation).
- **Impact:** Cleanly establishes the prediction/reconciliation/interpolation architecture needed for Phase 6 multiplayer while keeping Phase 1 locked pending supervisor retest on physical Android.

### D17 — Phase 1 Pure OBB Collision, Volume-Aware Spring-Arm Camera, Procedural Characters & Web Audio (2026-12-18)
- **Decision:** Implement Phase 1 single-player walk-around (`#walk`) with zero new npm dependencies and zero external binary assets:
  1. Reuse `@our-museum/shared` `ColliderSchema` (`MuseumCollider`, `rotationY` in degrees) as the exact collision contract for a static two-zone test room (main hall + side alcove + `2.2m` doorway + 32° rotated partition + bench + 45° plinth + ceiling).
  2. Solve player movement with substepped multi-pass capsule-vs-OBB resolution (no physics engine) and third-person camera obstruction with a volume-aware 5-probe Minkowski-expanded OBB swept-sphere + frustum-whisker + 3D sphere push-out solver (instant snap-in, smooth ease-out).
  3. Render original articulated low-poly male and female placeholder characters driven strictly in `useFrame` (0 per-frame React state updates) and synthesize wooden-floor footsteps + soft ambient gallery pad via autoplay-safe Web Audio API.
  4. Isolate mobile virtual joystick and canvas drag-to-look by independent `pointerId` with pointer capture and `touch-none`.
- **Why:** Meets mobile performance budgets (`~41` draw calls, `313 kB` gzipped total app bundle), avoids physics-engine weight and external model/audio licensing overhead, and stays 100% compatible with Phase 2's future `generateLayout()` collider output.
- **Alternatives:** Adding Rapier/Cannon physics or external glTF/MP3 downloads (rejected: heavier bundle, unnecessary complexity for Phase 1, and Phase 9 covers richer custom avatars).
- **Impact:** Phase 1 is live on `AliiiS/museum-web` (`#walk`) while Spike A and Spike B remain untouched; Phase 2 remains locked until supervisor real-phone approval.

### D18 — Phase 1 Mobile-First Immersive Layout, Portrait Orientation Gate & `?debug=1` Diagnostics Separation (2026-12-18)
- **Decision:**
  1. **Immersive `100dvh` walking mode:** Hide the global `64px` desktop navigation header while in `#walk` (providing clean floating **Exit** and **Language** pills inside `WalkDemo`), add `viewport-fit=cover` in `index.html`, lock page scroll/overscroll while walking (restoring original `html`/`body` styles verbatim on exit), and rely on CSS `100dvh` + React Three Fiber's native `ResizeObserver` for canvas resizing.
  2. **Phone-only portrait orientation gate (`LandscapeGate.tsx`):** Detect portrait mobile phones via `matchMedia("(orientation: portrait)")` + window dimensions + coarse/touch pointer (`min(w, h) < 600px`) so desktops, landscape phones, and large tablets are never gated; avoid `screen.orientation.lock()`; do not mount `<Canvas>` while the portrait gate is active; auto-dismiss on horizontal rotation.
  3. **Production UI vs. `?debug=1` diagnostics:** Hide FPS, rolling min, draw calls, GPU stats, and Copy Results from normal visitors; expose them via a compact toggleable bottom-right drawer when `?debug=1` (or `#walk?debug=1`) is set, while preserving `window.__WALK_DIAGNOSTICS__`.
  4. **Responsive third-person framing & mobile controls:** Keep the virtual joystick walk-only (from `1035261`), safe-area positioned bottom-left (`124×124px` total hit area) well clear of the `44px` single-row floating top HUD, and tune responsive 3P framing (`dist = 3.55`, `pivotY = 1.40`, `lookOffsetY = -0.14`, `fov = 60°` on short landscape phones) while preserving all spring-arm collision protections.
  5. **Fullscreen installable PWA (`manifest.webmanifest`, `sw.js`, icons, `InstallBanner`):** Add zero-dependency PWA installability (`display: "fullscreen"`, `display_override: ["fullscreen", "standalone"]`, `start_url: "/#walk"`, 192px & 512px `any` + `maskable` PNG icons, `180×180` Apple touch icon, network-first Service Worker that never traps stale releases or intercepts cross-origin realtime traffic, iOS home-screen metadata, and tasteful dismissible EN/AR install prompt supporting `beforeinstallprompt` + manual instructions without locking orientation or cluttering the 3D walk canvas).
- **Why:** Live mobile viewport audit (`800×360` / `844×390`) showed the old `64px` header + `182px` debug card overlapped the virtual joystick by 20–50px, and real Android testing showed top/bottom browser chrome consuming ~35% of landscape height in a normal browser tab.
- **Alternatives:** Keeping the desktop header or claiming a normal web tab can hide browser chrome (rejected: browsers disallow forcing hidden address/nav chrome in normal tabs; installed fullscreen PWA is the standard sanctioned path on Android, with clean normal-browser and iOS standalone fallbacks).
- **Impact:** Zero HUD/joystick overlap or page scroll across `800×280`–`1365×768` in EN/AR and zero Chromium CDP PWA installability errors on live `AliiiS/museum-web`; Phase 1 remains IN PROGRESS pending physical Android browser + installed PWA testing.

### D19 — Phase 2 Parallel Waiver, Single-Level Generator, Salon Sizing & Tour Ordering (2026-12-18)
- **Decision:**
  1. **Parallel Waiver:** Supervisor (Claude) authorized Phase 2 pure logic planning & Step A implementation in parallel while Phase 1 remains `[~]` IN PROGRESS pending physical Android (normal browser + installed PWA) and iOS testing. Any bug surfaced by physical Android testing takes priority over Phase 2.
  2. **Single Level Only:** Phase 2 generates strictly single-level layouts (`minimap.levels = 1`, no 2nd floor, stairs, or ramps) because Phase 1 collision has no vertical movement; large collections scale horizontally via wings/grids, and multi-level/stairs moved to Parking lot.
  3. **Shapes, Media-Item Tiering & Caps:** Required shapes are `single`, `corridor`, `loop`, `hubSpoke`, and `grid` (`rotunda` mapped to `hubSpoke`; `spiral` deferred). Tier classification and walking caps depend strictly on `mediaItemCount = photoCount + videoCount` — never on auto-generated text walls, welcome/message/guestbook slots, or cinema screen slots: `0–8` `cozy`, `9–25` `small`, `26–80` `multi`, `81–200` `wings` (standard cap: max `5` door hops / `90 m` true shortest walking path on the `0.2 m` capsule-dilated `0.34 m` occupancy grid); `> 200` media items = `campus` (supervisor-approved cap: max `6` door hops / `140 m` true shortest walking path). Generated total slots always satisfy `slots >= photoCount + videoCount + textWallCount + 3 (+ 1 cinemaScreen if videos > 0)` without altering tier or cap. Infeasible combinations (including extreme `4.0 m` wall spacing with `2.5 m` low ceiling at `500` items) throw typed `LAYOUT_INFEASIBLE`.
  4. **Salon Double-Row Sizing:** Enabled only when `roomHeight >= 3.2 m`; artworks in salon rooms use smaller vertical slots (`maxHeight = 0.9 m`: row 0 at `y = 0.95 m`, row 1 at `y = 1.95 m`, giving `>= 0.45 m` floor clearance, `>= 0.10 m` vertical row gap, and `>= 0.80 m` ceiling clearance).
  5. **Walking-Tour Slot Order & Optional Bench Props:** `layout.slots` is emitted strictly in walking-tour order (lobby → main hall → galleries in path order → cinema → nooks → final message wall) for Phase 4 auto-arrange. Bench props (`layout.props` + bench colliders) are emitted only when the caller passes `benchPropId` from a loaded theme so no dangling prop references exist.
- **Why:** Keeps Phase 2 pure, deterministic, schema-compliant (`0` schema changes, `0` new dependencies), and physically walkable with Phase 1 collision without blocking progress while awaiting physical phone verification.
- **Alternatives:** Blocking Phase 2 until phone test completes (unnecessary for pure geometry logic) or building multi-level stairs before vertical collision exists (high bug risk).
- **Impact:** `@our-museum/layout` becomes a zero-dep, reusable pure package consumed by Step B (`#layout-debug`), Step C (`Walk it`), Phase 4 editor, and Phase 5 backend.

### D20 — Phase 2 Step C Instanced 3D Renderer, Dev-Only In-Memory Handoff & Unmodified Collision Confirmation (2026-12-18)
- **Decision:**
  1. **Instanced 1:1 Architecture:** Render generated single-level `MuseumLayout` structures (`GeneratedLayoutGeometry.tsx` + pure `generatedLayoutMeshData.ts`) via batched `THREE.InstancedMesh` layers derived 1:1 from `layout.rooms`, structural `layout.colliders` (walls + lintels), `layout.doors` trim, `layout.slots` placeholders, and optional `layout.props` benches (`12–17` total draw calls up to `500` photos + `30` videos, explicit GPU resource disposal on unmount, `frustumCulled={false}` for large campuses).
  2. **In-Memory Dev-Only Handoff:** Pass `MuseumLayout` from `#layout-debug` to `WalkDemo` strictly via in-memory Zustand state (`walkSession`, never in URL or Web Storage; only lightweight debugger input strings persist in `sessionStorage`). Gate `#layout-debug`, `GeneratedLayoutGeometry`, and `generatedLayoutMeshData` behind compile-time `import.meta.env.DEV` + `React.lazy()` so production `dist/` contains zero bytes of dev-only generator/debugger/walk code and ordinary `#walk` always loads `PHASE1_TEST_ROOM`.
  3. **Unmodified Phase 1 Collision Confirmed Sufficient:** External CPU microbenchmark of unmodified `resolveCapsuleMovement` + `resolveSpringArmCamera` measured `12.5 µs/frame` (`3p`, `13` colliders) to `76.0 µs/frame` (`500p + 30v`, `124` colliders — `0.076 ms/frame`). No spatial-grid broadphase or `collision.ts` modification is warranted at Phase 2 collider counts.
- **Why:** Keeps draw calls well under the 150 budget even at maximum 500-photo + 30-video campus scale, preserves exact visual-to-collider parity, avoids URL/storage bloat, and keeps the production bundle untouched.
- **Alternatives:** One Three.js mesh per wall/artwork slot (rejected: >600 draw calls on campus layouts) or adding a spatial-grid broadphase prematurely (rejected: collision is already `< 0.08 ms/frame` at `124` colliders).
- **Impact:** Completes Phase 2 end-to-end (generation → top-down debugger → playable 3D walk) cleanly ready for Phase 3 artwork rendering/streaming.

### D21 — Phase 3 Artwork System: Instanced 6-Style Frames, Pooled Spotlights, Distance-Hysteresis Streaming (KTX2 Deferred) & Global Max-2 Video Manager (2026-12-18)
- **Decision:**
  1. **Zero Schema & Zero Dependency Extension:** Build Phase 3 artwork rendering strictly on `@our-museum/shared` `MuseumArtwork`, `MuseumSlot`, and `ThemeFrameSchema` with zero new npm dependencies (pure Base83/DCT BlurHash decoder/encoder in `blurhash.ts`; data-driven 6-style catalog `gold`, `wood`, `thinModern`, `floral`, `polaroid`, `none` in `frameStyles.ts`).
  2. **Batched Frame Architecture + Pooled Spotlights:** Batch all static frame moldings (standard + metallic PBR buckets), mat/backing boards, floral/gold corner medallions, overhead spotlight lamp arms/heads, and translucent aimed spotlight cones into `THREE.InstancedMesh` layers, and pair them with a pool of `3` real shadow-less `THREE.SpotLight`s dynamically aimed in `useFrame` at the 3 artworks closest to the visitor (skipping duplicate lamp arms on salon bottom rows `row === 0` in rooms that have `row === 1`). Avoids WebGL max-light shader limits and real-time shadow-map overhead even at 500 artworks.
  3. **Progressive Texture Streaming (`TextureStreamManager`) & KTX2 Status:** Stream image artworks through `BlurHash -> Thumbnail (<= 15 m / exit 19 m) -> 1K (<= 7.5 m / exit 10.5 m) -> Unload` with atomic download/decode concurrency caps (`4` downloads, `2` decodes), `AbortController` stale cancellation + immediate GPU `.dispose()`, disposal of superseded BlurHash textures once Thumb/1K loads, and a `maxVisibleArtworkPlanes = 72` cap within `22 m` (farther artworks display their BlurHash DC color on the single-draw-call instanced `matBoards` layer, keeping 500-photo campuses at `69` draw calls — well under the `150` budget). **KTX2/Basis Universal** is NOT forced in Phase 3 because no `apps/media` transcoding pipeline or basis decoder bundle exists yet; `TextureStreamManager` uses a pluggable `TextureStreamLoader` interface so KTX2 can be wired cleanly in Phase 5/11 without changing streaming logic.
  4. **Centralized Global Video Manager (`VideoPlaybackManager`):** Manage all wall video artworks AND the dynamically detected `cinemaScreen` slot through one single manager enforcing `maxConcurrentPlaying <= 2` globally (pausing displaced videos BEFORE starting replacements), iOS-safe `muted = true` + `playsInline = true` startup, deliberate user-gesture unmute, poster-only far state (zero `<video>`/`VideoTexture` allocation), and safe fallback on rejected `play()` or codec errors.
  5. **Dev-Only Isolation Preserved:** Keep `#layout-debug`, `GeneratedLayoutGeometry`, `ArtworkLayer`, and `LookCloserModal` behind compile-time `import.meta.env.DEV` + `React.lazy()` during Phase 3 so production `dist/` stays clean until Phase 4/5 museum loading connects real user museums.
- **Why:** Achieves `<= 69` draw calls and `<= 54` active WebGL textures across 20 to 500 artworks with flat JS heap (`30.6–30.9 MB`) during walking on `100 photos + 5 videos`, zero schema churn, and zero external paid services or CDN dependencies.
- **Alternatives:** Mounting 100–500 real `THREE.SpotLight`s (rejected: exceeds WebGL uniform/light limits and stalls mobile GPUs), keeping all 500 artwork planes visible (measured `318` draw calls — rejected; visibility cap reduced it to `69`), or adding a third-party BlurHash/KTX2 npm package before `apps/media` encodes KTX2 (rejected: premature bundle bloat).
- **Impact:** Completes Phase 3 artwork rendering, progressive streaming, video/cinema playback, and bilingual EN/AR Look Closer while keeping `packages/layout`, `collision.ts`, and production bundle isolation intact.

### D22 — Phase 4 Creator Wizard: IndexedDB Local Storage Adapter (Phase 5 Seam), Client EXIF Strip, Bounded History & Code-Split Preview (2026-12-18)
- **Decision:**
  1. **Local Storage Adapter & Phase 5 Seam (`storageAdapter.ts`):** Define a clean `CreatorStorageAdapter` contract (`loadDraft`, `saveDraft`, `deleteDraft`, `putMediaBlob`, `getMediaBlob`, `deleteMediaBlobs`, `clearAll`) backed in Phase 4 by browser IndexedDB (`our-museum-creator-v1`, with `MemoryCreatorStorage` fallback for restricted/test environments). Phase 5 can add remote persistence & signed object-storage uploads behind this same adapter contract and `ArtworkMediaResolver` interface without rewriting any Creator Wizard UI or editor logic.
  2. **Guaranteed Client-Side EXIF/GPS Stripping (`mediaProcessor.ts`):** Re-encode uploaded images onto fresh `<canvas>` buffers (`<= 1024px` 1K `large` + `<= 256px` `thumb`) AND pass encoded JPEG bytes through a pure binary `stripJpegExifSegments()` filter removing APP1 (EXIF/GPS/XMP), APP2, APP13 (IPTC), and COM markers. Bounded upload concurrency (`3` files at once) keeps 100–500 photo batches responsive.
  3. **Arrangement & Bounded History Model (`arrangeEngine.ts`, `history.ts`):** Operate directly on real Phase 2 `MuseumLayout.slots` identifiers (`image`↔`image`, `video`↔`video`) with zero parallel layout engine; track meaningful edits (slot moves/swaps, removals, auto-arrange, frames, captions, favorites, voice notes) inside `BoundedHistory` capped at `40` snapshots to prevent unbounded memory growth, and require confirmation preview before auto-arrange replaces manual slot edits.
  4. **Zero Schema Changes & Zero New Dependencies:** Validate all 5 built-in theme packs against `@our-museum/shared` `ThemePackSchema`, project assigned draft artworks directly into `ArtworkSchema` for real 3D preview (`Walk it in 3D`), and code-split `CreatorWizard` (`38.22 kB` gzip) plus 3D preview layers (`ArtworkLayer`, `LookCloserModal`, `GeneratedLayoutGeometry`) via `React.lazy()` while keeping dev-only `#layout-debug` strictly excluded from production `dist/`.
- **Why:** Keeps private user photos strictly on-device until Phase 5 backend/auth exists, avoids fake server uploads, prevents browser memory bloat during long editing sessions, and reuses 100% of Phases 1–3 for genuine 3D museum walkthroughs.
- **Alternatives:** Storing base64 images in `localStorage` (rejected: hits 5 MB quota immediately on 20+ photos), adding an external EXIF or IndexedDB npm package (rejected: unnecessary bundle weight when Canvas + binary JPEG segment stripping + native IndexedDB cover every requirement with zero deps), or building a separate 3D preview renderer (rejected: duplicates Phase 1–3 and drifts from actual visitor experience).
- **Impact:** Completes Phase 4 end-to-end locally with zero regressions to Phases 0–3 and clean, minimal integration points for Phase 5 backend + share links.
