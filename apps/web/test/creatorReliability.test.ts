import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { t } from "@our-museum/ui";
import {
  assignArtworkToSlot,
  removeArtworkFromDraft,
  unassignArtworkFromSlot,
} from "../src/creator/arrangeEngine.js";
import {
  createInitialCreatorDraft,
  type CreatorArtworkRecord,
  type CreatorDraft,
} from "../src/creator/creatorDraft.js";
import { CreatorDraftController } from "../src/creator/draftController.js";
import {
  saveDraftBeforePreview,
  saveVoiceNoteTransactional,
} from "../src/creator/creatorPersistence.js";
import { BoundedHistory } from "../src/creator/history.js";
import {
  collectReachableMediaIds,
  garbageCollectUnreachableMedia,
} from "../src/creator/mediaGc.js";
import {
  MediaProcessingError,
  type ProcessedMediaResult,
} from "../src/creator/mediaProcessor.js";
import {
  CreatorStorageError,
  IndexedDbCreatorStorage,
  MemoryCreatorStorage,
  ResilientCreatorStorage,
  getCreatorStorage,
  type CreatorStorageAdapter,
  type MediaBlobVariantKey,
  type StorageFallbackReason,
  type StoragePersistenceMode,
} from "../src/creator/storageAdapter.js";
import {
  UploadSessionCoordinator,
  executeUploadJob,
} from "../src/creator/uploadPipeline.js";
import { StepPreview } from "../src/creator/components/StepPreview.js";
import { validateAndGenerateDraftLayout } from "../src/creator/creatorDraft.js";

function makeProcessedImage(name: string, fingerprint: string): ProcessedMediaResult {
  return {
    kind: "image",
    fileName: name,
    fingerprint,
    width: 1200,
    height: 900,
    thumbWidth: 320,
    thumbHeight: 240,
    largeWidth: 1024,
    largeHeight: 768,
    blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
    dominantHex: "#e67397",
    dominantHue: 340,
    dominantLightness: 68,
    exifStripped: true,
    originalBytes: 12000,
    processedBytes: 4200,
    thumbBlob: new Blob(["thumb-bytes"], { type: "image/jpeg" }),
    primaryBlob: new Blob(["large-bytes"], { type: "image/jpeg" }),
  };
}

function makeFakeFile(name: string): File {
  return new File(["pixels"], name, { type: "image/jpeg" });
}

function makeArtworkRecord(id: string, mediaId: string, order: number): CreatorArtworkRecord {
  return {
    id,
    slotId: null,
    mediaId,
    kind: "image",
    fileName: `${id}.jpg`,
    fingerprint: `fp_${id}`,
    width: 1000,
    height: 800,
    thumbWidth: 320,
    thumbHeight: 256,
    largeWidth: 1000,
    largeHeight: 800,
    blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
    dominantHex: "#d95b82",
    dominantHue: 340,
    dominantLightness: 60,
    exifStripped: true,
    frameStyleId: "frame_wood_thin",
    order,
  };
}

/**
 * Helper deferred promise for deterministic async race testing.
 */
function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Wraps a MemoryCreatorStorage to inject deterministic pauses or failures on specific calls.
 */
class HookedCreatorStorage implements CreatorStorageAdapter {
  public readonly inner: MemoryCreatorStorage;
  public onPutMediaBlob?: (
    mediaId: string,
    variant: MediaBlobVariantKey,
    blob: Blob,
  ) => Promise<void> | void;
  public onSaveDraft?: (draftId: string, draft: unknown) => Promise<void> | void;

  constructor(inner = new MemoryCreatorStorage()) {
    this.inner = inner;
  }

  public get backendName(): "indexeddb" | "memory" {
    return this.inner.backendName;
  }

  public get persistenceMode(): StoragePersistenceMode {
    return this.inner.persistenceMode;
  }

  public get fallbackReason(): StorageFallbackReason {
    return this.inner.fallbackReason;
  }

  public async saveDraft<T>(draftId: string, draft: T): Promise<void> {
    if (this.onSaveDraft) {
      await this.onSaveDraft(draftId, draft);
    }
    return this.inner.saveDraft(draftId, draft);
  }

  public loadDraft<T>(draftId: string): Promise<T | null> {
    return this.inner.loadDraft(draftId);
  }

  public deleteDraft(draftId: string): Promise<void> {
    return this.inner.deleteDraft(draftId);
  }

  public async putMediaBlob(
    mediaId: string,
    variant: MediaBlobVariantKey,
    blob: Blob,
  ): Promise<void> {
    if (this.onPutMediaBlob) {
      await this.onPutMediaBlob(mediaId, variant, blob);
    }
    return this.inner.putMediaBlob(mediaId, variant, blob);
  }

  public getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
    return this.inner.getMediaBlob(mediaId, variant);
  }

  public deleteMediaBlobs(mediaId: string): Promise<void> {
    return this.inner.deleteMediaBlobs(mediaId);
  }

  public clearAll(): Promise<void> {
    return this.inner.clearAll();
  }
}

describe("Phase 4 Reliability — 1. Upload lifecycle races", () => {
  it("Start Fresh aborts all active upload controllers and leaves zero artworks or Blobs behind", async () => {
    const coordinator = new UploadSessionCoordinator();
    const storage = new MemoryCreatorStorage();
    const committed: CreatorArtworkRecord[] = [];
    const gates = [createDeferred<void>(), createDeferred<void>(), createDeferred<void>()];
    const observedAborts: boolean[] = [false, false, false];

    const jobs = gates.map((gate, i) =>
      executeUploadJob({
        file: makeFakeFile(`photo-${i}.jpg`),
        queueId: `q_${i}`,
        coordinator,
        storage,
        createIds: () => ({ mediaId: `cm_${i}`, artworkId: `ca_${i}` }),
        getDefaultFrameId: () => "frame_wood_thin",
        getNextOrder: () => committed.length,
        processFile: async (file, signal) => {
          signal.addEventListener("abort", () => {
            observedAborts[i] = true;
            gate.resolve();
          });
          await gate.promise;
          if (signal.aborted) {
            throw new MediaProcessingError("CANCELLED", "Cancelled");
          }
          return makeProcessedImage(file.name, `fp_${i}`);
        },
        commitArtwork: (rec, gen) => {
          if (!coordinator.isGenerationActive(gen)) return "obsolete";
          committed.push(rec);
          return "committed";
        },
      }),
    );

    expect(coordinator.activeCount).toBe(3);

    // Simulate user clicking "Start Fresh" while all 3 uploads are running
    coordinator.advanceSession();
    await storage.clearAll();

    const outcomes = await Promise.all(jobs);
    expect(observedAborts).toEqual([true, true, true]);
    expect(outcomes.every((o) => o.status === "cancelled")).toBe(true);
    expect(committed).toHaveLength(0);
    expect(storage.listBlobKeys()).toHaveLength(0);
    expect(coordinator.activeCount).toBe(0);
  });

  it("cancelling after image processing during IndexedDB persistence cleans up partial thumb Blob", async () => {
    const coordinator = new UploadSessionCoordinator();
    const hooked = new HookedCreatorStorage();
    const thumbWritten = createDeferred<void>();
    const resumeAfterThumb = createDeferred<void>();
    const committed: CreatorArtworkRecord[] = [];

    hooked.onPutMediaBlob = async (_mediaId, variant) => {
      if (variant === "thumb") {
        // Pause after writing thumb so we can simulate cancellation between thumb & large writes
        queueMicrotask(() => thumbWritten.resolve());
        await resumeAfterThumb.promise;
      }
    };

    const jobPromise = executeUploadJob({
      file: makeFakeFile("sunset.jpg"),
      queueId: "q_cancel_mid_idb",
      coordinator,
      storage: hooked,
      createIds: () => ({ mediaId: "cm_partial", artworkId: "ca_partial" }),
      getDefaultFrameId: () => "frame_wood_thin",
      getNextOrder: () => 0,
      processFile: async (file) => makeProcessedImage(file.name, "fp_sunset"),
      commitArtwork: (rec) => {
        committed.push(rec);
        return "committed";
      },
    });

    // Wait until thumb Blob write is in flight, then cancel the queue item
    await thumbWritten.promise;
    expect(coordinator.abortOne("q_cancel_mid_idb")).toBe(true);
    resumeAfterThumb.resolve();

    const outcome = await jobPromise;
    expect(outcome).toEqual({ status: "cancelled", cleanedUpPartial: true });
    expect(committed).toHaveLength(0);
    expect(hooked.inner.listBlobKeys()).toHaveLength(0);
    expect(await hooked.getMediaBlob("cm_partial", "thumb")).toBeNull();
    expect(await hooked.getMediaBlob("cm_partial", "large")).toBeNull();
  });

  it("obsolete worker finishing after a new draft is created cannot mutate the new draft and cleans up Blobs", async () => {
    const coordinator = new UploadSessionCoordinator();
    const hooked = new HookedCreatorStorage();
    const largeWriteStarted = createDeferred<void>();
    const releaseLargeWrite = createDeferred<void>();

    let activeDraftId = "draft_old";
    const newDraftArtworks: CreatorArtworkRecord[] = [];

    hooked.onPutMediaBlob = async (_mediaId, variant) => {
      if (variant === "large") {
        largeWriteStarted.resolve();
        await releaseLargeWrite.promise;
      }
    };

    const obsoleteJob = executeUploadJob({
      file: makeFakeFile("old-draft-photo.jpg"),
      queueId: "q_obsolete",
      coordinator,
      storage: hooked,
      createIds: () => ({ mediaId: "cm_obsolete", artworkId: "ca_obsolete" }),
      getDefaultFrameId: () => "frame_wood_thin",
      getNextOrder: () => newDraftArtworks.length,
      processFile: async (file) => makeProcessedImage(file.name, "fp_obsolete"),
      commitArtwork: (rec, sessionGen) => {
        if (!coordinator.isGenerationActive(sessionGen)) return "obsolete";
        newDraftArtworks.push(rec);
        return "committed";
      },
    });

    // Wait until the worker has already written thumb and is awaiting large Blob write
    await largeWriteStarted.promise;

    // User starts a brand-new draft & clears storage
    coordinator.advanceSession();
    activeDraftId = "draft_new";
    await hooked.clearAll();

    // Now the obsolete worker's large Blob write finishes AFTER clearAll()!
    releaseLargeWrite.resolve();

    const outcome = await obsoleteJob;
    expect(activeDraftId).toBe("draft_new");
    expect(outcome).toEqual({ status: "cancelled", cleanedUpPartial: true });
    expect(newDraftArtworks).toHaveLength(0);
    // Crucial: even though large write landed AFTER clearAll(), the obsolete worker deleted its own partial Blobs!
    expect(hooked.inner.listBlobKeys()).toHaveLength(0);
  });

  it("partial Blob write followed by storage failure cleans up already-written Blobs and reports storage error", async () => {
    const coordinator = new UploadSessionCoordinator();
    const hooked = new HookedCreatorStorage();

    hooked.onPutMediaBlob = (_mediaId, variant) => {
      if (variant === "large") {
        throw new CreatorStorageError("QUOTA_EXCEEDED", "Quota exceeded on large image");
      }
    };

    const outcome = await executeUploadJob({
      file: makeFakeFile("huge-photo.jpg"),
      queueId: "q_quota",
      coordinator,
      storage: hooked,
      createIds: () => ({ mediaId: "cm_quota", artworkId: "ca_quota" }),
      getDefaultFrameId: () => "frame_wood_thin",
      getNextOrder: () => 0,
      processFile: async (file) => makeProcessedImage(file.name, "fp_huge"),
      commitArtwork: () => "committed",
    });

    expect(outcome).toEqual({
      status: "error",
      code: "QUOTA_EXCEEDED",
      isStorageError: true,
      cleanedUpPartial: true,
    });
    // Thumb written before the failure MUST have been cleaned up
    expect(hooked.inner.listBlobKeys()).toHaveLength(0);
  });

  it("late duplicate detection deletes newly written Blobs so zero orphaned Blobs remain", async () => {
    const coordinator = new UploadSessionCoordinator();
    const storage = new MemoryCreatorStorage();

    const outcome = await executeUploadJob({
      file: makeFakeFile("dup.jpg"),
      queueId: "q_dup",
      coordinator,
      storage,
      createIds: () => ({ mediaId: "cm_dup", artworkId: "ca_dup" }),
      getDefaultFrameId: () => "frame_wood_thin",
      getNextOrder: () => 1,
      processFile: async (file) => makeProcessedImage(file.name, "fp_existing"),
      commitArtwork: () => "duplicate",
    });

    expect(outcome).toEqual({ status: "duplicate", cleanedUpPartial: true });
    expect(storage.listBlobKeys()).toHaveLength(0);
  });
});

describe("Phase 4 Reliability — 2. Reference-aware media GC without breaking Undo/Redo", () => {
  it("preserves deleted artwork & voice Blobs while Undo can restore them, then removes them once unreachable", async () => {
    const storage = new MemoryCreatorStorage();
    const history = new BoundedHistory<CreatorDraft>(4);
    const tracked = new Set<string>(["cm_1", "cm_2", "vm_1"]);

    // Store real Blobs for 2 artworks and 1 voice note
    await storage.putMediaBlob("cm_1", "thumb", new Blob(["t1"]));
    await storage.putMediaBlob("cm_1", "large", new Blob(["l1"]));
    await storage.putMediaBlob("cm_2", "thumb", new Blob(["t2"]));
    await storage.putMediaBlob("cm_2", "large", new Blob(["l2"]));
    await storage.putMediaBlob("vm_1", "voice", new Blob(["voice-1"]));

    const art1: CreatorArtworkRecord = {
      ...makeArtworkRecord("ca_1", "cm_1", 0),
      audioNoteId: "vn_1",
    };
    const art2 = makeArtworkRecord("ca_2", "cm_2", 1);

    let draft: CreatorDraft = {
      ...createInitialCreatorDraft(1001),
      artworks: [art1, art2],
      voiceNotes: {
        vn_1: {
          id: "vn_1",
          artworkId: "ca_1",
          mediaId: "vm_1",
          durationSec: 4.5,
          mimeType: "audio/webm",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      },
    };

    // Step 1: Delete artwork ca_1 (which also drops vn_1)
    history.push(draft, "delete-artwork");
    draft = removeArtworkFromDraft(draft, "ca_1");
    expect(draft.artworks.map((a) => a.id)).toEqual(["ca_2"]);
    expect(draft.voiceNotes["vn_1"]).toBeUndefined();

    // Run GC: cm_1 and vm_1 MUST remain because Undo snapshot still references them!
    const deletedAfterDelete = await garbageCollectUnreachableMedia(
      storage,
      tracked,
      draft,
      history.getAllSnapshots(),
    );
    expect(deletedAfterDelete).toEqual([]);
    expect(await storage.getMediaBlob("cm_1", "thumb")).not.toBeNull();
    expect(await storage.getMediaBlob("cm_1", "large")).not.toBeNull();
    expect(await storage.getMediaBlob("vm_1", "voice")).not.toBeNull();

    // Step 2: Undo restores ca_1 and vn_1 with working Blobs still intact
    const undone = history.undo(draft);
    expect(undone).not.toBeNull();
    draft = undone!.snapshot;
    expect(draft.artworks.map((a) => a.id)).toEqual(["ca_1", "ca_2"]);
    expect(draft.voiceNotes["vn_1"]?.mediaId).toBe("vm_1");
    expect(await storage.getMediaBlob("cm_1", "thumb")).not.toBeNull();
    expect(await storage.getMediaBlob("vm_1", "voice")).not.toBeNull();

    // Step 3: Redo removes ca_1 again; cm_1 & vm_1 still preserved while Undo exists
    const redone = history.redo(draft);
    expect(redone).not.toBeNull();
    draft = redone!.snapshot;
    expect(draft.artworks.map((a) => a.id)).toEqual(["ca_2"]);
    const deletedAfterRedo = await garbageCollectUnreachableMedia(
      storage,
      tracked,
      draft,
      history.getAllSnapshots(),
    );
    expect(deletedAfterRedo).toEqual([]);

    // Step 4: Push enough new edits to evict the old snapshot containing ca_1 & vn_1 (maxEntries = 4)
    for (let i = 0; i < 4; i += 1) {
      history.push(draft, `edit-${i}`);
      draft = { ...draft, title: `Title ${i}` };
    }

    // Now neither current draft nor any retained history snapshot references cm_1 or vm_1
    const reachable = collectReachableMediaIds(draft, history.getAllSnapshots());
    expect(reachable.has("cm_1")).toBe(false);
    expect(reachable.has("vm_1")).toBe(false);
    expect(reachable.has("cm_2")).toBe(true);

    const deletedAfterEviction = await garbageCollectUnreachableMedia(
      storage,
      tracked,
      draft,
      history.getAllSnapshots(),
    );
    expect(deletedAfterEviction.sort()).toEqual(["cm_1", "vm_1"]);
    expect(await storage.getMediaBlob("cm_1", "thumb")).toBeNull();
    expect(await storage.getMediaBlob("cm_1", "large")).toBeNull();
    expect(await storage.getMediaBlob("vm_1", "voice")).toBeNull();
    // Still-active artwork ca_2 MUST remain intact
    expect(await storage.getMediaBlob("cm_2", "thumb")).not.toBeNull();
    expect(await storage.getMediaBlob("cm_2", "large")).not.toBeNull();
  });

  it("discarding a redo branch via a new edit immediately allows GC of unreachable redo-only media", async () => {
    const storage = new MemoryCreatorStorage();
    const history = new BoundedHistory<CreatorDraft>(10);
    const tracked = new Set<string>(["cm_redo_only"]);

    await storage.putMediaBlob("cm_redo_only", "thumb", new Blob(["redo-thumb"]));

    const baseDraft = createInitialCreatorDraft(2002);
    const withArtDraft: CreatorDraft = {
      ...baseDraft,
      artworks: [makeArtworkRecord("ca_redo", "cm_redo_only", 0)],
    };

    // Push base, move to withArt, then Undo back to base (so withArt sits ONLY in Redo stack)
    history.push(baseDraft, "add-media");
    let current = withArtDraft;
    current = history.undo(current)!.snapshot;

    // While Redo holds withArtDraft, GC must preserve cm_redo_only
    expect(
      await garbageCollectUnreachableMedia(storage, tracked, current, history.getAllSnapshots()),
    ).toEqual([]);
    expect(await storage.getMediaBlob("cm_redo_only", "thumb")).not.toBeNull();

    // Perform a brand new edit -> discards Redo branch -> cm_redo_only becomes unreachable!
    history.push(current, "new-branch");
    current = { ...current, title: "New branch" };

    const deleted = await garbageCollectUnreachableMedia(
      storage,
      tracked,
      current,
      history.getAllSnapshots(),
    );
    expect(deleted).toEqual(["cm_redo_only"]);
    expect(await storage.getMediaBlob("cm_redo_only", "thumb")).toBeNull();
  });

  it("Start Fresh leaves zero previous draft media behind", async () => {
    const storage = new MemoryCreatorStorage();
    const history = new BoundedHistory<CreatorDraft>(10);
    await storage.putMediaBlob("cm_old", "thumb", new Blob(["old"]));
    await storage.putMediaBlob("vm_old", "voice", new Blob(["old-voice"]));
    await storage.saveDraft("active", createInitialCreatorDraft(3003));
    history.push(createInitialCreatorDraft(3003), "snap");

    history.clear();
    await storage.clearAll();

    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(storage.listBlobKeys()).toHaveLength(0);
    expect(await storage.loadDraft("active")).toBeNull();
  });
});

describe("Phase 4 Reliability — 3. Honest storage fallback & error handling", () => {
  it("falls back to memory-only when indexedDB.open() rejects via onerror", async () => {
    const failingFactory = {
      open: () => {
        const req = {
          error: new DOMException("Database open rejected", "InvalidStateError"),
          onerror: null,
          onblocked: null,
          onsuccess: null,
          onupgradeneeded: null,
        } as unknown as IDBOpenDBRequest;
        queueMicrotask(() => {
          req.onerror?.call(req, new Event("error"));
        });
        return req;
      },
    } as unknown as IDBFactory;

    const primary = new IndexedDbCreatorStorage("test-fail-db", failingFactory);
    const resilient = new ResilientCreatorStorage(primary);

    expect(resilient.persistenceMode).toBe("persistent");

    // First operation triggers IndexedDB open failure -> honest fallback to memory-only!
    const loaded = await resilient.loadDraft("active");
    expect(loaded).toBeNull();
    expect(resilient.persistenceMode).toBe("memory-fallback");
    expect(resilient.fallbackReason).toBe("open_failed");

    // Subsequent writes work smoothly in memory without crashing
    const draft = createInitialCreatorDraft(4004);
    await resilient.saveDraft("active", draft);
    expect(await resilient.loadDraft("active")).toEqual(draft);
    await resilient.putMediaBlob("cm_fb", "thumb", new Blob(["ok"]));
    expect(await resilient.getMediaBlob("cm_fb", "thumb")).not.toBeNull();
  });

  it("falls back to memory-only when indexedDB.open() is blocked (onblocked)", async () => {
    const blockedFactory = {
      open: () => {
        const req = {
          onerror: null,
          onblocked: null,
          onsuccess: null,
          onupgradeneeded: null,
        } as unknown as IDBOpenDBRequest;
        queueMicrotask(() => {
          req.onblocked?.call(req, new Event("blocked") as IDBVersionChangeEvent);
        });
        return req;
      },
    } as unknown as IDBFactory;

    const resilient = new ResilientCreatorStorage(
      new IndexedDbCreatorStorage("test-blocked-db", blockedFactory),
    );
    await resilient.saveDraft("active", { title: "Blocked IDB test" });

    expect(resilient.persistenceMode).toBe("memory-fallback");
    expect(resilient.fallbackReason).toBe("open_failed");
    expect(await resilient.loadDraft<{ title: string }>("active")).toEqual({
      title: "Blocked IDB test",
    });
  });

  it("falls back to memory-only when indexedDB.open() throws synchronously (e.g., SecurityError)", async () => {
    const throwingFactory = {
      open: () => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    } as unknown as IDBFactory;

    const resilient = new ResilientCreatorStorage(
      new IndexedDbCreatorStorage("test-throw-db", throwingFactory),
    );
    await resilient.saveDraft("active", { ok: true });

    expect(resilient.persistenceMode).toBe("memory-fallback");
    expect(resilient.fallbackReason).toBe("open_failed");
  });

  it("uses MemoryCreatorStorage with fallbackReason='unavailable' when indexedDB is undefined", () => {
    const storage = getCreatorStorage();
    expect(storage.persistenceMode).toBe("memory-fallback");
    expect(storage.fallbackReason).toBe("unavailable");
  });

  it("surfaces QuotaExceededError on write failure without silently claiming persistent save", async () => {
    const quotaStorage = new HookedCreatorStorage();
    Object.defineProperty(quotaStorage, "persistenceMode", { get: () => "persistent" });
    Object.defineProperty(quotaStorage, "backendName", { get: () => "indexeddb" });
    quotaStorage.onSaveDraft = () => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    };

    const resilient = new ResilientCreatorStorage(quotaStorage);
    await expect(resilient.saveDraft("active", { title: "Big" })).rejects.toMatchObject({
      name: "CreatorStorageError",
      code: "QUOTA_EXCEEDED",
    });
    expect(resilient.persistenceMode).toBe("persistent");
  });

  it("honestly labels StepPreview draft storage when using memory-only fallback", () => {
    const draft = createInitialCreatorDraft(4005);
    const res = validateAndGenerateDraftLayout("5", false, "0", "grand-gallery", draft.seed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const persistentHtml = renderToStaticMarkup(
      createElement(StepPreview, {
        locale: "en",
        draft,
        layout: res.layout,
        usingMemoryFallback: false,
        onWalkIn3D: () => {},
      }),
    );
    expect(persistentHtml).toContain(t("en", "creator.previewLocalOnly"));

    const fallbackHtml = renderToStaticMarkup(
      createElement(StepPreview, {
        locale: "en",
        draft,
        layout: res.layout,
        usingMemoryFallback: true,
        onWalkIn3D: () => {},
      }),
    );
    const expectedEscaped = t("en", "creator.savedMemoryOnly").replace(/'/g, "&#x27;");
    expect(fallbackHtml).toContain(expectedEscaped);
    expect(fallbackHtml).not.toContain(t("en", "creator.previewLocalOnly"));
  });
});

describe("Phase 4 Reliability — 4. Voice-note and preview persistence failures", () => {
  it("saveVoiceNoteTransactional catches storage failure and never attaches metadata before Blob succeeds", async () => {
    const coordinator = new UploadSessionCoordinator();
    const hooked = new HookedCreatorStorage();
    hooked.onPutMediaBlob = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };

    const outcome = await saveVoiceNoteTransactional({
      artworkId: "ca_1",
      recording: {
        blob: new Blob(["audio"], { type: "audio/webm" }),
        mimeType: "audio/webm",
        durationSec: 5.2,
      },
      storage: hooked,
      coordinator,
      createIds: () => ({ noteId: "vn_fail", voiceMediaId: "vm_fail" }),
    });

    expect(outcome).toEqual({
      ok: false,
      reason: "storage_error",
      errorCode: "QUOTA_EXCEEDED",
    });
    expect(hooked.inner.listBlobKeys()).toHaveLength(0);
  });

  it("saveVoiceNoteTransactional cleans up orphaned voice Blob if Start Fresh happens mid-write", async () => {
    const coordinator = new UploadSessionCoordinator();
    const hooked = new HookedCreatorStorage();
    const writeStarted = createDeferred<void>();
    const releaseWrite = createDeferred<void>();

    hooked.onPutMediaBlob = async () => {
      writeStarted.resolve();
      await releaseWrite.promise;
    };

    const savePromise = saveVoiceNoteTransactional({
      artworkId: "ca_1",
      recording: {
        blob: new Blob(["audio"], { type: "audio/webm" }),
        mimeType: "audio/webm",
        durationSec: 3.0,
      },
      storage: hooked,
      coordinator,
      createIds: () => ({ noteId: "vn_stale", voiceMediaId: "vm_stale" }),
    });

    await writeStarted.promise;
    coordinator.advanceSession();
    releaseWrite.resolve();

    const outcome = await savePromise;
    expect(outcome).toEqual({ ok: false, reason: "obsolete" });
    expect(hooked.inner.listBlobKeys()).toHaveLength(0);
  });

  it("saveDraftBeforePreview catches storage write failures without unhandled rejections", async () => {
    const hooked = new HookedCreatorStorage();
    hooked.onSaveDraft = () => {
      throw new DOMException("Disk full", "QuotaExceededError");
    };

    const draft = createInitialCreatorDraft(5005);
    const outcome = await saveDraftBeforePreview(hooked, "active", draft);

    expect(outcome).toEqual({
      ok: false,
      errorCode: "QUOTA_EXCEEDED",
    });
  });

  it("provides localized EN & AR strings for every reliability, fallback, and error state", () => {
    const keys = [
      "creator.savedMemoryOnly",
      "creator.saveQuotaError",
      "creator.storageFallbackNotice",
      "creator.previewSaveWarning",
      "creator.previewContinueAnyway",
      "creator.voiceSaveFailed",
      "creator.uploadErr.QUOTA_EXCEEDED",
      "creator.uploadErr.WRITE_FAILED",
      "creator.uploadErr.OPEN_FAILED",
      "creator.uploadErr.READ_FAILED",
    ] as const;

    for (const key of keys) {
      const en = t("en", key);
      const ar = t("ar", key);
      expect(en).not.toBe(key);
      expect(ar).not.toBe(key);
      expect(en.length).toBeGreaterThan(5);
      expect(ar.length).toBeGreaterThan(5);
    }
  });
});

describe("Phase 4 Reliability — 5. React StrictMode-safe CreatorDraftController", () => {
  it("creates exactly 1 history entry per action and moves exactly 1 entry per Undo/Redo across upload, arrangement, frame, and caption edits", () => {
    const initial = createInitialCreatorDraft(6006);
    const layoutRes = validateAndGenerateDraftLayout("6", false, "0", "grand-gallery", initial.seed);
    expect(layoutRes.ok).toBe(true);
    if (!layoutRes.ok) return;

    const controller = new CreatorDraftController(initial, 40);
    expect(controller.syncLayout(layoutRes.layout).changed).toBe(true);
    // Idempotent second sync (as under StrictMode double-effect) produces zero change & zero history
    expect(controller.syncLayout(layoutRes.layout).changed).toBe(false);
    expect(controller.getState().undoCount).toBe(0);

    // 1. One upload on Step 4 -> undoCount = 1; synchronous duplicate in same tick is rejected with zero extra history
    controller.updateNonUndoable((prev) => ({ ...prev, currentStep: "upload" }));
    const art1 = makeArtworkRecord("ca_s1", "cm_s1", 0);
    const uploadRes = controller.commitUploadedArtwork(art1, () => true);
    expect(uploadRes.outcome).toBe("committed");
    expect(uploadRes.state.undoCount).toBe(1);
    expect(uploadRes.state.draft.artworks).toHaveLength(1);
    const initialSlot = uploadRes.state.draft.artworks[0]!.slotId;
    expect(initialSlot).not.toBeNull();

    // Navigating to Step 5 Arrange and undoing an upload from Step 4 keeps the user on Step 5
    controller.updateNonUndoable((prev) => ({ ...prev, currentStep: "arrange" }));
    expect(controller.undo().changed).toBe(true);
    expect(controller.draft.currentStep).toBe("arrange");
    expect(controller.draft.artworks).toHaveLength(0);
    expect(controller.redo().changed).toBe(true);
    expect(controller.draft.currentStep).toBe("arrange");
    expect(controller.draft.artworks).toHaveLength(1);

    const dupRes = controller.commitUploadedArtwork(
      { ...art1, id: "ca_s1_dup", mediaId: "cm_s1_dup" },
      () => true,
    );
    expect(dupRes.outcome).toBe("duplicate");
    expect(controller.getState().undoCount).toBe(1);

    // 2. Non-undoable title edit updates controller.draft synchronously so subsequent upload preserves it
    controller.updateNonUndoable((prev) => ({ ...prev, title: "Updated Title Before Async Upload" }));
    const art2 = makeArtworkRecord("ca_s2", "cm_s2", 1);
    const upload2Res = controller.commitUploadedArtwork(art2, () => true);
    expect(upload2Res.outcome).toBe("committed");
    expect(upload2Res.state.draft.title).toBe("Updated Title Before Async Upload");
    expect(upload2Res.state.undoCount).toBe(2);

    // 3. One arrangement operation (move ca_s1 to tray) -> undoCount = 3
    controller.commitUndoable("unassign-slot", (prev) => unassignArtworkFromSlot(prev, "ca_s1"));
    expect(controller.getState().undoCount).toBe(3);
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.slotId).toBeNull();

    // 4. One frame style change -> undoCount = 4
    const prevFrame = controller.draft.artworks.find((a) => a.id === "ca_s1")!.frameStyleId;
    controller.commitUndoable("frame-style", (prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) =>
        a.id === "ca_s1" ? { ...a, frameStyleId: "frame_gold_ornate" } : a,
      ),
    }));
    expect(controller.getState().undoCount).toBe(4);

    // 5. One caption edit -> undoCount = 5
    controller.commitUndoable("caption", (prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) =>
        a.id === "ca_s1" ? { ...a, caption: { en: "StrictMode sunset" } } : a,
      ),
    }));
    expect(controller.getState().undoCount).toBe(5);
    expect(controller.getState().redoCount).toBe(0);

    // Undo 1 -> restores previous caption ONLY (undoCount = 4, redoCount = 1)
    expect(controller.undo().changed).toBe(true);
    expect(controller.getState().undoCount).toBe(4);
    expect(controller.getState().redoCount).toBe(1);
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.caption?.en).toBeUndefined();
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.frameStyleId).toBe("frame_gold_ornate");

    // Redo 1 -> restores exact caption (undoCount = 5, redoCount = 0)
    expect(controller.redo().changed).toBe(true);
    expect(controller.getState().undoCount).toBe(5);
    expect(controller.getState().redoCount).toBe(0);
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.caption?.en).toBe("StrictMode sunset");

    // Undo caption -> Undo frame -> Undo arrangement -> Undo upload2 -> Undo upload1 (1 step each!)
    controller.undo();
    expect(controller.getState().undoCount).toBe(4);
    controller.undo();
    expect(controller.getState().undoCount).toBe(3);
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.frameStyleId).toBe(prevFrame);
    controller.undo();
    expect(controller.getState().undoCount).toBe(2);
    expect(controller.draft.artworks.find((a) => a.id === "ca_s1")?.slotId).toBe(initialSlot);
    controller.undo();
    expect(controller.getState().undoCount).toBe(1);
    expect(controller.draft.artworks).toHaveLength(1);
    controller.undo();
    expect(controller.getState().undoCount).toBe(0);
    expect(controller.draft.artworks).toHaveLength(0);
  });

  it("reclaims redo-branch media Blobs via GC after Undo + new edit invalidates redo history", async () => {
    const storage = new MemoryCreatorStorage();
    const initial = createInitialCreatorDraft(6007);
    const layoutRes = validateAndGenerateDraftLayout("6", false, "0", "grand-gallery", initial.seed);
    expect(layoutRes.ok).toBe(true);
    if (!layoutRes.ok) return;

    const controller = new CreatorDraftController(initial, 40);
    controller.syncLayout(layoutRes.layout);

    await storage.putMediaBlob("cm_keep", "thumb", new Blob(["keep"]));
    await storage.putMediaBlob("cm_discard", "thumb", new Blob(["discard"]));

    controller.commitUploadedArtwork(makeArtworkRecord("ca_keep", "cm_keep", 0), () => true);
    controller.commitUploadedArtwork(makeArtworkRecord("ca_discard", "cm_discard", 1), () => true);

    // Undo second upload -> ca_discard sits in redo stack; GC MUST retain cm_discard
    controller.undo();
    expect(
      await garbageCollectUnreachableMedia(
        storage,
        controller.trackedMediaIds,
        controller.draft,
        controller.getHistorySnapshots(),
      ),
    ).toEqual([]);
    expect(await storage.getMediaBlob("cm_discard", "thumb")).not.toBeNull();

    // Perform a new arrangement edit -> invalidates redo branch -> GC deletes cm_discard immediately
    const openSlot = layoutRes.layout.slots.find(
      (s) => s.kind === "image" && s.id !== controller.draft.artworks[0]?.slotId,
    )!;
    controller.commitUndoable("assign-slot", (prev) => {
      const res = assignArtworkToSlot(prev, "ca_keep", openSlot.id);
      return res.ok ? res.draft : prev;
    });

    const deleted = await garbageCollectUnreachableMedia(
      storage,
      controller.trackedMediaIds,
      controller.draft,
      controller.getHistorySnapshots(),
    );
    expect(deleted).toEqual(["cm_discard"]);
    expect(await storage.getMediaBlob("cm_discard", "thumb")).toBeNull();
    expect(await storage.getMediaBlob("cm_keep", "thumb")).not.toBeNull();
  });
});
