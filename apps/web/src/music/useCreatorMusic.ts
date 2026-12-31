import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MAX_SONGS_PER_MUSEUM,
  MUSIC_DELETE_UNDO_WINDOW_MS,
  createDefaultMusicSettings,
  sanitizeSongArtist,
  sanitizeSongTitle,
  type MuseumMusicLibrary,
  type MuseumMusicSettings,
  type MuseumMusicSettingsPatch,
  type MuseumSong,
} from "@our-museum/shared";
import type { CreatorDraft, CreatorDraftSongRecord } from "../creator/creatorDraft.js";
import { classifyStorageError, type CreatorStorageAdapter } from "../creator/storageAdapter.js";
import { extractSongMetadata } from "./audioMetadata.js";
import {
  fetchUserMuseumMusic,
  purgeMuseumSongApi,
  renameMuseumSongApi,
  reorderMuseumSongsApi,
  restoreMuseumSongApi,
  runServerMusicUploadBatch,
  softDeleteMuseumSongApi,
  updateMuseumMusicSettingsApi,
  type MusicUploadBatchProgress,
  type MusicUploadFailedItem,
} from "./musicApi.js";
import type { PlayableMusicTrack } from "./musicPlayerController.js";

export interface UseCreatorMusicArgs {
  apiBaseUrl: string | null;
  savedMuseumId: string | null;
  initialRemoteMusic?: MuseumMusicLibrary | null;
  draft: CreatorDraft;
  storage: CreatorStorageAdapter;
  applyNonUndoableDraft: (updater: (prev: CreatorDraft) => CreatorDraft) => void;
  panelOpen: boolean;
}

interface PendingDraftDelete {
  kind: "draft";
  song: CreatorDraftSongRecord;
  index: number;
  prevFirstSongId: string | null;
  timer: ReturnType<typeof setTimeout>;
}

interface PendingServerDelete {
  kind: "server";
  museumId: string;
  songId: string;
  timer: ReturnType<typeof setTimeout>;
}

type PendingDelete = PendingDraftDelete | PendingServerDelete;

/**
 * Manages shared music inside the Creator Wizard (Library Mode):
 * - Unsaved new museum (`!savedMuseumId`): persists songs + cover blobs in IndexedDB and metadata
 *   in `CreatorDraft` so closing & reopening the creator keeps them and first save uploads them
 *   under the single publish progress bar.
 * - Saved museum (`savedMuseumId`): persists song CRUD, 3-concurrent batch uploads, 6s delete+undo,
 *   and settings immediately to the server.
 * - Row tap previews audio locally on this device only (stops on second tap or closing panel).
 */
export function useCreatorMusic({
  apiBaseUrl,
  savedMuseumId,
  initialRemoteMusic = null,
  draft,
  storage,
  applyNonUndoableDraft,
  panelOpen,
}: UseCreatorMusicArgs) {
  const isSavedMuseum = Boolean(savedMuseumId && apiBaseUrl);

  const [remoteLibrary, setRemoteLibrary] = useState<MuseumMusicLibrary>(() =>
    initialRemoteMusic ?? {
      songs: [],
      settings: createDefaultMusicSettings(),
      revision: 0,
    },
  );
  const [uploadBatch, setUploadBatch] = useState<MusicUploadBatchProgress | null>(null);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [deletedUndoVisible, setDeletedUndoVisible] = useState(false);
  const [libraryPreviewSongId, setLibraryPreviewSongId] = useState<string | null>(null);
  const [draftCoverUrls, setDraftCoverUrls] = useState<Record<string, string>>({});

  const uploadAbortRef = useRef<AbortController | null>(null);
  const pendingDeleteRef = useRef<PendingDelete | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);
  const draftCoverUrlsRef = useRef<Record<string, string>>({});
  const failedFilesRef = useRef<File[]>([]);

  // Hydrate initialRemoteMusic when editing an existing museum
  useEffect(() => {
    if (initialRemoteMusic) {
      setRemoteLibrary(initialRemoteMusic);
    }
  }, [initialRemoteMusic]);

  // Fetch server music library when savedMuseumId is available
  const refreshRemoteLibrary = useCallback(async () => {
    if (!apiBaseUrl || !savedMuseumId) return;
    const res = await fetchUserMuseumMusic(apiBaseUrl, savedMuseumId);
    if (res.ok) {
      setRemoteLibrary(res.library);
    }
  }, [apiBaseUrl, savedMuseumId]);

  useEffect(() => {
    if (!isSavedMuseum) return;
    void refreshRemoteLibrary();
  }, [isSavedMuseum, refreshRemoteLibrary]);

  // Manage local cover object URLs for draft songs
  const draftSongs = useMemo(
    () => [...(draft.draftSongs ?? [])].sort((a, b) => a.position - b.position),
    [draft.draftSongs],
  );

  useEffect(() => {
    if (isSavedMuseum) return;
    let cancelled = false;
    const activeIds = new Set(draftSongs.filter((s) => s.hasCover).map((s) => s.mediaId));

    // Revoke URLs for removed draft songs
    for (const [mediaId, url] of Object.entries(draftCoverUrlsRef.current)) {
      if (!activeIds.has(mediaId)) {
        URL.revokeObjectURL(url);
        delete draftCoverUrlsRef.current[mediaId];
      }
    }

    const missing = draftSongs.filter((s) => s.hasCover && !draftCoverUrlsRef.current[s.mediaId]);
    if (missing.length === 0) {
      setDraftCoverUrls({ ...draftCoverUrlsRef.current });
      return;
    }

    void Promise.all(
      missing.map(async (song) => {
        const blob = await storage.getMediaBlob(song.mediaId, "audio_cover").catch(() => null);
        if (cancelled || !blob || blob.size === 0) return;
        const url = URL.createObjectURL(blob);
        draftCoverUrlsRef.current[song.mediaId] = url;
      }),
    ).then(() => {
      if (!cancelled) {
        setDraftCoverUrls({ ...draftCoverUrlsRef.current });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [draftSongs, isSavedMuseum, storage]);

  // Revoke all local cover URLs & stop audio on unmount
  const stopLocalPreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      } catch {
        // Ignore
      }
    }
    if (previewBlobUrlRef.current) {
      URL.revokeObjectURL(previewBlobUrlRef.current);
      previewBlobUrlRef.current = null;
    }
    setLibraryPreviewSongId(null);
  }, []);

  useEffect(() => {
    if (!panelOpen) {
      stopLocalPreview();
    }
  }, [panelOpen, stopLocalPreview]);

  const flushPendingDelete = useCallback(() => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setDeletedUndoVisible(false);
    if (pending.kind === "draft") {
      void storage.deleteMediaBlobs(pending.song.mediaId).catch(() => {});
    } else if (apiBaseUrl) {
      void purgeMuseumSongApi(apiBaseUrl, pending.museumId, pending.songId);
    }
  }, [apiBaseUrl, storage]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
      stopLocalPreview();
      flushPendingDelete();
      for (const url of Object.values(draftCoverUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      draftCoverUrlsRef.current = {};
    };
  }, [flushPendingDelete, stopLocalPreview]);

  // Build PlayableMusicTrack list for MusicPanel
  const songs: PlayableMusicTrack[] = useMemo(() => {
    if (isSavedMuseum) {
      return remoteLibrary.songs.map((s: MuseumSong) => ({
        id: s.id,
        title: s.title,
        artist: s.artist,
        durationSec: s.durationSec,
        audioUrl: s.audioUrl,
        coverUrl: s.coverUrl,
      }));
    }
    return draftSongs.map((s) => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      durationSec: s.durationSec,
      audioUrl: "",
      coverUrl: s.hasCover ? (draftCoverUrls[s.mediaId] ?? null) : null,
    }));
  }, [draftCoverUrls, draftSongs, isSavedMuseum, remoteLibrary.songs]);

  const settings: MuseumMusicSettings = useMemo(() => {
    if (isSavedMuseum) return remoteLibrary.settings;
    return draft.musicSettings ?? createDefaultMusicSettings();
  }, [draft.musicSettings, isSavedMuseum, remoteLibrary.settings]);

  // Build playable draft tracks (with blob URLs) when launching Creator 3D Preview of an unsaved museum
  const resolveDraftTracksForPreview = useCallback(async (): Promise<PlayableMusicTrack[]> => {
    if (isSavedMuseum) return songs;
    const out: PlayableMusicTrack[] = [];
    for (const s of draftSongs) {
      const audioBlob = await storage.getMediaBlob(s.mediaId, "audio").catch(() => null);
      if (!audioBlob || audioBlob.size === 0) continue;
      const audioUrl = URL.createObjectURL(audioBlob);
      let coverUrl: string | null = null;
      if (s.hasCover) {
        const coverBlob = await storage.getMediaBlob(s.mediaId, "audio_cover").catch(() => null);
        if (coverBlob && coverBlob.size > 0) {
          coverUrl = URL.createObjectURL(coverBlob);
        }
      }
      out.push({
        id: s.id,
        title: s.title,
        artist: s.artist,
        durationSec: s.durationSec,
        audioUrl,
        coverUrl,
      });
    }
    return out;
  }, [draftSongs, isSavedMuseum, songs, storage]);

  const addFiles = useCallback(
    async (filesInput: FileList | File[]) => {
      const fileList = Array.from(filesInput);
      if (fileList.length === 0) return;

      uploadAbortRef.current?.abort();
      const ac = new AbortController();
      uploadAbortRef.current = ac;
      setDuplicateCount(0);

      if (isSavedMuseum && apiBaseUrl && savedMuseumId) {
        const result = await runServerMusicUploadBatch({
          apiBaseUrl,
          museumId: savedMuseumId,
          files: fileList,
          existingSongs: remoteLibrary.songs,
          onProgress: (prog) => {
            setUploadBatch(prog);
            setDuplicateCount(prog.duplicateCount);
          },
          onSongUploaded: (_song, lib) => {
            setRemoteLibrary(lib);
          },
          signal: ac.signal,
        });
        if (ac.signal.aborted) {
          setUploadBatch(null);
          return;
        }
        failedFilesRef.current = result.failedItems.map((f) => f.file);
        setDuplicateCount(result.duplicateCount);
        if (result.phase === "done") {
          setUploadBatch(null);
        } else {
          setUploadBatch(result);
        }
        return;
      }

      // Draft mode (IndexedDB)
      const seenHashes = new Set(draftSongs.map((s) => s.sha256.toLowerCase()));
      let currentCount = draftSongs.length;
      let dupes = 0;
      const failedItems: MusicUploadFailedItem[] = [];
      const totalBytes = fileList.reduce((sum, f) => sum + f.size, 0);
      let bytesProcessed = 0;
      let addedCount = 0;

      setUploadBatch({
        phase: "uploading",
        uploadedCount: 0,
        totalCount: fileList.length,
        bytesSent: 0,
        totalBytes,
        percent: 0,
        duplicateCount: 0,
        failedItems: [],
      });

      for (const file of fileList) {
        if (ac.signal.aborted) {
          setUploadBatch(null);
          return;
        }
        const extracted = await extractSongMetadata(file);
        if (ac.signal.aborted) {
          setUploadBatch(null);
          return;
        }
        if (!extracted.ok) {
          failedItems.push({
            file,
            fileName: file.name,
            reason: extracted.error === "TOO_LARGE" ? "TOO_LARGE" : "UNSUPPORTED",
          });
          bytesProcessed += file.size;
          continue;
        }
        const hash = extracted.metadata.sha256.toLowerCase();
        if (seenHashes.has(hash)) {
          dupes += 1;
          bytesProcessed += file.size;
          continue;
        }
        if (currentCount >= MAX_SONGS_PER_MUSEUM) {
          failedItems.push({
            file,
            fileName: file.name,
            reason: "LIMIT_REACHED",
          });
          bytesProcessed += file.size;
          continue;
        }

        const songId = `dsng_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const mediaId = `ms_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

        try {
          await storage.putMediaBlob(mediaId, "audio", file);
          let hasCover = false;
          if (extracted.metadata.coverBlob && extracted.metadata.coverBlob.size > 0) {
            await storage.putMediaBlob(mediaId, "audio_cover", extracted.metadata.coverBlob);
            hasCover = true;
          }
          const newRecord: CreatorDraftSongRecord = {
            id: songId,
            mediaId,
            title: extracted.metadata.title,
            artist: extracted.metadata.artist,
            durationSec: extracted.metadata.durationSec,
            sizeBytes: extracted.metadata.sizeBytes,
            mimeType: extracted.metadata.mimeType,
            sha256: extracted.metadata.sha256,
            hasCover,
            position: currentCount,
            createdAt: new Date().toISOString(),
          };
          seenHashes.add(hash);
          currentCount += 1;
          addedCount += 1;
          bytesProcessed += file.size;

          applyNonUndoableDraft((prev) => {
            const existing = [...(prev.draftSongs ?? [])];
            existing.push({ ...newRecord, position: existing.length });
            return {
              ...prev,
              draftSongs: existing,
              updatedAt: new Date().toISOString(),
            };
          });
        } catch (err) {
          const classified = classifyStorageError(err, "WRITE_FAILED");
          failedItems.push({
            file,
            fileName: file.name,
            reason: classified.code === "QUOTA_EXCEEDED" ? "STORAGE_FULL" : "GENERIC",
          });
          bytesProcessed += file.size;
        }

        const pct = totalBytes > 0 ? Math.min(99, Math.round((bytesProcessed / totalBytes) * 100)) : 100;
        setUploadBatch({
          phase: "uploading",
          uploadedCount: addedCount,
          totalCount: Math.max(1, fileList.length - dupes),
          bytesSent: bytesProcessed,
          totalBytes,
          percent: pct,
          duplicateCount: dupes,
          failedItems: [...failedItems],
        });
      }

      setDuplicateCount(dupes);
      failedFilesRef.current = failedItems.map((f) => f.file);
      if (failedItems.length > 0) {
        setUploadBatch({
          phase: "partial_failure",
          uploadedCount: addedCount,
          totalCount: addedCount + failedItems.length,
          bytesSent: totalBytes,
          totalBytes,
          percent: 100,
          duplicateCount: dupes,
          failedItems,
        });
      } else {
        setUploadBatch(null);
      }
    },
    [apiBaseUrl, applyNonUndoableDraft, draftSongs, isSavedMuseum, remoteLibrary.songs, savedMuseumId, storage],
  );

  const cancelUpload = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadBatch(null);
  }, []);

  const retryFailedUploads = useCallback(() => {
    const retryFiles = failedFilesRef.current;
    if (retryFiles.length === 0) return;
    failedFilesRef.current = [];
    void addFiles(retryFiles);
  }, [addFiles]);

  const tapSong = useCallback(
    async (songId: string) => {
      if (libraryPreviewSongId === songId) {
        stopLocalPreview();
        return;
      }
      stopLocalPreview();

      let src: string | null = null;
      let isObjectUrl = false;
      if (isSavedMuseum) {
        const found = remoteLibrary.songs.find((s) => s.id === songId);
        if (!found) return;
        src = found.audioUrl;
      } else {
        const found = draftSongs.find((s) => s.id === songId);
        if (!found) return;
        const blob = await storage.getMediaBlob(found.mediaId, "audio").catch(() => null);
        if (!blob || blob.size === 0) return;
        src = URL.createObjectURL(blob);
        isObjectUrl = true;
      }

      if (typeof document === "undefined") return;
      let audio = previewAudioRef.current;
      if (!audio) {
        audio = document.createElement("audio");
        audio.preload = "auto";
        audio.crossOrigin = "use-credentials";
        audio.addEventListener("ended", () => {
          setLibraryPreviewSongId(null);
        });
        audio.addEventListener("error", () => {
          setLibraryPreviewSongId(null);
        });
        previewAudioRef.current = audio;
      }
      if (isObjectUrl) {
        previewBlobUrlRef.current = src;
      }
      audio.src = src;
      setLibraryPreviewSongId(songId);
      try {
        await audio.play();
      } catch {
        // Autoplay or decode failure — stop indicator cleanly
        setLibraryPreviewSongId(null);
      }
    },
    [draftSongs, isSavedMuseum, libraryPreviewSongId, remoteLibrary.songs, stopLocalPreview, storage],
  );

  const renameSong = useCallback(
    async (songId: string, titleRaw: string, artistRaw: string) => {
      const title = sanitizeSongTitle(titleRaw, "Untitled");
      const artist = sanitizeSongArtist(artistRaw);
      if (isSavedMuseum && apiBaseUrl && savedMuseumId) {
        setRemoteLibrary((prev) => ({
          ...prev,
          songs: prev.songs.map((s) => (s.id === songId ? { ...s, title, artist } : s)),
        }));
        const res = await renameMuseumSongApi(apiBaseUrl, savedMuseumId, songId, title, artist);
        if (res.ok) setRemoteLibrary(res.library);
        return;
      }
      applyNonUndoableDraft((prev) => ({
        ...prev,
        draftSongs: (prev.draftSongs ?? []).map((s) =>
          s.id === songId ? { ...s, title, artist } : s,
        ),
        updatedAt: new Date().toISOString(),
      }));
    },
    [apiBaseUrl, applyNonUndoableDraft, isSavedMuseum, savedMuseumId],
  );

  const reorderSongs = useCallback(
    async (orderedIds: string[]) => {
      if (isSavedMuseum && apiBaseUrl && savedMuseumId) {
        const byId = new Map(remoteLibrary.songs.map((s) => [s.id, s]));
        const optimistic = orderedIds
          .map((id, idx) => {
            const s = byId.get(id);
            return s ? { ...s, position: idx } : null;
          })
          .filter((s): s is MuseumSong => s !== null);
        if (optimistic.length === remoteLibrary.songs.length) {
          setRemoteLibrary((prev) => ({ ...prev, songs: optimistic }));
        }
        const res = await reorderMuseumSongsApi(apiBaseUrl, savedMuseumId, orderedIds);
        if (res.ok) setRemoteLibrary(res.library);
        return;
      }
      applyNonUndoableDraft((prev) => {
        const current = prev.draftSongs ?? [];
        const byId = new Map(current.map((s) => [s.id, s]));
        const reordered = orderedIds
          .map((id, idx) => {
            const s = byId.get(id);
            return s ? { ...s, position: idx } : null;
          })
          .filter((s): s is CreatorDraftSongRecord => s !== null);
        if (reordered.length !== current.length) return prev;
        return {
          ...prev,
          draftSongs: reordered,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [apiBaseUrl, applyNonUndoableDraft, isSavedMuseum, remoteLibrary.songs, savedMuseumId],
  );

  const deleteSong = useCallback(
    async (songId: string) => {
      if (libraryPreviewSongId === songId) {
        stopLocalPreview();
      }
      // Finalize any prior pending 6s delete before starting a new one
      flushPendingDelete();

      if (isSavedMuseum && apiBaseUrl && savedMuseumId) {
        setRemoteLibrary((prev) => ({
          ...prev,
          songs: prev.songs.filter((s) => s.id !== songId),
          settings:
            prev.settings.firstSongId === songId
              ? { ...prev.settings, firstSongId: null }
              : prev.settings,
        }));
        const res = await softDeleteMuseumSongApi(apiBaseUrl, savedMuseumId, songId);
        if (res.ok) {
          setRemoteLibrary(res.library);
        }
        setDeletedUndoVisible(true);
        const timer = setTimeout(() => {
          pendingDeleteRef.current = null;
          setDeletedUndoVisible(false);
          void purgeMuseumSongApi(apiBaseUrl, savedMuseumId, songId);
        }, MUSIC_DELETE_UNDO_WINDOW_MS);
        pendingDeleteRef.current = {
          kind: "server",
          museumId: savedMuseumId,
          songId,
          timer,
        };
        return;
      }

      const idx = draftSongs.findIndex((s) => s.id === songId);
      if (idx < 0) return;
      const target = draftSongs[idx]!;
      const prevFirstSongId = draft.musicSettings?.firstSongId ?? null;

      applyNonUndoableDraft((prev) => {
        const nextSongs = (prev.draftSongs ?? [])
          .filter((s) => s.id !== songId)
          .map((s, i) => ({ ...s, position: i }));
        const prevSettings = prev.musicSettings ?? createDefaultMusicSettings();
        const nextSettings =
          prevSettings.firstSongId === songId
            ? { ...prevSettings, firstSongId: null }
            : prevSettings;
        return {
          ...prev,
          draftSongs: nextSongs,
          musicSettings: nextSettings,
          updatedAt: new Date().toISOString(),
        };
      });

      setDeletedUndoVisible(true);
      const timer = setTimeout(() => {
        pendingDeleteRef.current = null;
        setDeletedUndoVisible(false);
        void storage.deleteMediaBlobs(target.mediaId).catch(() => {});
      }, MUSIC_DELETE_UNDO_WINDOW_MS);

      pendingDeleteRef.current = {
        kind: "draft",
        song: target,
        index: idx,
        prevFirstSongId,
        timer,
      };
    },
    [
      apiBaseUrl,
      applyNonUndoableDraft,
      draft.musicSettings?.firstSongId,
      draftSongs,
      flushPendingDelete,
      isSavedMuseum,
      libraryPreviewSongId,
      savedMuseumId,
      stopLocalPreview,
      storage,
    ],
  );

  const undoDelete = useCallback(async () => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setDeletedUndoVisible(false);

    if (pending.kind === "server" && apiBaseUrl) {
      const res = await restoreMuseumSongApi(apiBaseUrl, pending.museumId, pending.songId);
      if (res.ok) {
        setRemoteLibrary(res.library);
      }
      return;
    }

    if (pending.kind === "draft") {
      applyNonUndoableDraft((prev) => {
        const existing = [...(prev.draftSongs ?? [])];
        const insertAt = Math.min(pending.index, existing.length);
        existing.splice(insertAt, 0, pending.song);
        const normalized = existing.map((s, i) => ({ ...s, position: i }));
        const prevSettings = prev.musicSettings ?? createDefaultMusicSettings();
        return {
          ...prev,
          draftSongs: normalized,
          musicSettings:
            pending.prevFirstSongId === pending.song.id
              ? { ...prevSettings, firstSongId: pending.song.id }
              : prevSettings,
          updatedAt: new Date().toISOString(),
        };
      });
    }
  }, [apiBaseUrl, applyNonUndoableDraft]);

  const updateSettings = useCallback(
    async (patch: MuseumMusicSettingsPatch) => {
      if (isSavedMuseum && apiBaseUrl && savedMuseumId) {
        setRemoteLibrary((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...patch },
        }));
        const res = await updateMuseumMusicSettingsApi(apiBaseUrl, savedMuseumId, patch);
        if (res.ok) setRemoteLibrary(res.library);
        return;
      }
      applyNonUndoableDraft((prev) => {
        const cur = prev.musicSettings ?? createDefaultMusicSettings();
        return {
          ...prev,
          musicSettings: { ...cur, ...patch },
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [apiBaseUrl, applyNonUndoableDraft, isSavedMuseum, savedMuseumId],
  );

  /**
   * Called after a brand-new museum publishes its draft songs to the server so we clean up
   * local draft song blobs and switch cleanly to the server-backed music library.
   */
  const clearUploadedDraftSongs = useCallback(
    async (publishedMuseumId: string) => {
      const toDelete = (draft.draftSongs ?? []).map((s) => s.mediaId);
      applyNonUndoableDraft((prev) => ({
        ...prev,
        draftSongs: [],
        updatedAt: new Date().toISOString(),
      }));
      await Promise.all(toDelete.map((id) => storage.deleteMediaBlobs(id).catch(() => {})));
      if (apiBaseUrl) {
        const res = await fetchUserMuseumMusic(apiBaseUrl, publishedMuseumId);
        if (res.ok) {
          setRemoteLibrary(res.library);
        }
      }
    },
    [apiBaseUrl, applyNonUndoableDraft, draft.draftSongs, storage],
  );

  return {
    songs,
    settings,
    songCount: songs.length,
    libraryPreviewSongId,
    uploadBatch,
    duplicateCount,
    deletedUndoVisible,
    addFiles,
    cancelUpload,
    retryFailedUploads,
    tapSong,
    renameSong,
    reorderSongs,
    deleteSong,
    undoDelete,
    updateSettings,
    stopLocalPreview,
    resolveDraftTracksForPreview,
    clearUploadedDraftSongs,
    refreshRemoteLibrary,
  };
}
