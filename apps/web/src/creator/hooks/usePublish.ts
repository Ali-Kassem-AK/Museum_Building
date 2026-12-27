import { useCallback, useEffect, useState } from "react";
import type { MuseumLayout } from "@our-museum/shared";
import { playFeedbackSound, triggerHaptic } from "../../lib/feedback.js";
import {
  MuseumApiError,
  deleteRemoteMuseumEverything,
  publishCreatorMuseum,
  stopSharingRemoteMuseum,
  wakeBackendWithBackoff,
  type RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import { reconcileArtworksWithLayout } from "../arrangeEngine.js";
import { reconcileWallTextsWithLayout, type CreatorDraft } from "../creatorDraft.js";
import type { CreatorStorageAdapter } from "../storageAdapter.js";
import type { PublishPhaseState } from "../components/StepPreview.js";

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

  useEffect(() => {
    if (hydratedRemotePublish) {
      setRemotePublish((prev) => prev ?? hydratedRemotePublish);
    }
  }, [hydratedRemotePublish]);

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

      setPublishState({ status: "waking" });
      const awake = await wakeBackendWithBackoff(apiBaseUrl, { maxAttempts: 4 });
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
          onProgress: (done, total) => {
            setPublishState({ status: "publishing", done, total });
          },
          onRecoverySaved: (partial) => {
            setRemotePublish(partial);
          },
        });
        setRemotePublish(record);
        setPublishCount((c) => c + 1);
        setPublishState({ status: "idle" });
        playFeedbackSound("published");
        triggerHaptic("success");
      } catch (err) {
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
          if (err.code === "MUSEUM_QUOTA_EXCEEDED") {
            setPublishState({ status: "error", messageKey: "share.errQuotaExceeded" });
            return;
          }
        }
        setPublishState({ status: "error", messageKey: "share.errGeneric" });
      }
    },
    [activeLayout, apiBaseUrl, getLatestDraft, locale, remotePublish, storage],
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

  const resetPublishState = useCallback(() => {
    setRemotePublish(null);
    setPublishState({ status: "idle" });
  }, []);

  return {
    remotePublish,
    setRemotePublish,
    publishState,
    publishCount,
    handlePublishShare,
    handleStopSharing,
    handleDeleteEverything,
    resetPublishState,
  };
}
