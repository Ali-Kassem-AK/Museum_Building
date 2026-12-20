import type { MediaVariantName, Museum } from "@our-museum/shared";

/**
 * Storage, metadata repository, deletion-outbox, chunked-video, and rate-limiting ports
 * for the Phase 5 API core.
 */

export interface MuseumRecord {
  id: string;
  ownerTokenHash: string;
  document: Museum;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletingAt?: string | null;
}

export type MediaObjectStatus = "pending" | "uploading" | "uploaded" | "ready";

export interface MediaObjectRecord {
  uploadId: string;
  museumId: string;
  mediaId: string;
  variant: MediaVariantName;
  objectKey: string;
  status: MediaObjectStatus;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  sha256?: string;
  exifStripped: boolean;
  metadataSanitized: boolean;
  createdAt: string;
  expiresAtMs: number;
  claimExpiresAtMs?: number | null;
  /** Unique fencing token for the currently active upload attempt (null when not `uploading`). */
  claimId?: string | null;
  /** Per-attempt private KV key written before atomic completion so stale attempts can never overwrite winners. */
  stagingObjectKey?: string | null;
  /** Zero-based chunk index (0 for single-object uploads; 0..totalChunks-1 for chunked videos). */
  chunkIndex?: number;
  /** Total number of chunks for this logical media variant (1 for single-object uploads). */
  totalChunks?: number;
  /** Total logical file size across all chunks (optional for single-object uploads). */
  totalSizeBytes?: number | null;
}

export interface ShareLinkRecord {
  id: string;
  museumId: string;
  shareTokenHash: string;
  passcodeHash: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ObjectDeletionReason =
  | "expired_upload"
  | "obsolete_media"
  | "delete_media"
  | "delete_museum"
  | "upload_claim_lost"
  | "superseded_staging";

export interface PendingObjectDeletionRecord {
  objectKey: string;
  museumId: string | null;
  mediaId: string | null;
  reason: ObjectDeletionReason;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredPrivateObject {
  bytes: Uint8Array;
  mimeType: string;
}

export interface ObjectDeletionBatchResult {
  deletedKeys: string[];
  failed: Array<{ key: string; error: string }>;
}

export interface PrivateObjectStore {
  putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  getObject(key: string): Promise<StoredPrivateObject | null>;
  deleteObject(key: string): Promise<void>;
  deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult>;
}

export interface MuseumRepository {
  createMuseum(record: MuseumRecord): Promise<void>;
  /** Returns active (non-deleting) museum record, or null. */
  getMuseum(museumId: string): Promise<MuseumRecord | null>;
  /** Returns museum record including a deleting tombstone (used strictly by owner DELETE retry). */
  getMuseumIncludingDeleting(museumId: string): Promise<MuseumRecord | null>;
  updateMuseum(record: MuseumRecord): Promise<void>;
  /**
   * Optimistic-concurrency CAS update: updates the museum ONLY when the current stored
   * `revision` equals `expectedRevision` and `deleting_at IS NULL`. Returns `true` iff applied.
   */
  updateMuseumIfRevisionMatches(
    expectedRevision: number,
    record: MuseumRecord,
  ): Promise<boolean>;
  /**
   * Atomically transitions a museum into deletion inside ONE database transaction (zero pre-SELECT race):
   * enqueues every `media_objects.object_key` and `staging_object_key` into `pending_object_deletions`,
   * deletes `media_objects` & `share_links`, and marks `museums.deleting_at` (wiping document content).
   */
  beginMuseumDeletionCascade(museumId: string, nowIso: string): Promise<void>;
  /** Removes the museum tombstone once all its pending KV deletions have succeeded. */
  finalizeMuseumDeletion(museumId: string): Promise<void>;
  /** Sweeps any deleting museum tombstones that have zero remaining pending object deletions. */
  sweepFinalizedDeletingMuseums(): Promise<number>;

  /**
   * Atomically creates a media_objects row ONLY if the target museum exists and `deleting_at IS NULL`.
   * Returns `true` if inserted, `false` if the museum is missing or deleting.
   */
  createMediaObjectIfMuseumActive(record: MediaObjectRecord): Promise<boolean>;
  /** Direct insert helper (retained for unit tests / setup). */
  createMediaObject(record: MediaObjectRecord): Promise<void>;
  getMediaObjectByUploadId(uploadId: string): Promise<MediaObjectRecord | null>;
  getMediaObjectByKey(objectKey: string): Promise<MediaObjectRecord | null>;
  listMediaObjectsForMuseum(museumId: string): Promise<MediaObjectRecord[]>;
  listMediaObjectsForMediaId(museumId: string, mediaId: string): Promise<MediaObjectRecord[]>;
  /** Returns active stored + non-expired pending byte total for per-museum quota enforcement. */
  sumActiveMuseumMediaBytes(museumId: string, nowMs: number): Promise<number>;
  updateMediaObject(record: MediaObjectRecord): Promise<void>;

  /**
   * Atomically claims a `pending` upload (or reclaims an expired `uploading` lease) with a unique
   * `claimId` and per-attempt `stagingObjectKey`. If an expired lease had a previous staging key,
   * atomically queues that abandoned staging key into `pending_object_deletions`.
   */
  claimPendingUpload(
    uploadId: string,
    museumId: string,
    objectKey: string,
    nowMs: number,
    leaseMs: number,
    claimId: string,
    stagingObjectKey: string,
    nowIso: string,
  ): Promise<MediaObjectRecord | null>;
  /** Renews an active upload lease strictly if `status = 'uploading' AND claim_id = claimId`. */
  renewUploadClaim(
    uploadId: string,
    claimId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<boolean>;
  /** Releases an active upload claim strictly if `status = 'uploading' AND claim_id = claimId`. */
  releaseUploadClaim(uploadId: string, claimId: string): Promise<boolean>;
  /**
   * Atomically commits `uploading -> uploaded` and promotes `finalObjectKey` strictly if
   * `status = 'uploading' AND claim_id = claimId`. Returns `true` iff this attempt won.
   */
  completeClaimedUpload(
    record: MediaObjectRecord,
    claimId: string,
    finalObjectKey: string,
  ): Promise<boolean>;

  /** Atomically moves all `media_objects` for `(museumId, mediaId)` into `pending_object_deletions` (zero pre-SELECT race). */
  enqueueMediaDeletionByMediaId(
    museumId: string,
    mediaId: string,
    nowIso: string,
  ): Promise<void>;
  /** Atomically moves exact `uploadIds` into `pending_object_deletions`. */
  enqueueMediaDeletionByUploadIds(
    items: Array<{ uploadId: string; objectKey: string; museumId: string; mediaId: string }>,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): Promise<string[]>;
  /** Atomically moves up to `batchSize` expired unfinalized uploads into `pending_object_deletions` (zero pre-SELECT race). */
  enqueueExpiredUnfinalizedUploads(
    nowMs: number,
    nowIso: string,
    batchSize?: number,
  ): Promise<number>;

  enqueuePendingObjectDeletions(
    items: Array<{
      objectKey: string;
      museumId: string | null;
      mediaId: string | null;
      reason: ObjectDeletionReason;
    }>,
    nowIso: string,
  ): Promise<void>;
  listPendingObjectDeletions(options?: {
    museumId?: string;
    mediaId?: string;
    limit?: number;
  }): Promise<PendingObjectDeletionRecord[]>;
  markObjectDeletionsCompleted(objectKeys: string[]): Promise<void>;
  recordObjectDeletionFailures(
    failures: Array<{ key: string; error: string }>,
    nowIso: string,
  ): Promise<void>;
  countPendingObjectDeletions(museumId?: string, mediaId?: string): Promise<number>;

  upsertShareLink(record: ShareLinkRecord): Promise<void>;
  getShareLinkByMuseumId(museumId: string): Promise<ShareLinkRecord | null>;
  getShareLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null>;
  revokeShareLink(museumId: string, revokedAt: string): Promise<boolean>;

  consumeRateLimit(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }>;
  checkRateLimit(
    bucketKey: string,
    limit: number,
    nowMs: number,
  ): Promise<{ blocked: boolean; retryAfterSec: number }>;
  resetRateLimit(bucketKey: string): Promise<void>;
}

/**
 * In-memory private object store (strictly non-public, used by tests and local Node Fastify dev).
 */
export class MemoryPrivateObjectStore implements PrivateObjectStore {
  private readonly store = new Map<string, StoredPrivateObject>();

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    this.store.set(key, { bytes: new Uint8Array(bytes), mimeType });
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const found = this.store.get(key);
    if (!found) return null;
    return { bytes: new Uint8Array(found.bytes), mimeType: found.mimeType };
  }

  public async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }

  public async deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult> {
    const deletedKeys: string[] = [];
    const failed: Array<{ key: string; error: string }> = [];
    for (const k of keys) {
      try {
        await this.deleteObject(k);
        deletedKeys.push(k);
      } catch (err) {
        failed.push({ key: k, error: err instanceof Error ? err.message : "delete_failed" });
      }
    }
    return { deletedKeys, failed };
  }

  public listKeys(): string[] {
    return Array.from(this.store.keys());
  }
}

/**
 * In-memory transactional repository for unit/integration tests and local Node Fastify runs.
 */
export class MemoryMuseumRepository implements MuseumRepository {
  private readonly museums = new Map<string, MuseumRecord>();
  private readonly mediaByUploadId = new Map<string, MediaObjectRecord>();
  private readonly sharesByMuseumId = new Map<string, ShareLinkRecord>();
  private readonly rateLimits = new Map<string, { count: number; resetAtMs: number }>();
  private readonly pendingDeletions = new Map<string, PendingObjectDeletionRecord>();

  private enqueueKeyInternal(
    objectKey: string,
    museumId: string | null,
    mediaId: string | null,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): void {
    if (!this.pendingDeletions.has(objectKey)) {
      this.pendingDeletions.set(objectKey, {
        objectKey,
        museumId,
        mediaId,
        reason,
        attempts: 0,
        lastError: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  public async createMuseum(record: MuseumRecord): Promise<void> {
    this.museums.set(record.id, structuredClone({ ...record, deletingAt: record.deletingAt ?? null }));
  }

  public async getMuseum(museumId: string): Promise<MuseumRecord | null> {
    const rec = this.museums.get(museumId);
    if (!rec || rec.deletingAt) return null;
    return structuredClone(rec);
  }

  public async getMuseumIncludingDeleting(museumId: string): Promise<MuseumRecord | null> {
    const rec = this.museums.get(museumId);
    return rec ? structuredClone(rec) : null;
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    const existing = this.museums.get(record.id);
    if (!existing || existing.deletingAt) return;
    this.museums.set(record.id, structuredClone({ ...record, deletingAt: null }));
  }

  public async updateMuseumIfRevisionMatches(
    expectedRevision: number,
    record: MuseumRecord,
  ): Promise<boolean> {
    const existing = this.museums.get(record.id);
    if (!existing || existing.deletingAt || existing.revision !== expectedRevision) {
      return false;
    }
    this.museums.set(record.id, structuredClone({ ...record, deletingAt: null }));
    return true;
  }

  public async beginMuseumDeletionCascade(museumId: string, nowIso: string): Promise<void> {
    for (const [uploadId, m] of Array.from(this.mediaByUploadId.entries())) {
      if (m.museumId === museumId) {
        this.enqueueKeyInternal(m.objectKey, museumId, m.mediaId, "delete_museum", nowIso);
        if (m.stagingObjectKey && m.stagingObjectKey !== m.objectKey) {
          this.enqueueKeyInternal(m.stagingObjectKey, museumId, m.mediaId, "delete_museum", nowIso);
        }
        this.mediaByUploadId.delete(uploadId);
      }
    }
    this.sharesByMuseumId.delete(museumId);
    const existing = this.museums.get(museumId);
    if (existing) {
      this.museums.set(museumId, {
        ...existing,
        deletingAt: existing.deletingAt ?? nowIso,
        updatedAt: nowIso,
      });
    }
  }

  public async finalizeMuseumDeletion(museumId: string): Promise<void> {
    this.museums.delete(museumId);
  }

  public async sweepFinalizedDeletingMuseums(): Promise<number> {
    const activePendingMuseums = new Set<string>();
    for (const p of this.pendingDeletions.values()) {
      if (p.museumId) activePendingMuseums.add(p.museumId);
    }
    let swept = 0;
    for (const [id, rec] of Array.from(this.museums.entries())) {
      if (rec.deletingAt && !activePendingMuseums.has(id)) {
        this.museums.delete(id);
        swept += 1;
      }
    }
    return swept;
  }

  public async createMediaObjectIfMuseumActive(record: MediaObjectRecord): Promise<boolean> {
    const museum = this.museums.get(record.museumId);
    if (!museum || museum.deletingAt) return false;
    await this.createMediaObject(record);
    return true;
  }

  public async createMediaObject(record: MediaObjectRecord): Promise<void> {
    this.mediaByUploadId.set(record.uploadId, {
      ...record,
      claimExpiresAtMs: record.claimExpiresAtMs ?? null,
      claimId: record.claimId ?? null,
      stagingObjectKey: record.stagingObjectKey ?? null,
      chunkIndex: record.chunkIndex ?? 0,
      totalChunks: record.totalChunks ?? 1,
      totalSizeBytes: record.totalSizeBytes ?? null,
    });
  }

  public async getMediaObjectByUploadId(uploadId: string): Promise<MediaObjectRecord | null> {
    const m = this.mediaByUploadId.get(uploadId);
    return m ? { ...m } : null;
  }

  public async getMediaObjectByKey(objectKey: string): Promise<MediaObjectRecord | null> {
    for (const m of this.mediaByUploadId.values()) {
      if (m.objectKey === objectKey) return { ...m };
    }
    return null;
  }

  public async listMediaObjectsForMuseum(museumId: string): Promise<MediaObjectRecord[]> {
    const out: MediaObjectRecord[] = [];
    for (const m of this.mediaByUploadId.values()) {
      if (m.museumId === museumId) out.push({ ...m });
    }
    return out;
  }

  public async listMediaObjectsForMediaId(
    museumId: string,
    mediaId: string,
  ): Promise<MediaObjectRecord[]> {
    const out: MediaObjectRecord[] = [];
    for (const m of this.mediaByUploadId.values()) {
      if (m.museumId === museumId && m.mediaId === mediaId) out.push({ ...m });
    }
    return out;
  }

  public async sumActiveMuseumMediaBytes(museumId: string, nowMs: number): Promise<number> {
    let total = 0;
    for (const m of this.mediaByUploadId.values()) {
      if (m.museumId !== museumId) continue;
      if (m.status === "ready" || m.expiresAtMs > nowMs) {
        total += m.sizeBytes;
      }
    }
    return total;
  }

  public async updateMediaObject(record: MediaObjectRecord): Promise<void> {
    this.mediaByUploadId.set(record.uploadId, { ...record });
  }

  public async claimPendingUpload(
    uploadId: string,
    museumId: string,
    objectKey: string,
    nowMs: number,
    leaseMs: number,
    claimId: string,
    stagingObjectKey: string,
    nowIso: string,
  ): Promise<MediaObjectRecord | null> {
    const rec = this.mediaByUploadId.get(uploadId);
    if (!rec || rec.museumId !== museumId || rec.objectKey !== objectKey) return null;
    if (rec.expiresAtMs <= nowMs) return null;
    const canClaim =
      rec.status === "pending" ||
      (rec.status === "uploading" &&
        typeof rec.claimExpiresAtMs === "number" &&
        rec.claimExpiresAtMs <= nowMs);
    if (!canClaim) return null;

    if (rec.status === "uploading" && rec.stagingObjectKey) {
      this.enqueueKeyInternal(
        rec.stagingObjectKey,
        rec.museumId,
        rec.mediaId,
        "superseded_staging",
        nowIso,
      );
    }

    const claimed: MediaObjectRecord = {
      ...rec,
      status: "uploading",
      claimId,
      claimExpiresAtMs: nowMs + leaseMs,
      stagingObjectKey,
    };
    this.mediaByUploadId.set(uploadId, claimed);
    return { ...claimed };
  }

  public async renewUploadClaim(
    uploadId: string,
    claimId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<boolean> {
    const rec = this.mediaByUploadId.get(uploadId);
    if (!rec || rec.status !== "uploading" || rec.claimId !== claimId) return false;
    this.mediaByUploadId.set(uploadId, {
      ...rec,
      claimExpiresAtMs: nowMs + leaseMs,
    });
    return true;
  }

  public async releaseUploadClaim(uploadId: string, claimId: string): Promise<boolean> {
    const rec = this.mediaByUploadId.get(uploadId);
    if (!rec || rec.status !== "uploading" || rec.claimId !== claimId) return false;
    this.mediaByUploadId.set(uploadId, {
      ...rec,
      status: "pending",
      claimId: null,
      claimExpiresAtMs: null,
      stagingObjectKey: null,
    });
    return true;
  }

  public async completeClaimedUpload(
    record: MediaObjectRecord,
    claimId: string,
    finalObjectKey: string,
  ): Promise<boolean> {
    const rec = this.mediaByUploadId.get(record.uploadId);
    if (!rec || rec.status !== "uploading" || rec.claimId !== claimId) return false;
    this.mediaByUploadId.set(record.uploadId, {
      ...record,
      objectKey: finalObjectKey,
      status: "uploaded",
      claimId: null,
      claimExpiresAtMs: null,
      stagingObjectKey: null,
    });
    return true;
  }

  public async enqueueMediaDeletionByMediaId(
    museumId: string,
    mediaId: string,
    nowIso: string,
  ): Promise<void> {
    for (const [uploadId, m] of Array.from(this.mediaByUploadId.entries())) {
      if (m.museumId === museumId && m.mediaId === mediaId) {
        this.enqueueKeyInternal(m.objectKey, museumId, mediaId, "delete_media", nowIso);
        if (m.stagingObjectKey && m.stagingObjectKey !== m.objectKey) {
          this.enqueueKeyInternal(m.stagingObjectKey, museumId, mediaId, "delete_media", nowIso);
        }
        this.mediaByUploadId.delete(uploadId);
      }
    }
  }

  public async enqueueMediaDeletionByUploadIds(
    items: Array<{ uploadId: string; objectKey: string; museumId: string; mediaId: string }>,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): Promise<string[]> {
    const keys: string[] = [];
    for (const item of items) {
      const existing = this.mediaByUploadId.get(item.uploadId);
      this.enqueueKeyInternal(item.objectKey, item.museumId, item.mediaId, reason, nowIso);
      if (existing?.stagingObjectKey && existing.stagingObjectKey !== item.objectKey) {
        this.enqueueKeyInternal(
          existing.stagingObjectKey,
          item.museumId,
          item.mediaId,
          reason,
          nowIso,
        );
      }
      this.mediaByUploadId.delete(item.uploadId);
      keys.push(item.objectKey);
    }
    return keys;
  }

  public async enqueueExpiredUnfinalizedUploads(
    nowMs: number,
    nowIso: string,
    batchSize = 100,
  ): Promise<number> {
    const expired: MediaObjectRecord[] = [];
    for (const m of this.mediaByUploadId.values()) {
      if (m.status !== "ready" && m.expiresAtMs <= nowMs) {
        expired.push(m);
      }
    }
    expired.sort((a, b) => a.expiresAtMs - b.expiresAtMs || a.uploadId.localeCompare(b.uploadId));
    const batch = expired.slice(0, Math.max(1, batchSize));
    for (const b of batch) {
      this.enqueueKeyInternal(b.objectKey, b.museumId, b.mediaId, "expired_upload", nowIso);
      if (b.stagingObjectKey && b.stagingObjectKey !== b.objectKey) {
        this.enqueueKeyInternal(
          b.stagingObjectKey,
          b.museumId,
          b.mediaId,
          "expired_upload",
          nowIso,
        );
      }
      this.mediaByUploadId.delete(b.uploadId);
    }
    return batch.length;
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
    for (const item of items) {
      this.enqueueKeyInternal(item.objectKey, item.museumId, item.mediaId, item.reason, nowIso);
    }
  }

  public async listPendingObjectDeletions(
    options: { museumId?: string; mediaId?: string; limit?: number } = {},
  ): Promise<PendingObjectDeletionRecord[]> {
    let list = Array.from(this.pendingDeletions.values());
    if (options.museumId !== undefined) {
      list = list.filter((p) => p.museumId === options.museumId);
    }
    if (options.mediaId !== undefined) {
      list = list.filter((p) => p.mediaId === options.mediaId);
    }
    list.sort((a, b) => a.attempts - b.attempts || a.createdAt.localeCompare(b.createdAt));
    if (options.limit !== undefined) {
      list = list.slice(0, Math.max(1, options.limit));
    }
    return list.map((p) => ({ ...p }));
  }

  public async markObjectDeletionsCompleted(objectKeys: string[]): Promise<void> {
    for (const k of objectKeys) {
      this.pendingDeletions.delete(k);
    }
  }

  public async recordObjectDeletionFailures(
    failures: Array<{ key: string; error: string }>,
    nowIso: string,
  ): Promise<void> {
    for (const f of failures) {
      const existing = this.pendingDeletions.get(f.key);
      if (existing) {
        this.pendingDeletions.set(f.key, {
          ...existing,
          attempts: existing.attempts + 1,
          lastError: f.error.slice(0, 200),
          updatedAt: nowIso,
        });
      }
    }
  }

  public async countPendingObjectDeletions(museumId?: string, mediaId?: string): Promise<number> {
    let count = 0;
    for (const p of this.pendingDeletions.values()) {
      if (museumId !== undefined && p.museumId !== museumId) continue;
      if (mediaId !== undefined && p.mediaId !== mediaId) continue;
      count += 1;
    }
    return count;
  }

  public async upsertShareLink(record: ShareLinkRecord): Promise<void> {
    this.sharesByMuseumId.set(record.museumId, { ...record });
  }

  public async getShareLinkByMuseumId(museumId: string): Promise<ShareLinkRecord | null> {
    const s = this.sharesByMuseumId.get(museumId);
    return s ? { ...s } : null;
  }

  public async getShareLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null> {
    for (const s of this.sharesByMuseumId.values()) {
      if (s.shareTokenHash === tokenHash) return { ...s };
    }
    return null;
  }

  public async revokeShareLink(museumId: string, revokedAt: string): Promise<boolean> {
    const existing = this.sharesByMuseumId.get(museumId);
    if (!existing) return false;
    existing.revokedAt = revokedAt;
    existing.updatedAt = revokedAt;
    return true;
  }

  public async consumeRateLimit(
    bucketKey: string,
    limit: number,
    windowMs: number,
    nowMs: number,
  ): Promise<{ allowed: boolean; remaining: number; retryAfterSec: number }> {
    const current = this.rateLimits.get(bucketKey);
    if (!current || current.resetAtMs <= nowMs) {
      this.rateLimits.set(bucketKey, { count: 1, resetAtMs: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }
    if (current.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000)),
      };
    }
    current.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - current.count),
      retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000)),
    };
  }

  public async checkRateLimit(
    bucketKey: string,
    limit: number,
    nowMs: number,
  ): Promise<{ blocked: boolean; retryAfterSec: number }> {
    const current = this.rateLimits.get(bucketKey);
    if (!current || current.resetAtMs <= nowMs) {
      return { blocked: false, retryAfterSec: 0 };
    }
    if (current.count >= limit) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAtMs - nowMs) / 1000)),
      };
    }
    return { blocked: false, retryAfterSec: 0 };
  }

  public async resetRateLimit(bucketKey: string): Promise<void> {
    this.rateLimits.delete(bucketKey);
  }
}
