# Phase 11 — Network Resilience Report (`docs/phase11/NETWORK_RESILIENCE.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Primary Test Suites:**
- `pnpm exec playwright test tests/playwright/phase11-network.spec.ts --project=chromium-phone-primary --workers=1` (**5/5 PASS**)
- `apps/api-edge/test/worker.test.ts` + `apps/api-edge/test/phase11Security.test.ts` (**23/23 PASS** — transactional publish, upload interruption/expiry cleanup, atomic claim, duplicate rejection)
- `apps/realtime-edge/test/museumRoom.test.ts` + `room.test.ts` (**20/20 PASS** — WS drop, 60 s hibernation-safe reconnect, replay protection)
- `tests/e2e/phase11_soak_test.py` (controlled live WebSocket drops + automatic recovery — updated after soak completion)

---

## 1. Honest Simulation Method Boundaries

| Method Used | What It Realistically Simulates | What It Does NOT Simulate |
|---|---|---|
| **Chromium CDP `Network.emulateNetworkConditions` + `Network.setCacheDisabled`** | Download/upload bandwidth caps, HTTP latency (Fast 4G `9 Mbps / 60 ms`, Slow 4G `1.6 Mbps / 150 ms`, Slow 3G `400 Kbps / 400 ms`), cold-cache transfers over gzip HTTP, offline state | WebRTC UDP packet loss / NAT rebinding; WebKit/Firefox engines; OS-level Wi-Fi -> cellular radio handoff |
| **Playwright Route Interception (`page.route`)** | API wake-up (`503 -> 200`), corrupt/500 GLB asset failures, interrupted uploads & retry | Low-level TCP half-open sockets |
| **Realtime Client Controlled Drop (`simulateNetworkDrop` + `reconnectNow`)** | WebSocket abrupt closure, exponential backoff / ticket refresh, DO hibernation reconnect & state convergence | Physical carrier NAT IP changes across real cell towers |
| **Real Physical Wi-Fi -> Mobile Data Handoff** | **NOT TESTED** (requires physical handset; steps documented in `docs/phase11/MANUAL_TESTS.md`) | — |

---

## 2. Network Condition & Resilience Verification Matrix

| Scenario | Environment / Simulation | Expected Invariant | Measured Result | Status |
|---|---|---|---|---|
| **Normal broadband / local** | Local gzip static server | Immediate load, `0` console errors, `0` failed assets | `small_12` ready `< 1.5 s`, `0` errors | **PASS** |
| **Fast 4G** (`9 Mbps` / `60 ms` RTT) | CDP `chromium-phone-primary` (`390×844`, cache disabled) | Initial room ready `<= 8 s`, `0` errors | **`6,297 ms`** (`6,876 ms` wall), `0` failed assets, `peakConcurrency=4` | **PASS** |
| **Slow 4G** (`1.6 Mbps` / `150 ms` RTT) | CDP `chromium-phone-primary` (`390×844`, cache disabled) | Initial room ready `<= 15 s`, `0` errors | **`4,454 ms`** (`4,733 ms` wall), `allAssetsMs=4,454 ms`, `0` failed assets | **PASS** |
| **Slow 3G** (`400 Kbps` / `400 ms` RTT) | CDP `chromium-phone-primary` (`390×844`, cache disabled) | Honest slow-network notice + Retry / Enter-anyway, never spins forever, zero raw errors | **`8,920 ms`** roomReady (`9.8 s` wall), zero raw error text, zero unhandled rejections | **PASS** |
| **Offline & Online Recovery (Creator)** | Playwright `context.setOffline(true -> false)` + `offline`/`online` events | Calm offline banner, draft edits preserved in IndexedDB/memory, banner clears on reconnect, zero data loss | Draft text edited while offline preserved 100%, calm banner shown & cleared, `0` page errors | **PASS** |
| **Share Link During API Wake-Up (`503 -> 200`)** | Playwright route `503` on first `/health`, `200` on retry + `/api/share/inspect` | Calm waking screen, retries with backoff, no raw `503`/`TypeError`, token stays strictly in `#visit/<token>` fragment | Passed in `948 ms`; `0` HTTP URLs contained share token; zero raw status codes | **PASS** |
| **Corrupt / HTTP 500 GLB Asset** | Playwright route returns HTTP `500` `"corrupt"` for a non-hero GLB | Automatic 1-retry (`350 ms` backoff), then graceful degradation; room renders & enters cleanly with zero raw errors | Entered cleanly in `5.5 s`, `drawCalls > 0`, `0` page errors, zero `"500"` / `"Failed to load GLB"` text | **PASS** |
| **Interrupted Upload & Duplicate Upload Protection** | `apps/api-edge/test/worker.test.ts` + `phase11Security.test.ts` | Single-use atomic upload claims (`claim_id` + `staging_object_key`), replayed upload token rejected (`409`/`401`), incomplete/abandoned uploads cleaned by 6h cron with zero broken museum references | Atomic claim replay rejected; cron sweeps abandoned uploads cleanly | **PASS** |
| **Transactional Publish (No Partial Publish)** | `apps/api/src/core/service.ts` + `apps/api-edge/src/d1Repo.ts` | Museum doc update uses optimistic CAS `revision` check; media objects finalized & verified before museum points to them; failed publish leaves existing revision intact | Verified in `worker.test.ts` + `phase7Guestbook.test.ts` | **PASS** |
| **WebSocket Drop & Reconnect** | `apps/realtime-edge/test/museumRoom.test.ts` + 30-min local soak | 60 s hibernation-safe reconnect restores participant pose, avatar profile, and room membership without duplicate ghost avatars or token leaks | Unit/DO tests **PASS**; 30-min soak recovered **`5/5` drops** (`829.9–2,357.6 ms`, `0.000 m` convergence) + secondary themes `2/2` (`1,089–1,106 ms`) | **PASS** |
| **LiveKit Voice Unavailable / Drop** | `apps/api-edge/test/phase6.test.ts` + `WalkDemo.tsx` | Typed `VOICE_NOT_CONFIGURED` / disconnect fallback to ephemeral text chat; never crashes 3D room | Verified **PASS** | **PASS** |
| **Physical Wi-Fi -> Cellular Handoff** | Real Android & iOS phones | Clean WebSocket + LiveKit reconnect without reload | Requires physical phones (`MANUAL_TESTS.md`) | **NOT TESTED** |
