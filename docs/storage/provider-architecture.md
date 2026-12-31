# Storage Provider Architecture — Pluggable Private Object Storage

## 1. Why a Pluggable Storage Abstraction Exists

Our Museum previously had a `950 MB` effective private storage ceiling in production because Cloudflare R2 requires a payment method on file (`$0` credit-card-free constraint blocked R2 activation) and Cloudflare Workers KV Free caps total account storage at `1 GB` (`950 MB` safe ceiling with `50 MB` headroom).

To unlock Hugging Face Storage Buckets Free (`100 GB` private storage, `$0/month`, zero credit card, zero PRO plan) **without** coupling the Creator Wizard, 3D artwork streamer, multiplayer engine, or guest invitation flow to any single vendor, all private media I/O passes through a clean server-side port (`PrivateObjectStore` in `apps/api/src/core/ports.ts`).

## 2. Architecture Overview

```
Browser (Creator Wizard / 3D Museum / Look Closer / Video Player)
   │  Header-authenticated short-lived HMAC tokens ONLY
   │  (ZERO HF_TOKEN, ZERO HF_S3_* keys, ZERO direct bucket URLs)
   ▼
Cloudflare Worker API (`apps/api-edge/src/index.ts`)
   ├── Authoritative Metadata & Atomic Budget Reservations: Cloudflare D1 (`our-museum-db`)
   │     `media_objects.storage_provider` ('kv' | 'hf-bucket' | 'r2')
   │     `pending_object_deletions` (durable deletion outbox)
   │
   └── PrivateObjectStore Selector (`buildObjectStoreFromEnv`)
         ├── `hf-bucket` -> `CompositeMigrationObjectStore`
         │     ├── primary: `HfBucketPrivateObjectStore` (`apps/api-edge/src/hfBucketStore.ts`)
         │     │     └── Zero-dep Web Crypto AWS SigV4 (`apps/api-edge/src/s3SigV4.ts`)
         │     │         -> `https://AliiiS.s3.hf.co/our-museum-media/...`
         │     │         -> `302` CDN redirect (`us.aws.cdn.hf.co`, Range `206`, NO SigV4 header leaked)
         │     └── readFallback (optional, default true): `KvPrivateObjectStore` (`MUSEUM_MEDIA_KV`)
         │
         ├── `r2`        -> `CompositeMigrationObjectStore` (`R2PrivateObjectStore` + KV read fallback)
         └── `kv`        -> `KvPrivateObjectStore` (Rollback / zero-secret fallback, 950 MB ceiling)
```

## 3. Supported Capabilities (`PrivateObjectStore`)

| Operation | `HfBucketPrivateObjectStore` | `R2PrivateObjectStore` | `KvPrivateObjectStore` |
|---|---|---|---|
| Small / Single PUT (`thumb`, `large`, `master`, `poster`, `voice`) | `PUT /<bucket>/<key>` (SigV4, `UNSIGNED-PAYLOAD`) | `R2Bucket.put()` | `KV.put()` (<= 20 MiB) |
| Large Video Resumable Multipart (10 MiB parts, up to 500 MiB) | Native S3 Multipart (`?uploads`, `?partNumber=&uploadId=`, Complete, Abort) | Native R2 Multipart | Multi-chunk 10 MiB KV keys |
| Private Zero-Buffer Streaming & Range `206` | `HEAD` + `GET` `302` CDN follow with `Range` (SigV4 stripped on redirect) | `R2Bucket.get({ range })` | Chunk-by-chunk stream |
| Object Metadata (`headObject`) | `HEAD /<bucket>/<key>` | `R2Bucket.head()` | `KV.getWithMetadata()` |
| Deletion & Batch Purge (`deleteObjects`) | Batched S3 `POST ?delete` (up to 1,000 keys) + per-key fallback | `R2Bucket.delete(keys)` | Per-key `KV.delete()` |
| Orphan Reconciliation (`listObjects`) | Paginated `ListObjectsV2` (`?list-type=2`) | `R2Bucket.list()` | `KV.list()` |
| Health Probe (`checkHealth`) | `HEAD /<bucket>` | `R2Bucket.list({ limit: 1 })` | `KV.list({ limit: 1 })` |

## 4. Provider Selection & Safe Auto-Fallback

Configured purely through `apps/api-edge/wrangler.jsonc` vars and Cloudflare Worker encrypted secrets:
- `STORAGE_PROVIDER`: `"hf-bucket"` | `"r2"` | `"kv"`
- `STORAGE_READ_FALLBACK_KV`: `"true"` (default) enables zero-downtime reading of legacy KV objects during migration and instant rollback.
- **Fail-Safe Boot Rule:** If `STORAGE_PROVIDER = "hf-bucket"` is configured in `wrangler.jsonc`, the Worker checks whether all 4 required values (`HF_BUCKET_NAMESPACE`, `HF_BUCKET_NAME`, `HF_S3_ACCESS_KEY_ID`, `HF_S3_SECRET_ACCESS_KEY`) are present. If S3 secrets have not yet been provisioned, the Worker **automatically falls back to `kv` (`950 MB` ceiling)** rather than crashing uploads or breaking live museums!
- **Per-Backend Other-Usage Isolation:** `HF_ACCOUNT_OTHER_USAGE_BYTES` (`265,671,163` B for `AliiiS/ttm-persistent-backups`) applies **only** when `backend === "hf-bucket"`; `STORAGE_ACCOUNT_OTHER_USAGE_BYTES` (`0` B) applies when `backend === "kv"`, ensuring KV Free keeps its exact `950 MB` ceiling during fallback.

## 5. Preserving Phase 12 Artwork Quality & All Existing Services

Changing `STORAGE_PROVIDER` requires **zero changes** to:
- `apps/web/src/creator/mediaProcessor.ts` (preserves `thumb` <= 512 px, `large` <= 2048 px, `master` <= 4096 px, EXIF/GPS stripping, orientation correction, transparency, sRGB fidelity).
- `apps/web/src/artwork/textureStreamer.ts` & Look Closer viewer (screen-space streaming, zoom/pan, memory caps).
- `apps/realtime` (Cloudflare Durable Objects 2-player rooms), LiveKit voice chat, Groq AI recommender, Creator Wizard, all 16 themes, and EN/AR RTL localization.
