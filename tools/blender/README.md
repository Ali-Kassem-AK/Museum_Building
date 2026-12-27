# Our Museum — Reproducible Blender 5.3 Asset & Render Pipelines

This directory contains three headless Blender 5.3 + Cycles Python pipelines (all offline build tools — nothing from Blender runs at runtime in the browser):

1. **Landing Hero & Editorial Renders (`build_gallery.py`, `build_characters.py`, `build_girl_plates.py`, `render.py`, `export_images.mjs`)** — responsive AVIF/WebP hero stills and social preview plates.
2. **Phase 9 Theme GLB Packs (`phase9_lib/` + `themes/<theme-id>/`)** — Cycles-baked PBR Meshopt+WebP LOD0/LOD1 `.glb` architectural modules, heroes, sculptures, and props for all 16 museum themes (`apps/web/public/themes/<theme-id>/models/*.glb`), validated against triangle/texture/size budgets (`scripts/verify-theme-richness.mjs`).
3. **Phase 9 Stylized Avatars (`avatars/build_avatars.py`, `avatars/export_modular_parts.py`)** — 4 showcase GLBs plus 5 single-primitive `COLOR_0` vertex-color-masked modular runtime GLBs (`apps/web/public/avatars/`).

## One-command hero regeneration

From the repository root (requires Blender 5.3+ and `pnpm install`):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/render.py -- --all --width 3200 --height 2000 --samples 160 --bit-depth 16
node tools/blender/export_images.mjs --preset late-afternoon
node scripts/capture-theme-previews.mjs
node scripts/capture-character-portraits.mjs
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/build_girl_plates.py
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/render.py -- --walk-together --width 1600 --height 1000 --samples 224 --bit-depth 16
```

Or render a single preset quickly for preview:

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/render.py -- --preset late-afternoon --width 1280 --height 800 --samples 32 --bit-depth 8
```

## Scene specifications

- **Palette:** Matte plaster `#F7F4EE`, pale European oak floor matching `#EFEAE2`, dark ink matte frames `#1D1B19`, and a single woven oxblood `#8E2F2F` wool-linen bench cushion.
- **Camera:** 36–40 mm equivalent, eye height `1.60 m`, slightly off-center one-point perspective, level horizon (`0°` roll, `90°` pitch).
- **Lighting:** Three presets (`morning`, `late-afternoon`, `dusk`) combining directional daylight through deep recessed right-wall window bays and a baffled skylight coffer. No lens flare, no bloom, no vignette.
- **Render:** Cycles GPU (OptiX / CUDA fallback to CPU), 160 samples + OpenImageDenoise (`RGB_ALBEDO_NORMAL`), AgX view transform (`AgX - Base Contrast`), 3200x2000 16-bit PNG masters (stored in gitignored `tools/blender/masters/`).
- **CC0 Artworks:** Framed plates are sourced from `tools/blender/assets/cc0_plates/` and credited in `tools/blender/assets/cc0_plates/ATTRIBUTION.json` and `docs/CREDITS.md`.
- **Responsive Exports (`export_images.mjs`):**
  - `apps/web/public/hero/hero-desktop-{1600,1200}.{avif,webp}` (16:10)
  - `apps/web/public/hero/hero-tablet-1200.{avif,webp}` (4:3)
  - `apps/web/public/hero/hero-phone-{720,540}.{avif,webp}` (4:5, strictly `<= 80 kB`)
  - `apps/web/public/og-share.jpg` (1200x630 social share card)
  - `docs/redesign/alternates/` (unchosen lighting options archived for optional future swap)
