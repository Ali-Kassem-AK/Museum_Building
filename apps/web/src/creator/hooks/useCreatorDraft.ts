import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getOccasionTemplate,
  getWallTextStyle,
  type MuseumMusicLibrary,
  type MuseumWallText,
  type OccasionTemplateId,
} from "@our-museum/shared";
import {
  REMOTE_PUBLISH_STATE_ID,
  getMuseumForUser,
  type RemotePublishRecord,
  type SignedMediaMap,
} from "../../lib/museumApiClient.js";
import {
  applyAutoArrangePreview,
  assignArtworkToSlot,
  removeArtworkFromDraft,
  unassignArtworkFromSlot,
  type AutoArrangePreview,
} from "../arrangeEngine.js";
import {
  ACTIVE_CREATOR_DRAFT_ID,
  createInitialCreatorDraft,
  museumToCreatorDraft,
  sanitizeLoadedDraft,
  validateAndGenerateDraftLayout,
  type CreatorDraft,
  type CreatorStepId,
} from "../creatorDraft.js";
import { saveVoiceNoteTransactional } from "../creatorPersistence.js";
import {
  CreatorDraftController,
  type DraftControllerState,
} from "../draftController.js";
import { garbageCollectUnreachableMedia } from "../mediaGc.js";
import { processMediaFile } from "../mediaProcessor.js";
import {
  classifyStorageError,
  getCreatorStorage,
  type StorageErrorCode,
} from "../storageAdapter.js";
import { executeReplaceArtworkJob } from "../uploadPipeline.js";
import type { RecordedVoiceResult } from "../voiceRecorder.js";
import { useCreatorUploads } from "./useCreatorUploads.js";
import { useDraftMediaUrls } from "./useDraftMediaUrls.js";

const AUTOSAVE_DEBOUNCE_MS = 350;

export type SaveStatus = "idle" | "saving" | "saved" | "memory-only" | "error" | "quota-error";

function hasMeaningfulSavedProgress(draft: CreatorDraft): boolean {
  return (
    draft.purposeText.trim().length > 0 ||
    draft.title.trim().length > 0 ||
    draft.artworks.length > 0 ||
    (draft.draftSongs?.length ?? 0) > 0 ||
    draft.currentStep !== "purpose"
  );
}

export function errorCodeToSaveStatus(code: StorageErrorCode): SaveStatus {
  return code === "QUOTA_EXCEEDED" ? "quota-error" : "error";
}

export interface UseCreatorDraftArgs {
  locale: "en" | "ar";
  editMuseumId?: string | null;
  apiBaseUrl?: string | null;
  consumeCreatorDraftFallback: () => CreatorDraft | null;
  onDidUndo?: () => void;
  onDidRedo?: () => void;
}

export function useCreatorDraft({
  locale,
  editMuseumId = null,
  apiBaseUrl = null,
  consumeCreatorDraftFallback,
  onDidUndo,
  onDidRedo,
}: UseCreatorDraftArgs) {
  const storage = useMemo(() => getCreatorStorage(), []);
  const draftStorageKey = editMuseumId ? `edit-creator-draft-${editMuseumId}` : ACTIVE_CREATOR_DRAFT_ID;

  const controllerRef = useRef<CreatorDraftController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new CreatorDraftController(createInitialCreatorDraft(), 40);
  }
  const getController = useCallback((): CreatorDraftController => controllerRef.current!, []);

  const [editorState, setEditorState] = useState<DraftControllerState>(() =>
    getController().getState(),
  );
  const draft = editorState.draft;

  const [resumableDraft, setResumableDraft] = useState<CreatorDraft | null>(null);
  const [hydratedRemotePublish, setHydratedRemotePublish] = useState<RemotePublishRecord | null>(null);
  const [remoteMediaUrls, setRemoteMediaUrls] = useState<SignedMediaMap | null>(null);
  const [initialRemoteMusic, setInitialRemoteMusic] = useState<MuseumMusicLibrary | null>(null);
  const [editLoadStatus, setEditLoadStatus] = useState<"idle" | "loading" | "ready" | "not-found" | "error">(
    editMuseumId ? "loading" : "ready",
  );
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(() =>
    storage.persistenceMode === "memory-fallback" ? "memory-only" : "idle",
  );
  const [usingMemoryFallback, setUsingMemoryFallback] = useState<boolean>(
    () => storage.persistenceMode === "memory-fallback",
  );
  const [previewSaveWarning, setPreviewSaveWarning] = useState<boolean>(false);
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const didHydrateFallbackRef = useRef(false);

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

  const reportStorageError = useCallback(
    (code: StorageErrorCode) => {
      setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
      setSaveStatus(errorCodeToSaveStatus(code));
    },
    [storage],
  );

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
    [getController, storage],
  );

  // Hydrate either an existing cloud museum (edit mode) OR local new-museum draft
  useEffect(() => {
    let cancelled = false;
    if (didHydrateFallbackRef.current) return;

    const inMemoryFallback = consumeCreatorDraftFallback();
    if (inMemoryFallback) {
      didHydrateFallbackRef.current = true;
      const nextState = getController().replaceDraft(inMemoryFallback);
      setEditorState(nextState);
      setPreviewSaveWarning(true);
      setUsingMemoryFallback(storage.persistenceMode === "memory-fallback");
      setSaveStatus("error");
      setEditLoadStatus("ready");
      setHydrated(true);
      return;
    }

    if (editMuseumId) {
      if (!apiBaseUrl) {
        setEditLoadStatus("error");
        setHydrated(true);
        return;
      }
      setEditLoadStatus("loading");
      void getMuseumForUser(apiBaseUrl, editMuseumId).then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setEditLoadStatus(res.code === "NOT_FOUND" ? "not-found" : "error");
          setHydrated(true);
          return;
        }
        // Only the owner may edit a museum; invited viewers receive 404
        if (res.role !== "owner") {
          setEditLoadStatus("not-found");
          setHydrated(true);
          return;
        }
        const loadedDraft = museumToCreatorDraft(res.museum, locale);
        const nextState = getController().replaceDraft(loadedDraft, {
          clearHistory: true,
          resetTrackedMedia: true,
        });
        setEditorState(nextState);
        setRemoteMediaUrls(res.mediaUrls);
        setInitialRemoteMusic(res.music ?? null);
        setHydratedRemotePublish({
          museumId: res.museum.id,
          title: res.title || loadedDraft.title,
          publishedAt: res.museum.meta.createdAt,
          updatedAt: res.updatedAt,
        });
        setEditLoadStatus("ready");
        syncPersistenceIndicator(true);
        setHydrated(true);
      });
      return () => {
        cancelled = true;
      };
    }

    setEditLoadStatus("ready");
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
          if (!cancelled && pub && typeof pub.museumId === "string" && pub.museumId.length > 0) {
            setHydratedRemotePublish(pub);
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
        reportStorageError(classified.code);
        setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [
    apiBaseUrl,
    consumeCreatorDraftFallback,
    editMuseumId,
    getController,
    locale,
    reportStorageError,
    storage,
    syncPersistenceIndicator,
  ]);

  const { thumbUrls, voiceUrls } = useDraftMediaUrls(
    draft.artworks,
    draft.voiceNotes,
    storage,
    remoteMediaUrls,
  );

  const layoutThemeIdRef = useRef(draft.themeId);
  const lastSizeInputsKeyRef = useRef(
    `${draft.photoCountInput}|${draft.videosEnabled ? "1" : "0"}|${draft.videoCountInput}|${draft.seed}`,
  );
  const currentSizeInputsKey = `${draft.photoCountInput}|${draft.videosEnabled ? "1" : "0"}|${draft.videoCountInput}|${draft.seed}`;
  if (currentSizeInputsKey !== lastSizeInputsKeyRef.current || draft.layout === null) {
    lastSizeInputsKeyRef.current = currentSizeInputsKey;
    layoutThemeIdRef.current = draft.themeId;
  }
  const effectiveLayoutThemeId = layoutThemeIdRef.current;

  const sizeValidation = useMemo(
    () =>
      validateAndGenerateDraftLayout(
        draft.photoCountInput,
        draft.videosEnabled,
        draft.videoCountInput,
        effectiveLayoutThemeId,
        draft.seed,
      ),
    [
      draft.photoCountInput,
      draft.videosEnabled,
      draft.videoCountInput,
      effectiveLayoutThemeId,
      draft.seed,
    ],
  );

  useEffect(() => {
    if (!sizeValidation.ok) return;
    const existing = getController().draft.layout;
    if (
      existing &&
      existing.generation.seed === sizeValidation.layout.generation.seed &&
      existing.generation.inputs.photoCount === sizeValidation.photoCount &&
      existing.generation.inputs.videosEnabled === sizeValidation.videosEnabled &&
      existing.generation.inputs.videoCount === sizeValidation.videoCount
    ) {
      return;
    }
    const res = getController().syncLayout(sizeValidation.layout);
    if (res.changed) {
      setEditorState(res.state);
    }
  }, [getController, sizeValidation]);

  const persistNow = useCallback(() => {
    setSaveStatus("saving");
    void storage
      .saveDraft(draftStorageKey, getController().draft)
      .then(() => {
        setPreviewSaveWarning(false);
        syncPersistenceIndicator(true);
      })
      .catch((err) => {
        const classified = classifyStorageError(err, "WRITE_FAILED");
        reportStorageError(classified.code);
      });
  }, [draftStorageKey, getController, reportStorageError, storage, syncPersistenceIndicator]);

  useEffect(() => {
    if (!hydrated || editLoadStatus !== "ready") return;
    setSaveStatus("saving");
    const timer = window.setTimeout(() => {
      persistNow();
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, hydrated, editLoadStatus, persistNow]);

  useEffect(() => {
    if (!hydrated || editLoadStatus !== "ready") return;
    const flush = () => {
      void storage.saveDraft(draftStorageKey, getController().draft).catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [draftStorageKey, editLoadStatus, getController, hydrated, storage]);

  const applyNonUndoableDraft = useCallback(
    (updater: (prev: CreatorDraft) => CreatorDraft) => {
      const res = getController().updateNonUndoable(updater);
      if (res.changed) setEditorState(res.state);
    },
    [getController],
  );

  const commitUndoableDraft = useCallback(
    (label: string, updater: (prev: CreatorDraft) => CreatorDraft) => {
      const res = getController().commitUndoable(label, updater);
      if (!res.changed) return false;
      setEditorState(res.state);
      scheduleMediaGc(res.state.draft);
      return true;
    },
    [getController, scheduleMediaGc],
  );

  const handleUndo = useCallback(() => {
    const res = getController().undo();
    if (!res.changed) return;
    setEditorState(res.state);
    scheduleMediaGc(res.state.draft);
    onDidUndo?.();
  }, [getController, onDidUndo, scheduleMediaGc]);

  const handleRedo = useCallback(() => {
    const res = getController().redo();
    if (!res.changed) return;
    setEditorState(res.state);
    scheduleMediaGc(res.state.draft);
    onDidRedo?.();
  }, [getController, onDidRedo, scheduleMediaGc]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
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

  const uploads = useCreatorUploads({
    storage,
    getController,
    onCommitted: (state, nextDraft) => {
      setEditorState(state);
      scheduleMediaGc(nextDraft);
    },
    onSyncPersistence: syncPersistenceIndicator,
    onStorageError: reportStorageError,
  });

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
    [commitUndoableDraft, getController],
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

  const handleReplaceArtworkMedia = useCallback(
    async (artworkId: string, file: File): Promise<{ ok: boolean; errorCode?: string }> => {
      const coordinator = uploads.uploadSessionRef.current;
      const outcome = await executeReplaceArtworkJob({
        artworkId,
        file,
        coordinator,
        processFile: processMediaFile,
        storage,
        createMediaId: () =>
          `cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        commitReplacement: (targetId, replacement, sessionGen) => {
          const res = getController().replaceArtworkMedia(targetId, replacement, () =>
            coordinator.isGenerationActive(sessionGen),
          );
          if (res.outcome === "committed") {
            setEditorState(res.state);
            scheduleMediaGc(res.state.draft);
          }
          return res.outcome;
        },
      });
      if (outcome.status === "committed") {
        syncPersistenceIndicator(true);
        return { ok: true };
      }
      if (outcome.status === "error") {
        if (outcome.isStorageError) reportStorageError(outcome.code as StorageErrorCode);
        return { ok: false, errorCode: outcome.code };
      }
      return { ok: false };
    },
    [getController, reportStorageError, scheduleMediaGc, storage, syncPersistenceIndicator, uploads.uploadSessionRef],
  );

  const handleApplyAutoArrange = useCallback(
    (preview: AutoArrangePreview) => {
      commitUndoableDraft(`auto-${preview.mode}`, (prev) => applyAutoArrangePreview(prev, preview));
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
          artworks: prev.artworks.map((a) => (a.id === artworkId ? { ...a, frameStyleId } : a)),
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

  const handleSaveVoiceNote = useCallback(
    async (artworkId: string, recording: RecordedVoiceResult): Promise<boolean> => {
      const outcome = await saveVoiceNoteTransactional({
        artworkId,
        recording,
        storage,
        coordinator: uploads.uploadSessionRef.current,
      });

      if (!outcome.ok) {
        if (outcome.reason === "storage_error" && outcome.errorCode) {
          reportStorageError(outcome.errorCode);
        }
        return false;
      }

      getController().trackMediaId(outcome.note.mediaId);
      commitUndoableDraft("voice-note", (prev) => ({
        ...prev,
        artworks: prev.artworks.map((a) =>
          a.id === artworkId ? { ...a, audioNoteId: outcome.note.id } : a,
        ),
        voiceNotes: { ...prev.voiceNotes, [outcome.note.id]: outcome.note },
        updatedAt: new Date().toISOString(),
      }));
      syncPersistenceIndicator(true);
      return true;
    },
    [commitUndoableDraft, getController, reportStorageError, storage, syncPersistenceIndicator, uploads.uploadSessionRef],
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

  const handleSelectOccasionTemplate = useCallback(
    (templateId: OccasionTemplateId, applyStarters: boolean) => {
      const tpl = getOccasionTemplate(templateId);
      commitUndoableDraft("occasion-template", (prev) => {
        if (!applyStarters) {
          return { ...prev, occasionTemplateId: templateId, updatedAt: new Date().toISOString() };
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

        const welcomeEn = recipient ? `${tpl.exampleWelcome.en}\n— ${recipient}` : tpl.exampleWelcome.en;
        const welcomeAr = recipient ? `${tpl.exampleWelcome.ar}\n— ${recipient}` : tpl.exampleWelcome.ar;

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
        return { ...prev, wallTexts: nextWalls, updatedAt: new Date().toISOString() };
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

  const resetLocalDraft = useCallback(async () => {
    uploads.resetUploadSession();
    didHydrateFallbackRef.current = false;
    setResumableDraft(null);
    setPreviewSaveWarning(false);
    setSelectedArtworkId(null);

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
      reportStorageError(classified.code);
    }
  }, [getController, reportStorageError, storage, syncPersistenceIndicator, uploads]);

  const goToStep = useCallback(
    (nextStep: CreatorStepId) => {
      setResumableDraft(null);
      applyNonUndoableDraft((prev) =>
        prev.currentStep === nextStep
          ? prev
          : { ...prev, currentStep: nextStep, updatedAt: new Date().toISOString() },
      );
    },
    [applyNonUndoableDraft],
  );

  return {
    storage,
    draftStorageKey,
    editLoadStatus,
    remoteMediaUrls,
    initialRemoteMusic,
    getController,
    editorState,
    draft,
    resumableDraft,
    setResumableDraft,
    hydratedRemotePublish,
    saveStatus,
    usingMemoryFallback,
    previewSaveWarning,
    setPreviewSaveWarning,
    selectedArtworkId,
    setSelectedArtworkId,
    thumbUrls,
    voiceUrls,
    sizeValidation,
    activeLayout: sizeValidation.ok ? sizeValidation.layout : draft.layout,
    syncPersistenceIndicator,
    reportStorageError,
    persistNow,
    applyNonUndoableDraft,
    commitUndoableDraft,
    handleUndo,
    handleRedo,
    goToStep,
    resetLocalDraft,
    ...uploads,
    handleAssignToSlot,
    handleMoveToTray,
    handleDeleteArtwork,
    handleReplaceArtworkMedia,
    handleApplyAutoArrange,
    handleChangeFrameStyle,
    handleChangeCaption,
    handleToggleFavorite,
    handleSaveVoiceNote,
    handleDeleteVoiceNote,
    handleSelectOccasionTemplate,
    handleChangeRecipientName,
    handleUpsertWallText,
    handleDeleteWallText,
    handleToggleAllowGuestbook,
  };
}
