import type { Museum } from "@our-museum/shared";
import type { MediaVariantName } from "../../api/src/core/mediaSanitizer.js";
import type {
  MediaObjectRecord,
  MediaObjectStatus,
  MuseumRecord,
  MuseumRepository,
  ObjectDeletionBatchResult,
  ObjectDeletionReason,
  PendingObjectDeletionRecord,
  PrivateObjectStore,
  ShareLinkRecord,
  StoredPrivateObject,
} from "../../api/src/core/ports.js";

/**
 * Cloudflare Workers Free adapters:
 * - `D1MuseumRepository`: serverless SQLite persistence with atomic single-use upload claims,
 *   atomic UPSERT+RETURNING rate limits, and a durable `pending_object_deletions` outbox so
 *   KV deletion failures never leave orphaned private objects.
 * - `KvPrivateObjectStore`: private binary object storage accessible ONLY via Worker binding
 *   (zero public URL; 1 GB free, up to 25 MiB per object) with per-key settled deletion outcomes.
 */

interface MuseumRow {
  id: string;
  owner_token_hash: string;
  document_json: string;
  revision: number;
  created_at: string;
  updated_at: string;
  deleting_at: string | null;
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
  claim_expires_at_ms: number | null;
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

interface PendingDeletionRow {
  object_key: string;
  museum_id: string | null;
  media_id: string | null;
  reason: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

interface RateLimitRow {
  bucket_key: string;
  count: number;
  reset_at_ms: number;
}

function rowToMuseum(row: MuseumRow): MuseumRecord {
  return {
    id: row.id,
    ownerTokenHash: row.owner_token_hash,
    document: JSON.parse(row.document_json) as Museum,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletingAt: row.deleting_at ?? null,
  };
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
    claimExpiresAtMs: row.claim_expires_at_ms ?? null,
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

function rowToPendingDeletion(row: PendingDeletionRow): PendingObjectDeletionRecord {
  return {
    objectKey: row.object_key,
    museumId: row.museum_id,
    mediaId: row.media_id,
    reason: row.reason as ObjectDeletionReason,
    attempts: row.attempts,
    lastError: row.last_error,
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

  public async deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult> {
    if (keys.length === 0) return { deletedKeys: [], failed: [] };
    const settled = await Promise.allSettled(keys.map((k) => this.kv.delete(k)));
    const deletedKeys: string[] = [];
    const failed: Array<{ key: string; error: string }> = [];
    for (let i = 0; i < keys.length; i += 1) {
      const outcome = settled[i]!;
      const key = keys[i]!;
      if (outcome.status === "fulfilled") {
        deletedKeys.push(key);
      } else {
        const msg =
          outcome.reason instanceof Error
            ? outcome.reason.message
            : String(outcome.reason ?? "kv_delete_failed");
        failed.push({ key, error: msg.slice(0, 200) });
      }
    }
    return { deletedKeys, failed };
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
        `INSERT INTO museums (id, owner_token_hash, document_json, revision, created_at, updated_at, deleting_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL)`,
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
      .prepare(`SELECT * FROM museums WHERE id = ?1 AND deleting_at IS NULL`)
      .bind(museumId)
      .first<MuseumRow>();
    return row ? rowToMuseum(row) : null;
  }

  public async getMuseumIncludingDeleting(museumId: string): Promise<MuseumRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museums WHERE id = ?1`)
      .bind(museumId)
      .first<MuseumRow>();
    return row ? rowToMuseum(row) : null;
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE museums
         SET document_json = ?2, revision = ?3, updated_at = ?4
         WHERE id = ?1 AND deleting_at IS NULL`,
      )
      .bind(
        record.id,
        JSON.stringify(record.document),
        record.revision,
        record.updatedAt,
      )
      .run();
  }

  public async beginMuseumDeletionCascade(
    museumId: string,
    nowIso: string,
  ): Promise<{ queuedObjectKeys: string[] }> {
    const rows = await this.db
      .prepare(`SELECT object_key, media_id FROM media_objects WHERE museum_id = ?1`)
      .bind(museumId)
      .all<{ object_key: string; media_id: string }>();
    const mediaRows = rows.results ?? [];
    const queuedObjectKeys = mediaRows.map((r) => r.object_key);

    const stmts: D1PreparedStatement[] = [];
    for (const r of mediaRows) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, attempts, last_error, created_at, updated_at)
             VALUES (?1, ?2, ?3, 'delete_museum', 0, NULL, ?4, ?4)`,
          )
          .bind(r.object_key, museumId, r.media_id, nowIso),
      );
    }
    stmts.push(
      this.db.prepare(`DELETE FROM media_objects WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM share_links WHERE museum_id = ?1`).bind(museumId),
      this.db
        .prepare(
          `UPDATE museums
           SET deleting_at = COALESCE(deleting_at, ?2),
               document_json = '{}',
               updated_at = ?2
           WHERE id = ?1`,
        )
        .bind(museumId, nowIso),
    );

    await this.db.batch(stmts);
    return { queuedObjectKeys };
  }

  public async finalizeMuseumDeletion(museumId: string): Promise<void> {
    await this.db.prepare(`DELETE FROM museums WHERE id = ?1`).bind(museumId).run();
  }

  public async sweepFinalizedDeletingMuseums(): Promise<number> {
    const res = await this.db
      .prepare(
        `DELETE FROM museums
         WHERE deleting_at IS NOT NULL
           AND id NOT IN (
             SELECT DISTINCT museum_id
             FROM pending_object_deletions
             WHERE museum_id IS NOT NULL
           )`,
      )
      .run();
    return res.meta?.changes ?? 0;
  }

  public async createMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO media_objects
          (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes,
           width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms, claim_expires_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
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
        record.claimExpiresAtMs ?? null,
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
             sha256 = ?7, exif_stripped = ?8, metadata_sanitized = ?9, claim_expires_at_ms = ?10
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
        record.claimExpiresAtMs ?? null,
      )
      .run();
  }

  /**
   * Single-statement atomic conditional UPDATE claiming a `pending` upload (or an expired
   * `uploading` lease) before reading any request body bytes.
   */
  public async claimPendingUpload(
    uploadId: string,
    museumId: string,
    objectKey: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<MediaObjectRecord | null> {
    const claimExpiresAtMs = nowMs + leaseMs;
    const row = await this.db
      .prepare(
        `UPDATE media_objects
         SET status = 'uploading',
             claim_expires_at_ms = ?5
         WHERE upload_id = ?1
           AND museum_id = ?2
           AND object_key = ?3
           AND expires_at_ms > ?4
           AND (
             status = 'pending'
             OR (status = 'uploading' AND claim_expires_at_ms IS NOT NULL AND claim_expires_at_ms <= ?4)
           )
         RETURNING *`,
      )
      .bind(uploadId, museumId, objectKey, nowMs, claimExpiresAtMs)
      .first<MediaRow>();
    return row ? rowToMedia(row) : null;
  }

  public async releaseUploadClaim(uploadId: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE media_objects
         SET status = 'pending', claim_expires_at_ms = NULL
         WHERE upload_id = ?1 AND status = 'uploading'`,
      )
      .bind(uploadId)
      .run();
  }

  public async completeClaimedUpload(record: MediaObjectRecord): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE media_objects
         SET status = 'uploaded',
             mime_type = ?2,
             size_bytes = ?3,
             width = ?4,
             height = ?5,
             sha256 = ?6,
             exif_stripped = ?7,
             metadata_sanitized = ?8,
             claim_expires_at_ms = NULL
         WHERE upload_id = ?1 AND status = 'uploading'`,
      )
      .bind(
        record.uploadId,
        record.mimeType,
        record.sizeBytes,
        record.width ?? null,
        record.height ?? null,
        record.sha256 ?? null,
        record.exifStripped ? 1 : 0,
        record.metadataSanitized ? 1 : 0,
      )
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async enqueueMediaDeletionByMediaId(
    museumId: string,
    mediaId: string,
    nowIso: string,
  ): Promise<string[]> {
    const res = await this.db
      .prepare(
        `SELECT upload_id, object_key
         FROM media_objects
         WHERE museum_id = ?1 AND media_id = ?2`,
      )
      .bind(museumId, mediaId)
      .all<{ upload_id: string; object_key: string }>();
    const rows = res.results ?? [];
    if (rows.length === 0) return [];
    return this.enqueueMediaDeletionByUploadIds(
      rows.map((r) => ({
        uploadId: r.upload_id,
        objectKey: r.object_key,
        museumId,
        mediaId,
      })),
      "delete_media",
      nowIso,
    );
  }

  public async enqueueMediaDeletionByUploadIds(
    items: Array<{ uploadId: string; objectKey: string; museumId: string; mediaId: string }>,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): Promise<string[]> {
    if (items.length === 0) return [];
    const CHUNK = 50;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const stmts: D1PreparedStatement[] = slice.map((item) =>
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, attempts, last_error, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?5)`,
          )
          .bind(item.objectKey, item.museumId, item.mediaId, reason, nowIso),
      );
      const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
      stmts.push(
        this.db
          .prepare(`DELETE FROM media_objects WHERE upload_id IN (${placeholders})`)
          .bind(...slice.map((s) => s.uploadId)),
      );
      await this.db.batch(stmts);
    }
    return items.map((i) => i.objectKey);
  }

  public async enqueueExpiredUnfinalizedUploads(
    nowMs: number,
    nowIso: string,
    batchSize = 100,
  ): Promise<string[]> {
    const limit = Math.max(1, Math.min(200, Math.floor(batchSize)));
    const res = await this.db
      .prepare(
        `SELECT upload_id, object_key, museum_id, media_id
         FROM media_objects
         WHERE status != 'ready' AND expires_at_ms <= ?1
         ORDER BY expires_at_ms ASC
         LIMIT ?2`,
      )
      .bind(nowMs, limit)
      .all<{ upload_id: string; object_key: string; museum_id: string; media_id: string }>();

    const rows = res.results ?? [];
    if (rows.length === 0) return [];

    // Atomically move ONLY this exact batch from `media_objects` into `pending_object_deletions`
    return this.enqueueMediaDeletionByUploadIds(
      rows.map((r) => ({
        uploadId: r.upload_id,
        objectKey: r.object_key,
        museumId: r.museum_id,
        mediaId: r.media_id,
      })),
      "expired_upload",
      nowIso,
    );
  }

  public async enqueuePendingObjectDeletions(
    items: Array<{
      objectKey: string;
      museumId: string | null;
      mediaId: string | null;
      reason: ObjectDeletionReason;
    }>,
    nowIso: string,
  ): Promise<void> {
    if (items.length === 0) return;
    const stmts = items.map((item) =>
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, attempts, last_error, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?5)`,
        )
        .bind(item.objectKey, item.museumId, item.mediaId, item.reason, nowIso),
    );
    await this.db.batch(stmts);
  }

  public async listPendingObjectDeletions(
    options: { museumId?: string; mediaId?: string; limit?: number } = {},
  ): Promise<PendingObjectDeletionRecord[]> {
    const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 100)));
    if (options.museumId !== undefined && options.mediaId !== undefined) {
      const res = await this.db
        .prepare(
          `SELECT * FROM pending_object_deletions
           WHERE museum_id = ?1 AND media_id = ?2
           ORDER BY attempts ASC, created_at ASC
           LIMIT ?3`,
        )
        .bind(options.museumId, options.mediaId, limit)
        .all<PendingDeletionRow>();
      return (res.results ?? []).map(rowToPendingDeletion);
    }
    if (options.museumId !== undefined) {
      const res = await this.db
        .prepare(
          `SELECT * FROM pending_object_deletions
           WHERE museum_id = ?1
           ORDER BY attempts ASC, created_at ASC
           LIMIT ?2`,
        )
        .bind(options.museumId, limit)
        .all<PendingDeletionRow>();
      return (res.results ?? []).map(rowToPendingDeletion);
    }
    const res = await this.db
      .prepare(
        `SELECT * FROM pending_object_deletions
         ORDER BY attempts ASC, created_at ASC
         LIMIT ?1`,
      )
      .bind(limit)
      .all<PendingDeletionRow>();
    return (res.results ?? []).map(rowToPendingDeletion);
  }

  public async markObjectDeletionsCompleted(objectKeys: string[]): Promise<void> {
    if (objectKeys.length === 0) return;
    const CHUNK = 50;
    for (let i = 0; i < objectKeys.length; i += CHUNK) {
      const slice = objectKeys.slice(i, i + CHUNK);
      const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
      await this.db
        .prepare(`DELETE FROM pending_object_deletions WHERE object_key IN (${placeholders})`)
        .bind(...slice)
        .run();
    }
  }

  public async recordObjectDeletionFailures(
    failures: Array<{ key: string; error: string }>,
    nowIso: string,
  ): Promise<void> {
    if (failures.length === 0) return;
    const stmts = failures.map((f) =>
      this.db
        .prepare(
          `UPDATE pending_object_deletions
           SET attempts = attempts + 1,
               last_error = ?2,
               updated_at = ?3
           WHERE object_key = ?1`,
        )
        .bind(f.key, f.error.slice(0, 200), nowIso),
    );
    await this.db.batch(stmts);
  }

  public async countPendingObjectDeletions(museumId?: string): Promise<number> {
    if (museumId !== undefined) {
      const row = await this.db
        .prepare(`SELECT COUNT(*) as c FROM pending_object_deletions WHERE museum_id = ?1`)
        .bind(museumId)
        .first<{ c: number }>();
      return Number(row?.c ?? 0);
    }
    const row = await this.db
      .prepare(`SELECT COUNT(*) as c FROM pending_object_deletions`)
      .first<{ c: number }>();
    return Number(row?.c ?? 0);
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
