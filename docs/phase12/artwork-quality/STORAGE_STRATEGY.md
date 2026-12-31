# Phase 12 — Zero-Cost Storage & Quota Strategy (`STORAGE_STRATEGY.md`)

**Monthly Infrastructure Cost:** **$0.00 / month** (strictly zero paid tiers, zero credit cards, zero Cloudflare R2 or paid image transforms).

---

## 1. Verified Free-Tier Infrastructure Limits (Cloudflare Free Plan)

All backend resources run on existing verified free bindings (`apps/api-edge/wrangler.toml`):

| Resource | Binding | Verified Free Limit | Enforced App Limit (`packages/shared/src/mediaLimits.ts`) |
|---|---|---|---|
| **Cloudflare Workers KV** | `MUSEUM_MEDIA_KV` | **1 GB** total storage, **25 MiB** max single value, **100,000** reads/day, **1,000** writes/day, **1,000** deletes/day | `MAX_SINGLE_KV_OBJECT_BYTES = 24 MiB` (safe headroom under 25 MiB KV limit) |
| **Cloudflare Workers** | `our-museum-api` | **100,000** requests/day, **10 ms** CPU/invocation | Zero server-side pixel transcoding; fast O(n) binary header/chunk strip only (`< 2 ms`) |
| **Cloudflare D1** | `our-museum-db` | **5 GB** total (500 MB/DB), **5M** reads/day, **100k** writes/day | Museum JSON stores variant metadata (`~120 B`/variant); zero schema migration needed |
| **Shared Project Storage Budget** | `PROJECT_STORAGE_BUDGET_BYTES` (replaces legacy `500 MiB` per-museum cap) | Shared across ALL museums inside verified free-tier allowance (`950 MB` safe ceiling on active KV Free; `9.5 GB` once R2 is bound — see `docs/phase12/shared-storage/STORAGE_BUDGET_REPORT.md`) | **`9.5 GB` (`9,500,000,000 B`)** project target clamped to active safe free ceiling (`MAX_ORIGINAL_IMAGE_BYTES = 30 MiB`, `VARIANT_MAX_BYTES.master = 24 MiB`, `large = 12 MiB`, `thumb = 2 MiB`, `MAX_VIDEO_TOTAL_BYTES = 500 MiB`) |

---

## 2. Exact Storage, KV Write & Request Math (10, 50, 100, 200 Photos)

### A. Measured Synthetic 52-Photo Benchmark Fixture (`image-quality-comparison.json`)
- **Phase 11 (Before):** `65,736 B/photo` (`thumb` 256px JPEG + `large` 1024px JPEG).
- **Phase 12 (After):** `293,592 B/photo` (`thumb` 512px WebP avg `15.5 KB` + `large` 2048px WebP avg `93.1 KB` + conditional `master` <=4096px WebP avg `199.1 KB` generated for `38/52` photos >2K).

| Museum Size | Phase 11 Storage (Synthetic) | Phase 12 Storage (Synthetic) | Realistic 12 MP Phone Photo Projection (~1.05 MB/photo)* | KV Writes (Create/Publish) | KV Deletes (Delete Museum) | Fits 500 MiB Quota & 1 GB KV Free? |
|---:|---:|---:|---:|---:|---:|---|
| **10 photos** | 0.63 MB | **2.80 MB** | ~10.5 MB | 20–30 | 20–30 | **YES** (`1.0%` of 1 GB KV) |
| **50 photos** | 3.13 MB | **14.00 MB** | ~52.5 MB | 100–150 | 100–150 | **YES** (`5.3%` of 1 GB KV; `15%` of daily KV writes) |
| **100 photos** | 6.27 MB | **28.00 MB** | ~105 MB | 200–300 | 200–300 | **YES** (`10.5%` of 1 GB KV; `30%` of daily KV writes) |
| **200 photos** | 12.54 MB | **56.00 MB** | ~210 MB | 400–600 | 400–600 | **YES** (`21.0%` of 1 GB KV; `60%` of daily KV writes) |

*\*Realistic camera projection uses typical complex 12 MP (`3024×4032`) smartphone outdoor/portrait photographs encoded as WebP `q0.84` (`~35 KB` thumb) + WebP `q0.89` (`~265 KB` 2K wall) + WebP `q0.93` (`~750 KB` 4K master) = `~1.05 MB`/photo total (`~210 MB` for 200 photos, well under the `500 MiB` per-museum quota).*

### Network Requests per Photograph During a Visit
- **Far room:** `0` requests (inline BlurHash from museum JSON).
- **Mid-distance visible:** `1` request (`thumb`, `~15–35 KB`).
- **Nearby focal wall artwork:** `+1` request (`large` 2K WebP, `~93–265 KB`).
- **User explicitly taps Look Closer:** `+1` request (`master` <=4K WebP, `~199–750 KB`) — **0 `master` requests during normal walking** (verified in `after-raw.json`: `variantRequests.master === 1` across the entire 52-photo benchmark, triggered solely when Look Closer opened!).
- **Total media requests during 52-photo walk:** Dropped from **`103–114` requests (Phase 11)** down to **`53–62` requests (Phase 12)** — a **46%–49% reduction** in KV reads per visit due to frustum/budgeted streaming and volatile LRU deduplication!

---

## 3. Five-Strategy Architectural Comparison

| Strategy | Image Quality | KV Writes / 200 Photos | Est. Storage / 50 Real Photos | Weak-Phone Performance | Infrastructure Cost | Decision |
|---|---|---:|---:|---|---|---|
| **1. Master + 4 Pre-Generated Renditions (`256`, `512`, `1024`, `2048`, `4096`)** | Excellent | 1,000 (**hits 100% of daily Free KV write limit in 1 museum!**) | ~68 MB | Good | $0 (breaks write quota) | **REJECTED** — exhausts 1,000 KV writes/day cap |
| **2. Master-Only + Client Resize on Walk** | Excellent | 200 | ~38 MB | **Terrible** — downloads 750 KB–2 MB masters for every wall frame, OOMs weak phones on Slow 4G | $0 | **REJECTED** — destroys mobile load time & memory |
| **3. Hybrid 3-Tier Client-Generated (`thumb` 512px + `large` 2048px + conditional `master` <=4096px)** | **Excellent** (2K walls + <=4K Look Closer, WebP/PNG/JPEG, zero upscaling) | **400–600** (<=60% of daily Free cap; <=2 writes for <=2K photos) | **~14 MB synthetic / ~52.5 MB real 12 MP** | **Excellent** — weak phones decode `large` to 1024px & stay <=24 MB GPU budget; 0 masters loaded while walking | **$0 / month** | **ADOPTED** |
| **4. Existing 2-Tier (`256` + `1024`) with Higher JPEG Quality (`q=0.95`)** | **Poor** — 1024 px still pixelated on walls & Look Closer zoom | 400 | ~15 MB | Good | $0 | **REJECTED** — fails core resolution root cause |
| **5. Cloudflare R2 / Cloudflare Images / Paid CDN Resize** | Excellent | N/A | N/A | Excellent | **Requires credit card / paid tier** | **REJECTED** — violates strict `$0` / no-credit-card rule |

---

## 4. Transparent Capacity Constraints & Honest Fallbacks

- **1 GB Aggregate KV Free Cap:** Because Cloudflare Workers KV Free shares `1 GB` across all active museums on the account, the free backend comfortably hosts roughly **15–20 active 50-photo real-camera museums** (or ~5 very large 200-photo museums) simultaneously. The per-museum `500 MiB` quota and `Delete Everything` purge keep storage recoverable.
- **1,000 KV Writes/Deletes per Day Cap:** Publishing a 200-photo museum uses `400–600` KV writes; deleting it uses `400–600` KV deletes. If a heavy upload session ever encounters KV rate/write limits, the API returns a clean retryable error without corrupting existing museum metadata, and abandoned unfinalized uploads are purged by the existing `0 */6 * * *` cleanup cron.
- **Master Cap (`4096 px` / `16.7 MP`):** Ultra-high-megapixel sources (e.g., 48 MP `8000×6000`) are gracefully downscaled to `<= 4096 px` / `16.7 MP` sanitized WebP (`q=0.93`) rather than storing multi-megabyte raw files that would fail mobile decoding or blow KV budgets. Look Closer reports the exact stored `naturalWidth × naturalHeight` honestly.
