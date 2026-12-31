import { z } from "zod";
import {
  AiRecommendRequestSchema,
  GUESTBOOK_MAX_ENTRIES,
  GUESTBOOK_MAX_TEXT_LENGTH,
  GuestShareGuestbookListSchema,
  GuestShareGuestbookSubmitSchema,
  GuestbookEntrySchema,
  GuestbookSubmitBodySchema,
  IdSchema,
  MAX_SINGLE_KV_OBJECT_BYTES,
  MAX_VIDEO_CHUNKS,
  MAX_VIDEO_TOTAL_BYTES,
  MUSEUM_RT_TICKET_TTL_MS,
  MuseumCharacterBaseSchema,
  MuseumDisplayNameSchema,
  MuseumSchema,
  OwnerMuseumSettingsPatchSchema,
  R2_MIN_MULTIPART_PART_BYTES,
  VARIANT_MAX_BYTES,
  VIDEO_CHUNK_BYTES,
  deriveMuseumRealtimeBounds,
  resolveEffectiveStoragePolicy,
  sanitizeWallOrGuestbookText,
  signMuseumRealtimeTicket,
  type EffectiveStorageBudgetPolicy,
  type GuestbookEntry,
  type MediaVariantName,
  type Museum,
  type MuseumCharacterBase,
  type MuseumRealtimeRole,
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
  constantTimeEqual,
  generateId,
  generateObjectKey,
  generateOwnerToken,
  generateShareToken,
  hashPasscode,
  sha256Hex,
  signTokenPayload,
  verifyPasscode,
  verifyTokenPayload,
} from "./crypto.js";
import {
  validateAndSanitizeMediaBytes,
  validateVideoContinuationChunk,
} from "./mediaSanitizer.js";
import type {
  MediaObjectRecord,
  MuseumRecord,
  MuseumRepository,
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
export const PASSCODE_MAX_ATTEMPTS = 5;
export const PASSCODE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const UploadUrlRequestSchema = z
  .object({
    mediaId: IdSchema,
    variant: z.enum(["thumb", "large", "master", "poster", "video", "voice"]),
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

const ShareConfigSchema = z
  .object({
    passcode: z.string().min(4).max(64).nullable().optional(),
    expiresInHours: z.number().min(0.01).max(24 * 365).nullable().optional(),
    rotateToken: z.boolean().optional(),
  })
  .strict();

const ShareInspectSchema = z
  .object({
    shareToken: z.string().min(16).max(128),
  })
  .strict();

const ShareUnlockSchema = z
  .object({
    shareToken: z.string().min(16).max(128),
    passcode: z.string().max(64).optional(),
  })
  .strict();

export interface ServiceResponse<T = unknown> {
  status: number;
  body: T;
  headers?: Record<string, string>;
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
  scope: "owner" | "guest";
  shareId?: string;
  exp: number;
}

const OwnerRealtimeTicketSchema = z
  .object({
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
  })
  .strict()
  .optional();

const GuestRealtimeTicketSchema = z
  .object({
    shareToken: z.string().min(16).max(160),
    passcode: z.string().max(64).optional(),
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
  })
  .strict();

export interface RealtimeRoomAdminPort {
  evictGuest(museumId: string): Promise<boolean>;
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
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader) return null;
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bearer ")) return null;
  const token = trimmed.slice(7).trim();
  return token.length >= 16 ? token : null;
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
   * GET /api/storage/summary — Privacy-safe aggregate shared storage budget & availability
   * (zero museum IDs, zero user content). Used by Creator Wizard to display live backend storage.
   */
  public async getPublicStorageSummary(clientIp: string): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `storage_summary:${clientIp}`,
      180,
      5 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many storage summary requests." },
      };
    }
    const summary = await this.buildProjectStorageSummary();
    return {
      status: 200,
      body: { ok: true, storage: summary },
    };
  }

  /**
   * GET /api/museums/:museumId/storage — Owner-authenticated shared + per-museum storage summary.
   */
  public async getOwnerMuseumStorage(
    museumId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;
    const summary = await this.buildProjectStorageSummary(museumId);
    return {
      status: 200,
      body: { ok: true, museumId, storage: summary },
    };
  }

  /**
   * GET /api/museums/:museumId/media/status — Owner-authenticated resumable upload status map.
   * Allows clients to recover cleanly after browser refresh or network dropouts by skipping
   * parts/variants that are already uploaded or finalized remotely.
   */
  public async getOwnerMuseumMediaStatus(
    museumId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const nowMs = this.nowFn();
    const records = await this.repo.listMediaObjectsForMuseum(museumId);
    const active = records.filter((r) => r.status === "ready" || r.expiresAtMs > nowMs);
    const summary = await this.buildProjectStorageSummary(museumId);

    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        storage: summary,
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
          r2Multipart: Boolean(r.r2UploadId),
        })),
      },
    };
  }

  /**
   * DELETE /api/museums/:museumId/media/upload/:uploadId — Cancels an unfinalized upload
   * reservation, aborts any incomplete R2 multipart session, deletes staged bytes if present,
   * and returns the updated shared storage summary.
   */
  public async cancelUploadReservation(
    museumId: string,
    uploadId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

    const summary = await this.buildProjectStorageSummary(museumId);
    return {
      status: 200,
      body: {
        ok: true,
        cancelled: res.cancelled,
        uploadId,
        storage: summary,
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
  async recommendMuseum(rawBody: unknown, clientIp: string): Promise<ServiceResponse> {
    const now = this.nowFn();
    const rl = await this.repo.consumeRateLimit(
      `ai_recommend:${clientIp}`,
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

  private async verifyOwner(
    museumId: string,
    authHeader: string | null | undefined,
    includeDeleting = false,
  ): Promise<
    | { ok: true; record: MuseumRecord }
    | { ok: false; response: ServiceResponse }
  > {
    const token = extractBearerToken(authHeader);
    if (!token || !token.startsWith("om_own_")) {
      return {
        ok: false,
        response: {
          status: 401,
          body: { ok: false, code: "UNAUTHORIZED", message: "Owner authorization required." },
        },
      };
    }
    const record = includeDeleting
      ? await this.repo.getMuseumIncludingDeleting(museumId)
      : await this.repo.getMuseum(museumId);
    if (!record) {
      return {
        ok: false,
        response: {
          status: 404,
          body: { ok: false, code: "MUSEUM_NOT_FOUND", message: "Museum not found." },
        },
      };
    }
    const providedHash = await sha256Hex(token);
    if (!constantTimeEqual(providedHash, record.ownerTokenHash)) {
      return {
        ok: false,
        response: {
          status: 403,
          body: { ok: false, code: "FORBIDDEN", message: "Invalid owner authorization." },
        },
      };
    }
    return { ok: true, record };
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
   * POST /api/museums — Create a new remote museum and issue an owner capability token.
   */
  public async createMuseum(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `create:${clientIp}`,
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
    const ownerToken = generateOwnerToken();
    const ownerTokenHash = await sha256Hex(ownerToken);
    const nowIso = new Date(this.nowFn()).toISOString();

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
      ownerTokenHash,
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
        ownerToken,
        revision: 1,
        createdAt: nowIso,
      },
    };
  }

  /**
   * GET /api/museums/:museumId — Owner-authenticated museum read with share summary & signed media URLs.
   */
  public async getOwnerMuseum(
    museumId: string,
    authHeader: string | null | undefined,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const share = await this.repo.getShareLinkByMuseumId(museumId);
    const mediaUrls = await this.buildSignedMediaMap(museumId, "owner", undefined, baseUrl);
    const nowMs = this.nowFn();
    const shareActive = Boolean(
      share &&
        !share.revokedAt &&
        (!share.expiresAt || Date.parse(share.expiresAt) > nowMs),
    );

    return {
      status: 200,
      body: {
        ok: true,
        museum: auth.record.document,
        revision: auth.record.revision,
        mediaUrls,
        share: share
          ? {
              active: shareActive,
              passcodeRequired: Boolean(share.passcodeHash),
              expiresAt: share.expiresAt,
              revokedAt: share.revokedAt,
            }
          : null,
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
    authHeader: string | null | undefined,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

      const updated = await this.repo.updateMuseumIfRevisionMatches(latest.revision, {
        ...latest,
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
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader, true);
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
    authHeader: string | null | undefined,
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

    if (totalChunks > 1 && variant !== "video") {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_UPLOAD_REQUEST",
          message: "Chunked uploads are supported for video variants only.",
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
    if (totalSizeBytes !== undefined && totalSizeBytes > MAX_VIDEO_TOTAL_BYTES) {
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
          r2Multipart: Boolean(existingPending.r2UploadId),
        },
      };
    }

    // 3. Determine whether native R2 Multipart Upload applies (R2 store + totalChunks > 1 + parts >= 5 MiB).
    const canUseNativeR2Multipart =
      totalChunks > 1 &&
      variant === "video" &&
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
          r.variant === "video" &&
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
              message: "Private media storage is temporarily unreachable. Please try again shortly.",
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
      const summary = await this.buildProjectStorageSummary(museumId);
      return {
        status: 413,
        body: {
          ok: false,
          code: "PROJECT_STORAGE_EXHAUSTED",
          message:
            "The shared private storage budget is full. Delete unused media or an old museum to free space.",
          storage: summary,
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
        r2Multipart: Boolean(r2UploadId),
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
    const isChunkedVideo = rec.variant === "video" && (rec.totalChunks ?? 1) > 1;
    const isContinuationChunk = isChunkedVideo && (rec.chunkIndex ?? 0) > 0;
    const maxBytes = isChunkedVideo ? VIDEO_CHUNK_BYTES : VARIANT_MAX_BYTES[rec.variant];

    const sanitized = isContinuationChunk
      ? await validateVideoContinuationChunk(
          rawBytes,
          (declaredMime ?? rec.mimeType) === "video/webm" ? "video/webm" : "video/mp4",
          maxBytes,
        )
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
    authHeader: string | null | undefined,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

    // Validate chunk completeness, ordering, uniqueness, and total video byte cap BEFORE marking any chunk ready!
    const videoItems = toFinalize.filter((i) => i.variant === "video");
    if (videoItems.length > 0) {
      const expectedChunks = Math.max(1, videoItems[0]!.totalChunks ?? 1);
      const seenIndices = new Set<number>();
      let videoTotalBytes = 0;
      for (const v of videoItems) {
        const tot = Math.max(1, v.totalChunks ?? 1);
        const idx = v.chunkIndex ?? 0;
        if (tot !== expectedChunks) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "INCOMPLETE_CHUNKS",
              message: "Video chunks have mismatched total chunk counts.",
            },
          };
        }
        if (idx < 0 || idx >= expectedChunks) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "INVALID_CHUNK_INDEX",
              message: `Video chunk index ${idx} is out of range.`,
            },
          };
        }
        if (seenIndices.has(idx)) {
          return {
            status: 400,
            body: {
              ok: false,
              code: "DUPLICATE_CHUNK",
              message: `Duplicate video chunk index ${idx} in finalization request.`,
            },
          };
        }
        seenIndices.add(idx);
        videoTotalBytes += v.sizeBytes;
      }
      if (seenIndices.size !== expectedChunks) {
        return {
          status: 400,
          body: {
            ok: false,
            code: "INCOMPLETE_CHUNKS",
            message: `Incomplete video upload: received ${seenIndices.size} of ${expectedChunks} chunks.`,
          },
        };
      }
      if (videoTotalBytes > MAX_VIDEO_TOTAL_BYTES) {
        return {
          status: 413,
          body: {
            ok: false,
            code: "FILE_TOO_LARGE",
            message: `Total video size exceeds ${Math.round(MAX_VIDEO_TOTAL_BYTES / (1024 * 1024))} MiB limit.`,
          },
        };
      }
    }

    // Native R2 Multipart assembly: if video parts share an active `r2UploadId` and `partEtag`,
    // complete the R2 multipart upload into ONE native R2 object and normalize metadata cleanly.
    const r2MultipartVideos = videoItems.filter((v) => Boolean(v.r2UploadId && v.partEtag));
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
            message: "Private storage provider is temporarily unavailable. Please retry.",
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

      const storage = await this.buildProjectStorageSummary(museumId);
      return {
        status: 200,
        body: {
          ok: true,
          mediaId,
          storage,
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
            message: "Private storage provider is temporarily unavailable. Please retry.",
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

    const storage = await this.buildProjectStorageSummary(museumId);
    return {
      status: 200,
      body: {
        ok: true,
        mediaId,
        storage,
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
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

  /**
   * POST /api/museums/:museumId/share — Create or rotate a 160-bit guest share link with optional passcode/expiry.
   */
  public async upsertShareLink(
    museumId: string,
    authHeader: string | null | undefined,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `share_create:${clientIp}`,
      30,
      15 * 60 * 1000,
      this.nowFn(),
    );
    if (!rl.allowed) {
      return {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSec) },
        body: { ok: false, code: "RATE_LIMITED", message: "Too many share link updates. Please wait." },
      };
    }

    const parsed = ShareConfigSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return {
        status: 400,
        body: {
          ok: false,
          code: "INVALID_SHARE_CONFIG",
          message: "Passcode must be 4–64 characters and expiry must be valid.",
        },
      };
    }

    // Refuse to create/rotate a guest share link while referenced media is missing or unfinalized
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
    const shareToken = generateShareToken();
    const shareTokenHash = await sha256Hex(shareToken);
    const passcodeHash =
      parsed.data.passcode && parsed.data.passcode.trim().length > 0
        ? await hashPasscode(parsed.data.passcode.trim())
        : null;
    const expiresAt =
      typeof parsed.data.expiresInHours === "number"
        ? new Date(nowMs + parsed.data.expiresInHours * 3600 * 1000).toISOString()
        : null;

    const shareRecord: ShareLinkRecord = {
      id: generateId("shr", 10),
      museumId,
      shareTokenHash,
      passcodeHash,
      expiresAt,
      revokedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.repo.upsertShareLink(shareRecord);

    // Reflect passcode/expiry metadata on the saved museum access object cleanly
    const updatedDoc: Museum = {
      ...auth.record.document,
      access: {
        passcodeRequired: Boolean(passcodeHash),
        ...(expiresAt ? { expiresAt } : {}),
      },
      meta: {
        ...auth.record.document.meta,
        updatedAt: nowIso,
      },
    };
    await this.repo.updateMuseum({
      ...auth.record,
      document: updatedDoc,
      updatedAt: nowIso,
    });

    return {
      status: 201,
      body: {
        ok: true,
        shareToken,
        passcodeRequired: Boolean(passcodeHash),
        expiresAt,
        active: true,
      },
    };
  }

  /**
   * POST /api/museums/:museumId/share/revoke — Stop Sharing immediately.
   */
  public async revokeShareLink(
    museumId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const nowIso = new Date(this.nowFn()).toISOString();
    const revoked = await this.repo.revokeShareLink(museumId, nowIso);
    // Immediately disconnect active guest from Durable Object room & LiveKit voice room
    const [rtRes, lkRes] = await Promise.allSettled([
      this.realtimeAdmin?.evictGuest(museumId),
      this.livekit?.removeParticipant(museumId, "guest"),
    ]);
    return {
      status: 200,
      body: {
        ok: true,
        revoked,
        revokedAt: revoked ? nowIso : null,
        realtimeGuestEvicted: rtRes.status === "fulfilled" ? Boolean(rtRes.value) : false,
        voiceGuestRemoved: lkRes.status === "fulfilled" ? Boolean(lkRes.value) : false,
      },
    };
  }

  private async verifyGuestShareAccess(
    shareToken: string,
    passcode: string | undefined,
    clientIp: string,
  ): Promise<
    | { ok: true; share: ShareLinkRecord; museumRecord: MuseumRecord }
    | { ok: false; response: ServiceResponse }
  > {
    const tokenHash = await sha256Hex(shareToken);
    const share = await this.repo.getShareLinkByTokenHash(tokenHash);
    if (!share) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Invalid museum link." } },
      };
    }
    if (share.revokedAt) {
      return {
        ok: false,
        response: {
          status: 410,
          body: { ok: false, code: "SHARE_REVOKED", message: "Sharing was stopped by the creator." },
        },
      };
    }
    if (share.expiresAt && Date.parse(share.expiresAt) <= this.nowFn()) {
      return {
        ok: false,
        response: {
          status: 410,
          body: { ok: false, code: "SHARE_EXPIRED", message: "This museum link has expired." },
        },
      };
    }

    if (share.passcodeHash) {
      const provided = passcode?.trim() ?? "";
      if (!provided) {
        return {
          ok: false,
          response: {
            status: 401,
            body: { ok: false, code: "PASSCODE_REQUIRED", message: "Passcode required." },
          },
        };
      }
      const passBucket = `passcode:${share.id}:${clientIp}`;
      const attemptRl = await this.repo.consumeRateLimit(
        passBucket,
        PASSCODE_MAX_ATTEMPTS,
        PASSCODE_WINDOW_MS,
        this.nowFn(),
      );
      if (!attemptRl.allowed) {
        return {
          ok: false,
          response: {
            status: 429,
            headers: { "Retry-After": String(attemptRl.retryAfterSec) },
            body: {
              ok: false,
              code: "PASSCODE_RATE_LIMITED",
              message: "Too many wrong passcode attempts. Please wait before trying again.",
              retryAfterSec: attemptRl.retryAfterSec,
            },
          },
        };
      }
      const passOk = await verifyPasscode(provided, share.passcodeHash);
      if (!passOk) {
        if (attemptRl.remaining === 0) {
          return {
            ok: false,
            response: {
              status: 429,
              headers: { "Retry-After": String(attemptRl.retryAfterSec) },
              body: {
                ok: false,
                code: "PASSCODE_RATE_LIMITED",
                message: "Too many wrong passcode attempts. Please wait before trying again.",
                retryAfterSec: attemptRl.retryAfterSec,
              },
            },
          };
        }
        return {
          ok: false,
          response: {
            status: 401,
            body: {
              ok: false,
              code: "WRONG_PASSCODE",
              message: "That passcode doesn't match.",
              remainingAttempts: attemptRl.remaining,
            },
          },
        };
      }
      await this.repo.resetRateLimit(passBucket);
    }

    const museumRecord = await this.repo.getMuseum(share.museumId);
    if (!museumRecord) {
      return {
        ok: false,
        response: { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Museum not found." } },
      };
    }

    return { ok: true, share, museumRecord };
  }

  private async mintSignedRealtimeTicketForMuseum(
    museumRecord: MuseumRecord,
    role: MuseumRealtimeRole,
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

    const displayName = (overrideDisplayName ?? defaultName).trim().slice(0, 32) || (role === "host" ? "Host" : "Guest");
    const characterBase = overrideCharacter ?? defaultChar;
    const bounds = deriveMuseumRealtimeBounds(doc.layout.minimap.bounds);
    const artworkIds = doc.artworks.slice(0, 600).map((a) => a.id);

    const ticket = await signMuseumRealtimeTicket(this.realtimeTicketSecret, {
      kind: "rt_ticket",
      jti: generateId("rtt", 12),
      museumId: museumRecord.id,
      role,
      displayName,
      characterBase,
      spawn: {
        x: sp.position[0],
        z: sp.position[2],
        rotY: sp.rotationY,
      },
      bounds,
      artworkIds,
      iat: nowMs,
      exp: expMs,
    });

    return {
      status: 200,
      body: {
        ok: true,
        museumId: museumRecord.id,
        role,
        displayName,
        characterBase,
        ticket,
        expiresAt: new Date(expMs).toISOString(),
      },
    };
  }

  /**
   * POST /api/museums/:museumId/realtime/ticket — Short-lived (60 s) signed multiplayer ticket for Owner.
   */
  public async issueOwnerRealtimeTicket(
    museumId: string,
    authHeader: string | null | undefined,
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

    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const parsed = OwnerRealtimeTicketSchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return { status: 400, body: { ok: false, code: "INVALID_REQUEST", message: "Invalid ticket request." } };
    }

    return this.mintSignedRealtimeTicketForMuseum(
      auth.record,
      "host",
      parsed.data?.characterBase,
      parsed.data?.displayName,
    );
  }

  /**
   * POST /api/share/realtime-ticket — Short-lived (60 s) signed multiplayer ticket for authenticated Guest.
   */
  public async issueGuestRealtimeTicket(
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

    const parsed = GuestRealtimeTicketSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Invalid museum link." } };
    }

    const verified = await this.verifyGuestShareAccess(
      parsed.data.shareToken,
      parsed.data.passcode,
      clientIp,
    );
    if (!verified.ok) return verified.response;

    return this.mintSignedRealtimeTicketForMuseum(
      verified.museumRecord,
      "guest",
      parsed.data.characterBase,
      parsed.data.displayName,
    );
  }

  /**
   * POST /api/museums/:museumId/voice/ticket — LiveKit voice-only participant token for Owner.
   */
  public async issueOwnerVoiceTicket(
    museumId: string,
    authHeader: string | null | undefined,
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

    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const parsed = OwnerRealtimeTicketSchema.safeParse(rawBody ?? {});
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

    const doc = auth.record.document;
    const displayName =
      (parsed.data?.displayName ?? doc.characters?.host?.displayName ?? doc.meta.creatorName ?? "Host")
        .trim()
        .slice(0, 32) || "Host";

    const res = await this.livekit.issueParticipantToken(museumId, "host", displayName, this.nowFn());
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
   * POST /api/share/voice-ticket — LiveKit voice-only participant token for authenticated Guest.
   */
  public async issueGuestVoiceTicket(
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

    const parsed = GuestRealtimeTicketSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Invalid museum link." } };
    }

    const verified = await this.verifyGuestShareAccess(
      parsed.data.shareToken,
      parsed.data.passcode,
      clientIp,
    );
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

    const res = await this.livekit.issueParticipantToken(
      verified.museumRecord.id,
      "guest",
      displayName,
      this.nowFn(),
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
   * POST /api/share/inspect — Guest token inspection (never leaks artworks/media before passcode unlock).
   */
  public async inspectShare(rawBody: unknown, clientIp: string): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `share_inspect:${clientIp}`,
      90,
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

    const parsed = ShareInspectSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, status: "invalid", code: "SHARE_INVALID" } };
    }

    const tokenHash = await sha256Hex(parsed.data.shareToken);
    const share = await this.repo.getShareLinkByTokenHash(tokenHash);
    if (!share) {
      return { status: 404, body: { ok: false, status: "invalid", code: "SHARE_INVALID" } };
    }
    if (share.revokedAt) {
      return { status: 410, body: { ok: false, status: "revoked", code: "SHARE_REVOKED" } };
    }
    if (share.expiresAt && Date.parse(share.expiresAt) <= this.nowFn()) {
      return { status: 410, body: { ok: false, status: "expired", code: "SHARE_EXPIRED" } };
    }

    const museumRec = await this.repo.getMuseum(share.museumId);
    if (!museumRec) {
      return { status: 404, body: { ok: false, status: "invalid", code: "SHARE_INVALID" } };
    }

    return {
      status: 200,
      body: {
        ok: true,
        status: share.passcodeHash ? "passcode_required" : "ok",
        passcodeRequired: Boolean(share.passcodeHash),
        expiresAt: share.expiresAt,
        preview: {
          title: museumRec.document.meta.title,
          themeId: museumRec.document.theme.themeId,
          language: museumRec.document.meta.language,
          recipientName: museumRec.document.meta.recipientName,
        },
      },
    };
  }

  /**
   * POST /api/share/unlock — Guest museum load + short-lived signed media descriptors.
   */
  public async unlockShare(
    rawBody: unknown,
    clientIp: string,
    baseUrl: string,
  ): Promise<ServiceResponse> {
    const rl = await this.repo.consumeRateLimit(
      `share_unlock:${clientIp}`,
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

    const parsed = ShareUnlockSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Invalid museum link." } };
    }

    const tokenHash = await sha256Hex(parsed.data.shareToken);
    const share = await this.repo.getShareLinkByTokenHash(tokenHash);
    if (!share) {
      return { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Invalid museum link." } };
    }
    if (share.revokedAt) {
      return { status: 410, body: { ok: false, code: "SHARE_REVOKED", message: "Sharing was stopped by the creator." } };
    }
    if (share.expiresAt && Date.parse(share.expiresAt) <= this.nowFn()) {
      return { status: 410, body: { ok: false, code: "SHARE_EXPIRED", message: "This museum link has expired." } };
    }

    if (share.passcodeHash) {
      const provided = parsed.data.passcode?.trim() ?? "";
      if (!provided) {
        return {
          status: 401,
          body: { ok: false, code: "PASSCODE_REQUIRED", message: "Passcode required." },
        };
      }
      // Atomically consume an attempt BEFORE verifying the passcode so parallel brute-force
      // bursts can never exceed PASSCODE_MAX_ATTEMPTS even under simultaneous requests.
      const passBucket = `passcode:${share.id}:${clientIp}`;
      const attemptRl = await this.repo.consumeRateLimit(
        passBucket,
        PASSCODE_MAX_ATTEMPTS,
        PASSCODE_WINDOW_MS,
        this.nowFn(),
      );
      if (!attemptRl.allowed) {
        return {
          status: 429,
          headers: { "Retry-After": String(attemptRl.retryAfterSec) },
          body: {
            ok: false,
            code: "PASSCODE_RATE_LIMITED",
            message: "Too many wrong passcode attempts. Please wait before trying again.",
            retryAfterSec: attemptRl.retryAfterSec,
          },
        };
      }
      const passOk = await verifyPasscode(provided, share.passcodeHash);
      if (!passOk) {
        if (attemptRl.remaining === 0) {
          return {
            status: 429,
            headers: { "Retry-After": String(attemptRl.retryAfterSec) },
            body: {
              ok: false,
              code: "PASSCODE_RATE_LIMITED",
              message: "Too many wrong passcode attempts. Please wait before trying again.",
              retryAfterSec: attemptRl.retryAfterSec,
            },
          };
        }
        return {
          status: 401,
          body: {
            ok: false,
            code: "WRONG_PASSCODE",
            message: "That passcode doesn't match.",
            remainingAttempts: attemptRl.remaining,
          },
        };
      }
      await this.repo.resetRateLimit(passBucket);
    }

    const museumRec = await this.repo.getMuseum(share.museumId);
    if (!museumRec) {
      return { status: 404, body: { ok: false, code: "SHARE_INVALID", message: "Museum not found." } };
    }

    const mediaUrls = await this.buildSignedMediaMap(share.museumId, "guest", share.id, baseUrl);
    return {
      status: 200,
      body: {
        ok: true,
        museum: museumRec.document,
        mediaUrls,
        expiresAt: share.expiresAt,
      },
    };
  }

  /**
   * GET /api/media/object/:objectKey — Private signed media download (header-first authorization).
   * Always checks HMAC signature, expiry, AND that the museum/share is still active!
   * Supports both single-object AND multi-chunk private video streaming + HTTP `Range` (`206`).
   */
  public async downloadSignedMedia(
    objectKey: string,
    mediaToken: string | null | undefined,
    clientIp: string,
    rangeHeader?: string | null,
  ): Promise<BinaryDownloadResponse> {
    const rl = await this.repo.consumeRateLimit(
      `media_dl:${clientIp}`,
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

    if (!mediaToken) {
      return {
        status: 401,
        errorBody: { ok: false, code: "UNAUTHORIZED", message: "Signed media token required." },
      };
    }

    const verified = await verifyTokenPayload<DownloadTokenPayload>(
      this.signingSecret,
      mediaToken,
      this.nowFn(),
    );
    if (!verified.ok) {
      return {
        status: verified.reason === "expired" ? 410 : 403,
        errorBody: {
          ok: false,
          code: verified.reason === "expired" ? "MEDIA_URL_EXPIRED" : "INVALID_MEDIA_TOKEN",
          message:
            verified.reason === "expired"
              ? "Signed media URL has expired."
              : "Invalid signed media token.",
        },
      };
    }

    const payload = verified.payload;
    if (payload.kind !== "download" || payload.objectKey !== objectKey) {
      return {
        status: 403,
        errorBody: { ok: false, code: "INVALID_MEDIA_TOKEN", message: "Signed media key mismatch." },
      };
    }

    // Re-verify museum exists AND (for guest scope) share link has not been revoked or expired
    const museum = await this.repo.getMuseum(payload.museumId);
    if (!museum) {
      return {
        status: 404,
        errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media not found." },
      };
    }
    if (payload.scope === "guest") {
      const share = await this.repo.getShareLinkByMuseumId(payload.museumId);
      if (
        !share ||
        share.id !== payload.shareId ||
        share.revokedAt ||
        (share.expiresAt && Date.parse(share.expiresAt) <= this.nowFn())
      ) {
        return {
          status: 410,
          errorBody: { ok: false, code: "SHARE_REVOKED", message: "Museum access is no longer active." },
        };
      }
    }

    const meta = await this.repo.getMediaObjectByKey(objectKey);
    if (!meta || meta.museumId !== payload.museumId || meta.status !== "ready") {
      return {
        status: 404,
        errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media not found." },
      };
    }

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
   * POST /api/share/guestbook — Narrowly scoped authenticated guest submission endpoint.
   * Validates share token, expiry, revocation, passcode unlock, `allowGuestbook`, slot,
   * text limits, and rate limits. Derives `authorRole: "guest"` strictly server-side.
   */
  public async submitGuestGuestbookEntry(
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

    const access = await this.verifyGuestShareAccess(
      parsed.data.shareToken,
      parsed.data.passcode,
      clientIp,
    );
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
   * POST /api/share/guestbook/list — Guest read of confirmed persistent guestbook entries.
   */
  public async listGuestGuestbookEntries(
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const parsed = GuestShareGuestbookListSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        status: 400,
        body: { ok: false, code: "SHARE_INVALID", message: "Invalid share token." },
      };
    }
    const access = await this.verifyGuestShareAccess(
      parsed.data.shareToken,
      parsed.data.passcode,
      clientIp,
    );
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
   * POST /api/museums/:museumId/guestbook — Owner-authenticated guestbook submission (`authorRole: "host"`).
   */
  public async submitOwnerGuestbookEntry(
    museumId: string,
    authHeader: string | null | undefined,
    rawBody: unknown,
    clientIp: string,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
    if (!auth.ok) return auth.response;

    const rl = await this.repo.consumeRateLimit(
      `guestbook_owner:${museumId}:${clientIp}`,
      20,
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
      "host",
      {
        slotId: parsed.data.slotId,
        text: parsed.data.text,
        color: parsed.data.color,
        clientRequestId: parsed.data.clientRequestId,
      },
      false,
    );
  }

  /**
   * GET /api/museums/:museumId/guestbook — Owner-authenticated read of confirmed guestbook entries.
   */
  public async listOwnerGuestbookEntries(
    museumId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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
   * DELETE /api/museums/:museumId/guestbook/:entryId — Owner-only guestbook moderation delete.
   * Atomically removes the entry with CAS retry and broadcasts `guestbook_deleted` after commit.
   */
  public async deleteOwnerGuestbookEntry(
    museumId: string,
    entryId: string,
    authHeader: string | null | undefined,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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
    authHeader: string | null | undefined,
    rawBody: unknown,
  ): Promise<ServiceResponse> {
    const auth = await this.verifyOwner(museumId, authHeader);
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

  private async buildSignedMediaMap(
    museumId: string,
    scope: "owner" | "guest",
    shareId: string | undefined,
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
        scope,
        ...(shareId ? { shareId } : {}),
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
