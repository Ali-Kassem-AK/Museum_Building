# Phase 12 — High-Fidelity Image Pipeline Architecture (`IMAGE_PIPELINE.md`)

**Files:** `packages/shared/src/mediaLimits.ts`, `packages/shared/src/museum.ts`, `apps/web/src/creator/mediaProcessor.ts`, `apps/api/src/core/mediaSanitizer.ts`, `apps/media/app.py`.

---

## 1. Design Goals & Pipeline Overview

Phase 12 replaces the destructive Phase 11 (`1024 px` JPEG `0.84` + `256 px` JPEG `0.76`) upload path with a **3-tier, zero-upscaling, metadata-stripped, transparency-preserving, client-generated pipeline** verified server-side at `$0/month` infrastructure cost:

```
User File (JPEG / PNG / WebP / AVIF / GIF / browser-decoded HEIC)
  │
  ├─ 1. Validate MIME, extension, non-empty, <= 20 MiB (`validateMediaFileMeta`)
  ├─ 2. Decode + apply EXIF orientation (`createImageBitmap({ imageOrientation: "from-image" })` + `HTMLImageElement` fallback)
  ├─ 3. Verify dimensions (`64 px .. 12,000 px`, `<= 25 MP` server bomb cap)
  ├─ 4. Plan exact non-upscaled renditions (`planImageRenditions(srcW, srcH)`)
  ├─ 5. Progressive 2× stepped high-quality Canvas2D downscaling (`renderSteppedDownscale`)
  ├─ 6. Detect true alpha channel (`detectCanvasTransparency` -> preserves alpha on PNG/WebP/AVIF)
  ├─ 7. Encode WebP (feature-detected) or PNG (alpha fallback) / JPEG (opaque fallback)
  ├─ 8. Belt-and-suspenders binary metadata strip (JPEG APP1/2/13/COM, WebP EXIF/XMP, PNG eXIf/tEXt/iTXt/zTXt/tIME)
  ├─ 9. Compute BlurHash + dominant color from thumbnail canvas; immediately release all intermediate canvases + `bitmap.close()`
  └─ 10. Upload to private API -> server-side magic-byte, 25 MP cap & binary metadata re-verification (`mediaSanitizer.ts`)
```

---

## 2. Final Rendition Specification

| Variant Key | Target Max Edge | Condition | Format Priority | Quality | Purpose |
|---|---:|---|---|---|---|
| **`blurhash`** | ~24 px (metadata string) | Always | Base83 string (~28 B in D1 JSON) | N/A | Instant zero-network temporary placeholder for distant/unloaded frames |
| **`thumb`** | **512 px** (never upscaled) | Always | WebP -> PNG (if alpha) / JPEG | WebP `0.84` / JPEG `0.85` | Fast gallery mid-distance wall textures, Creator Arrange/Photos thumbnails, instant Look Closer fallback |
| **`large`** | **2048 px** (never upscaled) | Always | WebP -> PNG (if alpha) / JPEG | WebP `0.89` / JPEG `0.91` | Crisp nearby 3D wall textures (`medium`/`high` up to 2K; `low` decodes to `<= 1024 px`) |
| **`master`** | **4096 px** & **<= 16.7 MP** (never upscaled) | **Only when `max(srcW, srcH) > 2048 px`** | WebP -> PNG (if alpha) / JPEG | WebP `0.93` / JPEG `0.93` | Private high-resolution Look Closer zoom/pan inspection (never downloaded while walking) |

### Why Only 3 Stored Variants (Zero Redundant 1K Variant, Zero Duplicated Master)?
1. **No duplicate `master` for `<= 2048 px` photos:** When an uploaded photo is already `<= 2048 px` (e.g., `1600×1200` or a messaging-app `1280×960` photo), `large` already preserves 100% of its native pixel dimensions (`planImageRenditions().master === null`). Skipping `master` avoids storing an identical copy and saves a Cloudflare KV write and storage bytes.
2. **No separate `1024 px` KV object:** Storing a 4th `std_1024` object would add +33% Cloudflare KV writes (`1,000/day` Free limit) and +33% KV deletes. Instead, weak devices (`low` tier) download the compact `large` WebP (`~93 KB` avg on 52 fixtures) and decode/downscale it cleanly to `<= 1024 px` via `createImageBitmap` + `downscaleCanvasToMaxEdge()` before GPU upload — keeping VRAM bounded (`<= 24 MB`) without bloating KV write quota.
3. **Strict Zero Upscaling:** `computeFittedDimensions()` clamps `scale <= 1`, so a `480×360` source produces `480×360` `thumb` and `480×360` `large` (never invented pixels). Look Closer displays the honest `naturalWidth × naturalHeight` and never displays fake `"HD"` or `"4K"` labels.

---

## 3. Empirical Format Comparison Study (`format-study.json`)

Rather than selecting formats by reputation, we encoded **12 representative fixtures × 10 format/resolution profiles = 120 test outputs** (`scripts/format-study-phase12.mjs` + `scripts/analyze-image-quality.py`):

| Profile | Max Edge | Format | Quality | Avg Size | Avg PSNR | Avg SSIM | Avg DSSIM | Avg ΔE76 | Alpha Preserved | Avg Encode Time |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|---:|
| `p11_thumb_256_jpg76` (Before) | 256 | JPEG | 76 | 4.5 KB | 25.55 dB | 0.8287 | 0.0856 | 3.28 | No | 46.3 ms |
| `p11_large_1024_jpg84` (Before) | 1024 | JPEG | 84 | 40.6 KB | 33.29 dB | 0.9602 | 0.0199 | 1.30 | No | 96.8 ms |
| `thumb_512_jpg84` | 512 | JPEG | 84 | 15.6 KB | 29.00 dB | 0.9018 | 0.0491 | 2.12 | No | 60.3 ms |
| **`thumb_512_webp82` (Adopted basis)** | **512** | **WebP** | **82–84** | **11.9 KB** | **28.45 dB** | **0.9060** | **0.0470** | **2.57** | **Yes** | **59.9 ms** |
| `std_1024_webp86` | 1024 | WebP | 86 | 33.3 KB | 33.16 dB | 0.9640 | 0.0180 | 1.61 | Yes | 102.7 ms |
| `wall_2048_jpg90` | 2048 | JPEG | 90 | 133.0 KB | 42.92 dB | 0.9939 | 0.0030 | 0.53 | No | 220.9 ms |
| **`wall_2048_webp88` (Adopted basis)** | **2048** | **WebP** | **88–89** | **78.3 KB** | **42.78 dB** | **0.9904** | **0.0048** | **0.85** | **Yes** | **245.2 ms** |
| `wall_2048_avif62` | 2048 | AVIF | 62 | 41.7 KB | 47.59 dB | 0.9961 | 0.0019 | 0.35 | Yes | 261.3 ms |
| **`master_4096_webp92` (Adopted basis)** | **4096** | **WebP** | **92–93** | **182.2 KB** | **45.77 dB** | **0.9930** | **0.0035** | **0.72** | **Yes** | **511.2 ms** |
| `master_4096_jpg93` | 4096 | JPEG | 93 | 313.9 KB | 48.83 dB | 0.9975 | 0.0012 | 0.35 | No | 479.6 ms |

### Justification of Format Decisions
1. **Why WebP (`q=0.84 / 0.89 / 0.93`) as Primary Output:**
   - **41% smaller** than JPEG at 2048 px (`78.3 KB` vs `133.0 KB`) and **42% smaller** at 4096 px (`182.2 KB` vs `313.9 KB`) while matching perceptual quality (`SSIM 0.9904–0.9930`, `ΔE76 < 1.0` — below human Just Noticeable Difference).
   - **Native alpha support** — eliminates transparent-image blackening without requiring 2 MB PNGs.
   - **Universal modern browser decode** (Chrome, Android Chrome, Safari 14+, iOS Safari 14+, Firefox, Edge) AND native `canvas.toBlob("image/webp")` encoding in Chromium/Firefox (Safari falls back cleanly via `supportsWebpEncoding()` to JPEG `0.85/0.91/0.93` for opaque photos and PNG for transparent images).
2. **Why AVIF Is Supported on Input Decode, NOT Forced for Client Output:**
   - Although server-side AVIF (`wall_2048_avif62`) achieves `41.7 KB` at `47.59 dB`, browsers do **not** support `canvas.toBlob("image/avif")` consistently (Safari and Firefox return PNG fallback; mobile WASM AVIF encoders take multiple seconds/photo and add `> 1 MB` JS/WASM bundle weight), and Cloudflare Workers Free (`10 ms` CPU limit) cannot encode AVIF server-side. Therefore, AVIF is accepted on **upload input** (`SUPPORTED_IMAGE_INPUT_MIMES`), decoded natively by the browser, and stored as WebP/JPEG/PNG.
3. **Why KTX2 / Basis Universal Was Evaluated and REJECTED for User Photographs:**
   - **Visual artifacts on personal memories:** Basis ETC1S/UASTC 4×4 block compression introduces visible banding and chroma smearing on skin gradients, eyes, lips, and fine text — unacceptable for close-up personal photographs.
   - **Zero-cost encoding impossibility:** Transcoding user photos to KTX2 requires either a multi-megabyte client WASM encoder (seconds per photo, high mobile RAM) or a paid server container (violates `$0/month` Workers Free `10 ms` CPU limit).
   - **Runtime cost:** Requires shipping `~250 KB` KTX2/Basis transcoder WASM in the web bundle while standard GPU-decoded WebP textures stay strictly under `9.5–24 MB` VRAM via our Phase 12 screen-space memory budget (`TEXTURE_STREAMING.md`).
4. **Honest HEIC / HEIF Handling:**
   - `image/heic` and `image/heif` are listed in `OPTIONAL_DECODE_IMAGE_MIMES`. On browsers with OS-native HEIC decoding (e.g., macOS/iOS Safari), `decodeImageWithOrientation()` decodes and converts them seamlessly to sanitized WebP/JPEG. On browsers that lack HEIC codecs (e.g., Chrome on Windows/Linux), the pipeline catches the decode error honestly and surfaces a friendly localized message asking the creator to pick JPG, PNG, or WebP — never pretending to decode unsupported formats.

---

## 4. EXIF Orientation, Privacy Stripping & Zero Double Compression

- **Orientation:** `decodeImageWithOrientation()` passes `{ imageOrientation: "from-image" }` to `createImageBitmap()` (with `HTMLImageElement` fallback, which honors CSS `image-orientation: from-image` by default in modern browsers). Tested on EXIF orientations `3` (180°), `6` (90° CW), and `8` (270° CW) in `image-quality-comparison.json` (`exif_rotated`: `44.00 dB` wall / `44.60 dB` master, `aspectPreserved: true`).
- **Privacy Master Tradeoff:** Preserving raw original camera JPEG/HEIC bytes conflicts with guaranteed EXIF/GPS/XMP removal and browser EXIF-orientation baking. Therefore, the private `master` is a **sanitized, orientation-baked, high-quality WebP (`q=0.93`) / JPEG (`q=0.93`) / PNG** capped at `4096 px` & `16.7 MP` (preserving full resolution of 12 MP iPhone/Android `3024×4032` camera originals while stripping 100% of GPS, camera serials, lens tags, and embedded EXIF thumbnails).
- **Double-Verification:** Both client (`stripJpegExifSegments`, `stripWebpMetadataChunks`, `stripPngMetadataChunks`) and server (`apps/api/src/core/mediaSanitizer.ts`, `apps/media/app.py`) strip metadata at the **binary container level without re-encoding pixels**, guaranteeing zero double compression.
