# Storage Operations, Accounting & Free-Tier Guardrails

## 1. Verified Account & Free-Tier Capacity (`AliiiS`, `$0/month`)

| Resource | Allowance | Verified Usage (2026-12-30) | Configured Safe Ceiling | Cost |
|---|---:|---:|---:|---:|
| **Hugging Face Private Storage (Free)** | `100,000,000,000 B` (`100 GB`) | `265,671,163 B` (`265.67 MB`, unrelated `AliiiS/ttm-persistent-backups`) + `0 B` (`AliiiS/our-museum-media`) | **`94,734,328,837 B` (`~94.73 GB`)** (`5 GB` safety headroom) | `$0/mo` |
| **Cloudflare Workers KV Free (Fallback)** | `1,000,000,000 B` (`1 GB`) | `6,448,391 B` (`6.45 MB`, 10 museums / 19 objects) | **`950,000,000 B` (`950 MB`)** (`50 MB` safety headroom) | `$0/mo` |
| **Cloudflare D1 Free** | `5 GB` storage / `5M` reads/day / `100K` writes/day | `< 1 MB` | Within Free limits | `$0/mo` |
| **Cloudflare Workers Free** | `100K` req/day, `10 ms` CPU/req, `128 MiB` RAM | Low | Within Free limits | `$0/mo` |
| **Hugging Face Hub & Resolver Rate Limits** | `1,000` API req / 5 min; `5,000` Resolver req / 5 min | Low | Respected via bounded concurrency (`<= 2` uploads on mobile) | `$0/mo` |

> **Important Honesty Note:** Hugging Face does not expose an unauthenticated or S3-level real-time account-wide private quota API. Therefore `HF_ACCOUNT_OTHER_USAGE_BYTES = "265671163"` (from the audited `AliiiS/ttm-persistent-backups` private bucket) and `HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES = 5_000_000_000` (`5 GB`) are configured conservatively in `apps/api-edge/wrangler.jsonc`. If `AliiiS` adds large private models/datasets/buckets outside Our Museum in the future, update `HF_ACCOUNT_OTHER_USAGE_BYTES` in `wrangler.jsonc` and redeploy.

## 2. Authoritative Shared Storage Accounting

All museums share ONE project-wide budget enforced atomically inside Cloudflare D1 (`reserveMediaUploadSlot`):

- **Counted variants:** `thumb`, `large`, `master`, `poster`, `video` (including all multipart parts), `voice`, plus active non-expired upload reservations (`projectPendingBytes`) and unconfirmed deletions (`projectPendingDeletionBytes`).
- **Atomic concurrency guard:** Two simultaneous uploads from different museums execute conditional SQL `INSERT ... SELECT WHERE (used + requested) <= effectiveBudgetBytes`. Strictly one succeeds when remaining headroom fits only one; over-allocation is impossible.
- **No automatic deletion:** When `projectRemainingBytes < requested`, the API returns `413 PROJECT_STORAGE_EXHAUSTED` with the live `ProjectStorageSummary`. User media is never deleted automatically.
- **Reconciliation & Orphan Cleanup:** The 6-hour Worker cron (`0 */6 * * *`) aborts expired S3 multipart uploads, expires stale reservations, drains `pending_object_deletions`, and exposes `reconcileStorage()` to detect unreferenced objects without ever deleting active museum media.

## 3. Configuration Reference (`apps/api-edge/wrangler.jsonc`)

| Variable / Secret | Type | Default / Production Value | Purpose |
|---|---|---|---|
| `STORAGE_PROVIDER` | Var | `"hf-bucket"` | Target backend (`"hf-bucket"` / `"kv"` / `"r2"`). Auto-falls back to `"kv"` if HF S3 secrets are missing. |
| `STORAGE_READ_FALLBACK_KV` | Var | `"true"` | Allows transparent reads of legacy KV objects during migration & rollback. |
| `HF_BUCKET_NAMESPACE` | Var | `"AliiiS"` | Hugging Face namespace owning the private bucket. |
| `HF_BUCKET_NAME` | Var | `"our-museum-media"` | Private HF Storage Bucket name. |
| `PROJECT_STORAGE_BUDGET_BYTES` | Var | `"100000000000"` | Shared target across all museums (`100 GB` hard cap). |
| `HF_ACCOUNT_OTHER_USAGE_BYTES` | Var | `"265671163"` | Other private HF usage on `AliiiS` (applied only on `hf-bucket`). |
| `STORAGE_ACCOUNT_OTHER_USAGE_BYTES` | Var | `"0"` | Other KV usage on Cloudflare (applied on `kv` fallback so KV stays at `950 MB`). |
| `HF_S3_ACCESS_KEY_ID` | **Encrypted Secret** | Set via `wrangler secret put` | Fine-grained `HFAK...` key scoped to `bucket:AliiiS/our-museum-media`. |
| `HF_S3_SECRET_ACCESS_KEY` | **Encrypted Secret** | Set via `wrangler secret put` | Corresponding S3 secret key. |

## 4. Free-Tier Risks & Monitoring Checklist

1. **Inactivity / Policy Drift:** Periodically review Hugging Face Storage Buckets free-tier limits (`https://huggingface.co/docs/hub/en/storage-limits`).
2. **Other Private HF Resources:** Check `hf buckets list` and private repos periodically; if other private storage grows beyond `265 MB`, raise `HF_ACCOUNT_OTHER_USAGE_BYTES` in `wrangler.jsonc`.
3. **Worker CPU / Memory:** Large videos upload in `10 MiB` resumable parts (`VIDEO_CHUNK_BYTES = 10 MiB`) and stream downloads zero-buffer via `ReadableStream` with `Range` `206`, staying far below Cloudflare Workers' `128 MiB` memory cap and `10 ms` CPU time per request.
4. **Rate-Limit Spikes:** The Creator client bounds upload concurrency (`2` concurrent parts) and retries transient `429`/`503` responses with exponential backoff.
