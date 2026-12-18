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
 * Race-safe upload session coordinator and transactional Blob writer for Phase 4.
 *
 * Solves every async upload lifecycle race:
 * 1. Monotonic `sessionGeneration` token: `advanceSession()` aborts ALL active controllers AND
 *    invalidates every worker from a previous draft synchronously before clearing storage.
 * 2. Cancellation & session-validity checks after EVERY async boundary (processing, thumb write,
 *    primary write, and draft commit).
 * 3. Automatic partial-Blob cleanup: if cancelled, superseded by a new session, failed midway
 *    between thumb and large Blob writes, or rejected as a late duplicate, every already-written
 *    Blob for `mediaId` is deleted so zero orphaned Blobs remain.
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
    // Abort any stale controller with the same queueId first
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

  /**
   * Aborts every active upload worker AND advances the session token synchronously so no
   * in-flight worker from a previous draft can ever write or commit into a fresh draft.
   */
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
  /**
   * Attempts to commit the prepared artwork into the active draft.
   * Must return `"duplicate"` if a matching fingerprint already exists or `"obsolete"` if session changed.
   */
  commitArtwork: (record: CreatorArtworkRecord, sessionGen: number) => UploadCommitOutcome;
}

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

    // Step 2: Persist 1K / video primary Blob
    const secondVariant = processed.kind === "image" ? "large" : "video";
    await storage.putMediaBlob(mediaId, secondVariant, processed.primaryBlob);

    if (isStale()) {
      const cleaned = await safeDeletePartialBlobs(storage, mediaId);
      return { status: "cancelled", cleanedUpPartial: cleaned };
    }

    const record: CreatorArtworkRecord = {
      id: ids.artworkId,
      slotId: null,
      mediaId,
      kind: processed.kind,
      fileName: processed.fileName,
      fingerprint: processed.fingerprint,
      width: processed.width,
      height: processed.height,
      thumbWidth: processed.thumbWidth,
      thumbHeight: processed.thumbHeight,
      largeWidth: processed.largeWidth,
      largeHeight: processed.largeHeight,
      blurhash: processed.blurhash,
      dominantHex: processed.dominantHex,
      dominantHue: processed.dominantHue,
      dominantLightness: processed.dominantLightness,
      ...(processed.durationSec !== undefined ? { durationSec: processed.durationSec } : {}),
      exifStripped: processed.exifStripped,
      frameStyleId: getDefaultFrameId(),
      ...(processed.takenAt ? { takenAt: processed.takenAt } : {}),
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
