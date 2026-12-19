# Phase 5 — Museum API, Private Media & Guest Share Guide

## Live Zero-Cost Deployment
- **Frontend (HF Static Space `AliiiS/museum-web`):** `https://aliiis-museum-web.static.hf.space`
- **Phase 5 API & Private Media (`our-museum-api`, Cloudflare Workers Free + D1 + Private KV):** `https://our-museum-api.our-museum-realtime-edge.workers.dev`
- **Health endpoint:** `GET https://our-museum-api.our-museum-realtime-edge.workers.dev/health`

## Centralized Media Limits & Supported Formats (`@our-museum/shared`)
- **Images:** Original client selection up to `25 MiB`; uploaded `large` variant up to `20 MiB` (`< 25 MiB` KV object cap); `thumb` / `poster` up to `2 MiB`; `voice` note up to `5 MiB`. Supported image types: JPEG, PNG, WebP (and GIF converted client-side).
- **Videos (Chunked Private Storage):** Up to **`150 MiB`** and **`180 s`** duration, automatically split by the client into ordered **`10 MiB` chunks** (`<= 15` chunks) stored in Private Workers KV with ordered chunk metadata in D1 (`chunk_index`, `total_chunks`, `total_size_bytes`).
- **Per-Museum Quota:** **`500 MiB`** total active stored media per museum (`413 MUSEUM_QUOTA_EXCEEDED`).
- **Supported Video Codecs / Formats Policy:**
  - **Primary (broadest desktop + Android + iOS compatibility):** **MP4 (H.264 / AVC1 video + AAC audio)**.
  - **Secondary (desktop Chrome/Firefox/Edge + Android):** **WebM (VP8 / VP9 + Opus)** (note: iOS Safari WebM support varies by OS version; H.264 MP4 is recommended for cross-platform sharing).
  - **Rejected (`400 UNSUPPORTED_VIDEO_CODEC`):** QuickTime `.mov` (`video/quicktime` / `ftypqt  `), HEVC / H.265 / Dolby Vision (`hvc1`, `hev1`, `dvh1`, `dvhe`), and undecodable files that fail real frame decode (`readyState >= 2 && videoWidth > 0`) on upload.

## Endpoints Summary
All responses set `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and explicit `CORS_ORIGINS` allow-list headers. No public museum listing endpoint exists.

### Owner Endpoints (`Authorization: Bearer <ownerToken>`)
- `POST /api/museums` — Create museum (`MuseumSchema` + cross-ref validated); issues 256-bit `ownerToken`.
- `GET /api/museums/:museumId` — Load saved museum, share summary, and signed media map.
- `PUT /api/museums/:museumId` — Atomic save/update of `MuseumSchema` document (`<= 2 MiB`); verifies all referenced artwork/voice-note variants (including complete video chunk sets `0..totalChunks-1`) are `ready` (`400 MEDIA_NOT_READY` otherwise) and prunes obsolete/superseded remote media objects after commit.
- `DELETE /api/museums/:museumId` — **Delete Everything**: atomically revokes guest/media access via zero-pre-SELECT D1 batch, queues all private object & staging keys in `pending_object_deletions`, deletes them from private KV across batches, and removes the museum tombstone once all objects are confirmed deleted (`503 DELETION_INCOMPLETE` if any KV delete fails temporarily).
- `POST /api/museums/:museumId/media/upload-url` — Atomically inserts a pending upload ONLY while museum `deleting_at IS NULL` (`409 MUSEUM_DELETING` otherwise), enforces per-variant/per-chunk limits and the `500 MiB` museum quota (`413 MUSEUM_QUOTA_EXCEEDED`), supports optional `{ chunkIndex, totalChunks, totalSizeBytes }` for chunked videos, and issues a single-use 5-min signed `X-Upload-Token`.
- `PUT /api/media/upload/:uploadId` — Pre-authorizes `X-Upload-Token` and atomically claims `pending -> uploading` with a unique fencing `claim_id` and per-attempt `staging_object_key` (60 s lease renewed by heartbeat during slow uploads) BEFORE reading the stream. Stale attempts after lease reclaim cannot overwrite, release, or delete the winning attempt's KV object. Enforces streaming byte caps, magic bytes, codec rejection (`UNSUPPORTED_VIDEO_CODEC`), and JPEG/PNG/WebP EXIF/GPS stripping (raw videos honestly flagged `metadataSanitized: false`).
- `POST /api/museums/:museumId/media/:mediaId/finalize` — Validates uploaded objects exist in private KV, verifies complete contiguous chunk sets (`0..totalChunks-1`, `400 INCOMPLETE_CHUNKS` / `DUPLICATE_CHUNK`), and marks `ready`.
- `DELETE /api/museums/:museumId/media/:mediaId` — Atomically queues all object & chunk keys in `pending_object_deletions`, drains across multiple batches, and verifies exact remaining pending count for `(museumId, mediaId)` is `0` before returning `200` (otherwise `503 DELETION_INCOMPLETE`).
- `POST /api/museums/:museumId/share` — Verifies referenced media is `ready`, then creates/rotates 160-bit guest share token with optional PBKDF2-SHA256 passcode & optional expiry.
- `POST /api/museums/:museumId/share/revoke` — **Stop Sharing**: immediately revokes guest share access & signed media downloads.

## Media-Processing Responsibilities (Honest Boundary)
- **Browser client (`apps/web/src/creator/mediaProcessor.ts`):** Generates 256px thumbnails, 1K compressed image variants, video poster frames (requiring real decoded video frames `readyState >= 2 && videoWidth > 0`), BlurHash strings, and dominant color metadata before upload, and splits `> 10 MiB` videos into `10 MiB` upload chunks.
- **Server / Edge Worker (`apps/api/src/core/mediaSanitizer.ts`, `apps/api-edge`, and FastAPI `apps/media/app.py`):** Verifies binary magic bytes, rejects unsupported video containers/codecs (`.mov`, HEVC `hvc1`/`hev1`), validates image dimensions (`<= 8192px`), strips EXIF/GPS/XMP/IPTC/comment metadata from JPEG, PNG, and WebP payloads, computes SHA-256 hashes, enforces streaming byte caps and museum quotas, and stores single objects or ordered video chunks in private non-public KV storage. Raw MP4/WebM videos are NOT transcoded or re-muxed server-side today and are honestly marked `exifStripped: false, metadataSanitized: false`.
- **Deferred:** Server-side thumbnail/BlurHash generation, KTX2/Basis transcoding, and server-side video metadata stripping/transcoding await a `$0`-compatible container/ffmpeg runtime.

### Guest Endpoints (Read-Only; share token kept in `#visit/<token>` fragment & sent in `POST` body)
- `POST /api/share/inspect` — Returns `{ status: "ok" | "passcode_required" | "invalid" | "expired" | "revoked", preview }` without leaking artworks/media before passcode unlock.
- `POST /api/share/unlock` — Verifies token, revocation, expiry, and optional passcode (5 wrong attempts / 15-min lockout); returns saved `Museum` + 5-min signed download descriptors (omitting any incomplete chunked videos).
- `GET /api/media/object/:objectKey` — Streams single objects or multi-chunk private videos lazily 1 chunk at a time after verifying `X-Media-Token` HMAC + TTL + active non-revoked/non-deleted museum state. Supports `Accept-Ranges: bytes` and HTTP `Range` (`206 Partial Content`, `416` on invalid ranges) across chunk boundaries.

## Testing Creator → Guest Flow (Two Devices or Private Window)
1. Open `https://aliiis-museum-web.static.hf.space/#create` on Device A (PC or phone).
2. Complete Steps 1–5 (story, counts, theme, upload photos, customize frame/caption).
3. On Step 6 (**Walk 3D**), optionally enter a passcode and/or expiry, then tap **Save & Create Private Link 💌**.
4. Copy the generated `#visit/om_sh_...` link and open it on Device B (or an incognito window with zero shared storage).
5. Enter the passcode (if set), unwrap the Gift Box, pick **Her** or **Him**, and step inside the real 3D museum.
6. Back on Device A, test **Stop sharing** (Device B sees locked screen on reload) and **Delete everything** (permanently wipes cloud museum + all uploaded objects).
