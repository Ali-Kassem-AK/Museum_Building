# Phase 5 — Museum API, Private Media & Guest Share Guide

## Live Zero-Cost Deployment
- **Frontend (HF Static Space `AliiiS/museum-web`):** `https://aliiis-museum-web.static.hf.space`
- **Phase 5 API & Private Media (`our-museum-api`, Cloudflare Workers Free + D1 + Private KV):** `https://our-museum-api.our-museum-realtime-edge.workers.dev`
- **Health endpoint:** `GET https://our-museum-api.our-museum-realtime-edge.workers.dev/health`

## Endpoints Summary
All responses set `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and explicit `CORS_ORIGINS` allow-list headers. No public museum listing endpoint exists.

### Owner Endpoints (`Authorization: Bearer <ownerToken>`)
- `POST /api/museums` — Create museum (`MuseumSchema` + cross-ref validated); issues 256-bit `ownerToken`.
- `GET /api/museums/:museumId` — Load saved museum, share summary, and signed media map.
- `PUT /api/museums/:museumId` — Atomic save/update of `MuseumSchema` document (`<= 2 MiB`); verifies all referenced artwork/voice-note variants are `ready` (`400 MEDIA_NOT_READY` otherwise) and prunes obsolete/superseded remote media objects after commit.
- `DELETE /api/museums/:museumId` — **Delete Everything**: atomically revokes guest/media access, queues all private object keys in `pending_object_deletions`, deletes them from private KV, and removes the museum tombstone once all objects are confirmed deleted (returns `503 DELETION_INCOMPLETE` if any KV delete fails temporarily, keeping access revoked and retrying automatically via owner retry or cron).
- `POST /api/museums/:museumId/media/upload-url` — Issue single-use 5-min signed upload URL (`X-Upload-Token`) with unpredictable object key (`obj_...`); sweeps a bounded exact batch of expired unfinalized uploads and drains queued deletions.
- `PUT /api/media/upload/:uploadId` — Pre-authorizes signed `X-Upload-Token` and **atomically claims** `pending -> uploading` (60 s lease) in D1 BEFORE reading the request stream (rejecting concurrent duplicates with `409` and `0` body bytes read, while safely releasing claims on interrupted/invalid uploads), enforces per-variant streaming byte caps (defeating missing/spoofed `Content-Length`), inspects magic bytes & image dimensions, strips EXIF/GPS/XMP/IPTC/comments on JPEG/PNG/WebP (raw videos honestly flagged `metadataSanitized: false`), and commits `uploading -> uploaded`.
- `POST /api/museums/:museumId/media/:mediaId/finalize` — Verify uploaded objects exist in private store & mark `ready`.
- `DELETE /api/museums/:museumId/media/:mediaId` — Atomically revokes access to a single media item, queues its keys in `pending_object_deletions`, and deletes its private KV objects (returns `503 DELETION_INCOMPLETE` if KV fails transiently, never falsely reporting `200`).
- `POST /api/museums/:museumId/share` — Verifies referenced media is `ready`, then creates/rotates 160-bit guest share token with optional PBKDF2-SHA256 passcode & optional expiry.
- `POST /api/museums/:museumId/share/revoke` — **Stop Sharing**: immediately revokes guest share access & signed media downloads.

## Media-Processing Responsibilities (Honest Boundary)
- **Browser client (`apps/web/src/creator/mediaProcessor.ts`):** Generates 256px thumbnails, 1K compressed image variants, video poster frames, BlurHash strings, and dominant color metadata before upload.
- **Server / Edge Worker (`apps/api/src/core/mediaSanitizer.ts`, `apps/api-edge`, and FastAPI `apps/media/app.py`):** Verifies binary magic bytes, validates image dimensions (`<= 8192px`), strips EXIF/GPS/XMP/IPTC/comment metadata from JPEG, PNG, and WebP payloads, computes SHA-256 hashes, enforces streaming byte caps, and stores objects in private non-public KV storage. Raw MP4/WebM videos are NOT transcoded or re-muxed server-side today and are honestly marked `exifStripped: false, metadataSanitized: false`.
- **Deferred:** Server-side thumbnail/BlurHash generation, KTX2/Basis transcoding, and server-side video metadata stripping/transcoding await a `$0`-compatible container/ffmpeg runtime.

### Guest Endpoints (Read-Only; share token kept in `#visit/<token>` fragment & sent in `POST` body)
- `POST /api/share/inspect` — Returns `{ status: "ok" | "passcode_required" | "invalid" | "expired" | "revoked", preview }` without leaking artworks/media before passcode unlock.
- `POST /api/share/unlock` — Verifies token, revocation, expiry, and optional passcode (5 wrong attempts / 15-min lockout); returns saved `Museum` + 5-min signed download descriptors.
- `GET /api/media/object/:objectKey` — Streams private bytes after verifying `X-Media-Token` HMAC + TTL + active non-revoked/non-deleted museum state.

## Testing Creator → Guest Flow (Two Devices or Private Window)
1. Open `https://aliiis-museum-web.static.hf.space/#create` on Device A (PC or phone).
2. Complete Steps 1–5 (story, counts, theme, upload photos, customize frame/caption).
3. On Step 6 (**Walk 3D**), optionally enter a passcode and/or expiry, then tap **Save & Create Private Link 💌**.
4. Copy the generated `#visit/om_sh_...` link and open it on Device B (or an incognito window with zero shared storage).
5. Enter the passcode (if set), unwrap the Gift Box, pick **Her** or **Him**, and step inside the real 3D museum.
6. Back on Device A, test **Stop sharing** (Device B sees locked screen on reload) and **Delete everything** (permanently wipes cloud museum + all uploaded objects).
