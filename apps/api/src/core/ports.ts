import type { Museum } from "@our-museum/shared";
import type { MediaVariantName } from "./mediaSanitizer.js";

/**
 * Storage, metadata repository, and rate-limiting ports for the Phase 5 API core.
 * Implemented cleanly by:
 * - Cloudflare D1 + Private Workers KV in `apps/api-edge` (live $0/no-card cloud deployment).
 * - In-memory / local adapters in `apps/api` (Fastify Node server & Vitest suites).
 */

export interface MuseumRecord {
  id: string;
  ownerTokenHash: string;
  document: Museum;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export type MediaObjectStatus = "pending" | "uploaded" | "ready";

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

export interface StoredPrivateObject {
  bytes: Uint8Array;
  mimeType: string;
}

export interface PrivateObjectStore {
  putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  getObject(key: string): Promise<StoredPrivateObject | null>;
  deleteObject(key: string): Promise<void>;
  deleteObjects(keys: string[]): Promise<void>;
}

export interface MuseumRepository {
  createMuseum(record: MuseumRecord): Promise<void>;
  getMuseum(museumId: string): Promise<MuseumRecord | null>;
  updateMuseum(record: MuseumRecord): Promise<void>;
  deleteMuseumCascade(museumId: string): Promise<{ deletedObjectKeys: string[] }>;

  createMediaObject(record: MediaObjectRecord): Promise<void>;
  getMediaObjectByUploadId(uploadId: string): Promise<MediaObjectRecord | null>;
  getMediaObjectByKey(objectKey: string): Promise<MediaObjectRecord | null>;
  listMediaObjectsForMuseum(museumId: string): Promise<MediaObjectRecord[]>;
  listMediaObjectsForMediaId(museumId: string, mediaId: string): Promise<MediaObjectRecord[]>;
  updateMediaObject(record: MediaObjectRecord): Promise<void>;
  deleteMediaObjectsByMediaId(museumId: string, mediaId: string): Promise<string[]>;
  deleteMediaObjectsByUploadIds(uploadIds: string[]): Promise<void>;
  deleteExpiredUnfinalizedUploads(nowMs: number, batchSize?: number): Promise<string[]>;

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

  public async deleteObjects(keys: string[]): Promise<void> {
    for (const k of keys) this.store.delete(k);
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

  public async createMuseum(record: MuseumRecord): Promise<void> {
    this.museums.set(record.id, structuredClone(record));
  }

  public async getMuseum(museumId: string): Promise<MuseumRecord | null> {
    const rec = this.museums.get(museumId);
    return rec ? structuredClone(rec) : null;
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    this.museums.set(record.id, structuredClone(record));
  }

  public async deleteMuseumCascade(museumId: string): Promise<{ deletedObjectKeys: string[] }> {
    const deletedObjectKeys: string[] = [];
    for (const [uploadId, m] of Array.from(this.mediaByUploadId.entries())) {
      if (m.museumId === museumId) {
        deletedObjectKeys.push(m.objectKey);
        this.mediaByUploadId.delete(uploadId);
      }
    }
    this.sharesByMuseumId.delete(museumId);
    this.museums.delete(museumId);
    return { deletedObjectKeys };
  }

  public async createMediaObject(record: MediaObjectRecord): Promise<void> {
    this.mediaByUploadId.set(record.uploadId, { ...record });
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

  public async updateMediaObject(record: MediaObjectRecord): Promise<void> {
    this.mediaByUploadId.set(record.uploadId, { ...record });
  }

  public async deleteMediaObjectsByMediaId(museumId: string, mediaId: string): Promise<string[]> {
    const keys: string[] = [];
    for (const [uploadId, m] of Array.from(this.mediaByUploadId.entries())) {
      if (m.museumId === museumId && m.mediaId === mediaId) {
        keys.push(m.objectKey);
        this.mediaByUploadId.delete(uploadId);
      }
    }
    return keys;
  }

  public async deleteMediaObjectsByUploadIds(uploadIds: string[]): Promise<void> {
    for (const id of uploadIds) {
      this.mediaByUploadId.delete(id);
    }
  }

  public async deleteExpiredUnfinalizedUploads(
    nowMs: number,
    batchSize = 100,
  ): Promise<string[]> {
    const expired: MediaObjectRecord[] = [];
    for (const m of this.mediaByUploadId.values()) {
      if (m.status !== "ready" && m.expiresAtMs <= nowMs) {
        expired.push(m);
      }
    }
    expired.sort((a, b) => a.expiresAtMs - b.expiresAtMs);
    const batch = expired.slice(0, Math.max(1, batchSize));
    const keys: string[] = [];
    for (const item of batch) {
      keys.push(item.objectKey);
      this.mediaByUploadId.delete(item.uploadId);
    }
    return keys;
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
