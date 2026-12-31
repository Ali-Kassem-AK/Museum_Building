# Phase 11 — Hardening Final Report (`docs/phase11/FINAL_REPORT.md`)

**Status:** **`ENGINEERING COMPLETE, PHYSICAL VERIFICATION PENDING`**  
**Date:** 2026-12-28  
**Branch / PR:** `phase11/hardening` -> PR `#2` (`https://github.com/Ali-Kassem-AK/Museum_Building/pull/2`, NOT merged to `main`)  
**Hosting Cost:** **`$0/month`** strictly preserved (zero paid tiers, zero credit cards, zero new services)

---

## 1. Executive Summary & Deployment State

All **P0** (security, privacy, Delete Everything, backup/restore), **P1** (smartphone performance, unified quality tiers, D32 gallery loading screen, memory disposal, WebGL context recovery), **P2** (cross-browser E2E matrix, network resilience, 30-minute continuous two-user soak + secondary themes, CI hardening, runbooks & manual test guide), and **P3** (asset optimization adoption/rejection with data) engineering gates **PASSED** with full evidence.

### Live Production State (All Deployed & Smoke-Tested)
- **Frontend (`AliiiS/museum-web`):** `https://aliiis-museum-web.static.hf.space/` — commit **`817894d71bdf59e7b239e0d6e70931341b52458a`** (rollback drill verified live at `45e84104` before fixing HF Xet CDN `https://*.hf.co` in `<meta>` CSP; post-deploy live smoke **PASS** with `0` console/page errors, `0` failed assets, `3.4 s` Turkish Palace 3D load, Arabic RTL verified, Delete Everything verified).
- **API (`our-museum-api`):** `https://our-museum-api.our-museum-realtime-edge.workers.dev` — version **`407e5c0b-34c9-4fac-aa76-140154f02284`** (`10 ms` startup, `GET`/`HEAD /health` `200`, `voiceConfigured: true`, `aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"`, disallowed Origin `403`, full security headers live).
- **Realtime (`our-museum-realtime`):** `https://our-museum-realtime.our-museum-realtime-edge.workers.dev` — version **`e1365b47-47bf-4cbc-a666-723f378be24b`** (`7 ms` startup, `GET /health` `200`, full security headers live, live guest WS connected).
- **Pre-Deploy D1 Backup (Outside Git):** `C:\Users\alika\.our-museum-backups\d1-our-museum-db-2026-12-28-pre-phase11.sql` (`131,407` bytes, Time Travel bookmark `00000065-00000000-0000514f-0f6b86cf082044f91479de7aa8f98779`, `PRAGMA integrity_check = ok`).

### What the Supervisor Needs to Do
1. **Rotate `GROQ_API_KEY`** in Groq Console and update `wrangler secret put GROQ_API_KEY` on `our-museum-api` (flagged in `DECISIONS.md` D31 & `SECURITY_REVIEW.md` S-08; agent is not authorized to rotate production secrets).
2. **Run physical phone & screen-reader tests** using the plain-language checklist in [`docs/phase11/MANUAL_TESTS.md`](./MANUAL_TESTS.md) (Android Chrome, iPhone iOS Safari, two phones on separate Wi-Fi + 4G/5G networks for 30 min, VoiceOver/TalkBack/NVDA).
3. **Review and merge PR `#2`** (`phase11/hardening` -> `main`) when satisfied. *(Note: `phase11/hardening` branches from local `redesign/title-styles-11` `1e497bc` so it includes the already-live D38 11 Title Styles & D39 minimalist characters cleanly on top of `db7406e`.)*

---

## 2. Smartphone Performance, Loading Experience & Before/After Table

### Key Changes (`PERFORMANCE_REPORT.md`, `LOADING_EXPERIENCE.md`)
- **Quality Tiers & Capability Probing (`qualityTier.ts`):** Added real WebGL capability probing (`maxTextureSize`, `maxCombinedTextureUnits`, `isWebGL2`, ASTC/ETC2/BPTC/S3TC — zero UA sniffing), `medium` DPR `[1, 1.35]`, cautious upward step-up hysteresis (`16 s < 20 ms`, `12 s` post-drop cooldown, max `1`/session), and persisted learned tier (`om_learned_quality_tier_v1`).
- **Medium-Tier `LOD1`-First & Room-First Priority Queue (`ThemeGlbLayer.tsx`, `glbAssetLoader.ts`):** Starts `medium` phones on lightweight `LOD1` (upgrading nearby sculptures to `LOD0` on close approach), prioritizes entrance-room & hero GLBs (`high` vs `normal` queue), bounds concurrency (`low: 3`, `medium: 4`, `high: 6`), retries once on transient failure, and disposes all GLB caches on `WalkDemo` unmount (`disposeThemeGlbCache()`).
- **D32 Gallery Loading Screen (`loadingTelemetry.ts`, `WalkDemo.tsx`):** Honest real-count stages (`theme` -> `objects` -> `artworks` -> `ready`), `180 ms` anti-flash, `10 s` slow-network Retry, `16 s` Enter-anyway escape hatch, and gesture-safe audio unlock. Visually verified phone captures:
  - English (`390×844`): [`docs/phase11/screenshots/loading-gallery-en-390.png`](./screenshots/loading-gallery-en-390.png)
  - Arabic RTL (`390×844`): [`docs/phase11/screenshots/loading-gallery-ar-390.png`](./screenshots/loading-gallery-ar-390.png)
  - WebGL Context Loss Recovery (`390×844`): [`docs/phase11/screenshots/webgl-context-lost-390.png`](./screenshots/webgl-context-lost-390.png)
- **WebGL Context Loss & Background Pause:** `webglcontextlost`/`restored` handlers preserve exact player coordinates (`om_walk_pose_recovery_v1`), set `frameloop="never"` when hidden or lost, and surface a calm D32 recovery dialog.
- **P3 Asset Optimizations:** GPU instancing (`33–105` draw calls), Meshopt+WebP, Cycles baked lighting, and shell-only `sw.js` verified & kept; **KTX2/Basis** (`~250 KB` transcoder vs `174–308 KB` LOD1 WebP textures) and **static material atlases** rejected with measured data.

### Before vs After Comparison (Headless Chromium SwiftShader — Comparative Only, Not Physical GPU FPS)

| Metric | Before (Baseline) | After (Phase 11) | Delta / Target | Status |
|---|---|---|---|---|
| Landing initial JS / CSS / First Load | `57.8 kB` / `12.1 kB` / `199.8 kB` (`0 B` Three.js) | **`57.8 kB` / `12.1 kB` / `199.8 kB` (`0 B` Three.js)** | `<= 100 / 20 / 600 kB` | **PASS** |
| `small_12 / medium` Draw Calls / Tris / Tex | `100` / `225,411` / `76` | **`63` (-37%) / `94,912` (-58%) / `58` (-24%)** | `< 150` dc | **PASS** |
| `small_12 / medium` SwiftShader FPS / p95 | `22.0 FPS` / `283.3 ms` | **`37.0 FPS` (+68%) / `16.8 ms` (-94%)** | Comparative | **PASS** |
| `large_120 / medium` Draw Calls / Tris / Tex | `103` / `212,175` / `100` | **`78` (-24%) / `113,819` (-46%) / `67` (-33%)** | `< 150` dc | **PASS** |
| `large_120 / medium` SwiftShader FPS / p95 | `17.5 FPS` / `333.3 ms` | **`27.7 FPS` (+58%) / `83.4 ms` (-75%)** | Comparative | **PASS** |
| Cold-Cache Fast 4G (`9 Mbps / 60 ms`) Room Ready | — | **`6,297 ms`** (`6,876 ms` wall) | `<= 8 s` | **PASS** |
| Cold-Cache Slow 4G (`1.6 Mbps / 150 ms`) Room Ready | — | **`4,454 ms`** (`4,733 ms` wall) | `<= 15 s` | **PASS** |
| Route Cycle Heap Growth (3×, GC-Normalized) | `25.24 -> 27.20 MB` (`+7.8%`) | **`2.39 -> 2.39 -> 2.39 MB` (`0.0%`)** | `<= 15%` | **PASS** |
| Theme Switch Peak / End Heap (10 Switches) | `115.98 MB` / `49.04 MB` | **`77.48 MB` (-33%) / `24.02 MB` (-51%)** | `<= 15%` (`-69%`) | **PASS** |
| Large 120-Photo Load/Exit Cycle (2×) | `53.02 -> 49.77 MB` | **`15.93 -> 2.48 -> 14.71 -> 2.48 MB` (`-7.7%`)** | `<= 15%` | **PASS** |
| 16 Themes × 3 Tiers 360° Stability & Richness | `48/48` / `16/16` | **`48/48` PASS (`hidden=0`) / `16/16` PASS** | Zero vanishing | **PASS** |

---

## 3. E2E Matrix, Network Resilience & 30-Minute Soak Summary

- **Cross-Browser E2E Matrix (`E2E_MATRIX.md`):**
  - **Chromium (`320×568`, `390×844`, `844×390`, `1440×900`):** EN + AR RTL, clean-profile Creator -> Guest -> Walk (`49.7 s`), `axe-core` WCAG 2.1 AA (`0` serious/critical on phone & desktop), `200%`/`320%`/`400%` zoom, forced colors, reduced motion, virtual keyboard (`390×420`), WebGL context loss/restoration, memory hygiene (`-8.8%`) — **PASS**.
  - **WebKit (`390×844`, `844×390`, `1440×900`; *not iOS Safari*):** EN + AR RTL, Creator Steps 1..7, Guest Passcode (`1.7 s`), 3D loadingMetrics (`24.5 s`), forced colors & reduced motion — **PASS**.
  - **Firefox (`390×844`, `1440×900`):** EN + AR RTL, Creator Steps 1..7, Guest Passcode, 3D loadingMetrics (`5.1 s`), forced colors & reduced motion — **PASS**.
- **Network Resilience (`NETWORK_RESILIENCE.md`):** `5/5` CDP/route resilience tests PASS (Fast 4G `6.30 s`, Slow 4G `4.45 s`, Slow 3G `8.92 s`, Creator offline/online draft preservation, Guest API `503 -> 200` wake-up with fragment-only token, HTTP 500/corrupt GLB recovery).
- **30-Minute Continuous Two-User Soak (`SOAK_TEST_REPORT.md`):** Zero-quota local Miniflare stack passed **4 separate runs**:
  - 2-min rehearsal (`grand-gallery`): `122.1 s`, `36` samples, `1/1` drop (`832 ms`), `0` errors — **PASS**.
  - **30-min continuous soak (`grand-gallery`):** **`1,801.9 s`**, **`592` samples**, `thirdParticipantRejected: true`, `holdHandsVerified: true`, **`5/5` controlled WS drops auto-recovered (`830–2,358 ms`)**, `maxDrawCalls = 53`, **`0.000 m` final convergence**, bounded `26.76 / 24.54 MB` median heap, `888` moves sent, `0` invalid msgs, `0` console/page/crash/asset errors, `cleanedUp: true` — **PASS**.
  - Secondary themes: `ottoman-turkish-palace` (`92.7 s`, `maxDrawCalls=47`, `0` errors) & `egyptian-temple` (`91.7 s`, `maxDrawCalls=40`, `0` errors) — **BOTH PASS**.

---

## 4. Security, Recovery & Delete Everything

- **Security (`SECURITY_REVIEW.md`):** **0 unresolved Critical/High issues.** Fixed 25 MP decompression bomb cap (TS + Python), `Cache-Control: private, no-store, no-transform` on private signed media, complete Worker defense-in-depth headers (`X-Frame-Options: DENY`, `CSP: default-src 'none'; frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `no-store`, `noindex`), `<meta>` CSP on HF Static Space (`https://*.hf.co` verified live), `workerd`-compliant `limits.ts` module split (caught by local Miniflare before deploy!), strongly consistent D1 gating over eventually consistent KV, and zero tracked secrets/backups.
- **Backup & Restore (`BACKUP_RESTORE_RUNBOOK.md`):** Verified Cloudflare Free 7-day D1 Time Travel + off-platform SQL export (`d1-our-museum-db-2026-12-28-pre-phase11.sql`, `PRAGMA integrity_check = ok`). Built zero-dep AES-256-GCM binary-safe KV archiver + per-object SHA-256 + external non-personal Deletion Ledger (`scripts/backup-restore-tool.mjs`, wired into CI), verified across 2 full synthetic restore passes (`docs/phase11/backup-restore-proof.json`).
- **Delete Everything (`DELETE_EVERYTHING_REPORT.md`):** Verified end-to-end across D1 + KV + outbox retry + Realtime/LiveKit eviction + sibling isolation + repeat `404` + live production smoke (`guest-error-invalid`). Provider recovery copies (7-day D1 Time Travel, brief KV edge cache) honestly disclosed.

---

## 5. Top Remaining Risks & Outstanding Manual Tests

1. **Physical Smartphone GPU, Thermal & Cellular Reality (`NOT TESTED`):** Headless SwiftShader cannot prove physical Android/iOS GPU frame pacing, Safari WebGL memory limits, real Wi-Fi -> 4G/5G handoff, or 30-minute phone battery/heat (`MANUAL_TESTS.md`).
2. **HF Static Space HTTP Header Limitation (`S-04`):** HF Static Spaces cannot emit HTTP `frame-ancestors` CSP or custom `Cache-Control` headers (`<meta>` CSP mitigates script/connect/font/media origins, while clickjacking header protection awaits Phase 12 custom domain / Cloudflare proxy).
3. **`GROQ_API_KEY` Rotation (`S-08`):** Key previously shared in Phase 8 chat remains to be rotated by supervisor in Groq Console.
4. **Real Screen Readers & Non-Technical Human Session (`NOT TESTED`):** Automated `axe-core` passed `0` violations, but real VoiceOver/TalkBack/NVDA and human usability testing require the supervisor (`MANUAL_TESTS.md`).

---

## 6. Plain-Language Summary (What Changed & How to Check It)

**What changed:**
- Opening a 3D museum on a phone now shows a calm, gallery-style loading card in English or Arabic that counts real objects as they load, prioritizes the room you stand in first, and never spins forever on slow mobile data.
- Mid-range phones now load lighter 3D room models first (sharpening sculptures when you step close) and clean up memory the moment you leave a room. If a phone pauses WebGL in the background, your spot in the museum is remembered and restored calmly.
- Private photos and videos are never cached by the browser (`no-store`), oversized image bombs are blocked, all API/realtime servers send strict security headers, and a verified off-platform backup + deletion-ledger tool ensures deleted museums stay deleted even after a database restore.
- Two virtual visitors walked together continuously for 30 minutes across rooms, emotes, Hold hands, and 5 forced network drops with zero crashes, zero leaks, and exact position sync.

**How to check it yourself:**
1. Open **`https://aliiis-museum-web.static.hf.space/`** on your phone.
2. Follow the numbered checklist in **[`docs/phase11/MANUAL_TESTS.md`](./MANUAL_TESTS.md)** (Android, iPhone, two phones on Wi-Fi + 4G/5G for 30 minutes, and VoiceOver/TalkBack).
3. Rotate your `GROQ_API_KEY` in Groq Console and run `pnpm --filter @our-museum/api-edge exec wrangler secret put GROQ_API_KEY`.
