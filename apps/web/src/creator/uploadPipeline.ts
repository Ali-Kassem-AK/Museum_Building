import type { CreatorArtworkRecord } from "./creatorDraft.js";
import {
  MediaProcessingError,
  type MediaValidationErrorCode,
  type ProcessedMediaResult,
} from "./mediaProcessor.js";
import {
  CreatorStorageError,
  type CreatorStorageAdapter,
  type StorageErrorCode,
} from "./storageAdapter.js";

/**
 * Race-safe upload session coordinator and transactional Blob writer for Phase 4 & Phase 12.
 *
 * Solves every async upload lifecycle race:
 * 1. Monotonic `sessionGeneration` token: `advanceSession()` aborts ALL active controllers AND
 *    invalidates every worker from a previous draft synchronously before clearing storage.
 * 2. Cancellation & session-validity checks after EVERY async boundary (processing, thumb write,
 *    large write, optional master write, and draft commit).
 * 3. Automatic partial-Blob cleanup: if cancelled, superseded by a new session, failed midway
 *    between variant writes, or rejected as a late duplicate, every already-written Blob for
 *    `mediaId` is deleted so zero orphaned Blobs remain.
 * 4. Atomic photo replacement (`executeReplaceArtworkJob`) preserving slotId, caption, frame,
 *    favorite, voice note, and Undo rollback capability.
 */

export class UploadSessionCoordinator {
  private generation = 1;
  private readonly controllers = new Map<string, AbortController>();

  public get currentGeneration(): number {
    return this.generation;
  }

  public isGenerationActive(gen: number): boolean {
    return this.generation === gen;
  }

  public register(queueId: string): { generation: number; controller: AbortController } {
    this.abortOne(queueId);
    const controller = new AbortController();
    this.controllers.set(queueId, controller);
    return { generation: this.generation, controller };
  }

  public unregister(queueId: string, controller: AbortController): void {
    if (this.controllers.get(queueId) === controller) {
      this.controllers.delete(queueId);
    }
  }

  public abortOne(queueId: string): boolean {
    const ac = this.controllers.get(queueId);
    if (!ac) return false;
    this.controllers.delete(queueId);
    ac.abort();
    return true;
  }

  public advanceSession(): number {
    this.generation += 1;
    const all = Array.from(this.controllers.values());
    this.controllers.clear();
    for (const ac of all) {
      ac.abort();
    }
    return this.generation;
  }

  public get activeCount(): number {
    return this.controllers.size;
  }
}

export type UploadCommitOutcome = "committed" | "duplicate" | "obsolete";

export type UploadJobOutcome =
  | { status: "committed"; record: CreatorArtworkRecord }
  | { status: "cancelled"; cleanedUpPartial: boolean }
  | { status: "duplicate"; cleanedUpPartial: boolean }
  | {
      status: "error";
      code: MediaValidationErrorCode | StorageErrorCode;
      isStorageError: boolean;
      cleanedUpPartial: boolean;
    };

export interface ExecuteUploadJobParams {
  file: File;
  queueId: string;
  coordinator: UploadSessionCoordinator;
  processFile: (file: File, signal: AbortSignal) => Promise<ProcessedMediaResult>;
  storage: CreatorStorageAdapter;
  createIds: () => { mediaId: string; artworkId: string };
  getDefaultFrameId: () => string;
  getNextOrder: () => number;
  commitArtwork: (record: CreatorArtworkRecord, sessionGen: number) => UploadCommitOutcome;
}

export interface ExecuteReplaceArtworkJobParams {
  artworkId: string;
  file: File;
  coordinator: UploadSessionCoordinator;
  processFile: (file: File, signal: AbortSignal) => Promise<ProcessedMediaResult>;
  storage: CreatorStorageAdapter;
  createMediaId: () => string;
  /** Commits the replacement media fields onto existing artwork while keeping slot/caption/frame/voice/order. */
  commitReplacement: (
    artworkId: string,
    replacement: Omit<
      CreatorArtworkRecord,
      "id" | "slotId" | "frameStyleId" | "matColor" | "caption" | "isFavorite" | "audioNoteId" | "order"
    >,
    sessionGen: number,
  ) => "committed" | "not_found" | "obsolete";
}

export type ReplaceArtworkJobOutcome =
  | { status: "committed"; mediaId: string }
  | { status: "cancelled"; cleanedUpPartial: boolean }
  | {
      status: "error";
      code: MediaValidationErrorCode | StorageErrorCode | "NOT_FOUND";
      isStorageError: boolean;
      cleanedUpPartial: boolean;
    };

async function safeDeletePartialBlobs(
  storage: CreatorStorageAdapter,
  mediaId: string,
): Promise<boolean> {
  try {
    await storage.deleteMediaBlobs(mediaId);
    return true;
  } catch {
    return false;
  }
}

function buildRecordMediaFields(
  mediaId: string,
  processed: ProcessedMediaResult,
): Omit<
  CreatorArtworkRecord,
  "id" | "slotId" | "frameStyleId" | "matColor" | "caption" | "isFavorite" | "audioNoteId" | "order"
> {
  return {
    mediaId,
    kind: processed.kind,
    fileName: processed.fileName,
    fingerprint: processed.fingerprint,
    width: processed.width,
    height: processed.height,
    thumbWidth: processed.thumbWidth,
    thumbHeight: processed.thumbHeight,
    ...(processed.wallWidth && processed.wallHeight
      ? {
          wallWidth: processed.wallWidth,
          wallHeight: processed.wallHeight,
          ...(processed.wallMimeType ? { wallMimeType: processed.wallMimeType } : {}),
          ...(processed.wallBytes ? { wallBytes: processed.wallBytes } : {}),
        }
      : {}),
    largeWidth: processed.largeWidth,
    largeHeight: processed.largeHeight,
    ...(processed.masterWidth && processed.masterHeight
      ? {
          masterWidth: processed.masterWidth,
          masterHeight: processed.masterHeight,
          ...(processed.masterMimeType ? { masterMimeType: processed.masterMimeType } : {}),
          ...(processed.masterBytes ? { masterBytes: processed.masterBytes } : {}),
        }
      : {}),
    ...(processed.thumbMimeType ? { thumbMimeType: processed.thumbMimeType } : {}),
    ...(processed.largeMimeType ? { largeMimeType: processed.largeMimeType } : {}),
    ...(processed.thumbBytes ? { thumbBytes: processed.thumbBytes } : {}),
    ...(processed.largeBytes ? { largeBytes: processed.largeBytes } : {}),
    ...(processed.hasAlpha ? { hasAlpha: true } : {}),
    ...(processed.pipelineVersion ? { pipelineVersion: processed.pipelineVersion } : {}),
    blurhash: processed.blurhash,
    dominantHex: processed.dominantHex,
    dominantHue: processed.dominantHue,
    dominantLightness: processed.dominantLightness,
    ...(processed.durationSec !== undefined ? { durationSec: processed.durationSec } : {}),
    exifStripped: processed.exifStripped,
    ...(processed.takenAt ? { takenAt: processed.takenAt } : {}),
  };
}

/**
 * Executes a single upload item end-to-end with transactional cleanup across every async step.
 */
export async function executeUploadJob(params: ExecuteUploadJobParams): Promise<UploadJobOutcome> {
  const {
    file,
    queueId,
    coordinator,
    processFile,
    storage,
    createIds,
    getDefaultFrameId,
    getNextOrder,
    commitArtwork,
  } = params;

  const { generation, controller } = coordinator.register(queueId);
  const { signal } = controller;
  const isStale = () => signal.aborted || !coordinator.isGenerationActive(generation);

  let mediaId: string | null = null;
  let wroteAnyBlob = false;

  try {
    if (isStale()) {
      return { status: "cancelled", cleanedUpPartial: false };
    }

    const processed = await processFile(file, signal);

    if (isStale()) {
      return { status: "cancelled", cleanedUpPartial: false };
    }

    const ids = createIds();
    mediaId = ids.mediaId;

    // Step 1: Persist thumbnail / poster Blob
    const firstVariant = processed.kind === "image" ? "thumb" : "poster";
    await storage.putMediaBlob(mediaId, firstVariant, processed.thumbBlob);
    wroteAnyBlob = true;

    if (isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    // Step 1b: Persist 1024px `wall` Blob when generated (images only)
    if (processed.kind === "image" && processed.wallBlob) {
      await storage.putMediaBlob(mediaId, "wall", processed.wallBlob);
      if (isStale()) {
        const cleaned = await safeDeletePartialBlobs(storage, mediaId);
        return { status: "cancelled", cleanedUpPartial: cleaned };
      }
    }

    // Step 2: Persist 2K wall (`large`) or video primary Blob
    const secondVariant = processed.kind === "image" ? "large" : "video";
    await storage.putMediaBlob(mediaId, secondVariant, processed.primaryBlob);

    if (isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    // Step 3: Persist optional high-resolution `master` Blob (when source > 2048px)
    if (processed.kind === "image" && processed.masterBlob) {
      await storage.putMediaBlob(mediaId, "master", processed.masterBlob);
      if (isStale()) {
        const cleaned = await safeDeletePartialBlobs(storage, mediaId);
        return { status: "cancelled", cleanedUpPartial: cleaned };
      }
    }

    const record: CreatorArtworkRecord = {
      id: ids.artworkId,
      slotId: null,
      ...buildRecordMediaFields(mediaId, processed),
      frameStyleId: getDefaultFrameId(),
      order: getNextOrder(),
    };

    const commitOutcome = commitArtwork(record, generation);
    if (commitOutcome === "duplicate") {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "duplicate", cleanedUpPartial: cleaned };
    }
    if (commitOutcome === "obsolete" || isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    return { status: "committed", record };
  } catch (err) {
    const cleaned =
      wroteAnyBlob && mediaId ? await safeDeletePartialBlobs(storage, mediaId) : false;

    if (isStale() || (err instanceof MediaProcessingError && err.code === "CANCELLED")) {
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }
    if (err instanceof CreatorStorageError) {
      return {
        status: "error",
        code: err.code,
        isStorageError: true,
        cleanedUpPartial: cleaned,
      };
    }
    const code: MediaValidationErrorCode =
      err instanceof MediaProcessingError ? err.code : "DECODE_FAILED";
    return {
      status: "error",
      code,
      isStorageError: false,
      cleanedUpPartial: cleaned,
    };
  } finally {
    coordinator.unregister(queueId, controller);
  }
}

/**
 * Phase 12 — Safe, atomic, non-destructive photo replacement flow for upgrading legacy
 * low-resolution artworks (or swapping an image) WITHOUT losing slot placement, caption,
 * frame style, mat color, favorite status, voice note, or Undo rollback.
 *
 * Old working Blobs are NEVER deleted by this job — reference-aware GC keeps them alive
 * while reachable from Undo history and cleans them only once superseded and unreachable.
 */
export async function executeReplaceArtworkJob(
  params: ExecuteReplaceArtworkJobParams,
): Promise<ReplaceArtworkJobOutcome> {
  const { artworkId, file, coordinator, processFile, storage, createMediaId, commitReplacement } =
    params;
  const queueId = `replace_${artworkId}`;
  const { generation, controller } = coordinator.register(queueId);
  const { signal } = controller;
  const isStale = () => signal.aborted || !coordinator.isGenerationActive(generation);

  let mediaId: string | null = null;
  let wroteAnyBlob = false;

  try {
    if (isStale()) return { status: "cancelled", cleanedUpPartial: false };

    const processed = await processFile(file, signal);
    if (isStale()) return { status: "cancelled", cleanedUpPartial: false };
    if (processed.kind !== "image") {
      throw new MediaProcessingError("UNSUPPORTED_TYPE", "Please choose an image file.");
    }

    mediaId = createMediaId();
    await storage.putMediaBlob(mediaId, "thumb", processed.thumbBlob);
    wroteAnyBlob = true;
    if (isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    if (processed.wallBlob) {
      await storage.putMediaBlob(mediaId, "wall", processed.wallBlob);
      if (isStale()) {
        const cleaned = await safeDeletePartialBlobs(storage, mediaId);
        return { status: "cancelled", cleanedUpPartial: cleaned };
      }
    }

    await storage.putMediaBlob(mediaId, "large", processed.primaryBlob);
    if (isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    if (processed.masterBlob) {
      await storage.putMediaBlob(mediaId, "master", processed.masterBlob);
      if (isStale()) {
        const cleaned = await safeDeletePartialBlobs(storage, mediaId);
        return { status: "cancelled", cleanedUpPartial: cleaned };
      }
    }

    const replacement = buildRecordMediaFields(mediaId, processed);
    const outcome = commitReplacement(artworkId, replacement, generation);
    if (outcome === "not_found") {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "error", code: "NOT_FOUND", isStorageError: false, cleanedUpPartial: cleaned };
    }
    if (outcome === "obsolete" || isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    return { status: "committed", mediaId };
  } catch (err) {
    const cleaned =
      wroteAnyBlob && mediaId ? await safeDeletePartialBlobs(storage, mediaId) : false;
    if (isStale() || (err instanceof MediaProcessingError && err.code === "CANCELLED")) {
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }
    if (err instanceof CreatorStorageError) {
      return { status: "error", code: err.code, isStorageError: true, cleanedUpPartial: cleaned };
    }
    const code: MediaValidationErrorCode =
      err instanceof MediaProcessingError ? err.code : "DECODE_FAILED";
    return { status: "error", code, isStorageError: false, cleanedUpPartial: cleaned };
  } finally {
    coordinator.unregister(queueId, controller);
  }
}
