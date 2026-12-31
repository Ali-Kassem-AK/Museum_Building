# Phase 11 — Performance Baseline (`docs/phase11/PERFORMANCE_BASELINE.md`)

**Measured before any Phase 11 performance code changes.**  
**Commit:** `1e497bcf8655678c988677da3a0a30d9e705466c` (base of `phase11/hardening`)  
**Command:** `node scripts/benchmark-phase11.mjs --out docs/phase11/baseline-raw.json --runs 3`  
**Raw Evidence:** `docs/phase11/baseline-raw.json`  
**Environment:** Windows 11, Node `v24.14.1`, Playwright Chromium with `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader --enable-precise-memory-info`.

> **Environment honesty note:** Headless Chromium uses ANGLE SwiftShader (software CPU WebGL), NOT a physical smartphone GPU. Therefore, frame rates and frame times below are software-rendered comparative baselines for before/after regression tracking; they **cannot** prove real hardware phone FPS (`NOT TESTED` on physical Android/iOS hardware). `performance.memory` is Chromium-only (unavailable on Safari/iOS).

---

## 1. Static Bundle & Landing First-Load Baseline

| Metric | Baseline (Before P11) | Phase 10 Reference | Target / Gate | Status |
|---|---|---|---|---|
| Landing initial JS (gzip / raw) | **57.8 kB** (`180.2 kB` raw) | ~57.8 kB | `<= 100.0 kB` gz | **PASS** |
| Three.js bytes on Landing | **0 bytes** (isolated) | 0 bytes | `0 B` | **PASS** |
| Landing initial CSS (gzip / raw) | **12.1 kB** (`62.7 kB` raw) | ~12.0 kB | `<= 20.0 kB` gz | **PASS** |
| EN first-screen fonts (WOFF2) | **113.0 kB** | 113.0 kB | `<= 180.0 kB` | **PASS** |
| AR first-screen fonts (WOFF2) | **151.6 kB** | 151.6 kB | `<= 180.0 kB` | **PASS** |
| Hero phone 720w (AVIF / WebP) | **13.9 kB / 16.8 kB** | 13.9 / 16.8 kB | `<= 80.0 kB` | **PASS** |
| Landing total phone first load | **199.8 kB** | ~199.7 kB | `<= 600.0 kB` | **PASS** |
| Creator route additional JS (gzip) | **49.5 kB** | 47.4 kB (49.5 kB after D38) | `<= 250.0 kB` gz | **PASS** |
| Lazy Walk + 3D + LiveKit chunks (gzip) | **455.5 kB** (`react-three-fiber` `214.9`, `livekit` `166.4`, `WalkDemo` `39.8`) | — | Lazy-loaded only | **PASS** |

---

## 2. All 16 Theme Packs — Preview, LOD0/LOD1 & GLB Geometry vs Texture Breakdown

All 16 packs use `EXT_meshopt_compression` + `EXT_texture_webp` + `KHR_mesh_quantization` + `KHR_texture_transform`.

| Theme ID | Preview WebP | LOD0 Gzip | LOD0 Geometry (raw) | LOD0 Embedded WebP Tex (raw / count) | LOD1 Gzip (Low/Med) |
|---|---:|---:|---:|---:|---:|
| `grand-gallery` | 23.3 KB | 1,578.9 KB | 2,612.6 KB | 819.9 KB (60) | 688.9 KB |
| `greek-roman-marble` | 13.7 KB | 1,614.5 KB | 2,597.0 KB | 833.0 KB (63) | 720.6 KB |
| `renaissance-palazzo` | 26.3 KB | 1,834.3 KB | 3,364.8 KB | 805.4 KB (63) | 752.8 KB |
| `gothic-cathedral` | 12.6 KB | 1,403.1 KB | 2,947.8 KB | 521.7 KB (60) | 635.9 KB |
| `white-cube` | 10.3 KB | 1,192.4 KB | 1,978.7 KB | 620.3 KB (63) | 561.9 KB |
| `industrial-loft` | 11.9 KB | 1,372.4 KB | 3,297.6 KB | 430.9 KB (66) | 574.9 KB |
| `art-deco` | 22.2 KB | 1,314.4 KB | 2,271.0 KB | 662.2 KB (60) | 575.8 KB |
| `scandinavian-cozy` | 14.5 KB | 1,274.0 KB | 2,628.0 KB | 594.4 KB (60) | 528.5 KB |
| `egyptian-temple` | 30.5 KB | 1,928.4 KB | 3,536.4 KB | 926.9 KB (60) | 765.4 KB |
| `islamic-geometric-courtyard` | 33.5 KB | 1,667.0 KB | 3,566.4 KB | 736.5 KB (66) | 688.9 KB |
| `japanese-zen` | 14.5 KB | 1,196.9 KB | 2,202.7 KB | 571.9 KB (66) | 572.2 KB |
| `moroccan-riad` | 30.9 KB | 1,191.7 KB | 2,320.0 KB | 708.9 KB (60) | 554.6 KB |
| `ottoman-turkish-palace` | 36.5 KB | 1,230.3 KB | 3,021.0 KB | 418.5 KB (75) | 591.8 KB |
| `cherry-blossom-garden` | 23.2 KB | 1,242.9 KB | 2,198.4 KB | 581.3 KB (63) | 541.7 KB |
| `starry-night` | 13.7 KB | 1,333.7 KB | 2,651.4 KB | 563.6 KB (60) | 588.1 KB |
| `cozy-cottage` | 11.3 KB | 1,355.8 KB | 2,406.6 KB | 751.8 KB (60) | 582.7 KB |

---

## 3. Seeded Runtime Baseline (3 Runs Each — Median & Spread)

- **Small seeded museum (`small_12`):** `grand-gallery`, `12` photos, `seed = 1101`
- **Large seeded museum (`large_120`):** `egyptian-temple`, `120` photos, `seed = 1102`

| Museum / Tier | Draw Calls | Triangles | WebGL Textures | Avg FPS (Median `[min..max]`) | 1% Low FPS | p95 Frame (ms) | Long Tasks (>50ms) | Spikes (>50ms) | 1st 3D Frame (ms) | Theme Load (ms) | Visible Art (ms) | Room Ready (ms) | Room Trans. (ms) | JS Heap B/D/A (MB) | 360° Stable |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| `small_12` / `low` | 63 | 94,912 | 24 | 48.5 `[46.1..49.7]` | 6.0 | 16.8 | 1 | 2 | 585 | 589 | 1,052 | 1,498 | 61.3 | 20.1 / 22.1 / 20.0 | PASS |
| `small_12` / `medium` | 100 | 225,411 | 76 | 22.0 `[19.7..23.3]` | 2.1 | 283.3 | 1 | 3 | 1,388 | 1,543 | 1,910 | 2,177 | 62.1 | 21.5 / 25.6 / 23.5 | PASS |
| `small_12` / `high` | 105 | 233,220 | 76 | 3.2 `[2.7..11.3]` | 0.5 | 2,099.9 | 1 | 4 | 2,379 | 2,396 | 2,444 | 3,771 | 60.6 | 27.5 / 25.9 / 26.9 | PASS |
| `large_120` / `low` | 78 | 113,819 | 27 | 47.2 `[44.8..50.1]` | 4.6 | 16.8 | 1 | 2 | 1,294 | 1,310 | 1,401 | 1,551 | 60.7 | 25.5 / 27.0 / 23.1 | PASS |
| `large_120` / `medium` | 103 | 212,175 | 100 | 17.5 `[14.6..24.3]` | 1.9 | 333.3 | 1 | 4 | 657 | 659 | 669 | 1,650 | 61.7 | 25.7 / 28.1 / 28.4 | PASS |
| `large_120` / `high` | 105 | 223,783 | 100 | 10.1 `[9.8..11.0]` | 0.6 | 283.3 | 1 | 3 | 957 | 968 | 986 | 2,817 | 61.7 | 29.9 / 34.6 / 34.6 | PASS |

All 18 baseline runs recorded **`glbFailed = 0`**, **`consoleErrors = 0`**, and **`360° stability = PASS`**.

---

## 4. Memory Cycle Baseline (Precise Chromium JS Heap)

| Cycle | Samples (MB) | Warmup-to-Final Growth | Target (`<= 15%`) |
|---|---|---:|---|
| Route cycle (`Landing -> #create -> #walk -> Landing` ×3) | `2.80 -> 25.24 -> 37.94 -> 27.20` | **+7.8%** | PASS |
| Theme switch cycle (5 themes ×2, 10 switches) | `37.72 -> peak 115.98 (step 6) -> 49.04` | **-39.9%** (high transient peak!) | PASS (tighten peak) |
| Large museum cycle (`large_120` load/exit ×2) | `loaded1 53.02 -> exit1 54.21 -> loaded2 49.77 -> exit2 61.67` | **-6.1%** (loaded1 -> loaded2) | PASS |

---

## 5. Confirmed Phase 11 Targets & Root-Cause Bottlenecks Identified

Confirmed against Section 4.1 targets (none loosened; software WebGL vs physical GPU distinction preserved):
1. **Medium-tier phone triangle & texture explosion:** `medium` jumps from `95k` to `225k` tris and `24` to `76–100` textures because nearby hero/statue GLBs switch to full `LOD0` within `9–11 m` (the entire entrance room) AND retain full PBR normal/roughness maps, cutting SwiftShader FPS from `48.5` -> `22.0` (`p95 16.8 -> 283.3 ms`). Tightening `medium` LOD switch distance (`5.5 m / 4.0 m` hysteresis), capping `medium` DPR to `[1, 1.35]`, and enforcing a bounded decoded-image cache will materially reduce mobile GPU pressure.
2. **Quality manager gaps (`qualityTier.ts`):** Does not yet incorporate WebGL renderer capabilities (`maxTextureSize`, software-renderer / low-limit hints), does not persist the learned adaptive tier locally, and has no cautious upward step-up with hysteresis.
3. **Missing WebGL context loss/restoration (`WalkDemo.tsx`):** Phones lose WebGL contexts under memory pressure or backgrounding; must add `webglcontextlost`/`webglcontextrestored` handling + calm recovery UI preserving player position.
4. **Missing background-tab render pause:** R3F `frameloop` keeps rendering when `document.hidden === true`, burning battery and risking mobile WebGL context eviction.
5. **Missing D32 gallery loading screen (`LOADING_EXPERIENCE.md`):** Visitors currently enter the canvas immediately while GLBs and initial artworks stream in (causing early 1–2s pop-in and frame spikes).
6. **Theme-switch transient heap spike (`115.98 MB`):** Disposing previous theme GLBs promptly on switch completion and bounding texture/image caches will flatten transient peaks.
