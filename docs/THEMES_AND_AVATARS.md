# Themes, Avatars & Emotes Guide (`docs/THEMES_AND_AVATARS.md`)

Reference guide for the data-driven Phase 9 theme pack system, stylized gallery-maquette avatar system, post-auth realtime profile sync, synchronized body emotes, and server-authoritative Hold hands protocol.

---

## 1. Theme Pack Architecture

### Directory layout
```text
apps/web/src/themes/
  packs/<theme-id>/theme.json      # Self-contained declarative theme pack
  runtime/
    registry.ts                    # Automatic import.meta.glob discovery (zero hardcoded lists)
    loader.ts                      # Lazy loader, schema validation, 2-theme LRU cache, disposal, fallback
    audioEngine.ts                 # Declarative WebAudio synthesizer (1.5 s crossfade, voice ducking)
  kit/
    textures.ts                    # Deterministic procedural canvas textures (512 px med/high, 256 px low)
    frames.ts                      # 10 frame profiles (flat, bevel, stepped, ogee, ornate-carved, ...)
    architecture.ts                # 12 walls, 14 floors, 12 ceilings, 12 openings (w/ doorway jamb liners), 9 columns, 0.25 m AO
    props.ts                       # 22 procedural prop kinds (suppressed when theme GLBs are active)
    anchorPlacement.ts             # Clearance-safe multi-room GLB placer (~2 m walkways, 2 m photo front clear, 1:1 colliders)
    ThemeGlbLayer.tsx              # Progressive GLB loader, GPU InstancedMesh batching, room-BFS loading, LOD0/LOD1 hysteresis
    skyAndParticles.tsx            # 4 skies + 6 instanced particle styles
    ThemedMuseumScene.tsx          # Declarative R3F renderer (zero per-theme if branches)
apps/web/public/themes/<theme-id>/
  preview.webp                     # Real-engine captured 4:3 card preview (800x600, <= 80 KB)
  models/*.glb                     # Blender 5.3 Cycles-baked Meshopt+WebP LOD0/LOD1 3D models
packages/shared/src/generated/
  themeManifest.json               # Build-time tiny metadata manifest shared with API & apps/ai
  themeManifest.ts                 # Typed manifest export
apps/ai/theme_manifest.json        # Mirrored manifest for Python AI service
```

### Pack fields (`packages/shared/schemas/theme.schema.json` & `packages/shared/src/theme.ts`)
Every `theme.json` defines:
- **Identity & i18n:** `themeId`, `version`, `name: { en, ar }`, `description: { en, ar }`, `category` (`classic | modern | cultural | dreamy`), `tags[]`, `occasions[]`, `preview` (`themes/<id>/preview.webp`).
- **Palette:** `primary`, `secondary`, `accent`, `wall`, `floor`, `ceiling`, `text`, `background` (all strict hex).
- **Materials & Architecture:** `wallKit` (`treatment`, `color`, `wainscotColor?`, `dadoHeightM?`), `floorKit` (`pattern`, `color`, `secondaryColor?`, `tileScaleM?`), `ceilingKit` (`type`, `color`, `trimColor?`, `ribColor?`), `openingKit` (`type`, `trimColor`, `glassTint?`), `columnKit` (`type`, `color`, `moduleM: 3.0`), `baseboard`, `furniture[]`.
- **Lighting & Sky:** `ambient`, `key` (or `sun`), `artworkSpot` / `artworkPool`, optional `fog`, `timeOfDay[]`, `shadows`, `mobile`, `sky` (`gradient | gradient-stars | garden-horizon | interior-clerestory`).
- **Frames:** `frames[]` with **exactly one** `isDefault: true`, chosen from `flat | bevel | stepped | ogee | ornate-carved | float | shadowbox | scroll-mount | tile-border | none`.
- **Props & GLB Placement (`anchorPlacement.ts` + `ThemeGlbLayer.tsx`):** Every theme combines architectural modules with `>= 20` unique Blender-modeled objects and `>= 7` sculptures placed deterministically across every room with strict gallery clearance rules: continuous `~2.0 m` walkable corridors through every room and doorway, `>= 2.0 m` clear viewing zone directly in front of every photo/slot, curated entry room (`<= 4` forward-framing objects ahead of spawn so the first view highlights framed memories), flush bare-wall mounting for wall-hung/relief models (mirrors, doors, windows, friezes, sconces), even distribution across all rooms, and 1:1 visual-to-collider parity (unrendered layout `col_prop_*` bench colliders are stripped when a theme pack is active; flat rugs and high wall/ceiling items have zero floor colliders). Repeated static GLB models share GPU `THREE.InstancedMesh` batches, and rooms load progressively via room-adjacency BFS with far-room culling (`>= 3` room hops and `> 28 m`).
- **Particles & Audio:** optional `particles` (`petals | fireflies | stars | dust-motes | embers | none`); declarative `audio.recipe` (`droneHz`, `noiseBed`, `notesHz[]`, `intervalSec`, `eventKind`, `gain`) synthesized cleanly via WebAudio (starts after user gesture, 1.5 s crossfade, ducks to 30% during voice, suspends when tab hidden, disposed on scene destroy).
- **Layout preferences & Budgets:** `layout { shapes[], roomHeight, corridorWidth, artSpacing, ceilingStyle, indoor }`, `budgets { downloadKB, textureMB, triangles, drawCalls }`, and `assets[]` (`id`, `type`, `source`, `license`, `status`).

### Discovery & Adding a New Theme Without Code Edits
1. Create `apps/web/src/themes/packs/<new-theme-id>/theme.json` following `theme.schema.json` using the declarative vocabulary above (pick a unique `(floorKit.pattern, ceilingKit.type, openingKit.type)` combination).
2. Add or capture its `apps/web/public/themes/<new-theme-id>/preview.webp` (800×600 4:3, `<= 80 KB`) via `node scripts/capture-theme-previews.mjs`.
3. Run `pnpm run generate:themes` to refresh the tiny build-time metadata manifest (`themeManifest.json`) consumed by the Look picker, `@our-museum/shared`, API Worker, and `apps/ai`.
4. Run `pnpm run validate` — `scripts/validate-themes.mjs` verifies schema, unique IDs, EN+AR text, hex colors, lighting ranges, exactly one default frame, `>= 1.6:1` frame-to-wall contrast, file existence, no path traversal, no external URLs, valid audio recipe, license (`original` / `CC0` / `CC-BY-4.0`), zero `placeholder` assets, and `<= 350 KB` gzip download budget.
No TypeScript or renderer edits are required; `import.meta.glob` discovers the new folder automatically, lazy-loads it on demand, and renders it in Creator preview, Look picker, 3D Preview modal, Published Guest view, Multiplayer, and Selfie.

### Procedural Assets, Licensing & Budgets
- All 16 bundled themes generate wall/floor/ceiling textures procedurally on `<canvas>` (512 px on medium/high, 256 px on low), seeded deterministically and cached with a 2-theme LRU cache that disposes older geometries, materials, textures, and audio nodes.
- Every bundled asset carries license `"original"` with zero third-party copyrighted textures or audio files (see [CREDITS.md](./CREDITS.md)).
- Hard budgets (B3 & Part 4): `<= 3.5 MB` high/med (`<= 1.4 MB` low tier, LOD1), `<= 192 MB` texture memory (`<= 96 MB` low), `120k..300k` visible entrance triangles med (`<= 130k` low), `< 150` draw calls, `>= 20` unique modeled objects and `>= 7` sculptures (`>= 25k` hero, `>= 8k` other sculptures) with EN+AR placards in every theme. All 16 themes (including Theme 16 `ottoman-turkish-palace` / Turkish Palace / القصر التركي) include Blender 5.3 Cycles-baked meshopt GLB packs (`apps/web/public/themes/<id>/models/*.glb`), `anchorPlacement.ts` deterministic multi-room placement, `ThemeGlbLayer.tsx` 3-stage progressive loading + hysteresis LOD0/LOD1 swap + ref-counted GPU caching, and `SculptureCloserModal.tsx` tap-to-inspect close-up view sharing the walk WebGL context.
- Stage 4 B10 Blender avatars (`tools/blender/avatars/build_avatars.py`, `export_modular_parts.py`) export 4 showcase GLBs (`<= 8,320 tris`) plus 5 single-primitive (`1 prim = 1 draw call`) `COLOR_0` vertex-color-masked runtime GLBs (`part_head_male`, `part_head_female`, `part_hand_l`, `part_hand_r`, `part_shoe`), mounted live inside `AvatarFigure.tsx` via `blenderAvatarParts.ts` (`13 draw calls <= 14`) with instant procedural fallback.

---

## 2. Stylized Avatar System

### Schema, Options & Presets (`packages/shared/src/avatar.ts`)
- **Bases:** `male` (`1.70 m`), `female` (`1.66 m`), head-to-body ratio `~1:5.5`, matte gallery-maquette look with soft vertex shading, simple dot eyes, subtle brows, small mouth line.
- **Skin tones (8):** `#F6D9C4`, `#EBC2A0`, `#DDA87E`, `#C68B62`, `#A86F4C`, `#8A5538`, `#6B3F2A`, `#4A2C1E`.
- **Hair colors (8):** `#141110`, `#2E1F16`, `#5A3A24`, `#8A5A32`, `#B98B4E`, `#D9BE86`, `#8E3B22`, `#9A9790`.
- **Outfit colors (10):** `#1D1B19`, `#F2EEE6`, `#8E2F2F`, `#2F4B6E`, `#3F5E4A`, `#B07D3A`, `#6D5A7E`, `#A8626A`, `#5C6B73`, `#C9B79C`.
- **Hair styles:** Male (5): `m-short-crop`, `m-side-part`, `m-curly`, `m-waves-medium`, `m-buzz`. Female (5 + head covering): `f-long-straight`, `f-bob`, `f-ponytail`, `f-curly-full`, `f-bun`, `f-hijab` (uses the outfit color picker for its own `hijabColor`).
- **Outfits:** Male (5): `m-knit-trousers`, `m-blazer`, `m-shirt-rolled`, `m-long-coat`, `m-hoodie`. Female (5): `f-midi-dress`, `f-blouse-trousers`, `f-long-coat`, `f-knit-skirt`, `f-abaya-modern`. Trousers and shoes derive harmonious neutrals automatically.
- **Presets (6 per base):** `Gallery evening`, `Weekend`, `Classic`, `Soft`, `Bold`, `Winter`. Legacy documents with only `{ base }` (or `boy_01`/`girl_01`) resolve cleanly to `m-classic` / `f-classic`.
- **Single shared 3D builder (`apps/web/src/avatar/AvatarFigure.tsx` & `avatarGeometry.ts`):** 17-node bone hierarchy (`root`, `hips`, `spine`, `chest`, `head`, `upperArm/forearm/hand L/R`, `thigh/shin/foot L/R`), `<= 12` draw calls and `<= 4,000` triangles per avatar, 1 shared matte vertex-colored material, LRU geometry cache + disposal, zero allocations in `useFrame`. Powers local rig, remote rig, Creator customizer, Guest customizer, and live Selfie.

### Persistence & Realtime Profile Sync Flow
- **Creator:** Persisted in IndexedDB draft (`CreatorDraft.hostCharacter`) via normal autosave and serialized into `museum.characters.host` on publish.
- **Guest:** Stored strictly per visit in `sessionStorage` (`om_guest_avatar_v1:<museumId>`); survives page refresh and realtime reconnects, never writes to the remote museum document, and never appears in URLs or share tokens.
- **Realtime `profile` message:** Sent immediately after WebSocket ticket authentication and on live mid-walk edits. Strictly validated via `AvatarAppearanceSchema` (enums + palette-only hexes + unknown keys stripped + sanitized `displayName <= 24` chars), capped at `1 KB`, rate-limited to `1 per 2 s`, stored on the WebSocket attachment AND persisted in SQLite `rt_disconnected_participants.avatar_json` for join and reconnect replay. Role, `museumId`, and permissions come exclusively from the signed HMAC ticket.

---

## 3. Emotes & Hold Hands Protocol

### Synchronized Body Emotes (`apps/web/src/avatar/emoteAnimations.ts`)
Driven identically on local and remote avatars from `(emoteId, startedAt)` with 200 ms eased blend in/out, 1/s rate limit, and automatic movement cancel (`sit` stands smoothly over 350 ms without moving the player collider or camera collision):
- `wave` (`2.2 s`): right upper arm raises `~140°`, forearm swings `±25°` three times, head tilts `6°`.
- `heart` (`2.4 s`): hands meet at chest, chest leans `5°`, 3 instanced `#8E2F2F` 3D heart meshes rise `0.5 m` and fade.
- `happy` (`1.6 s`): two `6 cm` hops, arms lift to `60°`, head lifts.
- `dance` (loop, max `12 s`, `100 BPM`): hips sway `±8 cm`, weight shifts, alternating arms, head counter-tilt, stops cleanly on the beat.
- `sit` (until cancelled): hips lower `0.45 m`, thighs to `90°`, hands on knees; sits neatly on any bench within `0.6 m`, otherwise cross-legged on the floor.

### Server-Authoritative Hold Hands (`packages/shared/src/museumRealtime.ts` & `apps/realtime-edge/src/museumRoom.ts`)
- **States:** `idle`, `requesting`, `incoming`, `holding`.
- **Messages:** `hold_request`, `hold_respond { requestId, accept }`, `hold_cancel`, `hold_end` -> server emits personalized `hold_state { status, requestId, requesterParticipantId, targetParticipantId, expiresAt, reason }`.
- **Rules enforced server-side:** Only `targetParticipantId` may accept (spoofed acceptance rejected); request & accept require authoritative distance `<= 1.6 m` and clear line-of-sight; max 1 pending request per room (crossing requests coalesce into a single incoming request); expires after `15 s`; rate-limited to `3 requests per 30 s`; auto-ends when `> 2.2 m` for `0.8 s`, wall separates players, either starts `sit`/`dance`, disconnects, or room closes.
- **Arm-reach IK:** Nearer arms reach toward the shared midpoint between the two avatars using clamped two-bone aim; relaxes smoothly when out of reach.
- **UI:** Compact `ReactionsSheet` (`<= 40%` height, 3×2 grid of `72 px` tiles with custom `24 px` Lucide-style icons, disabled Hold hands explains `"Move closer"`), opened from Menu Sheet, long-press Menu shortcut, or desktop keys `1`–`6`.

---

## 4. How to Test
```bash
pnpm run validate          # JSON schema, all 16 themes, WCAG AA contrast, zero inline styles
pnpm run verify:richness   # Part 4 richness floors across all 16 themes
pnpm run test:stability    # Part 1 360-degree + walk-through vanishing stability across 16 themes x 3 tiers
pnpm run typecheck         # All 9 workspaces
pnpm run lint              # ESLint (0 errors, 0 warnings)
pnpm run test              # Vitest across shared, layout, ui, api, api-edge, realtime, realtime-edge, web
pnpm run build             # Production bundles
node scripts/check-budgets.mjs
pytest apps/ai/test_ai.py && pytest apps/media/test_media.py
node scripts/verify-phase9-ui.mjs
node scripts/run-lighthouse.mjs
npx playwright test
python tests/e2e/phase9_themes_avatars_e2e.py --live-ai-smoke
```
