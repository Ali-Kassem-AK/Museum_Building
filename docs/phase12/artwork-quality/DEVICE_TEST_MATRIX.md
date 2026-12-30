# Phase 12 — Device, Browser & Network Test Matrix (`DEVICE_TEST_MATRIX.md`)

This matrix explicitly separates **automated emulated/software-rendered browser tests**, **live production cloud tests**, and **real physical smartphone hardware** (which is honestly marked `PENDING / NOT TESTED` because no physical handsets are connected to the build host).

---

## 1. Device & Browser Matrix

| Category | Environment Type | Exact Target | What Was Verified | Result |
|---|---|---|---|---|
| **Weak Android** | Automated Emulated (SwiftShader — NOT real mobile GPU) | Playwright Chromium 161 (`360×800@2x`, 2 GB RAM, 2 CPU, touch) | 52-photo benchmark (3 cold + 1 warm), `24 MB` GPU cap, `1024 px` wall / `3024×4032` Look Closer, `29.6 FPS` (`+124%`), `15.74 MB` GPU, `0` failed images | **PASS (Emulated)** |
| **Weak Android** | **Real Physical Hardware** | Budget 2–3 GB Android Chrome handset | Real GPU FPS, thermal, battery, touch pinch/pan | **`PENDING / NOT TESTED`** (`MANUAL_TESTS.md`) |
| **Mid-range Android** | Automated Emulated (SwiftShader — NOT real mobile GPU) | Playwright Chromium 161 (`844×390@2.8125x` landscape & `390×844` portrait, 4 GB / 6 CPU) | 52-photo cold/warm/Slow 4G benchmarks, MSAA on `medium`, Look Closer pinch/zoom/pan/RTL/reduced motion | **PASS (Emulated)** *(SwiftShader CPU MSAA caveat documented in `MOBILE_PERFORMANCE.md`)* |
| **Mid-range Android** | **Real Physical Hardware** | 4–6 GB Snapdragon/Mali Android Chrome handset | Real tile-GPU MSAA 45–60 FPS, oblique sharpness, pinch-to-zoom, Wi-Fi->4G handoff | **`PENDING / NOT TESTED`** (`MANUAL_TESTS.md`) |
| **High-end Android** | **Real Physical Hardware** | 8+ GB flagship Android Chrome handset | Stable 60 FPS, 2K wall sharpness, 4K Look Closer, thermal | **`PENDING / NOT TESTED`** (`MANUAL_TESTS.md`) |
| **iPhone Safari** | Automated Engine Emulation | Playwright WebKit (`webkit-phone`, `390×844` mobile) | Look Closer progressive load, zoom/reset/keyboard/button controls, Arabic RTL, reduced motion | **PASS (WebKit Engine)** |
| **iPhone Safari** | **Real Physical Hardware** | Physical iPhone iOS Safari (real Apple GPU + Jetsam) | Native HEIC upload, iOS Safari pinch/pan gestures, WebGL memory pressure, real audio/video | **`PENDING / NOT TESTED`** (`MANUAL_TESTS.md`) |
| **Desktop Chrome** | Automated Browser (SwiftShader) | Playwright Chromium 161 (`1280×800@2x`, 8 GB / 8 CPU) | 52-photo cold/warm benchmarks, 16-theme ColorChecker audit (`16/16`), Creator Replace Photo, Look Closer wheel/keyboard zoom, WebGL context loss recovery, 30-min soak | **PASS** |
| **Desktop Firefox** | Automated Browser | Playwright Firefox (`firefox-desktop`) | Look Closer progressive master upgrade, zoom/pan/wheel/keyboard, Arabic RTL | **PASS** (`4.0 s`) |
| **Desktop Safari / WebKit** | Automated Browser | Playwright WebKit (`webkit-phone` / WebKit engine) | Rendering, WebP decode, Look Closer zoom controls, RTL layout | **PASS** (`3.7 s`) |

---

## 2. Network, Cache & Resilience Scenario Matrix

| Scenario | Test Mechanism | Result |
|---|---|---|
| **Fast Wi-Fi (Cold Cache)** | 3× repeated fresh Playwright contexts across `weak_android`, `midrange_android`, `highend_desktop` (`after-raw.json`) | **PASS** (`0` failed images across all 9 runs) |
| **Fast Wi-Fi (Warm Cache)** | Reloaded warm Playwright contexts across all 3 profiles (`after-raw.json`) | **PASS** (`weak_android`: `1,304 ms` usable, `31 ms` sharp nearby, `29.3 FPS`) |
| **Slow 4G (`1.6 Mbps / 150 ms` RTT)** | CDP `Network.emulateNetworkConditions` on `midrange_android` (`after-raw.json`) | **PASS** (`1,742 ms` usable `-42.8%`, `2,949 ms` sharp nearby `-66.3%`, `0` failed) |
| **High Latency / Throttled Mobile & Packet Loss** | Slow 4G RTT + `textureStreamer` exponential backoff (`2s->5s->12s`) + AbortSignal timeout/cancellation unit tests (`phase12ArtworkQuality.test.ts`) | **PASS (Automated / Emulated)**; real cellular packet loss **`PENDING / NOT TESTED`** |
| **Offline Transition & Network Recovery** | Unit tests + Look Closer offline error/retry preserving last loaded rendition + streamer retry recovery (`phase12ArtworkQuality.test.ts`) | **PASS (Automated)**; physical airplane-mode handoff **`PENDING / NOT TESTED`** |
| **Battery Saver / Save-Data (`prefers-reduced-data`)** | `detectDeviceQualityTier({ saveData: true }) -> "low"` unit tests (`qualityTier.test.ts`, `phase12ArtworkQuality.test.ts`) | **PASS (Unit)**; physical OS battery saver **`PENDING / NOT TESTED`** |
| **Portrait & Landscape Orientation** | Playwright `chromium-phone-primary` (`390×844`) + `chromium-phone-landscape` (`844×390`) + Look Closer `resize`/`orientationchange` re-clamp | **PASS** |
| **30-Minute Continuous Visit & Repeated Room / Look Closer Cycles** | Automated 1,800 s Playwright soak (`scripts/soak-phase12-30min.mjs`, 6 rooms, 52 photos, **131 room transitions**, **64 Look Closer cycles**) | **PASS** (`+0.33 MB` post-warmup heap, `23.99 MB` peak GPU `<= 24 MB`, `7,744` disposed textures, `0` failed images, `0` context losses) |
| **Two Simultaneous Visitors (Multiplayer)** | `apps/realtime-edge` (20/20 tests) + `apps/web` multiplayer tests + zero changes to multiplayer sync/LiveKit protocols | **PASS (Automated)**; physical two-phone walk **`PENDING / NOT TESTED`** |
| **WebGL Context Loss & Restore** | `WEBGL_lose_context` forced loss + restore inside Playwright (`tests/playwright/phase12-artwork-quality.spec.ts`) | **PASS** |
| **Production Infrastructure Smoke Test** | Live `our-museum-api` (`3b1b1c71-786a-4f34-8169-316d9c715a8d`) + `AliiiS/museum-web` (`fe1d6d0d790df30e4fd80e0c64bb753542ddc4f9`) disposable museum (`thumb`+`large`+`master` `454,950 B` upload -> `401` unauth -> `200` auth + `private, no-store, no-transform` + `noindex` -> live Guest 3D `19` dc, `16×` aniso, Look Closer `3,024×4,032` + `1.50×` zoom, `0` console/page errors -> Delete Everything -> `404`) | **PASS (Live Production Verified)** |
