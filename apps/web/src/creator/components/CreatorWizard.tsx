import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "@our-museum/ui";
import { useAppStore } from "../../store.js";
import { resolveHostSpawn } from "../../walk/generatedLayoutMeshData.js";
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
  createInitialCreatorDraft,
  sanitizeLoadedDraft,
  validateAndGenerateDraftLayout,
  type CreatorArtworkRecord,
  type CreatorDraft,
  type CreatorStepId,
} from "../creatorDraft.js";
import { BoundedHistory } from "../history.js";
import { createLocalDraftMediaResolver } from "../localMediaResolver.js";
import {
  MediaProcessingError,
  computeFileFingerprint,
  processMediaFile,
} from "../mediaProcessor.js";
import { getCreatorStorage } from "../storageAdapter.js";
import { getThemePackById } from "../themeCatalog.js";
import type { RecordedVoiceResult } from "../voiceRecorder.js";
import { MascotGuide } from "./MascotGuide.js";
import { StepArrange } from "./StepArrange.js";
import { StepPreview } from "./StepPreview.js";
import { StepPurpose } from "./StepPurpose.js";
import { StepSize } from "./StepSize.js";
import { StepTheme } from "./StepTheme.js";
import { StepUpload, type UploadQueueItem } from "./StepUpload.js";

const UPLOAD_BATCH_CONCURRENCY = 3;
const AUTOSAVE_DEBOUNCE_MS = 350;

type SaveStatus = "idle" | "saving" | "saved" | "error";

function hasMeaningfulSavedProgress(draft: CreatorDraft): boolean {
  return (
    draft.purposeText.trim().length > 0 ||
    draft.title.trim().length > 0 ||
    draft.artworks.length > 0 ||
    draft.currentStep !== "purpose"
  );
}

export function CreatorWizard() {
  const locale = useAppStore((s) => s.locale);
  const enterCreatorPreview = useAppStore((s) => s.enterCreatorPreview);
  const storage = useMemo(() => getCreatorStorage(), []);

  const [draft, setDraft] = useState<CreatorDraft>(() => createInitialCreatorDraft());
  const [resumableDraft, setResumableDraft] = useState<CreatorDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [duplicateSkippedCount, setDuplicateSkippedCount] = useState(0);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [voiceUrls, setVoiceUrls] = useState<Record<string, string>>({});
  const [, setHistoryTick] = useState(0);

  const historyRef = useRef<BoundedHistory<CreatorDraft>>(new BoundedHistory(40));
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const uploadControllersRef = useRef<Map<string, AbortController>>(new Map());
  const thumbUrlsRef = useRef<Record<string, string>>({});
  const voiceUrlsRef = useRef<Record<string, string>>({});
  thumbUrlsRef.current = thumbUrls;
  voiceUrlsRef.current = voiceUrls;

  // Hydrate unfinished draft from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    void storage
      .loadDraft<unknown>(ACTIVE_CREATOR_DRAFT_ID)
      .then((raw) => {
        if (cancelled) return;
        const parsed = sanitizeLoadedDraft(raw);
        if (parsed && hasMeaningfulSavedProgress(parsed)) {
          // If returning from 3D preview (draft already active in session), resume immediately;
          // otherwise show the friendly Resume banner so user can continue or start fresh.
          setResumableDraft(parsed);
          setDraft(parsed);
          setSaveStatus("saved");
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [storage]);

  // Load thumbnail & voice ObjectURLs cleanly for any artworks in draft; revoke unused URLs
  useEffect(() => {
    let cancelled = false;
    const neededMediaIds = new Set(draft.artworks.map((a) => a.mediaId));

    // Revoke removed thumbs
    for (const [mId, url] of Object.entries(thumbUrlsRef.current)) {
      if (!neededMediaIds.has(mId)) {
        URL.revokeObjectURL(url);
        setThumbUrls((prev) => {
          const next = { ...prev };
          delete next[mId];
          return next;
        });
      }
    }

    // Fetch missing thumbs from local IndexedDB storage
    for (const art of draft.artworks) {
      if (thumbUrlsRef.current[art.mediaId]) continue;
      const variant = art.kind === "video" ? "poster" : "thumb";
      void storage.getMediaBlob(art.mediaId, variant).then((blob) => {
        if (cancelled || !blob) return;
        if (thumbUrlsRef.current[art.mediaId]) return;
        const url = URL.createObjectURL(blob);
        setThumbUrls((prev) => (prev[art.mediaId] ? prev : { ...prev, [art.mediaId]: url }));
      });
    }

    // Load missing voice note URLs
    const neededVoiceIds = new Set(Object.values(draft.voiceNotes).map((v) => v.mediaId));
    for (const [vId, url] of Object.entries(voiceUrlsRef.current)) {
      if (!neededVoiceIds.has(vId)) {
        URL.revokeObjectURL(url);
        setVoiceUrls((prev) => {
          const next = { ...prev };
          delete next[vId];
          return next;
        });
      }
    }
    for (const vn of Object.values(draft.voiceNotes)) {
      if (voiceUrlsRef.current[vn.mediaId]) continue;
      void storage.getMediaBlob(vn.mediaId, "voice").then((blob) => {
        if (cancelled || !blob) return;
        if (voiceUrlsRef.current[vn.mediaId]) return;
        const url = URL.createObjectURL(blob);
        setVoiceUrls((prev) => (prev[vn.mediaId] ? prev : { ...prev, [vn.mediaId]: url }));
      });
    }

    return () => {
      cancelled = true;
    };
  }, [draft.artworks, draft.voiceNotes, storage]);

  // Revoke ALL ObjectURLs and abort any active upload jobs on unmount
  useEffect(() => {
    const controllers = uploadControllersRef.current;
    return () => {
      for (const ac of controllers.values()) {
        ac.abort();
      }
      controllers.clear();
      for (const url of Object.values(thumbUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      for (const url of Object.values(voiceUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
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

  // Keep draft.layout synchronized with current valid layout & reconcile slot assignments safely
  useEffect(() => {
    if (!sizeValidation.ok) return;
    const nextLayout = sizeValidation.layout;
    setDraft((prev) => {
      if (prev.layout && JSON.stringify(prev.layout.generation) === JSON.stringify(nextLayout.generation) && prev.layout.rooms.length === nextLayout.rooms.length && prev.layout.slots.length === nextLayout.slots.length) {
        return prev;
      }
      const reconciled = reconcileArtworksWithLayout(prev.artworks, nextLayout);
      return {
        ...prev,
        layout: nextLayout,
        artworks: reconciled,
      };
    });
  }, [sizeValidation]);

  // Debounced autosave to local IndexedDB whenever draft changes after hydration
  useEffect(() => {
    if (!hydrated) return;
    setSaveStatus("saving");
    const timer = window.setTimeout(() => {
      void storage
        .saveDraft(ACTIVE_CREATOR_DRAFT_ID, draft)
        .then(() => setSaveStatus("saved"))
        .catch(() => setSaveStatus("error"));
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, hydrated, storage]);

  // Helper committing a meaningful undoable edit onto bounded history
  const commitUndoableDraft = useCallback(
    (label: string, updater: (prev: CreatorDraft) => CreatorDraft) => {
      setDraft((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        historyRef.current.push(prev, label);
        setHistoryTick((n) => n + 1);
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setDraft((prev) => {
      const restored = historyRef.current.undo(prev);
      if (!restored) return prev;
      setHistoryTick((n) => n + 1);
      return restored.snapshot;
    });
  }, []);

  const handleRedo = useCallback(() => {
    setDraft((prev) => {
      const restored = historyRef.current.redo(prev);
      if (!restored) return prev;
      setHistoryTick((n) => n + 1);
      return restored.snapshot;
    });
  }, []);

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

  // Process a single queued File with cancellation & IndexedDB persistence
  const processQueuedItem = useCallback(
    async (item: UploadQueueItem) => {
      const ac = new AbortController();
      uploadControllersRef.current.set(item.queueId, ac);

      try {
        const processed = await processMediaFile(item.file, ac.signal);
        if (ac.signal.aborted) return;

        const mediaId = `cm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const artworkId = `ca_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

        // Persist compressed/stripped Blobs locally in IndexedDB BEFORE updating draft
        if (processed.kind === "image") {
          await storage.putMediaBlob(mediaId, "thumb", processed.thumbBlob);
          await storage.putMediaBlob(mediaId, "large", processed.primaryBlob);
        } else {
          await storage.putMediaBlob(mediaId, "poster", processed.thumbBlob);
          await storage.putMediaBlob(mediaId, "video", processed.primaryBlob);
        }

        const theme = getThemePackById(draftRef.current.themeId);
        const defaultFrameId = theme.frames.find((f) => f.default)?.id ?? "frame_wood_thin";

        const newRecord: CreatorArtworkRecord = {
          id: artworkId,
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
          frameStyleId: defaultFrameId,
          ...(processed.takenAt ? { takenAt: processed.takenAt } : {}),
          order: draftRef.current.artworks.length,
        };

        // Remove from queue & append reconciled into layout slots
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
        commitUndoableDraft("add-media", (prev) => {
          // Guard against late duplicate race
          if (prev.artworks.some((a) => a.fingerprint === newRecord.fingerprint)) {
            return prev;
          }
          const combined = [...prev.artworks, newRecord];
          const artworks = prev.layout
            ? reconcileArtworksWithLayout(combined, prev.layout)
            : combined;
          return {
            ...prev,
            artworks,
            updatedAt: new Date().toISOString(),
          };
        });
      } catch (err) {
        if (ac.signal.aborted) return;
        const code =
          err instanceof MediaProcessingError ? err.code : ("DECODE_FAILED" as const);
        if (code === "CANCELLED") {
          setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
          return;
        }
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.queueId === item.queueId ? { ...q, status: "error", errorCode: code } : q,
          ),
        );
      } finally {
        uploadControllersRef.current.delete(item.queueId);
      }
    },
    [commitUndoableDraft, storage],
  );

  // Add selected files with duplicate detection & bounded concurrency so large batches stay responsive
  const handleAddFiles = useCallback(
    (incoming: FileList | File[]) => {
      const files = Array.from(incoming);
      const knownFingerprints = new Set<string>(
        draftRef.current.artworks.map((a) => a.fingerprint),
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

      setUploadQueue((prev) => [...prev, ...toProcess]);

      // Run with bounded concurrency (`UPLOAD_BATCH_CONCURRENCY = 3`) so UI never freezes
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < toProcess.length) {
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
    uploadControllersRef.current.get(queueId)?.abort();
    uploadControllersRef.current.delete(queueId);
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

  const handleRemoveQueueItem = useCallback((queueId: string) => {
    setUploadQueue((prev) => prev.filter((q) => q.queueId !== queueId));
  }, []);

  const handleStartFresh = useCallback(async () => {
    setResumableDraft(null);
    setSelectedArtworkId(null);
    setUploadQueue([]);
    setDuplicateSkippedCount(0);
    historyRef.current.clear();
    setHistoryTick((n) => n + 1);
    const fresh = createInitialCreatorDraft(202640 + Math.floor(Date.now() % 10000));
    setDraft(fresh);
    try {
      await storage.clearAll();
      await storage.saveDraft(ACTIVE_CREATOR_DRAFT_ID, fresh);
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  }, [storage]);

  const handleAssignToSlot = useCallback(
    (artworkId: string, slotId: string): boolean => {
      let ok = false;
      commitUndoableDraft("assign-slot", (prev) => {
        const res = assignArtworkToSlot(prev, artworkId, slotId);
        ok = res.ok;
        return res.ok ? res.draft : prev;
      });
      return ok;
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
      commitUndoableDraft("frame-style", (prev) => ({
        ...prev,
        artworks: prev.artworks.map((a) =>
          a.id === artworkId ? { ...a, frameStyleId } : a,
        ),
        updatedAt: new Date().toISOString(),
      }));
    },
    [commitUndoableDraft],
  );

  const handleChangeCaption = useCallback(
    (artworkId: string, captionText: string) => {
      commitUndoableDraft("caption", (prev) => ({
        ...prev,
        artworks: prev.artworks.map((a) => {
          if (a.id !== artworkId) return a;
          const trimmed = captionText;
          const nextCaption =
            locale === "ar"
              ? { ...a.caption, ar: trimmed }
              : { ...a.caption, en: trimmed };
          return { ...a, caption: nextCaption };
        }),
        updatedAt: new Date().toISOString(),
      }));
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
    (artworkId: string, recording: RecordedVoiceResult) => {
      const noteId = `vn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const voiceMediaId = `vm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      void storage.putMediaBlob(voiceMediaId, "voice", recording.blob).then(() => {
        commitUndoableDraft("voice-note", (prev) => ({
          ...prev,
          artworks: prev.artworks.map((a) =>
            a.id === artworkId ? { ...a, audioNoteId: noteId } : a,
          ),
          voiceNotes: {
            ...prev.voiceNotes,
            [noteId]: {
              id: noteId,
              artworkId,
              mediaId: voiceMediaId,
              durationSec: recording.durationSec,
              mimeType: recording.mimeType,
              createdAt: new Date().toISOString(),
            },
          },
          updatedAt: new Date().toISOString(),
        }));
      });
    },
    [commitUndoableDraft, storage],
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

  const handleWalkIn3D = useCallback(() => {
    const activeLayout = sizeValidation.ok ? sizeValidation.layout : draft.layout;
    if (!activeLayout) return;

    // Persist draft immediately so returning from 3D always restores exact state
    void storage.saveDraft(ACTIVE_CREATOR_DRAFT_ID, draft);

    const reconciledDraft: CreatorDraft = {
      ...draft,
      layout: activeLayout,
      artworks: reconcileArtworksWithLayout(draft.artworks, activeLayout),
    };
    const museumArtworks = buildMuseumArtworksFromDraft(reconciledDraft);
    const spawn = resolveHostSpawn(activeLayout);
    const theme = getThemePackById(draft.themeId);
    const voiceMediaByNoteId: Record<string, string> = {};
    for (const [noteId, rec] of Object.entries(draft.voiceNotes)) {
      voiceMediaByNoteId[noteId] = rec.mediaId;
    }
    const mediaResolver = createLocalDraftMediaResolver(storage, voiceMediaByNoteId);

    enterCreatorPreview(
      activeLayout,
      { x: spawn.x, z: spawn.z, yawRad: spawn.yawRad },
      {
        artworks: museumArtworks,
        themeId: draft.themeId,
        themeFrames: theme.frames,
        spotlightColor: theme.lighting.artworkSpot.color,
        mediaResolver,
      },
    );
  }, [draft, enterCreatorPreview, sizeValidation, storage]);

  const stepIndex = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
  const canGoNext =
    draft.currentStep === "size"
      ? sizeValidation.ok
      : draft.currentStep === "upload"
        ? uploadQueue.every((q) => q.status !== "processing")
        : true;

  const goToStep = (nextStep: CreatorStepId) => {
    setResumableDraft(null);
    setDraft((prev) => ({ ...prev, currentStep: nextStep, updatedAt: new Date().toISOString() }));
  };

  const activeLayout = sizeValidation.ok ? sizeValidation.layout : draft.layout;

  return (
    <div
      data-testid="creator-wizard"
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4"
    >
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

      {/* Top wizard header: Step Progress + Autosave badge */}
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
              className="rounded-full px-3 py-1 text-[11px] font-bold"
              style={{
                background:
                  saveStatus === "error"
                    ? "#fff1f2"
                    : saveStatus === "saving"
                      ? "#fef3c7"
                      : "var(--om-mint-soft)",
                color:
                  saveStatus === "error"
                    ? "#9f1239"
                    : saveStatus === "saving"
                      ? "#92400e"
                      : "var(--om-mint-text)",
              }}
            >
              {saveStatus === "saving"
                ? t(locale, "creator.saving")
                : saveStatus === "error"
                  ? t(locale, "creator.saveError")
                  : `✓ ${t(locale, "creator.savedLocal")}`}
            </span>

            {activeLayout && draft.currentStep === "arrange" && (
              <button
                type="button"
                data-testid="arrange-walk-3d-btn"
                onClick={handleWalkIn3D}
                className="min-h-[40px] rounded-full px-4 text-xs font-bold text-white"
                style={{ background: "var(--om-primary-deep)" }}
              >
                {t(locale, "creator.walkIn3d")}
              </button>
            )}
          </div>
        </div>

        {/* Clickable step progress pills */}
        <nav aria-label="Wizard steps" className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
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
            onChangePurpose={(val) =>
              setDraft((prev) => ({ ...prev, purposeText: val, updatedAt: new Date().toISOString() }))
            }
            onChangeTitle={(val) =>
              setDraft((prev) => ({ ...prev, title: val, updatedAt: new Date().toISOString() }))
            }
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
              setDraft((prev) => ({
                ...prev,
                photoCountInput: val,
                updatedAt: new Date().toISOString(),
              }))
            }
            onToggleVideos={(enabled) =>
              setDraft((prev) => {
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
              setDraft((prev) => ({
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
              commitUndoableDraft("select-theme", (prev) => ({
                ...prev,
                themeId,
                updatedAt: new Date().toISOString(),
              }))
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
            canUndo={historyRef.current.canUndo}
            canRedo={historyRef.current.canRedo}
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

        {draft.currentStep === "preview" && activeLayout && (
          <StepPreview
            locale={locale}
            draft={draft}
            layout={activeLayout}
            onWalkIn3D={handleWalkIn3D}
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
            onClick={handleWalkIn3D}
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
