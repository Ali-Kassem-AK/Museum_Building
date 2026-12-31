# Storage Performance Benchmark — Cloudflare KV Free vs Hugging Face Storage Buckets

## 1. Benchmark Methodology & Provenance

Every number below is **explicitly labeled** by measurement environment — zero fabricated metrics:

1. **Before (Existing Production Storage):** Live Cloudflare Workers KV Free via live production `our-museum-api` (`https://our-museum-api.our-museum-realtime-edge.workers.dev`), measured 2026-12-30 with synthetic JPEG payloads (`thumb` 35 KB, `large` 260 KB, `master` 750 KB) and full `Delete Everything` cleanup.
2. **After (Real Hugging Face Private Storage Bucket):** Live disposable private HF Storage Bucket `AliiiS/our-museum-bench-tmp` (`private: true`, created and deleted in the same session, 2026-12-30) measured with identical synthetic payloads (`thumb` 35 KB, `large` 260 KB, `master` 750 KB) plus a `5.24 MB` MP4 video for startup & mid-file `Range` `206` seek latency.
   - *Note on Upload Path:* Because live `HFAK...` S3 credentials are not yet provisioned by the account owner, the live HF upload measurements used Hugging Face's native `hf_xet` upload protocol (`huggingface_hub`), while downloads & `Range` `206` seeks used the exact same HTTPS CDN path (`us.aws.cdn.hf.co`) that `HfBucketPrivateObjectStore` follows on `302`. Live S3-gateway `PUT` latency through the Worker should be re-measured once `HF_S3_ACCESS_KEY_ID` + `HF_S3_SECRET_ACCESS_KEY` are added.
3. **Simulated 1 GB–100 GB Accounting & Protocol Benchmarks:** Automated local Vitest + real SQLite D1 (`apps/api-edge/test/hfBucketProvider.test.ts`), explicitly labeled as **SIMULATED**.
4. **3D Gallery / Smartphone Rendering Benchmarks:** Measured in Chromium headless Playwright (`tests/playwright/phase12-artwork-quality.spec.ts` & `shared-storage-budget.spec.ts`). Physical Android/iOS smartphone testing remains **PENDING**.

## 2. Before-and-After Performance Table

| Metric | Before (Live Cloudflare KV Free) | After (Live HF Private Bucket `AliiiS/our-museum-bench-tmp`) | Notes / Provenance |
|---|---:|---:|---|
| **Effective shared project storage** | **`950 MB`** (`950,000,000 B`) | **`~94.73 GB`** (`94,734,328,837 B` of `100 GB` Free) | **~99.7× capacity increase** at `$0/mo` (live Worker stays on `950 MB` KV fallback until owner sets `HFAK...` secrets) |
| **Thumbnail (`35 KB`) upload time** | `763.0 ms` | `2,941.2 ms` *(native `hf_xet` CLI)* | Live measurement; S3 single `PUT` via Worker expected faster once S3 creds enabled (re-verify post-secret) |
| **Thumbnail (`35 KB`) download time** | `134.4 ms` | `979.9 ms` *(cold CDN redirect)* | Live measurement; progressive BlurHash -> thumb -> 2K wall streamer hides download latency smoothly |
| **2K Wall (`260 KB`) upload time** | `861.4 ms` | `2,928.3 ms` *(native `hf_xet` CLI)* | Live measurement |
| **2K Wall (`260 KB`) download time** | `208.2 ms` | `1,043.4 ms` *(cold CDN redirect)* | Live measurement |
| **4K Master (`750 KB`) upload time** | `1,436.6 ms` | `6,228.5 ms` *(native `hf_xet` CLI)* | Live measurement; loaded on-demand ONLY when user opens Look Closer |
| **4K Master (`750 KB`) download time** | `309.0 ms` | `1,436.4 ms` *(cold CDN redirect)* | Live measurement |
| **Video (`5.24 MB`) upload time** | Chunked KV (`<= 10 MiB` chunks) | `7,461.9 ms` *(native `hf_xet` CLI)* | Native S3 multipart (`10 MiB` parts up to `500 MiB`) verified in `hfBucketProvider.test.ts` |
| **Video (`5.24 MB`) full download time** | Chunk-streamed KV | `2,412.4 ms` | Live HF CDN (`us.aws.cdn.hf.co`) |
| **Video seeking latency (`Range` 64 KB `206`)** | Chunk-streamed KV | **`548.4 ms`** (`206 Partial Content`) | Live HF CDN mid-file byte-range seek verified |
| **Batch deletion (`3–4` objects)** | `812.4 ms` | **`214.2 ms`** | Immediate non-versioned deletion (`404` immediately after delete) |
| **Initial room loading & 3D FPS** | Phase 12 baseline (`10–15` draw calls, `57.8 kB` gz Landing JS, `0 B` Three.js on landing) | **Unchanged** (zero client bundle growth; storage is strictly server-side behind `PrivateObjectStore`) | Verified by `scripts/check-budgets.mjs` & Playwright |
| **Browser memory during large uploads** | Bounded (`<= 2` concurrent `10 MiB` parts) | **Unchanged** (`10 MiB` part slices, never loads multi-GB video into RAM) | Verified in `sharedStorageUi.test.tsx` |
| **Failed requests / SHA-256 integrity** | `0` failed, `100%` match | `0` failed, `100%` SHA-256 match | Verified in live benchmark & `hfBucketProvider.test.ts` |
| **Upload recovery & outage handling** | Resumes uploaded parts after refresh | Resumes uploaded parts + graceful `503 STORAGE_PROVIDER_UNAVAILABLE` on outage | Verified in `hfBucketProvider.test.ts` & `sharedStorageUi.test.tsx` |
| **Simulated capacity (`1 GB`..`100 GB`)** | Blocked at `950 MB` | **PASS** at `1, 10, 25, 50, 75 GB`; safely blocks at `95, 99, 100 GB` (`94.73 GB` ceiling) | **SIMULATED** in `hfBucketProvider.test.ts` (real SQLite D1, zero dummy uploads) |
| **Physical smartphone tests (Android / iOS)** | PENDING | **PENDING** | No physical phones connected to agent environment |

## 3. Why Smartphone Performance Remains Unaffected

- **Zero Client Bundle Growth:** `s3SigV4.ts`, `hfBucketStore.ts`, and `compositeStore.ts` live exclusively inside `apps/api-edge` (Cloudflare Worker). The static frontend bundle (`apps/web`) does not import any AWS SDK or HF SDK.
- **Zero-Buffer Streaming:** `HfBucketPrivateObjectStore.getObjectStream()` pipes the CDN `ReadableStream` directly to the browser with HTTP `Range` (`206`), keeping Worker memory flat and avoiding full-video downloads on mobile.
- **Progressive Texture Streaming Unchanged:** Phase 12's BlurHash -> `thumb` (<= 512 px) -> screen-space `large` (up to 2048 px) -> on-demand Look Closer `master` (up to 4096 px) pipeline and tier-bounded GPU texture caps (`24 MB` low / `64 MB` med / `128 MB` high) remain 100% intact.
