import { useCallback, useEffect, useRef, useState } from "react";
import type { MuseumLayout, ProjectStorageSummary } from "@our-museum/shared";
import { playFeedbackSound, triggerHaptic } from "../../lib/feedback.js";
import {
  MuseumApiError,
  deleteRemoteMuseumEverything,
  fetchOwnerMuseumStorage,
  fetchProjectStorageSummary,
  publishCreatorMuseum,
  stopSharingRemoteMuseum,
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
}

export function usePublish({
  apiBaseUrl,
  locale,
  storage,
  getLatestDraft,
  activeLayout,
  hydratedRemotePublish,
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

  const refreshStorageSummary = useCallback(
    async (overridePublish?: RemotePublishRecord | null) => {
      if (!apiBaseUrl) {
        setStorageSummary(null);
        return null;
      }
      setStorageLoading(true);
      try {
        const pub = overridePublish !== undefined ? overridePublish : remotePublish;
        const summary =
          pub && pub.museumId && pub.ownerToken
            ? (await fetchOwnerMuseumStorage(apiBaseUrl, pub.museumId, pub.ownerToken)) ??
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
    [apiBaseUrl, remotePublish],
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

  const handlePublishShare = useCallback(
    async (options: { passcode: string | null; expiresInHours: number | null }) => {
      if (!apiBaseUrl) {
        setPublishState({ status: "error", messageKey: "share.errNoApi" });
        return;
      }
      if (
        options.passcode &&
        options.passcode.trim().length > 0 &&
        options.passcode.trim().length < 4
      ) {
        setPublishState({ status: "error", messageKey: "share.errPasscodeShort" });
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
          existingPublish: remotePublish,
          passcode: options.passcode,
          expiresInHours: options.expiresInHours,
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
          onRecoverySaved: (partial) => {
            setRemotePublish(partial);
          },
        });
        publishAbortRef.current = null;
        setRemotePublish(record);
        setPublishCount((c) => c + 1);
        setPublishState({ status: "idle" });
        playFeedbackSound("published");
        triggerHaptic("success");
        void refreshStorageSummary(record);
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
    },
    [
      activeLayout,
      apiBaseUrl,
      getLatestDraft,
      locale,
      refreshStorageSummary,
      remotePublish,
      storage,
    ],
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
      void refreshStorageSummary(null);
    } catch {
      setPublishState({ status: "error", messageKey: "share.errGeneric" });
    }
  }, [apiBaseUrl, refreshStorageSummary, remotePublish, storage]);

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
    handlePublishShare,
    handleCancelPublish,
    handleStopSharing,
    handleDeleteEverything,
    resetPublishState,
  };
}
