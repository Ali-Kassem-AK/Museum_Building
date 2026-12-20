import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getOccasionTemplate,
  getWallTextStyle,
  type AiRecommendationCard,
  type AiRecommendResponse,
  type GuestbookEntry,
  type MuseumWallText,
  type OccasionTemplateId,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { useAppStore } from "../../store.js";
import { getApiBaseUrl, getRealtimeEndpoints } from "../../lib/endpoints.js";
import {
  MuseumApiError,
  REMOTE_PUBLISH_STATE_ID,
  deleteOwnerGuestbookEntry,
  deleteRemoteMuseumEverything,
  fetchOwnerGuestbookEntries,
  publishCreatorMuseum,
  requestMuseumRecommendations,
  requestOwnerRealtimeTicket,
  requestOwnerVoiceTicket,
  stopSharingRemoteMuseum,
  submitOwnerGuestbookEntry,
  updateOwnerAllowGuestbook,
  wakeBackendWithBackoff,
  type RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import { resolveHostSpawn } from "../../walk/generatedLayoutMeshData.js";
import { applyRecommendationCardToDraft } from "../aiDraftApply.js";
import {
  applyAutoArrangePreview,
  assignArtworkToSlot,
  reconcileArtworksWithLayout,
  removeArtworkFromDraft,
  unassignArtworkFromSlot,
  type AutoArrangePreview,
} from "../arrangeEngine.js";
import {
  ACTIVE_CREATOR_DRAFT_ID,
  CREATOR_STEP_ORDER,
  buildMuseumArtworksFromDraft,
  buildMuseumWallTextsFromDraft,
  createInitialCreatorDraft,
  reconcileWallTextsWithLayout,
  sanitizeLoadedDraft,
  validateAndGenerateDraftLayout,
  type CreatorArtworkRecord,
  type CreatorDraft,
  type CreatorStepId,
} from "../creatorDraft.js";
import {
  saveDraftBeforePreview,
  saveVoiceNoteTransactional,
} from "../creatorPersistence.js";
import {
  CreatorDraftController,
  type DraftControllerState,
} from "../draftController.js";
import { createLocalDraftMediaResolver } from "../localMediaResolver.js";
import { garbageCollectUnreachableMedia } from "../mediaGc.js";
import {
  computeFileFingerprint,
  processMediaFile,
} from "../mediaProcessor.js";
import {
  classifyStorageError,
  getCreatorStorage,
  type StorageErrorCode,
} from "../storageAdapter.js";
import { getThemePackById } from "../themeCatalog.js";
import {
  UploadSessionCoordinator,
  executeUploadJob,
  type UploadCommitOutcome,
} from "../uploadPipeline.js";
import type { RecordedVoiceResult } from "../voiceRecorder.js";
import { MascotGuide } from "./MascotGuide.js";
import { StepArrange } from "./StepArrange.js";
import { StepPreview, type PublishPhaseState } from "./StepPreview.js";
import { StepPurpose } from "./StepPurpose.js";
import { StepSize } from "./StepSize.js";
import { StepTheme } from "./StepTheme.js";
import { StepUpload, type UploadQueueItem } from "./StepUpload.js";
import { StepWalls } from "./StepWalls.js";

const UPLOAD_BATCH_CONCURRENCY = 3;
const AUTOSAVE_DEBOUNCE_MS = 350;

type SaveStatus = "idle" | "saving" | "saved" | "memory-only" | "error" | "quota-error";

function hasMeaningfulSavedProgress(draft: CreatorDraft): boolean {
  return (
    draft.purposeText.trim().length > 0 ||
    draft.title.trim().length > 0 ||
    draft.artworks.length > 0 ||
    draft.currentStep !== "purpose"
  );
}

function errorCodeToSaveStatus(code: StorageErrorCode): SaveStatus {
  return code === "QUOTA_EXCEEDED" ? "quota-error" : "error";
}

export function CreatorWizard() {
  const locale = useAppStore((s) => s.locale);
  const enterCreatorPreview = useAppStore((s) => s.enterCreatorPreview);
  const consumeCreatorDraftFallback = useAppStore((s) => s.consumeCreatorDraftFallback);
  const storage = useMemo(() => getCreatorStorage(), []);

  const controllerRef = useRef<CreatorDraftController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new CreatorDraftController(createInitialCreatorDraft(), 40);
  }
  const getController = (): CreatorDraftController => controllerRef.current!;

  const [editorState, setEditorState] = useState<DraftControllerState>(() =>
    getController().getState(),
  );
  const draft = editorState.draft;

  const [resumableDraft, setResumableDraft] = useState<CreatorDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(() =>
    storage.persistenceMode === "memory-fallback" ? "memory-only" : "idle",
  );
  const [usingMemoryFallback, setUsingMemoryFallback] = useState<boolean>(
    () => storage.persistenceMode === "memory-fallback",
  );
  const [previewSaveWarning, setPreviewSaveWarning] = useState<boolean>(false);
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [duplicateSkippedCount, setDuplicateSkippedCount] = useState(0);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [voiceUrls, setVoiceUrls] = useState<Record<string, string>>({});
  const [remotePublish, setRemotePublish] = useState<RemotePublishRecord | null>(null);
  const [publishState, setPublishState] = useState<PublishPhaseState>({ status: "idle" });
  const [confirmStartFreshRemote, setConfirmStartFreshRemote] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<AiRecommendResponse | null>(null);
  const [aiOfflineFallback, setAiOfflineFallback] = useState(false);
  const [aiErrorKey, setAiErrorKey] = useState<"tooShort" | "rateLimited" | null>(null);
  const [acceptedAiCardIds, setAcceptedAiCardIds] = useState<Set<string>>(() => new Set());
  const [dismissedAiCardIds, setDismissedAiCardIds] = useState<Set<string>>(() => new Set());
  const aiAbortRef = useRef<AbortController | null>(null);
  const apiBaseUrl = useMemo(() => getApiBaseUrl(), []);

  const uploadSessionRef = useRef<UploadSessionCoordinator>(new UploadSessionCoordinator());
  const didHydrateFallbackRef = useRef(false);

  const thumbUrlsRef = useRef<Record<string, string>>({});
  const voiceUrlsRef = useRef<Record<string, string>>({});

  const syncPersistenceIndicator = useCallback(
    (onSuccess = true) => {
      const isMem = storage.persistenceMode === "memory-fallback";
      setUsingMemoryFallback(isMem);
      if (onSuccess) {
        setSaveStatus(isMem ? "memory-only" : "saved");
      }
    },
    [storage],
  );

  // Run reference-aware media GC safely outside any React state updater
  const scheduleMediaGc = useCallback(
    (nextDraft: CreatorDraft) => {
      const controller = getController();
      void garbageCollectUnreachableMedia(
        storage,
        controller.trackedMediaIds,
        nextDraft,
        controller.getHistorySnapshots(),
      );
    },
    [storage],
  );

  // Hydrate unfinished draft from storage on mount (StrictMode-safe fallback consumption)
  useEffect(() => {
    let cancelled = false;
    if (didHydrateFallbackRef.current) {
      return;
    }
    const inMemoryFallback = consumeCreatorDraftFallback();
    if (inMemoryFallback) {
      didHydrateFallbackRef.current = true;
      const nextState = getController().replaceDraft(inMemoryFallback);
      setEditorState(nextState);
      setPreviewSaveWarning(true);
      setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
      setSaveStatus("error");
      setHydrated(true);
      return;
    }

    void storage
      .loadDraft<unknown>(ACTIVE_CREATOR_DRAFT_ID)
      .then((raw) => {
        if (cancelled) return;
        const parsed = sanitizeLoadedDraft(raw);
        if (parsed && hasMeaningfulSavedProgress(parsed)) {
          const nextState = getController().replaceDraft(parsed);
          setResumableDraft(parsed);
          setEditorState(nextState);
        }
        return storage.loadDraft<RemotePublishRecord>(REMOTE_PUBLISH_STATE_ID).then((pub) => {
          if (!cancelled && pub && typeof pub.museumId === "string" && typeof pub.ownerToken === "string") {
            setRemotePublish(pub);
          }
          if (!cancelled) {
            syncPersistenceIndicator(true);
            setHydrated(true);
          }
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const classified = classifyStorageError(err, "READ_FAILED");
        setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
        setSaveStatus(errorCodeToSaveStatus(classified.code));
        setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [consumeCreatorDraftFallback, storage, syncPersistenceIndicator]);

  // Load thumbnail & voice ObjectURLs cleanly for any artworks in draft; revoke unused URLs outside updaters
  useEffect(() => {
    let cancelled = false;
    const neededMediaIds = new Set(draft.artworks.map((a) => a.mediaId));

    const revokedThumbIds: string[] = [];
    for (const [mId, url] of Object.entries(thumbUrlsRef.current)) {
      if (!neededMediaIds.has(mId)) {
        URL.revokeObjectURL(url);
        delete thumbUrlsRef.current[mId];
        revokedThumbIds.push(mId);
      }
    }
    if (revokedThumbIds.length > 0) {
      setThumbUrls((prev) => {
        const next = { ...prev };
        for (const mId of revokedThumbIds) delete next[mId];
        return next;
      });
    }

    for (const art of draft.artworks) {
      if (thumbUrlsRef.current[art.mediaId]) continue;
      const variant = art.kind === "video" ? "poster" : "thumb";
      void storage
        .getMediaBlob(art.mediaId, variant)
        .then((blob) => {
          if (cancelled || !blob) return;
          if (thumbUrlsRef.current[art.mediaId]) return;
          const url = URL.createObjectURL(blob);
          thumbUrlsRef.current[art.mediaId] = url;
          setThumbUrls((prev) => ({ ...prev, [art.mediaId]: url }));
        })
        .catch(() => {
          // Non-fatal: fallback card swatch remains displayed
        });
    }

    const neededVoiceIds = new Set(Object.values(draft.voiceNotes).map((v) => v.mediaId));
    const revokedVoiceIds: string[] = [];
    for (const [vId, url] of Object.entries(voiceUrlsRef.current)) {
      if (!neededVoiceIds.has(vId)) {
        URL.revokeObjectURL(url);
        delete voiceUrlsRef.current[vId];
        revokedVoiceIds.push(vId);
      }
    }
    if (revokedVoiceIds.length > 0) {
      setVoiceUrls((prev) => {
        const next = { ...prev };
        for (const vId of revokedVoiceIds) delete next[vId];
        return next;
      });
    }
    for (const vn of Object.values(draft.voiceNotes)) {
      if (voiceUrlsRef.current[vn.mediaId]) continue;
      void storage
        .getMediaBlob(vn.mediaId, "voice")
        .then((blob) => {
          if (cancelled || !blob) return;
          if (voiceUrlsRef.current[vn.mediaId]) return;
          const url = URL.createObjectURL(blob);
          voiceUrlsRef.current[vn.mediaId] = url;
          setVoiceUrls((prev) => ({ ...prev, [vn.mediaId]: url }));
        })
        .catch(() => {
          // Non-fatal
        });
    }

    return () => {
      cancelled = true;
    };
  }, [draft.artworks, draft.voiceNotes, storage]);

  // Revoke ALL ObjectURLs and abort any active upload jobs on unmount (and clear URL refs for StrictMode remounts)
  useEffect(() => {
    const coordinator = uploadSessionRef.current;
    return () => {
      coordinator.advanceSession();
      for (const url of Object.values(thumbUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      thumbUrlsRef.current = {};
      for (const url of Object.values(voiceUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      voiceUrlsRef.current = {};
      aiAbortRef.current?.abort();
    };
  }, []);

  // Live layout validation from current free-typed size inputs & active theme pack
  const sizeValidation = useMemo(
    () =>
      validateAndGenerateDraftLayout(
        draft.photoCountInput,
        draft.videosEnabled,
        draft.videoCountInput,
        draft.themeId,
        draft.seed,
      ),
    [
      draft.photoCountInput,
      draft.videosEnabled,
      draft.videoCountInput,
      draft.themeId,
      draft.seed,
    ],
  );

  // Keep draft.layout synchronized with current valid layout & reconcile slot assignments idempotently
  useEffect(() => {
    if (!sizeValidation.ok) return;
    const res = getController().syncLayout(sizeValidation.layout);
    if (res.changed) {
      setEditorState(res.state);
    }
  }, [sizeValidation]);

  // Debounced autosave to local storage whenever draft changes after hydration
  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus("saving");
    const timer = window.setTimeout(() => {
      void storage
        .saveDraft(ACTIVE_CREATOR_DRAFT_ID, draft)
        .then(() => {
          setPreviewSaveWarning(false);
          syncPersistenceIndicator(true);
        })
        .catch((err) => {
          const classified = classifyStorageError(err, "WRITE_FAILED");
          setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
          setSaveStatus(errorCodeToSaveStatus(classified.code));
        });
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, hydrated, storage, syncPersistenceIndicator]);

  // Pure synchronous non-undoable draft update (keeps controller.draft strictly synchronized)
  const applyNonUndoableDraft = useCallback((updater: (prev: CreatorDraft) => CreatorDraft) => {
    const res = getController().updateNonUndoable(updater);
    if (res.changed) {
      setEditorState(res.state);
    }
  }, []);

  // StrictMode-safe undoable edit: executes history mutation & GC OUTSIDE React state updaters
  const commitUndoableDraft = useCallback(
    (label: string, updater: (prev: CreatorDraft) => CreatorDraft) => {
      const res = getController().commitUndoable(label, updater);
      if (!res.changed) return false;
      setEditorState(res.state);
      scheduleMediaGc(res.state.draft);
      return true;
    },
    [scheduleMediaGc],
  );

  const handleUndo = useCallback(() => {
    const res = getController().undo();
    if (!res.changed) return;
    setEditorState(res.state);
    scheduleMediaGc(res.state.draft);
  }, [scheduleMediaGc]);

  const handleRedo = useCallback(() => {
    const res = getController().redo();
    if (!res.changed) return;
    setEditorState(res.state);
    scheduleMediaGc(res.state.draft);
  }, [scheduleMediaGc]);

  // Keyboard shortcuts for Undo / Redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  // Race-safe upload processor: checks cancellation & session token after every async boundary,
  // cleans up partial Blobs on cancel/failure/late-duplicate, and never mutates an obsolete draft.
  const processQueuedItem = useCallback(
    async (item: UploadQueueItem) => {
      const coordinator = uploadSessionRef.current;
      const sessionAtStart = coordinator.currentGeneration;

      const outcome = await executeUploadJob({
        file: item.file,
        queueId: item.queueId,
        coordinator,
        processFile: processMediaFile,
        storage,
        createIds: () => ({
          mediaId: `cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          artworkId: `ca_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        }),
        getDefaultFrameId: () => {
          const theme = getThemePackById(getController().draft.themeId);
          return theme.frames.find((f) => f.default)?.id ?? "frame_wood_thin";
        },
        getNextOrder: () => getController().draft.artworks.length,
        commitArtwork: (newRecord: CreatorArtworkRecord, sessionGen: number): UploadCommitOutcome => {
          const res = getController().commitUploadedArtwork(newRecord, () =>
            coordinator.isGenerationActive(sessionGen),
          );
          if (res.outcome === "committed") {
            setEditorState(res.state);
            scheduleMediaGc(res.state.draft);
          }
          return res.outcome;
        },
      });

      // Ignore any UI updates from workers that belong to a superseded draft session
      if (!coordinator.isGenerationActive(sessionAtStart)) {
        return;
      }

      if (outcome.status === "committed") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
        syncPersistenceIndicator(true);
      } else if (outcome.status === "cancelled") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
      } else if (outcome.status === "duplicate") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
        setDuplicateSkippedCount((c) => c + 1);
      } else {
        if (outcome.isStorageError) {
          setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
          setSaveStatus(errorCodeToSaveStatus(outcome.code as StorageErrorCode));
        }
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId
              ? { ...q, status: "error", errorCode: outcome.code }
              : q,
          ),
        );
      }
    },
    [scheduleMediaGc, storage, syncPersistenceIndicator],
  );

  // Add selected files with duplicate detection & bounded concurrency so large batches stay responsive
  const handleAddFiles = useCallback(
    (incoming: FileList | File[]) => {
      const files = Array.from(incoming);
      const knownFingerprints = new Set<string>(
        getController().draft.artworks.map((a) => a.fingerprint),
      );
      let dupes = 0;
      const toProcess: UploadQueueItem[] = [];

      for (const file of files) {
        const fp = computeFileFingerprint(file);
        if (knownFingerprints.has(fp)) {
          dupes += 1;
          continue;
        }
        knownFingerprints.add(fp);
        toProcess.push({
          queueId: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          fileName: file.name,
          status: "processing",
        });
      }

      if (dupes > 0) {
        setDuplicateSkippedCount((c) => c + dupes);
      }
      if (toProcess.length === 0) return;

      const batchSessionGen = uploadSessionRef.current.currentGeneration;
      setUploadQueue((prev) => [...prev, ...toProcess]);

      let cursor = 0;
      const runWorker = async () => {
        while (
          cursor < toProcess.length &&
          uploadSessionRef.current.isGenerationActive(batchSessionGen)
        ) {
          const idx = cursor;
          cursor += 1;
          const nextItem = toProcess[idx];
          if (nextItem) {
            await processQueuedItem(nextItem);
          }
        }
      };

      const workers = Array.from(
        { length: Math.min(UPLOAD_BATCH_CONCURRENCY, toProcess.length) },
        () => runWorker(),
      );
      void Promise.all(workers);
    },
    [processQueuedItem],
  );

  const handleCancelQueueItem = useCallback((queueId: string) => {
    uploadSessionRef.current.abortOne(queueId);
    setUploadQueue((prev) => prev.filter((q) => q.queueId !== queueId));
  }, []);

  const handleRetryQueueItem = useCallback(
    (queueId: string) => {
      const target = uploadQueue.find((q) => q.queueId === queueId);
      if (!target) return;
      const resetItem: UploadQueueItem = {
        ...target,
        status: "processing",
        errorCode: undefined,
      };
      setUploadQueue((prev) => prev.map((q) => (q.queueId === queueId ? resetItem : q)));
      void processQueuedItem(resetItem);
    },
    [uploadQueue, processQueuedItem],
  );

  // Removing a queue item ALWAYS aborts any active upload controller first so it cannot keep running
  const handleRemoveQueueItem = useCallback((queueId: string) => {
    uploadSessionRef.current.abortOne(queueId);
    setUploadQueue((prev) => prev.filter((q) => q.queueId !== queueId));
  }, []);

  // Start Fresh: require explicit confirmation if local recovery credentials for a cloud museum exist;
  // then synchronously advance upload session + abort all in-flight uploads BEFORE clearing storage.
  const handleStartFresh = useCallback(
    async (confirmedRemoteClear = false) => {
      if (remotePublish && !confirmedRemoteClear) {
        setConfirmStartFreshRemote(true);
        return;
      }
      setConfirmStartFreshRemote(false);
      uploadSessionRef.current.advanceSession();
      didHydrateFallbackRef.current = false;
      setResumableDraft(null);
      setPreviewSaveWarning(false);
      setSelectedArtworkId(null);
      setUploadQueue([]);
      setDuplicateSkippedCount(0);
      setRemotePublish(null);
      setPublishState({ status: "idle" });
      aiAbortRef.current?.abort();
      setAiLoading(false);
      setAiResponse(null);
      setAiOfflineFallback(false);
      setAiErrorKey(null);
      setAcceptedAiCardIds(new Set());
      setDismissedAiCardIds(new Set());

      const fresh = createInitialCreatorDraft(202640 + Math.floor(Date.now() % 10000));
      const nextState = getController().replaceDraft(fresh, {
        clearHistory: true,
        resetTrackedMedia: true,
      });
      setEditorState(nextState);

      try {
        await storage.clearAll();
        await storage.saveDraft(ACTIVE_CREATOR_DRAFT_ID, fresh);
        syncPersistenceIndicator(true);
      } catch (err) {
        const classified = classifyStorageError(err, "WRITE_FAILED");
        setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
        setSaveStatus(errorCodeToSaveStatus(classified.code));
      }
    },
    [remotePublish, storage, syncPersistenceIndicator],
  );

  const handleAssignToSlot = useCallback(
    (artworkId: string, slotId: string): boolean => {
      const res = assignArtworkToSlot(getController().draft, artworkId, slotId);
      if (!res.ok) return false;
      commitUndoableDraft("assign-slot", (prev) => {
        const nextRes = assignArtworkToSlot(prev, artworkId, slotId);
        return nextRes.ok ? nextRes.draft : prev;
      });
      return true;
    },
    [commitUndoableDraft],
  );

  const handleMoveToTray = useCallback(
    (artworkId: string) => {
      commitUndoableDraft("unassign-slot", (prev) => unassignArtworkFromSlot(prev, artworkId));
    },
    [commitUndoableDraft],
  );

  const handleDeleteArtwork = useCallback(
    (artworkId: string) => {
      commitUndoableDraft("delete-artwork", (prev) => removeArtworkFromDraft(prev, artworkId));
      setSelectedArtworkId((curr) => (curr === artworkId ? null : curr));
    },
    [commitUndoableDraft],
  );

  const handleApplyAutoArrange = useCallback(
    (preview: AutoArrangePreview) => {
      commitUndoableDraft(`auto-${preview.mode}`, (prev) =>
        applyAutoArrangePreview(prev, preview),
      );
    },
    [commitUndoableDraft],
  );

  const handleChangeFrameStyle = useCallback(
    (artworkId: string, frameStyleId: string) => {
      commitUndoableDraft("frame-style", (prev) => {
        const current = prev.artworks.find((a) => a.id === artworkId);
        if (!current || current.frameStyleId === frameStyleId) return prev;
        return {
          ...prev,
          artworks: prev.artworks.map((a) =>
            a.id === artworkId ? { ...a, frameStyleId } : a,
          ),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft],
  );

  const handleChangeCaption = useCallback(
    (artworkId: string, captionText: string) => {
      commitUndoableDraft("caption", (prev) => {
        const current = prev.artworks.find((a) => a.id === artworkId);
        if (!current) return prev;
        const prevText = (locale === "ar" ? current.caption?.ar : current.caption?.en) ?? "";
        if (prevText === captionText) return prev;
        return {
          ...prev,
          artworks: prev.artworks.map((a) => {
            if (a.id !== artworkId) return a;
            const nextCaption =
              locale === "ar"
                ? { ...a.caption, ar: captionText }
                : { ...a.caption, en: captionText };
            return { ...a, caption: nextCaption };
          }),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft, locale],
  );

  const handleToggleFavorite = useCallback(
    (artworkId: string) => {
      commitUndoableDraft("favorite", (prev) => ({
        ...prev,
        artworks: prev.artworks.map((a) =>
          a.id === artworkId ? { ...a, isFavorite: !a.isFavorite } : a,
        ),
        updatedAt: new Date().toISOString(),
      }));
    },
    [commitUndoableDraft],
  );

  // Transactional voice-note persistence: catches all errors, never attaches metadata before Blob succeeds
  const handleSaveVoiceNote = useCallback(
    async (artworkId: string, recording: RecordedVoiceResult): Promise<boolean> => {
      const outcome = await saveVoiceNoteTransactional({
        artworkId,
        recording,
        storage,
        coordinator: uploadSessionRef.current,
      });

      if (!outcome.ok) {
        if (outcome.reason === "storage_error" && outcome.errorCode) {
          setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
          setSaveStatus(errorCodeToSaveStatus(outcome.errorCode));
        }
        return false;
      }

      getController().trackMediaId(outcome.note.mediaId);
      commitUndoableDraft("voice-note", (prev) => ({
        ...prev,
        artworks: prev.artworks.map((a) =>
          a.id === artworkId ? { ...a, audioNoteId: outcome.note.id } : a,
        ),
        voiceNotes: {
          ...prev.voiceNotes,
          [outcome.note.id]: outcome.note,
        },
        updatedAt: new Date().toISOString(),
      }));
      syncPersistenceIndicator(true);
      return true;
    },
    [commitUndoableDraft, storage, syncPersistenceIndicator],
  );

  const handleDeleteVoiceNote = useCallback(
    (artworkId: string) => {
      commitUndoableDraft("delete-voice-note", (prev) => {
        const target = prev.artworks.find((a) => a.id === artworkId);
        if (!target?.audioNoteId) return prev;
        const nextVoiceNotes = { ...prev.voiceNotes };
        delete nextVoiceNotes[target.audioNoteId];
        return {
          ...prev,
          artworks: prev.artworks.map((a) =>
            a.id === artworkId ? { ...a, audioNoteId: undefined } : a,
          ),
          voiceNotes: nextVoiceNotes,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft],
  );

  // Phase 7 — Words on the Walls handlers (undoable & autosaved)
  const handleSelectOccasionTemplate = useCallback(
    (templateId: OccasionTemplateId, applyStarters: boolean) => {
      const tpl = getOccasionTemplate(templateId);
      commitUndoableDraft("occasion-template", (prev) => {
        if (!applyStarters) {
          return {
            ...prev,
            occasionTemplateId: templateId,
            updatedAt: new Date().toISOString(),
          };
        }
        const activeL = sizeValidation.ok ? sizeValidation.layout : prev.layout;
        const welcomeSlot = activeL?.slots.find((s) => s.special === "welcome");
        const messageSlot = activeL?.slots.find((s) => s.special === "message");
        const guestbookSlot = activeL?.slots.find((s) => s.special === "guestbook");
        const mainStyle = getWallTextStyle(tpl.recommendedStyleId);
        const finalStyle = getWallTextStyle(tpl.recommendedFinalStyleId);
        const recipient = prev.recipientName.trim();

        const nextWalls = [...prev.wallTexts];
        const upsertStarter = (
          slotId: string | undefined,
          role: MuseumWallText["role"],
          enText: string,
          arText: string,
          stId: string,
          stColor: string,
          stFont: string,
          stAnim: MuseumWallText["animation"],
        ) => {
          if (!slotId) return;
          const idx = nextWalls.findIndex((w) => w.slotId === slotId);
          const built: MuseumWallText = {
            id: idx >= 0 ? nextWalls[idx]!.id : `wt_${slotId}`,
            slotId,
            role,
            text: { en: enText, ar: arText },
            styleId: stId,
            occasionTemplateId: templateId,
            fontId: stFont,
            color: stColor,
            scale: 1,
            direction: "auto",
            animation: stAnim,
          };
          if (idx >= 0) nextWalls[idx] = built;
          else nextWalls.push(built);
        };

        const welcomeEn = recipient
          ? `${tpl.exampleWelcome.en}\n— ${recipient}`
          : tpl.exampleWelcome.en;
        const welcomeAr = recipient
          ? `${tpl.exampleWelcome.ar}\n— ${recipient}`
          : tpl.exampleWelcome.ar;

        upsertStarter(
          welcomeSlot?.id,
          "welcome",
          welcomeEn,
          welcomeAr,
          mainStyle.id,
          tpl.primaryColor,
          locale === "ar" ? tpl.recommendedFontAr : tpl.recommendedFontEn,
          tpl.suggestedAnimation,
        );
        upsertStarter(
          messageSlot?.id,
          "loveLetter",
          tpl.exampleFinal.en,
          tpl.exampleFinal.ar,
          finalStyle.id,
          finalStyle.primaryColor,
          locale === "ar" ? finalStyle.defaultFontAr : finalStyle.defaultFontEn,
          finalStyle.defaultAnimation,
        );
        upsertStarter(
          guestbookSlot?.id,
          "guestbookTitle",
          tpl.exampleGuestbookTitle.en,
          tpl.exampleGuestbookTitle.ar,
          "handwritten-ink",
          "#5E2A42",
          locale === "ar" ? "aref-ruqaa" : "playfair",
          "none",
        );

        return {
          ...prev,
          occasionTemplateId: templateId,
          wallTexts: nextWalls,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft, locale, sizeValidation],
  );

  const handleChangeRecipientName = useCallback(
    (name: string) => {
      applyNonUndoableDraft((prev) => ({
        ...prev,
        recipientName: name.slice(0, 60),
        updatedAt: new Date().toISOString(),
      }));
    },
    [applyNonUndoableDraft],
  );

  const handleUpsertWallText = useCallback(
    (wallText: MuseumWallText) => {
      commitUndoableDraft("upsert-wall-text", (prev) => {
        const idx = prev.wallTexts.findIndex((w) => w.slotId === wallText.slotId);
        const nextWalls =
          idx >= 0
            ? prev.wallTexts.map((w, i) => (i === idx ? wallText : w))
            : [...prev.wallTexts, wallText];
        return {
          ...prev,
          wallTexts: nextWalls,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft],
  );

  const handleDeleteWallText = useCallback(
    (slotId: string) => {
      commitUndoableDraft("delete-wall-text", (prev) => {
        if (!prev.wallTexts.some((w) => w.slotId === slotId)) return prev;
        return {
          ...prev,
          wallTexts: prev.wallTexts.filter((w) => w.slotId !== slotId),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [commitUndoableDraft],
  );

  const handleToggleAllowGuestbook = useCallback(
    (allow: boolean) => {
      commitUndoableDraft("toggle-guestbook", (prev) => ({
        ...prev,
        allowGuestbook: allow,
        updatedAt: new Date().toISOString(),
      }));
    },
    [commitUndoableDraft],
  );

  // Safe async 3D preview entry: catches draft save errors honestly, never pretends save succeeded
  const handleWalkIn3D = useCallback(
    async (allowUnsaved = false) => {
      const latestDraft = getController().draft;
      const activeLayout = sizeValidation.ok ? sizeValidation.layout : latestDraft.layout;
      if (!activeLayout) return;

      let saveFailed = false;
      if (!allowUnsaved) {
        const saveOutcome = await saveDraftBeforePreview(
          storage,
          ACTIVE_CREATOR_DRAFT_ID,
          latestDraft,
        );
        if (saveOutcome.ok) {
          setPreviewSaveWarning(false);
          syncPersistenceIndicator(true);
        } else {
          saveFailed = true;
          setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
          setSaveStatus(errorCodeToSaveStatus(saveOutcome.errorCode));
          setPreviewSaveWarning(true);
          return;
        }
      } else {
        saveFailed = true;
      }

      const reconciledDraft: CreatorDraft = {
        ...latestDraft,
        layout: activeLayout,
        artworks: reconcileArtworksWithLayout(latestDraft.artworks, activeLayout),
        wallTexts: reconcileWallTextsWithLayout(latestDraft.wallTexts, activeLayout),
      };
      const museumArtworks = buildMuseumArtworksFromDraft(reconciledDraft);
      const museumWallTexts = buildMuseumWallTextsFromDraft(reconciledDraft);
      const spawn = resolveHostSpawn(activeLayout);
      const theme = getThemePackById(latestDraft.themeId);
      const voiceMediaByNoteId: Record<string, string> = {};
      for (const [noteId, rec] of Object.entries(latestDraft.voiceNotes)) {
        voiceMediaByNoteId[noteId] = rec.mediaId;
      }
      const mediaResolver = createLocalDraftMediaResolver(storage, voiceMediaByNoteId);
      const rtEndpoints = getRealtimeEndpoints();
      const hostDisplayName =
        latestDraft.title.trim().slice(0, 24) || t(locale, "guest.characterHim");
      const multiplayer =
        apiBaseUrl && rtEndpoints && remotePublish && remotePublish.active
          ? {
              museumId: remotePublish.museumId,
              realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
              selfRole: "host" as const,
              displayName: hostDisplayName,
              characterBase: "male" as const,
              fetchTicket: (prefs?: { characterBase?: "female" | "male"; displayName?: string }) =>
                requestOwnerRealtimeTicket(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  prefs,
                ),
              fetchVoiceTicket: (displayName?: string) =>
                requestOwnerVoiceTicket(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  displayName,
                ),
            }
          : undefined;

      let initialGuestbookEntries: GuestbookEntry[] = [];
      let initialAllowGuestbook = reconciledDraft.allowGuestbook;
      if (apiBaseUrl && remotePublish) {
        const gbRes = await fetchOwnerGuestbookEntries(
          apiBaseUrl,
          remotePublish.museumId,
          remotePublish.ownerToken,
        );
        if (gbRes.ok) {
          initialGuestbookEntries = gbRes.guestbookEntries;
          initialAllowGuestbook = gbRes.allowGuestbook;
        }
      }

      const guestbookActions =
        apiBaseUrl && remotePublish
          ? {
              viewerRole: "host" as const,
              submitEntry: (slotId: string, text: string, color?: string) =>
                submitOwnerGuestbookEntry(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  slotId,
                  text,
                  color,
                ),
              deleteEntry: (entryId: string) =>
                deleteOwnerGuestbookEntry(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  entryId,
                ),
              refreshEntries: () =>
                fetchOwnerGuestbookEntries(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                ),
              toggleAllowGuestbook: async (allow: boolean) => {
                const res = await updateOwnerAllowGuestbook(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  allow,
                );
                if (res.ok) {
                  applyNonUndoableDraft((prev) => ({
                    ...prev,
                    allowGuestbook: res.allowGuestbook,
                    updatedAt: new Date().toISOString(),
                  }));
                }
                return res;
              },
            }
          : { viewerRole: "preview" as const };

      enterCreatorPreview(
        activeLayout,
        { x: spawn.x, z: spawn.z, yawRad: spawn.yawRad },
        {
          artworks: museumArtworks,
          wallTexts: museumWallTexts,
          guestbookEntries: initialGuestbookEntries,
          allowGuestbook: initialAllowGuestbook,
          guestbookActions,
          themeId: latestDraft.themeId,
          themeFrames: theme.frames,
          spotlightColor: theme.lighting.artworkSpot.color,
          mediaResolver,
          initialCharacter: "male",
          museumTitle: latestDraft.title.trim() || t(locale, "app.name"),
          ...(multiplayer ? { multiplayer } : {}),
          ...(saveFailed ? { draftFallback: reconciledDraft } : {}),
        },
      );
    },
    [
      apiBaseUrl,
      applyNonUndoableDraft,
      enterCreatorPreview,
      locale,
      remotePublish,
      sizeValidation,
      storage,
      syncPersistenceIndicator,
    ],
  );

  // Phase 5: Save & Publish museum + processed private media to backend and obtain real share link
  const handlePublishShare = useCallback(
    async (options: { passcode: string | null; expiresInHours: number | null }) => {
      if (!apiBaseUrl) {
        setPublishState({ status: "error", messageKey: "share.errNoApi" });
        return;
      }
      if (options.passcode && options.passcode.trim().length > 0 && options.passcode.trim().length < 4) {
        setPublishState({ status: "error", messageKey: "share.errPasscodeShort" });
        return;
      }
      const latestDraft = getController().draft;
      const activeLayout = sizeValidation.ok ? sizeValidation.layout : latestDraft.layout;
      if (!activeLayout) return;

      const publishDraft: CreatorDraft = {
        ...latestDraft,
        layout: activeLayout,
        artworks: reconcileArtworksWithLayout(latestDraft.artworks, activeLayout),
        wallTexts: reconcileWallTextsWithLayout(latestDraft.wallTexts, activeLayout),
      };

      setPublishState({ status: "waking" });
      const awake = await wakeBackendWithBackoff(apiBaseUrl, { maxAttempts: 4 });
      if (!awake) {
        setPublishState({ status: "error", messageKey: "share.errGeneric" });
        return;
      }

      setPublishState({ status: "publishing", done: 0, total: 1 });
      try {
        const record = await publishCreatorMuseum({
          apiBaseUrl,
          draft: publishDraft,
          locale,
          storage,
          existingPublish: remotePublish,
          passcode: options.passcode,
          expiresInHours: options.expiresInHours,
          onProgress: (done, total) => {
            setPublishState({ status: "publishing", done, total });
          },
          onRecoverySaved: (partial) => {
            setRemotePublish(partial);
          },
        });
        setRemotePublish(record);
        setPublishState({ status: "idle" });
      } catch (err) {
        if (err instanceof MuseumApiError) {
          if (err.code === "MISSING_LOCAL_MEDIA") {
            setPublishState({ status: "error", messageKey: "share.errMissingMedia" });
            return;
          }
          if (err.code === "RECOVERY_SAVE_FAILED") {
            setPublishState({ status: "error", messageKey: "share.errRecoveryFailed" });
            return;
          }
          if (err.code === "RECOVERY_STORAGE_UNAVAILABLE") {
            setPublishState({ status: "error", messageKey: "share.errStorageRequired" });
            return;
          }
          if (err.code === "FILE_TOO_LARGE") {
            setPublishState({ status: "error", messageKey: "share.errFileTooLarge" });
            return;
          }
          if (err.code === "MUSEUM_QUOTA_EXCEEDED") {
            setPublishState({ status: "error", messageKey: "share.errQuotaExceeded" });
            return;
          }
        }
        setPublishState({ status: "error", messageKey: "share.errGeneric" });
      }
    },
    [apiBaseUrl, locale, remotePublish, sizeValidation, storage],
  );

  const handleStopSharing = useCallback(async () => {
    if (!apiBaseUrl || !remotePublish) return;
    try {
      const updated = await stopSharingRemoteMuseum(apiBaseUrl, remotePublish, storage);
      setRemotePublish(updated);
      setPublishState({ status: "stopped" });
    } catch {
      setPublishState({ status: "error", messageKey: "share.errGeneric" });
    }
  }, [apiBaseUrl, remotePublish, storage]);

  const handleDeleteEverything = useCallback(async () => {
    if (!apiBaseUrl || !remotePublish) return;
    try {
      await deleteRemoteMuseumEverything(apiBaseUrl, remotePublish, storage);
      setRemotePublish(null);
      setPublishState({ status: "deleted" });
    } catch {
      setPublishState({ status: "error", messageKey: "share.errGeneric" });
    }
  }, [apiBaseUrl, remotePublish, storage]);

  const stepIndex = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
  const canGoNext =
    draft.currentStep === "size"
      ? sizeValidation.ok
      : draft.currentStep === "upload"
        ? uploadQueue.every((q) => q.status !== "processing")
        : true;

  const goToStep = (nextStep: CreatorStepId) => {
    setResumableDraft(null);
    applyNonUndoableDraft((prev) =>
      prev.currentStep === nextStep
        ? prev
        : { ...prev, currentStep: nextStep, updatedAt: new Date().toISOString() },
    );
  };

  const activeLayout = sizeValidation.ok ? sizeValidation.layout : draft.layout;

  const saveStatusText =
    saveStatus === "saving"
      ? t(locale, "creator.saving")
      : saveStatus === "quota-error"
        ? t(locale, "creator.saveQuotaError")
        : saveStatus === "error"
          ? t(locale, "creator.saveError")
          : saveStatus === "memory-only"
            ? t(locale, "creator.savedMemoryOnly")
            : `✓ ${t(locale, "creator.savedLocal")}`;

  const saveStatusBg =
    saveStatus === "error" || saveStatus === "quota-error"
      ? "#fff1f2"
      : saveStatus === "saving" || saveStatus === "memory-only"
        ? "#fef3c7"
        : "var(--om-mint-soft)";

  const saveStatusColor =
    saveStatus === "error" || saveStatus === "quota-error"
      ? "#9f1239"
      : saveStatus === "saving" || saveStatus === "memory-only"
        ? "#92400e"
        : "var(--om-mint-text)";

  return (
    <div
      data-testid="creator-wizard"
      data-undo-count={editorState.undoCount}
      data-redo-count={editorState.redoCount}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4"
    >
      {/* Honest notice whenever storage has fallen back to temporary session-only memory */}
      {usingMemoryFallback && (
        <div
          role="status"
          data-testid="storage-fallback-banner"
          className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold"
          style={{
            background: "#fffbeb",
            border: "1px solid #fcd34d",
            color: "#92400e",
          }}
        >
          ⚠️ {t(locale, "creator.storageFallbackNotice")}
        </div>
      )}

      {/* Honest warning if saving draft failed right before entering 3D preview */}
      {previewSaveWarning && (
        <div
          role="alert"
          data-testid="preview-save-warning"
          className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
          style={{
            background: "#fff1f2",
            border: "1px solid #fda4af",
            color: "#9f1239",
          }}
        >
          <span>{t(locale, "creator.previewSaveWarning")}</span>
          {activeLayout && (
            <button
              type="button"
              data-testid="preview-continue-anyway-btn"
              onClick={() => void handleWalkIn3D(true)}
              className="min-h-[38px] rounded-full px-3.5 text-xs font-bold border"
              style={{
                background: "#ffffff",
                borderColor: "#fda4af",
                color: "#9f1239",
              }}
            >
              {t(locale, "creator.previewContinueAnyway")}
            </button>
          )}
        </div>
      )}

      {/* Explicit confirmation before discarding local owner recovery credentials for a cloud museum */}
      {confirmStartFreshRemote && (
        <div
          role="alertdialog"
          data-testid="start-fresh-remote-confirm"
          className="rounded-3xl p-4 flex flex-col gap-2.5"
          style={{
            background: "#fff1f2",
            border: "1px solid #fda4af",
            color: "#9f1239",
          }}
        >
          <strong className="text-sm">{t(locale, "creator.startFreshRemoteTitle")}</strong>
          <p className="text-xs sm:text-sm m-0">{t(locale, "creator.startFreshRemoteBody")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="start-fresh-remote-confirm-yes"
              onClick={() => void handleStartFresh(true)}
              className="min-h-[42px] rounded-full px-4 text-xs sm:text-sm font-bold text-white"
              style={{ background: "#be123c" }}
            >
              {t(locale, "creator.startFreshRemoteConfirm")}
            </button>
            <button
              type="button"
              data-testid="start-fresh-remote-confirm-cancel"
              onClick={() => setConfirmStartFreshRemote(false)}
              className="min-h-[42px] rounded-full px-4 text-xs sm:text-sm font-bold border bg-white"
              style={{ borderColor: "#fda4af", color: "#9f1239" }}
            >
              {t(locale, "creator.startFreshRemoteCancel")}
            </button>
          </div>
        </div>
      )}

      {/* Resume unfinished draft banner */}
      {resumableDraft && (
        <div
          data-testid="creator-resume-banner"
          className="rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            background: "var(--om-secondary)",
            border: "1px solid var(--om-primary)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          <div className="flex flex-col gap-0.5">
            <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
              💌 {t(locale, "creator.resumeTitle")}
            </strong>
            <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.resumeSubtitle")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="creator-resume-continue"
              onClick={() => setResumableDraft(null)}
              className="min-h-[44px] rounded-full px-4 text-xs sm:text-sm font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "creator.resumeContinue")}
            </button>
            <button
              type="button"
              data-testid="creator-resume-fresh"
              onClick={() => void handleStartFresh()}
              className="min-h-[44px] rounded-full px-3.5 text-xs sm:text-sm font-bold border"
              style={{
                background: "#ffffff",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              {t(locale, "creator.resumeFresh")}
            </button>
          </div>
        </div>
      )}

      {/* Top wizard header: Step Progress + Honest Save Status badge */}
      <div
        className="rounded-3xl p-4 flex flex-col gap-3"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-card)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold m-0" style={{ color: "var(--om-ink)" }}>
              {t(locale, "creator.wizardTitle")}
            </h1>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
              style={{ background: "var(--om-surface-soft)", color: "var(--om-primary-deep)" }}
            >
              {t(locale, "creator.stepOf", {
                current: stepIndex + 1,
                total: CREATOR_STEP_ORDER.length,
              })}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="creator-save-status"
              data-save-state={saveStatus}
              className="rounded-full px-3 py-1 text-[11px] font-bold"
              style={{
                background: saveStatusBg,
                color: saveStatusColor,
              }}
            >
              {saveStatusText}
            </span>

            {activeLayout && draft.currentStep === "arrange" && (
              <button
                type="button"
                data-testid="arrange-walk-3d-btn"
                onClick={() => void handleWalkIn3D()}
                className="min-h-[40px] rounded-full px-4 text-xs font-bold text-white"
                style={{ background: "var(--om-primary-deep)" }}
              >
                {t(locale, "creator.walkIn3d")}
              </button>
            )}
          </div>
        </div>

        {/* Clickable step progress pills */}
        <nav aria-label="Wizard steps" className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
          {CREATOR_STEP_ORDER.map((stepId, idx) => {
            const isCurrent = stepId === draft.currentStep;
            const isDone = idx < stepIndex;
            const blocked = idx > 1 && !sizeValidation.ok;
            return (
              <button
                key={stepId}
                type="button"
                data-testid={`wizard-step-tab-${stepId}`}
                disabled={blocked}
                onClick={() => goToStep(stepId)}
                className="min-h-[40px] rounded-2xl px-2 text-xs font-bold transition-colors disabled:opacity-40 truncate"
                style={{
                  background: isCurrent
                    ? "var(--om-primary-deep)"
                    : isDone
                      ? "var(--om-secondary)"
                      : "var(--om-surface-soft)",
                  color: isCurrent ? "#ffffff" : "var(--om-ink)",
                }}
              >
                {idx + 1}. {t(locale, `creator.step.${stepId}` as Parameters<typeof t>[1])}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Friendly Mascot Guide */}
      <MascotGuide step={draft.currentStep} locale={locale} />

      {/* Main Step Card (One question per screen) */}
      <section
        className="rounded-3xl p-4 sm:p-6"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        {draft.currentStep === "purpose" && (
          <StepPurpose
            locale={locale}
            purposeText={draft.purposeText}
            title={draft.title}
            aiLoading={aiLoading}
            aiResponse={aiResponse}
            aiOfflineFallback={aiOfflineFallback}
            aiErrorKey={aiErrorKey}
            acceptedCardIds={acceptedAiCardIds}
            dismissedCardIds={dismissedAiCardIds}
            canUndo={editorState.canUndo}
            canRedo={editorState.canRedo}
            photoAiConsent={draft.photoAiConsent}
            onChangePurpose={(val) => {
              if (aiErrorKey === "tooShort" && val.trim().length >= 4) {
                setAiErrorKey(null);
              }
              applyNonUndoableDraft((prev) => ({
                ...prev,
                purposeText: val,
                updatedAt: new Date().toISOString(),
              }));
            }}
            onChangeTitle={(val) =>
              applyNonUndoableDraft((prev) => ({
                ...prev,
                title: val,
                updatedAt: new Date().toISOString(),
              }))
            }
            onRequestIdeas={(forceFallback = false) => {
              const trimmed = draft.purposeText.trim();
              if (trimmed.length < 4) {
                setAiErrorKey("tooShort");
                return;
              }
              aiAbortRef.current?.abort();
              const controller = new AbortController();
              aiAbortRef.current = controller;
              setAiErrorKey(null);
              setAiLoading(true);
              void requestMuseumRecommendations(apiBaseUrl, {
                text: trimmed,
                locale,
                occasion: draft.occasionTemplateId !== "custom" ? draft.occasionTemplateId : undefined,
                forceFallback,
                signal: controller.signal,
              }).then((result) => {
                if (controller.signal.aborted) return;
                setAiLoading(false);
                if (!result.ok) {
                  setAiErrorKey(result.code === "AI_RATE_LIMITED" ? "rateLimited" : "tooShort");
                  return;
                }
                setAiResponse(result.data);
                setAiOfflineFallback(result.offlineFallback);
                setAcceptedAiCardIds(new Set());
                setDismissedAiCardIds(new Set());
              });
            }}
            onAcceptCard={(card: AiRecommendationCard, explicitTitleOverride = false) => {
              commitUndoableDraft(`ai-accept-${card.category}`, (prev) =>
                applyRecommendationCardToDraft(prev, card, locale, {
                  explicitTitleOverride,
                  activeLayout,
                }),
              );
              setAcceptedAiCardIds((prev) => {
                const next = new Set(prev);
                next.add(card.id);
                return next;
              });
            }}
            onIgnoreCard={(cardId: string) => {
              setDismissedAiCardIds((prev) => {
                const next = new Set(prev);
                next.add(cardId);
                return next;
              });
            }}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onChangePhotoAiConsent={(enabled: boolean) => {
              commitUndoableDraft("photo-ai-consent", (prev) => ({
                ...prev,
                photoAiConsent: enabled,
                updatedAt: new Date().toISOString(),
              }));
            }}
          />
        )}

        {draft.currentStep === "size" && (
          <StepSize
            locale={locale}
            photoCountInput={draft.photoCountInput}
            videosEnabled={draft.videosEnabled}
            videoCountInput={draft.videoCountInput}
            validation={sizeValidation}
            onChangePhotoCount={(val) =>
              applyNonUndoableDraft((prev) => ({
                ...prev,
                photoCountInput: val,
                updatedAt: new Date().toISOString(),
              }))
            }
            onToggleVideos={(enabled) =>
              applyNonUndoableDraft((prev) => {
                const cur = Number(prev.videoCountInput);
                const nextVideoCount = enabled
                  ? Number.isFinite(cur) && cur >= 1
                    ? prev.videoCountInput
                    : "1"
                  : "0";
                return {
                  ...prev,
                  videosEnabled: enabled,
                  videoCountInput: nextVideoCount,
                  updatedAt: new Date().toISOString(),
                };
              })
            }
            onChangeVideoCount={(val) =>
              applyNonUndoableDraft((prev) => ({
                ...prev,
                videoCountInput: val,
                updatedAt: new Date().toISOString(),
              }))
            }
          />
        )}

        {draft.currentStep === "theme" && (
          <StepTheme
            locale={locale}
            purposeText={draft.purposeText}
            selectedThemeId={draft.themeId}
            onSelectTheme={(themeId) =>
              commitUndoableDraft("select-theme", (prev) =>
                prev.themeId === themeId
                  ? prev
                  : {
                      ...prev,
                      themeId,
                      updatedAt: new Date().toISOString(),
                    },
              )
            }
          />
        )}

        {draft.currentStep === "upload" && (
          <StepUpload
            locale={locale}
            artworks={draft.artworks}
            queue={uploadQueue}
            duplicateSkippedCount={duplicateSkippedCount}
            thumbUrls={thumbUrls}
            onAddFiles={handleAddFiles}
            onCancelQueueItem={handleCancelQueueItem}
            onRetryQueueItem={handleRetryQueueItem}
            onRemoveQueueItem={handleRemoveQueueItem}
            onRemoveArtwork={handleDeleteArtwork}
          />
        )}

        {draft.currentStep === "arrange" && activeLayout && (
          <StepArrange
            locale={locale}
            draft={draft}
            layout={activeLayout}
            thumbUrls={thumbUrls}
            voiceUrls={voiceUrls}
            selectedArtworkId={selectedArtworkId}
            canUndo={editorState.canUndo}
            canRedo={editorState.canRedo}
            onSelectArtwork={setSelectedArtworkId}
            onAssignToSlot={handleAssignToSlot}
            onMoveToTray={handleMoveToTray}
            onDeleteArtwork={handleDeleteArtwork}
            onApplyAutoArrange={handleApplyAutoArrange}
            onChangeFrameStyle={handleChangeFrameStyle}
            onChangeCaption={handleChangeCaption}
            onToggleFavorite={handleToggleFavorite}
            onSaveVoiceNote={handleSaveVoiceNote}
            onDeleteVoiceNote={handleDeleteVoiceNote}
            onUndo={handleUndo}
            onRedo={handleRedo}
          />
        )}

        {draft.currentStep === "walls" && activeLayout && (
          <StepWalls
            locale={locale}
            draft={draft}
            layout={activeLayout}
            canUndo={editorState.canUndo}
            canRedo={editorState.canRedo}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSelectOccasionTemplate={handleSelectOccasionTemplate}
            onChangeRecipientName={handleChangeRecipientName}
            onUpsertWallText={handleUpsertWallText}
            onDeleteWallText={handleDeleteWallText}
            onToggleAllowGuestbook={handleToggleAllowGuestbook}
          />
        )}

        {draft.currentStep === "preview" && activeLayout && (
          <StepPreview
            locale={locale}
            draft={draft}
            layout={activeLayout}
            usingMemoryFallback={usingMemoryFallback}
            onWalkIn3D={() => void handleWalkIn3D()}
            apiAvailable={Boolean(apiBaseUrl)}
            remotePublish={remotePublish}
            publishState={publishState}
            onPublishShare={(opts) => void handlePublishShare(opts)}
            onStopSharing={() => void handleStopSharing()}
            onDeleteEverything={() => void handleDeleteEverything()}
          />
        )}
      </section>

      {/* Bottom Back / Continue Wizard Footer */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          data-testid="creator-back-btn"
          disabled={stepIndex <= 0}
          onClick={() => {
            const prevStep = CREATOR_STEP_ORDER[stepIndex - 1];
            if (prevStep) goToStep(prevStep);
          }}
          className="min-h-[48px] rounded-full px-6 text-sm font-bold border disabled:opacity-35 transition-transform active:scale-95"
          style={{
            background: "var(--om-surface)",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        >
          {locale === "ar" ? "→" : "←"} {t(locale, "creator.back")}
        </button>

        {stepIndex < CREATOR_STEP_ORDER.length - 1 ? (
          <button
            type="button"
            data-testid="creator-next-btn"
            disabled={!canGoNext}
            onClick={() => {
              const nextStep = CREATOR_STEP_ORDER[stepIndex + 1];
              if (nextStep) goToStep(nextStep);
            }}
            className="min-h-[48px] rounded-full px-7 text-sm sm:text-base font-bold text-white disabled:opacity-40 transition-transform active:scale-95"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {t(locale, "creator.next")} {locale === "ar" ? "←" : "→"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleWalkIn3D()}
            disabled={!activeLayout}
            className="min-h-[48px] rounded-full px-7 text-sm sm:text-base font-bold text-white disabled:opacity-40 transition-transform active:scale-95"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {t(locale, "creator.walkIn3d")}
          </button>
        )}
      </div>
    </div>
  );
}
