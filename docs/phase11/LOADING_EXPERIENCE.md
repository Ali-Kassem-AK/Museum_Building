# Phase 11 — Loading Experience (`docs/phase11/LOADING_EXPERIENCE.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Design Lock:** D32 ("A Quiet Private Gallery") — warm paper `#F7F4EE`, crisp `#FFFFFF` card with `#E2DCD2` hairline border, near-black ink `#1D1B19`, single oxblood `#8E2F2F` progress fill, self-hosted Fraunces + Inter (EN) and Amiri + IBM Plex Sans Arabic (AR), zero mascot, zero emoji, zero gradients, zero exclamation marks, `prefers-reduced-motion`, full RTL mirroring, and safe-area padding.

---

## 1. Architecture & Staging Strategy

The 3D loading experience (`apps/web/src/walk/loadingTelemetry.ts`, `apps/web/src/walk/WalkDemo.tsx`, `apps/web/src/walk/hud.css`, `apps/web/src/themes/runtime/glbAssetLoader.ts`, `apps/web/src/themes/kit/ThemeGlbLayer.tsx`) enforces an honest, room-prioritized pipeline:

1. **Honest Stage Progression (Real Counts Only):**
   - `theme` — loading the selected theme's manifest and procedural wall/floor recipes (honest indeterminate progress bar until real counts are registered; never invents fake percentages or fake `100%`).
   - `objects` — loading the **entrance room's visible architectural & hero GLB models** (`initialRoomExpectedIds`), showing exact real progress (`Placing objects, X of Y` / `ترتيب العناصر، X من Y`).
   - `artworks` — ensuring visible nearby artwork thumbnails/textures are ready before revealing the gallery (`Hanging pictures, X of Y` / `تعليق الصور، X من Y`), backed by BlurHash / subtle frame placeholders until thumbnails & 1K textures arrive.
   - `ready` — first 3D frame rendered, collision colliders active, avatar mounted, controls bound, and essential HUD staged (`400 ms` gentle dissolve -> `200 ms` calm pause -> `240 ms` HUD reveal, skipped to `0 ms` under `prefers-reduced-motion` or low-end mode).
2. **Anti-Flash & Anti-Infinite-Spin Guardrails:**
   - **Anti-flash (`180 ms`):** Cached or instant loads never flash the loading overlay.
   - **Slow-network notice + Retry (`10 s`):** Surfaces calm localized feedback (`Taking longer than usual. Your connection may be slow.` / `يستغرق التحميل وقتًا أطول من المعتاد. قد يكون الاتصال بطيئًا.`) with an active **Retry** button (`>= 44 px` touch target).
   - **Escape hatch (`16 s`):** Surfaces **Enter anyway** (`الدخول الآن`) so slow networks can never trap a visitor in an endless spinner; background rooms continue streaming smoothly.
3. **Room-First Priority Queue & Bounded Concurrency (`glbAssetLoader.ts`):**
   - Entrance-room & hero GLBs enqueue at **`high` priority**; distant/adjacent rooms enqueue at **`normal` priority**.
   - Concurrent GLB network downloads are bounded per device tier (`3` on `low`, `4` on `medium`, `6` on `high`), deduplicated via `inflightMap` (zero duplicate network requests), automatically retried once (`350 ms` backoff) on transient failure, and capped at `72` cached templates with LRU eviction and GPU geometry/material/texture disposal.
   - Corrupt or 500-failing optional GLBs degrade safely without crashing, blocking entry, or showing raw errors.
4. **Gesture-Safe Audio & Voice Unlock:**
   - Ambient theme soundscapes, procedural footsteps, and UI feedback unlock strictly on explicit user gesture (`Enter` / interaction) — never autoplaying or prompting for the microphone unasked (iOS Safari safe).

---

## 2. Visual Verification (Phone `390×844` Captures)

Both screenshots were captured live via Playwright (`tests/playwright/phase11-hardening.spec.ts`) and visually inspected:

- **English (`en`, LTR):** `docs/phase11/screenshots/loading-gallery-en-390.png` — warm paper `#F7F4EE`, subtle architectural arch outline, Fraunces title, real `Placing objects, 0 of 8` count, restrained `#8E2F2F` progress bar.
- **Arabic (`ar`, RTL):** `docs/phase11/screenshots/loading-gallery-ar-390.png` — `dir="rtl"`, Amiri/IBM Plex Sans Arabic typography (`المعرض`, `ترتيب العناصر، 0 من 5`), right-to-left oxblood progress bar, Western digits `0-9`, Arabic punctuation `،`.
- **WebGL Context Loss Recovery (`390×844`):** `docs/phase11/screenshots/webgl-context-lost-390.png` — calm D32 recovery dialog preserving exact player position and offering clean one-tap reload if the browser does not auto-restore.

---

## 3. Instrumentation & Measured Loading Metrics

Every walk session exposes structured `loadingMetrics` on `window.__WALK_DIAGNOSTICS__()`:
`firstShellMs`, `first3dFrameMs`, `themeReadyMs`, `roomReadyMs`, `visibleArtworkReadyMs`, `movementReadyMs`, `allAssetsMs`, `lateVisibleLoads`, `failedAssetCount`, `duplicateRequests` (deduplicated cache/in-flight hits), and `peakConcurrency`.

### Cold-Cache Throttled Phone Measurements (`chromium-phone-primary`, `390×844`, gzip-enabled local static server)

Command: `pnpm exec playwright test tests/playwright/phase11-network.spec.ts --project=chromium-phone-primary --workers=1 --reporter=list`

| Network Profile (CDP Emulation) | Theme / Photos | `first3dFrameMs` | `themeReadyMs` | `visibleArtworkReadyMs` | `roomReadyMs` (`movementReadyMs`) | Total Wall Time | Target (Section 4.1) | `failedAssetCount` | `peakConcurrency` | Result |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|---|
| **Fast 4G** (`9 Mbps` / `60 ms` RTT) | `white-cube` / 12 | 95 ms | 1,256 ms | 1,448 ms | **6,297 ms** | 6,876 ms | `<= 8 s` | 0 | 4 (`<= 6`) | **PASS** |
| **Slow 4G** (`1.6 Mbps` / `150 ms` RTT) | `japanese-zen` / 6 | 390 ms | 450 ms | 2,465 ms | **4,454 ms** | 4,733 ms | `<= 15 s` | 0 | 3 (`<= 6`) | **PASS** |
| **Slow 3G** (`400 Kbps` / `400 ms` RTT) | `cozy-cottage` / 6 | — | — | — | **8,920 ms** | 9,800 ms | Calm guidance / no infinite spin | 0 | `<= 4` | **PASS** |
| **Corrupt / HTTP 500 GLB** | `white-cube` / 6 | — | — | — | Ready cleanly | 5,500 ms | Zero crash, zero raw errors | Graceful | `<= 4` | **PASS** |

---

## 4. Automated Test Coverage

- **Unit tests (`apps/web/test/phase11Hardening.test.ts`):** Anti-flash `< 180 ms` suppression, real stage transitions (`theme` -> `objects` -> `artworks` -> `ready`), honest indeterminate progress before counts arrive, `10 s` slow-network notice, and `16 s` Enter-anyway unlock.
- **Cross-browser Playwright (`tests/playwright/phase11-hardening.spec.ts`):** Verified across Chromium (`390×844`, `320×568`, `844×390`, `1440×900`), WebKit (`390×844`), and Firefox (`1440×900`), EN + AR RTL, `prefers-reduced-motion`, `forced-colors`, and `200%` zoom.
- **Physical phones (real cellular 4G/3G on Android & iOS):** `NOT TESTED` (instructions in `docs/phase11/MANUAL_TESTS.md`).
