# Phase 12 — Security & Privacy Verification (`SECURITY_PRIVACY.md`)

**Objective:** Verify zero regression in personal-photo confidentiality, authorization, metadata stripping, cache safety, and complete deletion after introducing high-resolution (`2048 px` `large` and `<= 4096 px` `master`) renditions.

---

## 1. Privacy & Authorization Matrix Across All Renditions

| Control | `thumb` (<=512 px) | `large` (<=2048 px) | `master` (<=4096 px) | Verification Source |
|---|---|---|---|---|
| **Private Bucket / No Public URL** | Private `MUSEUM_MEDIA_KV` | Private `MUSEUM_MEDIA_KV` | Private `MUSEUM_MEDIA_KV` | `apps/api-edge/wrangler.toml`, `apps/api/test/phase12MediaMaster.test.ts` |
| **Signed Token Required (`X-Media-Token`)** | Required (5-min HMAC-SHA256) | Required (5-min HMAC-SHA256) | Required (5-min HMAC-SHA256) | Unauthorized `GET /api/media/:id/master` verified -> **HTTP 401** (`phase12MediaMaster.test.ts`) |
| **Cross-Museum / Revoked Share Isolation** | Token bound to `(museumId, mediaId, variant)` + strongly consistent D1 share check | Same | Same | Stop Sharing immediately invalidates `master` reads; tested in `api-edge` & `phase12MediaMaster.test.ts` |
| **Safe Cache & Indexing Headers** | `Cache-Control: private, no-store, no-transform`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` | Same | Same | Verified in `apps/api/src/core/service.ts` + `apps/api-edge/src/index.ts` + live smoke test |
| **Client-Side Volatile Memory Only** | Volatile 32 MB LRU Blob cache, wiped via `clearVolatileCache()` on walk exit; skipped by `sw.js` | Same | Same (loaded only when user taps Look Closer) | `apps/web/src/creator/localMediaResolver.ts`, `apps/web/public/sw.js` |
| **Client + Server EXIF / GPS / XMP Strip** | Canvas redraw + binary strip + server `mediaSanitizer.ts` | Same | Same | Tested on EXIF/GPS-bearing JPEG, PNG `tEXt`/`eXIf`, and WebP `EXIF`/`XMP ` (`phase12ArtworkQuality.test.ts`, `phase12MediaMaster.test.ts`, `apps/media/test_media.py`) |
| **Decompression Bomb & Dimension Cap** | `<= 25 MP`, `<= 8192 px`, magic-byte verified, `<= 2 MiB` | `<= 25 MP`, `<= 8192 px`, `<= 12 MiB` | `<= 25 MP`, `<= 8192 px`, `<= 24 MiB` | `apps/api/src/core/mediaSanitizer.ts`, `packages/shared/src/mediaLimits.ts` |
| **Complete Deletion (`Delete Everything`)** | Deleted from D1 + KV + outbox retry | Deleted from D1 + KV + outbox retry | **Deleted from D1 + KV + outbox retry** | Verified in `apps/api/test/phase12MediaMaster.test.ts` (`getObject(master) === null`, `404` after delete) |
| **Abandoned Upload Cleanup** | `0 */6 * * *` cron deletes unfinalized rows + KV objects | Same | Same (every `master` object recorded in `media_objects`) | `apps/api/src/core/service.ts` `cleanupExpiredUploads()` |
| **Backup & Restore Compatibility** | Backed up via `backup-restore-tool.mjs` (AES-256-GCM + SHA-256 + Deletion Ledger) | Same | Same — `media_objects` keys include `master` seamlessly | Zero schema changes to `media_objects` table |

---

## 2. Explicit Privacy Invariants Confirmed

1. **Zero Photos Sent to AI Providers:** `POST /api/ai/recommend` continues to enforce `AiRecommendRequestSchema.strict()`, rejecting any `photos`, `media`, or `artworks` fields with HTTP `400`. No Groq or third-party AI upscaler/enhancer was added anywhere.
2. **Zero Personal User Photos in Git, CI, Logs, or Reports:**
   - The four personal screenshots attached by the user during problem reporting remain strictly outside the repository (`git status` verified clean of any user imagery).
   - Every committed visual crop (`docs/phase12/artwork-quality/comparisons/crop_*.png`) and 3D render screenshot (`docs/phase12/artwork-quality/screenshots/`) uses strictly synthetic generated fixtures (`scripts/generate-phase12-fixtures.mjs`).
   - Telemetry counters (`window.__WALK_DIAGNOSTICS__`) expose only numeric dimensions, byte counts, and timings — never pixel buffers, signed URLs, tokens, or filenames in remote logs.
3. **Zero Security Regressions:**
   - CSP (`apps/web/index.html`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, explicit CORS allow-list, PBKDF2-SHA256 passcode verification, and per-IP rate limiting remain completely intact.
   - `phase12MediaMaster.test.ts` explicitly verifies: (a) GPS/EXIF/XMP bytes injected into a `master` upload are stripped server-side (`exifStripped === true`, `0` GPS markers in stored KV bytes), (b) unauthorized `GET /api/media/:id/master` returns `401`, (c) authorized guest receives sanitized `master` bytes with `Cache-Control: private, no-store, no-transform` and `X-Robots-Tag: noindex, nofollow`, and (d) `DELETE /api/museums/:id` permanently deletes `thumb`, `large`, and `master` from both D1 and KV.
