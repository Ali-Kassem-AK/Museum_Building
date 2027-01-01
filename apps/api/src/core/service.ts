import { z } from "zod";
import {
  AiRecommendRequestSchema,
  CreateMuseumSongSchema,
  GUESTBOOK_MAX_ENTRIES,
  GUESTBOOK_MAX_TEXT_LENGTH,
  GuestShareGuestbookListSchema,
  GuestShareGuestbookSubmitSchema,
  GuestbookEntrySchema,
  GuestbookSubmitBodySchema,
  IdSchema,
  MAX_AUDIO_CHUNKS,
  MAX_SINGLE_KV_OBJECT_BYTES,
  MAX_SONGS_PER_MUSEUM,
  MAX_SONG_BYTES,
  MAX_VIDEO_CHUNKS,
  MAX_VIDEO_TOTAL_BYTES,
  MUSEUM_RT_TICKET_TTL_MS,
  MuseumCharacterBaseSchema,
  MuseumDisplayNameSchema,
  MuseumMusicSettingsPatchSchema,
  MuseumSchema,
  OwnerMuseumSettingsPatchSchema,
  R2_MIN_MULTIPART_PART_BYTES,
  RenameMuseumSongSchema,
  ReorderMuseumSongsSchema,
  SHARE_MEDIA_COOKIE_NAME,
  SHARE_MEDIA_COOKIE_TTL_SEC,
  VARIANT_MAX_BYTES,
  VIDEO_CHUNK_BYTES,
  createDefaultMusicSettings,
  deriveMuseumRealtimeBounds,
  resolveEffectiveStoragePolicy,
  sanitizeWallOrGuestbookText,
  signMuseumRealtimeTicket,
  type EffectiveStorageBudgetPolicy,
  type GuestbookEntry,
  type MediaVariantName,
  type Museum,
  type MuseumCharacterBase,
  type MuseumMusicLibrary,
  type MuseumMusicSettings,
  type MuseumRealtimeGrantType,
  type MuseumRealtimeRole,
  type MuseumSong,
  type MusicMimeType,
  type ProjectStorageSummary,
  type StorageBudgetPolicyInput,
} from "@our-museum/shared";
import {
  AiRecommendationMetrics,
  executeRecommendationPipeline,
  type AiMetricsSnapshot,
  type AiRecommendationProviderPort,
} from "./aiRecommendations.js";
import type { LiveKitServicePort } from "./livekit.js";
import {
  generateId,
  generateInvitationToken,
  generateObjectKey,
  generateShareToken,
  sha256Hex,
  signTokenPayload,
  verifyTokenPayload,
} from "./crypto.js";
import {
  validateAndSanitizeMediaBytes,
  validateVideoContinuationChunk,
} from "./mediaSanitizer.js";
import type {
  AuthSessionContext,
  MediaObjectRecord,
  MuseumInvitationRecord,
  MuseumMembershipRecord,
  MuseumRecord,
  MuseumRepository,
  MuseumSongRecord,
  PrivateObjectStore,
  ShareLinkRecord,
} from "./ports.js";

/**
 * Core Phase 5 Museum API service (framework-agnostic, zero-logging of secrets/tokens).
 *
 * Security & privacy design:
 * - Strict `@our-museum/shared` `MuseumSchema` + cross-reference validation on every write.
 * - Complete separation of Creator owner capability (`Authorization: Bearer <ownerToken>`)
 *   and Guest read-only share access (`shareToken` in URL fragment -> POST body/headers).
 * - Guest tokens NEVER grant write, upload, share-management, or delete permission.
 * - Signed single-use upload URLs (5 min TTL) + server-side magic-byte, dimension, and
 *   EXIF/GPS stripping; short-lived signed download URLs (5 min TTL) verified against
 *   active non-revoked/non-deleted museums on every download.
 * - Server-enforced optional passcode (PBKDF2-SHA256), expiry, revocation, delete-everything,
 *   and per-operation rate limits.
 */

export const UPLOAD_URL_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const UPLOAD_CLAIM_LEASE_MS = 60 * 1000; // 60-second active upload claim lease
export const DOWNLOAD_URL_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_ACTIVE_SHARE_LINKS_PER_MUSEUM = 5;
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const ACCOUNT_DELETE_FRESH_MS = 10 * 60 * 1000; // 10 minutes

const UploadUrlRequestSchema = z
  .object({
    mediaId: IdSchema,
    variant: z.enum(["thumb", "wall", "large", "master", "poster", "video", "voice", "audio", "audio_cover"]),
    mimeType: z.string().min(3).max(100),
    sizeBytes: z.number().int().min(1).max(MAX_SINGLE_KV_OBJECT_BYTES),
    chunkIndex: z.number().int().min(0).max(MAX_VIDEO_CHUNKS - 1).optional(),
    totalChunks: z.number().int().min(1).max(MAX_VIDEO_CHUNKS).optional(),
    totalSizeBytes: z.number().int().min(1).max(MAX_VIDEO_TOTAL_BYTES).optional(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  })
  .strict();

const FinalizeMediaSchema = z
  .object({
    uploadIds: z.array(IdSchema).min(1).max(MAX_VIDEO_CHUNKS + 4).optional(),
  })
  .strict();

const ShareLinkCreateSchema = z
  .object({
    expiresIn: z.enum(["1d", "7d", "30d", "never"]).default("7d"),
  })
  .strict();

const ShareTokenBodySchema = z
  .object({
    shareToken: z.string().min(16).max(160),
  })
  .strict();

const InvitationCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
  })
  .strict();

const InvitationTokenBodySchema = z
  .object({
    token: z.string().min(16).max(160),
  })
  .strict();

const RenameMuseumSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

const UpdateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
  })
  .strict();

const DeleteAccountSchema = z
  .object({
    confirm: z.literal("DELETE"),
  })
  .strict();

export interface ServiceResponse<T = unknown> {
  status: number;
  body: T;
  headers?: Record<string, string>;
  setCookies?: string[];
}

export interface BinaryDownloadResponse {
  status: number;
  bytes?: Uint8Array;
  stream?: ReadableStream<Uint8Array>;
  mimeType?: string;
  errorBody?: { ok: false; code: string; message: string };
  headers?: Record<string, string>;
}

export type PreAuthorizeUploadResult =
  | {
      ok: true;
      record: MediaObjectRecord;
      claimId: string;
      stagingObjectKey: string;
      maxBytes: number;
    }
  | {
      ok: false;
      response: ServiceResponse;
    };

export interface SignedDownloadDescriptor {
  url: string;
  token: string;
  expiresAt: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount?: number;
  width?: number;
  height?: number;
  exifStripped: boolean;
  metadataSanitized: boolean;
}

interface UploadTokenPayload {
  kind: "upload";
  uploadId: string;
  museumId: string;
  objectKey: string;
  variant: MediaVariantName;
  exp: number;
}

interface DownloadTokenPayload {
  kind: "download";
  museumId: string;
  objectKey: string;
  grantType: MuseumRealtimeGrantType;
  grantId: string;
  exp: number;
}

interface ShareMediaCookiePayload {
  kind: "share_media";
  museumId: string;
  shareLinkId: string;
  exp: number;
}

const UserRealtimeTicketSchema = z
  .object({
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
  })
  .strict()
  .optional();

const ShareRealtimeTicketSchema = z
  .object({
    shareToken: z.string().min(16).max(160),
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
  })
  .strict();

export interface RealtimeMusicUpdatePayload {
  revision: number;
  settings: MuseumMusicSettings;
  songIds: string[];
  songDurations: Record<string, number>;
  deletedSongId?: string | null;
}

export interface RealtimeRoomAdminPort {
  evictGuest(museumId: string): Promise<boolean>;
  evictGrant?(
    museumId: string,
    grantType: MuseumRealtimeGrantType,
    grantId: string,
  ): Promise<boolean>;
  closeRoom(museumId: string): Promise<boolean>;
  broadcastGuestbookAdded?(
    museumId: string,
    entry: GuestbookEntry,
    revision: number,
  ): Promise<boolean>;
  broadcastGuestbookDeleted?(
    museumId: string,
    entryId: string,
    revision: number,
  ): Promise<boolean>;
  broadcastMusicUpdated?(
    museumId: string,
    payload: RealtimeMusicUpdatePayload,
  ): Promise<boolean>;
}

export interface MuseumApiServiceConfig {
  repo: MuseumRepository;
  objects: PrivateObjectStore;
  signingSecret: string;
  /** Separate server-side HMAC secret shared with `our-museum-realtime` for Phase 6 room tickets & eviction. */
  realtimeTicketSecret?: string;
  realtimeAdmin?: RealtimeRoomAdminPort;
  livekit?: LiveKitServicePort;
  aiProvider?: AiRecommendationProviderPort;
  aiMetrics?: AiRecommendationMetrics;
  /** Configurable project-wide shared storage policy (9.5 GB target clamped to active backend free capacity). */
  storagePolicy?: Partial<StorageBudgetPolicyInput>;
  nowFn?: () => number;
}

export interface StorageReconciliationReport {
  scannedObjects: number;
  orphanObjectCount: number;
  orphanBytes: number;
  orphanKeysSample: string[];
  danglingReadyCount: number;
  drainedDeletions: number;
  enqueuedExpiredUploads: number;
  abortedMultiparts: number;
  sweptMuseums: number;
  prunedExpiredSessions: number;
  prunedExpiredVerifications: number;
  prunedExpiredRateLimits: number;
}

function deriveMuseumTitle(doc: Museum): string {
  const en = doc.meta.title?.en?.trim();
  const ar = doc.meta.title?.ar?.trim();
  return (en || ar || "Untitled museum").slice(0, 80);
}

function deriveCoverMediaKey(
  doc: Museum,
  objects: readonly MediaObjectRecord[],
): string | null {
  if (doc.artworks.length === 0 || objects.length === 0) return null;
  const ready = objects.filter((o) => o.status === "ready");
  if (ready.length === 0) return null;
  const byPair = new Map<string, MediaObjectRecord[]>();
  for (const obj of ready) {
    const k = `${obj.mediaId}\0${obj.variant}`;
    const list = byPair.get(k);
    if (list) list.push(obj);
    else byPair.set(k, [obj]);
  }
  const orderedArtworks = [...doc.artworks].sort((a, b) => {
    const favA = a.isFavorite ? 0 : 1;
    const favB = b.isFavorite ? 0 : 1;
    return favA - favB;
  });
  for (const art of orderedArtworks) {
    const prefVariant: MediaVariantName = art.media.kind === "video" ? "poster" : "thumb";
    const complete = selectNewestCompleteChunkSet(byPair.get(`${art.media.mediaId}\0${prefVariant}`) ?? []);
    if (complete?.[0]) return complete[0].objectKey;
    if (art.media.kind === "image") {
      const largeComplete = selectNewestCompleteChunkSet(byPair.get(`${art.media.mediaId}\0large`) ?? []);
      if (largeComplete?.[0]) return largeComplete[0].objectKey;
    }
  }
  return null;
}

function parseUserAgentForSession(userAgent: string | null | undefined): {
  browser: string;
  os: string;
} {
  const ua = (userAgent ?? "").trim();
  if (!ua) return { browser: "Unknown browser", os: "Unknown OS" };
  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = "Firefox";
  else if (/CriOS\/|Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\/|CriOS\/|Android/i.test(ua)) browser = "Safari";

  let os = "Unknown OS";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";
  return { browser, os };
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function checkMuseumInternalReferences(museum: Museum): string[] {
  const errors: string[] = [];
  const slotById = new Map(museum.layout.slots.map((s) => [s.id, s]));
  const artIds = new Set<string>();
  const wallTextIds = new Set<string>();
  const guestbookIds = new Set<string>();
  const usedSlots = new Set<string>();

  for (const art of museum.artworks) {
    if (artIds.has(art.id)) errors.push(`artworks: duplicate id ${art.id}`);
    artIds.add(art.id);
    if (!slotById.has(art.slotId)) {
      errors.push(`artworks.${art.id}: unknown slotId ${art.slotId}`);
    }
    if (usedSlots.has(art.slotId)) {
      errors.push(`artworks.${art.id}: duplicate slot assignment ${art.slotId}`);
    }
    usedSlots.add(art.slotId);
  }
  for (const wt of museum.wallTexts) {
    if (wallTextIds.has(wt.id)) errors.push(`wallTexts: duplicate id ${wt.id}`);
    wallTextIds.add(wt.id);
    const slot = slotById.get(wt.slotId);
    if (!slot) {
      errors.push(`wallTexts.${wt.id}: unknown slotId ${wt.slotId}`);
    } else if (slot.kind !== "text" && slot.kind !== "any") {
      errors.push(`wallTexts.${wt.id}: incompatible slot kind ${slot.kind}`);
    }
    if (usedSlots.has(wt.slotId)) {
      errors.push(`wallTexts.${wt.id}: duplicate slot assignment ${wt.slotId}`);
    }
    usedSlots.add(wt.slotId);
  }
  for (const entry of museum.guestbookEntries ?? []) {
    if (guestbookIds.has(entry.id)) errors.push(`guestbookEntries: duplicate id ${entry.id}`);
    guestbookIds.add(entry.id);
    const slot = slotById.get(entry.slotId);
    if (!slot || slot.special !== "guestbook") {
      errors.push(`guestbookEntries.${entry.id}: slotId ${entry.slotId} is not a guestbook slot`);
    }
  }
  for (const note of museum.audioNotes ?? []) {
    if (!artIds.has(note.artworkId)) {
      errors.push(`audioNotes.${note.id}: unknown artworkId ${note.artworkId}`);
    }
  }
  return errors;
}

function validateMuseumDoc(raw: unknown):
  | { ok: true; museum: Museum }
  | { ok: false; code: "INVALID_MUSEUM_SCHEMA"; message: string; issues: string[] } {
  const parsed = MuseumSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`);
    return {
      ok: false,
      code: "INVALID_MUSEUM_SCHEMA",
      message: "Museum document failed schema validation.",
      issues,
    };
  }
  const refErrors = checkMuseumInternalReferences(parsed.data);
  if (refErrors.length > 0) {
    return {
      ok: false,
      code: "INVALID_MUSEUM_SCHEMA",
      message: "Museum document failed cross-reference validation.",
      issues: refErrors.slice(0, 8),
    };
  }
  return { ok: true, museum: parsed.data };
}

function requiredVariantsForMuseum(museum: Museum): Map<string, Set<MediaVariantName>> {
  const required = new Map<string, Set<MediaVariantName>>();
  const add = (mediaId: string, variant: MediaVariantName) => {
    let set = required.get(mediaId);
    if (!set) {
      set = new Set<MediaVariantName>();
      required.set(mediaId, set);
    }
    set.add(variant);
  };
  for (const art of museum.artworks) {
    if (art.media.kind === "image") {
      add(art.media.mediaId, "thumb");
      if (art.media.variants?.some((v) => v.key === "wall")) {
        add(art.media.mediaId, "wall");
      }
      add(art.media.mediaId, "large");
      if (art.media.variants?.some((v) => v.key === "master")) {
        add(art.media.mediaId, "master");
      }
    } else {
      add(art.media.mediaId, "poster");
      add(art.media.mediaId, "video");
    }
  }
  for (const note of museum.audioNotes ?? []) {
    add(note.mediaId, "voice");
  }
  return required;
}

/**
 * Selects the newest complete ordered chunk set (`0..totalChunks-1`) from `ready` records
 * belonging to one `(mediaId, variant)`. Returns `null` if any chunk is missing.
 */
function selectNewestCompleteChunkSet(
  records: readonly MediaObjectRecord[],
): MediaObjectRecord[] | null {
  const ready = records.filter((r) => r.status === "ready");
  if (ready.length === 0) return null;

  // Sort newest-first so we pick the latest chunk for each index anchored by the newest chunk 0
  const sortedDesc = [...ready].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.uploadId.localeCompare(a.uploadId),
  );
  const newestChunk0 = sortedDesc.find((r) => (r.chunkIndex ?? 0) === 0);
  if (!newestChunk0) return null;

  const expectedTotal = Math.max(1, newestChunk0.totalChunks ?? 1);
  if (expectedTotal === 1) return [newestChunk0];

  const byIdx = new Map<number, MediaObjectRecord>();
  byIdx.set(0, newestChunk0);
  for (const rec of sortedDesc) {
    const idx = rec.chunkIndex ?? 0;
    const tot = Math.max(1, rec.totalChunks ?? 1);
    if (tot !== expectedTotal || idx < 0 || idx >= expectedTotal) continue;
    if (!byIdx.has(idx)) {
      byIdx.set(idx, rec);
    }
  }
  if (byIdx.size !== expectedTotal) return null;

  const ordered: MediaObjectRecord[] = [];
  for (let i = 0; i < expectedTotal; i += 1) {
    const chunk = byIdx.get(i);
    if (!chunk) return null;
    ordered.push(chunk);
  }
  return ordered;
}

function parseSingleByteRange(
  rangeHeader: string,
  totalSize: number,
): { ok: true; start: number; end: number } | { ok: false } {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!m || totalSize <= 0) return { ok: false };
  const rawStart = m[1] ?? "";
  const rawEnd = m[2] ?? "";
  if (rawStart === "" && rawEnd === "") return { ok: false };

  let start: number;
  let end: number;
  if (rawStart === "") {
    // Suffix range: bytes=-N
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { ok: false };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? totalSize - 1 : Math.min(totalSize - 1, Number(rawEnd));
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= totalSize) {
      return { ok: false };
    }
  }
  return { ok: true, start, end };
}

export class MuseumApiService {
  private readonly repo: MuseumRepository;
  private readonly objects: PrivateObjectStore;
  private readonly signingSecret: string;
  private readonly realtimeTicketSecret: string;
  private readonly realtimeAdmin?: RealtimeRoomAdminPort;
  private readonly livekit?: LiveKitServicePort;
  private readonly aiProvider?: AiRecommendationProviderPort;
  private readonly aiMetrics: AiRecommendationMetrics;
  private readonly storagePolicyInput: StorageBudgetPolicyInput;
  private readonly nowFn: () => number;
  private lastOrphanCount = 0;
  private lastOrphanBytes = 0;

  constructor(config: MuseumApiServiceConfig) {
    this.repo = config.repo;
    this.objects = config.objects;
    this.signingSecret = config.signingSecret;
    this.realtimeTicketSecret = config.realtimeTicketSecret ?? config.signingSecret;
    this.realtimeAdmin = config.realtimeAdmin;
    this.livekit = config.livekit;
    this.aiProvider = config.aiProvider;
    this.aiMetrics = config.aiMetrics ?? new AiRecommendationMetrics();
    this.storagePolicyInput = {
      backend: config.storagePolicy?.backend ?? config.objects.backendKind ?? "memory",
      ...(config.storagePolicy ?? {}),
    };
    this.nowFn = config.nowFn ?? (() => Date.now());
  }

  /**
   * Resolves the authoritative live storage policy, accounting for configured other-account usage
   * PLUS any untracked orphaned bytes detected in the storage backend during reconciliation.
   */
  public getEffectiveStoragePolicy(): EffectiveStorageBudgetPolicy {
    const baseOther = this.storagePolicyInput.otherAccountUsageBytes ?? 0;
    return resolveEffectiveStoragePolicy({
      ...this.storagePolicyInput,
      otherAccountUsageBytes: baseOther + this.lastOrphanBytes,
    });
  }

  /**
   * Computes the authoritative shared project storage summary across ALL museums (plus optional single-museum breakdown).
   */
  public async buildProjectStorageSummary(museumId?: string): Promise<ProjectStorageSummary> {
    const nowMs = this.nowFn();
    const policy = this.getEffectiveStoragePolicy();
    const breakdown = await this.repo.getProjectStorageBreakdown(nowMs, museumId);
    const projectRemainingBytes = Math.max(
      0,
      policy.effectiveBudgetBytes - breakdown.projectUsedBytes,
    );
    const museumUsedBytes = breakdown.museumUsedBytes;
    const otherMuseumsUsedBytes =
      museumUsedBytes !== undefined
        ? Math.max(0, breakdown.projectUsedBytes - museumUsedBytes)
        : undefined;

    return {
      ...policy,
      projectStoredBytes: breakdown.projectStoredBytes,
      projectPendingBytes: breakdown.projectPendingBytes,
      projectPendingDeletionBytes: breakdown.projectPendingDeletionBytes,
      projectUsedBytes: breakdown.projectUsedBytes,
      projectRemainingBytes,
      museumCount: breakdown.museumCount,
      ...(museumUsedBytes !== undefined ? { museumUsedBytes } : {}),
      ...(otherMuseumsUsedBytes !== undefined ? { otherMuseumsUsedBytes } : {}),
      orphanObjectCount: this.lastOrphanCount,
      orphanBytes: this.lastOrphanBytes,
    };
  }

  /**
   * Computes storage summary strictly scoped to a single authenticated user's own museums.
   */
  public async buildUserStorageSummary(
    userId: string,
    museumId?: string,
  ): Promise<ProjectStorageSummary> {
    const nowMs = this.nowFn();
    const policy = this.getEffectiveStoragePolicy();
    const userBreakdown = await this.repo.getUserStorageBreakdown(userId, nowMs, museumId);
    const projectRemainingBytes = Math.max(
      0,
      policy.effectiveBudgetBytes - userBreakdown.projectUsedBytes,
    );
    const museumUsedBytes = userBreakdown.museumUsedBytes;
    const otherMuseumsUsedBytes =
      museumUsedBytes !== undefined
        ? Math.max(0, userBreakdown.projectUsedBytes - museumUsedBytes)
        : undefined;

    return {
      ...policy,
      projectStoredBytes: userBreakdown.projectStoredBytes,
      projectPendingBytes: userBreakdown.projectPendingBytes,
      projectPendingDeletionBytes: userBreakdown.projectPendingDeletionBytes,
      projectUsedBytes: userBreakdown.projectUsedBytes,
      projectRemainingBytes,
      museumCount: userBreakdown.museumCount,
      ...(museumUsedBytes !== undefined ? { museumUsedBytes } : {}),
      ...(otherMuseumsUsedBytes !== undefined ? { otherMuseumsUsedBytes } : {}),
      orphanObjectCount: 0,
      orphanBytes: 0,
    };
  }

  /**
   * GET /api/museums/:museumId/media/status — Owner-authenticated resumable upload status map.
   * Deliberately omits storage capacity, budget, and backend details.
   */
  public async getOwnerMuseumMediaStatus(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowMs = this.nowFn();
    const records = await this.repo.listMediaObjectsForMuseum(museumId);
    const active = records.filter((r) => r.status === "ready" || r.expiresAtMs > nowMs);

    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        items: active.map((r) => ({
          uploadId: r.uploadId,
          mediaId: r.mediaId,
          variant: r.variant,
          status: r.status,
          sizeBytes: r.sizeBytes,
          chunkIndex: r.chunkIndex ?? 0,
          totalChunks: r.totalChunks ?? 1,
          totalSizeBytes: r.totalSizeBytes ?? r.sizeBytes,
          sha256: r.sha256 ?? null,
        })),
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/media/upload/:uploadId — Owner-only upload reservation cancellation.
   */
  public async cancelUploadReservation(
    museumId: string,
    uploadId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const existing = await this.repo.getMediaObjectByUploadId(uploadId);
    const nowIso = new Date(this.nowFn()).toISOString();
    const res = await this.repo.cancelUnfinalizedUpload(uploadId, museumId, nowIso);

    if (res.r2UploadId && existing && this.objects.abortMultipartUpload) {
      try {
        await this.objects.abortMultipartUpload(existing.objectKey, res.r2UploadId);
      } catch {
        // Best-effort abort; periodic reconciliation cleans up abandoned multiparts
      }
    }
    if (res.enqueuedKeys.length > 0) {
      await this.drainObjectKeys(res.enqueuedKeys);
    }

    return {
      status: 200,
      body: {
        ok: true,
        cancelled: res.cancelled,
        uploadId,
      },
    };
  }

  /**
   * Periodic storage reconciliation & orphan detection (NEVER deletes user `ready` media!).
   * - Cleans expired unfinalized upload reservations & drains pending deletions.
   * - Scans backend storage objects (when `listObjects()` is supported) against tracked D1 keys
   *   to detect untracked orphaned objects and fold their size into `otherAccountUsageBytes`
   *   so the effective free-tier ceiling stays strictly protected.
   */
  public async reconcileStorage(): Promise<StorageReconciliationReport> {
    const cleanup = await this.cleanupExpiredUploadsDetailed();
    const pruned = this.repo.pruneExpiredSecurityRecords
      ? await this.repo.pruneExpiredSecurityRecords(this.nowFn())
      : { deletedSessions: 0, deletedVerifications: 0, deletedRateLimits: 0 };
    let scannedObjects = 0;
    let orphanObjectCount = 0;
    let orphanBytes = 0;
    const orphanKeysSample: string[] = [];
    const danglingReadyCount = 0;

    if (this.objects.listObjects) {
      const tracked = await this.repo.listAllTrackedObjectKeys();
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const listed = await this.objects.listObjects(cursor, 1000);
        for (const obj of listed.objects) {
          scannedObjects += 1;
          if (!tracked.has(obj.key)) {
            orphanObjectCount += 1;
            orphanBytes += obj.sizeBytes ?? 0;
            if (orphanKeysSample.length < 20) {
              orphanKeysSample.push(obj.key);
            }
          }
        }
        if (!listed.truncated || !listed.cursor) break;
        cursor = listed.cursor;
      }
    }

    this.lastOrphanCount = orphanObjectCount;
    this.lastOrphanBytes = orphanBytes;

    return {
      scannedObjects,
      orphanObjectCount,
      orphanBytes,
      orphanKeysSample,
      danglingReadyCount,
      drainedDeletions: cleanup.drainedDeletions,
      enqueuedExpiredUploads: cleanup.enqueuedExpiredUploads,
      abortedMultiparts: cleanup.abortedMultiparts,
      sweptMuseums: cleanup.sweptMuseums,
      prunedExpiredSessions: pruned.deletedSessions,
      prunedExpiredVerifications: pruned.deletedVerifications,
      prunedExpiredRateLimits: pruned.deletedRateLimits,
    };
  }

  getAiMetricsSnapshot(): AiMetricsSnapshot {
    return this.aiMetrics.snapshot();
  }

  /**
   * Phase 8 — Creator AI Recommendations (Groq `qwen/qwen3.8-27b` + guaranteed rule-based fallback).
   *
   * Security & privacy guarantees:
   * - Rate-limited per client IP (12 requests / 5 minutes) via existing repository rate limiter.
   * - Strictly validates input against `AiRecommendRequestSchema` (rejects unexpected/photo fields).
   * - Never logs user descriptions, API keys, or personal data.
   * - Always returns `photoAnalysisUsed: false` and a strictly validated recommendation payload.
   */
  async recommendMuseum(
    rawBody: unknown,
    session: AuthSessionContext,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const now = this.nowFn();
    const rl = await this.repo.consumeRateLimit(
      `ai_recommend:${session.userId}:${clientIp}`,
      12,
      5 * 60 * 1000,
      now,
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: {
          ok: false,
          code: "AI_RATE_LIMITED",
          message: "Too many idea requests right now. Please wait a moment and try again.",
          retryAfterSec: rl.retryAfterSec,
        },
      };
    }

    const parsed = AiRecommendRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 6)
        .map((i) => `${i.path.join(".") || "request"}: ${i.message}`);
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_AI_REQUEST",
          message: "Please write a short museum description and try again.",
          issues,
        },
      };
    }

    const result = await executeRecommendationPipeline(
      parsed.data,
      this.aiProvider,
      this.aiMetrics,
      this.nowFn,
    );
    return {
      status: 200,
      body: result,
    };
  }

  /**
   * Authorizes owner-only access strictly from the server-verified session userId.
   * Always returns HTTP 404 (never 403) when the museum does not exist or belongs to another user.
   */
  private async verifyMuseumOwner(
    museumId: string,
    userId: string,
    includeDeleting = false,
  ): Promise<
    | { ok: true; record: MuseumRecord }
    | { ok: false; response: ServiceResponse }
  > {
    const record = includeDeleting
      ? await this.repo.getMuseumIncludingDeleting(museumId)
      : await this.repo.getMuseum(museumId);
    if (!record || record.ownerId !== userId) {
      return {
        ok: false,
        response: {
          status: 404,
          body: { ok: false, code: "NOT_FOUND", message: "Not found." },
        },
      };
    }
    return { ok: true, record };
  }

  /**
   * Authorizes read access for either the museum owner or an accepted invited viewer.
   * Always returns HTTP 404 (never 403) when unauthorized so museum existence is never revealed.
   */
  private async verifyMuseumAccess(
    museumId: string,
    userId: string,
  ): Promise<
    | {
        ok: true;
        role: "owner" | "viewer";
        record: MuseumRecord;
        membership?: MuseumMembershipRecord;
      }
    | { ok: false; response: ServiceResponse }
  > {
    const record = await this.repo.getMuseum(museumId);
    if (!record) {
      return {
        ok: false,
        response: {
          status: 404,
          body: { ok: false, code: "NOT_FOUND", message: "Not found." },
        },
      };
    }
    if (record.ownerId === userId) {
      return { ok: true, role: "owner", record };
    }
    const membership = await this.repo.getMembership(museumId, userId);
    if (membership) {
      return { ok: true, role: "viewer", record, membership };
    }
    return {
      ok: false,
      response: {
        status: 404,
        body: { ok: false, code: "NOT_FOUND", message: "Not found." },
      },
    };
  }

  /**
   * Attempts private object deletion for `keys`, removing ONLY confirmed-deleted keys from
   * `pending_object_deletions` and recording failures for automatic retry.
   */
  private async drainObjectKeys(
    keys: string[],
  ): Promise<{ deletedCount: number; failedCount: number }> {
    if (keys.length === 0) return { deletedCount: 0, failedCount: 0 };
    const nowIso = new Date(this.nowFn()).toISOString();
    const outcome = await this.objects.deleteObjects(keys);
    if (outcome.deletedKeys.length > 0) {
      await this.repo.markObjectDeletionsCompleted(outcome.deletedKeys);
    }
    if (outcome.failed.length > 0) {
      await this.repo.recordObjectDeletionFailures(outcome.failed, nowIso);
    }
    return {
      deletedCount: outcome.deletedKeys.length,
      failedCount: outcome.failed.length,
    };
  }

  /**
   * Drains up to `batchSize` queued private-object deletions from `pending_object_deletions`
   * and sweeps any deleting museum tombstones whose objects are now fully removed.
   */
  public async drainPendingObjectDeletions(batchSize = 100): Promise<{
    deletedCount: number;
    failedCount: number;
    remainingPendingCount: number;
    sweptTombstones: number;
  }> {
    const pending = await this.repo.listPendingObjectDeletions({ limit: batchSize });
    const { deletedCount, failedCount } = await this.drainObjectKeys(
      pending.map((p) => p.objectKey),
    );
    const sweptTombstones = await this.repo.sweepFinalizedDeletingMuseums();
    const remainingPendingCount = await this.repo.countPendingObjectDeletions();
    return {
      deletedCount,
      failedCount,
      remainingPendingCount,
      sweptTombstones,
    };
  }

  /**
   * Atomically aborts expired R2 multipart sessions, moves up to `batchSize` expired unfinalized
   * uploads into `pending_object_deletions`, and drains queued private-object deletions.
   */
  public async cleanupExpiredUploadsDetailed(batchSize = 100): Promise<{
    drainedDeletions: number;
    enqueuedExpiredUploads: number;
    abortedMultiparts: number;
    sweptMuseums: number;
  }> {
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    let abortedMultiparts = 0;
    if (this.objects.abortMultipartUpload && this.repo.listExpiredR2Multiparts) {
      const expiredMultiparts = await this.repo.listExpiredR2Multiparts(nowMs, batchSize);
      const seen = new Set<string>();
      for (const item of expiredMultiparts) {
        const baseKey = item.objectKey.replace(/#part_\d+$/, "");
        const dedupeKey = `${baseKey}::${item.r2UploadId}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        try {
          await this.objects.abortMultipartUpload(baseKey, item.r2UploadId);
          abortedMultiparts += 1;
        } catch {
          // Best-effort abort; continue draining expired rows
        }
      }
    }
    const enqueuedExpiredUploads = await this.repo.enqueueExpiredUnfinalizedUploads(
      nowMs,
      nowIso,
      batchSize,
    );
    // Sweep any soft-deleted songs whose browser closed during the 6-second undo window (60s grace)
    const softDeleteCutoffIso = new Date(nowMs - 60_000).toISOString();
    const expiredDeletedSongs = await this.repo.listExpiredSoftDeletedSongs(
      softDeleteCutoffIso,
      batchSize,
    );
    for (const song of expiredDeletedSongs) {
      const purged = await this.repo.purgeSoftDeletedMuseumSong(song.museumId, song.id);
      if (purged) {
        await this.repo.enqueueMediaDeletionByMediaId(purged.museumId, purged.mediaId, nowIso);
      }
    }
    const drained = await this.drainPendingObjectDeletions(batchSize);
    return {
      drainedDeletions: drained.deletedCount,
      enqueuedExpiredUploads,
      abortedMultiparts,
      sweptMuseums: drained.sweptTombstones,
    };
  }

  public async cleanupExpiredUploads(batchSize = 100): Promise<number> {
    const detail = await this.cleanupExpiredUploadsDetailed(batchSize);
    return detail.drainedDeletions;
  }

  /**
   * GET /api/museums — List museums owned by the authenticated user (newest updated first).
   */
  public async listOwnedMuseums(
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const rows = await this.repo.listOwnedMuseums(session.userId);
    return {
      status: 200,
      body: {
        ok: true,
        museums: rows.map((r) => ({
          id: r.id,
          title: r.title,
          updatedAt: r.updatedAt,
          themeId: r.themeId,
          coverUrl: r.coverMediaKey
            ? `${cleanBase}/api/media/object/${encodeURIComponent(r.coverMediaKey)}`
            : null,
        })),
      },
    };
  }

  /**
   * GET /api/shared-museums — List museums shared with the authenticated user as invited viewer.
   */
  public async listSharedMuseums(
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const rows = await this.repo.listSharedMuseums(session.userId);
    return {
      status: 200,
      body: {
        ok: true,
        museums: rows.map((r) => ({
          id: r.id,
          title: r.title,
          updatedAt: r.updatedAt,
          themeId: r.themeId,
          ownerName: r.ownerName,
          coverUrl: r.coverMediaKey
            ? `${cleanBase}/api/media/object/${encodeURIComponent(r.coverMediaKey)}`
            : null,
        })),
      },
    };
  }

  /**
   * DELETE /api/shared-museums/:museumId — Invited viewer leaves a shared museum.
   */
  public async leaveSharedMuseum(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const removed = await this.repo.deleteMembership(museumId, session.userId);
    if (!removed) {
      return {
        status: 404,
        body: { ok: false, code: "NOT_FOUND", message: "Not found." },
      };
    }
    await Promise.allSettled([
      this.realtimeAdmin?.evictGrant?.(museumId, "viewer", session.userId),
      this.livekit?.removeParticipant(museumId, `usr_${session.userId}`),
    ]);
    return {
      status: 200,
      body: { ok: true, museumId, left: true },
    };
  }

  /**
   * POST /api/museums — Create a new museum owned by the authenticated session user.
   * Owner ID is ALWAYS derived strictly from the server session, never from the request body.
   */
  public async createMuseum(
    rawBody: unknown,
    session: AuthSessionContext,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `create:${session.userId}:${clientIp}`,
      25,
      60 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many museum creations. Please wait." },
      };
    }

    const validated = validateMuseumDoc(rawBody);
    if (!validated.ok) {
      return {
        status: 400,
        body: { ok: false, code: validated.code, message: validated.message, issues: validated.issues },
      };
    }

    const museumId = generateId("mus", 12);
    const nowIso = new Date(this.nowFn()).toISOString();
    const title = deriveMuseumTitle(validated.museum);

    const doc: Museum = {
      ...validated.museum,
      id: museumId,
      meta: {
        ...validated.museum.meta,
        createdAt: nowIso,
        updatedAt: nowIso,
        revision: 1,
      },
    };

    await this.repo.createMuseum({
      id: museumId,
      ownerId: session.userId,
      title,
      coverMediaKey: null,
      document: doc,
      revision: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return {
      status: 201,
      body: {
        ok: true,
        museumId,
        title,
        revision: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  }

  /**
   * GET /api/museums/:museumId — Authenticated owner OR accepted viewer museum read + signed media URLs.
   * Returns 404 (never 403) for anyone without access.
   */
  public async getMuseumForUser(
    museumId: string,
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const [mediaUrls, music] = await Promise.all([
      this.buildSignedMediaMap(
        museumId,
        auth.role === "owner" ? "owner" : "viewer",
        session.userId,
        baseUrl,
      ),
      this.buildMuseumMusicPayload(museumId, baseUrl),
    ]);

    return {
      status: 200,
      body: {
        ok: true,
        role: auth.role,
        title: auth.record.title,
        museum: auth.record.document,
        revision: auth.record.revision,
        updatedAt: auth.record.updatedAt,
        mediaUrls,
        music,
      },
    };
  }

  /**
   * PATCH /api/museums/:museumId — Owner-only rename (required, max 80 chars).
   */
  public async renameMuseum(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = RenameMuseumSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_NAME", message: "Enter a name." },
      };
    }

    const name = parsed.data.name;
    const nowIso = new Date(this.nowFn()).toISOString();
    const nextRevision = auth.record.revision + 1;
    const nextDoc: Museum = {
      ...auth.record.document,
      meta: {
        ...auth.record.document.meta,
        title: {
          ...auth.record.document.meta.title,
          en: name,
          ...(auth.record.document.meta.title.ar ? { ar: name } : {}),
        },
        updatedAt: nowIso,
        revision: nextRevision,
      },
    };

    const ok = await this.repo.renameMuseum(
      museumId,
      session.userId,
      name,
      nextDoc,
      nextRevision,
      nowIso,
    );
    if (!ok) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        title: name,
        revision: nextRevision,
        updatedAt: nowIso,
      },
    };
  }

  /**
   * Verifies that every artwork & audioNote referenced by `museum` has ALL required `ready`
   * variants (including EVERY chunk `0..totalChunks-1` of any chunked video!) before committing.
   */
  private async checkReferencedMediaReady(
    museumId: string,
    museum: Museum,
  ): Promise<{ ok: true; objects: MediaObjectRecord[] } | { ok: false; missing: string[] }> {
    const required = requiredVariantsForMuseum(museum);
    const objects = await this.repo.listMediaObjectsForMuseum(museumId);
    if (required.size === 0) {
      return { ok: true, objects };
    }

    const byPair = new Map<string, MediaObjectRecord[]>();
    for (const obj of objects) {
      if (obj.status !== "ready") continue;
      const key = `${obj.mediaId}\0${obj.variant}`;
      let list = byPair.get(key);
      if (!list) {
        list = [];
        byPair.set(key, list);
      }
      list.push(obj);
    }

    const missing: string[] = [];
    for (const [mediaId, reqVariants] of required.entries()) {
      for (const variant of reqVariants) {
        const pairRecords = byPair.get(`${mediaId}\0${variant}`) ?? [];
        const complete = selectNewestCompleteChunkSet(pairRecords);
        if (!complete) {
          missing.push(`${mediaId}:${variant}`);
        }
      }
    }
    if (missing.length > 0) {
      return { ok: false, missing };
    }
    return { ok: true, objects };
  }

  /**
   * Atomically moves obsolete/superseded `ready` media objects (including obsolete video chunks)
   * into `pending_object_deletions`, then attempts immediate KV deletion.
   */
  private async pruneObsoleteReadyMedia(
    museumId: string,
    committedDoc: Museum,
  ): Promise<{ deletedCount: number; pendingCount: number }> {
    const required = requiredVariantsForMuseum(committedDoc);
    // Preserve optional ready `wall` (1024px) and `master` (original) variants for all referenced
    // image artworks so backfilled or original renditions are never pruned on re-save.
    for (const art of committedDoc.artworks) {
      if (art.media.kind === "image") {
        const set = required.get(art.media.mediaId);
        if (set) {
          set.add("wall");
          set.add("master");
        }
      }
    }
    // Preserve all active AND soft-deleted museum songs (waiting for undo/purge) so museum saves never prune music!
    const museumSongs = await this.repo.listMuseumSongs(museumId, { includeDeleted: true });
    for (const song of museumSongs) {
      let set = required.get(song.mediaId);
      if (!set) {
        set = new Set<MediaVariantName>();
        required.set(song.mediaId, set);
      }
      set.add("audio");
      if (song.hasCover) {
        set.add("audio_cover");
      }
    }
    const allObjects = await this.repo.listMediaObjectsForMuseum(museumId);
    const readyObjects = allObjects.filter((o) => o.status === "ready");
    if (readyObjects.length === 0) return { deletedCount: 0, pendingCount: 0 };

    const byPair = new Map<string, MediaObjectRecord[]>();
    for (const obj of readyObjects) {
      const pairKey = `${obj.mediaId}\0${obj.variant}`;
      let list = byPair.get(pairKey);
      if (!list) {
        list = [];
        byPair.set(pairKey, list);
      }
      list.push(obj);
    }

    const keptUploadIds = new Set<string>();
    for (const [mediaId, reqVariants] of required.entries()) {
      for (const variant of reqVariants) {
        const complete = selectNewestCompleteChunkSet(byPair.get(`${mediaId}\0${variant}`) ?? []);
        if (complete) {
          for (const chunk of complete) keptUploadIds.add(chunk.uploadId);
        }
      }
    }

    const obsolete = readyObjects.filter((o) => !keptUploadIds.has(o.uploadId));
    if (obsolete.length === 0) return { deletedCount: 0, pendingCount: 0 };

    const nowIso = new Date(this.nowFn()).toISOString();
    const keys = await this.repo.enqueueMediaDeletionByUploadIds(
      obsolete.map((o) => ({
        uploadId: o.uploadId,
        objectKey: o.objectKey,
        museumId: o.museumId,
        mediaId: o.mediaId,
        sizeBytes: o.sizeBytes,
      })),
      "obsolete_media",
      nowIso,
    );
    const drained = await this.drainObjectKeys(keys);
    return {
      deletedCount: drained.deletedCount,
      pendingCount: drained.failedCount,
    };
  }

  /**
   * PUT /api/museums/:museumId — Owner-authenticated atomic save/update of museum document.
   * Refuses to overwrite the museum if referenced media variants are not yet `ready`, and
   * prunes obsolete/superseded remote media objects via the durable deletion outbox.
   */
  public async updateMuseum(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const validated = validateMuseumDoc(rawBody);
    if (!validated.ok) {
      return {
        status: 400,
        body: { ok: false, code: validated.code, message: validated.message, issues: validated.issues },
      };
    }

    const readiness = await this.checkReferencedMediaReady(museumId, validated.museum);
    if (!readiness.ok) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "MEDIA_NOT_READY",
          message: "All referenced artwork and audio media variants must be uploaded and finalized before publishing.",
          missing: readiness.missing.slice(0, 20),
        },
      };
    }

    const maxAttempts = 6;
    let committedDoc: Museum | null = null;
    let committedRevision = auth.record.revision;
    let committedUpdatedAt = new Date(this.nowFn()).toISOString();

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const latest = attempt === 0 ? auth.record : await this.repo.getMuseum(museumId);
      if (!latest) {
        return {
          status: 404,
          body: { ok: false, code: "MUSEUM_NOT_FOUND", message: "Museum not found." },
        };
      }
      const nowIso = new Date(this.nowFn()).toISOString();
      const nextRevision = latest.revision + 1;

      // Preserve persisted server guestbook entries when creator republishes museum edits
      const guestbookSlot = validated.museum.layout.slots.find((s) => s.special === "guestbook");
      const existingEntries = latest.document.guestbookEntries ?? [];
      const incomingEntries = validated.museum.guestbookEntries ?? [];
      let mergedEntries: GuestbookEntry[] | undefined;
      if (guestbookSlot) {
        const byId = new Map<string, GuestbookEntry>();
        for (const e of existingEntries) {
          byId.set(e.id, { ...e, slotId: guestbookSlot.id });
        }
        for (const e of incomingEntries) {
          if (!byId.has(e.id)) {
            byId.set(e.id, { ...e, slotId: guestbookSlot.id });
          }
        }
        const merged = Array.from(byId.values()).slice(0, GUESTBOOK_MAX_ENTRIES);
        if (merged.length > 0) mergedEntries = merged;
      }

      const doc: Museum = {
        ...validated.museum,
        id: museumId,
        ...(mergedEntries ? { guestbookEntries: mergedEntries } : {}),
        meta: {
          ...validated.museum.meta,
          createdAt: latest.createdAt,
          updatedAt: nowIso,
          revision: nextRevision,
        },
      };

      const updatedTitle = deriveMuseumTitle(doc);
      const coverMediaKey = deriveCoverMediaKey(doc, readiness.objects);
      const updated = await this.repo.updateMuseumIfRevisionMatches(latest.revision, {
        ...latest,
        title: updatedTitle,
        coverMediaKey,
        document: doc,
        revision: nextRevision,
        updatedAt: nowIso,
      });
      if (updated) {
        committedDoc = doc;
        committedRevision = nextRevision;
        committedUpdatedAt = nowIso;
        break;
      }
    }

    if (!committedDoc) {
      return {
        status: 409,
        body: { ok: false, code: "CONFLICT", message: "Concurrent museum update conflict. Please retry." },
      };
    }

    const pruneOutcome = await this.pruneObsoleteReadyMedia(museumId, committedDoc);

    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        revision: committedRevision,
        updatedAt: committedUpdatedAt,
        prunedMediaCount: pruneOutcome.deletedCount,
        pendingMediaDeletions: pruneOutcome.pendingCount,
      },
    };
  }

  /**
   * Drains multiple bounded batches of pending deletions for an optional `(museumId, mediaId)` scope,
   * stopping when empty, when a batch makes zero progress (KV down), or after `maxBatches`.
   */
  private async drainScopedPendingDeletions(
    scope: { museumId?: string; mediaId?: string },
    batchSize = 200,
    maxBatches = 5,
  ): Promise<{ deletedCount: number; remainingCount: number }> {
    let totalDeleted = 0;
    for (let b = 0; b < maxBatches; b += 1) {
      const pending = await this.repo.listPendingObjectDeletions({
        ...(scope.museumId !== undefined ? { museumId: scope.museumId } : {}),
        ...(scope.mediaId !== undefined ? { mediaId: scope.mediaId } : {}),
        limit: batchSize,
      });
      if (pending.length === 0) break;
      const { deletedCount } = await this.drainObjectKeys(pending.map((p) => p.objectKey));
      totalDeleted += deletedCount;
      if (deletedCount === 0) break; // KV failing — stop spinning and leave queued for retry
    }
    const remainingCount = await this.repo.countPendingObjectDeletions(
      scope.museumId,
      scope.mediaId,
    );
    return { deletedCount: totalDeleted, remainingCount };
  }

  /**
   * DELETE /api/museums/:museumId — Delete Everything (metadata, share links, AND all private media objects).
   * Atomically revokes guest/object access and records all keys in `pending_object_deletions`
   * before attempting KV deletion. Never reports HTTP 200 while any private object remains undeleted.
   */
  public async deleteMuseum(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId, true);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    await this.repo.beginMuseumDeletionCascade(museumId, nowIso);

    // Immediately close live multiplayer room & LiveKit voice room (best-effort; D1 deletion never fails on room notice)
    await Promise.allSettled([
      this.realtimeAdmin?.closeRoom(museumId),
      this.livekit?.deleteRoom(museumId),
    ]);

    const { deletedCount, remainingCount } = await this.drainScopedPendingDeletions({ museumId });

    if (remainingCount > 0) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "DELETION_INCOMPLETE",
          message:
            "Museum access was revoked, but some private media objects could not be deleted yet and are queued for automatic retry.",
          museumId,
          deletedObjectsCount: deletedCount,
          pendingDeletionCount: remainingCount,
        },
      };
    }

    await this.repo.finalizeMuseumDeletion(museumId);
    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        deletedObjectsCount: deletedCount,
      },
    };
  }

  /**
   * POST /api/museums/:museumId/media/upload-url — Issue a short-lived signed single-use upload URL
   * for a single variant object or a video chunk (`chunkIndex`, `totalChunks`, `totalSizeBytes`).
   */
  public async requestUploadUrl(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `upload_url:${clientIp}`,
      300,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Upload rate limit reached. Please retry shortly." },
      };
    }

    const parsed = UploadUrlRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_UPLOAD_REQUEST",
          message: "Invalid upload URL request.",
        },
      };
    }

    const {
      mediaId,
      variant,
      mimeType,
      sizeBytes,
      chunkIndex = 0,
      totalChunks = 1,
      totalSizeBytes,
      sha256: declaredSha256,
    } = parsed.data;

    if (totalChunks > 1 && variant !== "video" && variant !== "audio") {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_UPLOAD_REQUEST",
          message: "Chunked uploads are supported for video and audio variants only.",
        },
      };
    }
    if (variant === "audio" && totalSizeBytes !== undefined && totalSizeBytes > MAX_SONG_BYTES) {
      return {
        status: 413,
        body: {
          ok: false,
          code: "FILE_TOO_LARGE",
          message: "Song exceeds maximum allowed size (30 MB).",
        },
      };
    }
    if (variant === "audio" && totalChunks > MAX_AUDIO_CHUNKS) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_UPLOAD_REQUEST",
          message: "Audio chunk count exceeds maximum allowed parts.",
        },
      };
    }
    if (chunkIndex >= totalChunks) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_UPLOAD_REQUEST",
          message: "chunkIndex must be less than totalChunks.",
        },
      };
    }
    if (variant === "video" && totalSizeBytes !== undefined && totalSizeBytes > MAX_VIDEO_TOTAL_BYTES) {
      return {
        status: 413,
        body: {
          ok: false,
          code: "FILE_TOO_LARGE",
          message: `Video exceeds maximum allowed size (${Math.round(MAX_VIDEO_TOTAL_BYTES / (1024 * 1024))} MiB).`,
        },
      };
    }

    // Per-variant (and per-chunk) authoritative byte limit
    const maxBytes = totalChunks > 1 ? VIDEO_CHUNK_BYTES : VARIANT_MAX_BYTES[variant];
    if (sizeBytes > maxBytes) {
      return {
        status: 413,
        body: {
          ok: false,
          code: "FILE_TOO_LARGE",
          message: `File exceeds limit for ${variant} (${Math.round(maxBytes / (1024 * 1024))} MiB).`,
        },
      };
    }

    // Opportunistically clean up abandoned incomplete uploads before checking shared project budget
    await this.cleanupExpiredUploads();

    const nowMs = this.nowFn();
    const existingForMedia = await this.repo.listMediaObjectsForMediaId(museumId, mediaId);

    // 1. Idempotent duplicate-upload prevention & browser-refresh resume:
    //    If this exact (mediaId, variant, chunkIndex, totalChunks) is ALREADY `uploaded` or `ready`
    //    with matching byte size (and optional sha256), return immediately with ZERO new reservation!
    const existingDone = existingForMedia.find(
      (r) =>
        r.variant === variant &&
        (r.status === "uploaded" || r.status === "ready") &&
        (r.chunkIndex ?? 0) === chunkIndex &&
        ((r.totalChunks ?? 1) === totalChunks || (r.status === "ready" && (r.totalChunks ?? 1) === 1 && chunkIndex === 0 && r.sizeBytes === (totalSizeBytes ?? sizeBytes))) &&
        (r.sizeBytes === sizeBytes || (r.status === "ready" && r.sizeBytes === (totalSizeBytes ?? sizeBytes))) &&
        (!declaredSha256 || !r.sha256 || r.sha256.toLowerCase() === declaredSha256.toLowerCase()),
    );
    if (existingDone) {
      return {
        status: 200,
        body: {
          ok: true,
          alreadyUploaded: true,
          uploadId: existingDone.uploadId,
          objectKey: existingDone.objectKey,
          status: existingDone.status,
          chunkIndex: existingDone.chunkIndex ?? 0,
          totalChunks: existingDone.totalChunks ?? 1,
          sizeBytes: existingDone.sizeBytes,
        },
      };
    }

    // 2. Reuse an unexpired `pending` reservation for the exact same part/variant (prevents
    //    double-reserving capacity when retrying after refresh or transient client error).
    const existingPending = existingForMedia.find(
      (r) =>
        r.variant === variant &&
        r.status === "pending" &&
        r.expiresAtMs > nowMs &&
        (r.chunkIndex ?? 0) === chunkIndex &&
        (r.totalChunks ?? 1) === totalChunks &&
        r.sizeBytes === sizeBytes,
    );
    if (existingPending) {
      const reusedToken = await signTokenPayload(this.signingSecret, {
        kind: "upload",
        uploadId: existingPending.uploadId,
        museumId,
        objectKey: existingPending.objectKey,
        variant,
        exp: existingPending.expiresAtMs,
      } satisfies UploadTokenPayload);
      return {
        status: 201,
        body: {
          ok: true,
          resumedReservation: true,
          uploadId: existingPending.uploadId,
          objectKey: existingPending.objectKey,
          uploadUrl: `${normalizeBaseUrl(baseUrl)}/api/media/upload/${encodeURIComponent(existingPending.uploadId)}`,
          uploadToken: reusedToken,
          expiresAt: new Date(existingPending.expiresAtMs).toISOString(),
          maxBytes,
          chunkIndex,
          totalChunks,
        },
      };
    }

    // 3. Determine whether native R2/S3 Multipart Upload applies (HF S3 / R2 store + totalChunks > 1 + parts >= 5 MiB).
    const canUseNativeR2Multipart =
      totalChunks > 1 &&
      (variant === "video" || variant === "audio") &&
      typeof this.objects.createMultipartUpload === "function" &&
      typeof this.objects.uploadMultipartPart === "function" &&
      typeof this.objects.completeMultipartUpload === "function" &&
      (totalSizeBytes !== undefined
        ? totalSizeBytes >= R2_MIN_MULTIPART_PART_BYTES * (totalChunks - 1) + 1
        : chunkIndex < totalChunks - 1
          ? sizeBytes >= R2_MIN_MULTIPART_PART_BYTES
          : false);

    let r2UploadId: string | null = null;
    let objectKey = generateObjectKey(museumId, variant);

    if (canUseNativeR2Multipart) {
      const activeMpPeer = existingForMedia.find(
        (r) =>
          r.variant === variant &&
          r.status !== "ready" &&
          r.expiresAtMs > nowMs &&
          (r.totalChunks ?? 1) === totalChunks &&
          Boolean(r.r2UploadId),
      );
      if (activeMpPeer && activeMpPeer.r2UploadId) {
        const baseKey = activeMpPeer.objectKey.split("#part_")[0]!;
        r2UploadId = activeMpPeer.r2UploadId;
        objectKey = chunkIndex === 0 ? baseKey : `${baseKey}#part_${chunkIndex}`;
      } else {
        const baseKey = generateObjectKey(museumId, variant);
        try {
          const createdMp = await this.objects.createMultipartUpload!(baseKey, mimeType);
          r2UploadId = createdMp.uploadId;
          objectKey = chunkIndex === 0 ? baseKey : `${baseKey}#part_${chunkIndex}`;
        } catch {
          return {
            status: 503,
            body: {
              ok: false,
              code: "STORAGE_PROVIDER_UNAVAILABLE",
              message: "Upload is temporarily unavailable. Try again shortly.",
            },
          };
        }
      }
    }

    const expiresAtMs = nowMs + UPLOAD_URL_TTL_MS;
    const uploadId = generateId("upl", 12);
    const policy = this.getEffectiveStoragePolicy();

    // 4. ATOMIC single-statement reservation against the SHARED project-wide budget across ALL museums!
    //    Two simultaneous uploads (same museum or different museums) can NEVER double-reserve capacity.
    const reserveResult = await this.repo.reserveMediaUploadSlot(
      {
        uploadId,
        museumId,
        mediaId,
        variant,
        objectKey,
        status: "pending",
        mimeType,
        sizeBytes,
        exifStripped: false,
        metadataSanitized: false,
        createdAt: new Date(nowMs).toISOString(),
        expiresAtMs,
        chunkIndex,
        totalChunks,
        totalSizeBytes: totalSizeBytes ?? sizeBytes,
        r2UploadId,
        storageProvider: this.objects.backendKind ?? "kv",
      },
      nowMs,
      policy.effectiveBudgetBytes,
    );

    if (reserveResult === "museum_inactive") {
      if (r2UploadId && chunkIndex === 0 && this.objects.abortMultipartUpload) {
        await this.objects.abortMultipartUpload(objectKey.split("#part_")[0]!, r2UploadId).catch(() => {});
      }
      return {
        status: 409,
        body: {
          ok: false,
          code: "MUSEUM_DELETING",
          message: "Museum is no longer active or is being deleted.",
        },
      };
    }

    if (reserveResult === "budget_exceeded") {
      if (r2UploadId && this.objects.abortMultipartUpload) {
        const hasOtherMpPeers = existingForMedia.some((r) => r.r2UploadId === r2UploadId);
        if (!hasOtherMpPeers) {
          await this.objects.abortMultipartUpload(objectKey.split("#part_")[0]!, r2UploadId).catch(() => {});
        }
      }
      return {
        status: 413,
        body: {
          ok: false,
          code: "PROJECT_STORAGE_EXHAUSTED",
          message: "This file couldn't be uploaded. Storage is full.",
        },
      };
    }

    const uploadToken = await signTokenPayload(this.signingSecret, {
      kind: "upload",
      uploadId,
      museumId,
      objectKey,
      variant,
      exp: expiresAtMs,
    } satisfies UploadTokenPayload);

    return {
      status: 201,
      body: {
        ok: true,
        uploadId,
        objectKey,
        uploadUrl: `${normalizeBaseUrl(baseUrl)}/api/media/upload/${encodeURIComponent(uploadId)}`,
        uploadToken,
        expiresAt: new Date(expiresAtMs).toISOString(),
        maxBytes,
        chunkIndex,
        totalChunks,
      },
    };
  }

  /**
   * Pre-authorizes a signed single-use upload BEFORE reading any request body bytes.
   * Rejects missing/invalid/expired/reused tokens and enforces rate limits early.
   */
  public async preAuthorizeUpload(
    uploadId: string,
    uploadToken: string | null | undefined,
    clientIp: string,
  ): Promise<PreAuthorizeUploadResult> {
    const rl = await this.repo.consumeRateLimit(
      `upload_put:${clientIp}`,
      300,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        ok: false,
        response: {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSec) },
          body: { ok: false, code: "RATE_LIMITED", message: "Too many uploads. Please wait." },
        },
      };
    }

    if (!uploadToken) {
      return {
        ok: false,
        response: {
          status: 401,
          body: { ok: false, code: "MISSING_UPLOAD_TOKEN", message: "Signed upload token required." },
        },
      };
    }

    const verified = await verifyTokenPayload<UploadTokenPayload>(
      this.signingSecret,
      uploadToken,
      this.nowFn(),
    );
    if (!verified.ok) {
      return {
        ok: false,
        response: {
          status: verified.reason === "expired" ? 410 : 403,
          body: {
            ok: false,
            code: verified.reason === "expired" ? "UPLOAD_URL_EXPIRED" : "INVALID_UPLOAD_TOKEN",
            message:
              verified.reason === "expired"
                ? "Signed upload URL has expired."
                : "Invalid signed upload token.",
          },
        },
      };
    }

    const payload = verified.payload;
    if (payload.kind !== "upload" || payload.uploadId !== uploadId) {
      return {
        ok: false,
        response: {
          status: 403,
          body: { ok: false, code: "INVALID_UPLOAD_TOKEN", message: "Upload token mismatch." },
        },
      };
    }

    // Atomically claim pending -> uploading (or reclaim an expired uploading lease) with a unique
    // fencing `claimId` and per-attempt `stagingObjectKey` BEFORE reading body bytes.
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const claimId = generateId("clm", 10);
    const stagingObjectKey = `${payload.objectKey}.att_${claimId}`;
    const claimed = await this.repo.claimPendingUpload(
      uploadId,
      payload.museumId,
      payload.objectKey,
      nowMs,
      UPLOAD_CLAIM_LEASE_MS,
      claimId,
      stagingObjectKey,
      nowIso,
    );
    if (claimed) {
      const maxBytes =
        (claimed.totalChunks ?? 1) > 1 ? VIDEO_CHUNK_BYTES : VARIANT_MAX_BYTES[claimed.variant];
      return {
        ok: true,
        record: claimed,
        claimId,
        stagingObjectKey,
        maxBytes,
      };
    }

    // Atomic claim failed — inspect current record to return the exact diagnostic status
    const rec = await this.repo.getMediaObjectByUploadId(uploadId);
    const keyMatches =
      rec !== null &&
      (rec.objectKey === payload.objectKey ||
        rec.objectKey.startsWith(`${payload.objectKey}.att_`));
    if (!rec || rec.museumId !== payload.museumId || !keyMatches) {
      return {
        ok: false,
        response: {
          status: 404,
          body: { ok: false, code: "UPLOAD_NOT_FOUND", message: "Upload session not found." },
        },
      };
    }
    if (rec.expiresAtMs <= nowMs) {
      await this.cleanupExpiredUploads();
      return {
        ok: false,
        response: {
          status: 410,
          body: { ok: false, code: "UPLOAD_URL_EXPIRED", message: "Upload session expired." },
        },
      };
    }
    return {
      ok: false,
      response: {
        status: 409,
        body: {
          ok: false,
          code: "UPLOAD_ALREADY_USED",
          message:
            rec.status === "uploading"
              ? "Signed upload URL is currently in use."
              : "Signed upload URL was already used.",
        },
      },
    };
  }

  /**
   * Renews an active upload claim lease during legitimate slow streaming uploads.
   * Fenced by exact `claimId` so a stale attempt can never extend a newer winner's lease.
   */
  public async renewUploadClaim(uploadId: string, claimId: string): Promise<boolean> {
    return this.repo.renewUploadClaim(uploadId, claimId, this.nowFn(), UPLOAD_CLAIM_LEASE_MS);
  }

  /**
   * Releases an active `uploading` claim back to `pending` strictly if `claim_id === claimId`.
   * A stale request whose lease was reclaimed can NEVER release the current winner's claim.
   */
  public async releaseUploadClaim(uploadId: string, claimId: string): Promise<boolean> {
    return this.repo.releaseUploadClaim(uploadId, claimId);
  }

  /**
   * Completes a pre-authorized (atomically claimed & fenced) upload by validating/sanitizing the
   * buffered payload, writing to this attempt's unique `stagingObjectKey` (never overwriting another
   * attempt), and conditionally committing `uploading -> uploaded` strictly for `claimId`.
   */
  public async completeAuthorizedUpload(
    rec: MediaObjectRecord,
    rawBytes: Uint8Array,
    declaredMime: string | undefined,
    claimId?: string,
    stagingObjectKey?: string,
  ): Promise<ServiceResponse> {
    const activeClaimId = claimId ?? rec.claimId ?? "";
    const attemptKey = stagingObjectKey ?? rec.stagingObjectKey ?? rec.objectKey;
    const isChunkedMedia =
      (rec.variant === "video" || rec.variant === "audio") && (rec.totalChunks ?? 1) > 1;
    const isContinuationChunk = isChunkedMedia && (rec.chunkIndex ?? 0) > 0;
    const maxBytes = isChunkedMedia ? VIDEO_CHUNK_BYTES : VARIANT_MAX_BYTES[rec.variant];

    const continuationMime = (() => {
      const raw = (declaredMime ?? rec.mimeType).toLowerCase();
      if (rec.variant === "audio") {
        if (raw === "audio/mp4" || raw === "audio/x-m4a") return "audio/mp4" as const;
        if (raw === "audio/aac") return "audio/aac" as const;
        return "audio/mpeg" as const;
      }
      return raw === "video/webm" ? ("video/webm" as const) : ("video/mp4" as const);
    })();

    const sanitized = isContinuationChunk
      ? await validateVideoContinuationChunk(rawBytes, continuationMime, maxBytes)
      : await validateAndSanitizeMediaBytes(
          rawBytes,
          rec.variant,
          declaredMime ?? rec.mimeType,
          maxBytes,
        );

    if (!sanitized.ok) {
      if (activeClaimId) {
        await this.repo.releaseUploadClaim(rec.uploadId, activeClaimId);
      }
      return {
        status: sanitized.code === "FILE_TOO_LARGE" ? 413 : 400,
        body: { ok: false, code: sanitized.code, message: sanitized.message },
      };
    }

    // Native R2/S3 Multipart Part Upload path (when `r2UploadId` is attached)
    let committedObjectKey = attemptKey;
    let uploadedPartEtag: string | null = rec.partEtag ?? null;
    if (rec.r2UploadId && this.objects.uploadMultipartPart) {
      const baseR2Key = rec.objectKey.split("#part_")[0]!;
      const partNumber = (rec.chunkIndex ?? 0) + 1;
      try {
        const partRes = await this.objects.uploadMultipartPart(
          baseR2Key,
          rec.r2UploadId,
          partNumber,
          sanitized.bytes,
        );
        uploadedPartEtag = partRes.etag;
        committedObjectKey = rec.objectKey;
      } catch {
        if (activeClaimId) {
          await this.repo.releaseUploadClaim(rec.uploadId, activeClaimId);
        }
        return {
          status: 503,
          body: {
            ok: false,
            code: "STORAGE_PROVIDER_UNAVAILABLE",
            message: "Private media storage is temporarily unreachable. Please retry the upload.",
          },
        };
      }
    } else {
      // Write strictly to THIS attempt's unique `stagingObjectKey` so a stale attempt can NEVER
      // overwrite or corrupt a newer winning attempt's stored object!
      try {
        await this.objects.putObject(attemptKey, sanitized.bytes, sanitized.mimeType);
      } catch {
        if (activeClaimId) {
          await this.repo.releaseUploadClaim(rec.uploadId, activeClaimId);
        }
        return {
          status: 503,
          body: {
            ok: false,
            code: "STORAGE_PROVIDER_UNAVAILABLE",
            message: "Private media storage is temporarily unreachable. Please retry the upload.",
          },
        };
      }
    }

    const updated: MediaObjectRecord = {
      ...rec,
      objectKey: committedObjectKey,
      status: "uploaded",
      mimeType: sanitized.mimeType,
      sizeBytes: sanitized.sizeBytes,
      width: sanitized.width,
      height: sanitized.height,
      sha256: sanitized.sha256,
      exifStripped: sanitized.exifStripped,
      metadataSanitized: sanitized.metadataSanitized,
      claimId: null,
      claimExpiresAtMs: null,
      stagingObjectKey: null,
      partEtag: uploadedPartEtag,
    };
    const committed = await this.repo.completeClaimedUpload(updated, activeClaimId, committedObjectKey);
    if (!committed) {
      // Stale attempt lost its claim! Clean up ONLY this stale attempt's own `attemptKey`
      // without touching the winning attempt's object or metadata.
      if (!rec.r2UploadId) {
        const nowIso = new Date(this.nowFn()).toISOString();
        await this.repo.enqueuePendingObjectDeletions(
          [
            {
              objectKey: attemptKey,
              museumId: rec.museumId,
              mediaId: rec.mediaId,
              reason: "upload_claim_lost",
              sizeBytes: sanitized.bytes.byteLength,
            },
          ],
          nowIso,
        );
        await this.drainObjectKeys([attemptKey]);
      }
      return {
        status: 409,
        body: {
          ok: false,
          code: "UPLOAD_ALREADY_USED",
          message: "Signed upload session was superseded or expired.",
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        uploadId: updated.uploadId,
        mediaId: updated.mediaId,
        variant: updated.variant,
        objectKey: updated.objectKey,
        chunkIndex: updated.chunkIndex ?? 0,
        totalChunks: updated.totalChunks ?? 1,
        mimeType: updated.mimeType,
        sizeBytes: updated.sizeBytes,
        width: updated.width,
        height: updated.height,
        sha256: updated.sha256,
        exifStripped: updated.exifStripped,
        metadataSanitized: updated.metadataSanitized,
        ...(uploadedPartEtag ? { partEtag: uploadedPartEtag } : {}),
      },
    };
  }

  /**
   * PUT /api/media/upload/:uploadId — Signed single-use upload with server-side validation & EXIF stripping.
   */
  public async handleSignedUpload(
    uploadId: string,
    uploadToken: string | null | undefined,
    rawBytes: Uint8Array,
    declaredMime: string | undefined,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const auth = await this.preAuthorizeUpload(uploadId, uploadToken, clientIp);
    if (!auth.ok) return auth.response;
    return this.completeAuthorizedUpload(
      auth.record,
      rawBytes,
      declaredMime,
      auth.claimId,
      auth.stagingObjectKey,
    );
  }

  /**
   * POST /api/museums/:museumId/media/:mediaId/finalize — Verify uploaded variants (and every chunk
   * `0..totalChunks-1` of chunked videos) exist in private KV & mark ready.
   */
  public async finalizeMedia(
    museumId: string,
    mediaId: string,
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = FinalizeMediaSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_REQUEST", message: "Invalid finalize payload." },
      };
    }

    const candidates = await this.repo.listMediaObjectsForMediaId(museumId, mediaId);
    const targetIds = parsed.data.uploadIds ? new Set(parsed.data.uploadIds) : null;
    const toFinalize = candidates.filter(
      (c) => (c.status === "uploaded" || c.status === "ready") && (!targetIds || targetIds.has(c.uploadId)),
    );

    if (toFinalize.length === 0) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "MEDIA_NOT_UPLOADED",
          message: "No uploaded variants found to finalize.",
        },
      };
    }

    // Validate chunk completeness, ordering, uniqueness, and total byte cap BEFORE marking any chunk ready!
    const chunkedVariants: Array<"video" | "audio"> = ["video", "audio"];
    for (const chunkedVar of chunkedVariants) {
      const items = toFinalize.filter((i) => i.variant === chunkedVar);
      if (items.length === 0) continue;
      const expectedChunks = Math.max(1, items[0]!.totalChunks ?? 1);
      const seenIndices = new Set<number>();
      let totalBytes = 0;
      for (const v of items) {
        const tot = Math.max(1, v.totalChunks ?? 1);
        const idx = v.chunkIndex ?? 0;
        if (tot !== expectedChunks) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "INCOMPLETE_CHUNKS",
              message: `${chunkedVar} chunks have mismatched total chunk counts.`,
            },
          };
        }
        if (idx < 0 || idx >= expectedChunks) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "INVALID_CHUNK_INDEX",
              message: `${chunkedVar} chunk index ${idx} is out of range.`,
            },
          };
        }
        if (seenIndices.has(idx)) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "DUPLICATE_CHUNK",
              message: `Duplicate ${chunkedVar} chunk index ${idx} in finalization request.`,
            },
          };
        }
        seenIndices.add(idx);
        totalBytes += v.sizeBytes;
      }
      if (seenIndices.size !== expectedChunks) {
        return {
          status: 400,
          body: {
            ok: false,
            code: "INCOMPLETE_CHUNKS",
            message: `Incomplete ${chunkedVar} upload: received ${seenIndices.size} of ${expectedChunks} chunks.`,
          },
        };
      }
      const maxCap = chunkedVar === "audio" ? MAX_SONG_BYTES : MAX_VIDEO_TOTAL_BYTES;
      if (totalBytes > maxCap) {
        return {
          status: 413,
          body: {
            ok: false,
            code: "FILE_TOO_LARGE",
            message: `Total ${chunkedVar} size exceeds ${Math.round(maxCap / (1024 * 1024))} MiB limit.`,
          },
        };
      }
    }

    // Native S3 / R2 Multipart assembly: if video or audio parts share an active `r2UploadId` and `partEtag`,
    // complete the multipart upload into ONE native object and normalize metadata cleanly.
    const r2MultipartVideos = toFinalize.filter(
      (v) => (v.variant === "video" || v.variant === "audio") && Boolean(v.r2UploadId && v.partEtag),
    );
    const nonR2Items = toFinalize.filter((item) => !r2MultipartVideos.includes(item));

    if (r2MultipartVideos.length > 0 && this.objects.completeMultipartUpload) {
      const r2UploadId = r2MultipartVideos[0]!.r2UploadId!;
      const orderedParts = [...r2MultipartVideos].sort(
        (a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0),
      );
      const baseKey = orderedParts[0]!.objectKey.split("#part_")[0]!;
      let assembledMeta: unknown = null;
      try {
        await this.objects.completeMultipartUpload(
          baseKey,
          r2UploadId,
          orderedParts.map((p) => ({
            partNumber: (p.chunkIndex ?? 0) + 1,
            etag: p.partEtag!,
          })),
        );

        // Verify assembled object exists cleanly before promoting to `ready`
        assembledMeta = this.objects.headObject
          ? await this.objects.headObject(baseKey)
          : await this.objects.getObject(baseKey);
      } catch {
        return {
          status: 503,
          body: {
            ok: false,
            code: "STORAGE_PROVIDER_UNAVAILABLE",
            message: "Upload is temporarily unavailable. Try again shortly.",
          },
        };
      }
      if (!assembledMeta) {
        return {
          status: 400,
          body: {
            ok: false,
            code: "MEDIA_OBJECT_MISSING",
            message: "Assembled multipart video missing in private storage.",
          },
        };
      }

      const assembledTotalBytes = orderedParts.reduce((acc, p) => acc + p.sizeBytes, 0);
      const primaryChunk = orderedParts[0]!;
      const finalizedPrimary: MediaObjectRecord = {
        ...primaryChunk,
        objectKey: baseKey,
        status: "ready",
        sizeBytes: assembledTotalBytes,
        totalSizeBytes: assembledTotalBytes,
        chunkIndex: 0,
        totalChunks: 1,
        r2UploadId: null,
        partEtag: null,
      };
      await this.repo.updateMediaObject(finalizedPrimary);

      // Clear temporary continuation part rows (already assembled into single native R2 object `baseKey`,
      // so no standalone `#part_N` object exists in storage to delete).
      const nowIso = new Date(this.nowFn()).toISOString();
      for (const extra of orderedParts.slice(1)) {
        const res = await this.repo.cancelUnfinalizedUpload(extra.uploadId, museumId, nowIso);
        if (res.enqueuedKeys.length > 0) {
          await this.repo.markObjectDeletionsCompleted(res.enqueuedKeys);
        }
      }

      // Also verify & promote any non-R2 sibling variants (e.g. video `poster`)
      for (const item of nonR2Items) {
        const exists = this.objects.headObject
          ? await this.objects.headObject(item.objectKey)
          : await this.objects.getObject(item.objectKey);
        if (!exists) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "MEDIA_OBJECT_MISSING",
              message: `Uploaded object missing in private storage for variant ${item.variant}.`,
            },
          };
        }
      }
      const finalized: MediaObjectRecord[] = [finalizedPrimary];
      for (const item of nonR2Items) {
        const next: MediaObjectRecord = { ...item, status: "ready" };
        await this.repo.updateMediaObject(next);
        finalized.push(next);
      }

      // Prune any older superseded `ready` objects for the same `(museumId, mediaId, variant)`
      // strictly AFTER the replacement has been verified & marked `ready`.
      const promotedIds = new Set(finalized.map((f) => f.uploadId));
      const promotedVariants = new Set(finalized.map((f) => f.variant));
      const superseded = candidates.filter(
        (c) =>
          c.status === "ready" &&
          promotedVariants.has(c.variant) &&
          !promotedIds.has(c.uploadId),
      );
      if (superseded.length > 0) {
        const enqueuedKeys = await this.repo.enqueueMediaDeletionByUploadIds(
          superseded.map((s) => ({
            uploadId: s.uploadId,
            objectKey: s.objectKey,
            museumId: s.museumId,
            mediaId: s.mediaId,
            sizeBytes: s.sizeBytes,
          })),
          "obsolete_media",
          nowIso,
        );
        await this.drainObjectKeys(enqueuedKeys);
      }

      return {
        status: 200,
        body: {
          ok: true,
          mediaId,
          variants: finalized.map((f) => ({
            variant: f.variant,
            chunkIndex: f.chunkIndex ?? 0,
            totalChunks: f.totalChunks ?? 1,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            width: f.width,
            height: f.height,
            exifStripped: f.exifStripped,
            metadataSanitized: f.metadataSanitized,
          })),
        },
      };
    }

    // Verify EVERY object genuinely exists in private storage BEFORE promoting ANY item to `ready`
    for (const item of toFinalize) {
      let stored: unknown = null;
      try {
        stored = this.objects.headObject
          ? await this.objects.headObject(item.objectKey)
          : await this.objects.getObject(item.objectKey);
      } catch {
        return {
          status: 503,
          body: {
            ok: false,
            code: "STORAGE_PROVIDER_UNAVAILABLE",
            message: "Upload is temporarily unavailable. Try again shortly.",
          },
        };
      }
      if (!stored) {
        return {
          status: 400,
          body: {
            ok: false,
            code: "MEDIA_OBJECT_MISSING",
            message: `Uploaded object missing in private storage for variant ${item.variant}.`,
          },
        };
      }
    }

    const finalized: MediaObjectRecord[] = [];
    for (const item of toFinalize) {
      const next: MediaObjectRecord = { ...item, status: "ready" };
      await this.repo.updateMediaObject(next);
      finalized.push(next);
    }

    // Prune older superseded `ready` objects for the same `(museumId, mediaId, variant)`
    // strictly AFTER the replacement has been verified & marked `ready`.
    const promotedIds = new Set(finalized.map((f) => f.uploadId));
    const promotedVariants = new Set(finalized.map((f) => f.variant));
    const superseded = candidates.filter(
      (c) =>
        c.status === "ready" &&
        promotedVariants.has(c.variant) &&
        !promotedIds.has(c.uploadId),
    );
    if (superseded.length > 0) {
      const nowIso = new Date(this.nowFn()).toISOString();
      const enqueuedKeys = await this.repo.enqueueMediaDeletionByUploadIds(
        superseded.map((s) => ({
          uploadId: s.uploadId,
          objectKey: s.objectKey,
          museumId: s.museumId,
          mediaId: s.mediaId,
          sizeBytes: s.sizeBytes,
        })),
        "obsolete_media",
        nowIso,
      );
      await this.drainObjectKeys(enqueuedKeys);
    }

    return {
      status: 200,
      body: {
        ok: true,
        mediaId,
        variants: finalized.map((f) => ({
          variant: f.variant,
          chunkIndex: f.chunkIndex ?? 0,
          totalChunks: f.totalChunks ?? 1,
          mimeType: f.mimeType,
          sizeBytes: f.sizeBytes,
          width: f.width,
          height: f.height,
          exifStripped: f.exifStripped,
          metadataSanitized: f.metadataSanitized,
        })),
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/media/:mediaId — Delete an individual media item & ALL its private
   * objects (including all video chunks). Never returns HTTP 200 while any pending deletion remains!
   */
  public async deleteMedia(
    museumId: string,
    mediaId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    await this.repo.enqueueMediaDeletionByMediaId(museumId, mediaId, nowIso);

    const { deletedCount, remainingCount } = await this.drainScopedPendingDeletions({
      museumId,
      mediaId,
    });
    if (remainingCount > 0) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "DELETION_INCOMPLETE",
          message:
            "Media access was revoked, but private object deletion could not finish yet and is queued for automatic retry.",
          mediaId,
          deletedObjectsCount: deletedCount,
          pendingDeletionCount: remainingCount,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        mediaId,
        deletedObjectsCount: deletedCount,
      },
    };
  }

  // ── People (Invitations & Accepted Viewers) ─────────────────────────────────

  /**
   * GET /api/museums/:museumId/people — Owner-only list of invitations and accepted viewers.
   */
  public async listMuseumPeople(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowMs = this.nowFn();
    const [invitations, memberships] = await Promise.all([
      this.repo.listInvitationsForMuseum(museumId),
      this.repo.listMembershipsForMuseum(museumId),
    ]);

    const membershipByInvId = new Map<string, MuseumMembershipRecord>();
    const coveredUserIds = new Set<string>();
    for (const mem of memberships) {
      if (mem.invitationId) membershipByInvId.set(mem.invitationId, mem);
    }

    const items: Array<{
      id: string;
      kind: "invitation" | "member";
      label: string;
      name: string | null;
      email: string | null;
      status: "pending" | "accepted" | "expired";
      userId: string | null;
      createdAt: string;
      expiresAt: string | null;
      acceptedAt: string | null;
    }> = [];

    for (const inv of invitations) {
      const mem = membershipByInvId.get(inv.id);
      if (inv.acceptedAt) {
        // Only show accepted invitation if the user still holds active membership (or show accepted)
        if (!mem) continue;
        coveredUserIds.add(mem.userId);
        items.push({
          id: inv.id,
          kind: "invitation",
          label: inv.label,
          name: mem.userName ?? inv.acceptedUserName ?? null,
          email: mem.userEmail ?? inv.acceptedUserEmail ?? null,
          status: "accepted",
          userId: mem.userId,
          createdAt: inv.createdAt,
          expiresAt: inv.expiresAt,
          acceptedAt: inv.acceptedAt,
        });
      } else {
        const isExpired = Date.parse(inv.expiresAt) <= nowMs;
        items.push({
          id: inv.id,
          kind: "invitation",
          label: inv.label,
          name: null,
          email: null,
          status: isExpired ? "expired" : "pending",
          userId: null,
          createdAt: inv.createdAt,
          expiresAt: inv.expiresAt,
          acceptedAt: null,
        });
      }
    }

    for (const mem of memberships) {
      if (coveredUserIds.has(mem.userId)) continue;
      items.push({
        id: mem.id,
        kind: "member",
        label: mem.userName || mem.userEmail || "Viewer",
        name: mem.userName ?? null,
        email: mem.userEmail ?? null,
        status: "accepted",
        userId: mem.userId,
        createdAt: mem.createdAt,
        expiresAt: null,
        acceptedAt: mem.createdAt,
      });
    }

    return {
      status: 200,
      body: { ok: true, items },
    };
  }

  /**
   * POST /api/museums/:museumId/invitations — Owner-only single-use 7-day invitation link.
   * 32 random bytes, stored strictly as SHA-256 hash, shown once at creation.
   */
  public async createMuseumInvitation(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `invite_create:${session.userId}:${clientIp}`,
      30,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many invitations created. Please wait." },
      };
    }

    const parsed = InvitationCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_LABEL", message: "Enter a name or note." },
      };
    }

    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + INVITATION_TTL_MS).toISOString();
    const token = generateInvitationToken();
    const tokenHash = await sha256Hex(token);

    const record: MuseumInvitationRecord = {
      id: generateId("inv", 10),
      museumId,
      createdByUserId: session.userId,
      label: parsed.data.label,
      tokenHash,
      expiresAt,
      acceptedByUserId: null,
      acceptedAt: null,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.repo.createInvitation(record);

    const cleanBase = normalizeBaseUrl(baseUrl);
    return {
      status: 201,
      body: {
        ok: true,
        invitation: {
          id: record.id,
          label: record.label,
          status: "pending",
          createdAt: record.createdAt,
          expiresAt: record.expiresAt,
        },
        inviteUrl: `${cleanBase}/invite#${token}`,
        token,
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/invitations/:invitationId — Owner revokes a pending invitation
   * or removes the accepted viewer linked to it, immediately closing their realtime & voice connection.
   */
  public async revokeMuseumInvitation(
    museumId: string,
    invitationId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    const removedUserId = await this.repo.deleteMembershipByInvitationId(museumId, invitationId);
    const revoked = await this.repo.revokeInvitation(museumId, invitationId, nowIso);
    if (!revoked && !removedUserId) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    if (removedUserId) {
      await Promise.allSettled([
        this.realtimeAdmin?.evictGrant?.(museumId, "viewer", removedUserId),
        this.livekit?.removeParticipant(museumId, `usr_${removedUserId}`),
      ]);
    }

    return {
      status: 200,
      body: { ok: true, revoked: true, removedUserId },
    };
  }

  /**
   * DELETE /api/museums/:museumId/members/:userId — Owner removes an accepted viewer and closes their realtime session.
   */
  public async removeMuseumViewer(
    museumId: string,
    viewerUserId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const membership = await this.repo.getMembership(museumId, viewerUserId);
    if (!membership) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    await this.repo.deleteMembership(museumId, viewerUserId);
    if (membership.invitationId) {
      await this.repo.revokeInvitation(museumId, membership.invitationId, nowIso);
    }

    await Promise.allSettled([
      this.realtimeAdmin?.evictGrant?.(museumId, "viewer", viewerUserId),
      this.livekit?.removeParticipant(museumId, `usr_${viewerUserId}`),
    ]);

    return {
      status: 200,
      body: { ok: true, removed: true, userId: viewerUserId },
    };
  }

  /**
   * POST /api/invitations/inspect — Inspect an invitation token (sent strictly in POST body, never URL).
   */
  public async inspectInvitation(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `invite_inspect:${clientIp}`,
      60,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many requests. Please wait." },
      };
    }

    const parsed = InvitationTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, status: "unavailable", code: "INVITATION_UNAVAILABLE" } };
    }

    const tokenHash = await sha256Hex(parsed.data.token);
    const inv = await this.repo.getInvitationByTokenHash(tokenHash);
    const nowMs = this.nowFn();
    if (!inv || inv.revokedAt || inv.acceptedAt || Date.parse(inv.expiresAt) <= nowMs) {
      return { status: 404, body: { ok: false, status: "unavailable", code: "INVITATION_UNAVAILABLE" } };
    }

    const museum = await this.repo.getMuseum(inv.museumId);
    if (!museum) {
      return { status: 404, body: { ok: false, status: "unavailable", code: "INVITATION_UNAVAILABLE" } };
    }
    const owner = await this.repo.getUserById(museum.ownerId);

    return {
      status: 200,
      body: {
        ok: true,
        status: "valid",
        museumTitle: museum.title,
        ownerName: owner?.name || "Someone",
      },
    };
  }

  /**
   * POST /api/invitations/accept — Signed-in user explicitly accepts a single-use invitation.
   */
  public async acceptInvitation(
    rawBody: unknown,
    session: AuthSessionContext,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `invite_accept:${session.userId}:${clientIp}`,
      30,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many requests. Please wait." },
      };
    }

    const parsed = InvitationTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "INVITATION_UNAVAILABLE", message: "This invitation isn't available." } };
    }

    const tokenHash = await sha256Hex(parsed.data.token);
    const inv = await this.repo.getInvitationByTokenHash(tokenHash);
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    if (!inv || inv.revokedAt || inv.acceptedAt || Date.parse(inv.expiresAt) <= nowMs) {
      return { status: 404, body: { ok: false, code: "INVITATION_UNAVAILABLE", message: "This invitation isn't available." } };
    }

    const museum = await this.repo.getMuseum(inv.museumId);
    if (!museum) {
      return { status: 404, body: { ok: false, code: "INVITATION_UNAVAILABLE", message: "This invitation isn't available." } };
    }

    // Owner already owns the museum; do not consume invitation as a viewer membership
    if (museum.ownerId === session.userId) {
      return {
        status: 200,
        body: { ok: true, museumId: museum.id, alreadyOwner: true },
      };
    }

    const outcome = await this.repo.acceptInvitationAtomic(
      inv.id,
      inv.museumId,
      session.userId,
      generateId("mem", 10),
      nowIso,
    );
    if (outcome === "unavailable") {
      return { status: 404, body: { ok: false, code: "INVITATION_UNAVAILABLE", message: "This invitation isn't available." } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        museumId: museum.id,
        alreadyMember: outcome === "already_member",
      },
    };
  }

  // ── Multi-Link View-Only Share Links (max 5 active, no passcodes) ───────────

  /**
   * GET /api/museums/:museumId/share-links — Owner-only list of non-revoked share links.
   */
  public async listShareLinks(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowMs = this.nowFn();
    const links = await this.repo.listShareLinksForMuseum(museumId);
    const active = links.filter((l) => !l.revokedAt && (!l.expiresAt || Date.parse(l.expiresAt) > nowMs));

    return {
      status: 200,
      body: {
        ok: true,
        maxActive: MAX_ACTIVE_SHARE_LINKS_PER_MUSEUM,
        links: active.map((l) => ({
          id: l.id,
          createdAt: l.createdAt,
          expiresAt: l.expiresAt,
        })),
      },
    };
  }

  /**
   * POST /api/museums/:museumId/share-links — Owner creates a view-only share link (32 random bytes, max 5 active).
   * Expiry choices: 1d, 7d (default), 30d, never. No passcodes. Full URL returned once.
   */
  public async createShareLink(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `share_create:${session.userId}:${clientIp}`,
      30,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many share links created. Please wait." },
      };
    }

    const parsed = ShareLinkCreateSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_SHARE_CONFIG", message: "Invalid expiry option." },
      };
    }

    const readiness = await this.checkReferencedMediaReady(museumId, auth.record.document);
    if (!readiness.ok) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "MEDIA_NOT_READY",
          message: "Museum media is not ready to share yet.",
          missing: readiness.missing.slice(0, 20),
        },
      };
    }

    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    const activeCount = await this.repo.countActiveShareLinksForMuseum(museumId, nowIso);
    if (activeCount >= MAX_ACTIVE_SHARE_LINKS_PER_MUSEUM) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "MAX_SHARE_LINKS_REACHED",
          message: "You can have at most 5 active links per museum.",
        },
      };
    }

    const expiryMap: Record<"1d" | "7d" | "30d" | "never", number | null> = {
      "1d": 24 * 60 * 60 * 1000,
      "7d": 7 * 24 * 60 * 60 * 1000,
      "30d": 30 * 24 * 60 * 60 * 1000,
      never: null,
    };
    const deltaMs = expiryMap[parsed.data.expiresIn];
    const expiresAt = deltaMs !== null ? new Date(nowMs + deltaMs).toISOString() : null;

    const shareToken = generateShareToken();
    const shareTokenHash = await sha256Hex(shareToken);

    const shareRecord: ShareLinkRecord = {
      id: generateId("shr", 10),
      museumId,
      createdByUserId: session.userId,
      shareTokenHash,
      expiresAt,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.repo.createShareLink(shareRecord);

    const cleanBase = normalizeBaseUrl(baseUrl);
    return {
      status: 201,
      body: {
        ok: true,
        link: {
          id: shareRecord.id,
          createdAt: shareRecord.createdAt,
          expiresAt: shareRecord.expiresAt,
        },
        shareUrl: `${cleanBase}/visit#${shareToken}`,
        shareToken,
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/share-links/:linkId — Owner revokes a specific share link
   * and immediately evicts its realtime WebSocket and LiveKit participant.
   */
  public async revokeShareLinkById(
    museumId: string,
    linkId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    const revoked = await this.repo.revokeShareLinkById(museumId, linkId, nowIso);
    if (!revoked) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const [rtRes, lkRes] = await Promise.allSettled([
      this.realtimeAdmin?.evictGrant
        ? this.realtimeAdmin.evictGrant(museumId, "share_link", linkId)
        : this.realtimeAdmin?.evictGuest(museumId),
      this.livekit?.removeParticipant(museumId, `lnk_${linkId}`),
    ]);
    return {
      status: 200,
      body: {
        ok: true,
        revoked: true,
        linkId,
        revokedAt: nowIso,
        realtimeEvicted: rtRes.status === "fulfilled" ? Boolean(rtRes.value) : false,
        voiceRemoved: lkRes.status === "fulfilled" ? Boolean(lkRes.value) : false,
      },
    };
  }

  private async verifyShareLinkAccess(
    shareToken: string,
  ): Promise<
    | { ok: true; share: ShareLinkRecord; museumRecord: MuseumRecord }
    | { ok: false; response: ServiceResponse }
  > {
    if (!shareToken || shareToken.length < 16 || shareToken.length > 160) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } },
      };
    }
    const tokenHash = await sha256Hex(shareToken);
    const share = await this.repo.getShareLinkByTokenHash(tokenHash);
    if (!share || share.revokedAt) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } },
      };
    }
    if (share.expiresAt && Date.parse(share.expiresAt) <= this.nowFn()) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } },
      };
    }
    const museumRecord = await this.repo.getMuseum(share.museumId);
    if (!museumRecord) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } },
      };
    }
    return { ok: true, share, museumRecord };
  }

  private async mintSignedRealtimeTicketForMuseum(
    museumRecord: MuseumRecord,
    role: MuseumRealtimeRole,
    grantType: MuseumRealtimeGrantType,
    grantId: string,
    participantId: string,
    overrideCharacter?: MuseumCharacterBase,
    overrideDisplayName?: string,
  ): Promise<ServiceResponse> {
    const doc = museumRecord.document;
    const nowMs = this.nowFn();
    const expMs = nowMs + MUSEUM_RT_TICKET_TTL_MS;

    const sp =
      doc.layout.spawnPoints.find((s) => s.role === role) ??
      doc.layout.spawnPoints[0] ?? {
        position: [0, 0, 0] as [number, number, number],
        rotationY: 0,
      };

    const defaultChar: MuseumCharacterBase =
      role === "host"
        ? (doc.characters?.host?.base ?? "male")
        : (doc.characters?.guest?.base ?? "female");
    const defaultName =
      role === "host"
        ? doc.characters?.host?.displayName || doc.meta.creatorName || "Host"
        : doc.characters?.guest?.displayName || doc.meta.recipientName || "Guest";

    const displayName =
      (overrideDisplayName ?? defaultName).trim().slice(0, 32) || (role === "host" ? "Host" : "Guest");
    const characterBase = overrideCharacter ?? defaultChar;
    const bounds = deriveMuseumRealtimeBounds(doc.layout.minimap.bounds);
    const artworkIds = doc.artworks.slice(0, 600).map((a) => a.id);

    const [activeSongs, rawMusicSettings] = await Promise.all([
      this.repo.listMuseumSongs(museumRecord.id),
      this.repo.getMuseumMusicSettings(museumRecord.id),
    ]);
    const musicSettings = rawMusicSettings ?? {
      museumId: museumRecord.id,
      ...createDefaultMusicSettings(),
      revision: 0,
      updatedAt: museumRecord.updatedAt,
    };
    const songIds = activeSongs.map((s) => s.id);
    const songDurations: Record<string, number> = {};
    for (const s of activeSongs) {
      songDurations[s.id] = Math.max(0, Number(s.durationSec) || 0);
    }

    const ticket = await signMuseumRealtimeTicket(this.realtimeTicketSecret, {
      kind: "rt_ticket",
      jti: generateId("rtt", 12),
      museumId: museumRecord.id,
      role,
      participantId,
      grantType,
      grantId,
      displayName,
      characterBase,
      spawn: {
        x: sp.position[0],
        z: sp.position[2],
        rotY: sp.rotationY,
      },
      bounds,
      artworkIds,
      musicConfig: {
        allowVisitorControl: musicSettings.allowVisitorControl,
        startOnEnter: musicSettings.startOnEnter,
        firstSongId:
          musicSettings.firstSongId && songIds.includes(musicSettings.firstSongId)
            ? musicSettings.firstSongId
            : null,
        defaultVisitorVolume: musicSettings.defaultVisitorVolume,
        songIds,
        songDurations,
      },
      iat: nowMs,
      exp: expMs,
    });

    return {
      status: 200,
      body: {
        ok: true,
        museumId: museumRecord.id,
        role,
        participantId,
        displayName,
        characterBase,
        ticket,
        expiresAt: new Date(expMs).toISOString(),
      },
    };
  }

  /**
   * POST /api/museums/:museumId/realtime/ticket — Short-lived (60 s) signed multiplayer ticket for Owner or Viewer.
   */
  public async issueUserRealtimeTicket(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `rt_ticket:${session.userId}:${clientIp}`,
      60,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many connection attempts. Please wait." },
      };
    }

    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = UserRealtimeTicketSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return { status: 400, body: { ok: false, code: "INVALID_REQUEST", message: "Invalid ticket request." } };
    }

    const role: MuseumRealtimeRole = auth.role === "owner" ? "host" : "guest";
    const grantType: MuseumRealtimeGrantType = auth.role === "owner" ? "owner" : "viewer";
    const safeUserPart = session.userId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48);
    return this.mintSignedRealtimeTicketForMuseum(
      auth.record,
      role,
      grantType,
      session.userId,
      `usr_${safeUserPart}`,
      parsed.data?.characterBase,
      parsed.data?.displayName ?? session.user.name,
    );
  }

  /**
   * POST /api/share/realtime-ticket — Short-lived (60 s) signed multiplayer ticket for Share Link Visitor.
   */
  public async issueShareRealtimeTicket(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `rt_ticket:${clientIp}`,
      60,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many connection attempts. Please wait." },
      };
    }

    const parsed = ShareRealtimeTicketSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const verified = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!verified.ok) return verified.response;

    const safeLinkPart = verified.share.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    return this.mintSignedRealtimeTicketForMuseum(
      verified.museumRecord,
      "guest",
      "share_link",
      verified.share.id,
      `lnk_${safeLinkPart}`,
      parsed.data.characterBase,
      parsed.data.displayName,
    );
  }

  /**
   * POST /api/museums/:museumId/voice/ticket — LiveKit voice-only participant token for Owner or Viewer.
   */
  public async issueUserVoiceTicket(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `voice_ticket:${session.userId}:${clientIp}`,
      30,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many voice connection attempts." },
      };
    }

    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = UserRealtimeTicketSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return { status: 400, body: { ok: false, code: "INVALID_REQUEST", message: "Invalid voice request." } };
    }

    if (!this.livekit || !this.livekit.isConfigured()) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "VOICE_NOT_CONFIGURED",
          message: "Voice chat is not configured on this server yet. Text chat is still available.",
        },
      };
    }

    const role: MuseumRealtimeRole = auth.role === "owner" ? "host" : "guest";
    const displayName = (parsed.data?.displayName ?? session.user.name).trim().slice(0, 32) || "Visitor";
    const identity = `usr_${session.userId}`;
    const res = await this.livekit.issueParticipantToken(
      museumId,
      role,
      displayName,
      this.nowFn(),
      identity,
    );
    if (!res.ok) {
      return { status: res.status, body: { ok: false, code: res.code, message: res.message } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        livekitUrl: res.livekitUrl,
        token: res.token,
        roomName: res.roomName,
        identity: res.identity,
        expiresAt: res.expiresAt,
      },
    };
  }

  /**
   * POST /api/share/voice-ticket — LiveKit voice-only participant token for Share Link Visitor.
   */
  public async issueShareVoiceTicket(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `voice_ticket:${clientIp}`,
      30,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many voice connection attempts." },
      };
    }

    const parsed = ShareRealtimeTicketSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const verified = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!verified.ok) return verified.response;

    if (!this.livekit || !this.livekit.isConfigured()) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "VOICE_NOT_CONFIGURED",
          message: "Voice chat is not configured on this server yet. Text chat is still available.",
        },
      };
    }

    const doc = verified.museumRecord.document;
    const displayName =
      (parsed.data.displayName ?? doc.characters?.guest?.displayName ?? doc.meta.recipientName ?? "Guest")
        .trim()
        .slice(0, 32) || "Guest";

    const identity = `lnk_${verified.share.id}`;
    const res = await this.livekit.issueParticipantToken(
      verified.museumRecord.id,
      "guest",
      displayName,
      this.nowFn(),
      identity,
    );
    if (!res.ok) {
      return { status: res.status, body: { ok: false, code: res.code, message: res.message } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        livekitUrl: res.livekitUrl,
        token: res.token,
        roomName: res.roomName,
        identity: res.identity,
        expiresAt: res.expiresAt,
      },
    };
  }

  /**
   * POST /api/share/open — View-only share link load + short-lived signed media descriptors (no passcodes).
   */
  public async openShareLink(
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `share_open:${clientIp}`,
      60,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many requests. Please wait." },
      };
    }

    const parsed = ShareTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const verified = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!verified.ok) return verified.response;

    const [mediaUrls, music, shareCookie] = await Promise.all([
      this.buildSignedMediaMap(
        verified.share.museumId,
        "share_link",
        verified.share.id,
        baseUrl,
      ),
      this.buildMuseumMusicPayload(verified.share.museumId, baseUrl),
      this.mintShareMediaCookieHeader(
        verified.share.museumId,
        verified.share.id,
        baseUrl.toLowerCase().startsWith("https://"),
      ),
    ]);
    return {
      status: 200,
      setCookies: [shareCookie],
      body: {
        ok: true,
        role: "share_link",
        title: verified.museumRecord.title,
        museum: verified.museumRecord.document,
        mediaUrls,
        music,
        expiresAt: verified.share.expiresAt,
      },
    };
  }

  /**
   * GET /api/media/object/:objectKey — Server-checked private media streaming (HF bucket stays strictly server-side).
   * Authorizes via EITHER (1) active signed-in session (owner or viewer membership) OR (2) live-checked
   * short-lived HMAC `X-Media-Token` bound to a user or active share link.
   * Always returns HTTP 404 (never 403) when unauthorized so object existence is never leaked.
   */
  public async downloadMediaObject(
    objectKey: string,
    options: {
      session: AuthSessionContext | null;
      mediaToken: string | null | undefined;
      shareMediaCookie?: string | null | undefined;
      clientIp: string;
      rangeHeader?: string | null;
    },
  ): Promise<BinaryDownloadResponse> {
    const rl = await this.repo.consumeRateLimit(
      `media_dl:${options.clientIp}`,
      600,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        errorBody: { ok: false, code: "RATE_LIMITED", message: "Too many media requests." },
      };
    }

    const meta = await this.repo.getMediaObjectByKey(objectKey);
    if (!meta || meta.status !== "ready") {
      return {
        status: 404,
        errorBody: { ok: false, code: "NOT_FOUND", message: "Not found." },
      };
    }

    const museum = await this.repo.getMuseum(meta.museumId);
    if (!museum) {
      return {
        status: 404,
        errorBody: { ok: false, code: "NOT_FOUND", message: "Not found." },
      };
    }

    let authorized = false;
    const nowMs = this.nowFn();

    if (options.mediaToken) {
      const verified = await verifyTokenPayload<DownloadTokenPayload>(
        this.signingSecret,
        options.mediaToken,
        nowMs,
      );
      if (
        verified.ok &&
        verified.payload.kind === "download" &&
        verified.payload.objectKey === objectKey &&
        verified.payload.museumId === museum.id
      ) {
        if (verified.payload.grantType === "owner" || verified.payload.grantType === "viewer") {
          // Require an active matching session so sign-out / session revocation takes effect immediately
          if (options.session && options.session.userId === verified.payload.grantId) {
            if (museum.ownerId === verified.payload.grantId) {
              authorized = true;
            } else {
              const mem = await this.repo.getMembership(museum.id, verified.payload.grantId);
              if (mem) authorized = true;
            }
          }
        } else if (verified.payload.grantType === "share_link") {
          const share = await this.repo.getShareLinkById(verified.payload.grantId);
          if (
            share &&
            share.museumId === museum.id &&
            !share.revokedAt &&
            (!share.expiresAt || Date.parse(share.expiresAt) > nowMs)
          ) {
            authorized = true;
          }
        }
      }
    }

    if (!authorized && options.shareMediaCookie) {
      const verified = await verifyTokenPayload<ShareMediaCookiePayload>(
        this.signingSecret,
        options.shareMediaCookie,
        nowMs,
      );
      // Strictly scoped to the museum inside the signed cookie; re-checks share link in D1 on EVERY request!
      if (
        verified.ok &&
        verified.payload.kind === "share_media" &&
        verified.payload.museumId === museum.id
      ) {
        const share = await this.repo.getShareLinkById(verified.payload.shareLinkId);
        if (
          share &&
          share.museumId === museum.id &&
          !share.revokedAt &&
          (!share.expiresAt || Date.parse(share.expiresAt) > nowMs)
        ) {
          authorized = true;
        }
      }
    }

    if (!authorized && options.session) {
      if (museum.ownerId === options.session.userId) {
        authorized = true;
      } else {
        const mem = await this.repo.getMembership(museum.id, options.session.userId);
        if (mem) authorized = true;
      }
    }

    if (!authorized) {
      return {
        status: 404,
        errorBody: { ok: false, code: "NOT_FOUND", message: "Not found." },
      };
    }

    const rangeHeader = options.rangeHeader;

    // Single-object path (images, voice notes, multipart-assembled videos, and single-chunk videos)
    if ((meta.totalChunks ?? 1) <= 1) {
      // Zero-buffer streaming path (HF S3 / R2 native Range streaming — avoids loading large videos into Worker RAM)
      if (this.objects.getObjectStream && this.objects.headObject) {
        let head: { sizeBytes: number; mimeType?: string } | null = null;
        try {
          head = await this.objects.headObject(objectKey);
        } catch {
          return {
            status: 503,
            errorBody: {
              ok: false,
              code: "STORAGE_PROVIDER_UNAVAILABLE",
              message: "Private storage provider is temporarily unavailable.",
            },
          };
        }
        if (!head) {
          return {
            status: 404,
            errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media object missing." },
          };
        }
        const totalSize = head.sizeBytes;
        if (rangeHeader) {
          const parsedRange = parseSingleByteRange(rangeHeader, totalSize);
          if (!parsedRange.ok) {
            return {
              status: 416,
              headers: { "Content-Range": `bytes */${totalSize}` },
              errorBody: { ok: false, code: "RANGE_NOT_SATISFIABLE", message: "Invalid byte range." },
            };
          }
          const length = parsedRange.end - parsedRange.start + 1;
          let streamed: { stream: ReadableStream<Uint8Array>; mimeType: string; sizeBytes: number } | null = null;
          try {
            streamed = await this.objects.getObjectStream(objectKey, {
              offset: parsedRange.start,
              length,
            });
          } catch {
            return {
              status: 503,
              errorBody: {
                ok: false,
                code: "STORAGE_PROVIDER_UNAVAILABLE",
                message: "Private storage provider is temporarily unavailable.",
              },
            };
          }
          if (!streamed) {
            return {
              status: 404,
              errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media object missing." },
            };
          }
          return {
            status: 206,
            stream: streamed.stream,
            mimeType: streamed.mimeType,
            headers: {
              "Cache-Control": "private, no-store, no-transform",
              "Accept-Ranges": "bytes",
              "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
              "Content-Length": String(length),
            },
          };
        }
        let streamed: { stream: ReadableStream<Uint8Array>; mimeType: string; sizeBytes: number } | null = null;
        try {
          streamed = await this.objects.getObjectStream(objectKey);
        } catch {
          return {
            status: 503,
            errorBody: {
              ok: false,
              code: "STORAGE_PROVIDER_UNAVAILABLE",
              message: "Private storage provider is temporarily unavailable.",
            },
          };
        }
        if (!streamed) {
          return {
            status: 404,
            errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media object missing." },
          };
        }
        return {
          status: 200,
          stream: streamed.stream,
          mimeType: streamed.mimeType,
          headers: {
            "Cache-Control": "private, no-store, no-transform",
            "Accept-Ranges": "bytes",
            "Content-Length": String(totalSize),
          },
        };
      }

      let stored: { bytes: Uint8Array; mimeType: string } | null = null;
      try {
        stored = await this.objects.getObject(objectKey);
      } catch {
        return {
          status: 503,
          errorBody: {
            ok: false,
            code: "STORAGE_PROVIDER_UNAVAILABLE",
            message: "Private storage provider is temporarily unavailable.",
          },
        };
      }
      if (!stored) {
        return {
          status: 404,
          errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media object missing." },
        };
      }
      const totalSize = stored.bytes.byteLength;
      if (rangeHeader) {
        const parsedRange = parseSingleByteRange(rangeHeader, totalSize);
        if (!parsedRange.ok) {
          return {
            status: 416,
            headers: { "Content-Range": `bytes */${totalSize}` },
            errorBody: { ok: false, code: "RANGE_NOT_SATISFIABLE", message: "Invalid byte range." },
          };
        }
        const slice = stored.bytes.subarray(parsedRange.start, parsedRange.end + 1);
        return {
          status: 206,
          bytes: slice,
          mimeType: stored.mimeType,
          headers: {
            "Cache-Control": "private, no-store, no-transform",
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
            "Content-Length": String(slice.byteLength),
          },
        };
      }
      return {
        status: 200,
        bytes: stored.bytes,
        mimeType: stored.mimeType,
        headers: {
          "Cache-Control": "private, no-store, no-transform",
          "Accept-Ranges": "bytes",
          "Content-Length": String(totalSize),
        },
      };
    }

    // Multi-chunk private video path: stream ONE KV chunk at a time (or exact overlapping range)
    // without ever buffering the entire video into Worker memory!
    const allForMedia = await this.repo.listMediaObjectsForMediaId(meta.museumId, meta.mediaId);
    const variantRecords = allForMedia.filter((r) => r.variant === meta.variant);
    const orderedChunks = selectNewestCompleteChunkSet(variantRecords);
    if (!orderedChunks || orderedChunks[0]?.objectKey !== objectKey) {
      return {
        status: 404,
        errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Chunked media incomplete." },
      };
    }

    let totalSize = 0;
    const ranges = orderedChunks.map((chunk) => {
      const start = totalSize;
      totalSize += chunk.sizeBytes;
      return { chunk, start, end: totalSize - 1 };
    });

    if (rangeHeader) {
      const parsedRange = parseSingleByteRange(rangeHeader, totalSize);
      if (!parsedRange.ok) {
        return {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
          errorBody: { ok: false, code: "RANGE_NOT_SATISFIABLE", message: "Invalid byte range." },
        };
      }
      const { start, end } = parsedRange;
      const overlapping = ranges.filter((r) => r.end >= start && r.start <= end);
      const outLen = end - start + 1;
      const objectsStore = this.objects;
      let cursorIdx = 0;

      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (cursorIdx >= overlapping.length) {
            controller.close();
            return;
          }
          const seg = overlapping[cursorIdx++]!;
          const obj = await objectsStore.getObject(seg.chunk.objectKey);
          if (!obj) {
            controller.error(new Error("Chunk missing in private object store"));
            return;
          }
          const localStart = Math.max(0, start - seg.start);
          const localEnd = Math.min(obj.bytes.byteLength - 1, end - seg.start);
          if (localEnd >= localStart) {
            controller.enqueue(obj.bytes.subarray(localStart, localEnd + 1));
          }
        },
      });

      return {
        status: 206,
        stream,
        mimeType: meta.mimeType,
        headers: {
          "Cache-Control": "private, no-store, no-transform",
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Content-Length": String(outLen),
        },
      };
    }

    const objectsStore = this.objects;
    let chunkCursor = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (chunkCursor >= orderedChunks.length) {
          controller.close();
          return;
        }
        const chunk = orderedChunks[chunkCursor++]!;
        const obj = await objectsStore.getObject(chunk.objectKey);
        if (!obj) {
          controller.error(new Error("Chunk missing in private object store"));
          return;
        }
        controller.enqueue(obj.bytes);
      },
    });

    return {
      status: 200,
      stream,
      mimeType: meta.mimeType,
      headers: {
        "Cache-Control": "private, no-store, no-transform",
        "Accept-Ranges": "bytes",
        "Content-Length": String(totalSize),
      },
    };
  }

  /**
   * Phase 7 — Atomically appends a validated guestbook entry with CAS revision retry
   * so concurrent guestbook writes never overwrite each other or concurrent owner edits.
   * Broadcasts `guestbook_added` ONLY after D1 persistence commits.
   */
  private async appendGuestbookEntryAtomic(
    museumId: string,
    authorRole: MuseumRealtimeRole,
    input: { slotId: string; text: string; color?: string; clientRequestId?: string },
    enforceAllowGuestbook: boolean,
  ): Promise<ServiceResponse> {
    const cleanedText = sanitizeWallOrGuestbookText(input.text);
    if (cleanedText.length === 0) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_GUESTBOOK_TEXT", message: "Guestbook message cannot be empty." },
      };
    }
    if (cleanedText.length > GUESTBOOK_MAX_TEXT_LENGTH) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "GUESTBOOK_TEXT_TOO_LONG",
          message: `Guestbook message exceeds ${GUESTBOOK_MAX_TEXT_LENGTH} characters.`,
        },
      };
    }

    const maxAttempts = 6;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const latest = await this.repo.getMuseum(museumId);
      if (!latest) {
        return {
          status: 404,
          body: { ok: false, code: "MUSEUM_NOT_FOUND", message: "Museum not found." },
        };
      }

      const doc = latest.document;
      if (enforceAllowGuestbook && doc.settings?.allowGuestbook !== true) {
        return {
          status: 403,
          body: {
            ok: false,
            code: "GUESTBOOK_DISABLED",
            message: "Guestbook writing is disabled for this museum.",
          },
        };
      }

      const slot = doc.layout.slots.find((s) => s.id === input.slotId);
      if (!slot || slot.special !== "guestbook") {
        return {
          status: 400,
          body: {
            ok: false,
            code: "INVALID_GUESTBOOK_SLOT",
            message: "Target slot is not a valid guestbook wall.",
          },
        };
      }

      const existing = doc.guestbookEntries ?? [];
      const nowMs = this.nowFn();
      const nowIso = new Date(nowMs).toISOString();

      // Prevent accidental duplicate replay within 15 seconds (same role + slot + identical text)
      const duplicate = existing.find(
        (e) =>
          e.authorRole === authorRole &&
          e.slotId === slot.id &&
          e.text === cleanedText &&
          Math.abs(nowMs - Date.parse(e.createdAt)) <= 15_000,
      );
      if (duplicate) {
        return {
          status: 200,
          body: {
            ok: true,
            entry: duplicate,
            revision: latest.revision,
            deduplicated: true,
            guestbookEntries: existing,
          },
        };
      }

      if (existing.length >= GUESTBOOK_MAX_ENTRIES) {
        return {
          status: 409,
          body: {
            ok: false,
            code: "GUESTBOOK_FULL",
            message: "This guestbook has reached its 1,000-entry limit.",
          },
        };
      }

      const newEntry: GuestbookEntry = GuestbookEntrySchema.parse({
        id: generateId("gb", 10),
        slotId: slot.id,
        authorRole,
        text: cleanedText,
        ...(input.color ? { color: input.color } : {}),
        createdAt: nowIso,
      });

      const nextEntries = [...existing, newEntry];
      const nextRevision = latest.revision + 1;
      const nextDoc: Museum = {
        ...doc,
        guestbookEntries: nextEntries,
        meta: {
          ...doc.meta,
          updatedAt: nowIso,
          revision: nextRevision,
        },
      };

      const saved = await this.repo.updateMuseumIfRevisionMatches(latest.revision, {
        ...latest,
        document: nextDoc,
        revision: nextRevision,
        updatedAt: nowIso,
      });
      if (!saved) {
        continue; // Retry against latest revision on concurrent write
      }

      // Broadcast ONLY after persistent D1 write succeeded
      let broadcasted = false;
      if (this.realtimeAdmin?.broadcastGuestbookAdded) {
        try {
          broadcasted = await this.realtimeAdmin.broadcastGuestbookAdded(
            museumId,
            newEntry,
            nextRevision,
          );
        } catch {
          broadcasted = false;
        }
      }

      return {
        status: 201,
        body: {
          ok: true,
          entry: newEntry,
          revision: nextRevision,
          broadcasted,
          guestbookEntries: nextEntries,
        },
      };
    }

    return {
      status: 409,
      body: {
        ok: false,
        code: "CONFLICT",
        message: "Guestbook was busy — please try sending your note again.",
      },
    };
  }

  /**
   * POST /api/share/guestbook — Share-link visitor guestbook submission (rate-limited, no passcode).
   */
  public async submitShareGuestbookEntry(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const parsed = GuestShareGuestbookSubmitSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_GUESTBOOK_INPUT", message: "Invalid guestbook payload." },
      };
    }

    const access = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!access.ok) return access.response;

    const rl = await this.repo.consumeRateLimit(
      `guestbook_guest:${access.share.id}:${clientIp}`,
      10,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many guestbook notes right now. Please wait a moment.",
          retryAfterSec: rl.retryAfterSec,
        },
      };
    }

    return this.appendGuestbookEntryAtomic(
      access.museumRecord.id,
      "guest",
      {
        slotId: parsed.data.slotId,
        text: parsed.data.text,
        color: parsed.data.color,
        clientRequestId: parsed.data.clientRequestId,
      },
      true,
    );
  }

  /**
   * POST /api/share/guestbook/list — Share-link visitor read of confirmed persistent guestbook entries.
   */
  public async listShareGuestbookEntries(
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const parsed = GuestShareGuestbookListSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 404,
        body: { ok: false, code: "NOT_FOUND", message: "Not found." },
      };
    }
    const access = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!access.ok) return access.response;

    return {
      status: 200,
      body: {
        ok: true,
        museumId: access.museumRecord.id,
        revision: access.museumRecord.revision,
        allowGuestbook: access.museumRecord.document.settings?.allowGuestbook === true,
        guestbookEntries: access.museumRecord.document.guestbookEntries ?? [],
      },
    };
  }

  /**
   * POST /api/museums/:museumId/guestbook — Owner OR accepted viewer guestbook submission (rate-limited).
   */
  public async submitUserGuestbookEntry(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `guestbook_user:${museumId}:${session.userId}:${clientIp}`,
      auth.role === "owner" ? 20 : 10,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many guestbook notes right now. Please wait a moment.",
          retryAfterSec: rl.retryAfterSec,
        },
      };
    }

    const parsed = GuestbookSubmitBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_GUESTBOOK_INPUT", message: "Invalid guestbook payload." },
      };
    }

    return this.appendGuestbookEntryAtomic(
      museumId,
      auth.role === "owner" ? "host" : "guest",
      {
        slotId: parsed.data.slotId,
        text: parsed.data.text,
        color: parsed.data.color,
        clientRequestId: parsed.data.clientRequestId,
      },
      auth.role !== "owner",
    );
  }

  /**
   * GET /api/museums/:museumId/guestbook — Owner OR accepted viewer read of confirmed guestbook entries.
   */
  public async listUserGuestbookEntries(
    museumId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;
    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        revision: auth.record.revision,
        allowGuestbook: auth.record.document.settings?.allowGuestbook === true,
        guestbookEntries: auth.record.document.guestbookEntries ?? [],
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/guestbook/:entryId — Owner-only guestbook moderation delete (404 for viewers/others).
   */
  public async deleteOwnerGuestbookEntry(
    museumId: string,
    entryId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    if (!IdSchema.safeParse(entryId).success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_ENTRY_ID", message: "Invalid guestbook entry id." },
      };
    }

    const maxAttempts = 6;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const latest = attempt === 0 ? auth.record : await this.repo.getMuseum(museumId);
      if (!latest) {
        return {
          status: 404,
          body: { ok: false, code: "MUSEUM_NOT_FOUND", message: "Museum not found." },
        };
      }
      const existing = latest.document.guestbookEntries ?? [];
      if (!existing.some((e) => e.id === entryId)) {
        return {
          status: 404,
          body: { ok: false, code: "ENTRY_NOT_FOUND", message: "Guestbook entry not found." },
        };
      }

      const nextEntries = existing.filter((e) => e.id !== entryId);
      const nowIso = new Date(this.nowFn()).toISOString();
      const nextRevision = latest.revision + 1;
      const nextDoc: Museum = {
        ...latest.document,
        guestbookEntries: nextEntries,
        meta: {
          ...latest.document.meta,
          updatedAt: nowIso,
          revision: nextRevision,
        },
      };

      const saved = await this.repo.updateMuseumIfRevisionMatches(latest.revision, {
        ...latest,
        document: nextDoc,
        revision: nextRevision,
        updatedAt: nowIso,
      });
      if (!saved) continue;

      let broadcasted = false;
      if (this.realtimeAdmin?.broadcastGuestbookDeleted) {
        try {
          broadcasted = await this.realtimeAdmin.broadcastGuestbookDeleted(
            museumId,
            entryId,
            nextRevision,
          );
        } catch {
          broadcasted = false;
        }
      }

      return {
        status: 200,
        body: {
          ok: true,
          deleted: true,
          entryId,
          revision: nextRevision,
          broadcasted,
          guestbookEntries: nextEntries,
        },
      };
    }

    return {
      status: 409,
      body: { ok: false, code: "CONFLICT", message: "Concurrent update conflict. Please retry." },
    };
  }

  /**
   * PUT /api/museums/:museumId/settings — Owner-only settings update (e.g. live toggle `allowGuestbook`).
   */
  public async updateOwnerMuseumSettings(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = OwnerMuseumSettingsPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_SETTINGS", message: "Invalid museum settings payload." },
      };
    }

    const maxAttempts = 6;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const latest = attempt === 0 ? auth.record : await this.repo.getMuseum(museumId);
      if (!latest) {
        return {
          status: 404,
          body: { ok: false, code: "MUSEUM_NOT_FOUND", message: "Museum not found." },
        };
      }
      const nowIso = new Date(this.nowFn()).toISOString();
      const nextRevision = latest.revision + 1;
      const nextDoc: Museum = {
        ...latest.document,
        settings: {
          ...(latest.document.settings ?? {}),
          allowGuestbook: parsed.data.allowGuestbook,
        },
        meta: {
          ...latest.document.meta,
          updatedAt: nowIso,
          revision: nextRevision,
        },
      };
      const saved = await this.repo.updateMuseumIfRevisionMatches(latest.revision, {
        ...latest,
        document: nextDoc,
        revision: nextRevision,
        updatedAt: nowIso,
      });
      if (!saved) continue;

      return {
        status: 200,
        body: {
          ok: true,
          museumId,
          revision: nextRevision,
          allowGuestbook: parsed.data.allowGuestbook,
        },
      };
    }

    return {
      status: 409,
      body: { ok: false, code: "CONFLICT", message: "Concurrent update conflict. Please retry." },
    };
  }

  // ── Account Settings & Account Deletion (Section 3 & 8.7) ───────────────────

  public async updateAccountProfile(
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const parsed = UpdateProfileSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_NAME", message: "Display name is required (max 50 characters)." },
      };
    }
    const nowIso = new Date(this.nowFn()).toISOString();
    const ok = await this.repo.updateUserName(session.userId, parsed.data.name, nowIso);
    if (!ok) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }
    return {
      status: 200,
      body: { ok: true, name: parsed.data.name, updatedAt: nowIso },
    };
  }

  public async listAccountSessions(session: AuthSessionContext): Promise<ServiceResponse> {
    const nowIso = new Date(this.nowFn()).toISOString();
    const rows = await this.repo.listUserSessions(session.userId, nowIso);
    return {
      status: 200,
      body: {
        ok: true,
        sessions: rows.map((s) => {
          const parsedUa = parseUserAgentForSession(s.userAgent);
          return {
            id: s.id,
            isCurrent: s.id === session.sessionId,
            browser: parsedUa.browser,
            os: parsedUa.os,
            lastActiveAt: s.updatedAt,
            createdAt: s.createdAt,
            expiresAt: s.expiresAt,
          };
        }),
      },
    };
  }

  public async revokeAccountSession(
    session: AuthSessionContext,
    targetSessionId: string,
  ): Promise<ServiceResponse> {
    const deleted = await this.repo.deleteUserSession(session.userId, targetSessionId);
    if (!deleted) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        revoked: true,
        revokedCurrent: targetSessionId === session.sessionId,
      },
    };
  }

  public async revokeOtherAccountSessions(session: AuthSessionContext): Promise<ServiceResponse> {
    const count = await this.repo.deleteOtherUserSessions(session.userId, session.sessionId);
    return {
      status: 200,
      body: { ok: true, revokedCount: count },
    };
  }

  /**
   * DELETE /api/account — Requires a sign-in within the last 10 minutes.
   * Permanently deletes ONLY this user's sessions, provider links, museums, invitations,
   * share links, memberships, and HF bucket media files belonging to this user's museums.
   * Failed file deletions are recorded in `pending_object_deletions` for safe retry while
   * the user and all museum data are already permanently inaccessible.
   */
  public async deleteUserAccount(
    session: AuthSessionContext,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const nowMs = this.nowFn();
    if (nowMs - session.createdAtMs > ACCOUNT_DELETE_FRESH_MS) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "REAUTH_REQUIRED",
          message: "Sign in again to continue.",
        },
      };
    }

    const parsed = DeleteAccountSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "CONFIRMATION_REQUIRED", message: "Type DELETE to confirm." },
      };
    }

    const [ownedMuseumIds, sharedMuseumIds] = await Promise.all([
      this.repo.listOwnedMuseumIds(session.userId),
      this.repo.listSharedMuseumIds(session.userId),
    ]);

    // Immediately disconnect realtime & LiveKit for every owned and visited museum
    const roomTasks: Array<Promise<unknown>> = [];
    for (const mId of ownedMuseumIds) {
      if (this.realtimeAdmin) roomTasks.push(this.realtimeAdmin.closeRoom(mId));
      if (this.livekit) roomTasks.push(this.livekit.deleteRoom(mId));
    }
    for (const mId of sharedMuseumIds) {
      if (this.realtimeAdmin?.evictGrant) {
        roomTasks.push(this.realtimeAdmin.evictGrant(mId, "viewer", session.userId));
      }
      if (this.livekit) {
        roomTasks.push(this.livekit.removeParticipant(mId, `usr_${session.userId}`));
      }
    }
    await Promise.allSettled(roomTasks);

    const nowIso = new Date(nowMs).toISOString();
    await this.repo.deleteUserAccountCascade(session.userId, nowIso);

    // Drain queued HF bucket file deletions ONLY for this user's owned museums;
    // any failed object stays recorded in `pending_object_deletions` for safe retry while data stays inaccessible!
    let deletedObjectsCount = 0;
    let pendingDeletionCount = 0;
    for (const mId of ownedMuseumIds) {
      const res = await this.drainScopedPendingDeletions({ museumId: mId });
      deletedObjectsCount += res.deletedCount;
      pendingDeletionCount += res.remainingCount;
    }

    return {
      status: 200,
      body: {
        ok: true,
        deleted: true,
        deletedMuseumsCount: ownedMuseumIds.length,
        deletedObjectsCount,
        pendingDeletionCount,
      },
    };
  }

  // ── Shared Music (Owner CRUD, Viewer/Share Reads & Share Media Cookie) ────

  private async mintShareMediaCookieHeader(
    museumId: string,
    shareLinkId: string,
    isHttps: boolean,
  ): Promise<string> {
    const exp = this.nowFn() + SHARE_MEDIA_COOKIE_TTL_SEC * 1000;
    const token = await signTokenPayload(this.signingSecret, {
      kind: "share_media",
      museumId,
      shareLinkId,
      exp,
    } satisfies ShareMediaCookiePayload);
    const secureAttr = isHttps ? "; Secure" : "";
    return `${SHARE_MEDIA_COOKIE_NAME}=${encodeURIComponent(token)}; Max-Age=${SHARE_MEDIA_COOKIE_TTL_SEC}; Path=/api/media/object; HttpOnly${secureAttr}; SameSite=Lax`;
  }

  private mapSongRecordToDto(rec: MuseumSongRecord, cleanBase: string): MuseumSong {
    return {
      id: rec.id,
      museumId: rec.museumId,
      mediaId: rec.mediaId,
      title: rec.title,
      artist: rec.artist,
      durationSec: rec.durationSec,
      sizeBytes: rec.sizeBytes,
      mimeType: rec.mimeType,
      sha256: rec.sha256,
      hasCover: rec.hasCover,
      audioUrl: `${cleanBase}/api/media/object/${encodeURIComponent(rec.audioObjectKey)}`,
      coverUrl: rec.coverObjectKey
        ? `${cleanBase}/api/media/object/${encodeURIComponent(rec.coverObjectKey)}`
        : null,
      audioObjectKey: rec.audioObjectKey,
      coverObjectKey: rec.coverObjectKey,
      position: rec.position,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  }

  private async buildMuseumMusicPayload(
    museumId: string,
    baseUrl: string,
  ): Promise<MuseumMusicLibrary> {
    const cleanBase = normalizeBaseUrl(baseUrl);
    const [songs, rawSettings] = await Promise.all([
      this.repo.listMuseumSongs(museumId),
      this.repo.getMuseumMusicSettings(museumId),
    ]);
    const activeIds = new Set(songs.map((s) => s.id));
    const defaults = createDefaultMusicSettings();
    const settings: MuseumMusicSettings = rawSettings
      ? {
          startOnEnter: rawSettings.startOnEnter,
          allowVisitorControl: rawSettings.allowVisitorControl,
          firstSongId:
            rawSettings.firstSongId && activeIds.has(rawSettings.firstSongId)
              ? rawSettings.firstSongId
              : null,
          defaultVisitorVolume: rawSettings.defaultVisitorVolume,
        }
      : defaults;
    return {
      songs: songs.map((s) => this.mapSongRecordToDto(s, cleanBase)),
      settings,
      revision: rawSettings?.revision ?? 0,
    };
  }

  private async notifyRealtimeMusicUpdated(
    museumId: string,
    revision: number,
    deletedSongId?: string | null,
  ): Promise<void> {
    if (!this.realtimeAdmin?.broadcastMusicUpdated) return;
    const [songs, rawSettings] = await Promise.all([
      this.repo.listMuseumSongs(museumId),
      this.repo.getMuseumMusicSettings(museumId),
    ]);
    const activeIds = songs.map((s) => s.id);
    const defaults = createDefaultMusicSettings();
    const settings: MuseumMusicSettings = rawSettings
      ? {
          startOnEnter: rawSettings.startOnEnter,
          allowVisitorControl: rawSettings.allowVisitorControl,
          firstSongId:
            rawSettings.firstSongId && activeIds.includes(rawSettings.firstSongId)
              ? rawSettings.firstSongId
              : null,
          defaultVisitorVolume: rawSettings.defaultVisitorVolume,
        }
      : defaults;
    const songDurations: Record<string, number> = {};
    for (const s of songs) {
      songDurations[s.id] = Math.max(0, Number(s.durationSec) || 0);
    }
    try {
      await this.realtimeAdmin.broadcastMusicUpdated(museumId, {
        revision,
        settings,
        songIds: activeIds,
        songDurations,
        ...(deletedSongId ? { deletedSongId } : {}),
      });
    } catch {
      // Best-effort realtime broadcast; D1 state is authoritative
    }
  }

  /**
   * GET /api/museums/:museumId/music — Authenticated Owner OR Invited Viewer music library read.
   */
  public async getMuseumMusicForUser(
    museumId: string,
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumAccess(museumId, session.userId);
    if (!auth.ok) return auth.response;
    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, ...music } };
  }

  /**
   * POST /api/share/music — Share-link visitor read of museum music library (also renews 1h media cookie).
   */
  public async getMuseumMusicForShare(
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `share_music:${clientIp}`,
      120,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many requests. Please wait." },
      };
    }
    const parsed = ShareTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }
    const verified = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!verified.ok) return verified.response;

    const [music, shareCookie] = await Promise.all([
      this.buildMuseumMusicPayload(verified.share.museumId, baseUrl),
      this.mintShareMediaCookieHeader(
        verified.share.museumId,
        verified.share.id,
        baseUrl.toLowerCase().startsWith("https://"),
      ),
    ]);
    return {
      status: 200,
      setCookies: [shareCookie],
      body: { ok: true, ...music },
    };
  }

  /**
   * POST /api/share/media-cookie/renew — Renews the 1-hour `om_share_media` cookie while a share visit stays active.
   */
  public async renewShareMediaCookie(
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `share_renew:${clientIp}`,
      60,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many requests." },
      };
    }
    const parsed = ShareTokenBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }
    const verified = await this.verifyShareLinkAccess(parsed.data.shareToken);
    if (!verified.ok) return verified.response;

    const shareCookie = await this.mintShareMediaCookieHeader(
      verified.share.museumId,
      verified.share.id,
      baseUrl.toLowerCase().startsWith("https://"),
    );
    return {
      status: 200,
      setCookies: [shareCookie],
      body: {
        ok: true,
        museumId: verified.share.museumId,
        expiresAt: new Date(this.nowFn() + SHARE_MEDIA_COOKIE_TTL_SEC * 1000).toISOString(),
      },
    };
  }

  /**
   * POST /api/museums/:museumId/music/songs — Owner-only song registration after finalized audio (+ optional cover).
   */
  public async createMuseumSong(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = CreateMuseumSongSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_SONG", message: "Invalid song details." },
      };
    }

    const activeSongs = await this.repo.listMuseumSongs(museumId);
    if (activeSongs.length >= MAX_SONGS_PER_MUSEUM) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "SONG_LIMIT_REACHED",
          message: `Maximum ${MAX_SONGS_PER_MUSEUM} songs per museum.`,
        },
      };
    }

    const existingDup = await this.repo.getMuseumSongBySha256(museumId, parsed.data.sha256);
    if (existingDup) {
      return {
        status: 409,
        body: {
          ok: false,
          code: "DUPLICATE_SONG",
          message: "This song is already in the museum.",
          existingSongId: existingDup.id,
        },
      };
    }

    const mediaRecords = await this.repo.listMediaObjectsForMediaId(museumId, parsed.data.mediaId);
    const readyAudio = selectNewestCompleteChunkSet(
      mediaRecords.filter((r) => r.variant === "audio"),
    );
    if (!readyAudio || readyAudio.length === 0) {
      return {
        status: 400,
        body: { ok: false, code: "MEDIA_NOT_READY", message: "Song audio is not finalized." },
      };
    }
    const primaryAudio = readyAudio[0]!;
    const totalAudioSize = readyAudio.reduce((acc, c) => acc + c.sizeBytes, 0);
    if (totalAudioSize > MAX_SONG_BYTES) {
      return {
        status: 413,
        body: { ok: false, code: "FILE_TOO_LARGE", message: "File exceeds 30 MB." },
      };
    }
    if (
      primaryAudio.mimeType !== "audio/mpeg" &&
      primaryAudio.mimeType !== "audio/mp4" &&
      primaryAudio.mimeType !== "audio/aac"
    ) {
      return {
        status: 400,
        body: { ok: false, code: "UNSUPPORTED_MEDIA_TYPE", message: "Unsupported audio format." },
      };
    }

    let coverObjectKey: string | null = null;
    if (parsed.data.hasCover) {
      const readyCover = selectNewestCompleteChunkSet(
        mediaRecords.filter((r) => r.variant === "audio_cover"),
      );
      if (readyCover?.[0]) {
        coverObjectKey = readyCover[0].objectKey;
      }
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    const maxPos = activeSongs.reduce((m, s) => Math.max(m, s.position), -1);
    const record: MuseumSongRecord = {
      id: generateId("sng", 10),
      museumId,
      mediaId: parsed.data.mediaId,
      title: parsed.data.title,
      artist: parsed.data.artist,
      durationSec: Math.max(0, parsed.data.durationSec),
      sizeBytes: totalAudioSize,
      mimeType: primaryAudio.mimeType as MusicMimeType,
      sha256: parsed.data.sha256.toLowerCase(),
      hasCover: Boolean(coverObjectKey),
      audioObjectKey: primaryAudio.objectKey,
      coverObjectKey,
      position: maxPos + 1,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.repo.createMuseumSong(record);
    const revision = await this.repo.bumpMuseumMusicRevision(museumId, nowIso);
    await this.notifyRealtimeMusicUpdated(museumId, revision);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return {
      status: 201,
      body: {
        ok: true,
        song: this.mapSongRecordToDto(record, normalizeBaseUrl(baseUrl)),
        ...music,
      },
    };
  }

  /**
   * PATCH /api/museums/:museumId/music/songs/:songId — Owner-only rename (title 1..80, artist 0..60).
   */
  public async renameMuseumSong(
    museumId: string,
    songId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = RenameMuseumSongSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_SONG", message: "Invalid title or artist." },
      };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    const ok = await this.repo.updateMuseumSongMeta(
      museumId,
      songId,
      parsed.data.title,
      parsed.data.artist,
      nowIso,
    );
    if (!ok) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const revision = await this.repo.bumpMuseumMusicRevision(museumId, nowIso);
    await this.notifyRealtimeMusicUpdated(museumId, revision);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, ...music } };
  }

  /**
   * PUT /api/museums/:museumId/music/reorder — Owner-only song reorder.
   */
  public async reorderMuseumSongs(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = ReorderMuseumSongsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_ORDER", message: "Invalid song order." },
      };
    }

    const activeSongs = await this.repo.listMuseumSongs(museumId);
    const activeIds = new Set(activeSongs.map((s) => s.id));
    const uniqueIncoming = new Set(parsed.data.songIds);
    if (
      uniqueIncoming.size !== parsed.data.songIds.length ||
      uniqueIncoming.size !== activeIds.size ||
      !parsed.data.songIds.every((id) => activeIds.has(id))
    ) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_ORDER", message: "Song order must match active songs." },
      };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    await this.repo.reorderMuseumSongs(museumId, parsed.data.songIds, nowIso);
    const revision = await this.repo.bumpMuseumMusicRevision(museumId, nowIso);
    await this.notifyRealtimeMusicUpdated(museumId, revision);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, ...music } };
  }

  /**
   * DELETE /api/museums/:museumId/music/songs/:songId — Owner-only immediate soft-delete (6s Undo window).
   * File stays intact in HF bucket until `/purge` is called after 6 seconds (or cron sweeps).
   */
  public async softDeleteMuseumSong(
    museumId: string,
    songId: string,
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    const ok = await this.repo.softDeleteMuseumSong(museumId, songId, nowIso);
    if (!ok) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const revision = await this.repo.bumpMuseumMusicRevision(museumId, nowIso);
    await this.notifyRealtimeMusicUpdated(museumId, revision, songId);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, deletedSongId: songId, ...music } };
  }

  /**
   * POST /api/museums/:museumId/music/songs/:songId/restore — Owner-only Undo within 6-second window.
   */
  public async restoreMuseumSong(
    museumId: string,
    songId: string,
    session: AuthSessionContext,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const activeSongs = await this.repo.listMuseumSongs(museumId);
    if (activeSongs.length >= MAX_SONGS_PER_MUSEUM) {
      return {
        status: 409,
        body: { ok: false, code: "SONG_LIMIT_REACHED", message: "Maximum 50 songs per museum." },
      };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    const ok = await this.repo.restoreMuseumSong(museumId, songId, nowIso);
    if (!ok) {
      return { status: 404, body: { ok: false, code: "NOT_FOUND", message: "Not found." } };
    }

    const revision = await this.repo.bumpMuseumMusicRevision(museumId, nowIso);
    await this.notifyRealtimeMusicUpdated(museumId, revision);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, restoredSongId: songId, ...music } };
  }

  /**
   * DELETE /api/museums/:museumId/music/songs/:songId/purge — Owner-only permanent deletion after 6s Undo expires.
   * No-op if the song was restored before purge.
   */
  public async purgeSoftDeletedMuseumSong(
    museumId: string,
    songId: string,
    session: AuthSessionContext,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const purged = await this.repo.purgeSoftDeletedMuseumSong(museumId, songId);
    if (!purged) {
      return { status: 200, body: { ok: true, purged: false, songId } };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    await this.repo.enqueueMediaDeletionByMediaId(museumId, purged.mediaId, nowIso);
    const { deletedCount, remainingCount } = await this.drainScopedPendingDeletions({
      museumId,
      mediaId: purged.mediaId,
    });
    return {
      status: 200,
      body: {
        ok: true,
        purged: true,
        songId,
        deletedObjectsCount: deletedCount,
        pendingDeletionCount: remainingCount,
      },
    };
  }

  /**
   * PUT /api/museums/:museumId/music/settings — Owner-only music settings update.
   */
  public async updateMuseumMusicSettings(
    museumId: string,
    session: AuthSessionContext,
    rawBody: unknown,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyMuseumOwner(museumId, session.userId);
    if (!auth.ok) return auth.response;

    const parsed = MuseumMusicSettingsPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_SETTINGS", message: "Invalid music settings." },
      };
    }

    const [current, activeSongs] = await Promise.all([
      this.repo.getMuseumMusicSettings(museumId),
      this.repo.listMuseumSongs(museumId),
    ]);
    const defaults = createDefaultMusicSettings();
    const nextFirstSongId =
      parsed.data.firstSongId !== undefined
        ? parsed.data.firstSongId
        : (current?.firstSongId ?? defaults.firstSongId);

    if (nextFirstSongId !== null && !activeSongs.some((s) => s.id === nextFirstSongId)) {
      return {
        status: 400,
        body: { ok: false, code: "INVALID_FIRST_SONG", message: "Selected first song does not exist." },
      };
    }

    const nowIso = new Date(this.nowFn()).toISOString();
    const saved = await this.repo.upsertMuseumMusicSettings({
      museumId,
      startOnEnter: parsed.data.startOnEnter ?? current?.startOnEnter ?? defaults.startOnEnter,
      allowVisitorControl:
        parsed.data.allowVisitorControl ??
        current?.allowVisitorControl ??
        defaults.allowVisitorControl,
      firstSongId: nextFirstSongId,
      defaultVisitorVolume:
        parsed.data.defaultVisitorVolume ??
        current?.defaultVisitorVolume ??
        defaults.defaultVisitorVolume,
      revision: (current?.revision ?? 0) + 1,
      updatedAt: nowIso,
    });

    await this.notifyRealtimeMusicUpdated(museumId, saved.revision);

    const music = await this.buildMuseumMusicPayload(museumId, baseUrl);
    return { status: 200, body: { ok: true, ...music } };
  }

  private async buildSignedMediaMap(
    museumId: string,
    grantType: MuseumRealtimeGrantType,
    grantId: string,
    baseUrl: string,
  ): Promise<Record<string, Partial<Record<MediaVariantName, SignedDownloadDescriptor>>>> {
    const items = await this.repo.listMediaObjectsForMuseum(museumId);
    const nowMs = this.nowFn();
    const exp = nowMs + DOWNLOAD_URL_TTL_MS;
    const expiresAt = new Date(exp).toISOString();
    const cleanBase = normalizeBaseUrl(baseUrl);

    const byPair = new Map<string, MediaObjectRecord[]>();
    for (const item of items) {
      if (item.status !== "ready") continue;
      const key = `${item.mediaId}\0${item.variant}`;
      let list = byPair.get(key);
      if (!list) {
        list = [];
        byPair.set(key, list);
      }
      list.push(item);
    }

    const out: Record<string, Partial<Record<MediaVariantName, SignedDownloadDescriptor>>> = {};
    for (const group of byPair.values()) {
      const complete = selectNewestCompleteChunkSet(group);
      if (!complete) continue; // Never expose incomplete chunked videos!
      const primary = complete[0]!;
      const totalSize = complete.reduce((acc, c) => acc + c.sizeBytes, 0);

      const token = await signTokenPayload(this.signingSecret, {
        kind: "download",
        museumId,
        objectKey: primary.objectKey,
        grantType,
        grantId,
        exp,
      } satisfies DownloadTokenPayload);

      const entry = (out[primary.mediaId] ??= {});
      entry[primary.variant] = {
        url: `${cleanBase}/api/media/object/${encodeURIComponent(primary.objectKey)}`,
        token,
        expiresAt,
        mimeType: primary.mimeType,
        sizeBytes: totalSize,
        ...(complete.length > 1 ? { chunkCount: complete.length } : {}),
        ...(primary.width !== undefined ? { width: primary.width } : {}),
        ...(primary.height !== undefined ? { height: primary.height } : {}),
        exifStripped: primary.exifStripped,
        metadataSanitized: primary.metadataSanitized,
      };
    }
    return out;
  }
}
