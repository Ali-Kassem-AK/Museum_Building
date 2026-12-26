# Phase 9 Step 1.2 — Performance Foundation Benchmark (`BEFORE` vs `AFTER`)

**Test Scene:** Same seeded 40-photo museum (`photoCount: 40`, `videosEnabled: false`, `seed: 202640`, generated via `#layout-debug` -> Walk it 3D).
**Environment:** Headless Chromium (Playwright) with SwiftShader software WebGL (`--use-gl=angle --use-angle=swiftshader`). **Note:** These are software-rendered headless measurements — NOT physical phone GPU results (`NOT TESTED` on physical handset).

## Measured Results (`BEFORE` vs `AFTER` P-01, P-02, P-03 & Quality Tiers)

| Profile | Phase | Effective Tier | DPR | Canvas px | Avg FPS | Current FPS | Frame Time | Draw Calls | Triangles | WebGL Textures (Streamed GPU) | JS Heap |
|---|---|---|---:|---|---:|---:|---:|---:|---:|---|---:|
| Low Phone Portrait (`390x844`, 3x, 4GB/4c) | BEFORE | none | 2.00 | `780×1688` | 12 | 12 | 115.9 ms | 19 | 5,716 | 6 (30) | 35.6 MB |
| Low Phone Portrait (`390x844`, 3x, 4GB/4c) | **AFTER** | `low` | **1.25** | `487×1055` | **55** | **62** | **16.0 ms (-86%)** | 19 | 5,716 | 6 (29, 768 px cap) | **29.8 MB** |
| Low Phone Landscape (`844x390`, 3x, 4GB/4c) | BEFORE | none | 2.00 | `1688×780` | 8 | 5 | 124.3 ms | 37 | 5,762 | 25 (30) | 31.6 MB |
| Low Phone Landscape (`844x390`, 3x, 4GB/4c) | **AFTER** | `low` | **1.25** | `1055×487` | **44** | **47** | **21.0 ms (-83%)** | 37 | 5,762 | 24 (29, 768 px cap) | **29.8 MB** |
| Desktop High (`1280x720`, 2x, 8GB/8c) | BEFORE | none | 2.00 | `2560×1440` | 4 | 2 | 640.3 ms | 35 | 5,758 | 23 (30) | 37.8 MB |
| Desktop High (`1280x720`, 2x, 8GB/8c) | **AFTER** | `high` | **1.50** | `1920×1080` | **6** | **5** | **195.9 ms (-69%)** | 35 | 5,758 | 23 (30, 1024 px cap) | 37.8 MB |

## What Changed in Step 1.2
- **Unified quality module (`apps/web/src/walk/qualityTier.ts`):** `low` (`deviceMemory <= 4 || hardwareConcurrency <= 4 || Save-Data`), `medium` (touch default), `high` (desktop).
- **P-01:** `<Canvas dpr={qualityConfig.dpr}>` capped to `[1, 1.25]` on low tier and `[1, 1.5]` on medium/high.
- **P-02:** Near gallery artwork textures capped to `768 px` on low tier (`downscaleCanvasToMaxEdge` + `renderProceduralArtworkCanvas`), with 20% tighter far-room unload radius.
- **P-03:** `MeshLambertMaterial` on low tier in `GeneratedLayoutGeometry` and `ArtworkLayer`, `shadows={false}` on `<Canvas>`, and pooled dynamic `SpotLight`s disabled on low/medium tiers.
- **Adaptive step-down (`AdaptiveQualityMonitor`):** Drops one tier when 4 s average frame time exceeds 36 ms; never oscillates upward within the same session.
- **Manual Menu control:** `Graphics: Auto / Smooth / Detailed` (`SegmentedControl`) added to `HudMenuSheet.tsx` in EN & AR, persisted under `om_graphics_mode_v1`.
- **Portrait & Landscape Walk Verified:** Both `390x844` portrait and `844x390` landscape mounted the full 3D canvas with `landscapeGateActive: false`.
