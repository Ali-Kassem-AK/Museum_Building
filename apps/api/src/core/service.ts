import { z } from "zod";
import {
  IdSchema,
  MuseumSchema,
  type Museum,
} from "@our-museum/shared";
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
  VARIANT_MAX_BYTES,
  validateAndSanitizeMediaBytes,
  type MediaVariantName,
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
    variant: z.enum(["thumb", "large", "poster", "video", "voice"]),
    mimeType: z.string().min(3).max(100),
    sizeBytes: z.number().int().min(1).max(24 * 1024 * 1024),
  })
  .strict();

const FinalizeMediaSchema = z
  .object({
    uploadIds: z.array(IdSchema).min(1).max(6).optional(),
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
  mimeType?: string;
  errorBody?: { ok: false; code: string; message: string };
  headers?: Record<string, string>;
}

export type PreAuthorizeUploadResult =
  | {
      ok: true;
      record: MediaObjectRecord;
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

export interface MuseumApiServiceConfig {
  repo: MuseumRepository;
  objects: PrivateObjectStore;
  signingSecret: string;
  nowFn?: () => number;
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
  const slotIds = new Set(museum.layout.slots.map((s) => s.id));
  const artIds = new Set<string>();
  const usedSlots = new Set<string>();

  for (const art of museum.artworks) {
    if (artIds.has(art.id)) errors.push(`artworks: duplicate id ${art.id}`);
    artIds.add(art.id);
    if (!slotIds.has(art.slotId)) {
      errors.push(`artworks.${art.id}: unknown slotId ${art.slotId}`);
    }
    if (usedSlots.has(art.slotId)) {
      errors.push(`artworks.${art.id}: duplicate slot assignment ${art.slotId}`);
    }
    usedSlots.add(art.slotId);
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

export class MuseumApiService {
  private readonly repo: MuseumRepository;
  private readonly objects: PrivateObjectStore;
  private readonly signingSecret: string;
  private readonly nowFn: () => number;

  constructor(config: MuseumApiServiceConfig) {
    this.repo = config.repo;
    this.objects = config.objects;
    this.signingSecret = config.signingSecret;
    this.nowFn = config.nowFn ?? (() => Date.now());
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
   * Atomically moves up to `batchSize` expired unfinalized uploads into `pending_object_deletions`
   * and drains queued private-object deletions (retrying any previously failed KV deletions).
   */
  public async cleanupExpiredUploads(batchSize = 100): Promise<number> {
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    await this.repo.enqueueExpiredUnfinalizedUploads(nowMs, nowIso, batchSize);
    const drained = await this.drainPendingObjectDeletions(batchSize);
    return drained.deletedCount;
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
   * Verifies that every artwork & audioNote referenced by `museum` has all required `ready`
   * variants in private storage before committing a live update or creating/rotating a share link.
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
    const readyByMedia = new Map<string, Set<MediaVariantName>>();
    for (const obj of objects) {
      if (obj.status !== "ready") continue;
      let set = readyByMedia.get(obj.mediaId);
      if (!set) {
        set = new Set<MediaVariantName>();
        readyByMedia.set(obj.mediaId, set);
      }
      set.add(obj.variant);
    }

    const missing: string[] = [];
    for (const [mediaId, reqVariants] of required.entries()) {
      const readySet = readyByMedia.get(mediaId);
      for (const variant of reqVariants) {
        if (!readySet?.has(variant)) {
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
   * Atomically moves obsolete/superseded `ready` media objects into `pending_object_deletions`
   * (immediately removing them from `media_objects`), then attempts immediate KV deletion.
   * Any failed KV deletions remain durably queued for automatic retry.
   */
  private async pruneObsoleteReadyMedia(
    museumId: string,
    committedDoc: Museum,
  ): Promise<{ deletedCount: number; pendingCount: number }> {
    const required = requiredVariantsForMuseum(committedDoc);
    const allObjects = await this.repo.listMediaObjectsForMuseum(museumId);
    const readyObjects = allObjects.filter((o) => o.status === "ready");
    if (readyObjects.length === 0) return { deletedCount: 0, pendingCount: 0 };

    // Pick the single newest `ready` record for each active (mediaId, variant)
    const newestKept = new Map<string, MediaObjectRecord>();
    for (const obj of readyObjects) {
      const reqVariants = required.get(obj.mediaId);
      if (!reqVariants || !reqVariants.has(obj.variant)) continue;
      const pairKey = `${obj.mediaId}\0${obj.variant}`;
      const existing = newestKept.get(pairKey);
      if (!existing || obj.createdAt >= existing.createdAt) {
        newestKept.set(pairKey, obj);
      }
    }
    const keptUploadIds = new Set(Array.from(newestKept.values(), (o) => o.uploadId));
    const obsolete = readyObjects.filter((o) => !keptUploadIds.has(o.uploadId));
    if (obsolete.length === 0) return { deletedCount: 0, pendingCount: 0 };

    const nowIso = new Date(this.nowFn()).toISOString();
    const keys = await this.repo.enqueueMediaDeletionByUploadIds(
      obsolete.map((o) => ({
        uploadId: o.uploadId,
        objectKey: o.objectKey,
        museumId: o.museumId,
        mediaId: o.mediaId,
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

    const nowIso = new Date(this.nowFn()).toISOString();
    const nextRevision = auth.record.revision + 1;
    const doc: Museum = {
      ...validated.museum,
      id: museumId,
      meta: {
        ...validated.museum.meta,
        createdAt: auth.record.createdAt,
        updatedAt: nowIso,
        revision: nextRevision,
      },
    };

    await this.repo.updateMuseum({
      ...auth.record,
      document: doc,
      revision: nextRevision,
      updatedAt: nowIso,
    });

    const pruneOutcome = await this.pruneObsoleteReadyMedia(museumId, doc);

    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        revision: nextRevision,
        updatedAt: nowIso,
        prunedMediaCount: pruneOutcome.deletedCount,
        pendingMediaDeletions: pruneOutcome.pendingCount,
      },
    };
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

    const pending = await this.repo.listPendingObjectDeletions({ museumId, limit: 200 });
    const drained = await this.drainObjectKeys(pending.map((p) => p.objectKey));
    const remaining = await this.repo.countPendingObjectDeletions(museumId);

    if (remaining > 0) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "DELETION_INCOMPLETE",
          message:
            "Museum access was revoked, but some private media objects could not be deleted yet and are queued for automatic retry.",
          museumId,
          deletedObjectsCount: drained.deletedCount,
          pendingDeletionCount: remaining,
        },
      };
    }

    await this.repo.finalizeMuseumDeletion(museumId);
    return {
      status: 200,
      body: {
        ok: true,
        museumId,
        deletedObjectsCount: drained.deletedCount,
      },
    };
  }

  /**
   * POST /api/museums/:museumId/media/upload-url — Issue a short-lived signed single-use upload URL.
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

    const { mediaId, variant, mimeType, sizeBytes } = parsed.data;
    const maxBytes = VARIANT_MAX_BYTES[variant];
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

    // Opportunistically clean up abandoned incomplete uploads
    await this.cleanupExpiredUploads();

    const nowMs = this.nowFn();
    const expiresAtMs = nowMs + UPLOAD_URL_TTL_MS;
    const uploadId = generateId("upl", 12);
    const objectKey = generateObjectKey(museumId, variant);

    await this.repo.createMediaObject({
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
    });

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

    // Atomically claim pending -> uploading (or reclaim an expired uploading lease) BEFORE reading body bytes
    const nowMs = this.nowFn();
    const claimed = await this.repo.claimPendingUpload(
      uploadId,
      payload.museumId,
      payload.objectKey,
      nowMs,
      UPLOAD_CLAIM_LEASE_MS,
    );
    if (claimed) {
      return {
        ok: true,
        record: claimed,
        maxBytes: VARIANT_MAX_BYTES[claimed.variant],
      };
    }

    // Atomic claim failed — inspect current record to return the exact diagnostic status
    const rec = await this.repo.getMediaObjectByUploadId(uploadId);
    if (!rec || rec.museumId !== payload.museumId || rec.objectKey !== payload.objectKey) {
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
   * Releases an active `uploading` claim back to `pending` when an upload request fails cleanly
   * (interrupted stream, invalid Content-Length, oversized stream, or validation rejection).
   */
  public async releaseUploadClaim(uploadId: string): Promise<void> {
    await this.repo.releaseUploadClaim(uploadId);
  }

  /**
   * Completes a pre-authorized (atomically claimed) upload by validating/sanitizing the buffered
   * payload, writing it into private object storage, and atomically transitioning `uploading -> uploaded`.
   */
  public async completeAuthorizedUpload(
    rec: MediaObjectRecord,
    rawBytes: Uint8Array,
    declaredMime: string | undefined,
  ): Promise<ServiceResponse> {
    // Server-side binary magic check, dimension check, and EXIF/GPS stripping
    const sanitized = await validateAndSanitizeMediaBytes(
      rawBytes,
      rec.variant,
      declaredMime ?? rec.mimeType,
    );
    if (!sanitized.ok) {
      await this.repo.releaseUploadClaim(rec.uploadId);
      return {
        status: sanitized.code === "FILE_TOO_LARGE" ? 413 : 400,
        body: { ok: false, code: sanitized.code, message: sanitized.message },
      };
    }

    try {
      await this.objects.putObject(rec.objectKey, sanitized.bytes, sanitized.mimeType);
    } catch (err) {
      await this.repo.releaseUploadClaim(rec.uploadId);
      throw err;
    }

    const updated: MediaObjectRecord = {
      ...rec,
      status: "uploaded",
      mimeType: sanitized.mimeType,
      sizeBytes: sanitized.sizeBytes,
      width: sanitized.width,
      height: sanitized.height,
      sha256: sanitized.sha256,
      exifStripped: sanitized.exifStripped,
      metadataSanitized: sanitized.metadataSanitized,
      claimExpiresAtMs: null,
    };
    const committed = await this.repo.completeClaimedUpload(updated);
    if (!committed) {
      const nowIso = new Date(this.nowFn()).toISOString();
      await this.repo.enqueuePendingObjectDeletions(
        [
          {
            objectKey: rec.objectKey,
            museumId: rec.museumId,
            mediaId: rec.mediaId,
            reason: "upload_claim_lost",
          },
        ],
        nowIso,
      );
      await this.drainObjectKeys([rec.objectKey]);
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
        mimeType: updated.mimeType,
        sizeBytes: updated.sizeBytes,
        width: updated.width,
        height: updated.height,
        sha256: updated.sha256,
        exifStripped: updated.exifStripped,
        metadataSanitized: updated.metadataSanitized,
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
    return this.completeAuthorizedUpload(auth.record, rawBytes, declaredMime);
  }

  /**
   * POST /api/museums/:museumId/media/:mediaId/finalize — Verify uploaded variants exist & mark ready.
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

    // Verify every object genuinely exists in private object storage before marking ready
    const finalized: MediaObjectRecord[] = [];
    for (const item of toFinalize) {
      const stored = await this.objects.getObject(item.objectKey);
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
      const next: MediaObjectRecord = { ...item, status: "ready" };
      await this.repo.updateMediaObject(next);
      finalized.push(next);
    }

    return {
      status: 200,
      body: {
        ok: true,
        mediaId,
        variants: finalized.map((f) => ({
          variant: f.variant,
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
   * DELETE /api/museums/:museumId/media/:mediaId — Delete an individual media item & its private objects.
   * Atomically removes `media_objects` rows & enqueues keys into `pending_object_deletions`
   * before deleting from private object storage. Never reports HTTP 200 if KV deletion fails.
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

    const pending = await this.repo.listPendingObjectDeletions({ museumId, mediaId, limit: 200 });
    const drained = await this.drainObjectKeys(pending.map((p) => p.objectKey));
    if (drained.failedCount > 0) {
      return {
        status: 503,
        body: {
          ok: false,
          code: "DELETION_INCOMPLETE",
          message:
            "Media access was revoked, but private object deletion failed temporarily and is queued for automatic retry.",
          mediaId,
          deletedObjectsCount: drained.deletedCount,
          pendingDeletionCount: drained.failedCount,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        mediaId,
        deletedObjectsCount: drained.deletedCount,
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
    return {
      status: 200,
      body: {
        ok: true,
        revoked,
        revokedAt: revoked ? nowIso : null,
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
   */
  public async downloadSignedMedia(
    objectKey: string,
    mediaToken: string | null | undefined,
    clientIp: string,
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

    const stored = await this.objects.getObject(objectKey);
    if (!stored) {
      return {
        status: 404,
        errorBody: { ok: false, code: "MEDIA_NOT_FOUND", message: "Media object missing." },
      };
    }

    return {
      status: 200,
      bytes: stored.bytes,
      mimeType: stored.mimeType,
      headers: {
        "Cache-Control": "private, max-age=240, no-transform",
      },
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

    // Prefer newest ready object per (mediaId, variant) deterministically
    const sorted = [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const out: Record<string, Partial<Record<MediaVariantName, SignedDownloadDescriptor>>> = {};
    for (const item of sorted) {
      if (item.status !== "ready") continue;
      const token = await signTokenPayload(this.signingSecret, {
        kind: "download",
        museumId,
        objectKey: item.objectKey,
        scope,
        ...(shareId ? { shareId } : {}),
        exp,
      } satisfies DownloadTokenPayload);

      const entry = (out[item.mediaId] ??= {});
      entry[item.variant] = {
        url: `${cleanBase}/api/media/object/${encodeURIComponent(item.objectKey)}`,
        token,
        expiresAt,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        ...(item.width !== undefined ? { width: item.width } : {}),
        ...(item.height !== undefined ? { height: item.height } : {}),
        exifStripped: item.exifStripped,
        metadataSanitized: item.metadataSanitized,
      };
    }
    return out;
  }
}
