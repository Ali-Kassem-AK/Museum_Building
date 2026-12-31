import { useCallback, useEffect, useRef, useState } from "react";
import type { MuseumLayout } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { playFeedbackSound, triggerHaptic } from "../../lib/feedback.js";
import {
  MuseumApiError,
  REMOTE_PUBLISH_STATE_ID,
  UploadPartialFailureError,
  publishCreatorMuseum,
  wakeBackendWithBackoff,
  type PublishUploadCarryover,
  type PublishUploadProgress,
  type RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import { useAppStore } from "../../store.js";
import { reconcileArtworksWithLayout } from "../arrangeEngine.js";
import { reconcileWallTextsWithLayout, type CreatorDraft } from "../creatorDraft.js";
import type { CreatorStorageAdapter } from "../storageAdapter.js";
import type { PublishPhaseState } from "../components/StepShare.js";

export interface UsePublishArgs {
  apiBaseUrl: string | null;
  locale: "en" | "ar";
  storage: CreatorStorageAdapter;
  getLatestDraft: () => CreatorDraft;
  activeLayout: MuseumLayout | null;
  hydratedRemotePublish: RemotePublishRecord | null;
  editMuseumId?: string | null;
  onPublished?: (record: RemotePublishRecord) => void;
}

export function usePublish({
  apiBaseUrl,
  locale,
  storage,
  getLatestDraft,
  activeLayout,
  hydratedRemotePublish,
  editMuseumId = null,
  onPublished,
}: UsePublishArgs) {
  const [remotePublish, setRemotePublish] = useState<RemotePublishRecord | null>(null);
  const [publishState, setPublishState] = useState<PublishPhaseState>({ status: "idle" });
  const [publishCount, setPublishCount] = useState(0);
  const publishAbortRef = useRef<AbortController | null>(null);
  const carryoverRef = useRef<PublishUploadCarryover | null>(null);
  const lastProgressRef = useRef<PublishUploadProgress | null>(null);
  const stagingMuseumIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (hydratedRemotePublish) {
      setRemotePublish((prev) => prev ?? hydratedRemotePublish);
    }
  }, [hydratedRemotePublish]);

  const activeMuseumId =
    editMuseumId || remotePublish?.museumId || stagingMuseumIdRef.current || null;
  const isUploading =
    publishState.status === "waking" || publishState.status === "publishing";

  const handleCancelPublish = useCallback(() => {
    if (publishAbortRef.current) {
      publishAbortRef.current.abort();
      publishAbortRef.current = null;
    }
    carryoverRef.current = null;
  }, []);

  // Warn before closing tab, reloading, or navigating away inside the app while uploading
  useEffect(() => {
    if (!isUploading) {
      useAppStore.getState().setNavigationGuard(null);
      return;
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    useAppStore.getState().setNavigationGuard(() => {
      const ok = window.confirm(t(locale, "share.leaveUploadConfirm"));
      if (ok) {
        handleCancelPublish();
      }
      return ok;
    });
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      useAppStore.getState().setNavigationGuard(null);
    };
  }, [handleCancelPublish, isUploading, locale]);

  const runPublish = useCallback(
    async (carryover: PublishUploadCarryover | null) => {
      if (!apiBaseUrl) {
        setPublishState({ status: "error", messageKey: "share.errNoApi" });
        return;
      }
      const latestDraft = getLatestDraft();
      const layout = activeLayout ?? latestDraft.layout;
      if (!layout) return;

      const publishDraft: CreatorDraft = {
        ...latestDraft,
        layout,
        artworks: reconcileArtworksWithLayout(latestDraft.artworks, layout),
        wallTexts: reconcileWallTextsWithLayout(latestDraft.wallTexts, layout),
      };

      const controller = new AbortController();
      publishAbortRef.current = controller;

      // Preserve prior monotonic progress visually during retry so totals/percent never jump backwards
      const initialProgress: PublishUploadProgress | null = carryover
        ? {
            phase: "uploading",
            uploadedFiles: carryover.completedMediaIds.size,
            totalFiles: carryover.totalFiles,
            failedCount: 0,
            bytesSent: carryover.highWaterBytesSent,
            totalBytes: carryover.totalBytes,
            percent: carryover.highWaterPercent,
            failedFiles: [],
          }
        : null;
      lastProgressRef.current = initialProgress;

      if (initialProgress) {
        setPublishState({ status: "publishing", progress: initialProgress });
      } else {
        setPublishState({ status: "waking" });
      }

      const awake = await wakeBackendWithBackoff(apiBaseUrl, {
        maxAttempts: 4,
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        carryoverRef.current = null;
        setPublishState({ status: "error", messageKey: "share.errCancelled" });
        return;
      }
      if (!awake) {
        setPublishState({ status: "error", messageKey: "share.errGeneric" });
        playFeedbackSound("action_failed");
        triggerHaptic("error");
        return;
      }

      setPublishState({ status: "publishing", progress: initialProgress });
      try {
        const record = await publishCreatorMuseum({
          apiBaseUrl,
          draft: publishDraft,
          locale,
          storage,
          existingMuseumId: activeMuseumId,
          carryover,
          signal: controller.signal,
          onBatchProgress: (progress) => {
            lastProgressRef.current = progress;
            setPublishState({ status: "publishing", progress });
          },
          onMuseumCreated: (partial) => {
            stagingMuseumIdRef.current = partial.museumId;
          },
        });
        publishAbortRef.current = null;
        carryoverRef.current = null;
        stagingMuseumIdRef.current = record.museumId;
        setRemotePublish(record);
        setPublishCount((c) => c + 1);
        onPublished?.(record);
        const doneProgress = lastProgressRef.current;
        if (doneProgress && doneProgress.totalFiles > 0) {
          setPublishState({
            status: "done",
            progress: {
              ...doneProgress,
              phase: "done",
              uploadedFiles: doneProgress.totalFiles,
              failedCount: 0,
              bytesSent: doneProgress.totalBytes,
              percent: 100,
              failedFiles: [],
            },
          });
        } else {
          setPublishState({ status: "idle" });
        }
        playFeedbackSound("published");
        triggerHaptic("success");
      } catch (err) {
        publishAbortRef.current = null;
        if (
          controller.signal.aborted ||
          (err instanceof MuseumApiError && err.code === "CANCELLED")
        ) {
          carryoverRef.current = null;
          setPublishState({ status: "error", messageKey: "share.errCancelled" });
          return;
        }
        playFeedbackSound("action_failed");
        triggerHaptic("error");
        if (err instanceof UploadPartialFailureError) {
          carryoverRef.current = err.carryover;
          lastProgressRef.current = err.progress;
          setPublishState({
            status: "partial_failure",
            progress: err.progress,
          });
          return;
        }
        if (err instanceof MuseumApiError) {
          if (err.code === "MISSING_LOCAL_MEDIA") {
            setPublishState({ status: "error", messageKey: "share.errMissingMedia" });
            return;
          }
          if (err.code === "FILE_TOO_LARGE") {
            setPublishState({ status: "error", messageKey: "share.errFileTooLarge" });
            return;
          }
          if (
            err.code === "PROJECT_STORAGE_EXHAUSTED" ||
            err.code === "MUSEUM_QUOTA_EXCEEDED"
          ) {
            setPublishState({ status: "error", messageKey: "share.errQuotaExceeded" });
            return;
          }
        }
        setPublishState({ status: "error", messageKey: "share.errGeneric" });
      }
    },
    [activeLayout, activeMuseumId, apiBaseUrl, getLatestDraft, locale, onPublished, storage],
  );

  const handlePublishSave = useCallback(() => {
    carryoverRef.current = null;
    return runPublish(null);
  }, [runPublish]);

  const handleRetryFailed = useCallback(() => {
    return runPublish(carryoverRef.current);
  }, [runPublish]);

  const clearPublishedRecord = useCallback(async () => {
    setRemotePublish(null);
    carryoverRef.current = null;
    lastProgressRef.current = null;
    stagingMuseumIdRef.current = null;
    setPublishState({ status: "deleted" });
    try {
      await storage.deleteDraft(REMOTE_PUBLISH_STATE_ID);
    } catch {
      // Ignore
    }
  }, [storage]);

  const resetPublishState = useCallback(() => {
    handleCancelPublish();
    lastProgressRef.current = null;
    stagingMuseumIdRef.current = null;
    setRemotePublish(null);
    setPublishState({ status: "idle" });
  }, [handleCancelPublish]);

  return {
    remotePublish,
    setRemotePublish,
    publishState,
    publishCount,
    handlePublishSave,
    handleRetryFailed,
    handleCancelPublish,
    clearPublishedRecord,
    resetPublishState,
  };
}
