import type { MediaVariantName, Museum, MusicMimeType, StorageBackendKind } from "@our-museum/shared";

/**
 * Storage, metadata repository, atomic shared-budget reservations, deletion-outbox,
 * resumable multipart/chunked media, reconciliation, and rate-limiting ports.
 */

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionContext {
  sessionId: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
  user: AuthenticatedUser;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface UserAccountLinkRecord {
  id: string;
  providerId: string;
  accountId: string;
  userId: string;
  createdAt: string;
}

export interface MuseumRecord {
  id: string;
  ownerId: string;
  title: string;
  coverMediaKey: string | null;
  document: Museum;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletingAt?: string | null;
}

export interface OwnedMuseumSummary {
  id: string;
  title: string;
  updatedAt: string;
  coverMediaKey: string | null;
  themeId: string;
}

export interface SharedMuseumSummary {
  id: string;
  title: string;
  updatedAt: string;
  coverMediaKey: string | null;
  themeId: string;
  ownerId: string;
  ownerName: string;
}

export interface MuseumInvitationRecord {
  id: string;
  museumId: string;
  createdByUserId: string;
  label: string;
  tokenHash: string;
  expiresAt: string;
  acceptedByUserId: string | null;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
  acceptedUserName?: string | null;
  acceptedUserEmail?: string | null;
}

export interface MuseumMembershipRecord {
  id: string;
  museumId: string;
  userId: string;
  role: "viewer";
  invitationId: string | null;
  createdAt: string;
  userName?: string | null;
  userEmail?: string | null;
  userImage?: string | null;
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
  /** Per-attempt private storage key written before atomic completion so stale attempts can never overwrite winners. */
  stagingObjectKey?: string | null;
  /** Zero-based chunk/part index (0 for single-object uploads; 0..totalChunks-1 for multipart/chunked videos). */
  chunkIndex?: number;
  /** Total number of chunks/parts for this logical media variant (1 for single-object uploads). */
  totalChunks?: number;
  /** Total logical file size across all chunks (optional for single-object uploads). */
  totalSizeBytes?: number | null;
  /** Native R2/S3 multipart upload ID when backed by multipart transfers. */
  r2UploadId?: string | null;
  /** Part ETag returned by R2/S3 `uploadPart()` for multipart completion. */
  partEtag?: string | null;
  /** Authoritative storage provider holding this object (`kv`, `hf-bucket`, `r2`, `memory`). */
  storageProvider?: StorageBackendKind;
}

export interface ShareLinkRecord {
  id: string;
  museumId: string;
  createdByUserId: string;
  shareTokenHash: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MuseumSongRecord {
  id: string;
  museumId: string;
  mediaId: string;
  title: string;
  artist: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: MusicMimeType;
  sha256: string;
  hasCover: boolean;
  audioObjectKey: string;
  coverObjectKey: string | null;
  position: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MuseumMusicSettingsRecord {
  museumId: string;
  startOnEnter: boolean;
  allowVisitorControl: boolean;
  firstSongId: string | null;
  defaultVisitorVolume: number;
  revision: number;
  updatedAt: string;
}

export type ObjectDeletionReason =
  | "expired_upload"
  | "obsolete_media"
  | "delete_media"
  | "delete_museum"
  | "delete_account"
  | "upload_claim_lost"
  | "superseded_staging"
  | "cancelled_upload";

export interface PendingObjectDeletionRecord {
  objectKey: string;
  museumId: string | null;
  mediaId: string | null;
  reason: ObjectDeletionReason;
  /** Actual byte size of the object awaiting physical deletion (counted against budget until deleted!). */
  sizeBytes: number;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredPrivateObject {
  bytes: Uint8Array;
  mimeType: string;
}

export interface StoredPrivateObjectStream {
  stream: ReadableStream<Uint8Array>;
  sizeBytes: number;
  mimeType: string;
}

export interface ListedPrivateObject {
  key: string;
  sizeBytes?: number;
}

export interface ObjectDeletionBatchResult {
  deletedKeys: string[];
  failed: Array<{ key: string; error: string }>;
}

export interface MultipartUploadedPart {
  partNumber: number;
  etag: string;
}

export interface ProjectStorageBreakdown {
  projectStoredBytes: number;
  projectPendingBytes: number;
  projectPendingDeletionBytes: number;
  projectUsedBytes: number;
  museumCount: number;
  museumUsedBytes?: number;
}

export type ReserveUploadSlotResult = "reserved" | "museum_inactive" | "budget_exceeded";

export interface PrivateObjectStore {
  readonly backendKind?: StorageBackendKind;
  putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  getObject(key: string): Promise<StoredPrivateObject | null>;
  /** Optional zero-buffer streaming read (with native byte range support on R2). */
  getObjectStream?(
    key: string,
    range?: { offset: number; length: number },
  ): Promise<StoredPrivateObjectStream | null>;
  /** Optional lightweight metadata check without reading body bytes (R2 `head()`). */
  headObject?(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null>;
  deleteObject(key: string): Promise<void>;
  deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult>;
  /** Optional paginated listing for storage reconciliation & orphan detection. */
  listObjects?(
    cursor?: string,
    limit?: number,
  ): Promise<{ objects: ListedPrivateObject[]; cursor?: string; truncated: boolean }>;
  /** Optional native R2 Multipart Upload operations. */
  createMultipartUpload?(key: string, mimeType: string): Promise<{ uploadId: string }>;
  uploadMultipartPart?(
    key: string,
    r2UploadId: string,
    partNumber: number,
    bytes: Uint8Array,
  ): Promise<MultipartUploadedPart>;
  completeMultipartUpload?(
    key: string,
    r2UploadId: string,
    parts: MultipartUploadedPart[],
  ): Promise<void>;
  abortMultipartUpload?(key: string, r2UploadId: string): Promise<void>;
  /** Optional provider connectivity & credential health check. */
  checkHealth?(): Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
}

export interface MuseumRepository {
  createMuseum(record: MuseumRecord): Promise<void>;
  /** Returns active (non-deleting) museum record, or null. */
  getMuseum(museumId: string): Promise<MuseumRecord | null>;
  /** Returns museum record including a deleting tombstone (used strictly by owner DELETE retry). */
  getMuseumIncludingDeleting(museumId: string): Promise<MuseumRecord | null>;
  /** Lists active museums owned by `ownerId`, newest updated first. */
  listOwnedMuseums(ownerId: string): Promise<OwnedMuseumSummary[]>;
  /** Lists active museum IDs owned by `ownerId` (including deleting tombstones for account deletion). */
  listOwnedMuseumIds(ownerId: string): Promise<string[]>;
  /** Lists active museums where `userId` is an accepted viewer, newest updated first. */
  listSharedMuseums(userId: string): Promise<SharedMuseumSummary[]>;
  /** Lists museum IDs where `userId` is an accepted viewer. */
  listSharedMuseumIds(userId: string): Promise<string[]>;
  updateMuseum(record: MuseumRecord): Promise<void>;
  /** Updates museum title & document title atomically when owner renames. */
  renameMuseum(
    museumId: string,
    ownerId: string,
    title: string,
    document: Museum,
    revision: number,
    updatedAt: string,
  ): Promise<boolean>;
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
   * enqueues every `media_objects.object_key` and `staging_object_key` (with their `size_bytes`)
   * into `pending_object_deletions`, deletes `media_objects` & `share_links`, and marks `museums.deleting_at`.
   */
  beginMuseumDeletionCascade(museumId: string, nowIso: string): Promise<void>;
  /** Removes the museum tombstone once all its pending object deletions have succeeded. */
  finalizeMuseumDeletion(museumId: string): Promise<void>;
  /** Sweeps any deleting museum tombstones that have zero remaining pending object deletions. */
  sweepFinalizedDeletingMuseums(): Promise<number>;

  /**
   * Atomically reserves capacity in the shared project-wide storage budget AND inserts a `media_objects`
   * row in ONE database statement/transaction so two simultaneous uploads can NEVER double-allocate
   * the same remaining capacity and an upload can never attach to a deleting museum.
   */
  reserveMediaUploadSlot(
    record: MediaObjectRecord,
    nowMs: number,
    effectiveBudgetBytes: number,
  ): Promise<ReserveUploadSlotResult>;

  /**
   * Atomically creates a media_objects row ONLY if the target museum exists and `deleting_at IS NULL`.
   * Retained for backward compatibility with existing tests; production upload URLs use `reserveMediaUploadSlot`.
   */
  createMediaObjectIfMuseumActive(record: MediaObjectRecord): Promise<boolean>;
  /** Direct insert helper (retained for unit tests / setup). */
  createMediaObject(record: MediaObjectRecord): Promise<void>;
  getMediaObjectByUploadId(uploadId: string): Promise<MediaObjectRecord | null>;
  getMediaObjectByKey(objectKey: string): Promise<MediaObjectRecord | null>;
  listMediaObjectsForMuseum(museumId: string): Promise<MediaObjectRecord[]>;
  listMediaObjectsForMediaId(museumId: string, mediaId: string): Promise<MediaObjectRecord[]>;
  /** Returns active stored + non-expired pending byte total for a single museum. */
  sumActiveMuseumMediaBytes(museumId: string, nowMs: number): Promise<number>;
  /**
   * Returns exact project-wide storage accounting across ALL museums (ready stored bytes,
   * active non-expired upload reservations, and undeleted bytes still in `pending_object_deletions`).
   */
  getProjectStorageBreakdown(nowMs: number, museumId?: string): Promise<ProjectStorageBreakdown>;
  /**
   * Returns storage accounting strictly scoped to museums owned by `ownerId` (never leaks other users' data).
   */
  getUserStorageBreakdown(
    ownerId: string,
    nowMs: number,
    museumId?: string,
  ): Promise<ProjectStorageBreakdown>;
  /** Lists all object keys currently referenced in `media_objects` or `pending_object_deletions` (for orphan detection). */
  listAllTrackedObjectKeys(): Promise<Set<string>>;
  updateMediaObject(record: MediaObjectRecord): Promise<void>;

  /**
   * Immediately cancels & rolls back an unfinalized (`pending`/`uploading`/`uploaded`) reservation,
   * freeing its reserved budget cleanly (or queuing staging object deletion if bytes were already written).
   */
  cancelUnfinalizedUpload(
    uploadId: string,
    museumId: string,
    nowIso: string,
  ): Promise<{ cancelled: boolean; enqueuedKeys: string[]; r2UploadId: string | null }>;

  /**
   * Atomically claims a `pending` upload (or reclaims an expired `uploading` lease) with a unique
   * `claimId` and per-attempt `stagingObjectKey`. If an expired lease had a previous staging key,
   * atomically queues that abandoned staging key (with `size_bytes`) into `pending_object_deletions`.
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
  /** Atomically moves exact `uploadIds` into `pending_object_deletions` (preserving `size_bytes`). */
  enqueueMediaDeletionByUploadIds(
    items: Array<{
      uploadId: string;
      objectKey: string;
      museumId: string;
      mediaId: string;
      sizeBytes?: number;
    }>,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): Promise<string[]>;
  /** Atomically moves up to `batchSize` expired unfinalized uploads into `pending_object_deletions` (zero pre-SELECT race). */
  enqueueExpiredUnfinalizedUploads(
    nowMs: number,
    nowIso: string,
    batchSize?: number,
  ): Promise<number>;
  /** Lists expired unfinalized uploads with active native R2 multipart upload IDs so they can be aborted. */
  listExpiredR2Multiparts?(
    nowMs: number,
    batchSize?: number,
  ): Promise<Array<{ objectKey: string; r2UploadId: string }>>;

  enqueuePendingObjectDeletions(
    items: Array<{
      objectKey: string;
      museumId: string | null;
      mediaId: string | null;
      reason: ObjectDeletionReason;
      sizeBytes?: number;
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

  createShareLink(record: ShareLinkRecord): Promise<void>;
  listShareLinksForMuseum(museumId: string): Promise<ShareLinkRecord[]>;
  countActiveShareLinksForMuseum(museumId: string, nowIso: string): Promise<number>;
  getShareLinkById(linkId: string): Promise<ShareLinkRecord | null>;
  getShareLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null>;
  revokeShareLinkById(museumId: string, linkId: string, revokedAt: string): Promise<boolean>;

  createInvitation(record: MuseumInvitationRecord): Promise<void>;
  listInvitationsForMuseum(museumId: string): Promise<MuseumInvitationRecord[]>;
  getInvitationById(invitationId: string): Promise<MuseumInvitationRecord | null>;
  getInvitationByTokenHash(tokenHash: string): Promise<MuseumInvitationRecord | null>;
  /** Atomically claims a single-use unexpired, unrevoked invitation and creates a viewer membership. */
  acceptInvitationAtomic(
    invitationId: string,
    museumId: string,
    userId: string,
    membershipId: string,
    nowIso: string,
  ): Promise<"accepted" | "already_member" | "unavailable">;
  revokeInvitation(museumId: string, invitationId: string, revokedAt: string): Promise<boolean>;

  listMembershipsForMuseum(museumId: string): Promise<MuseumMembershipRecord[]>;
  getMembership(museumId: string, userId: string): Promise<MuseumMembershipRecord | null>;
  deleteMembership(museumId: string, userId: string): Promise<boolean>;
  deleteMembershipByInvitationId(museumId: string, invitationId: string): Promise<string | null>;

  // ── Shared Music Persistence ──────────────────────────────────────────────
  listMuseumSongs(
    museumId: string,
    options?: { includeDeleted?: boolean },
  ): Promise<MuseumSongRecord[]>;
  getMuseumSongById(museumId: string, songId: string): Promise<MuseumSongRecord | null>;
  getMuseumSongBySha256(museumId: string, sha256: string): Promise<MuseumSongRecord | null>;
  createMuseumSong(record: MuseumSongRecord): Promise<void>;
  updateMuseumSongMeta(
    museumId: string,
    songId: string,
    title: string,
    artist: string,
    updatedAt: string,
  ): Promise<boolean>;
  reorderMuseumSongs(
    museumId: string,
    orderedSongIds: readonly string[],
    updatedAt: string,
  ): Promise<void>;
  softDeleteMuseumSong(museumId: string, songId: string, deletedAt: string): Promise<boolean>;
  restoreMuseumSong(museumId: string, songId: string, updatedAt: string): Promise<boolean>;
  purgeSoftDeletedMuseumSong(museumId: string, songId: string): Promise<MuseumSongRecord | null>;
  listExpiredSoftDeletedSongs(olderThanIso: string, limit?: number): Promise<MuseumSongRecord[]>;
  getMuseumMusicSettings(museumId: string): Promise<MuseumMusicSettingsRecord | null>;
  upsertMuseumMusicSettings(
    record: MuseumMusicSettingsRecord,
  ): Promise<MuseumMusicSettingsRecord>;
  bumpMuseumMusicRevision(museumId: string, nowIso: string): Promise<number>;

  getUserById(userId: string): Promise<AuthenticatedUser | null>;
  updateUserName(userId: string, name: string, updatedAt: string): Promise<boolean>;
  listUserSessions(userId: string, nowIso: string): Promise<UserSessionRecord[]>;
  deleteUserSession(userId: string, sessionId: string): Promise<boolean>;
  deleteOtherUserSessions(userId: string, keepSessionId: string): Promise<number>;
  listUserAccounts(userId: string): Promise<UserAccountLinkRecord[]>;
  /**
   * Atomically enqueues all HF media object keys belonging ONLY to `userId`'s owned museums into
   * `pending_object_deletions`, then deletes all memberships, invitations, share links, media_objects,
   * museums, sessions, provider accounts, and the user record in child-before-parent order.
   */
  deleteUserAccountCascade(userId: string, nowIso: string): Promise<{ ownedMuseumIds: string[] }>;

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
  pruneExpiredSecurityRecords?(
    nowMs: number,
    batchSize?: number,
    maxBatches?: number,
  ): Promise<{
    deletedSessions: number;
    deletedVerifications: number;
    deletedRateLimits: number;
  }>;
}

/**
 * In-memory private object store (strictly non-public, used by tests and local Node Fastify dev).
 * Supports both single-object AND simulated native R2 Multipart Upload operations, Range streams,
 * head checks, and paginated listing for complete offline verification of 9.5 GB workflows.
 */
export class MemoryPrivateObjectStore implements PrivateObjectStore {
  public readonly backendKind: StorageBackendKind;
  private readonly store = new Map<string, StoredPrivateObject>();
  private readonly multiparts = new Map<
    string,
    { key: string; mimeType: string; parts: Map<number, { bytes: Uint8Array; etag: string }> }
  >();
  private mpSeq = 0;

  constructor(options?: { backendKind?: StorageBackendKind }) {
    this.backendKind = options?.backendKind ?? "memory";
  }

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    this.store.set(key, { bytes: new Uint8Array(bytes), mimeType });
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const found = this.store.get(key);
    if (!found) return null;
    return { bytes: new Uint8Array(found.bytes), mimeType: found.mimeType };
  }

  public async getObjectStream(
    key: string,
    range?: { offset: number; length: number },
  ): Promise<StoredPrivateObjectStream | null> {
    const found = this.store.get(key);
    if (!found) return null;
    const slice = range
      ? found.bytes.subarray(range.offset, Math.min(found.bytes.byteLength, range.offset + range.length))
      : found.bytes;
    const copy = new Uint8Array(slice);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(copy);
        controller.close();
      },
    });
    return { stream, sizeBytes: found.bytes.byteLength, mimeType: found.mimeType };
  }

  public async headObject(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null> {
    const found = this.store.get(key);
    if (!found) return null;
    return { sizeBytes: found.bytes.byteLength, mimeType: found.mimeType };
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

  public async listObjects(
    cursor?: string,
    limit = 1000,
  ): Promise<{ objects: ListedPrivateObject[]; cursor?: string; truncated: boolean }> {
    const all = Array.from(this.store.entries()).sort(([a], [b]) => a.localeCompare(b));
    const startIdx = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
    const slice = all.slice(startIdx, startIdx + limit);
    const truncated = startIdx + slice.length < all.length;
    return {
      objects: slice.map(([key, val]) => ({ key, sizeBytes: val.bytes.byteLength })),
      ...(truncated ? { cursor: String(startIdx + slice.length) } : {}),
      truncated,
    };
  }

  public async createMultipartUpload(key: string, mimeType: string): Promise<{ uploadId: string }> {
    this.mpSeq += 1;
    const uploadId = `mp_${this.mpSeq}_${Date.now()}`;
    this.multiparts.set(uploadId, { key, mimeType, parts: new Map() });
    return { uploadId };
  }

  public async uploadMultipartPart(
    key: string,
    r2UploadId: string,
    partNumber: number,
    bytes: Uint8Array,
  ): Promise<MultipartUploadedPart> {
    const session = this.multiparts.get(r2UploadId);
    if (!session || session.key !== key) {
      throw new Error("Multipart upload session not found");
    }
    const etag = `etag_p${partNumber}_${bytes.byteLength}`;
    session.parts.set(partNumber, { bytes: new Uint8Array(bytes), etag });
    return { partNumber, etag };
  }

  public async completeMultipartUpload(
    key: string,
    r2UploadId: string,
    parts: MultipartUploadedPart[],
  ): Promise<void> {
    const session = this.multiparts.get(r2UploadId);
    if (!session || session.key !== key) {
      throw new Error("Multipart upload session not found");
    }
    const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    let total = 0;
    const buffers: Uint8Array[] = [];
    for (const p of ordered) {
      const stored = session.parts.get(p.partNumber);
      if (!stored || stored.etag !== p.etag) {
        throw new Error(`Missing or mismatched multipart part ${p.partNumber}`);
      }
      buffers.push(stored.bytes);
      total += stored.bytes.byteLength;
    }
    const assembled = new Uint8Array(total);
    let offset = 0;
    for (const b of buffers) {
      assembled.set(b, offset);
      offset += b.byteLength;
    }
    this.store.set(key, { bytes: assembled, mimeType: session.mimeType });
    this.multiparts.delete(r2UploadId);
  }

  public async abortMultipartUpload(key: string, r2UploadId: string): Promise<void> {
    const session = this.multiparts.get(r2UploadId);
    if (session && session.key === key) {
      this.multiparts.delete(r2UploadId);
    }
  }

  public listActiveMultipartIds(): string[] {
    return Array.from(this.multiparts.keys());
  }

  public listKeys(): string[] {
    return Array.from(this.store.keys());
  }
}

/**
 * In-memory transactional repository for unit/integration tests and local Node Fastify runs.
 */
export class MemoryMuseumRepository implements MuseumRepository {
  private readonly users = new Map<string, AuthenticatedUser>();
  private readonly sessions = new Map<string, UserSessionRecord>();
  private readonly accounts = new Map<string, UserAccountLinkRecord>();
  private readonly museums = new Map<string, MuseumRecord>();
  private readonly mediaByUploadId = new Map<string, MediaObjectRecord>();
  private readonly sharesById = new Map<string, ShareLinkRecord>();
  private readonly invitationsById = new Map<string, MuseumInvitationRecord>();
  private readonly membershipsById = new Map<string, MuseumMembershipRecord>();
  private readonly songsById = new Map<string, MuseumSongRecord>();
  private readonly musicSettingsByMuseumId = new Map<string, MuseumMusicSettingsRecord>();
  private readonly rateLimits = new Map<string, { count: number; resetAtMs: number }>();
  private readonly pendingDeletions = new Map<string, PendingObjectDeletionRecord>();

  /** Helper for unit tests to seed users/sessions/accounts in memory. */
  public seedUser(user: AuthenticatedUser): void {
    this.users.set(user.id, { ...user });
  }
  public seedSession(session: UserSessionRecord): void {
    this.sessions.set(session.id, { ...session });
  }
  public seedAccount(account: UserAccountLinkRecord): void {
    this.accounts.set(account.id, { ...account });
  }

  private enqueueKeyInternal(
    objectKey: string,
    museumId: string | null,
    mediaId: string | null,
    reason: ObjectDeletionReason,
    nowIso: string,
    sizeBytes = 0,
  ): void {
    if (!this.pendingDeletions.has(objectKey)) {
      this.pendingDeletions.set(objectKey, {
        objectKey,
        museumId,
        mediaId,
        reason,
        sizeBytes: Math.max(0, Math.floor(sizeBytes)),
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

  public async listOwnedMuseums(ownerId: string): Promise<OwnedMuseumSummary[]> {
    return Array.from(this.museums.values())
      .filter((m) => m.ownerId === ownerId && !m.deletingAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((m) => ({
        id: m.id,
        title: m.title,
        updatedAt: m.updatedAt,
        coverMediaKey: m.coverMediaKey,
        themeId: m.document.theme.themeId,
      }));
  }

  public async listOwnedMuseumIds(ownerId: string): Promise<string[]> {
    return Array.from(this.museums.values())
      .filter((m) => m.ownerId === ownerId)
      .map((m) => m.id);
  }

  public async listSharedMuseums(userId: string): Promise<SharedMuseumSummary[]> {
    const out: SharedMuseumSummary[] = [];
    for (const mem of this.membershipsById.values()) {
      if (mem.userId !== userId) continue;
      const m = this.museums.get(mem.museumId);
      if (!m || m.deletingAt) continue;
      const owner = this.users.get(m.ownerId);
      out.push({
        id: m.id,
        title: m.title,
        updatedAt: m.updatedAt,
        coverMediaKey: m.coverMediaKey,
        themeId: m.document.theme.themeId,
        ownerId: m.ownerId,
        ownerName: owner?.name || "Owner",
      });
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  public async listSharedMuseumIds(userId: string): Promise<string[]> {
    const ids: string[] = [];
    for (const mem of this.membershipsById.values()) {
      if (mem.userId === userId) ids.push(mem.museumId);
    }
    return ids;
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    const existing = this.museums.get(record.id);
    if (!existing || existing.deletingAt) return;
    this.museums.set(record.id, structuredClone({ ...record, deletingAt: null }));
  }

  public async renameMuseum(
    museumId: string,
    ownerId: string,
    title: string,
    document: Museum,
    revision: number,
    updatedAt: string,
  ): Promise<boolean> {
    const existing = this.museums.get(museumId);
    if (!existing || existing.deletingAt || existing.ownerId !== ownerId) return false;
    this.museums.set(museumId, {
      ...existing,
      title,
      document: structuredClone(document),
      revision,
      updatedAt,
    });
    return true;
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
        this.enqueueKeyInternal(m.objectKey, museumId, m.mediaId, "delete_museum", nowIso, m.sizeBytes);
        if (m.stagingObjectKey && m.stagingObjectKey !== m.objectKey) {
          this.enqueueKeyInternal(
            m.stagingObjectKey,
            museumId,
            m.mediaId,
            "delete_museum",
            nowIso,
            m.sizeBytes,
          );
        }
        this.mediaByUploadId.delete(uploadId);
      }
    }
    for (const [id, s] of Array.from(this.sharesById.entries())) {
      if (s.museumId === museumId) this.sharesById.delete(id);
    }
    for (const [id, inv] of Array.from(this.invitationsById.entries())) {
      if (inv.museumId === museumId) this.invitationsById.delete(id);
    }
    for (const [id, mem] of Array.from(this.membershipsById.entries())) {
      if (mem.museumId === museumId) this.membershipsById.delete(id);
    }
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

  public async reserveMediaUploadSlot(
    record: MediaObjectRecord,
    nowMs: number,
    effectiveBudgetBytes: number,
  ): Promise<ReserveUploadSlotResult> {
    const museum = this.museums.get(record.museumId);
    if (!museum || museum.deletingAt) return "museum_inactive";

    const breakdown = await this.getProjectStorageBreakdown(nowMs);
    if (breakdown.projectUsedBytes + record.sizeBytes > effectiveBudgetBytes) {
      return "budget_exceeded";
    }
    await this.createMediaObject(record);
    return "reserved";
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
      r2UploadId: record.r2UploadId ?? null,
      partEtag: record.partEtag ?? null,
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
    for (const p of this.pendingDeletions.values()) {
      if (p.museumId === museumId) {
        total += p.sizeBytes;
      }
    }
    return total;
  }

  public async getProjectStorageBreakdown(
    nowMs: number,
    museumId?: string,
  ): Promise<ProjectStorageBreakdown> {
    let projectStoredBytes = 0;
    let projectPendingBytes = 0;
    let projectPendingDeletionBytes = 0;
    let museumUsedBytes = 0;

    for (const m of this.mediaByUploadId.values()) {
      if (m.status === "ready") {
        projectStoredBytes += m.sizeBytes;
        if (museumId && m.museumId === museumId) museumUsedBytes += m.sizeBytes;
      } else if (m.expiresAtMs > nowMs) {
        projectPendingBytes += m.sizeBytes;
        if (museumId && m.museumId === museumId) museumUsedBytes += m.sizeBytes;
      }
    }

    for (const p of this.pendingDeletions.values()) {
      projectPendingDeletionBytes += p.sizeBytes;
      if (museumId && p.museumId === museumId) museumUsedBytes += p.sizeBytes;
    }

    let museumCount = 0;
    for (const mus of this.museums.values()) {
      if (!mus.deletingAt) museumCount += 1;
    }

    const projectUsedBytes =
      projectStoredBytes + projectPendingBytes + projectPendingDeletionBytes;

    return {
      projectStoredBytes,
      projectPendingBytes,
      projectPendingDeletionBytes,
      projectUsedBytes,
      museumCount,
      ...(museumId !== undefined ? { museumUsedBytes } : {}),
    };
  }

  public async listAllTrackedObjectKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    for (const m of this.mediaByUploadId.values()) {
      keys.add(m.objectKey);
      if (m.stagingObjectKey) keys.add(m.stagingObjectKey);
    }
    for (const p of this.pendingDeletions.values()) {
      keys.add(p.objectKey);
    }
    return keys;
  }

  public async updateMediaObject(record: MediaObjectRecord): Promise<void> {
    this.mediaByUploadId.set(record.uploadId, { ...record });
  }

  public async cancelUnfinalizedUpload(
    uploadId: string,
    museumId: string,
    nowIso: string,
  ): Promise<{ cancelled: boolean; enqueuedKeys: string[]; r2UploadId: string | null }> {
    const rec = this.mediaByUploadId.get(uploadId);
    if (!rec || rec.museumId !== museumId || rec.status === "ready") {
      return { cancelled: false, enqueuedKeys: [], r2UploadId: null };
    }
    const enqueuedKeys: string[] = [];
    if (rec.status === "uploaded" || rec.status === "uploading") {
      this.enqueueKeyInternal(
        rec.objectKey,
        rec.museumId,
        rec.mediaId,
        "cancelled_upload",
        nowIso,
        rec.sizeBytes,
      );
      enqueuedKeys.push(rec.objectKey);
      if (rec.stagingObjectKey && rec.stagingObjectKey !== rec.objectKey) {
        this.enqueueKeyInternal(
          rec.stagingObjectKey,
          rec.museumId,
          rec.mediaId,
          "cancelled_upload",
          nowIso,
          rec.sizeBytes,
        );
        enqueuedKeys.push(rec.stagingObjectKey);
      }
    }
    this.mediaByUploadId.delete(uploadId);
    return { cancelled: true, enqueuedKeys, r2UploadId: rec.r2UploadId ?? null };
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
        rec.sizeBytes,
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
        this.enqueueKeyInternal(m.objectKey, museumId, mediaId, "delete_media", nowIso, m.sizeBytes);
        if (m.stagingObjectKey && m.stagingObjectKey !== m.objectKey) {
          this.enqueueKeyInternal(
            m.stagingObjectKey,
            museumId,
            mediaId,
            "delete_media",
            nowIso,
            m.sizeBytes,
          );
        }
        this.mediaByUploadId.delete(uploadId);
      }
    }
  }

  public async enqueueMediaDeletionByUploadIds(
    items: Array<{
      uploadId: string;
      objectKey: string;
      museumId: string;
      mediaId: string;
      sizeBytes?: number;
    }>,
    reason: ObjectDeletionReason,
    nowIso: string,
  ): Promise<string[]> {
    const keys: string[] = [];
    for (const item of items) {
      const existing = this.mediaByUploadId.get(item.uploadId);
      const sizeBytes = item.sizeBytes ?? existing?.sizeBytes ?? 0;
      this.enqueueKeyInternal(item.objectKey, item.museumId, item.mediaId, reason, nowIso, sizeBytes);
      if (existing?.stagingObjectKey && existing.stagingObjectKey !== item.objectKey) {
        this.enqueueKeyInternal(
          existing.stagingObjectKey,
          item.museumId,
          item.mediaId,
          reason,
          nowIso,
          sizeBytes,
        );
      }
      this.mediaByUploadId.delete(item.uploadId);
      keys.push(item.objectKey);
    }
    return keys;
  }

  public async listExpiredR2Multiparts(
    nowMs: number,
    batchSize = 100,
  ): Promise<Array<{ objectKey: string; r2UploadId: string }>> {
    const out: Array<{ objectKey: string; r2UploadId: string }> = [];
    for (const r of this.mediaByUploadId.values()) {
      if (r.status !== "ready" && r.expiresAtMs <= nowMs && r.r2UploadId) {
        out.push({ objectKey: r.objectKey, r2UploadId: r.r2UploadId });
        if (out.length >= batchSize) break;
      }
    }
    return out;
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
      const effectiveSize = b.status === "pending" ? 0 : b.sizeBytes;
      this.enqueueKeyInternal(b.objectKey, b.museumId, b.mediaId, "expired_upload", nowIso, effectiveSize);
      if (b.stagingObjectKey && b.stagingObjectKey !== b.objectKey) {
        this.enqueueKeyInternal(
          b.stagingObjectKey,
          b.museumId,
          b.mediaId,
          "expired_upload",
          nowIso,
          b.sizeBytes,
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
      sizeBytes?: number;
    }>,
    nowIso: string,
  ): Promise<void> {
    for (const item of items) {
      this.enqueueKeyInternal(
        item.objectKey,
        item.museumId,
        item.mediaId,
        item.reason,
        nowIso,
        item.sizeBytes ?? 0,
      );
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

  public async getUserStorageBreakdown(
    ownerId: string,
    nowMs: number,
    museumId?: string,
  ): Promise<ProjectStorageBreakdown> {
    const ownedIds = new Set(
      Array.from(this.museums.values())
        .filter((m) => m.ownerId === ownerId && !m.deletingAt)
        .map((m) => m.id),
    );
    let projectStoredBytes = 0;
    let projectPendingBytes = 0;
    let museumUsedBytes = museumId !== undefined ? 0 : undefined;

    for (const m of this.mediaByUploadId.values()) {
      if (!ownedIds.has(m.museumId)) continue;
      if (m.status === "ready") {
        projectStoredBytes += m.sizeBytes;
        if (museumId !== undefined && m.museumId === museumId) {
          museumUsedBytes = (museumUsedBytes ?? 0) + m.sizeBytes;
        }
      } else if (m.expiresAtMs > nowMs) {
        projectPendingBytes += m.sizeBytes;
        if (museumId !== undefined && m.museumId === museumId) {
          museumUsedBytes = (museumUsedBytes ?? 0) + m.sizeBytes;
        }
      }
    }

    let projectPendingDeletionBytes = 0;
    for (const p of this.pendingDeletions.values()) {
      if (!p.museumId || !ownedIds.has(p.museumId)) continue;
      projectPendingDeletionBytes += p.sizeBytes;
      if (museumId !== undefined && p.museumId === museumId) {
        museumUsedBytes = (museumUsedBytes ?? 0) + p.sizeBytes;
      }
    }

    return {
      projectStoredBytes,
      projectPendingBytes,
      projectPendingDeletionBytes,
      projectUsedBytes: projectStoredBytes + projectPendingBytes + projectPendingDeletionBytes,
      museumCount: ownedIds.size,
      ...(museumUsedBytes !== undefined ? { museumUsedBytes } : {}),
    };
  }

  public async createShareLink(record: ShareLinkRecord): Promise<void> {
    this.sharesById.set(record.id, { ...record });
  }

  public async listShareLinksForMuseum(museumId: string): Promise<ShareLinkRecord[]> {
    return Array.from(this.sharesById.values())
      .filter((s) => s.museumId === museumId && !s.revokedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }));
  }

  public async countActiveShareLinksForMuseum(museumId: string, nowIso: string): Promise<number> {
    const nowMs = Date.parse(nowIso);
    let count = 0;
    for (const s of this.sharesById.values()) {
      if (s.museumId !== museumId || s.revokedAt) continue;
      if (s.expiresAt && Date.parse(s.expiresAt) <= nowMs) continue;
      count += 1;
    }
    return count;
  }

  public async getShareLinkById(linkId: string): Promise<ShareLinkRecord | null> {
    const s = this.sharesById.get(linkId);
    return s ? { ...s } : null;
  }

  public async getShareLinkByTokenHash(tokenHash: string): Promise<ShareLinkRecord | null> {
    for (const s of this.sharesById.values()) {
      if (s.shareTokenHash === tokenHash) return { ...s };
    }
    return null;
  }

  public async revokeShareLinkById(
    museumId: string,
    linkId: string,
    revokedAt: string,
  ): Promise<boolean> {
    const existing = this.sharesById.get(linkId);
    if (!existing || existing.museumId !== museumId || existing.revokedAt) return false;
    existing.revokedAt = revokedAt;
    existing.updatedAt = revokedAt;
    return true;
  }

  public async createInvitation(record: MuseumInvitationRecord): Promise<void> {
    this.invitationsById.set(record.id, { ...record });
  }

  public async listInvitationsForMuseum(museumId: string): Promise<MuseumInvitationRecord[]> {
    return Array.from(this.invitationsById.values())
      .filter((inv) => inv.museumId === museumId && !inv.revokedAt)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((inv) => {
        const user = inv.acceptedByUserId ? this.users.get(inv.acceptedByUserId) : null;
        return {
          ...inv,
          acceptedUserName: user?.name ?? inv.acceptedUserName ?? null,
          acceptedUserEmail: user?.email ?? inv.acceptedUserEmail ?? null,
        };
      });
  }

  public async getInvitationById(invitationId: string): Promise<MuseumInvitationRecord | null> {
    const inv = this.invitationsById.get(invitationId);
    return inv ? { ...inv } : null;
  }

  public async getInvitationByTokenHash(tokenHash: string): Promise<MuseumInvitationRecord | null> {
    for (const inv of this.invitationsById.values()) {
      if (inv.tokenHash === tokenHash) return { ...inv };
    }
    return null;
  }

  public async acceptInvitationAtomic(
    invitationId: string,
    museumId: string,
    userId: string,
    membershipId: string,
    nowIso: string,
  ): Promise<"accepted" | "already_member" | "unavailable"> {
    const inv = this.invitationsById.get(invitationId);
    if (!inv || inv.museumId !== museumId || inv.revokedAt || inv.acceptedAt) {
      return "unavailable";
    }
    if (Date.parse(inv.expiresAt) <= Date.parse(nowIso)) {
      return "unavailable";
    }
    const existingMem = await this.getMembership(museumId, userId);
    if (existingMem) {
      return "already_member";
    }
    inv.acceptedByUserId = userId;
    inv.acceptedAt = nowIso;
    inv.updatedAt = nowIso;
    this.membershipsById.set(membershipId, {
      id: membershipId,
      museumId,
      userId,
      role: "viewer",
      invitationId,
      createdAt: nowIso,
    });
    return "accepted";
  }

  public async revokeInvitation(
    museumId: string,
    invitationId: string,
    revokedAt: string,
  ): Promise<boolean> {
    const inv = this.invitationsById.get(invitationId);
    if (!inv || inv.museumId !== museumId || inv.revokedAt) return false;
    inv.revokedAt = revokedAt;
    inv.updatedAt = revokedAt;
    return true;
  }

  public async listMembershipsForMuseum(museumId: string): Promise<MuseumMembershipRecord[]> {
    return Array.from(this.membershipsById.values())
      .filter((m) => m.museumId === museumId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((m) => {
        const user = this.users.get(m.userId);
        return {
          ...m,
          userName: user?.name ?? m.userName ?? null,
          userEmail: user?.email ?? m.userEmail ?? null,
          userImage: user?.image ?? m.userImage ?? null,
        };
      });
  }

  public async getMembership(
    museumId: string,
    userId: string,
  ): Promise<MuseumMembershipRecord | null> {
    for (const m of this.membershipsById.values()) {
      if (m.museumId === museumId && m.userId === userId) return { ...m };
    }
    return null;
  }

  public async deleteMembership(museumId: string, userId: string): Promise<boolean> {
    for (const [id, m] of Array.from(this.membershipsById.entries())) {
      if (m.museumId === museumId && m.userId === userId) {
        this.membershipsById.delete(id);
        return true;
      }
    }
    return false;
  }

  public async deleteMembershipByInvitationId(
    museumId: string,
    invitationId: string,
  ): Promise<string | null> {
    for (const [id, m] of Array.from(this.membershipsById.entries())) {
      if (m.museumId === museumId && m.invitationId === invitationId) {
        this.membershipsById.delete(id);
        return m.userId;
      }
    }
    return null;
  }

  public async listMuseumSongs(
    museumId: string,
    options?: { includeDeleted?: boolean },
  ): Promise<MuseumSongRecord[]> {
    const includeDeleted = Boolean(options?.includeDeleted);
    return Array.from(this.songsById.values())
      .filter((s) => s.museumId === museumId && (includeDeleted || s.deletedAt === null))
      .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
      .map((s) => ({ ...s }));
  }

  public async getMuseumSongById(museumId: string, songId: string): Promise<MuseumSongRecord | null> {
    const s = this.songsById.get(songId);
    if (!s || s.museumId !== museumId) return null;
    return { ...s };
  }

  public async getMuseumSongBySha256(
    museumId: string,
    sha256: string,
  ): Promise<MuseumSongRecord | null> {
    const target = sha256.toLowerCase();
    for (const s of this.songsById.values()) {
      if (s.museumId === museumId && s.deletedAt === null && s.sha256.toLowerCase() === target) {
        return { ...s };
      }
    }
    return null;
  }

  public async createMuseumSong(record: MuseumSongRecord): Promise<void> {
    this.songsById.set(record.id, { ...record });
  }

  public async updateMuseumSongMeta(
    museumId: string,
    songId: string,
    title: string,
    artist: string,
    updatedAt: string,
  ): Promise<boolean> {
    const s = this.songsById.get(songId);
    if (!s || s.museumId !== museumId || s.deletedAt !== null) return false;
    this.songsById.set(songId, { ...s, title, artist, updatedAt });
    return true;
  }

  public async reorderMuseumSongs(
    museumId: string,
    orderedSongIds: readonly string[],
    updatedAt: string,
  ): Promise<void> {
    orderedSongIds.forEach((songId, idx) => {
      const s = this.songsById.get(songId);
      if (s && s.museumId === museumId && s.deletedAt === null) {
        this.songsById.set(songId, { ...s, position: idx, updatedAt });
      }
    });
  }

  public async softDeleteMuseumSong(
    museumId: string,
    songId: string,
    deletedAt: string,
  ): Promise<boolean> {
    const s = this.songsById.get(songId);
    if (!s || s.museumId !== museumId || s.deletedAt !== null) return false;
    this.songsById.set(songId, { ...s, deletedAt, updatedAt: deletedAt });
    return true;
  }

  public async restoreMuseumSong(
    museumId: string,
    songId: string,
    updatedAt: string,
  ): Promise<boolean> {
    const s = this.songsById.get(songId);
    if (!s || s.museumId !== museumId || s.deletedAt === null) return false;
    this.songsById.set(songId, { ...s, deletedAt: null, updatedAt });
    return true;
  }

  public async purgeSoftDeletedMuseumSong(
    museumId: string,
    songId: string,
  ): Promise<MuseumSongRecord | null> {
    const s = this.songsById.get(songId);
    if (!s || s.museumId !== museumId || s.deletedAt === null) return null;
    this.songsById.delete(songId);
    return { ...s };
  }

  public async listExpiredSoftDeletedSongs(
    olderThanIso: string,
    limit = 100,
  ): Promise<MuseumSongRecord[]> {
    return Array.from(this.songsById.values())
      .filter((s) => s.deletedAt !== null && s.deletedAt <= olderThanIso)
      .sort((a, b) => (a.deletedAt ?? "").localeCompare(b.deletedAt ?? ""))
      .slice(0, limit)
      .map((s) => ({ ...s }));
  }

  public async getMuseumMusicSettings(
    museumId: string,
  ): Promise<MuseumMusicSettingsRecord | null> {
    const found = this.musicSettingsByMuseumId.get(museumId);
    return found ? { ...found } : null;
  }

  public async upsertMuseumMusicSettings(
    record: MuseumMusicSettingsRecord,
  ): Promise<MuseumMusicSettingsRecord> {
    const existing = this.musicSettingsByMuseumId.get(record.museumId);
    const next: MuseumMusicSettingsRecord = {
      ...record,
      revision: (existing?.revision ?? 0) + 1,
    };
    this.musicSettingsByMuseumId.set(record.museumId, next);
    return { ...next };
  }

  public async bumpMuseumMusicRevision(museumId: string, nowIso: string): Promise<number> {
    const existing = this.musicSettingsByMuseumId.get(museumId);
    if (existing) {
      const next = { ...existing, revision: existing.revision + 1, updatedAt: nowIso };
      this.musicSettingsByMuseumId.set(museumId, next);
      return next.revision;
    }
    const created: MuseumMusicSettingsRecord = {
      museumId,
      startOnEnter: true,
      allowVisitorControl: false,
      firstSongId: null,
      defaultVisitorVolume: 60,
      revision: 1,
      updatedAt: nowIso,
    };
    this.musicSettingsByMuseumId.set(museumId, created);
    return created.revision;
  }

  public async getUserById(userId: string): Promise<AuthenticatedUser | null> {
    const u = this.users.get(userId);
    return u ? { ...u } : null;
  }

  public async updateUserName(userId: string, name: string, updatedAt: string): Promise<boolean> {
    const u = this.users.get(userId);
    if (!u) return false;
    this.users.set(userId, { ...u, name, updatedAt });
    return true;
  }

  public async listUserSessions(userId: string, nowIso: string): Promise<UserSessionRecord[]> {
    const nowMs = Date.parse(nowIso);
    return Array.from(this.sessions.values())
      .filter((s) => s.userId === userId && Date.parse(s.expiresAt) > nowMs)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((s) => ({ ...s }));
  }

  public async deleteUserSession(userId: string, sessionId: string): Promise<boolean> {
    const s = this.sessions.get(sessionId);
    if (!s || s.userId !== userId) return false;
    this.sessions.delete(sessionId);
    return true;
  }

  public async deleteOtherUserSessions(userId: string, keepSessionId: string): Promise<number> {
    let deleted = 0;
    for (const [id, s] of Array.from(this.sessions.entries())) {
      if (s.userId === userId && id !== keepSessionId) {
        this.sessions.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }

  public async listUserAccounts(userId: string): Promise<UserAccountLinkRecord[]> {
    return Array.from(this.accounts.values())
      .filter((a) => a.userId === userId)
      .map((a) => ({ ...a }));
  }

  public async deleteUserAccountCascade(
    userId: string,
    nowIso: string,
  ): Promise<{ ownedMuseumIds: string[] }> {
    const ownedMuseumIds = Array.from(this.museums.values())
      .filter((m) => m.ownerId === userId)
      .map((m) => m.id);
    const ownedSet = new Set(ownedMuseumIds);

    for (const [uploadId, m] of Array.from(this.mediaByUploadId.entries())) {
      if (ownedSet.has(m.museumId)) {
        this.enqueueKeyInternal(m.objectKey, m.museumId, m.mediaId, "delete_account", nowIso, m.sizeBytes);
        if (m.stagingObjectKey && m.stagingObjectKey !== m.objectKey) {
          this.enqueueKeyInternal(
            m.stagingObjectKey,
            m.museumId,
            m.mediaId,
            "delete_account",
            nowIso,
            m.sizeBytes,
          );
        }
        this.mediaByUploadId.delete(uploadId);
      }
    }
    for (const [id, mem] of Array.from(this.membershipsById.entries())) {
      if (mem.userId === userId || ownedSet.has(mem.museumId)) this.membershipsById.delete(id);
    }
    for (const [id, inv] of Array.from(this.invitationsById.entries())) {
      if (inv.createdByUserId === userId || ownedSet.has(inv.museumId)) {
        this.invitationsById.delete(id);
      } else if (inv.acceptedByUserId === userId) {
        inv.acceptedByUserId = null;
      }
    }
    for (const [id, s] of Array.from(this.sharesById.entries())) {
      if (s.createdByUserId === userId || ownedSet.has(s.museumId)) this.sharesById.delete(id);
    }
    for (const museumId of ownedMuseumIds) {
      this.musicSettingsByMuseumId.delete(museumId);
      for (const [songId, s] of Array.from(this.songsById.entries())) {
        if (s.museumId === museumId) this.songsById.delete(songId);
      }
      this.museums.delete(museumId);
    }
    for (const [id, sess] of Array.from(this.sessions.entries())) {
      if (sess.userId === userId) this.sessions.delete(id);
    }
    for (const [id, acc] of Array.from(this.accounts.entries())) {
      if (acc.userId === userId) this.accounts.delete(id);
    }
    this.users.delete(userId);
    return { ownedMuseumIds };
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

  public async pruneExpiredSecurityRecords(
    nowMs: number,
    batchSize = 500,
    maxBatches = 5,
  ): Promise<{
    deletedSessions: number;
    deletedVerifications: number;
    deletedRateLimits: number;
  }> {
    const cap = Math.max(1, batchSize) * Math.max(1, maxBatches);
    let deletedRateLimits = 0;
    for (const [key, entry] of Array.from(this.rateLimits.entries())) {
      if (deletedRateLimits >= cap) break;
      if (entry.resetAtMs <= nowMs) {
        this.rateLimits.delete(key);
        deletedRateLimits += 1;
      }
    }
    return { deletedSessions: 0, deletedVerifications: 0, deletedRateLimits };
  }
}
