# Rollback Procedure — Hugging Face Storage Buckets -> Cloudflare KV Free

## 1. Zero-Data-Loss Instant Rollback Guarantee

Because:
1. Legacy Cloudflare KV objects (`MUSEUM_MEDIA_KV`) are **never deleted** by `scripts/migrate-kv-to-hf-bucket.mjs`, AND
2. `apps/api-edge/schema.sql` only adds an additive `storage_provider TEXT NOT NULL DEFAULT 'kv'` column without altering or removing any existing column, AND
3. `CompositeMigrationObjectStore` supports reading from both backends simultaneously,

rolling back production to Cloudflare KV Free takes **under 60 seconds** with **zero schema downgrade** and **zero broken invitations** for every museum stored in KV.

## 2. Emergency Rollback Steps (Worker Only)

### Option A — Configuration-Only Rollback (Fastest, Preserves Code)

1. In `apps/api-edge/wrangler.jsonc`, change:
   ```jsonc
   "STORAGE_PROVIDER": "kv",
   ```
2. Redeploy the Cloudflare Worker:
   ```bash
   cd apps/api-edge
   pnpm exec wrangler deploy
   ```
3. Verify `/health`:
   ```bash
   curl -s https://our-museum-api.our-museum-realtime-edge.workers.dev/health
   ```
   Confirm `storageBackend: "kv"` and `storageBudget.effectiveBudgetBytes: 950000000` (`950 MB`).

### Option B — Secret-Removal Rollback (Zero File Edits)

Removing `HF_S3_ACCESS_KEY_ID` (or `HF_S3_SECRET_ACCESS_KEY`) via:
```bash
cd apps/api-edge
pnpm exec wrangler secret delete HF_S3_ACCESS_KEY_ID
```
immediately triggers `resolveActiveBackend()`'s safe automatic fallback to `kv` (`950 MB`).

### Option C — Full Version Rollback via Cloudflare Workers Versions

If an entire Worker deploy must be reverted:
```bash
cd apps/api-edge
pnpm exec wrangler rollback
```
Restores the immediately preceding verified Worker Version (`f109c378-6ebc-4592-952b-f6eeddc604f9` prior to this migration) instantaneously.

## 3. Handling New Media Created While `hf-bucket` Was Active

- Museums created **before** HF activation still have 100% of their objects in `MUSEUM_MEDIA_KV` and remain immediately readable under `STORAGE_PROVIDER = "kv"`.
- If any NEW museums were uploaded exclusively to `AliiiS/our-museum-media` before rolling back:
  - Keep `HF_S3_ACCESS_KEY_ID` / `HF_S3_SECRET_ACCESS_KEY` intact (or export those objects using `hf buckets cp` / S3 download) before retiring the bucket.
  - Because `media_objects.storage_provider` explicitly records `'hf-bucket'` vs `'kv'` per object, you can immediately identify every HF-only row via:
    ```sql
    SELECT museum_id, COUNT(*), SUM(size_bytes)
    FROM media_objects
    WHERE storage_provider = 'hf-bucket' AND status = 'ready'
    GROUP BY museum_id;
    ```

## 4. Database Rollback (Only If Needed)

The additive column `media_objects.storage_provider` is completely ignored by older Worker code and does **not** need to be dropped during rollback. If a full D1 restore is ever required, restore from the pre-deploy backup stored outside Git at:
`C:\Users\alika\.our-museum-backups\d1-our-museum-db-2026-12-31-pre-hf-provider.sql`
using `scripts/backup-restore-tool.mjs`.
