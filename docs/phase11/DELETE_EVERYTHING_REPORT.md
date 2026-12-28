# Phase 11 — Delete Everything Verification Report (`docs/phase11/DELETE_EVERYTHING_REPORT.md`)

**Date:** 2026-12-28  
**Branch:** `phase11/hardening`  
**Automated Verification Command:** `pnpm --filter @our-museum/api-edge test test/phase11Security.test.ts`  
**Result:** **PASS** (local real-SQLite D1 + KV + Realtime/LiveKit ports; live smoke test recorded in `DEPLOYMENT.md`)

---

## 1. Tested Scenario

A disposable museum (`Target Museum A`) was created with the complete lifecycle footprint:
- **Media:** Photo (`thumb` + `large` PNG with EXIF/GPS stripped) AND 2-chunk MP4 video (`poster` + `chunk 0` + `chunk 1`) = **5 private KV objects**.
- **Museum Data:** Metadata, layout, artworks, bilingual wall text, and a persisted guestbook entry (`POST /api/share/guestbook`).
- **Sharing & Auth:** Active 160-bit share link protected by PBKDF2 passcode (`"2026"`), unlocked guest session holding a valid 5-minute HMAC signed download token (`X-Media-Token`).
- **Live Presence:** Active Realtime Durable Object room admin port (`closeRoom`) and LiveKit voice room port (`deleteRoom`).
- **Isolation Control:** Unrelated sibling museum (`Sibling Museum B`) stored in the exact same D1 database and KV namespace.

---

## 2. Step-by-Step Verification Results

| # | Invariant Verified | Expected | Measured Result | Status |
|---|---|---|---|---|
| 1 | Unauthenticated `DELETE /api/museums/:id` | HTTP `401` | `401 UNAUTHORIZED` | **PASS** |
| 2 | Guest share token used as Bearer token on `DELETE` | HTTP `401` | `401 UNAUTHORIZED` (owner prefix `om_own_` required) | **PASS** |
| 3 | Wrong owner token (`Sibling Museum B` owner) on `DELETE` | HTTP `403` | `403 FORBIDDEN` | **PASS** |
| 4 | Simulated Cloudflare KV delete failure during `DELETE` | HTTP `503 DELETION_INCOMPLETE`, never `200`; all 5 keys retained in `pending_object_deletions` outbox | `503 DELETION_INCOMPLETE`, `pending_object_deletions` row count = `5` | **PASS** |
| 5 | Immediate Realtime & LiveKit room closure on `DELETE` | `closeRoom(idA)` & `deleteRoom(idA)` called even before KV completes | Both invoked (`close:<idA>`, `delete:<idA>`) | **PASS** |
| 6 | Immediate end of share, guest, owner & signed media access (despite KV still holding bytes) | `inspectShare` `404`, `unlockShare` `404`, `downloadSignedMedia` `404`, `getOwnerMuseum` `404` | All returned `404` immediately via strongly consistent D1 (`deleting_at` + deleted `share_links`/`media_objects`) | **PASS** |
| 7 | Private media response header before deletion | `Cache-Control: private, no-store, no-transform` | `private, no-store, no-transform` | **PASS** |
| 8 | Outbox drain & tombstone cleanup after KV recovers (owner retry / 6h cron) | HTTP `200`, `deletedObjectsCount === 5`, 0 rows across all 4 D1 tables, 0 KV keys | `200`, `deletedObjectsCount = 5`; D1 `museums=0`, `media_objects=0`, `share_links=0`, `pending_object_deletions=0`; KV `entries.size = 0` | **PASS** |
| 9 | Repeat `DELETE` after completion (idempotence) | Safe `404` (no crash or error leak) | `404 MUSEUM_NOT_FOUND` | **PASS** |
| 10 | Sibling museum isolation (`Sibling Museum B`) | 100% untouched & readable | `200`, title `"Sibling Museum B"` intact | **PASS** |

---

## 3. What Remains in Provider Recovery Copies (Honest Disclosure)

Even after `Delete Everything` returns HTTP `200` with `0` active rows in D1 and `0` live keys in KV:
1. **Cloudflare D1 Time Travel (Free Plan):** Retains automatic point-in-time recovery history for **7 days** (not user-erasable on demand; expires automatically after 7 days). Any restore from Time Travel or an older D1 SQL export MUST reapply the external non-personal **Deletion Ledger** (`scripts/backup-restore-tool.mjs`) so deleted museums cannot resurrect.
2. **Cloudflare Workers KV Edge Caches:** KV is eventually consistent; edge caches may retain raw bytes briefly (up to ~60 s) after `kv.delete()`. Because every download authorizes against strongly consistent D1 first (`media_objects` & `museums`), those cached KV bytes are **completely unreachable** the instant `Delete Everything` runs.
3. **Offline Encrypted Backups (if taken by operator):** Any older off-platform backup archive retains prior snapshots until rotated out; reapplying the external Deletion Ledger immediately removes deleted museums on any restore.
4. **LiveKit / Client Devices:** LiveKit media is ephemeral (not recorded); local creator IndexedDB drafts on the creator's own device are wiped by the client's Delete Everything handler (`storage.clearAll()`), while any photos/selfies the guest manually downloaded to their own phone gallery remain under the guest's OS control.
