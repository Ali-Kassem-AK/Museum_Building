import { useCallback, useEffect, useRef, useState } from "react";
import type { MuseumLayout, ProjectStorageSummary } from "@our-museum/shared";
import { playFeedbackSound, triggerHaptic } from "../../lib/feedback.js";
import {
  MuseumApiError,
  REMOTE_PUBLISH_STATE_ID,
  fetchOwnerMuseumStorage,
  fetchProjectStorageSummary,
  publishCreatorMuseum,
  wakeBackendWithBackoff,
  type RemotePublishRecord,
} from "../../lib/museumApiClient.js";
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
}

export function usePublish({
  apiBaseUrl,
  locale,
  storage,
  getLatestDraft,
  activeLayout,
  hydratedRemotePublish,
  editMuseumId = null,
}: UsePublishArgs) {
  const [remotePublish, setRemotePublish] = useState<RemotePublishRecord | null>(null);
  const [publishState, setPublishState] = useState<PublishPhaseState>({ status: "idle" });
  const [publishCount, setPublishCount] = useState(0);
  const [storageSummary, setStorageSummary] = useState<ProjectStorageSummary | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const publishAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (hydratedRemotePublish) {
      setRemotePublish((prev) => prev ?? hydratedRemotePublish);
    }
  }, [hydratedRemotePublish]);

  const activeMuseumId = editMuseumId || remotePublish?.museumId || null;

  const refreshStorageSummary = useCallback(
    async (overrideMuseumId?: string | null) => {
      if (!apiBaseUrl) {
        setStorageSummary(null);
        return null;
      }
      setStorageLoading(true);
      try {
        const mId = overrideMuseumId !== undefined ? overrideMuseumId : activeMuseumId;
        const summary = mId
          ? (await fetchOwnerMuseumStorage(apiBaseUrl, mId)) ??
            (await fetchProjectStorageSummary(apiBaseUrl))
          : await fetchProjectStorageSummary(apiBaseUrl);
        if (summary) {
          setStorageSummary(summary);
        }
        return summary;
      } finally {
        setStorageLoading(false);
      }
    },
    [activeMuseumId, apiBaseUrl],
  );

  useEffect(() => {
    if (!apiBaseUrl) return;
    void refreshStorageSummary();
  }, [apiBaseUrl, refreshStorageSummary]);

  const handleCancelPublish = useCallback(() => {
    if (publishAbortRef.current) {
      publishAbortRef.current.abort();
      publishAbortRef.current = null;
    }
  }, []);

  const handlePublishSave = useCallback(async () => {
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

    setPublishState({ status: "waking" });
    const awake = await wakeBackendWithBackoff(apiBaseUrl, {
      maxAttempts: 4,
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      setPublishState({ status: "error", messageKey: "share.errCancelled" });
      return;
    }
    if (!awake) {
      setPublishState({ status: "error", messageKey: "share.errGeneric" });
      playFeedbackSound("action_failed");
      triggerHaptic("error");
      return;
    }

    setPublishState({ status: "publishing", done: 0, total: 1 });
    try {
      const record = await publishCreatorMuseum({
        apiBaseUrl,
        draft: publishDraft,
        locale,
        storage,
        existingMuseumId: activeMuseumId,
        signal: controller.signal,
        onProgress: (done, total) => {
          setPublishState((prev) =>
            prev.status === "publishing"
              ? { ...prev, done, total }
              : { status: "publishing", done, total },
          );
        },
        onUploadDetail: (detail) => {
          setPublishState({
            status: "publishing",
            done: detail.done,
            total: detail.total,
            bytesUploaded: detail.bytesUploaded,
            totalBytes: detail.totalBytes,
          });
        },
        onStorageUpdated: (summary) => {
          setStorageSummary(summary);
        },
        onMuseumCreated: (partial) => {
          setRemotePublish(partial);
        },
      });
      publishAbortRef.current = null;
      setRemotePublish(record);
      setPublishCount((c) => c + 1);
      setPublishState({ status: "idle" });
      playFeedbackSound("published");
      triggerHaptic("success");
      void refreshStorageSummary(record.museumId);
    } catch (err) {
      publishAbortRef.current = null;
      if (err instanceof MuseumApiError && err.storage) {
        setStorageSummary(err.storage);
      } else {
        void refreshStorageSummary();
      }
      if (
        controller.signal.aborted ||
        (err instanceof MuseumApiError && err.code === "CANCELLED")
      ) {
        setPublishState({ status: "error", messageKey: "share.errCancelled" });
        return;
      }
      playFeedbackSound("action_failed");
      triggerHaptic("error");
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
          setPublishState({
            status: "error",
            messageKey: "share.errQuotaExceeded",
            storageExhausted: err.storage,
          });
          return;
        }
      }
      setPublishState({ status: "error", messageKey: "share.errGeneric" });
    }
  }, [
    activeLayout,
    activeMuseumId,
    apiBaseUrl,
    getLatestDraft,
    locale,
    refreshStorageSummary,
    storage,
  ]);

  const clearPublishedRecord = useCallback(async () => {
    setRemotePublish(null);
    setPublishState({ status: "deleted" });
    try {
      await storage.deleteDraft(REMOTE_PUBLISH_STATE_ID);
    } catch {
      // Ignore
    }
    void refreshStorageSummary(null);
  }, [refreshStorageSummary, storage]);

  const resetPublishState = useCallback(() => {
    handleCancelPublish();
    setRemotePublish(null);
    setPublishState({ status: "idle" });
  }, [handleCancelPublish]);

  return {
    remotePublish,
    setRemotePublish,
    publishState,
    publishCount,
    storageSummary,
    storageLoading,
    refreshStorageSummary,
    handlePublishSave,
    handleCancelPublish,
    clearPublishedRecord,
    resetPublishState,
  };
}
