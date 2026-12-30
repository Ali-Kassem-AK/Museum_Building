# Phase 12 — Artwork Quality & Mobile Performance Overhaul: Final Report (`FINAL_REPORT.md`)

**Status:** **`ENGINEERING COMPLETE — PHYSICAL DEVICE VERIFICATION PENDING`**  
**Branch:** `phase12/artwork-quality-overhaul` (branched from `phase11/hardening` @ `fd2b7db`)  
**Monthly Infrastructure Cost:** **`$0.00 / month`** (Cloudflare Workers Free + D1 Free + Private Workers KV Free + HF Static Space + LiveKit Free Build + Groq Free)

---

## 1. Executive Summary

Phase 12 investigated and resolved the systemic end-to-end causes behind pixelated, blurry, washed-out photographs on 3D museum walls and low-resolution close-up viewing while keeping weak-device memory, bandwidth, and frame pacing strictly bounded:

1. **Replaced the destructive `1024 px` JPEG `0.84` upload pipeline** with a privacy-preserving 3-tier WebP/PNG/JPEG pipeline (`512 px` `thumb`, `2048 px` `large` wall, conditional `<= 4096 px` / `16.7 MP` private `master` only for `> 2K` originals), progressive `2×` stepped downscaling, true transparency preservation (`3/3`), strict zero upscaling, EXIF orientation baking, and dual client+server lossless binary metadata stripping.
2. **Fixed Three.js wall rendering & mid-range phone classification:** `4 GB` phones and `4096 px` WebGL2 GPUs now stay on `medium` (restoring MSAA antialiasing, `dpr [1, 1.5]`, `2048 px` wall textures, `8×` anisotropy) instead of being demoted to jagged no-AA `low` (`768 px`). Added `LinearMipmapLinearFilter` + device-clamped anisotropy (`4×/8×/16×`) to both `thumb` and `full1k`, set `fog: false` + `toneMapped: false` + `SRGBColorSpace` + `transparent: hasAlpha`, and verified **16/16 themes PASS** on ColorChecker rendering.
3. **Redesigned texture streaming around projected screen pixels & hard VRAM caps:** Frustum culling, wall-normal viewing-angle weighting, velocity lookahead, hysteresis, `maxThumbArtworks` (`14/22/32`), `maxHighResArtworks` (`4/8/16`), `maxGpuBudgetBytes` (`24/64/128 MB`), `1/frame` paced `gl.initTexture` uploads (`0.15–0.20 ms`), off-main-thread `createImageBitmap` decode (`5.9–10.9 ms`) with immediate cleanup, non-destructive `updateConfig()`, exponential retry backoff, and WebGL context recovery.
4. **Upgraded Look Closer into a true high-resolution photo viewer:** Seamless off-screen pre-decoded `large -> master` upgrade (`768×1024 -> 3024×4032`), `1×–4×` pinch/wheel/double-tap/button/keyboard zoom + clamped pan, orientation re-clamp, honest `naturalWidth×naturalHeight` readout (zero artificial `"HD"`/`"4K"` badges), offline retry, Arabic RTL, and `prefers-reduced-motion`.
5. **Preserved 100% backward compatibility & added non-destructive Replace Photo:** Legacy Phase 11 museums work unchanged with zero D1 schema migrations, and owners can replace legacy `<= 1024 px` photos in-place (`ArtworkInspector` + `StepPhotos` overflow) without losing captions, frames, wall placement, voice notes, or share links (with Undo rollback).

---

## 2. Headline Verified Results

| Metric | Before (Phase 11 `fd2b7db`) | After (Phase 12) | Impact |
|---|---:|---:|---|
| Wall PSNR / SSIM / DSSIM / ΔE76 (52 fixtures) | `35.26 dB` / `0.9697` / `0.0151` / `1.17` | **`43.11 dB` / `0.9878` / `0.0061` / `0.88`** | **`+7.85 dB`**, `2.48×` lower error, `< 1` JND |
| Look Closer Master PSNR / Dims | `35.26 dB` / `768×1024` | **`44.59 dB` / `3024×4032`** | **`+9.33 dB`**, **15.5× pixels** + 4× zoom |
| Portrait / Fine-Text Wall PSNR | `34.44 dB` / `30.39 dB` | **`44.53 dB` / `42.35 dB`** | **`+10.09 dB` portraits / `+11.96 dB` text** |
| Transparent PNG Alpha Preserved | `0 / 3` | **`3 / 3`** | 100% fixed |
| Weak Android Emulated FPS / P95 *(SwiftShader)* | `13.2 FPS` / `233.4 ms` | **`29.6 FPS` / `66.7 ms`** | **`+124%` FPS, `-71.4%` P95** |
| Est. Artwork GPU Memory (`weak` / `mid` / `high`) | `50.17` / `50.17` / `35.37 MB` | **`15.74` / `9.53` / `14.30 MB`** | **`-68.6%` / `-81.0%` / `-59.6%`** |
| Total Transferred Bytes (`weak` / `mid` / `high`) | `6.55` / `6.42` / `5.61 MB` | **`2.98` / `2.17` / `2.35 MB`** | **`-54.5%` / `-66.2%` / `-58.1%`** |
| Slow 4G Sharp Nearby Photo (`midrange_android`) | `8,742 ms` | **`2,949 ms`** | **`-66.3%` faster** (`0` failed requests) |
| 16-Theme ColorChecker Audit | N/A | **`16 / 16 PASS`** | Zero fog washout, `16×` anisotropy, `0` errors |
| 30-Minute Automated Memory Soak | *(Phase 11 flat)* | **`+0.33 MB` post-warmup (`25.77 -> 26.10 MB`), `23.99 MB` peak GPU, `7,744` disposed, `131` rooms, `64` Look Closer cycles** | **PASS — zero unbounded memory growth (`0` failed, `0` context losses)** |
| Automated Validation Gates | PASS | **ALL PASS** | `validate`, `lint`, `typecheck`, `check:budgets` (`199.8 kB` Landing), `verify:richness` (16/16), **375/375 Vitest**, **13/13 pytest**, backup self-test, 5/5 Playwright browsers |
| Physical Android / iPhone Handsets | `NOT TESTED` | **`PENDING / NOT TESTED`** | Explicit manual checklist in `MANUAL_TESTS.md` |

---

## 3. Complete Deliverable Index (`docs/phase12/artwork-quality/`)

- [`ROOT_CAUSE_REPORT.md`](./ROOT_CAUSE_REPORT.md) — End-to-end lifecycle audit, visual screenshot assessment, and 10-item exact root-cause table
- [`IMAGE_PIPELINE.md`](./IMAGE_PIPELINE.md) — 3-tier pipeline, empirical 120-pair format study, WebP/PNG/JPEG/AVIF/HEIC/KTX2 decisions
- [`TEXTURE_STREAMING.md`](./TEXTURE_STREAMING.md) — Screen-space projected pixel streamer, VRAM budgets, Three.js rendering fixes, diagnostics
- [`MOBILE_PERFORMANCE.md`](./MOBILE_PERFORMANCE.md) — Capability tiers, VRAM optimization discovery, honest SwiftShader MSAA explanation, 30-min soak
- [`STORAGE_STRATEGY.md`](./STORAGE_STRATEGY.md) — Exact Cloudflare Free KV/D1/Workers math across 10/50/100/200 photos & 5-strategy comparison
- [`SECURITY_PRIVACY.md`](./SECURITY_PRIVACY.md) — Authorization, dual EXIF/GPS/XMP stripping, `no-store`/`noindex`, Delete Everything, zero user data in AI/Git
- [`MIGRATION.md`](./MIGRATION.md) — Zero-downtime backward compatibility + non-destructive Replace Photo flow & rollback
- [`BENCHMARK_METHODOLOGY.md`](./BENCHMARK_METHODOLOGY.md) — Reproducible commands, 52-photo fixture suite, software-vs-hardware separation
- [`BEFORE_AFTER_BENCHMARKS.md`](./BEFORE_AFTER_BENCHMARKS.md) + [`benchmarks-comparison.csv`](./benchmarks-comparison.csv) — Complete 31-metric cold/warm/Slow-4G tables & executive summary
- [`IMAGE_QUALITY_COMPARISON.md`](./IMAGE_QUALITY_COMPARISON.md) + [`image-quality-comparison.csv`](./image-quality-comparison.csv) + [`comparisons/`](./comparisons/) — 52-fixture PSNR/SSIM/DSSIM/ΔE76 tables, 6 side-by-side crops, 16-theme audit
- [`DEVICE_TEST_MATRIX.md`](./DEVICE_TEST_MATRIX.md) — Emulated vs engine vs physical handset separation
- [`MANUAL_TESTS.md`](./MANUAL_TESTS.md) — Real-phone Android & iOS Safari manual verification protocol

*(Note: `PHASE_PROMPTS.md` does not exist in this repository, so no fabricated file was created; `AGENTS.md`, `TASKS.md`, and `DECISIONS.md` (`D41`) are updated.)*

---

## 4. Live Production Deployment & Rollback Record

| Service | Resource / URL | Pre-Phase-12 Rollback ID | Phase 12 Deployed Version | Live Verification |
|---|---|---|---|---|
| **API** | `our-museum-api` (`https://our-museum-api.our-museum-realtime-edge.workers.dev`) | `407e5c0b-34c9-4fac-aa76-140154f02284` | **`3b1b1c71-786a-4f34-8169-316d9c715a8d`** | `GET /health` `200` (`voiceConfigured: true`, `aiConfigured: true`, `qwen/qwen3.8-27b`); live `master` upload (`454,950 B` byte match), `401` unauth, `200` auth + `private, no-store, no-transform` + `noindex`, Delete Everything `200` -> `404` |
| **Web Frontend** | `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space/`) | `817894d71bdf59e7b239e0d6e70931341b52458a` | **`fe1d6d0d790df30e4fd80e0c64bb753542ddc4f9`** | `X-Repo-Commit` verified live; `<meta>` CSP intact; live Guest 3D `19` dc, `16×` aniso, `0` failed loads, Look Closer `3,024×4,032` + `1.50×` zoom, **`0` page/console errors**, clean Delete Everything |
| **Realtime** | `our-museum-realtime` (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`) | Unchanged (`e1365b47-47bf-4cbc-a666-723f378be24b`) | **`e1365b47-47bf-4cbc-a666-723f378be24b`** | `GET /health` `200` (`protocolVersions: [1, 2]`, `ticketAuthConfigured: true`) |
