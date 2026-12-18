# museum-contract-kit

The starting contract for "Our Museum". Drop these folders into the repo at `packages/shared/` (or copy `schemas/` to `packages/shared/schemas/` and `examples/` to `packages/shared/examples/`).

## Files
| File | What it is |
|---|---|
| `schemas/museum.schema.json` | The one document every service shares: meta, theme ref, layout (rooms, walls, doors, colliders, slots, spawn points, minimap), artworks, wall texts, guestbook, audio notes, settings |
| `schemas/theme.schema.json` | A theme pack as pure data (palette, lighting, skybox, kit, frames, props, particles, audio, fonts, layout preferences, budgets, licensed asset manifest) |
| `examples/theme.cherry-blossom-garden.json` | First sample theme. Asset files are listed as `placeholder` — the agent/asset lab creates the real ones |
| `examples/museum.example.json` | A tiny valid museum (lobby + gallery, 3 photos, 2 wall texts, 1 guestbook entry) |
| `scripts/validate.mjs` | Schema validation + cross-reference checks. Run: `npm install && npm run validate` |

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

## Not covered yet (next tasks for the agent)
- `textStyles` schema (wall-text styles such as golden_engraved, neon, flower_wreath) — the example uses style ids that don't have a definition file yet.
- `emotes` and `avatarParts` schemas.
- Realtime message protocol (Colyseus room state) and API request/response schemas.
- Theme "occasion templates" (Birthday/Valentine/...) as a separate JSON file.

## Validation status
Verified by running `scripts/validate.mjs` with Ajv 8 (draft 2020-12, strict mode): the example museum and theme pass, and three deliberately broken museums (unknown slot, videos disabled but videoCount > 0, unsupported language) are rejected. Wall colliders in the example were computed from the walls by script, not by hand.
