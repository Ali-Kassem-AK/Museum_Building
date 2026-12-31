# Phase 11 — Deployment & Rollback Record (`docs/phase11/DEPLOYMENT.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Zero-Cost Constraint:** `$0/month` strictly preserved (HF Static Space + Cloudflare Workers Free + D1 Free + Private Workers KV + SQLite Durable Objects + LiveKit Free Build + Free Groq). Zero duplicate resources created.

---

## 1. Pre-Deploy Inventory & Verified D1 Backup (Recorded BEFORE Any Deployment)

| Service | Resource / URL | Pre-Phase-11 Live Version / Commit | Changed in Phase 11? |
|---|---|---|---|
| **Frontend (`museum-web`)** | HF Static Space `AliiiS/museum-web` (`https://aliiis-museum-web.static.hf.space/`) | `835053b6a1ed3da40c6a342400779507a4ac7597` | **YES** (P0 meta CSP, P1 quality tiers + LOD1 medium + priority GLB queue + D32 gallery loading screen + WebGL context loss recovery) |
| **API (`our-museum-api`)** | Cloudflare Worker (`https://our-museum-api.our-museum-realtime-edge.workers.dev`), D1 `our-museum-db` (`805df0fc-6ea4-4963-967e-a2b068cd744d`), KV `MUSEUM_MEDIA_KV` (`e2cfcc31530f4c6991aab3305c91c7c8`) | `0abe663a-8304-4d8b-98bd-a433fda94c7b` | **YES** (P0 25 MP decompression bomb cap, `Cache-Control: private, no-store, no-transform`, `X-Frame-Options: DENY`, `CSP: default-src 'none'; frame-ancestors 'none'`, `HEAD /health`, dead route cleanup; zero D1 schema breaking changes) |
| **Realtime (`our-museum-realtime`)** | Cloudflare Worker (`https://our-museum-realtime.our-museum-realtime-edge.workers.dev`), SQLite DO `MuseumRoom` | `f2b2afce-c171-4b4b-873d-dfce49c60e00` | **YES** (P0 defense-in-depth security headers on all HTTP/error/health responses: `X-Frame-Options: DENY`, `CSP`, `nosniff`, `Referrer-Policy: no-referrer`, `no-store`, `X-Robots-Tag: noindex, nofollow`) |

### Pre-Deploy D1 Backup (Verified Before Any Deploy)
- **Off-Platform SQL Dump (strictly outside Git):** `C:\Users\alika\.our-museum-backups\d1-our-museum-db-2026-12-28-pre-phase11.sql` (`131,407` bytes)
- **D1 Time Travel Bookmark:** `00000065-00000000-0000514f-0f6b86cf082044f91479de7aa8f98779`
- **Disposable SQLite Integrity Verification:** `PRAGMA integrity_check = ok` (`museums`: 9, `media_objects`: 13, `share_links`: 9, `pending_object_deletions`: 0, `rate_limits`: 63).
- **Migrations:** Zero destructive or non-backward-compatible migrations in Phase 11 (existing D1 schema unchanged).

---

## 2. Rollback Procedure (Written BEFORE Deployment)

If any post-deploy smoke test fails, roll back immediately in reverse order, verify the rollback, then diagnose and fix locally:

### A. Roll Back `our-museum-realtime`
```powershell
pnpm --filter @our-museum/realtime-edge exec wrangler rollback f2b2afce-c171-4b4b-873d-dfce49c60e00 --yes
curl.exe -s https://our-museum-realtime.our-museum-realtime-edge.workers.dev/health
```

### B. Roll Back `our-museum-api`
```powershell
pnpm --filter @our-museum/api-edge exec wrangler rollback 0abe663a-8304-4d8b-98bd-a433fda94c7b --yes
curl.exe -s https://our-museum-api.our-museum-realtime-edge.workers.dev/health
```

### C. Roll Back `AliiiS/museum-web` (HF Static Space)
```powershell
# Re-checkout or pull prior live Space snapshot commit 835053b6a1ed3da40c6a342400779507a4ac7597 and upload:
git clone https://huggingface.co/spaces/AliiiS/museum-web .stage-rollback-web
cd .stage-rollback-web
git checkout 835053b6a1ed3da40c6a342400779507a4ac7597
hf upload AliiiS/museum-web . . --repo-type space --delete="*" --exclude=".git/*"
# Verify https://aliiis-museum-web.static.hf.space/ loads with 0 console errors
```

### D. Emergency D1 Restore (Only If Data Corruption Occurs — Never Needed for Stateless Worker Rollback)
See `docs/phase11/BACKUP_RESTORE_RUNBOOK.md` Section 5 (Time Travel bookmark `00000065-00000000-0000514f-0f6b86cf082044f91479de7aa8f98779` + mandatory external Deletion Ledger reapply).

---

## 3. Post-Deploy Versions & Smoke Verification (2026-12-28)

All preconditions were verified BEFORE deploying: CI run [`52204970309`](https://github.com/Ali-Kassem-AK/Museum_Building/actions/runs/52204970309) green, off-platform pre-deploy D1 backup verified (`d1-our-museum-db-2026-12-28-pre-phase11.sql`, `PRAGMA integrity_check = ok`), and rollback procedures documented above.

### Rollback Drill & Fix Record (Real Production Incident Prevented by Smoke Test)
1. First `AliiiS/museum-web` upload (`16a78719446e9f034b98fb73939ae630b79e8fef`) ran the live smoke test and immediately caught that Hugging Face Static Spaces redirects large `.woff2` and `.glb` files through `https://us.aws.cdn.hf.co/xet-bridge-us/...`, which our initial `<meta>` CSP blocked.
2. Per Section 11 discipline, **rollback was executed first** to pre-Phase-11 `835053b6` (`45e841047aa15b6ee5a2840f6bea296863f07160` in `51 s`) and verified clean via live `curl`, proving the rollback procedure works end-to-end.
3. Fixed `apps/web/index.html` to include `https://*.hf.co` in `font-src`, `img-src`, `media-src`, and `connect-src`, rebuilt (`check:budgets` PASS), redeployed to **`817894d71bdf59e7b239e0d6e70931341b52458a`**, and re-ran the full live smoke test -> **100% PASS, 0 console/page errors, `failedAssetCount = 0`**.

### Final Live Production Inventory

| Service | Deployed Version / Commit | Health, Bindings & Security Headers | Short Live Smoke Test Result |
|---|---|---|---|
| **`our-museum-realtime`** | **`e1365b47-47bf-4cbc-a666-723f378be24b`** (`7 ms` startup; `MUSEUM_ROOMS` DO intact) | `GET /health` HTTP `200`, `ACAO: https://aliiis-museum-web.static.hf.space`, `X-Frame-Options: DENY`, `CSP: default-src 'none'; frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `no-store`, `noindex`; `/ws/museum` evil origin rejected (`400`/`403`) | **PASS** (live guest WS `"connected"` in smoke test) |
| **`our-museum-api`** | **`407e5c0b-34c9-4fac-aa76-140154f02284`** (`10 ms` startup; `MUSEUM_DB`, `MUSEUM_MEDIA_KV`, `REALTIME_SERVICE`, `0 */6 * * *` cron, `voiceConfigured: true`, `aiConfigured: true`, `aiModel: "qwen/qwen3.8-27b"` intact) | `GET /health` & `HEAD /health` HTTP `200`; disallowed `Origin: https://evil.example` -> HTTP `403`; full security headers verified live (`X-Frame-Options: DENY`, `CSP`, `nosniff`, `no-store`, `Referrer-Policy: no-referrer`, `noindex`) | **PASS** (create, upload, publish, share, guest unlock, Delete Everything -> `guest-error-invalid`, `0` orphans) |
| **`AliiiS/museum-web`** | **`817894d71bdf59e7b239e0d6e70931341b52458a`** (`57.8 kB` gz Landing JS, `0 B` Three.js, `199.8 kB` phone first load) | Live `<meta http-equiv="Content-Security-Policy">` verified with `https://*.hf.co`; HF sends `HSTS`, `COOP: same-origin`, `ETag` | **PASS** (Landing EN + AR `dir="rtl"`, Creator -> upload -> `ottoman-turkish-palace` -> publish -> Guest 3D `dc=23`, `roomReadyMs=3437 ms`, `failedAssetCount=0`, `mp=connected`, Delete Everything verified, **`0` console/page errors**) |

### Environment Results Separation
- **Local unit/integration/security/deletion/backup:** PASS (`vitest`, `pytest`, `backup-restore-tool --self-test`, `api-edge`, `realtime-edge`).
- **GitHub Actions CI:** PASS (run [`52204970309`](https://github.com/Ali-Kassem-AK/Museum_Building/actions/runs/52204970309)).
- **Headless cross-browser Playwright + 30-min local soak:** Verified locally against emulated stack (see `E2E_MATRIX.md`, `NETWORK_RESILIENCE.md`, `SOAK_TEST_REPORT.md`).
- **Live production short smoke:** PASS (see table above; < 0.05% daily free quota used; zero orphaned museums).
- **Physical Android & iOS handsets / real human / real screen reader:** **`NOT TESTED`** (`docs/phase11/MANUAL_TESTS.md`).
