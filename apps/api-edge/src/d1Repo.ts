import type { Museum } from "@our-museum/shared";
import type { MediaVariantName } from "../../api/src/core/mediaSanitizer.js";
import type {
  MediaObjectRecord,
  MediaObjectStatus,
  MuseumRecord,
  MuseumRepository,
  PrivateObjectStore,
  ShareLinkRecord,
  StoredPrivateObject,
} from "../../api/src/core/ports.js";

/**
 * Cloudflare Workers Free adapters:
 * - `D1MuseumRepository`: serverless SQLite persistence (5 GB free, 5M reads/day, 100k writes/day).
 * - `KvPrivateObjectStore`: private binary object storage accessible ONLY via Worker binding
 *   (zero public URL; 1 GB free, up to 25 MiB per object).
 */

interface MuseumRow {
  id: string;
  owner_token_hash: string;
  document_json: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

interface MediaRow {
  upload_id: string;
  museum_id: string;
  media_id: string;
  variant: string;
  object_key: string;
  status: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  sha256: string | null;
  exif_stripped: number;
  metadata_sanitized: number;
  created_at: string;
  expires_at_ms: number;
}

interface ShareRow {
  id: string;
  museum_id: string;
  share_token_hash: string;
  passcode_hash: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RateLimitRow {
  bucket_key: string;
  count: number;
  reset_at_ms: number;
}

function rowToMedia(row: MediaRow): MediaObjectRecord {
  return {
    uploadId: row.upload_id,
    museumId: row.museum_id,
    mediaId: row.media_id,
    variant: row.variant as MediaVariantName,
    objectKey: row.object_key,
    status: row.status as MediaObjectStatus,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    ...(row.width !== null ? { width: row.width } : {}),
    ...(row.height !== null ? { height: row.height } : {}),
    ...(row.sha256 !== null ? { sha256: row.sha256 } : {}),
    exifStripped: row.exif_stripped === 1,
    metadataSanitized: row.metadata_sanitized === 1,
    createdAt: row.created_at,
    expiresAtMs: row.expires_at_ms,
  };
}

function rowToShare(row: ShareRow): ShareLinkRecord {
  return {
    id: row.id,
    museumId: row.museum_id,
    shareTokenHash: row.share_token_hash,
    passcodeHash: row.passcode_hash,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class KvPrivateObjectStore implements PrivateObjectStore {
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await this.kv.put(key, copy.buffer, {
      metadata: { mimeType },
    });
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const res = await this.kv.getWithMetadata<{ mimeType?: string }>(key, {
      type: "arrayBuffer",
    });
    if (!res.value) return null;
    return {
      bytes: new Uint8Array(res.value),
      mimeType: res.metadata?.mimeType ?? "application/octet-stream",
    };
  }

  public async deleteObject(key: string): Promise<void> {
    await this.kv.delete(key);
  }

  public async deleteObjects(keys: string[]): Promise<void> {
    await Promise.all(keys.map((k) => this.kv.delete(k)));
  }
}

export class D1MuseumRepository implements MuseumRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  public async createMuseum(record: MuseumRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO museums (id, owner_token_hash, document_json, revision, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      )
      .bind(
        record.id,
        record.ownerTokenHash,
        JSON.stringify(record.document),
        record.revision,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  public async getMuseum(museumId: string): Promise<MuseumRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museums WHERE id = ?1`)
      .bind(museumId)
      .first<MuseumRow>();
    if (!row) return null;
    return {
      id: row.id,
      ownerTokenHash: row.owner_token_hash,
      document: JSON.parse(row.document_json) as Museum,
      revision: row.revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE museums SET document_json = ?2, revision = ?3, updated_at = ?4 WHERE id = ?1`,
      )
      .bind(
        record.id,
        JSON.stringify(record.document),
        record.revision,
        record.updatedAt,
      )
      .run();
  }

  public async deleteMuseumCascade(museumId: string): Promise<{ deletedObjectKeys: string[] }> {
    const rows = await this.db
      .prepare(`SELECT object_key FROM media_objects WHERE museum_id = ?1`)
      .bind(museumId)
      .all<{ object_key: string }>();
    const deletedObjectKeys = (rows.results ?? []).map((r) => r.object_key);

    await this.db.batch([
      this.db.prepare(`DELETE FROM media_objects WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM share_links WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM museums WHERE id = ?1`).bind(museumId),
    ]);

    return { deletedObjectKeys };
  }

  public async createMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO media_objects
          (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes,
           width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
      )
      .bind(
        record.uploadId,
        record.museumId,
        record.mediaId,
        record.variant,
        record.objectKey,
        record.status,
        record.mimeType,
        record.sizeBytes,
        record.width ?? null,
        record.height ?? null,
        record.sha256 ?? null,
        record.exifStripped ? 1 : 0,
        record.metadataSanitized ? 1 : 0,
        record.createdAt,
        record.expiresAtMs,
      )
      .run();
  }

  public async getMediaObjectByUploadId(uploadId: string): Promise<MediaObjectRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM media_objects WHERE upload_id = ?1`)
      .bind(uploadId)
      .first<MediaRow>();
    return row ? rowToMedia(row) : null;
  }

  public async getMediaObjectByKey(objectKey: string): Promise<MediaObjectRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM media_objects WHERE object_key = ?1`)
      .bind(objectKey)
      .first<MediaRow>();
    return row ? rowToMedia(row) : null;
  }

  public async listMediaObjectsForMuseum(museumId: string): Promise<MediaObjectRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM media_objects WHERE museum_id = ?1`)
      .bind(museumId)
      .all<MediaRow>();
    return (res.results ?? []).map(rowToMedia);
  }

  public async listMediaObjectsForMediaId(
    museumId: string,
    mediaId: string,
  ): Promise<MediaObjectRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM media_objects WHERE museum_id = ?1 AND media_id = ?2`)
      .bind(museumId, mediaId)
      .all<MediaRow>();
    return (res.results ?? []).map(rowToMedia);
  }

  public async updateMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE media_objects
         SET status = ?2, mime_type = ?3, size_bytes = ?4, width = ?5, height = ?6,
             sha256 = ?7, exif_stripped = ?8, metadata_sanitized = ?9
         WHERE upload_id = ?1`,
      )
      .bind(
        record.uploadId,
        record.status,
        record.mimeType,
        record.sizeBytes,
        record.width ?? null,
        record.height ?? null,
        record.sha256 ?? null,
        record.exifStripped ? 1 : 0,
        record.metadataSanitized ? 1 : 0,
      )
      .run();
  }

  public async deleteMediaObjectsByMediaId(museumId: string, mediaId: string): Promise<string[]> {
    const res = await this.db
      .prepare(`SELECT object_key FROM media_objects WHERE museum_id = ?1 AND media_id = ?2`)
      .bind(museumId, mediaId)
      .all<{ object_key: string }>();
    const keys = (res.results ?? []).map((r) => r.object_key);
    await this.db
      .prepare(`DELETE FROM media_objects WHERE museum_id = ?1 AND media_id = ?2`)
      .bind(museumId, mediaId)
      .run();
    return keys;
  }

  public async deleteMediaObjectsByUploadIds(uploadIds: string[]): Promise<void> {
    if (uploadIds.length === 0) return;
    // Chunk IN (...) clauses safely below SQLite parameter limits
    const CHUNK = 50;
    for (let i = 0; i < uploadIds.length; i += CHUNK) {
      const slice = uploadIds.slice(i, i + CHUNK);
      const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
      await this.db
        .prepare(`DELETE FROM media_objects WHERE upload_id IN (${placeholders})`)
        .bind(...slice)
        .run();
    }
  }

  public async deleteExpiredUnfinalizedUploads(
    nowMs: number,
    batchSize = 100,
  ): Promise<string[]> {
    const limit = Math.max(1, Math.min(200, Math.floor(batchSize)));
    const res = await this.db
      .prepare(
        `SELECT upload_id, object_key
         FROM media_objects
         WHERE status != 'ready' AND expires_at_ms <= ?1
         ORDER BY expires_at_ms ASC
         LIMIT ?2`,
      )
      .bind(nowMs, limit)
      .all<{ upload_id: string; object_key: string }>();

    const rows = res.results ?? [];
    if (rows.length === 0) return [];

    // Delete ONLY the exact rows whose object keys are returned for private KV deletion
    await this.deleteMediaObjectsByUploadIds(rows.map((r) => r.upload_id));
    return rows.map((r) => r.object_key);
  }

  public async upsertShareLink(record: ShareLinkRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO share_links
          (id, museum_id, share_token_hash, passcode_hash, expires_at, revoked_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(museum_id) DO UPDATE SET
          id = excluded.id,
          share_token_hash = excluded.share_token_hash,
          passcode_hash = excluded.passcode_hash,
          expires_at = excluded.expires_at,
          revoked_at = excluded.revoked_at,
          updated_at = excluded.updated_at`,
      )
      .bind(
        record.id,
        record.museumId,
        record.shareTokenHash,
        record.passcodeHash,
        record.expiresAt,
        record.revokedAt,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  public async getShareLinkByMuseumId(museumId: string): Promise<ShareLinkRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM share_links WHERE museum_id = ?1`)
      .bind(museumId)
      .first<ShareRow>();
    return row ? rowToShare(row) : null;
  }

  public async getShareLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM share_links WHERE share_token_hash = ?1`)
      .bind(tokenHash)
      .first<ShareRow>();
    return row ? rowToShare(row) : null;
  }

  public async revokeShareLink(museumId: string, revokedAt: string): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE share_links SET revoked_at = ?2, updated_at = ?2 WHERE museum_id = ?1`)
      .bind(museumId, revokedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  /**
   * Single-statement atomic rate limiter using SQLite UPSERT + RETURNING.
   * Eliminates SELECT-then-UPDATE races under concurrent requests:
   * - If the window expired (`reset_at_ms <= nowMs`), resets `count = 1` atomically.
   * - Otherwise increments `count` atomically up to `limit + 1`.
   * - Only calls receiving returned `count <= limit` are allowed.
   */
  public async consumeRateLimit(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
    const nextReset = nowMs + windowMs;
    const row = await this.db
      .prepare(
        `INSERT INTO rate_limits (bucket_key, count, reset_at_ms)
         VALUES (?1, 1, ?2)
         ON CONFLICT(bucket_key) DO UPDATE SET
           count = CASE
             WHEN rate_limits.reset_at_ms <= ?3 THEN 1
             WHEN rate_limits.count <= ?4 THEN rate_limits.count + 1
             ELSE rate_limits.count
           END,
           reset_at_ms = CASE
             WHEN rate_limits.reset_at_ms <= ?3 THEN ?2
             ELSE rate_limits.reset_at_ms
           END
         RETURNING count, reset_at_ms`,
      )
      .bind(bucketKey, nextReset, nowMs, limit)
      .first<{ count: number; reset_at_ms: number }>();

    const count = row?.count ?? limit + 1;
    const resetAtMs = row?.reset_at_ms ?? nextReset;
    const allowed = count <= limit;
    return {
      allowed,
      remaining: allowed ? Math.max(0, limit - count) : 0,
      retryAfterSec: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  }

  public async checkRateLimit(
    bucketKey: string,
    limit: number,
    nowMs: number,
  ): Promise<{ blocked: boolean; retryAfterSec: number }> {
    const row = await this.db
      .prepare(`SELECT * FROM rate_limits WHERE bucket_key = ?1`)
      .bind(bucketKey)
      .first<RateLimitRow>();
    if (!row || row.reset_at_ms <= nowMs) {
      return { blocked: false, retryAfterSec: 0 };
    }
    if (row.count >= limit) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at_ms - nowMs) / 1000)),
      };
    }
    return { blocked: false, retryAfterSec: 0 };
  }

  public async resetRateLimit(bucketKey: string): Promise<void> {
    await this.db.prepare(`DELETE FROM rate_limits WHERE bucket_key = ?1`).bind(bucketKey).run();
  }
}
