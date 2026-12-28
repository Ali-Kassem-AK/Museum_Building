# Phase 11 — Two-User Continuous Multiplayer Soak Report (`docs/phase11/SOAK_TEST_REPORT.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Script:** `tests/e2e/phase11_soak_test.py` via zero-quota local Miniflare stack (`scripts/run-local-soak-stack.mjs`, CI workflow `.github/workflows/phase11-soak.yml`)  
**Cloud Quota Spent:** **0** (100% local Miniflare D1 + KV + SQLite Durable Objects + local static web server; zero production requests)

> **Physical Hardware Boundary:** Headless Chromium uses SwiftShader software WebGL on Windows (`390×844` mobile viewport × 2 completely independent browser contexts). Real 2-phone cross-network soak (thermal throttling, battery drain, cellular NAT handoff, real GPU FPS) is **`NOT TESTED`** and documented step-by-step in `docs/phase11/MANUAL_TESTS.md` (Test 3).

---

## 1. Summary of All Four Soak Runs

Every run tested two completely independent browser contexts (separate cookies, storage, IndexedDB, and identities): synthetic photo upload -> multi-room Creator publish -> fragment-only `#visit/<token>` share -> Guest join -> **3rd participant rejection** -> continuous multi-room walking, 360° rotation, intermittent pauses, emotes (`wave`/`heart`/`happy`/`dance`/`sit`), server-authoritative **Hold hands**, controlled WebSocket network drops & automatic reconnects, 5-second flushed JSONL telemetry, final position convergence, and **Delete Everything** teardown. Zero tokens or personal data appear in any sample log or summary.

| Run | Theme | Duration | Samples (5 s) | 3rd Rejected | Hold Hands | Controlled WS Drops (Reconnect ms) | Max Draw Calls | Median Heap (Host / Guest) | Peak Heap (Host / Guest) | Final Convergence | Failed GLB/Art / Invalid Msgs / Errors | Delete Cleanup | Verdict |
|---|---|---:|---:|:---:|:---:|---|---:|---|---|---:|---:|:---:|---|
| **2-Min Rehearsal** | `grand-gallery` | `122.1 s` | `36` | YES | YES | `1/1` (`832.3 ms`) | `44` | `29.67 / 22.80 MB` (end) | `30.80 / 25.63 MB` | `0.000 m` | `0 / 0 / 0` | YES | **PASS** |
| **30-Min Continuous Soak** | `grand-gallery` | **`1,801.9 s`** | **`592`** (`296`×2) | **YES** | **YES** | **`5/5`** (`2357.6`, `1632.8`, `900.1`, `836.3`, `829.9 ms`) | **`53`** | **`26.76 / 24.54 MB`** | `49.13 / 41.66 MB` | **`0.000 m`** | **`0 / 0 / 0`** | **YES** | **PASS** |
| **Secondary Theme 1** | `ottoman-turkish-palace` | `92.7 s` | `26` | YES | YES | `1/1` (`1,105.9 ms`) | `47` | `25.33 / 28.29 MB` (end) | `35.58 / 28.42 MB` | `0.000 m` | `0 / 0 / 0` | YES | **PASS** |
| **Secondary Theme 2** | `egyptian-temple` | `91.7 s` | `28` | YES | YES | `1/1` (`1,088.8 ms`) | `40` | `30.54 / 27.31 MB` (end) | `30.15 / 35.55 MB` | `0.000 m` | `0 / 0 / 0` | YES | **PASS** |

---

## 2. Detailed 30-Minute Soak Telemetry (`docs/phase11/soak-30min-summary.json`, `soak-30min-samples.jsonl`)

- **Duration:** `1,801.9 s` (`30 min 1.9 s`), `592` samples written (`296` host + `296` guest, flushed to disk every `5 s`).
- **Multiplayer Sync & Protocol Integrity:**
  - `movesSent`: `888` (host) / `888` (guest)
  - `posesReceived`: `886` (host) / `884` (guest)
  - `invalidMsgs`: **`0`** (host) / **`0`** (guest)
  - RTT: median **`2 ms`** (host) / **`3 ms`** (guest), overall avg `26.8 ms` (including concurrent Playwright CPU load during minutes 1–16; `1–3 ms` once un-contended)
  - Final pose convergence at `t = 1800.4 s`: Host `[8.93, 9.91]` == Guest `remotePos [8.93, 9.91]` (**`0.000 m`**); Guest `[-0.12, 9.72]` == Host `remotePos [-0.12, 9.72]` (**`0.000 m`**).
- **Controlled Drop Recovery (`5/5` Auto-Recovered Without Reload or Ghost Avatars):**
  - `t = 301.4 s` (guest): `2,357.6 ms`
  - `t = 604.2 s` (host): `1,632.8 ms`
  - `t = 907.3 s` (guest): `900.1 ms`
  - `t = 1208.3 s` (host): `836.3 ms`
  - `t = 1509.5 s` (guest): `829.9 ms`
- **Memory & Rendering Stability:**
  - Host JS heap (`performance.memory`): min `24.23 MB`, **median `26.76 MB`**, p95 `38.15 MB`, peak `49.13 MB`, sawtooth GC returning to `29.15 MB` at end (bounded, zero unbounded leak).
  - Guest JS heap: min `21.22 MB`, **median `24.54 MB`**, p95 `33.64 MB`, peak `41.66 MB`, end `33.17 MB` (bounded, zero unbounded leak).
  - Draw calls: median `22 / 23`, max **`47 / 53`** (`<< 150` budget).
  - SwiftShader FPS: median `12.1 FPS` while sharing CPU with 2 browsers + local Workers (`21.7 FPS` at `t=1800 s` un-contended). *Note: Software CPU WebGL FPS is not physical phone GPU FPS.*
- **Errors & Security:** `0` crashes, `0` page errors, `0` console errors, `0` failed GLBs, `0` failed artworks, `tokenLeakedInUrls: false`, `cleanedUp: true`.

---

## 3. Raw Evidence Paths (Sanitized — Zero Tokens / Zero Personal Data)

- `docs/phase11/soak-rehearsal-summary.json` & `docs/phase11/soak-rehearsal-samples.jsonl`
- `docs/phase11/soak-30min-summary.json` & `docs/phase11/soak-30min-samples.jsonl`
- `docs/phase11/soak-turkish-summary.json` & `docs/phase11/soak-turkish-samples.jsonl`
- `docs/phase11/soak-egyptian-summary.json` & `docs/phase11/soak-egyptian-samples.jsonl`

---

## 4. Physical Two-Phone Cross-Network Soak

- **Status:** **`NOT TESTED`** (no physical Android/iOS phones attached to the agent environment).
- **Instructions for Supervisor:** `docs/phase11/MANUAL_TESTS.md` — Test 3 covers two phones on separate networks (Wi-Fi + 4G/5G), voice chat, Airplane-Mode reconnect, and 30-minute temperature & battery logging.
