# Security & Privacy Architecture — Hugging Face Private Media Storage

## 1. Threat Model & Non-Negotiable Privacy Rules

Our Museum stores personal family and partner photographs, videos, and voice notes. Every layer enforces defense-in-depth:

1. **Private Bucket Only:** `AliiiS/our-museum-media` is created with `--private` (`private: true` verified via Hub API). Unauthenticated access to HF bucket paths returns `401 Unauthorized` (verified live on disposable private bucket `AliiiS/our-museum-bench-tmp`).
2. **Zero Client-Side HF Credentials:** `HF_S3_ACCESS_KEY_ID` and `HF_S3_SECRET_ACCESS_KEY` exist **only** as Cloudflare Worker encrypted secrets. They are NEVER bundled into `apps/web`, NEVER committed to Git, NEVER returned by `/health` or `/api/storage/summary`, and NEVER logged.
3. **Least-Privilege Credential Scoping:** The HF S3 credential is generated from a fine-grained HF User Access Token scoped exclusively to `bucket:AliiiS/our-museum-media` (`repo.write`). It cannot access unrelated private buckets (such as `AliiiS/ttm-persistent-backups`), Spaces, models, or account billing settings.
4. **No SigV4 Header Leakage to CDN:** Hugging Face's S3 gateway (`https://AliiiS.s3.hf.co`) responds to `GET` with `302 Found` pointing to a short-lived signed CDN URL (`us.aws.cdn.hf.co`). `HfBucketPrivateObjectStore.sendSigned()` handles `redirect: "manual"` explicitly and strips `Authorization`, `x-amz-date`, and `x-amz-content-sha256` before following the redirect (verified by automated test `cdnRequestsSawAuthHeader === false`).
5. **Short-Lived HMAC Media Tokens:** Clients never see HF URLs. Every upload uses a short-lived `X-Upload-Token` and every download uses a short-lived `X-Media-Token` HMAC-signed with `API_SIGNING_SECRET`, validated on every request against:
   - Signature validity and TTL (`403` / `410`)
   - Exact `objectKey` match (`403`)
   - Active museum existence (`404`)
   - For guests: active, non-revoked, non-expired share link (`410 SHARE_REVOKED`)
6. **Strict Object-Key Validation:** `assertValidHfObjectKey()` rejects leading/trailing slashes, empty segments (`//`), `.` / `..` path traversal, backslashes (`\`), and control characters before any S3 request is signed.
7. **EXIF / GPS & Metadata Sanitization Preserved:** Client-side re-encoding strips EXIF/GPS before upload AND server-side binary inspection (`mediaSanitizer.ts`) verifies file signatures, dimensions, and stripped metadata before accepting any upload.
8. **Strict Response Privacy Headers:** All Worker responses enforce `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Cache-Control: private, no-store, no-transform` on private media responses.

## 2. Verified Security Test Matrix (`apps/api-edge/test/hfBucketProvider.test.ts` + Live Probes)

| Attack / Edge Case | Expected & Verified Behavior |
|---|---|
| Unauthenticated `GET /api/media/object/:key` | Rejected with `401 UNAUTHORIZED` |
| Tampered / wrong-key `X-Media-Token` | Rejected with `403 INVALID_MEDIA_TOKEN` |
| Expired `X-Media-Token` | Rejected with `410 MEDIA_URL_EXPIRED` |
| Revoked share link (`POST /share/revoke`) | Guest download immediately rejected with `410 SHARE_REVOKED` |
| Unauthenticated direct GET to private HF bucket URL | Live HF Hub verified `401 Unauthorized` |
| SigV4 `Authorization` header forwarded across `302` CDN redirect | Stripped cleanly (`cdnRequestsSawAuthHeader === false`) |
| Path traversal key (`mus_1/../secret`, `a//b`, `mus_1\bad`) | Rejected synchronously by `assertValidHfObjectKey` |
| Credentials in `/health` or `/api/storage/summary` | Verified absent (`HFAK_*` / secret never present) |
| Post-`Delete Everything` media access | Objects deleted from HF bucket AND KV fallback; `GET` returns `404` immediately |
| Upstream HF S3 outage (`503`) | Returns graceful `503 STORAGE_PROVIDER_UNAVAILABLE`; rolls back pending reservation without leaking bytes or corrupting museum data |

## 3. Deletion & Storage Reclamation Semantics

- `Delete Everything` deletes the museum record, revokes invitations, evicts active realtime rooms, enqueues all object keys into `pending_object_deletions`, and drains them via `CompositeMigrationObjectStore.deleteObjects()` (purging BOTH the HF bucket and any legacy KV fallback copy).
- Storage bytes remain counted in `projectPendingDeletionBytes` until the provider confirms deletion.
- Live benchmark on Hugging Face Storage Buckets confirmed **immediate non-versioned permanent deletion** (`list_bucket_tree` dropped to `0` files and direct GET returned `404 Not Found` immediately after deletion; Hub account-size reporting updates asynchronously within seconds).
