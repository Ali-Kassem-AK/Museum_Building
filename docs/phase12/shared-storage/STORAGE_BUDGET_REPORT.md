# Phase 12 — Shared 9.5 GB Project Storage Budget & Resumable Multipart Architecture

**Date:** 2026-12-30  
**Branch:** `phase12/shared-storage-budget` (branched from `phase12/artwork-quality-overhaul` @ `316b62f`)  
**Monthly Infrastructure Cost:** **$0.00 / month** (strictly zero paid Cloudflare plans, zero credit cards, zero automatic overages)

---

## 1. Executive Summary & Live Cloudflare Account Audit

The arbitrary **`500 MB` per-museum private cloud storage restriction** (`"This museum exceeds the 500 MB private cloud storage quota. Remove a large file and try again."`) has been **completely removed** from the shared contract, backend validation, SQLite/D1 accounting, client pre-flight checks, error dictionary, and Creator/Share UI, and replaced with an authoritative, configurable **project-wide shared storage budget** targeting **`9.5 GB` (`9,500,000,000` bytes)** across all museums in Our Museum.

### Live Cloudflare Account Inspection (Account `95196ba70e0f74f890dd9780cd205f2c`, Verified 2026-12-30)

Before enabling any storage ceiling in production, the live Cloudflare account was inspected directly via Wrangler CLI:

| Resource | Live Verification Command & Result | Free Allowance | Verified Live Usage | Other Account Usage | Safety Headroom | Live Safe Ceiling |
|---|---|---:|---:|---:|---:|---:|
| **Cloudflare R2** | `wrangler r2 bucket list` → **`Please enable R2 through the Cloudflare Dashboard. [code: 10042]`** (R2 is NOT enabled; activating R2 in Cloudflare Dashboard requires attaching a payment method / credit card) | `10,000,000,000 B` (`10 GB-month`) when activated | `0 B` (`0` buckets) | `0 B` | `500,000,000 B` (`0.5 GB`) | **`9,500,000,000 B` (`9.5 GB`)** once R2 is enabled & bound |
| **Cloudflare Workers KV Free (`MUSEUM_MEDIA_KV`)** | `wrangler kv namespace list` (`1` namespace `e2cfcc31530f4c6991aab3305c91c7c8`), `wrangler kv key list --remote` (`19` keys matching `19` D1 `ready` rows; `0` orphans, `0` pending deletions) | `1,000,000,000 B` (`1.0 GB` storage, `1,000` writes/day, `1,000` deletes/day, `100,000` reads/day, `25 MiB`/value) | **`6,448,391 B` (`6.45 MB`)** across `6` active museums (`10` museum rows total) | `0 B` (`0` other namespaces) | `50,000,000 B` (`50 MB`) | **`950,000,000 B` (`950 MB`)** active live today |
| **Cloudflare D1 Free (`our-museum-db`)** | `wrangler d1 list` (`1` database `805df0fc-6ea4-4963-967e-a2b068cd744d`) | `500 MB` / DB (`5 GB` account) | `225,280 B` (`0.23 MB`) | `0 B` | N/A (metadata only) | Metadata only |

### Critical `$0/month` Honesty & Zero-Code R2 Upgrade Path

- **Why the live Worker enforces `950 MB` (`950,000,000 B`) today instead of `9.5 GB`:** Cloudflare R2 requires adding a credit card in the Cloudflare Dashboard before creating buckets (`code: 10042`). Per strict project policy (*"Do not upgrade Cloudflare or enable billing"*, *"No credit-card requirement"*, *"Configure the effective storage ceiling to the lower of our requested 9.5 GB project budget and the safely available free storage capacity"*), R2 was **not** activated on a billing profile. Instead:
  1. `PROJECT_STORAGE_BUDGET_BYTES` is configured to **`9500000000`** (`9.5 GB`) in `apps/api-edge/wrangler.jsonc`.
  2. The backend dynamically clamps `effectiveBudgetBytes = min(min(requestedTargetBytes, 9_500_000_000), max(0, accountFreeAllowanceBytes - otherAccountUsageBytes - safetyHeadroomBytes))`.
  3. On active **KV Free (`1.0 GB` allowance, `50 MB` headroom)**, the live safe shared ceiling is **`950,000,000 B` (`950 MB`)** (`~943.55 MB` currently available) — genuinely removing the `500 MB` per-museum cap so a single museum can already exceed `500 MB` while guaranteeing **zero paid overage**.
  4. The complete **`R2PrivateObjectStore` + native R2 Multipart + Range 206 streaming** backend is shipped, tested at simulated **`9.5 GB`**, and ready to activate with **zero source-code changes**: once the project owner chooses to activate R2 and create bucket `our-museum-media`, uncommenting the `r2_buckets` binding in `apps/api-edge/wrangler.jsonc` and running `wrangler deploy` automatically unlocks the full **`9,500,000,000 B` (`9.5 GB`)** shared budget.

---

## 2. Complete 500 MB Restriction Removal Audit

Every single occurrence of the legacy `500 MB` per-museum limit was identified and removed or replaced:

| File | Previous Behavior | Replacement |
|---|---|---|
| `packages/shared/src/mediaLimits.ts` | Exported `MAX_MUSEUM_STORAGE_BYTES = 500 * MIB` | Removed completely. Replaced with `PROJECT_STORAGE_TARGET_BYTES = 9_500_000_000`, `R2_FREE_ALLOWANCE_BYTES = 10_000_000_000`, `KV_FREE_ALLOWANCE_BYTES = 1_000_000_000`, `resolveEffectiveStoragePolicy()`, `parseOptionalByteEnv()`, `formatStorageSize()`, and `MAX_VIDEO_TOTAL_BYTES = 500 * MIB`. |
| `apps/api/src/core/service.ts` | Checked `museumUsedBytes + sizeBytes > MAX_MUSEUM_STORAGE_BYTES` returning `413 MUSEUM_QUOTA_EXCEEDED` | Replaced with atomic project-wide `reserveMediaUploadSlot()` enforcing `effectiveBudgetBytes` across ALL museums + active reservations + pending deletions, returning `413 PROJECT_STORAGE_EXHAUSTED` with live `storage: ProjectStorageSummary`. |
| `apps/web/src/lib/museumApiClient.ts` | Pre-flight threw `MUSEUM_QUOTA_EXCEEDED` if `totalPlannedBytes > 500 MiB` | Removed completely. Backend is the single authoritative budget authority; client retrieves live usage via `/api/storage/summary` and `/api/museums/:id/storage`. |
| `apps/web/src/creator/hooks/usePublish.ts` | Handled `MUSEUM_QUOTA_EXCEEDED` with static 500 MB error key | Fetches live backend `ProjectStorageSummary`, passes `storageExhausted` payload on `PROJECT_STORAGE_EXHAUSTED`, supports live `AbortController` upload cancellation, and refreshes storage after publish/delete/cancel. |
| `apps/web/src/creator/components/PrivateStoragePanel.tsx` & `StepShare.tsx` | Displayed static `"500 MB"` quota error only after failure | Added live D32 Quiet Private Gallery `PrivateStoragePanel` showing authoritative backend `used`, `available`, `Project budget`, `This museum`, pending-deletion note, free-tier clamp notice, and non-destructive budget-full guidance. |
| `packages/ui/src/errors.ts` & `packages/ui/src/i18n/{en,ar}.json` | Hardcoded `"This museum exceeds the 500 MB private cloud storage quota."` (EN & AR) | Removed all `"500 MB"` strings; replaced with shared-budget EN & AR RTL copy following D32 tone rules. |
| `apps/api-edge/test/worker.test.ts` | Tested per-museum 500 MiB rejection | Updated to verify shared project-wide budget enforcement (`PROJECT_STORAGE_EXHAUSTED`) and deletion freeing shared capacity. |

---

## 3. Authoritative Shared Storage Accounting & Concurrency Safety

### What Is Counted
Every stored media object owned by any museum counts toward `projectUsedBytes`:
- `projectStoredBytes`: All `ready` rows in `media_objects` (private `master` <=4096 px, `large` 2048 px, `thumb` 512 px, `poster`, `video`, `voice`).
- `projectPendingBytes`: All active unexpired `pending` / `uploading` / `uploaded` upload reservations (`expires_at_ms > nowMs`).
- `projectPendingDeletionBytes`: All rows in `pending_object_deletions` (`size_bytes`), ensuring capacity is **never** reported as freed until physical R2/KV object deletion actually succeeds!
- `projectUsedBytes = projectStoredBytes + projectPendingBytes + projectPendingDeletionBytes`
- `projectRemainingBytes = max(0, effectiveBudgetBytes - projectUsedBytes)`

### Atomic Multi-Museum Reservation (`D1MuseumRepository.reserveMediaUploadSlot`)
Concurrent uploads across multiple users or museums execute a single atomic SQLite `INSERT INTO media_objects (...) SELECT ... WHERE` statement in D1:
```sql
WHERE EXISTS (SELECT 1 FROM museums WHERE id = ?2 AND deleting_at IS NULL)
  AND (
    COALESCE((SELECT SUM(size_bytes) FROM media_objects WHERE status = 'ready' OR expires_at_ms > ?11), 0)
    + COALESCE((SELECT SUM(size_bytes) FROM pending_object_deletions), 0)
    + ?7
  ) <= ?18
```
Two simultaneous uploads competing for the last remaining capacity can **never** double-allocate the same bytes: strictly one succeeds (`201 Created`) and the other receives `413 PROJECT_STORAGE_EXHAUSTED` with the authoritative live balance.

### Lifecycle Invariants
- **Rollback on failure or cancel:** Calling `DELETE /api/museums/:id/media/upload/:uploadId` deletes the unfinalized row, aborts any active R2 multipart session, drains any staged object, and returns updated capacity immediately. Uncancelled abandoned reservations automatically expire after `UPLOAD_URL_TTL_MS` (5 min) and are aborted + purged by the 6-hour cron (`reconcileStorage()`).
- **Photo replacement accounting:** Re-uploading a replacement for an existing `mediaId` verifies and promotes the new `ready` variants **first**, and only then atomically enqueues and deletes the superseded older `ready` objects (`obsolete_media`) — preserving rollback safety and exact byte accounting.
- **Duplicate-upload prevention:** Re-requesting `POST /api/museums/:id/media/upload-url` for an already-`uploaded` or `ready` `(mediaId, variant, chunkIndex, totalChunks, sizeBytes)` returns `200 { alreadyUploaded: true, uploadId }` without reserving duplicate bytes or creating duplicate objects.
- **Orphan detection & periodic reconciliation (`reconcileStorage()`):** Runs on the `0 */6 * * *` Cloudflare Cron Trigger. Aborts expired R2 multiparts, drains expired uploads and pending deletions, lists storage keys against tracked D1 keys (`media_objects` + `pending_object_deletions`), records untracked orphan counts/bytes, and folds orphan bytes into `otherAccountUsageBytes` to keep the free-tier ceiling strictly protected — **never** automatically deleting user `ready` media.

---

## 4. Large-File Resumable Upload & Smartphone Architecture

- **Multipart/Chunked Transfer (`VIDEO_CHUNK_BYTES = 10 MiB`):**
  - Satisfies Cloudflare R2's documented `5 MiB` minimum non-final multipart part size and `10,000` maximum parts limit, stays safely beneath Workers KV's `25 MiB` single-value cap and Workers Free `100 MiB` request body limit, and supports videos up to **`500 MiB`** (`50 × 10 MiB` parts, `600 s` max duration).
  - **On R2 (`R2PrivateObjectStore`):** `POST /media/upload-url` initiates a native R2 multipart session (`createMultipartUpload`), each part PUT streams into `uploadPart(partNumber, bytes)` storing its `part_etag` in D1, and `POST /finalize` calls `completeMultipartUpload` to assemble ONE native R2 object served via zero-buffer `bucket.get(key, { range })` (`206 Partial Content`).
  - **On KV Free (`KvPrivateObjectStore`):** Stores ordered `10 MiB` private KV chunks streamed 1 chunk at a time across Range boundaries (`206 Partial Content`), preserving full compatibility without R2.
- **Browser-Refresh & Dropout Recovery (`GET /api/museums/:id/media/status`):**
  - Before uploading on retry, republish, or browser refresh after recovery credentials (`museumId`, `ownerToken`) are saved in IndexedDB, `publishCreatorMuseum()` queries `GET /api/museums/:id/media/status`.
  - Already-`ready` artworks skip upload and finalization completely; already-`uploaded` parts skip re-uploading their bytes and pass their existing `uploadId` directly to `POST /finalize`.
  - Each `mediaId` is finalized immediately upon completing its parts so long smartphone sessions commit progress incrementally, while the live museum document (`PUT /api/museums/:id`) is committed strictly **after** all required media items are `ready`.
- **Weak-Smartphone Memory & Responsiveness:**
  - Bounded upload concurrency: **`2`** concurrent part uploads on mobile/coarse-pointer/`<=4 GB` RAM devices (`3` on desktop).
  - Slices one `<=10 MiB` chunk at a time (`blob.slice()`), capping per-worker transfer buffer to `<=10 MiB` (~`20 MiB` peak even for a `300–500 MiB` video).
  - Per-part exponential retry backoff (`500 ms`, `1.4 s`, `3.0 s`, up to `3` attempts) for transient 5xx/offline errors; immediate fail-fast without retries for `413 PROJECT_STORAGE_EXHAUSTED`, `FILE_TOO_LARGE`, `401/403`, or user Cancel.
  - Zero impact on Landing bundle (`57.8 kB` gz JS, `0 B` Three.js, `199.8 kB` total phone load).
  - **100% of Phase 12 artwork-quality improvements preserved:** `512 px` `thumb`, `2048 px` `large`, conditional `<=4096 px` private `master`, WebP/PNG/JPEG, dual client+server EXIF/GPS stripping, adaptive screen-space texture streaming, `1×–4×` Look Closer zoom/pan, and honest dimensions.

---

## 5. Deployment Configuration (No Code Changes Required for Budget Tuning or R2 Activation)

Configure via `apps/api-edge/wrangler.jsonc` (`vars`) or Cloudflare Dashboard Worker environment variables:

| Variable / Binding | Default | Meaning |
|---|---|---|
| `PROJECT_STORAGE_BUDGET_BYTES` | `9500000000` (`9.5 GB`) | Configurable project-wide target ceiling (clamped `<= 9,500,000,000 B` so it can never silently exceed `9.5 GB`). |
| `STORAGE_BACKEND_FREE_ALLOWANCE_BYTES` | `10000000000` (R2) / `1000000000` (KV) | Active backend account free allowance. |
| `STORAGE_ACCOUNT_OTHER_USAGE_BYTES` | `0` | Known bytes used by other buckets/namespaces on the same Cloudflare account (subtracted before computing effective safe ceiling). |
| `STORAGE_SAFETY_HEADROOM_BYTES` | `500000000` (R2) / `50000000` (KV) | Safety margin reserved below the account free allowance to prevent any paid overage. |
| `MUSEUM_MEDIA_R2` (`r2_buckets` binding) | Commented in `wrangler.jsonc` | Uncomment once Cloudflare R2 is enabled on the account and bucket `our-museum-media` is created to switch from KV Free (`950 MB`) to R2 Free (`9.5 GB` + native multipart) with zero code edits. |

### Additive D1 Schema Migration (`apps/api-edge/schema.sql`)
Backward-compatible, zero-downtime additive columns applied to `our-museum-db` after exporting an off-platform SQLite backup:
```sql
ALTER TABLE pending_object_deletions ADD COLUMN size_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE media_objects ADD COLUMN r2_upload_id TEXT;
ALTER TABLE media_objects ADD COLUMN part_etag TEXT;
```

---

## 6. Test Coverage Matrix (Simulated 9.5 GB R2 vs Live KV Free Production)

| Scenario | Test Environment | Test File / Verification | Expected & Measured Result |
|---|---|---|---|
| **Museum below 500 MB (`300 MB`)** | Simulated 9.5 GB R2 + Real SQLite D1 | `apps/api-edge/test/sharedStorageBudget.test.ts` | **PASS** (`201 Created`) |
| **Museum above 500 MB (`750 MB` backend / `600 MB` client)** | Simulated 9.5 GB R2 + Real SQLite D1 + Client `publishCreatorMuseum` | `sharedStorageBudget.test.ts`, `sharedStorageUi.test.tsx` | **PASS** (old 500 MB restriction genuinely removed) |
| **Museum between `1–5 GB` (`3.2 GB`)** | Simulated 9.5 GB R2 + Real SQLite D1 | `sharedStorageBudget.test.ts` | **PASS** (`201 Created`) |
| **Museum approaching `9.5 GB` (`9.498 GB`)** | Simulated 9.5 GB R2 + Real SQLite D1 | `sharedStorageBudget.test.ts` | **PASS** (fits cleanly up to `9,500,000,000 B`) |
| **Shared budget exhausted (`> 9.5 GB`)** | Simulated 9.5 GB R2 + Client UI + Playwright E2E | `sharedStorageBudget.test.ts`, `sharedStorageUi.test.tsx`, `shared-storage-budget.spec.ts` | **PASS** (`413 PROJECT_STORAGE_EXHAUSTED`, live balance shown, zero auto-delete, publish blocked) |
| **Multiple museums uploading concurrently** | Simulated 9.5 GB R2 + Real SQLite D1 (`Promise.all` race for remaining 15 MB) | `sharedStorageBudget.test.ts` | **PASS** (`[201, 413]`, `0 B` over-allocation) |
| **Interrupted R2 multipart upload & resume** | Simulated R2 native multipart (`5 MiB + 5 MiB + 64 KiB`) + `GET /media/status` | `sharedStorageBudget.test.ts` | **PASS** (resumes part 2, assembles single `10,551,296 B` R2 object, Range `206` verified, `0 B` phantom pending deletion) |
| **Failed upload reservation rollback** | Simulated R2 + Client `AbortController` cancel | `sharedStorageBudget.test.ts`, `sharedStorageUi.test.tsx` | **PASS** (`projectPendingBytes` returns to `0`, R2 multipart aborted) |
| **Media deletion accounting** | Simulated R2 deletion failure -> recovery -> drain | `sharedStorageBudget.test.ts` | **PASS** (`503` holds `projectPendingDeletionBytes` until real delete succeeds, then frees `0 B` pending) |
| **Photo replacement accounting** | Simulated R2 (`m_photo_rep` v1 -> v2) | `sharedStorageBudget.test.ts` | **PASS** (old variants pruned strictly after new variants are `ready`; exact byte sum verified) |
| **Browser refresh & duplicate prevention** | Server `alreadyUploaded: true` + Client `GET /media/status` skip | `sharedStorageBudget.test.ts`, `sharedStorageUi.test.tsx` | **PASS** (zero duplicate PUTs, zero extra bytes reserved) |
| **Private invitation & media privacy** | Simulated R2 + Live production `our-museum-api` | `sharedStorageBudget.test.ts`, `phase5Api.test.ts`, Live smoke | **PASS** (`401` unauth, `private, no-store, no-transform`, `X-Robots-Tag: noindex, nofollow`, instant revocation) |
| **Account free allowance nearly exhausted** | Simulated R2 (`otherAccountUsageBytes = 9.48 GB` -> `20 MB` safe) & Live KV Free (`1 GB` -> `950 MB` safe) | `sharedStorageBudget.test.ts`, Live `/health` & `/api/storage/summary` | **PASS** (clamps automatically, `413` prevents any paid overage, reconciliation detects orphans without deleting user media) |

---

## 7. Measured Before-and-After Evidence

*Simulated 9.5 GB R2 capacity tests and real live production KV Free measurements are strictly separated below.*

| Metric | Before (Phase 12 Artwork Quality Baseline) | After (Shared Storage Budget Overhaul) |
|---|---|---|
| **Application storage limit** | `500 MiB` (`524,288,000 B`) per museum | **`9.5 GB` (`9,500,000,000 B`)** project-wide shared target (`0` per-museum arbitrary cap) |
| **Actual available account storage (live verified)** | Uninspected in app (`1.0 GB` KV Free / R2 not enabled `code: 10042`) | **Live verified:** KV Free `1,000,000,000 B` (`0 B` other namespaces); R2 `code: 10042` (not activated, requires dashboard card) |
| **Project-wide storage usage (live verified)** | Not tracked project-wide | **`6,448,391 B` (`6.45 MB`)** across `19` live KV objects / `6` museums (`0` orphans) |
| **Maximum usable project storage** | `500 MiB` / museum (unbounded across museums; risked hitting 1 GB KV cap blindly) | **Live KV Free today:** **`950,000,000 B` (`950 MB`)** (`943.55 MB` free, `50 MB` safety headroom); **Simulated R2 / once R2 bound:** **`9,500,000,000 B` (`9.5 GB`)** (`500 MB` safety headroom) |
| **Large-file upload reliability** | Single-attempt sequential uploads (`<=150 MiB` video, no retry, no cancel rollback) | Resumable `10 MiB` parts (`<=500 MiB` video), native R2 multipart + KV chunked fallback, `3×` exponential part retries, `GET /media/status` resume, verified `600 MB` single museum & `10.55 MB` R2 multipart |
| **Interrupted upload recovery** | Re-uploaded previously sent chunks on refresh; abandoned reservations lingered until 6 h cron | Resumes from `GET /media/status` + idempotent `alreadyUploaded: true` (zero duplicate PUTs); immediate `DELETE /media/upload/:id` rollback on Cancel + expired R2 multipart abort |
| **Concurrent reservation safety** | Non-atomic read-then-insert per-museum sum (`SUM` checked before `INSERT`) | Single atomic SQLite `INSERT ... SELECT ... WHERE` in D1 across all museums + pending deletions (`Promise.all` race test: strictly `[201, 413]`, `0 B` over-allocation) |
| **Upload memory usage (client)** | Sequential single chunk (`<=10 MiB` slice), no explicit mobile concurrency cap | Bounded concurrency (`2` mobile / `3` desktop) slicing `<=10 MiB` per worker (`<=20 MiB` peak transfer buffer on weak smartphones even for `300–500 MiB` videos) |
| **Smartphone responsiveness** | Landing `57.8 kB` gz JS / `199.8 kB` total; no live storage visibility | Landing unchanged **`57.8 kB` gz JS / `199.8 kB` total** (`+0.0 kB`), Creator `53.7 kB` gz (`<=250 kB`), `38/38` contrast PASS, `0` console errors in Playwright phone & desktop E2E; real physical phone testing remains `PENDING` |
| **Storage accounting accuracy** | Counted only `media_objects` per museum; freed quota before physical KV delete finished | Counts `ready` + unexpired reservations + `pending_object_deletions.size_bytes` across ALL museums; capacity never freed until R2/KV delete succeeds; periodic orphan reconciliation (`0` discrepancy verified in tests & live audit) |

---

## 8. Remaining Limitations (Honest Disclosure)

1. **Cloudflare R2 Activation Requires a Credit Card (`code: 10042`):** Because activating R2 in the Cloudflare Dashboard requires attaching a payment method, the live zero-card production Worker currently operates safely at **`950 MB` (`950,000,000 B`)** on **Cloudflare Workers KV Free** (`1.0 GB` allowance − `50 MB` headroom). Full **`9.5 GB` (`9,500,000,000 B`)** unlocks with zero source-code edits once the owner activates R2 and binds `MUSEUM_MEDIA_R2` in `wrangler.jsonc`.
2. **Workers KV Daily Write/Delete Allowance (`1,000`/day on KV Free):** While on KV Free (prior to R2 activation), Cloudflare enforces `1,000` KV writes/day and `1,000` KV deletes/day across the account (returning clean hard errors with zero billing). Moving to R2 Free raises this to `1,000,000` Class A ops/month (`$0` egress).
3. **Physical Smartphone Hardware Testing:** Automated Playwright phone-viewport (`390×844`) and Node/SQLite/Vitest tests passed 100%, while real physical Android/iOS cellular upload & thermal/battery verification remains `PENDING` manual device execution.

---

## 9. Live Production Deployment & Independent Verification Evidence (2026-12-30)

- **Pre-Deploy Off-Platform D1 Backup:** `C:\Users\alika\.our-museum-backups\d1-our-museum-db-2026-12-30-pre-shared-storage.sql` (`143,236` bytes, stored strictly outside Git; `10` museums, `19` `media_objects`, `0` pending deletions).
- **Additive D1 Migration (`our-museum-db`, `805df0fc-6ea4-4963-967e-a2b068cd744d`):** Executed 3 additive `ALTER TABLE` statements in `1.33 ms` with zero data loss (`museums = 10`, `media_objects = 19`, `ready_bytes = 6,448,391 B` verified immediately after).
- **Live Cloudflare Worker (`our-museum-api`):** Deployed to `https://our-museum-api.our-museum-realtime-edge.workers.dev` — **Version ID `f109c378-6ebc-4592-952b-f6eeddc604f9`** (`535.04 KiB` / `101.44 KiB` gzip, `15 ms` startup, cron `0 */6 * * *`, `PROJECT_STORAGE_BUDGET_BYTES = "9500000000"`).
  - Live `GET /health`: `ok: true`, `version: "0.6.0"`, `phase: 12`, `storageBackend: "kv"`, `effectiveBudgetBytes: 950000000`, `requestedTargetBytes: 9500000000`, `clampedByFreeTier: true`.
  - Live `GET /api/storage/summary`: `projectUsedBytes: 6448391`, `projectRemainingBytes: 943551609`, `museumCount: 10`, `orphanObjectCount: 0`.
  - Live disposable end-to-end API smoke test: create -> reserve `4096 B` (`projectPendingBytes: 4096`) -> cancel rollback (`projectPendingBytes: 0`) -> upload JPEG -> `GET /media/status` (`1` item) -> duplicate prevention (`alreadyUploaded: true`) -> finalize (`museumUsedBytes: 35`) -> unauthenticated download `401` -> signed download `200` (`Cache-Control: private, no-store, no-transform`, `X-Robots-Tag: noindex, nofollow`) -> `Delete Everything` (`200`, restored exact live `6,448,391 B` & `10` museums).
- **Live Frontend (`AliiiS/museum-web`):** Built with live `VITE_API_URL` & `VITE_REALTIME_URL` (`check-budgets.mjs` ALL PASS: Landing `57.8 kB` gz JS, `0 B` Three.js, `199.8 kB` total, Creator `53.7 kB` gz) and deployed to **`https://huggingface.co/spaces/AliiiS/museum-web/commit/867a3bb3ee39caf6dad4765c251e7a2f30f645b9`** (`https://aliiis-museum-web.static.hf.space/`).
  - Verified live in Playwright Chromium (Desktop `1280×800` EN & Mobile `390×844` AR RTL): displays `"6.4 MB used"`, `"943.6 MB available"`, `"Project budget: 950 MB"`, free-tier clamp notice explaining the `9.5 GB` R2 target, zero `"500 MB"` copy, and `0` console/page errors.

