# `@our-museum/shared`

The single shared contract package for **Our Museum**, consumed by `apps/web`, `apps/api`, `apps/api-edge`, `apps/realtime`, `apps/realtime-edge`, `packages/layout`, `packages/ui`, and mirrored to `apps/ai/theme_manifest.json`.

## Files
| Path | What it is |
|---|---|
| `schemas/museum.schema.json` | Canonical museum JSON Schema (draft 2020-12): meta, theme ref, layout (rooms, walls, doors, colliders, slots, spawn points, minimap), artworks, wall texts, guestbook, audio notes, characters, settings |
| `schemas/theme.schema.json` | Declarative theme pack JSON Schema (palette, lighting, sky, architecture kits, frames, props, GLB models, particles, WebAudio recipes, budgets, licensed asset manifest) |
| `src/museum.ts` / `src/theme.ts` | Zod mirrors of the museum & theme schemas |
| `src/avatar.ts` | Stylized avatar schema (`male`/`female`, 8 skin tones, 8 hair colors, 10 outfit colors, 11 hair styles incl. `f-hijab`, 10 outfits, 6 presets/base) |
| `src/wallText.ts` | 11 data-driven wall-text visual styles & 9 occasion templates (EN + AR) |
| `src/museumRealtime.ts` / `src/realtime.ts` | Realtime WebSocket protocol v2 (`auth`, `pose`/`poses`, `profile`, `emote`, `hold_*`, `chat`, `guestbook_*`) |
| `src/api.ts` & `src/ai.ts` | API REST payloads, signed media/ticket types, and AI recommendation schemas |
| `src/generated/themeManifest.{json,ts}` | Build-time metadata manifest for all 16 themes (`pnpm run generate:themes`) |
| `examples/` | Valid sample `museum.example.json` and sample theme fixture |
| `scripts/validate.mjs` | Ajv strict JSON Schema validation + cross-reference checks (`pnpm run validate`) |

## Conventions (also in the schema description)
- Meters and degrees. Y up, right-handed. 2D points are `[x, z]`.
- `rotationY`: 0 faces +Z, 90 faces +X, 180 faces -Z, 270 faces -X.
- Collider boxes: `size = [thickness, height, length]` with the long axis along local Z at rotationY 0.
- No URLs, share tokens, or passcodes inside a museum document. Media is referenced by `mediaId` and served via short-lived signed URLs.
- Text is `{ "en": "...", "ar": "..." }` (at least one language).

## Rules JSON Schema can't express (the validator checks them; mirror them in zod)
1. All ids unique within their list (rooms, walls, doors, connectors, colliders, slots, placed props, spawn points, artworks, wall texts, guestbook entries, audio notes, and theme assets/frames/props); every `roomId` / `wallId` / `slotId` / `artworkId` / `fromRoomId` / `toRoomId` / `propId` reference exists.
2. One item per slot. Image/video artworks only in `image` / `video` / `any` slots; wall texts only in `text` / `any` slots.
3. `artwork.frameStyleId`, every theme asset reference (`kit.*`, `frames`, `props`, `audio.music/ambient/footsteps`, `previewAssetId`, `lighting.lightmapAssetId`, `skybox.assetId`), and `settings.music.trackId` / `settings.ambientId` must exist in the loaded theme.
4. `artwork.audioNoteId` <-> `audioNote.artworkId` must link bidirectionally.
5. `wallTexts.length <= generation.inputs.textWallCount`, photos <= `photoCount`, videos <= `videoCount`, and total slots >= `photoCount + videoCount + textWallCount`.
6. At least one lobby, a host and a guest spawn point; a cinema room if videos are enabled (`videosEnabled: true` requires `videoCount >= 1`).
7. Guestbook entries only on a slot with `special: "guestbook"`.
8. Theme `lighting.fog.far > lighting.fog.near`, and `theme.frames` must have exactly one frame with `default: true`.

## Validation status
Run `pnpm run validate` from the repo root (or `pnpm --filter @our-museum/shared test`) to verify Ajv draft 2020-12 strict schemas, Zod mirrors, cross-reference invariants, and all 16 bundled theme packs.
