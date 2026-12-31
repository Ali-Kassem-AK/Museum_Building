# Phase 12 — Mobile Performance Architecture & Findings (`MOBILE_PERFORMANCE.md`)

**Objective:** Deliver genuinely sharp wall photographs and 4K close-up inspection **without** degrading smartphone responsiveness, memory stability, or draw-call/bundle budgets.

---

## 1. Capability-Driven Quality Tiers (Zero User-Agent Guessing)

`apps/web/src/walk/qualityTier.ts` selects tiers strictly from browser hardware hints (`deviceMemory`, `hardwareConcurrency`, `saveData`, coarse pointer) refined by live WebGL capability probing (`probeWebGlCapabilities`: `MAX_TEXTURE_SIZE`, `MAX_COMBINED_TEXTURE_IMAGE_UNITS`, `isWebGL2`, `MAX_TEXTURE_MAX_ANISOTROPY_EXT`) and runtime frame-time feedback (`AdaptiveQualityMonitor`):

| Tier | Entry Criteria (Capability-Driven) | DPR Cap | MSAA (`antialias`) | Wall Artwork Cap | Thumb Decode Cap | Artwork GPU Budget | Max High-Res / Thumb Slots | Anisotropy | Concurrent Downloads / Decodes |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| **`low`** (Weak Phone) | `saveData`, `RAM <= 2 GB`, `CPU <= 2`, `(RAM <= 3 && CPU <= 4)`, WebGL1, or `MAX_TEXTURE_SIZE < 4096` | `[1, 1.25]` | `false` | **1024 px** (was 768) | **320 px** | **24 MB** | **4 / 14** | **4×** | **3 / 1** |
| **`medium`** (Mid-Range & High-End Phone Default) | Touch device OR `RAM <= 4 GB` OR `CPU <= 4` OR `4096 px` WebGL2 GPU | `[1, 1.5]` | **`true`** | **2048 px** (was 1024) | **384 px** | **64 MB** | **8 / 22** | **8×** | **4 / 2** |
| **`high`** (Desktop / Verified Smooth) | Non-touch, `RAM > 4 GB`, `CPU > 4`, `MAX_TEXTURE_SIZE >= 8192` | `[1, 1.6]` | **`true`** | **2048 px** (was 1024) | **512 px** | **128 MB** | **16 / 32** | **16×** | **6 / 3** |

*High-end phones start conservatively on `medium` (which already delivers `2048 px` wall photographs, `8×` anisotropy, MSAA, and `4096 px` Look Closer masters) rather than blindly promoting to `high` via user-agent detection.*

---

## 2. Key Mobile Performance Engineering Wins Discovered During Benchmarking

1. **Eliminated 52-Thumbnail VRAM Bloat (`50.17 MB -> 9.53–15.74 MB`, `-68.6%` to `-81.0%`):**
   - Our first Phase 12 benchmark revealed that holding all 52 `512 px` RGBA+mipmap thumbnails simultaneously consumed `50.15 MB` of GPU memory even on weak phones.
   - Enforcing tier-scaled `maxThumbTexturePx` (`320 / 384 / 512 px`) AND hard `maxThumbArtworks` (`14 / 22 / 32`) + `maxHighResArtworks` (`4 / 8 / 16`) + `maxGpuBudgetBytes` (`24 / 64 / 128 MB`) slashed estimated artwork GPU memory by **`-68.6%`** on `weak_android` (`50.17 -> 15.74 MB`), **`-81.0%`** on `midrange_android` (`50.17 -> 9.53 MB`), and **`-59.6%`** on `highend_desktop` (`35.37 -> 14.30 MB`).
2. **Weak Android Emulated FPS More Than Doubled (`13.2 -> 29.6 FPS`, P95 `-71.4%`):**
   - On `weak_android` (`360×800@2x`, 2 GB RAM, 2 CPU), median cold FPS rose from **`13.2 FPS` -> `29.6 FPS` (`+124%`)**, P95 frame time dropped from **`233.4 ms` -> `66.7 ms` (`-71.4%`)**, 1% low FPS rose **`3.8 -> 10.0 FPS`**, time-to-usable dropped **`2,457 -> 1,262 ms` (`-48.6%`)**, total transferred bytes dropped **`6.87 MB -> 3.13 MB` (`-54.5%`)**, and settled placeholders dropped **`12 -> 1`** — all while upgrading Look Closer from `768×1024` to **`3024×4032`**!
3. **1-Per-Frame Paced `gl.initTexture` Uploads (`0.15–0.20 ms` avg upload):**
   - Off-main-thread `createImageBitmap` decoding (`5.9–10.9 ms` avg) plus `<= 1` high-res texture upload per frame eliminates upload stutter spikes during room transitions.
4. **Slow 4G Mobile Acceleration:**
   - Focal straight-ahead priority (`+900` boost) + frustum filtering cut `midrange_android_slow4g` usable time **`3,048 -> 1,742 ms` (`-42.8%`)**, time-to-sharp-nearby-photo **`8,742 -> 2,949 ms` (`-66.3%`)**, total transferred bytes **`3.30 MB -> 2.16 MB` (`-34.6%`)**, and settled placeholders **`30 -> 16`** (`0` failed requests).
5. **Preserved All Existing Phase 9–11 Optimizations:**
   - Draw calls stayed identical (`39` weak / `58` mid / `57` high — well under `< 150` budget).
   - Landing initial JS stayed **`57.8 kB` gzip (`0 B` Three.js)**; total Landing first load **`199.8 kB <= 600 kB`** (`pnpm run check:budgets` ALL PASS).
   - Zero `master` textures are downloaded while walking (`variantRequests.master === 1` only when Look Closer opens).

---

## 3. Honest Explanation of Software SwiftShader MSAA Behavior on `midrange_android`

In `after-raw.json`, the emulated `midrange_android` (`844×390`, 4 GB / 6 CPU) profile shows cold median SwiftShader FPS `5.2 FPS` (range `4.0–19.7`) vs Phase 11 baseline `9.6 FPS` (range `9.2–11.6`). **Here is the exact technical root cause (NOT hidden behind an average):**
- In **Phase 11 (BUG RC-02)**, `detectDeviceQualityTier()` wrongly classified `4 GB` mid-range phones as **`low`**, mounting the WebGL context with `antialias: false` (0× MSAA) and capping wall textures at `768 px` — which directly produced the jagged staircases in all 4 user screenshots!
- In **Phase 12**, `4 GB` mid-range phones properly start on **`medium`** with `antialias: true` (4× MSAA). Because WebGL `antialias` is immutable after context creation, **CPU-emulated ANGLE SwiftShader** must software-rasterize 4× MSAA samples on CPU threads (2×–3× slower than no-AA in software!), causing `AdaptiveQualityMonitor` to detect high SwiftShader frame times and step down `medium -> low` cleanly (protecting memory at `9.53 MB` while still showing smooth antialiased frames!).
- On **real mid-range Android tile GPUs (Adreno / Mali)**, 4× MSAA resolves inside on-chip tile GMEM with minimal bandwidth cost; however, because no physical mid-range Android handset is attached to this environment, real-GPU mid-range FPS is explicitly marked **`PENDING / NOT TESTED`** (`MANUAL_TESTS.md`), and users on constrained devices also retain the one-tap `Graphics: Smooth` (`low`, `antialias: false`) setting in the walk Menu.

---

## 4. 30-Minute Automated Memory Soak (`soak-30min-raw.json`)

Executed continuously for **`1,800 seconds` (30 minutes)** via `node scripts/soak-phase12-30min.mjs` across all **6 rooms and 52 photographs** (`moroccan-riad`, seed `12001`), simulating **131 room transitions** and **64 full Look Closer master open/close cycles**:

| Soak Metric | Measured Result | Verdict |
|---|---:|---|
| Duration / Telemetry Samples | `1,800 s` (`60` samples @ 30 s) | Complete |
| Room Transitions / Look Closer Cycles | `131` transitions / `64` cycles | High-churn stress verified |
| Initial -> Post-Warmup (`61 s`) -> Final (`1,800 s`) JS Heap | `22.77 MB` -> `25.77 MB` -> **`26.10 MB`** | **`+0.33 MB` (`+1.28%`, `unboundedGrowthDetected: false`)** |
| Peak JS Heap | `32.75 MB` | Bounded |
| Peak / Final Est. Artwork GPU Memory | **`23.99 MB`** / `22.93 MB` | **Strictly `<= 24.00 MB` low-tier cap for all 30 minutes** |
| Peak / Final Total GPU Textures | **`96`** / `95` | Flat (zero texture leak) |
| Total Disposed GPU Textures / Budget Evictions | **`7,744`** disposed / `3,649` evictions | Deterministic `.dispose()` & canvas teardown proven |
| Volatile Blob Cache Plateau | **`14.56 MB`** (steady `t=1470..1800 s`) | Well below `32 MB` LRU ceiling |
| Failed Image Loads / WebGL Context Losses | **`0`** / **`0`** | Zero failures |

*(All `121` console 404 entries in the raw offline soak log are expected reconnect probes to the unmounted `/api/realtime/ticket` endpoint on the local mock server; zero JavaScript, WebGL, or media errors occurred.)*
