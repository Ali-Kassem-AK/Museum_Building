import { useCallback, useEffect, useRef, useState } from "react";
import type { CreatorArtworkRecord, CreatorDraft } from "../creatorDraft.js";
import type { CreatorDraftController, DraftControllerState } from "../draftController.js";
import { computeFileFingerprint, processMediaFile } from "../mediaProcessor.js";
import type { CreatorStorageAdapter, StorageErrorCode } from "../storageAdapter.js";
import { getThemePackById } from "../themeCatalog.js";
import {
  UploadSessionCoordinator,
  executeUploadJob,
  type UploadCommitOutcome,
} from "../uploadPipeline.js";
import type { UploadQueueItem } from "../components/StepUpload.js";

/**
 * Section 2A.6 (R-067): At most 3 parallel uploads on coarse pointer or
 * constrained networks (saveData / 2g / 3g); cap at 3 globally for steady memory.
 */
function resolveUploadConcurrency(): number {
  if (typeof window === "undefined") return 3;
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const conn = nav.connection;
  const constrained =
    Boolean(conn?.saveData) ||
    conn?.effectiveType === "slow-2g" ||
    conn?.effectiveType === "2g" ||
    conn?.effectiveType === "3g";
  if (constrained) return 2;
  return 3;
}

export interface UseCreatorUploadsArgs {
  storage: CreatorStorageAdapter;
  getController: () => CreatorDraftController;
  onCommitted: (state: DraftControllerState, draft: CreatorDraft) => void;
  onSyncPersistence: (onSuccess?: boolean) => void;
  onStorageError: (code: StorageErrorCode) => void;
}

export function useCreatorUploads({
  storage,
  getController,
  onCommitted,
  onSyncPersistence,
  onStorageError,
}: UseCreatorUploadsArgs) {
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [duplicateSkippedCount, setDuplicateSkippedCount] = useState(0);
  const uploadSessionRef = useRef<UploadSessionCoordinator>(new UploadSessionCoordinator());

  useEffect(() => {
    const coordinator = uploadSessionRef.current;
    return () => {
      coordinator.advanceSession();
    };
  }, []);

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
            onCommitted(res.state, res.state.draft);
          }
          return res.outcome;
        },
      });

      if (!coordinator.isGenerationActive(sessionAtStart)) {
        return;
      }

      if (outcome.status === "committed") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
        onSyncPersistence(true);
      } else if (outcome.status === "cancelled") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
      } else if (outcome.status === "duplicate") {
        setUploadQueue((prev) => prev.filter((q) => q.queueId !== item.queueId));
        setDuplicateSkippedCount((c) => c + 1);
      } else {
        if (outcome.isStorageError) {
          onStorageError(outcome.code as StorageErrorCode);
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
    [getController, onCommitted, onStorageError, onSyncPersistence, storage],
  );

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

      const concurrency = resolveUploadConcurrency();
      const workers = Array.from(
        { length: Math.min(concurrency, toProcess.length) },
        () => runWorker(),
      );
      void Promise.all(workers);
    },
    [getController, processQueuedItem],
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

  const handleRemoveQueueItem = useCallback((queueId: string) => {
    uploadSessionRef.current.abortOne(queueId);
    setUploadQueue((prev) => prev.filter((q) => q.queueId !== queueId));
  }, []);

  const resetUploadSession = useCallback(() => {
    uploadSessionRef.current.advanceSession();
    setUploadQueue([]);
    setDuplicateSkippedCount(0);
  }, []);

  return {
    uploadQueue,
    duplicateSkippedCount,
    uploadSessionRef,
    handleAddFiles,
    handleCancelQueueItem,
    handleRetryQueueItem,
    handleRemoveQueueItem,
    resetUploadSession,
  };
}
