import type { MediaVariantName, Museum, MusicMimeType, StorageBackendKind } from "@our-museum/shared";
import type {
  AuthenticatedUser,
  ListedPrivateObject,
  MediaObjectRecord,
  MediaObjectStatus,
  MuseumInvitationRecord,
  MuseumMembershipRecord,
  MuseumMusicSettingsRecord,
  MuseumRecord,
  MuseumRepository,
  MuseumSongRecord,
  ObjectDeletionBatchResult,
  ObjectDeletionReason,
  OwnedMuseumSummary,
  PendingObjectDeletionRecord,
  PrivateObjectStore,
  ProjectStorageBreakdown,
  ReserveUploadSlotResult,
  ShareLinkRecord,
  SharedMuseumSummary,
  StoredPrivateObject,
  UserAccountLinkRecord,
  UserSessionRecord,
} from "../../api/src/core/ports.js";

/**
 * Cloudflare Workers Free adapters:
 * - `D1MuseumRepository`: serverless SQLite persistence with fenced single-use upload claims
 *   (`claim_id` + per-attempt `staging_object_key`), atomic `INSERT ... SELECT` upload creation
 *   guarded on `museums.deleting_at IS NULL`, zero-pre-SELECT deletion cascades, atomic
 *   UPSERT+RETURNING rate limits, chunked video metadata, and durable `pending_object_deletions`.
 * - `KvPrivateObjectStore`: private binary object storage accessible ONLY via Worker binding
 *   (zero public URL; 1 GB free, <= 20 MiB per stored value / <= 10 MiB per video chunk).
 */

interface MuseumRow {
  id: string;
  owner_id: string;
  title: string;
  cover_media_key: string | null;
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
  claim_id: string | null;
  staging_object_key: string | null;
  chunk_index: number | null;
  total_chunks: number | null;
  total_size_bytes: number | null;
  r2_upload_id?: string | null;
  part_etag?: string | null;
  storage_provider?: string | null;
}

interface ShareRow {
  id: string;
  museum_id: string;
  created_by_user_id: string;
  share_token_hash: string;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

interface InvitationRow {
  id: string;
  museum_id: string;
  created_by_user_id: string;
  label: string;
  token_hash: string;
  expires_at: string;
  accepted_by_user_id: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
  accepted_user_name?: string | null;
  accepted_user_email?: string | null;
}

interface MembershipRow {
  id: string;
  museum_id: string;
  user_id: string;
  role: string;
  invitation_id: string | null;
  created_at: string;
  user_name?: string | null;
  user_email?: string | null;
  user_image?: string | null;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  emailVerified: number;
  image: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SessionRow {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
}

interface AccountRow {
  id: string;
  providerId: string;
  accountId: string;
  userId: string;
  createdAt: string;
}

interface PendingDeletionRow {
  object_key: string;
  museum_id: string | null;
  media_id: string | null;
  reason: string;
  size_bytes?: number | null;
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

interface MuseumSongRow {
  id: string;
  museum_id: string;
  media_id: string;
  title: string;
  artist: string;
  duration_sec: number;
  size_bytes: number;
  mime_type: string;
  sha256: string;
  has_cover: number;
  audio_object_key: string;
  cover_object_key: string | null;
  position: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MuseumMusicSettingsRow {
  museum_id: string;
  start_on_enter: number;
  allow_visitor_control: number;
  first_song_id: string | null;
  default_visitor_volume: number;
  revision: number;
  updated_at: string;
}

function rowToMuseumSong(row: MuseumSongRow): MuseumSongRecord {
  return {
    id: row.id,
    museumId: row.museum_id,
    mediaId: row.media_id,
    title: row.title,
    artist: row.artist,
    durationSec: Number(row.duration_sec ?? 0),
    sizeBytes: Number(row.size_bytes ?? 0),
    mimeType: row.mime_type as MusicMimeType,
    sha256: row.sha256,
    hasCover: row.has_cover === 1,
    audioObjectKey: row.audio_object_key,
    coverObjectKey: row.cover_object_key ?? null,
    position: Number(row.position ?? 0),
    deletedAt: row.deleted_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToMusicSettings(row: MuseumMusicSettingsRow): MuseumMusicSettingsRecord {
  return {
    museumId: row.museum_id,
    startOnEnter: row.start_on_enter === 1,
    allowVisitorControl: row.allow_visitor_control === 1,
    firstSongId: row.first_song_id ?? null,
    defaultVisitorVolume: Number(row.default_visitor_volume ?? 60),
    revision: Number(row.revision ?? 1),
    updatedAt: row.updated_at,
  };
}

function rowToMuseum(row: MuseumRow): MuseumRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    coverMediaKey: row.cover_media_key ?? null,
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
    claimId: row.claim_id ?? null,
    stagingObjectKey: row.staging_object_key ?? null,
    chunkIndex: row.chunk_index ?? 0,
    totalChunks: row.total_chunks ?? 1,
    totalSizeBytes: row.total_size_bytes ?? null,
    r2UploadId: row.r2_upload_id ?? null,
    partEtag: row.part_etag ?? null,
    storageProvider: (row.storage_provider as StorageBackendKind | null) ?? "kv",
  };
}

function rowToShare(row: ShareRow): ShareLinkRecord {
  return {
    id: row.id,
    museumId: row.museum_id,
    createdByUserId: row.created_by_user_id,
    shareTokenHash: row.share_token_hash,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToInvitation(row: InvitationRow): MuseumInvitationRecord {
  return {
    id: row.id,
    museumId: row.museum_id,
    createdByUserId: row.created_by_user_id,
    label: row.label,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    acceptedByUserId: row.accepted_by_user_id,
    acceptedAt: row.accepted_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    acceptedUserName: row.accepted_user_name ?? null,
    acceptedUserEmail: row.accepted_user_email ?? null,
  };
}

function rowToMembership(row: MembershipRow): MuseumMembershipRecord {
  return {
    id: row.id,
    museumId: row.museum_id,
    userId: row.user_id,
    role: "viewer",
    invitationId: row.invitation_id,
    createdAt: row.created_at,
    userName: row.user_name ?? null,
    userEmail: row.user_email ?? null,
    userImage: row.user_image ?? null,
  };
}

function rowToUser(row: UserRow): AuthenticatedUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image ?? null,
    emailVerified: Boolean(row.emailVerified),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToPendingDeletion(row: PendingDeletionRow): PendingObjectDeletionRecord {
  return {
    objectKey: row.object_key,
    museumId: row.museum_id,
    mediaId: row.media_id,
    reason: row.reason as ObjectDeletionReason,
    sizeBytes: Number(row.size_bytes ?? 0),
    attempts: row.attempts,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class KvPrivateObjectStore implements PrivateObjectStore {
  public readonly backendKind = "kv" as const;
  private readonly kv: KVNamespace;

  constructor(kv: KVNamespace) {
    this.kv = kv;
  }

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await this.kv.put(key, copy.buffer, {
      metadata: { mimeType, sizeBytes: bytes.byteLength },
    });
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const res = await this.kv.getWithMetadata<{ mimeType?: string; sizeBytes?: number }>(key, {
      type: "arrayBuffer",
    });
    if (!res.value) return null;
    return {
      bytes: new Uint8Array(res.value),
      mimeType: res.metadata?.mimeType ?? "application/octet-stream",
    };
  }

  public async headObject(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null> {
    const res = await this.kv.getWithMetadata<{ mimeType?: string; sizeBytes?: number }>(key, {
      type: "arrayBuffer",
    });
    if (!res.value) return null;
    return {
      sizeBytes: res.metadata?.sizeBytes ?? res.value.byteLength,
      mimeType: res.metadata?.mimeType,
    };
  }

  public async listObjects(
    cursor?: string,
    limit = 1000,
  ): Promise<{ objects: ListedPrivateObject[]; cursor?: string; truncated: boolean }> {
    const listed = await this.kv.list<{ mimeType?: string; sizeBytes?: number }>({
      ...(cursor ? { cursor } : {}),
      limit: Math.max(1, Math.min(1000, limit)),
    });
    const nextCursor = !listed.list_complete ? listed.cursor : undefined;
    return {
      objects: listed.keys.map((k) => ({
        key: k.name,
        ...(typeof k.metadata?.sizeBytes === "number" ? { sizeBytes: k.metadata.sizeBytes } : {}),
      })),
      ...(nextCursor ? { cursor: nextCursor } : {}),
      truncated: !listed.list_complete,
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
        `INSERT INTO museums (id, owner_id, title, cover_media_key, document_json, revision, created_at, updated_at, deleting_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL)`,
      )
      .bind(
        record.id,
        record.ownerId,
        record.title,
        record.coverMediaKey ?? null,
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

  public async listOwnedMuseums(ownerId: string): Promise<OwnedMuseumSummary[]> {
    const res = await this.db
      .prepare(
        `SELECT id, title, updated_at, cover_media_key,
                json_extract(document_json, '$.theme.themeId') AS theme_id
         FROM museums
         WHERE owner_id = ?1 AND deleting_at IS NULL
         ORDER BY updated_at DESC`,
      )
      .bind(ownerId)
      .all<{
        id: string;
        title: string;
        updated_at: string;
        cover_media_key: string | null;
        theme_id: string | null;
      }>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      coverMediaKey: r.cover_media_key ?? null,
      themeId: r.theme_id ?? "white-cube",
    }));
  }

  public async listOwnedMuseumIds(ownerId: string): Promise<string[]> {
    const res = await this.db
      .prepare(`SELECT id FROM museums WHERE owner_id = ?1`)
      .bind(ownerId)
      .all<{ id: string }>();
    return (res.results ?? []).map((r) => r.id);
  }

  public async listSharedMuseums(userId: string): Promise<SharedMuseumSummary[]> {
    const res = await this.db
      .prepare(
        `SELECT m.id, m.title, m.updated_at, m.cover_media_key, m.owner_id,
                json_extract(m.document_json, '$.theme.themeId') AS theme_id,
                u.name AS owner_name
         FROM museum_memberships mem
         INNER JOIN museums m ON m.id = mem.museum_id
         INNER JOIN user u ON u.id = m.owner_id
         WHERE mem.user_id = ?1 AND m.deleting_at IS NULL
         ORDER BY m.updated_at DESC`,
      )
      .bind(userId)
      .all<{
        id: string;
        title: string;
        updated_at: string;
        cover_media_key: string | null;
        owner_id: string;
        theme_id: string | null;
        owner_name: string | null;
      }>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      title: r.title,
      updatedAt: r.updated_at,
      coverMediaKey: r.cover_media_key ?? null,
      themeId: r.theme_id ?? "white-cube",
      ownerId: r.owner_id,
      ownerName: r.owner_name ?? "Owner",
    }));
  }

  public async listSharedMuseumIds(userId: string): Promise<string[]> {
    const res = await this.db
      .prepare(`SELECT museum_id FROM museum_memberships WHERE user_id = ?1`)
      .bind(userId)
      .all<{ museum_id: string }>();
    return (res.results ?? []).map((r) => r.museum_id);
  }

  public async updateMuseum(record: MuseumRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE museums
         SET title = ?2, cover_media_key = ?3, document_json = ?4, revision = ?5, updated_at = ?6
         WHERE id = ?1 AND deleting_at IS NULL`,
      )
      .bind(
        record.id,
        record.title,
        record.coverMediaKey ?? null,
        JSON.stringify(record.document),
        record.revision,
        record.updatedAt,
      )
      .run();
  }

  public async renameMuseum(
    museumId: string,
    ownerId: string,
    title: string,
    document: Museum,
    revision: number,
    updatedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museums
         SET title = ?3, document_json = ?4, revision = ?5, updated_at = ?6
         WHERE id = ?1 AND owner_id = ?2 AND deleting_at IS NULL`,
      )
      .bind(museumId, ownerId, title, JSON.stringify(document), revision, updatedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async updateMuseumIfRevisionMatches(
    expectedRevision: number,
    record: MuseumRecord,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museums
         SET title = ?2, cover_media_key = ?3, document_json = ?4, revision = ?5, updated_at = ?6
         WHERE id = ?1 AND revision = ?7 AND deleting_at IS NULL`,
      )
      .bind(
        record.id,
        record.title,
        record.coverMediaKey ?? null,
        JSON.stringify(record.document),
        record.revision,
        record.updatedAt,
        expectedRevision,
      )
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  /**
   * Zero-pre-SELECT atomic deletion cascade inside ONE D1 transaction:
   * enqueues every `object_key` AND active `staging_object_key` directly from `media_objects`,
   * removes `media_objects` & `share_links`, and marks `museums.deleting_at`.
   */
  public async beginMuseumDeletionCascade(museumId: string, nowIso: string): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT object_key, museum_id, media_id, 'delete_museum', size_bytes, 0, NULL, ?2, ?2
           FROM media_objects
           WHERE museum_id = ?1`,
        )
        .bind(museumId, nowIso),
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT staging_object_key, museum_id, media_id, 'delete_museum', size_bytes, 0, NULL, ?2, ?2
           FROM media_objects
           WHERE museum_id = ?1
             AND staging_object_key IS NOT NULL
             AND staging_object_key != object_key`,
        )
        .bind(museumId, nowIso),
      this.db.prepare(`DELETE FROM museum_memberships WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM museum_invitations WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM share_links WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM museum_songs WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM museum_music_settings WHERE museum_id = ?1`).bind(museumId),
      this.db.prepare(`DELETE FROM media_objects WHERE museum_id = ?1`).bind(museumId),
      this.db
        .prepare(
          `UPDATE museums
           SET deleting_at = COALESCE(deleting_at, ?2),
               document_json = '{}',
               updated_at = ?2
           WHERE id = ?1`,
        )
        .bind(museumId, nowIso),
    ]);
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

  /**
   * Single-statement atomic project-wide storage reservation guarded on BOTH:
   *  1) `museums.deleting_at IS NULL`, AND
   *  2) `(active media_objects bytes across ALL museums + pending_object_deletions bytes + new sizeBytes) <= effectiveBudgetBytes`.
   *
   * Two concurrent uploads (same museum or different museums) can NEVER reserve the same remaining capacity.
   */
  public async reserveMediaUploadSlot(
    record: MediaObjectRecord,
    nowMs: number,
    effectiveBudgetBytes: number,
  ): Promise<ReserveUploadSlotResult> {
    const res = await this.db
      .prepare(
        `INSERT INTO media_objects
          (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes,
           width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms,
           claim_expires_at_ms, claim_id, staging_object_key, chunk_index, total_chunks, total_size_bytes,
           r2_upload_id, part_etag, storage_provider)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24
         WHERE EXISTS (
           SELECT 1 FROM museums WHERE id = ?2 AND deleting_at IS NULL
         )
         AND (
           COALESCE((SELECT SUM(size_bytes) FROM media_objects WHERE status = 'ready' OR expires_at_ms > ?25), 0)
           + COALESCE((SELECT SUM(size_bytes) FROM pending_object_deletions), 0)
           + ?8
         ) <= ?26`,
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
        record.claimId ?? null,
        record.stagingObjectKey ?? null,
        record.chunkIndex ?? 0,
        record.totalChunks ?? 1,
        record.totalSizeBytes ?? null,
        record.r2UploadId ?? null,
        record.partEtag ?? null,
        record.storageProvider ?? "kv",
        nowMs,
        effectiveBudgetBytes,
      )
      .run();

    if ((res.meta?.changes ?? 0) > 0) return "reserved";
    const activeMuseum = await this.getMuseum(record.museumId);
    return activeMuseum ? "budget_exceeded" : "museum_inactive";
  }

  /**
   * Single-statement atomic `INSERT ... SELECT` guarded on `museums.deleting_at IS NULL`.
   * Cannot create an orphan media row if `beginMuseumDeletionCascade()` runs concurrently.
   */
  public async createMediaObjectIfMuseumActive(record: MediaObjectRecord): Promise<boolean> {
    const res = await this.db
      .prepare(
        `INSERT INTO media_objects
          (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes,
           width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms,
           claim_expires_at_ms, claim_id, staging_object_key, chunk_index, total_chunks, total_size_bytes,
           r2_upload_id, part_etag, storage_provider)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24
         WHERE EXISTS (
           SELECT 1 FROM museums WHERE id = ?2 AND deleting_at IS NULL
         )`,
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
        record.claimId ?? null,
        record.stagingObjectKey ?? null,
        record.chunkIndex ?? 0,
        record.totalChunks ?? 1,
        record.totalSizeBytes ?? null,
        record.r2UploadId ?? null,
        record.partEtag ?? null,
        record.storageProvider ?? "kv",
      )
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async createMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO media_objects
          (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes,
           width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms,
           claim_expires_at_ms, claim_id, staging_object_key, chunk_index, total_chunks, total_size_bytes,
           r2_upload_id, part_etag, storage_provider)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24)`,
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
        record.claimId ?? null,
        record.stagingObjectKey ?? null,
        record.chunkIndex ?? 0,
        record.totalChunks ?? 1,
        record.totalSizeBytes ?? null,
        record.r2UploadId ?? null,
        record.partEtag ?? null,
        record.storageProvider ?? "kv",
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
      .prepare(
        `SELECT * FROM media_objects
         WHERE museum_id = ?1 AND media_id = ?2
         ORDER BY variant ASC, chunk_index ASC, created_at ASC`,
      )
      .bind(museumId, mediaId)
      .all<MediaRow>();
    return (res.results ?? []).map(rowToMedia);
  }

  public async sumActiveMuseumMediaBytes(museumId: string, nowMs: number): Promise<number> {
    const row = await this.db
      .prepare(
        `SELECT
           COALESCE((SELECT SUM(size_bytes) FROM media_objects WHERE museum_id = ?1 AND (status = 'ready' OR expires_at_ms > ?2)), 0)
           + COALESCE((SELECT SUM(size_bytes) FROM pending_object_deletions WHERE museum_id = ?1), 0)
           AS total`,
      )
      .bind(museumId, nowMs)
      .first<{ total: number }>();
    return Number(row?.total ?? 0);
  }

  public async getProjectStorageBreakdown(
    nowMs: number,
    museumId?: string,
  ): Promise<ProjectStorageBreakdown> {
    const projRow = await this.db
      .prepare(
        `SELECT
           COALESCE((SELECT SUM(size_bytes) FROM media_objects WHERE status = 'ready'), 0) AS stored_bytes,
           COALESCE((SELECT SUM(size_bytes) FROM media_objects WHERE status != 'ready' AND expires_at_ms > ?1), 0) AS pending_bytes,
           COALESCE((SELECT SUM(size_bytes) FROM pending_object_deletions), 0) AS pending_del_bytes,
           COALESCE((SELECT COUNT(*) FROM museums WHERE deleting_at IS NULL), 0) AS museum_count`,
      )
      .bind(nowMs)
      .first<{
        stored_bytes: number;
        pending_bytes: number;
        pending_del_bytes: number;
        museum_count: number;
      }>();

    const projectStoredBytes = Number(projRow?.stored_bytes ?? 0);
    const projectPendingBytes = Number(projRow?.pending_bytes ?? 0);
    const projectPendingDeletionBytes = Number(projRow?.pending_del_bytes ?? 0);
    const projectUsedBytes =
      projectStoredBytes + projectPendingBytes + projectPendingDeletionBytes;
    const museumCount = Number(projRow?.museum_count ?? 0);

    if (museumId !== undefined) {
      const museumUsedBytes = await this.sumActiveMuseumMediaBytes(museumId, nowMs);
      return {
        projectStoredBytes,
        projectPendingBytes,
        projectPendingDeletionBytes,
        projectUsedBytes,
        museumCount,
        museumUsedBytes,
      };
    }

    return {
      projectStoredBytes,
      projectPendingBytes,
      projectPendingDeletionBytes,
      projectUsedBytes,
      museumCount,
    };
  }

  public async getUserStorageBreakdown(
    ownerId: string,
    nowMs: number,
    museumId?: string,
  ): Promise<ProjectStorageBreakdown> {
    const row = await this.db
      .prepare(
        `SELECT
           COALESCE((
             SELECT SUM(mo.size_bytes)
             FROM media_objects mo
             INNER JOIN museums m ON m.id = mo.museum_id
             WHERE m.owner_id = ?1 AND m.deleting_at IS NULL AND mo.status = 'ready'
           ), 0) AS stored_bytes,
           COALESCE((
             SELECT SUM(mo.size_bytes)
             FROM media_objects mo
             INNER JOIN museums m ON m.id = mo.museum_id
             WHERE m.owner_id = ?1 AND m.deleting_at IS NULL AND mo.status != 'ready' AND mo.expires_at_ms > ?2
           ), 0) AS pending_bytes,
           COALESCE((
             SELECT SUM(pd.size_bytes)
             FROM pending_object_deletions pd
             INNER JOIN museums m ON m.id = pd.museum_id
             WHERE m.owner_id = ?1
           ), 0) AS pending_del_bytes,
           COALESCE((
             SELECT COUNT(*) FROM museums WHERE owner_id = ?1 AND deleting_at IS NULL
           ), 0) AS museum_count`,
      )
      .bind(ownerId, nowMs)
      .first<{
        stored_bytes: number;
        pending_bytes: number;
        pending_del_bytes: number;
        museum_count: number;
      }>();

    const projectStoredBytes = Number(row?.stored_bytes ?? 0);
    const projectPendingBytes = Number(row?.pending_bytes ?? 0);
    const projectPendingDeletionBytes = Number(row?.pending_del_bytes ?? 0);
    const projectUsedBytes =
      projectStoredBytes + projectPendingBytes + projectPendingDeletionBytes;
    const museumCount = Number(row?.museum_count ?? 0);

    if (museumId !== undefined) {
      const museumUsedBytes = await this.sumActiveMuseumMediaBytes(museumId, nowMs);
      return {
        projectStoredBytes,
        projectPendingBytes,
        projectPendingDeletionBytes,
        projectUsedBytes,
        museumCount,
        museumUsedBytes,
      };
    }

    return {
      projectStoredBytes,
      projectPendingBytes,
      projectPendingDeletionBytes,
      projectUsedBytes,
      museumCount,
    };
  }

  public async listAllTrackedObjectKeys(): Promise<Set<string>> {
    const [mediaRes, delRes] = await Promise.all([
      this.db
        .prepare(`SELECT object_key, staging_object_key FROM media_objects`)
        .all<{ object_key: string; staging_object_key: string | null }>(),
      this.db
        .prepare(`SELECT object_key FROM pending_object_deletions`)
        .all<{ object_key: string }>(),
    ]);
    const keys = new Set<string>();
    for (const r of mediaRes.results ?? []) {
      keys.add(r.object_key);
      if (r.staging_object_key) keys.add(r.staging_object_key);
    }
    for (const r of delRes.results ?? []) {
      keys.add(r.object_key);
    }
    return keys;
  }

  public async cancelUnfinalizedUpload(
    uploadId: string,
    museumId: string,
    nowIso: string,
  ): Promise<{ cancelled: boolean; enqueuedKeys: string[]; r2UploadId: string | null }> {
    const existing = await this.getMediaObjectByUploadId(uploadId);
    if (!existing || existing.museumId !== museumId || existing.status === "ready") {
      return { cancelled: false, enqueuedKeys: [], r2UploadId: null };
    }
    const enqueuedKeys: string[] = [];
    const stmts: D1PreparedStatement[] = [];
    if (existing.status === "uploaded" || existing.status === "uploading") {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
             SELECT object_key, museum_id, media_id, 'cancelled_upload', size_bytes, 0, NULL, ?3, ?3
             FROM media_objects
             WHERE upload_id = ?1 AND museum_id = ?2 AND status != 'ready'`,
          )
          .bind(uploadId, museumId, nowIso),
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
             SELECT staging_object_key, museum_id, media_id, 'cancelled_upload', size_bytes, 0, NULL, ?3, ?3
             FROM media_objects
             WHERE upload_id = ?1 AND museum_id = ?2 AND status != 'ready'
               AND staging_object_key IS NOT NULL AND staging_object_key != object_key`,
          )
          .bind(uploadId, museumId, nowIso),
      );
      enqueuedKeys.push(existing.objectKey);
      if (existing.stagingObjectKey && existing.stagingObjectKey !== existing.objectKey) {
        enqueuedKeys.push(existing.stagingObjectKey);
      }
    }
    stmts.push(
      this.db
        .prepare(`DELETE FROM media_objects WHERE upload_id = ?1 AND museum_id = ?2 AND status != 'ready'`)
        .bind(uploadId, museumId),
    );
    const results = await this.db.batch(stmts);
    const delResult = results[results.length - 1];
    const cancelled = (delResult?.meta?.changes ?? 0) > 0;
    return {
      cancelled,
      enqueuedKeys: cancelled ? enqueuedKeys : [],
      r2UploadId: cancelled ? (existing.r2UploadId ?? null) : null,
    };
  }

  public async updateMediaObject(record: MediaObjectRecord): Promise<void> {
    await this.db
      .prepare(
        `UPDATE media_objects
         SET status = ?2, mime_type = ?3, size_bytes = ?4, width = ?5, height = ?6,
             sha256 = ?7, exif_stripped = ?8, metadata_sanitized = ?9,
             claim_expires_at_ms = ?10, claim_id = ?11, staging_object_key = ?12,
             r2_upload_id = ?13, part_etag = ?14,
             object_key = ?15, chunk_index = ?16, total_chunks = ?17, total_size_bytes = ?18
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
        record.claimId ?? null,
        record.stagingObjectKey ?? null,
        record.r2UploadId ?? null,
        record.partEtag ?? null,
        record.objectKey,
        record.chunkIndex ?? 0,
        record.totalChunks ?? 1,
        record.totalSizeBytes ?? null,
      )
      .run();
  }

  /**
   * Atomically claims a `pending` upload (or reclaims an expired `uploading` lease) with a unique
   * `claimId` and per-attempt `stagingObjectKey`, queuing any abandoned previous staging key inside
   * the same D1 batch transaction.
   */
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
    const claimExpiresAtMs = nowMs + leaseMs;
    const results = await this.db.batch([
      // If reclaiming an expired `uploading` attempt, preserve its abandoned staging key for deletion
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT staging_object_key, museum_id, media_id, 'superseded_staging', size_bytes, 0, NULL, ?5, ?5
           FROM media_objects
           WHERE upload_id = ?1
             AND museum_id = ?2
             AND object_key = ?3
             AND expires_at_ms > ?4
             AND status = 'uploading'
             AND claim_expires_at_ms IS NOT NULL
             AND claim_expires_at_ms <= ?4
             AND staging_object_key IS NOT NULL`,
        )
        .bind(uploadId, museumId, objectKey, nowMs, nowIso),
      this.db
        .prepare(
          `UPDATE media_objects
           SET status = 'uploading',
               claim_id = ?5,
               claim_expires_at_ms = ?6,
               staging_object_key = ?7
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
        .bind(uploadId, museumId, objectKey, nowMs, claimId, claimExpiresAtMs, stagingObjectKey),
    ]);

    const updateRes = results[1] as D1Result<MediaRow> | undefined;
    const row = updateRes?.results?.[0];
    if (row) return rowToMedia(row);

    // Fallback check for D1 engines where batch UPDATE RETURNING reports changes via meta
    if ((updateRes?.meta?.changes ?? 0) > 0) {
      const fetched = await this.getMediaObjectByUploadId(uploadId);
      if (fetched && fetched.claimId === claimId) return fetched;
    }
    return null;
  }

  public async renewUploadClaim(
    uploadId: string,
    claimId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE media_objects
         SET claim_expires_at_ms = ?3
         WHERE upload_id = ?1 AND status = 'uploading' AND claim_id = ?2`,
      )
      .bind(uploadId, claimId, nowMs + leaseMs)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async releaseUploadClaim(uploadId: string, claimId: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE media_objects
         SET status = 'pending',
             claim_id = NULL,
             claim_expires_at_ms = NULL,
             staging_object_key = NULL
         WHERE upload_id = ?1 AND status = 'uploading' AND claim_id = ?2`,
      )
      .bind(uploadId, claimId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async completeClaimedUpload(
    record: MediaObjectRecord,
    claimId: string,
    finalObjectKey: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE media_objects
         SET status = 'uploaded',
             object_key = ?9,
             mime_type = ?2,
             size_bytes = ?3,
             width = ?4,
             height = ?5,
             sha256 = ?6,
             exif_stripped = ?7,
             metadata_sanitized = ?8,
             part_etag = ?11,
             claim_id = NULL,
             claim_expires_at_ms = NULL,
             staging_object_key = NULL
         WHERE upload_id = ?1 AND status = 'uploading' AND claim_id = ?10`,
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
        finalObjectKey,
        claimId,
        record.partEtag ?? null,
      )
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  /**
   * Zero-pre-SELECT atomic deletion for an individual `(museumId, mediaId)`.
   */
  public async enqueueMediaDeletionByMediaId(
    museumId: string,
    mediaId: string,
    nowIso: string,
  ): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT object_key, museum_id, media_id, 'delete_media', size_bytes, 0, NULL, ?3, ?3
           FROM media_objects
           WHERE museum_id = ?1 AND media_id = ?2`,
        )
        .bind(museumId, mediaId, nowIso),
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT staging_object_key, museum_id, media_id, 'delete_media', size_bytes, 0, NULL, ?3, ?3
           FROM media_objects
           WHERE museum_id = ?1
             AND media_id = ?2
             AND staging_object_key IS NOT NULL
             AND staging_object_key != object_key`,
        )
        .bind(museumId, mediaId, nowIso),
      this.db
        .prepare(`DELETE FROM media_objects WHERE museum_id = ?1 AND media_id = ?2`)
        .bind(museumId, mediaId),
    ]);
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
    if (items.length === 0) return [];
    const CHUNK = 50;
    for (let i = 0; i < items.length; i += CHUNK) {
      const slice = items.slice(i, i + CHUNK);
      const stmts: D1PreparedStatement[] = slice.map((item) =>
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, NULL, ?6, ?6)`,
          )
          .bind(item.objectKey, item.museumId, item.mediaId, reason, item.sizeBytes ?? 0, nowIso),
      );
      const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO pending_object_deletions
              (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
             SELECT staging_object_key, museum_id, media_id, ?${slice.length + 1}, size_bytes, 0, NULL, ?${slice.length + 2}, ?${slice.length + 2}
             FROM media_objects
             WHERE upload_id IN (${placeholders})
               AND staging_object_key IS NOT NULL
               AND staging_object_key != object_key`,
          )
          .bind(...slice.map((s) => s.uploadId), reason, nowIso),
      );
      stmts.push(
        this.db
          .prepare(`DELETE FROM media_objects WHERE upload_id IN (${placeholders})`)
          .bind(...slice.map((s) => s.uploadId)),
      );
      await this.db.batch(stmts);
    }
    return items.map((i) => i.objectKey);
  }

  public async listExpiredR2Multiparts(
    nowMs: number,
    batchSize = 100,
  ): Promise<Array<{ objectKey: string; r2UploadId: string }>> {
    const limit = Math.max(1, Math.min(200, Math.floor(batchSize)));
    const rows = await this.db
      .prepare(
        `SELECT object_key, r2_upload_id
         FROM media_objects
         WHERE status != 'ready' AND expires_at_ms <= ?1 AND r2_upload_id IS NOT NULL
         ORDER BY expires_at_ms ASC, upload_id ASC
         LIMIT ?2`,
      )
      .bind(nowMs, limit)
      .all<Record<string, unknown>>();
    return (rows.results ?? [])
      .filter((r) => typeof r.r2_upload_id === "string" && r.r2_upload_id.length > 0)
      .map((r) => ({
        objectKey: String(r.object_key),
        r2UploadId: String(r.r2_upload_id),
      }));
  }

  /**
   * Zero-pre-SELECT atomic batched enqueue of expired unfinalized uploads inside ONE D1 transaction.
   * Both `INSERT`s and `DELETE` target the exact same deterministic `LIMIT ?` batch.
   */
  public async enqueueExpiredUnfinalizedUploads(
    nowMs: number,
    nowIso: string,
    batchSize = 100,
  ): Promise<number> {
    const limit = Math.max(1, Math.min(200, Math.floor(batchSize)));
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT object_key, museum_id, media_id, 'expired_upload',
                  CASE WHEN status = 'pending' THEN 0 ELSE size_bytes END,
                  0, NULL, ?3, ?3
           FROM media_objects
           WHERE upload_id IN (
             SELECT upload_id FROM media_objects
             WHERE status != 'ready' AND expires_at_ms <= ?1
             ORDER BY expires_at_ms ASC, upload_id ASC
             LIMIT ?2
           )`,
        )
        .bind(nowMs, limit, nowIso),
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT staging_object_key, museum_id, media_id, 'expired_upload', size_bytes, 0, NULL, ?3, ?3
           FROM media_objects
           WHERE upload_id IN (
             SELECT upload_id FROM media_objects
             WHERE status != 'ready' AND expires_at_ms <= ?1
             ORDER BY expires_at_ms ASC, upload_id ASC
             LIMIT ?2
           )
             AND staging_object_key IS NOT NULL
             AND staging_object_key != object_key`,
        )
        .bind(nowMs, limit, nowIso),
      this.db
        .prepare(
          `DELETE FROM media_objects
           WHERE upload_id IN (
             SELECT upload_id FROM media_objects
             WHERE status != 'ready' AND expires_at_ms <= ?1
             ORDER BY expires_at_ms ASC, upload_id ASC
             LIMIT ?2
           )`,
        )
        .bind(nowMs, limit),
    ]);
    return results[2]?.meta?.changes ?? 0;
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
    if (items.length === 0) return;
    const stmts = items.map((item) =>
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 0, NULL, ?6, ?6)`,
        )
        .bind(item.objectKey, item.museumId, item.mediaId, item.reason, item.sizeBytes ?? 0, nowIso),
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

  public async countPendingObjectDeletions(museumId?: string, mediaId?: string): Promise<number> {
    if (museumId !== undefined && mediaId !== undefined) {
      const row = await this.db
        .prepare(
          `SELECT COUNT(*) as c FROM pending_object_deletions WHERE museum_id = ?1 AND media_id = ?2`,
        )
        .bind(museumId, mediaId)
        .first<{ c: number }>();
      return Number(row?.c ?? 0);
    }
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

  public async createShareLink(record: ShareLinkRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO share_links
          (id, museum_id, created_by_user_id, share_token_hash, expires_at, revoked_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        record.id,
        record.museumId,
        record.createdByUserId,
        record.shareTokenHash,
        record.expiresAt,
        record.revokedAt,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  public async listShareLinksForMuseum(museumId: string): Promise<ShareLinkRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT * FROM share_links
         WHERE museum_id = ?1 AND revoked_at IS NULL
         ORDER BY created_at DESC`,
      )
      .bind(museumId)
      .all<ShareRow>();
    return (res.results ?? []).map(rowToShare);
  }

  public async countActiveShareLinksForMuseum(museumId: string, nowIso: string): Promise<number> {
    const row = await this.db
      .prepare(
        `SELECT COUNT(*) as c FROM share_links
         WHERE museum_id = ?1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2)`,
      )
      .bind(museumId, nowIso)
      .first<{ c: number }>();
    return Number(row?.c ?? 0);
  }

  public async getShareLinkById(linkId: string): Promise<ShareLinkRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM share_links WHERE id = ?1`)
      .bind(linkId)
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

  public async revokeShareLinkById(
    museumId: string,
    linkId: string,
    revokedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE share_links SET revoked_at = ?3, updated_at = ?3
         WHERE id = ?1 AND museum_id = ?2 AND revoked_at IS NULL`,
      )
      .bind(linkId, museumId, revokedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async createInvitation(record: MuseumInvitationRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO museum_invitations
          (id, museum_id, created_by_user_id, label, token_hash, expires_at,
           accepted_by_user_id, accepted_at, revoked_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        record.id,
        record.museumId,
        record.createdByUserId,
        record.label,
        record.tokenHash,
        record.expiresAt,
        record.acceptedByUserId,
        record.acceptedAt,
        record.revokedAt,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  public async listInvitationsForMuseum(museumId: string): Promise<MuseumInvitationRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT i.*, u.name AS accepted_user_name, u.email AS accepted_user_email
         FROM museum_invitations i
         LEFT JOIN user u ON u.id = i.accepted_by_user_id
         WHERE i.museum_id = ?1 AND i.revoked_at IS NULL
         ORDER BY i.created_at DESC`,
      )
      .bind(museumId)
      .all<InvitationRow>();
    return (res.results ?? []).map(rowToInvitation);
  }

  public async getInvitationById(invitationId: string): Promise<MuseumInvitationRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museum_invitations WHERE id = ?1`)
      .bind(invitationId)
      .first<InvitationRow>();
    return row ? rowToInvitation(row) : null;
  }

  public async getInvitationByTokenHash(tokenHash: string): Promise<MuseumInvitationRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museum_invitations WHERE token_hash = ?1`)
      .bind(tokenHash)
      .first<InvitationRow>();
    return row ? rowToInvitation(row) : null;
  }

  public async acceptInvitationAtomic(
    invitationId: string,
    museumId: string,
    userId: string,
    membershipId: string,
    nowIso: string,
  ): Promise<"accepted" | "already_member" | "unavailable"> {
    const existing = await this.getMembership(museumId, userId);
    if (existing) {
      return "already_member";
    }
    const claimRes = await this.db
      .prepare(
        `UPDATE museum_invitations
         SET accepted_by_user_id = ?3, accepted_at = ?4, updated_at = ?4
         WHERE id = ?1
           AND museum_id = ?2
           AND accepted_at IS NULL
           AND revoked_at IS NULL
           AND expires_at > ?4
           AND EXISTS (SELECT 1 FROM museums WHERE id = ?2 AND deleting_at IS NULL)`,
      )
      .bind(invitationId, museumId, userId, nowIso)
      .run();
    if ((claimRes.meta?.changes ?? 0) === 0) {
      return "unavailable";
    }
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO museum_memberships (id, museum_id, user_id, role, invitation_id, created_at)
         VALUES (?1, ?2, ?3, 'viewer', ?4, ?5)`,
      )
      .bind(membershipId, museumId, userId, invitationId, nowIso)
      .run();
    return "accepted";
  }

  public async revokeInvitation(
    museumId: string,
    invitationId: string,
    revokedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museum_invitations SET revoked_at = ?3, updated_at = ?3
         WHERE id = ?1 AND museum_id = ?2 AND revoked_at IS NULL`,
      )
      .bind(invitationId, museumId, revokedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async listMembershipsForMuseum(museumId: string): Promise<MuseumMembershipRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT m.*, u.name AS user_name, u.email AS user_email, u.image AS user_image
         FROM museum_memberships m
         INNER JOIN user u ON u.id = m.user_id
         WHERE m.museum_id = ?1
         ORDER BY m.created_at DESC`,
      )
      .bind(museumId)
      .all<MembershipRow>();
    return (res.results ?? []).map(rowToMembership);
  }

  public async getMembership(
    museumId: string,
    userId: string,
  ): Promise<MuseumMembershipRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museum_memberships WHERE museum_id = ?1 AND user_id = ?2`)
      .bind(museumId, userId)
      .first<MembershipRow>();
    return row ? rowToMembership(row) : null;
  }

  public async deleteMembership(museumId: string, userId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM museum_memberships WHERE museum_id = ?1 AND user_id = ?2`)
      .bind(museumId, userId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async deleteMembershipByInvitationId(
    museumId: string,
    invitationId: string,
  ): Promise<string | null> {
    const row = await this.db
      .prepare(
        `SELECT user_id FROM museum_memberships WHERE museum_id = ?1 AND invitation_id = ?2`,
      )
      .bind(museumId, invitationId)
      .first<{ user_id: string }>();
    if (!row) return null;
    await this.db
      .prepare(`DELETE FROM museum_memberships WHERE museum_id = ?1 AND invitation_id = ?2`)
      .bind(museumId, invitationId)
      .run();
    return row.user_id;
  }

  public async listMuseumSongs(
    museumId: string,
    options?: { includeDeleted?: boolean },
  ): Promise<MuseumSongRecord[]> {
    const sql = options?.includeDeleted
      ? `SELECT * FROM museum_songs WHERE museum_id = ?1 ORDER BY position ASC, created_at ASC`
      : `SELECT * FROM museum_songs WHERE museum_id = ?1 AND deleted_at IS NULL ORDER BY position ASC, created_at ASC`;
    const res = await this.db.prepare(sql).bind(museumId).all<MuseumSongRow>();
    return (res.results ?? []).map(rowToMuseumSong);
  }

  public async getMuseumSongById(
    museumId: string,
    songId: string,
  ): Promise<MuseumSongRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museum_songs WHERE id = ?1 AND museum_id = ?2`)
      .bind(songId, museumId)
      .first<MuseumSongRow>();
    return row ? rowToMuseumSong(row) : null;
  }

  public async getMuseumSongBySha256(
    museumId: string,
    sha256: string,
  ): Promise<MuseumSongRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM museum_songs
         WHERE museum_id = ?1 AND lower(sha256) = lower(?2) AND deleted_at IS NULL
         LIMIT 1`,
      )
      .bind(museumId, sha256)
      .first<MuseumSongRow>();
    return row ? rowToMuseumSong(row) : null;
  }

  public async createMuseumSong(record: MuseumSongRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO museum_songs
          (id, museum_id, media_id, title, artist, duration_sec, size_bytes, mime_type,
           sha256, has_cover, audio_object_key, cover_object_key, position, deleted_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
      )
      .bind(
        record.id,
        record.museumId,
        record.mediaId,
        record.title,
        record.artist,
        record.durationSec,
        record.sizeBytes,
        record.mimeType,
        record.sha256.toLowerCase(),
        record.hasCover ? 1 : 0,
        record.audioObjectKey,
        record.coverObjectKey ?? null,
        record.position,
        record.deletedAt ?? null,
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  public async updateMuseumSongMeta(
    museumId: string,
    songId: string,
    title: string,
    artist: string,
    updatedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museum_songs
         SET title = ?3, artist = ?4, updated_at = ?5
         WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NULL`,
      )
      .bind(songId, museumId, title, artist, updatedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async reorderMuseumSongs(
    museumId: string,
    orderedSongIds: readonly string[],
    updatedAt: string,
  ): Promise<void> {
    if (orderedSongIds.length === 0) return;
    const stmts = orderedSongIds.map((songId, idx) =>
      this.db
        .prepare(
          `UPDATE museum_songs
           SET position = ?3, updated_at = ?4
           WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NULL`,
        )
        .bind(songId, museumId, idx, updatedAt),
    );
    await this.db.batch(stmts);
  }

  public async softDeleteMuseumSong(
    museumId: string,
    songId: string,
    deletedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museum_songs
         SET deleted_at = ?3, updated_at = ?3
         WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NULL`,
      )
      .bind(songId, museumId, deletedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async restoreMuseumSong(
    museumId: string,
    songId: string,
    updatedAt: string,
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE museum_songs
         SET deleted_at = NULL, updated_at = ?3
         WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NOT NULL`,
      )
      .bind(songId, museumId, updatedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async purgeSoftDeletedMuseumSong(
    museumId: string,
    songId: string,
  ): Promise<MuseumSongRecord | null> {
    const existing = await this.db
      .prepare(
        `SELECT * FROM museum_songs
         WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NOT NULL`,
      )
      .bind(songId, museumId)
      .first<MuseumSongRow>();
    if (!existing) return null;
    const res = await this.db
      .prepare(
        `DELETE FROM museum_songs
         WHERE id = ?1 AND museum_id = ?2 AND deleted_at IS NOT NULL`,
      )
      .bind(songId, museumId)
      .run();
    if ((res.meta?.changes ?? 0) === 0) return null;
    return rowToMuseumSong(existing);
  }

  public async listExpiredSoftDeletedSongs(
    olderThanIso: string,
    limit = 100,
  ): Promise<MuseumSongRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const res = await this.db
      .prepare(
        `SELECT * FROM museum_songs
         WHERE deleted_at IS NOT NULL AND deleted_at <= ?1
         ORDER BY deleted_at ASC
         LIMIT ?2`,
      )
      .bind(olderThanIso, safeLimit)
      .all<MuseumSongRow>();
    return (res.results ?? []).map(rowToMuseumSong);
  }

  public async getMuseumMusicSettings(
    museumId: string,
  ): Promise<MuseumMusicSettingsRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM museum_music_settings WHERE museum_id = ?1`)
      .bind(museumId)
      .first<MuseumMusicSettingsRow>();
    return row ? rowToMusicSettings(row) : null;
  }

  public async upsertMuseumMusicSettings(
    record: MuseumMusicSettingsRecord,
  ): Promise<MuseumMusicSettingsRecord> {
    const row = await this.db
      .prepare(
        `INSERT INTO museum_music_settings
          (museum_id, start_on_enter, allow_visitor_control, first_song_id, default_visitor_volume, revision, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)
         ON CONFLICT(museum_id) DO UPDATE SET
           start_on_enter = excluded.start_on_enter,
           allow_visitor_control = excluded.allow_visitor_control,
           first_song_id = excluded.first_song_id,
           default_visitor_volume = excluded.default_visitor_volume,
           revision = museum_music_settings.revision + 1,
           updated_at = excluded.updated_at
         RETURNING *`,
      )
      .bind(
        record.museumId,
        record.startOnEnter ? 1 : 0,
        record.allowVisitorControl ? 1 : 0,
        record.firstSongId ?? null,
        record.defaultVisitorVolume,
        record.updatedAt,
      )
      .first<MuseumMusicSettingsRow>();
    if (!row) {
      return { ...record, revision: Math.max(1, record.revision) };
    }
    return rowToMusicSettings(row);
  }

  public async bumpMuseumMusicRevision(museumId: string, nowIso: string): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO museum_music_settings
          (museum_id, start_on_enter, allow_visitor_control, first_song_id, default_visitor_volume, revision, updated_at)
         VALUES (?1, 1, 0, NULL, 60, 1, ?2)
         ON CONFLICT(museum_id) DO UPDATE SET
           revision = museum_music_settings.revision + 1,
           updated_at = excluded.updated_at
         RETURNING revision`,
      )
      .bind(museumId, nowIso)
      .first<{ revision: number }>();
    return Number(row?.revision ?? 1);
  }

  public async getUserById(userId: string): Promise<AuthenticatedUser | null> {
    const row = await this.db
      .prepare(`SELECT id, name, email, emailVerified, image, createdAt, updatedAt FROM user WHERE id = ?1`)
      .bind(userId)
      .first<UserRow>();
    return row ? rowToUser(row) : null;
  }

  public async updateUserName(userId: string, name: string, updatedAt: string): Promise<boolean> {
    const res = await this.db
      .prepare(`UPDATE user SET name = ?2, updatedAt = ?3 WHERE id = ?1`)
      .bind(userId, name, updatedAt)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async listUserSessions(userId: string, nowIso: string): Promise<UserSessionRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT id, userId, expiresAt, createdAt, updatedAt, ipAddress, userAgent
         FROM session
         WHERE userId = ?1 AND expiresAt > ?2
         ORDER BY updatedAt DESC`,
      )
      .bind(userId, nowIso)
      .all<SessionRow>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      userId: r.userId,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      ipAddress: r.ipAddress ?? null,
      userAgent: r.userAgent ?? null,
    }));
  }

  public async deleteUserSession(userId: string, sessionId: string): Promise<boolean> {
    const res = await this.db
      .prepare(`DELETE FROM session WHERE id = ?1 AND userId = ?2`)
      .bind(sessionId, userId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
  }

  public async deleteOtherUserSessions(userId: string, keepSessionId: string): Promise<number> {
    const res = await this.db
      .prepare(`DELETE FROM session WHERE userId = ?1 AND id != ?2`)
      .bind(userId, keepSessionId)
      .run();
    return res.meta?.changes ?? 0;
  }

  public async listUserAccounts(userId: string): Promise<UserAccountLinkRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT id, providerId, accountId, userId, createdAt
         FROM account
         WHERE userId = ?1
         ORDER BY createdAt ASC`,
      )
      .bind(userId)
      .all<AccountRow>();
    return (res.results ?? []).map((r) => ({
      id: r.id,
      providerId: r.providerId,
      accountId: r.accountId,
      userId: r.userId,
      createdAt: r.createdAt,
    }));
  }

  /**
   * Atomically enqueues ONLY this user's owned museums' private media files into `pending_object_deletions`,
   * then removes all child rows before parent rows in ONE D1 batch transaction so no other user's data
   * or media is ever touched and the deleted user's data becomes immediately inaccessible.
   */
  public async deleteUserAccountCascade(
    userId: string,
    nowIso: string,
  ): Promise<{ ownedMuseumIds: string[] }> {
    const ownedMuseumIds = await this.listOwnedMuseumIds(userId);
    await this.db.batch([
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT mo.object_key, mo.museum_id, mo.media_id, 'delete_account', mo.size_bytes, 0, NULL, ?2, ?2
           FROM media_objects mo
           INNER JOIN museums m ON m.id = mo.museum_id
           WHERE m.owner_id = ?1`,
        )
        .bind(userId, nowIso),
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pending_object_deletions
            (object_key, museum_id, media_id, reason, size_bytes, attempts, last_error, created_at, updated_at)
           SELECT mo.staging_object_key, mo.museum_id, mo.media_id, 'delete_account', mo.size_bytes, 0, NULL, ?2, ?2
           FROM media_objects mo
           INNER JOIN museums m ON m.id = mo.museum_id
           WHERE m.owner_id = ?1
             AND mo.staging_object_key IS NOT NULL
             AND mo.staging_object_key != mo.object_key`,
        )
        .bind(userId, nowIso),
      this.db
        .prepare(
          `DELETE FROM museum_memberships
           WHERE user_id = ?1 OR museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `UPDATE museum_invitations SET accepted_by_user_id = NULL WHERE accepted_by_user_id = ?1`,
        )
        .bind(userId),
      this.db
        .prepare(
          `DELETE FROM museum_invitations
           WHERE created_by_user_id = ?1 OR museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `DELETE FROM share_links
           WHERE created_by_user_id = ?1 OR museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `DELETE FROM museum_songs WHERE museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `DELETE FROM museum_music_settings WHERE museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db
        .prepare(
          `DELETE FROM media_objects WHERE museum_id IN (SELECT id FROM museums WHERE owner_id = ?1)`,
        )
        .bind(userId),
      this.db.prepare(`DELETE FROM museums WHERE owner_id = ?1`).bind(userId),
      this.db.prepare(`DELETE FROM session WHERE userId = ?1`).bind(userId),
      this.db.prepare(`DELETE FROM account WHERE userId = ?1`).bind(userId),
      this.db.prepare(`DELETE FROM user WHERE id = ?1`).bind(userId),
    ]);
    return { ownedMuseumIds };
  }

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

  /**
   * Bounded-batch cleanup of expired Better Auth `session` & `verification` rows and expired
   * `rate_limits` rows, invoked from the 6-hour scheduled cron. Never touches unexpired rows.
   */
  public async pruneExpiredSecurityRecords(
    nowMs: number,
    batchSize = 500,
    maxBatches = 5,
  ): Promise<{
    deletedSessions: number;
    deletedVerifications: number;
    deletedRateLimits: number;
  }> {
    const limit = Math.max(1, Math.min(1000, Math.floor(batchSize)));
    const rounds = Math.max(1, Math.min(20, Math.floor(maxBatches)));
    const nowIso = new Date(nowMs).toISOString();

    let deletedSessions = 0;
    for (let i = 0; i < rounds; i += 1) {
      const res = await this.db
        .prepare(
          `DELETE FROM session
           WHERE id IN (
             SELECT id FROM session WHERE expiresAt <= ?1 LIMIT ?2
           )`,
        )
        .bind(nowIso, limit)
        .run();
      const changes = res.meta?.changes ?? 0;
      deletedSessions += changes;
      if (changes < limit) break;
    }

    let deletedVerifications = 0;
    for (let i = 0; i < rounds; i += 1) {
      const res = await this.db
        .prepare(
          `DELETE FROM verification
           WHERE id IN (
             SELECT id FROM verification WHERE expiresAt <= ?1 LIMIT ?2
           )`,
        )
        .bind(nowIso, limit)
        .run();
      const changes = res.meta?.changes ?? 0;
      deletedVerifications += changes;
      if (changes < limit) break;
    }

    let deletedRateLimits = 0;
    for (let i = 0; i < rounds; i += 1) {
      const res = await this.db
        .prepare(
          `DELETE FROM rate_limits
           WHERE bucket_key IN (
             SELECT bucket_key FROM rate_limits WHERE reset_at_ms <= ?1 LIMIT ?2
           )`,
        )
        .bind(nowMs, limit)
        .run();
      const changes = res.meta?.changes ?? 0;
      deletedRateLimits += changes;
      if (changes < limit) break;
    }

    return {
      deletedSessions,
      deletedVerifications,
      deletedRateLimits,
    };
  }
}
