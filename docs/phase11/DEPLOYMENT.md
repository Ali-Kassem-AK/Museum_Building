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

## 3. Post-Deploy Versions & Smoke Verification

*(Populated immediately after CI passes and guarded deployments complete.)*

| Service | Deployed Version / Commit | Health & Header Check | Smoke Test Result |
|---|---|---|---|
| `our-museum-realtime` | *Pending CI green* | *Pending* | *Pending* |
| `our-museum-api` | *Pending CI green* | *Pending* | *Pending* |
| `AliiiS/museum-web` | *Pending CI green* | *Pending* | *Pending* |
