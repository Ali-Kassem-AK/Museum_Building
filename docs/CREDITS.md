# Credits & Open-License Attributions (`docs/CREDITS.md`)

All visual assets, procedural geometry, icons, photography plates, and web fonts used in **Our Museum** are original or openly licensed. Zero copyrighted logos, characters, artwork, or lyrics are included.

## UI Chrome Typography — Self-Hosted Subsetted WOFF2 (SIL Open Font License 1.1)
Served statically from `apps/web/public/fonts/` with zero runtime calls to Google Fonts:
- **Fraunces** (English display & wordmark) — Undercase Type / Phaedra Charles & Flavia Zimbardi (OFL-1.1)
- **Inter** (English UI, body & tabular numerals) — Rasmus Andersson (OFL-1.1)
- **Amiri** (Arabic display) — Khaled Hosny (OFL-1.1)
- **IBM Plex Sans Arabic** (Arabic UI & body) — IBM / Bold Monday (OFL-1.1)

## 3D Wall-Text Typography — On-Demand Loader (SIL Open Font License 1.1)
Loaded lazily strictly for 3D gallery wall lettering (`apps/web/src/wallText/fontLoader.ts`):
- **Playfair Display** — Claus Eggers Sørensen (OFL-1.1)
- **Caveat** — Pablo Impallari (OFL-1.1)
- **Nunito** — Vernon Adams, Cyreal, Jacques Le Bailly (OFL-1.1)
- **Plus Jakarta Sans** — Tokotype (OFL-1.1)
- **Cairo** — Mohamed Gaber (OFL-1.1)
- **Amiri** — Khaled Hosny (OFL-1.1)
- **Aref Ruqaa** — Khaled Hosny, Abdullah Aref (OFL-1.1)
- **Marhey** — Mohamed Gaber (OFL-1.1)

## Iconography
- **Lucide Icons** (`lucide-react`, tree-shaken per-icon imports, stroke width `1.5`) — Lucide Contributors (ISC License)

## Pre-Rendered Still Imagery & CC0 Gallery Plates (Tools / Blender 5.3 Cycles)
- **Gallery Hero & Static Fallback Character Studio Portraits:** Original procedural 3D scenes authored in Python (`tools/blender/build_gallery.py`, `tools/blender/build_characters.py`, `tools/blender/render.py`, `tools/blender/export_images.mjs`) and rendered via Blender 5.3 Cycles. *(Note: As of Phase 9, all 15 Look-step theme card previews `apps/web/public/themes/<id>/preview.webp` are captured directly from the live Three.js/R3F engine via `scripts/capture-theme-previews.mjs`, replacing the earlier 5 Blender theme stills.)*
- **CC0 Framed Plates** (`tools/blender/assets/cc0_plates/`, Public Domain / CC0 1.0 via Wikimedia Commons):
  - `plate_01_coast.jpg` — *Leigh-on-Sea beach sunset* by Joshua Fuller (CC0)
  - `plate_02_mountain.jpg` — *Amazing sunset* by Alexandre Godreau (CC0)
  - `plate_03_sea.jpg` — *Beauty Of Andamans* by Luc Bennet (CC0)
  - `plate_04_floral_grey.jpg` — *Flowers in a vase with water and grey background* (CC0 / Public Domain)
  - `plate_05_floral_vase.jpg` — *Flowers in a Blue Vase* by Adolphe Monticelli, Metropolitan Museum of Art Open Access (CC0)

## 3D Geometry, Procedural Theme Packs, Avatars, Wall-Text Decorations & Audio
- All 15 declarative Phase 9 theme packs (`apps/web/src/themes/packs/*/theme.json`), procedural canvas surface textures (12 wall treatments, 14 floor patterns, 12 ceiling types), 10 frame profiles, 22 instanced architectural props, 4 skies, 6 particle styles, and declarative WebAudio soundscapes are 100% original code (`license: "original"`) authored for Our Museum.
- All stylized gallery-maquette male & female avatar geometries (11 hair styles including `f-hijab`, 10 outfits, 6 presets per base), synchronized body emote animations, 3D instanced rising heart meshes, Hold hands arm-reach IK, 11 Canvas2D wall-text visual styles, and custom Lucide-style reaction/style SVG icons are 100% original code created for Our Museum.

## Phase 9 Part B — Blender 5.3 Original 3D Theme Asset Packs
- **Egyptian Temple (`egyptian-temple`, 20 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/egyptian-temple/`) using shared B4 PBR materials (`tools/blender/phase9_lib/materials.py`) and B5/B2 pipeline (`recipes.py`, `statues.py`, `pipeline.py`). Assets: `egy_wall`, `egy_column`, `egy_pylon_door`, `egy_ceiling`, `egy_floor`, `egy_colossus_l`, `egy_colossus_r`, `egy_sphinx`, `egy_cat`, `egy_obelisk`, `egy_jars`, `egy_brazier`, `egy_bench`, `egy_baskets`, `egy_offering_table`, `egy_boat_model`, `egy_palm`, `egy_frame_1`, `egy_frame_2`, `egy_frame_3`. (CC0 audit: SMK Open API timed out from build host; Poly Haven returned 0 Egyptian/Sphinx scans.)
- **Grand Classic Gallery (`grand-gallery`, 17 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/grand-gallery/`, Blender 5.3.1; Medici urn hero per B6.1 fallback `P9-D13`).
- **Greek and Roman Marble (`greek-roman-marble`, 16 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/greek-roman-marble/`, Blender 5.3.1; winged volute krater hero per B6.2 fallback `P9-D13`).
- **Renaissance Palazzo (`renaissance-palazzo`, 17 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/renaissance-palazzo/`, Blender 5.3.1; tiered bronze candelabrum hero per B6.3 fallback `P9-D13`).
- **Gothic Cathedral (`gothic-cathedral`, 16 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/gothic-cathedral/`, Blender 5.3.1; stained-glass rose window hero, zero religious figures).
- **White Cube (`white-cube`, 13 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/white-cube/`, Blender 5.3.1; continuous marble ribbon loop hero).
- **Industrial Loft (`industrial-loft`, 18 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/industrial-loft/`, Blender 5.3.1; true-tooth kinetic gear sculpture hero).
- **Art Deco (`art-deco`, 16 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/art-deco/`, Blender 5.3.1; stepped fountain-vase hero per B6.7 fallback `P9-D13`).
- **Scandinavian Cozy (`scandinavian-cozy`, 19 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/scandinavian-cozy/`, Blender 5.3.1; tall ceramic tiled kakelugn stove hero).
- **Islamic Geometric Courtyard (`islamic-geometric-courtyard`, 20 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/islamic-geometric-courtyard/`, Blender 5.3.1; pure geometry only — zero figures, animals, or sacred text).
- **Japanese Zen (`japanese-zen`, 20 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/japanese-zen/`, Blender 5.3.1; five-tier granite pagoda lantern & raked-gravel garden hero).
- **Moroccan Riad (`moroccan-riad`, 18 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/moroccan-riad/`, Blender 5.3.1; tiled zellige wall fountain hero, zero statues).
- **Cherry Blossom Garden (`cherry-blossom-garden`, 20 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/cherry-blossom-garden/`, Blender 5.3.1; great sakura tree hero & vermilion arbor).
- **Starry Night (`starry-night`, 16 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/starry-night/`, Blender 5.3.1; celestial brass orrery hero, zero painting imitation).
- **Cozy Cottage (`cozy-cottage`, 19 GLB assets, `license: "original"`):** Authored in Python (`tools/blender/themes/cozy-cottage/`, Blender 5.3.1; fieldstone hearth fireplace hero & woven basket fallback).
- **B10 Stylized Avatars (`apps/web/public/avatars/`, 4 showcase + 5 modular single-primitive vertex-masked GLBs, `license: "original"`):** Authored in Python (`tools/blender/avatars/build_avatars.py`, `export_modular_parts.py`, Blender 5.3.1).



