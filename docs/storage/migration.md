# Safe Production Media Migration Guide (Cloudflare KV -> Hugging Face Storage Buckets)

## 1. Migration Safety Principles

1. **Zero Data Loss:** Legacy Cloudflare KV objects are **never deleted or mutated** during migration. They remain intact as an instant rollback copy.
2. **Byte-for-Byte Integrity Verification:** Every object is SHA-256 hashed from KV, uploaded to `AliiiS/our-museum-media`, read back from Hugging Face, and verified for exact byte length and SHA-256 match **before** `media_objects.storage_provider` is updated from `'kv'` to `'hf-bucket'`.
3. **Zero Broken Invitations or Layouts:** `museum_id`, `media_id`, `object_key`, `document_json`, artwork positions, captions, frame styles, themes, owner tokens, and share links remain 100% unchanged.
4. **Zero Downtime:** `CompositeMigrationObjectStore` (`STORAGE_READ_FALLBACK_KV = "true"`) serves migrated objects from HF Storage Buckets and unmigrated objects transparently from KV throughout the migration window.
5. **Pre-Migration Backup Outside Git:** Before any schema change or object copy, a timestamped SQL dump of `our-museum-db` is exported to `C:\Users\alika\.our-museum-backups\` (never inside the repository).

## 2. Additive D1 Schema Migration

`apps/api-edge/schema.sql` adds a single backwards-compatible column:

```sql
ALTER TABLE media_objects ADD COLUMN storage_provider TEXT NOT NULL DEFAULT 'kv';
```

All existing rows automatically default to `'kv'`. Existing queries, indexes, and museums are completely unaffected.

## 3. Step-by-Step Procedure

### Step A — Verify Migration Tool Locally (`--self-test`)

```bash
node scripts/migrate-kv-to-hf-bucket.mjs --self-test
```

Proves on an in-memory SQLite copy of `schema.sql`:
- Dry-run reports eligible rows without mutating D1 or HF.
- Execute copies all variants (`thumb`, `large`, `master`, `video`) with SHA-256 verification.
- Legacy KV objects remain untouched (`kvPreservedForRollback`).
- Re-running is idempotent (`alreadyOnHfRows` skipped).
- Corrupted write checksum mismatch is rejected and leaves `storage_provider = 'kv'`.

### Step B — Inventory Production Media (Read-Only)

```bash
node scripts/migrate-kv-to-hf-bucket.mjs --inventory --remote
```

Records exact `totalRows`, counts by `storage_provider` and `status`, and `totalReadyBytes` (verified baseline: `10` museums, `19` `media_objects`, `6,448,391 B` ready bytes).

### Step C — Provision Scoped HF S3 Credentials (One-Time Owner Action)

Because Cloudflare Workers cannot run Rust `hf_xet` binaries, the Worker authenticates to `https://AliiiS.s3.hf.co` using fine-grained AWS SigV4 credentials (`HFAK...`) scoped **strictly** to the single private bucket `AliiiS/our-museum-media`:

1. Open the prefilled fine-grained token page (bucket `AliiiS/our-museum-media` already exists and is `private: true`):
   `https://huggingface.co/settings/tokens/new?tokenType=fineGrained&displayName=our-museum-media-s3&repos=bucket:AliiiS/our-museum-media&repoPermissions=repo.write`
2. Click **Create token**.
3. On the newly created token row in Hugging Face Settings -> Access Tokens, click the **three-dots menu -> Generate S3 credentials**.
4. Save the one-time `HFAK...` Access Key ID and Secret Access Key into Cloudflare Worker encrypted secrets:

```bash
cd apps/api-edge
pnpm exec wrangler secret put HF_S3_ACCESS_KEY_ID
pnpm exec wrangler secret put HF_S3_SECRET_ACCESS_KEY
```

The live Worker automatically detects both secrets on the next request (or after `pnpm exec wrangler deploy`) and switches from `kv` (`950 MB`) to `hf-bucket` (`~94.7 GB` safe ceiling) with zero code changes!

### Step D — Execute Checksum-Verified Migration of Legacy KV Objects

```bash
$env:HF_S3_ACCESS_KEY_ID="HFAK..."
$env:HF_S3_SECRET_ACCESS_KEY="..."
node scripts/migrate-kv-to-hf-bucket.mjs --execute --remote --namespace AliiiS --bucket our-museum-media
```

What `--execute` does automatically:
1. Exports a fresh D1 backup to `C:\Users\alika\.our-museum-backups\d1-our-museum-db-pre-hf-migration-<timestamp>.sql`.
2. Copies each `ready` row with `storage_provider = 'kv'` to `AliiiS/our-museum-media`.
3. Reads back the uploaded object from HF and checks byte length + SHA-256 against the KV source.
4. Marks `storage_provider = 'hf-bucket'` in D1 **only** if checksum verification succeeds.
5. Leaves every KV object untouched so instant rollback remains available indefinitely.

### Step E — Post-Migration Verification

1. Verify `GET /health` reports `storageBackend: "hf-bucket"`, `hfBucketConfigured: true`, `storageBudget.effectiveBudgetBytes: 94734328837`.
2. Verify existing museum share links open and load thumbnails, 2K wall images, 4K Look Closer masters, and Range-seekable videos.
3. Verify unauthorized `GET /api/media/object/:key` returns `401 Unauthorized`.
4. Upload a small disposable photo, verify `thumb`/`large`/`master` retrieval, then run **Delete Everything** and verify `404` and restored storage byte totals.
