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
- **Gallery Hero, 5 Theme Previews & 2 Character Studio Portraits:** Original procedural 3D scenes authored in Python (`tools/blender/build_gallery.py`, `tools/blender/build_characters.py`, `tools/blender/render.py`, `tools/blender/export_images.mjs`) and rendered via Blender 5.3 Cycles.
- **CC0 Framed Plates** (`tools/blender/assets/cc0_plates/`, Public Domain / CC0 1.0 via Wikimedia Commons):
  - `plate_01_coast.jpg` — *Leigh-on-Sea beach sunset* by Joshua Fuller (CC0)
  - `plate_02_mountain.jpg` — *Amazing sunset* by Alexandre Godreau (CC0)
  - `plate_03_sea.jpg` — *Beauty Of Andamans* by Luc Bennet (CC0)
  - `plate_04_floral_grey.jpg` — *Flowers in a vase with water and grey background* (CC0 / Public Domain)
  - `plate_05_floral_vase.jpg` — *Flowers in a Blue Vase* by Adolphe Monticelli, Metropolitan Museum of Art Open Access (CC0)

## 3D Geometry, Wall-Text Decorations & Audio
- All museum rooms, frames, placeholder avatars, 11 Canvas2D wall-text visual styles, 3D accents (string lights, balloons, floral badges, confetti, carved slabs), and procedural Web Audio footsteps/ambient pads are 100% original code created for Our Museum.
