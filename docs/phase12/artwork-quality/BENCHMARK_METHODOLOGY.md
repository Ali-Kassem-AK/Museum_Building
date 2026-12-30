# Phase 12 — Benchmark Methodology & Reproducibility (`BENCHMARK_METHODOLOGY.md`)

**Objective:** Establish a fair, deterministic, repeatable before-and-after benchmark comparing the verified **Phase 11 baseline (`fd2b7db`)** against **Phase 12 (`phase12/artwork-quality-overhaul`)** using identical fixtures, routes, camera paths, viewports, browser binaries, and network conditions.

---

## 1. Environment & Explicit Software-Rendering Disclosure

| Field | Exact Value |
|---|---|
| **Baseline Commit** | `fd2b7db` (`phase11/hardening`) — built cleanly from an isolated temporary git worktree (`.tmp-phase11-baseline`) so baseline assets were never contaminated by Phase 12 edits |
| **After Codebase** | `phase12/artwork-quality-overhaul` (full Phase 12 pipeline, streamer, rendering, and viewer) |
| **Host OS & Runtime** | Windows (`win32`), Node.js `v24.14.1`, Python `3.x` (`Pillow`, `numpy`) |
| **Browser Engine** | Playwright Chromium `161.0.8219.4` (headless **ANGLE SwiftShader** software WebGL) |
| **Network Server** | Local deterministic Node HTTP fixture server (`scripts/benchmark-phase12.mjs`, port `8787`) serving pre-built `apps/web/dist` and exact baseline/after media variants with zero external CDN jitter |
| **Hardware vs Emulated Separation** | **CRITICAL:** All automated Playwright WebGL benchmarks run on **CPU software SwiftShader**, NOT physical smartphone GPUs (Adreno / Mali / Apple GPU). Software MSAA and rasterization frame times do NOT represent physical phone GPU FPS. Physical handsets are explicitly tracked as `PENDING / NOT TESTED` (`DEVICE_TEST_MATRIX.md`, `MANUAL_TESTS.md`). |

---

## 2. Deterministic 52-Photograph Synthetic Fixture Suite

Generated once via `python scripts/generate-phase12-fixtures.mjs` (zero personal photographs, zero copyrighted assets, 100% reproducible from fixed seeds):

| Category | Count | Dimensions / Characteristics | Purpose |
|---|---:|---|---|
| `portrait` | 10 | `2400×3200` to `3024×4032` (3:4 vertical) | Faces, eyes, catchlights, eyelashes, fine hair strands, smooth skin shading |
| `fine_text` | 10 | `3000×2000` to `3840×2160` | Crisp `9u–24u` typography, 1 px rules, high-contrast serif/sans edges |
| `high_freq` | 8 | `3200×2400` to `4032×3024` | Siemens stars, line-pair resolution charts, fabric weave, diagonal hatching |
| `color_checker` | 4 | `3000×2000` | 24-patch sRGB ColorChecker + neutral greyscale ramp for ΔE76 and wall color verification |
| `gradient` | 6 | `3200×2400` | Smooth sky/studio 8-bit tonal sweeps testing banding & compression artifacts |
| `high_low_key` | 6 | `3200×2400` | Bright snow/paper highlights and deep night shadows testing fog washout & contrast |
| `transparent` | 3 | `1024×1024` to `2000×2000` RGBA PNG | Semi-transparent soft edges & cutout alpha preservation (`hasAlpha: true`) |
| `exif_rotated` | 3 | `2400×3200` JPEG with EXIF Orientation `3`, `6`, `8` + synthetic GPS tags | Orientation baking + GPS/EXIF stripping proof |
| `low_res` | 2 | `480×360`, `640×480` | Verifies strict **zero upscaling** & honest resolution display |
| **Total** | **52** | **38 photos `> 2048 px` (`master` generated), 14 `<= 2048 px`** | Full-gallery scale across 6 rooms (`moroccan-riad`, `seed: 12001`) |

---

## 3. Fixed Test Profiles & Protocol

Every baseline and after run executes the exact same sequence on **`moroccan-riad`, seed `12001`, 52 photographs**:
1. Cold load into guest 3D museum (`0` prior browser cache) -> measure `initialMuseumLoadMs`, `timeToUsableMovementMs`, `timeToFirstVisiblePhotoMs`, `initialTransferredBytes`.
2. Walk standardized multi-room camera path stopping directly in front of artworks #1–#4 -> measure `timeToSharpNearbyPhotoMs`, capture exact wall screenshots (`*_wall_art_1..4.png`).
3. Collect steady-state `requestAnimationFrame` frame times (`avgFps`, `medianFrameMs`, `p95FrameMs`, `p99FrameMs`, `1% low FPS`), `PerformanceObserver` long tasks (`> 50 ms`), synthetic input-to-paint latency, JS heap (`performance.memory`), GPU texture count, estimated artwork GPU memory, draw calls, triangles, transferred bytes, request counts, failed image count, decode/upload timings, and settled placeholder count.
4. Tap artwork #1 to open Look Closer -> measure `lookCloserLoadMs`, `naturalWidth`, `naturalHeight`, capture `*_look_closer_art_1.png`.
5. Repeat **3 independent cold runs** per profile (reporting **median and `[min, max]` range**), followed by **1 warm-cache run** per profile, plus a **Slow 4G CDP-throttled run** (`1.6 Mbps` down, `750 kbps` up, `150 ms` RTT) on `midrange_android`.

### Emulated Device Profiles
- **`weak_android`:** `360×800 @ DPR 2`, touch/mobile, `deviceMemory: 2`, `hardwareConcurrency: 2`.
- **`midrange_android`:** `844×390 @ DPR 2.8125` (landscape mobile matching real user screenshots), touch/mobile, `deviceMemory: 4`, `hardwareConcurrency: 6`.
- **`highend_desktop`:** `1280×800 @ DPR 2`, desktop, `deviceMemory: 8`, `hardwareConcurrency: 8`.

---

## 4. Exact Reproducible Commands

```powershell
# 1. Generate 52 deterministic synthetic fixtures (stored in untracked .cache/phase12-fixtures)
node scripts/generate-phase12-fixtures.mjs

# 2. Run 120-pair empirical format study (JPEG / WebP / AVIF)
node scripts/format-study-phase12.mjs

# 3. Generate Phase 12 renditions & run full 52-fixture PSNR/SSIM/DSSIM/DeltaE76 + 6 comparison crops
node scripts/generate-phase12-after-renditions.mjs

# 4. Run Phase 11 baseline benchmark (requires Phase 11 dist built from commit fd2b7db)
node scripts/benchmark-phase12.mjs --mode baseline --dist <phase11-dist> --out docs/phase12/artwork-quality/baseline-raw.json

# 5. Run Phase 12 after benchmark (identical script, path, theme, seed, and fixture set)
node scripts/benchmark-phase12.mjs --mode after --dist apps/web/dist --out docs/phase12/artwork-quality/after-raw.json

# 6. Run 16-theme ColorChecker rendering regression audit
node scripts/audit-themes-color-phase12.mjs

# 7. Run 30-minute continuous memory & streaming soak across 6 rooms + repeated Look Closer cycles
node scripts/soak-phase12-30min.mjs --duration-sec 1800 --out docs/phase12/artwork-quality/soak-30min-raw.json

# 8. Run cross-browser Playwright E2E (Chromium phone/landscape/desktop, Firefox, WebKit)
npx playwright test tests/playwright/phase12-artwork-quality.spec.ts
```
