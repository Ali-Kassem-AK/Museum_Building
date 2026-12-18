import type { CreatorDraft, CreatorVoiceNoteRecord } from "./creatorDraft.js";
import {
  classifyStorageError,
  type CreatorStorageAdapter,
  type StorageErrorCode,
  type StoragePersistenceMode,
} from "./storageAdapter.js";
import type { UploadSessionCoordinator } from "./uploadPipeline.js";
import type { RecordedVoiceResult } from "./voiceRecorder.js";

/**
 * Transactional persistence helpers for voice-note saving and pre-3D-preview draft saving.
 * Never produces unhandled rejections and never attaches voice-note metadata before its Blob
 * is durably stored in the active CreatorStorageAdapter.
 */

export type VoiceSaveOutcome =
  | {
      ok: true;
      note: CreatorVoiceNoteRecord;
      persistenceMode: StoragePersistenceMode;
    }
  | {
      ok: false;
      reason: "obsolete" | "storage_error";
      errorCode?: StorageErrorCode;
    };

export async function saveVoiceNoteTransactional(params: {
  artworkId: string;
  recording: RecordedVoiceResult;
  storage: CreatorStorageAdapter;
  coordinator: UploadSessionCoordinator;
  createIds?: () => { noteId: string; voiceMediaId: string };
}): Promise<VoiceSaveOutcome> {
  const { artworkId, recording, storage, coordinator } = params;
  const sessionGen = coordinator.currentGeneration;
  const ids = params.createIds
    ? params.createIds()
    : {
        noteId: `vn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        voiceMediaId: `vm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      };

  try {
    await storage.putMediaBlob(ids.voiceMediaId, "voice", recording.blob);
  } catch (err) {
    const classified = classifyStorageError(err, "WRITE_FAILED");
    return {
      ok: false,
      reason: "storage_error",
      errorCode: classified.code,
    };
  }

  // If Start Fresh advanced the session while the voice Blob was writing, clean up immediately!
  if (!coordinator.isGenerationActive(sessionGen)) {
    try {
      await storage.deleteMediaBlobs(ids.voiceMediaId);
    } catch {
      // Ignore best-effort cleanup errors
    }
    return { ok: false, reason: "obsolete" };
  }

  return {
    ok: true,
    persistenceMode: storage.persistenceMode,
    note: {
      id: ids.noteId,
      artworkId,
      mediaId: ids.voiceMediaId,
      durationSec: recording.durationSec,
      mimeType: recording.mimeType,
      createdAt: new Date().toISOString(),
    },
  };
}

export type PreviewSaveOutcome =
  | { ok: true; persistenceMode: StoragePersistenceMode }
  | { ok: false; errorCode: StorageErrorCode };

export async function saveDraftBeforePreview(
  storage: CreatorStorageAdapter,
  draftId: string,
  draft: CreatorDraft,
): Promise<PreviewSaveOutcome> {
  try {
    await storage.saveDraft(draftId, draft);
    return { ok: true, persistenceMode: storage.persistenceMode };
  } catch (err) {
    const classified = classifyStorageError(err, "WRITE_FAILED");
    return { ok: false, errorCode: classified.code };
  }
}
