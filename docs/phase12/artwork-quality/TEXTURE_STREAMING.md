# Phase 12 — Adaptive Screen-Space Texture Streaming & Rendering (`TEXTURE_STREAMING.md`)

**Files:** `apps/web/src/artwork/textureStreamer.ts`, `apps/web/src/artwork/ArtworkLayer.tsx`, `apps/web/src/creator/localMediaResolver.ts`, `apps/web/src/walk/qualityTier.ts`.

---

## 1. Screen-Space Selection Model (Replacing Distance-Only Thresholds)

In Phase 11, wall upgrades depended purely on Euclidean distance from the avatar (`<= 7.5 m`). In third-person view, the camera sits `~3.5 m` behind the avatar and views wide corridors at oblique angles — causing visible focal artworks to stay blurry while behind-camera artworks wasted GPU memory.

Phase 12 introduces `TextureStreamManager.updateWithCamera(ctx)` (preserving backward-compatible `update(x, y, z)` for legacy unit tests):

1. **Projected Physical Screen Size (`computeProjectedArtworkPixels`):**
   $$\text{projectedPx} = \frac{\max(W_{\text{world}}, H_{\text{world}})}{2 \cdot d_{\text{cam}} \cdot \tan(\text{FOV}/2)} \cdot H_{\text{viewport}} \cdot \text{DPR} \cdot \text{angleFactor}$$
   where $\text{angleFactor} = \text{clamp}(\vec{n}_{\text{wall}} \cdot \hat{v}_{\text{toCam}}, 0.35, 1.0)$ weights straight-on viewing higher than grazing edges while back-facing walls (`dot < -0.15`) receive heavy de-prioritization.
2. **6-Plane Frustum Culling (`isPointInFrustum`):** Builds world-space frustum planes from the active camera (`projectionMatrix × matrixWorldInverse`) each streaming tick (`120 ms`), testing each artwork's bounding sphere so off-screen artworks never preempt visible frames.
3. **Velocity Lookahead (`velocity` vector):** Projects visitor movement `1.2 s` forward so walking rapidly through doorways pre-warms upcoming room thumbnails before arrival.
4. **Hysteresis Thresholds (Zero Thrashing):**
   - `full1k` enter: `projectedPx >= 260` (or `minDist <= 7.5 m` when facing camera), exit: `projectedPx < 170` AND `minDist > 10.5 m`.
   - `thumb` enter: `projectedPx >= 28` (or `minDist <= 15.5 m`), exit: `projectedPx < 16` AND `minDist > 19.5 m`.
5. **Slow-Network Focal Priority (`+900` boost):** On constrained networks (`saveData` / `slow-2g` / `2g` / `3g`), the focal artwork directly ahead of the camera receives a `+900` priority boost while background off-center upgrades are deferred — cutting Slow-4G time-to-sharp-nearby-photo by **`-66.3%`** (`8,742 ms -> 2,949 ms`).

---

## 2. Hard GPU Memory, Slot & Concurrency Budgets

During Phase 12 benchmarking, we discovered a critical VRAM bottleneck on 52-photo galleries: loading all 52 `512 px` RGBA+mipmaps thumbnails simultaneously consumed `50.15 MB` of GPU memory, starving `low`'s `24 MB` budget. Phase 12 enforces four simultaneous hard caps inside `TextureStreamManager`:

| Parameter | `low` (Weak Phone) | `medium` (Mid-Range Phone) | `high` (Capable Desktop / High-End) |
|---|---:|---:|---:|
| Max Wall Texture Edge (`maxArtworkTexturePx`) | **1024 px** | **2048 px** | **2048 px** |
| Max Thumbnail Decode Edge (`maxThumbTexturePx`) | **320 px** | **384 px** | **512 px** |
| Artwork GPU Memory Cap (`artworkGpuBudgetMB`) | **24 MB** | **64 MB** | **128 MB** |
| Max Concurrent High-Res Wall Textures (`maxHighResArtworks`) | **4** | **8** | **16** |
| Max Concurrent Thumbnail Textures (`maxThumbArtworks`) | **14** | **22** | **32** |
| Anisotropic Filtering (clamped to device limit) | **4×** | **8×** | **16×** |
| Max Concurrent Downloads | **3** | **4** | **6** |
| Max Concurrent Decodes | **1** | **2** | **3** |
| Max High-Res GPU Uploads per Frame | **1** | **1** | **1** |

### Priority Eviction & Anti-Flicker Invariants
- When `estimatedGpuBytes > maxGpuBudgetBytes`, `activeFull1k > maxHighResArtworks`, or `activeThumb > maxThumbArtworks`, `enforceMemoryBudget()` evicts the **lowest-priority** off-screen/distant textures first (`full1k -> thumb`, then off-screen `thumb -> blurhash`).
- **Never blanks visible photos:** Active in-frustum artworks are strictly protected against thumbnail eviction back to BlurHash whenever an off-screen candidate exists.
- **Frame-Time Pressure Guard (`> 36 ms`):** When recent frame time exceeds `36 ms`, non-focal background upgrades pause while focal straight-ahead photographs still sharpen.
- **Non-Destructive Tier Changes (`updateConfig`):** Adaptive quality step-down/up calls `streamManager.updateConfig(...)` live without destroying the manager or flashing BlurHash across visible frames.
- **Paced GPU Uploads (`1/frame`):** Decoded high-resolution textures enter a prioritized upload queue drained at `<= 1` texture per render frame via `gl.initTexture(tex)`, keeping average upload time at **`0.15–0.20 ms`** with zero frame-time spike storms.

---

## 3. Decode, Resource Cleanup, Deduplication & Context Recovery

- **Off-Main-Thread Decode & Upright Orientation:** `ArtworkLayer.tsx` separates network Blob fetching (`downloadSource`) from decoding (`decodeTexture`). `decodeTexture` calls `createImageBitmap(blob, { imageOrientation: "from-image", resizeQuality: "high" })`, clamps dimensions to `min(tierMaxPx, gl.capabilities.maxTextureSize)`, transfers cleanly to a minimal Canvas2D backing (preventing WebGL `UNPACK_FLIP_Y_WEBGL` incompatibility on raw `ImageBitmap` across browsers), and **immediately calls `bitmap.close()`** in `finally`.
- **Deterministic Disposal:** `createManagedTextureHandle()` calls both `texture.dispose()` AND zeroes `backingCanvas.width = 0; backingCanvas.height = 0` so both WebGL VRAM and 2D canvas RAM are reclaimed immediately on eviction or unmount.
- **Volatile LRU Cache & Request Deduplication (`localMediaResolver.ts`):** `createRemoteMediaResolver` caches fetched private image Blobs in a volatile in-memory LRU (`32 MB` cap, zero disk persistence), deduplicates concurrent callers with reference-counted `AbortController`s (so one cancelled artwork does not abort another artwork sharing the same image ID), **never silently downgrades `"large"` to `"thumb"` on error**, and wipes every cached Blob & object URL on unmount via `clearVolatileCache()`.
- **Exponential Retry Backoff:** Failed upgrades keep the last valid visible texture on the wall and retry after `2 s -> 5 s -> 12 s` (capped, never tight-looping).
- **WebGL Context Loss Recovery:** `ArtworkLayer.tsx` listens for `webglcontextrestored`, clears stale GPU queues, and triggers a clean re-stream of visible artworks (verified in Playwright `phase12-artwork-quality.spec.ts`).

---

## 4. Three.js Wall Rendering Quality Fixes (`ArtworkLayer.tsx`)

| Rendering Setting | Phase 11 | Phase 12 | Verified Effect |
|---|---|---|---|
| Texture Color Space | `SRGBColorSpace` | `SRGBColorSpace` (verified single-conversion) | Faithful sRGB colors |
| Material `toneMapped` | `false` | `false` | No ACES filmic desaturation or highlight crush |
| Material `fog` | `true` (default!) | **`false`** | Eliminated milky haze washing out photos in dark/foggy themes |
| Material `transparent` | `false` (always) | **`Boolean(artwork.media.hasAlpha)`** | True alpha preservation for transparent PNG/WebP artworks |
| `thumb` Filtering & Mipmaps | `LinearFilter`, `generateMipmaps = false` | **`LinearMipmapLinearFilter` + `generateMipmaps = true` + anisotropy** | Zero distant shimmering or oblique blur |
| `full1k` Anisotropy | `1` (disabled) | **`min(tier.maxAnisotropy, gl.getMaxAnisotropy())`** (`4×/8×/16×`) | Razor-sharp text & faces at 30°–70° gallery viewing angles |
| Procedural Fallback | Enabled on error | **Disabled when `mediaResolver` present** | Never overwrites real personal photos with fake procedural art |

### 16-Theme Rendering Regression Audit (`theme-color-audit.json`)
All **16/16 shipped themes** (`white-cube`, `grand-gallery`, `egyptian-temple`, `cherry-blossom-garden`, `japanese-zen`, `starry-night`, `moroccan-riad`, `gothic-cathedral`, `art-deco`, `cozy-cottage`, `greek-roman-marble`, `industrial-loft`, `islamic-geometric-courtyard`, `ottoman-turkish-palace`, `renaissance-palazzo`, `scandinavian-cozy`) passed automated ColorChecker rendering verification with `artworkTier: "full1k"`, `appliedAnisotropy: 16`, `failedLoads: 0`, `isFallback: false`, and `0` console/page errors.

---

## 5. Diagnostic Telemetry (Dev / Benchmark Only)

Exposed through `window.__WALK_DIAGNOSTICS__().artworks` (never sent to remote analytics):
- Per-artwork `sampleDetails`: `currentTier`, `desiredTier`, `selectionReason`, `delayedReason`, `distanceM`, `projectedPx`, `inFrustum`, `facingCamera`, `pixelWidth`, `pixelHeight`, `gpuBytes`, `hasHigherResAvailable`, `lastDownloadMs`, `lastDecodeMs`.
- Aggregate counters: `estimatedGpuBytes`, `maxGpuBudgetBytes`, `activeGpuTextures`, `budgetEvictions`, `framePressureActive`, `visiblePlaceholdersCount`, `avgDownloadMs`, `avgDecodeMs`, `rendererLimits.avgUploadMs`, `rendererLimits.appliedAnisotropy`, `cacheHits`, `cacheMisses`, `cacheBytes`.
