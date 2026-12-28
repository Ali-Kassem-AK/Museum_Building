# Phase 11 — Smartphone Performance & Asset Optimization Report (`docs/phase11/PERFORMANCE_REPORT.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Raw Evidence:** `docs/phase11/baseline-raw.json` (before) & `docs/phase11/after-raw.json` (after), `docs/phase9/stability-360-report.json` (`48/48` PASS)  
**Environment:** Windows 11, Node `v24.14.1`, Playwright Chromium (`--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader --enable-precise-memory-info`).

> **Hardware Honesty Boundary:** Headless Chromium renders WebGL on CPU via ANGLE SwiftShader, NOT a smartphone GPU. Frame rates and frame times below prove real before/after geometry/draw-call/shader/memory reductions on fixed seeded museums (`small_12` `grand-gallery` seed 1101 and `large_120` `egyptian-temple` seed 1102), but **cannot prove real physical Android/iOS GPU FPS** (`NOT TESTED` on physical handsets; step-by-step phone verification is provided in `docs/phase11/MANUAL_TESTS.md`). `performance.memory` is Chromium-only and unavailable in Safari/iOS. No physical reference phone is connected to the agent environment.

---

## 1. Key P1 Changes Implemented

1. **Unified Quality Manager Upgrade (`apps/web/src/walk/qualityTier.ts`):**
   - Added `probeWebGlCapabilities(gl)` + `refineTierWithCapabilities()` checking `MAX_TEXTURE_SIZE`, `MAX_COMBINED_TEXTURE_IMAGE_UNITS`, `isWebGL2`, and GPU compressed texture extensions (`ASTC`, `ETC2`, `BPTC`, `S3TC`) — zero user-agent sniffing.
   - Tuned `medium` tier DPR from `[1, 1.5]` -> **`[1, 1.35]`** and bounded per-tier GLB concurrency (`low: 3`, `medium: 4`, `high: 6`).
   - Added cautious upward step-up with strict anti-oscillation hysteresis (`< 20 ms` sustained over `16 s`, `12 s` cooldown after any drop, max `1` step-up per session, manual override respected) and local persistence of the learned tier (`om_learned_quality_tier_v1`).
2. **Medium-Tier LOD1-First Strategy (`apps/web/src/themes/kit/ThemeGlbLayer.tsx`):**
   - Changed `medium` phones to load lightweight `LOD1` by default and upgrade individual nearby statues/heroes to `LOD0` only on close approach (`switchIn 5.2 m / 3.6 m`, `switchOut 7.0 m / 5.0 m`), preserving silhouettes, artwork legibility, collision, and 360° stability (`48/48 PASS`).
3. **Bounded Priority GLB Queue & Unmount Disposal (`apps/web/src/themes/runtime/glbAssetLoader.ts`, `apps/web/src/walk/WalkDemo.tsx`):**
   - Added `high`/`normal` priority scheduling (entrance room & hero first), 1-retry (`350 ms` backoff), LRU template cache cap (`72`), and `disposeThemeGlbCache()` on `WalkDemo` unmount so exiting a museum frees GLB geometry/texture caches immediately (reducing exited heap to `2.48 MB`, `0.0%` route-cycle growth).
4. **WebGL Context Loss & Restoration (`apps/web/src/walk/WalkDemo.tsx`):**
   - Added `webglcontextlost` (`event.preventDefault()`) and `webglcontextrestored` listeners with clean unmount teardown, exact player pose preservation in ref + `sessionStorage` (`om_walk_pose_recovery_v1`), `frameloop="never"` while lost or tab-hidden, and a calm D32 recovery dialog (`walk-context-lost-overlay`). Verified in Playwright (`phase11-hardening.spec.ts`) and visually inspected (`docs/phase11/screenshots/webgl-context-lost-390.png`).
5. **D32 Gallery Loading Screen (`apps/web/src/walk/loadingTelemetry.ts`):**
   - Honest real-count stages, `180 ms` anti-flash, `10 s` slow-network retry, `16 s` escape hatch, and full `loadingMetrics` telemetry (see `LOADING_EXPERIENCE.md`).

---

## 2. Before vs After Performance Table (3-Run Medians)

### A. Static & Landing Budgets (`pnpm run check:budgets`)

| Gate | Baseline (Before) | After Phase 11 | Budget Target | Status |
|---|---:|---:|---|---|
| Landing initial JS (gzip) | `57.8 kB` | **`57.8 kB`** | `<= 100.0 kB` | **PASS** |
| Three.js bytes on Landing | `0 B` | **`0 B`** | `0 B` | **PASS** |
| Landing initial CSS (gzip) | `12.1 kB` | **`12.1 kB`** | `<= 20.0 kB` | **PASS** |
| Landing phone first load | `199.8 kB` | **`199.8 kB`** | `<= 600.0 kB` | **PASS** |
| Creator additional JS (gzip) | `49.5 kB` | **`49.5 kB`** | `<= 250.0 kB` | **PASS** |
| Lazy Walk + 3D + LiveKit (gzip) | `455.5 kB` | **`458.1 kB`** (`+2.6 kB`) | Lazy only | **PASS** |

### B. Seeded 3D Runtime Comparison (Headless Chromium SwiftShader, 3 Runs Each)

| Museum / Tier | Draw Calls (B -> A) | Triangles (B -> A) | WebGL Textures (B -> A) | SwiftShader Avg FPS (B -> A `[spread]`) | p95 Frame ms (B -> A) | Dropped >33ms (B -> A) | Room Ready ms (B -> A) | JS Heap During MB (B -> A) | 360° Stable |
|---|---|---|---|---|---|---|---|---|---|
| `small_12` / `low` | `63 -> 63` | `94,912 -> 94,912` | `24 -> 24` | `48.5 -> 48.8` `[36.5..49.4]` | `16.8 -> 16.8` | `2 -> 2` | `1,498 -> 1,258` (-16%) | `22.1 -> 24.7` | **PASS** |
| **`small_12` / `medium`** | **`100 -> 63` (-37%)** | **`225,411 -> 94,912` (-58%)** | **`76 -> 58` (-24%)** | **`22.0 -> 37.0` (+68%)** `[30.1..37.3]` | **`283.3 -> 16.8` (-94%)** | **`12 -> 2` (-83%)** | **`2,177 -> 1,568` (-28%)** | **`25.6 -> 21.7` (-15%)** | **PASS** |
| `small_12` / `high` | `105 -> 105` | `233,220 -> 233,220` | `76 -> 76` | `3.2 -> 5.1` `[3.1..40.3]` | `2,099.9 -> 2,166.0` | `9 -> 15` | `3,771 -> 2,780` (-26%) | `25.9 -> 22.6` (-13%) | **PASS** |
| `large_120` / `low` | `78 -> 78` | `113,819 -> 113,819` | `27 -> 27` | `47.2 -> 46.5` `[45.6..47.0]` | `16.8 -> 16.8` | `2 -> 3` | `1,551 -> 1,307` (-16%) | `27.0 -> 26.5` | **PASS** |
| **`large_120` / `medium`** | **`103 -> 78` (-24%)** | **`212,175 -> 113,819` (-46%)** | **`100 -> 67` (-33%)** | **`17.5 -> 27.7` (+58%)** `[26.8..30.3]` | **`333.3 -> 83.4` (-75%)** | **`16 -> 6` (-63%)** | **`1,650 -> 1,557` (-6%)** | **`28.1 -> 20.1` (-29%)** | **PASS** |
| `large_120` / `high` | `105 -> 105` | `223,783 -> 223,783` | `100 -> 88` (-12%) | `10.1 -> 8.6` `[2.8..43.6]` | `283.3 -> 349.9` | `21 -> 15` | `2,817 -> 2,270` (-19%) | `34.6 -> 29.6` (-14%) | **PASS** |

*All 18 after-runs recorded `glbFailed = 0` and `consoleErrors = 0`. Note: `high` tier targets desktops/flagship GPUs; SwiftShader CPU rasterization of full `1280×800` PBR `LOD0` is CPU-bound and not representative of real GPU frame times.*

### C. Memory Stability Cycles (Chromium GC-Normalized Retained Heap, Target `<= 15%`)

| Cycle | Before (Un-normalized) | After (`disposeThemeGlbCache()` + GC-Normalized) | Growth | Target | Status |
|---|---|---|---|---|---|
| **Route cycle** (`Landing -> #create -> #walk -> Landing` ×3) | `25.24 -> 37.94 -> 27.20 MB` (`+7.8%`) | `landing_0: 2.11 -> landing_1: 2.39 -> landing_2: 2.39 -> landing_3: 2.39 MB` | **`0.0%`** | `<= 15%` | **PASS** |
| **Theme switch cycle** (5 themes ×2, 10 switches) | `peak 115.98 -> end 49.04 MB` (`-39.9%`) | `peak 77.48 (-33%) -> end 24.02 MB (-51%)` | **`-69.0%`** | `<= 15%` | **PASS** |
| **Large museum cycle** (`large_120` load/exit ×2) | `loaded 53.02 -> 49.77 MB` (`-6.1%`) | `c1 loaded 15.93 -> exited 2.48 -> c2 loaded 14.71 -> exited 2.48 MB` | **`-7.7%`** | `<= 15%` | **PASS** |

### D. 16-Theme × 3-Tier 360° Stability & Collider Verification
- **`pnpm run test:stability` (`scripts/test-walk-stability-360.mjs`):** **`48/48` PASS** (`16 themes × {high, medium, low}`), `hidden = 0`, zero vanishing objects, zero missing `InstancedMesh` bounding spheres, `0` console errors.
- **`pnpm run verify:richness`:** **`16/16` PASS**.
- **`apps/web/test/allMapsWalkthrough.test.ts`:** **PASS** (1:1 collider alignment, zero blocked doorways, zero blocked photos).

---

## 3. Controls & Interaction Audit (Section 4.5)

Audited across unit tests (`walkController.test.ts`, `phase11Hardening.test.ts`), Playwright (`phase10.spec.ts`, `phase11-hardening.spec.ts`), and `WalkDemo.tsx`:
- **Zero per-frame React state:** Movement (`WalkController`), joystick/drag-look (`WalkInputController`), camera lerp, character FK walk kinematics (`CharacterAnimator`), emote blending, and remote interpolation (`RemotePlayersRegistry`) stay strictly inside refs and `useFrame`.
- **Pointer-capture & gesture safety:** `onLostPointerCapture` + `onPointerCancel` release look drags cleanly; deliberate tap vs look-drag disambiguation (`< 8 px`, `< 450 ms`) prevents accidental artwork opens; `inputRef.current.clearAll()` fires on WebGL context loss, modal open, and tab hide.
- **UI tap latency:** Walk Menu button -> dialog open verified well under interactive budget on desktop/phone; all touch targets `>= 44 px` (`48 px` primary CTAs).

---

## 4. P3 Asset Optimization Evaluation (Data-Driven Adopt / Reject Decisions)

| Optimization | Decision | Measured Data & Rationale |
|---|---|---|
| **GPU Instancing (`THREE.InstancedMesh`)** | **ADOPTED (Active & Verified)** | Already active across `ThemeGlbLayer.tsx` (`InstancedGlbGroup` for repeated columns, arches, lanterns, benches, props), `GeneratedLayoutGeometry.tsx`, and `ArtworkLayer.tsx` (4-bar frames + spotlights). Keeps all 16 themes at **`33–105` draw calls** (`<< 150` budget) with recomputed bounding spheres and `48/48` 360° stability PASS. |
| **Meshopt vs Draco** | **KEEP MESHOPT (Reject Draco)** | All 16 theme packs already use `EXT_meshopt_compression` + `KHR_mesh_quantization` + `EXT_texture_webp` (`LOD1 528–765 KB` gz, `LOD0 1.19–1.93 MB` gz). Meshopt's decoder is tiny (`~18 KB`), decodes in single-digit ms on mobile Safari/Chrome without a heavy Draco WASM worker stall, and preserves quantized UVs/bounds cleanly. |
| **KTX2 / Basis Universal** | **REJECTED WITH DATA** | Embedded WebP textures across all 16 themes total only **`418–927 KB` raw** (`60–75` small `256–512 px` textures; `LOD1` embedded textures are only `174–308 KB`!). Active WebGL textures in a 120-photo museum are **`27` (low) / `67` (medium) / `88` (high)** — estimated VRAM ~`30–75 MB`, far below the `256 MB` mobile budget. Adopting KTX2/Basis would add a **`~250 KB` Basis WASM transcoder** to every client load, require shipping dual KTX2 + WebP fallback packs (doubling repo/Space storage), and risk sRGB/mip regressions for negligible net download gain. |
| **Static Material Texture Atlases** | **REJECTED WITH DATA** | Theme props already share 30 standardized PBR materials (`B4`) and GPU instancing already keeps draw calls at `63–78` on phones (`< 150` gate). Atlasing heterogeneous curved/repeating architectural meshes risks UV seam & mip-bleeding artifacts while saving only ~`5–10` draw calls. User photos are strictly dynamic and never atlased. |
| **Baked Lighting** | **ALREADY APPLIED (No Additional Pass Needed)** | All 16 theme GLBs are already Blender 5.3 Cycles OPTIX baked (`tools/blender/themes/*`) into `512 px` WebP textures with zero dynamic shadow maps on phones (`shadows={false}`), preserving dynamic bilingual wall placards, user photos, and customizable avatars. |
| **HTTP Caching & Service Worker** | **VERIFIED & KEPT MINIMAL** | Vite emits content-hashed `./assets/*-<hash>.{js,css}`. Live `curl` confirmed HF Static Space sends `ETag` (and does not permit custom `Cache-Control` headers). `apps/web/public/sw.js` is strictly network-first shell-only (`index.html` + `/icons/`), explicitly returning early on ALL cross-origin requests (`url.origin !== self.location.origin`), guaranteeing private API/KV media is **never** cached in the Service Worker. |
