import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  MUSIC_DELETE_UNDO_WINDOW_MS,
  createDefaultMusicSettings,
  sanitizeSongArtist,
  sanitizeSongTitle,
  type Locale,
  type MuseumMusicLibrary,
  type MuseumMusicSettings,
  type MuseumMusicSettingsPatch,
  type MuseumSong,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { CreatorDraftSongRecord } from "../creator/creatorDraft.js";
import { getCreatorStorage } from "../creator/storageAdapter.js";
import type { MuseumMultiplayerClient } from "../multiplayer/realtimeClient.js";
import {
  fetchShareMuseumMusic,
  fetchUserMuseumMusic,
  purgeMuseumSongApi,
  renameMuseumSongApi,
  renewShareMediaCookieApi,
  reorderMuseumSongsApi,
  restoreMuseumSongApi,
  runServerMusicUploadBatch,
  softDeleteMuseumSongApi,
  updateMuseumMusicSettingsApi,
  type MusicUploadBatchProgress,
} from "./musicApi.js";
import {
  MuseumMusicPlayerController,
  type MusicPlayerSnapshot,
  type PlayableMusicTrack,
} from "./musicPlayerController.js";

const SHARE_COOKIE_RENEW_INTERVAL_MS = 45 * 60 * 1000; // 45 min (< 1 hour cookie Max-Age)

export interface UseViewerMusicArgs {
  locale: Locale;
  apiBaseUrl: string | null;
  museumId?: string;
  shareToken?: string;
  isOwner: boolean;
  initialLibrary?: MuseumMusicLibrary | null;
  draftMusic?: {
    songs: readonly CreatorDraftSongRecord[];
    settings: MuseumMusicSettings;
  } | null;
  mpClientRef: MutableRefObject<MuseumMultiplayerClient | null>;
  mpConnected: boolean;
  /** True only while MusicPanel is open — suppresses 2-4 Hz WalkDemo React re-renders while walking! */
  panelOpen?: boolean;
  onAudiblePlayingChange: (playing: boolean) => void;
}

interface PendingViewerDelete {
  museumId: string;
  songId: string;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Manages Shared Music inside the 3D Museum Viewer (Player Mode):
 * - Coordinates plain `<audio>` playback + Media Session API via `MuseumMusicPlayerController`.
 * - Bridges server-authoritative `musicState` and `music_library_changed` events from `MuseumMultiplayerClient`.
 * - Renews the 1-hour HttpOnly `om_share_media` cookie every 45 min for active share-link visits.
 * - Supports full owner library CRUD (upload batch, rename, reorder, 6s delete+undo, settings)
 *   directly from the player panel when `isOwner && museumId`.
 * - Works offline / solo AND in unsaved Creator 3D Preview (`draftTracks`).
 */
export function useViewerMusic({
  locale,
  apiBaseUrl,
  museumId,
  shareToken,
  isOwner,
  initialLibrary = null,
  draftMusic = null,
  mpClientRef,
  mpConnected,
  panelOpen = false,
  onAudiblePlayingChange,
}: UseViewerMusicArgs) {
  const [library, setLibrary] = useState<MuseumMusicLibrary>(() =>
    initialLibrary ?? {
      songs: [],
      settings: draftMusic?.settings ?? createDefaultMusicSettings(),
      revision: 0,
    },
  );
  const [resolvedDraftTracks, setResolvedDraftTracks] = useState<PlayableMusicTrack[]>([]);
  const [uploadBatch, setUploadBatch] = useState<MusicUploadBatchProgress | null>(null);
  const [duplicateCount, setDuplicateCount] = useState(0);
  const [deletedUndoVisible, setDeletedUndoVisible] = useState(false);

  const uploadAbortRef = useRef<AbortController | null>(null);
  const pendingDeleteRef = useRef<PendingViewerDelete | null>(null);
  const failedFilesRef = useRef<File[]>([]);
  const lastCookieRenewAtRef = useRef<number>(Date.now());
  const onAudibleRef = useRef(onAudiblePlayingChange);
  onAudibleRef.current = onAudiblePlayingChange;

  useEffect(() => {
    if (initialLibrary) {
      setLibrary(initialLibrary);
    }
  }, [initialLibrary]);

  // Resolve local IndexedDB draft song blob URLs cleanly when previewing an unsaved museum
  useEffect(() => {
    if (museumId || !draftMusic || draftMusic.songs.length === 0) {
      setResolvedDraftTracks([]);
      return;
    }
    let cancelled = false;
    const ownedUrls: string[] = [];
    const storage = getCreatorStorage();

    void Promise.all(
      draftMusic.songs.map(async (s): Promise<PlayableMusicTrack | null> => {
        const audioBlob = await storage.getMediaBlob(s.mediaId, "audio").catch(() => null);
        if (!audioBlob || audioBlob.size === 0) return null;
        const audioUrl = URL.createObjectURL(audioBlob);
        ownedUrls.push(audioUrl);
        let coverUrl: string | null = null;
        if (s.hasCover) {
          const coverBlob = await storage.getMediaBlob(s.mediaId, "audio_cover").catch(() => null);
          if (coverBlob && coverBlob.size > 0) {
            coverUrl = URL.createObjectURL(coverBlob);
            ownedUrls.push(coverUrl);
          }
        }
        return {
          id: s.id,
          title: s.title,
          artist: s.artist,
          durationSec: s.durationSec,
          audioUrl,
          coverUrl,
        };
      }),
    ).then((list) => {
      if (cancelled) {
        for (const u of ownedUrls) URL.revokeObjectURL(u);
        return;
      }
      setResolvedDraftTracks(list.filter((tr): tr is PlayableMusicTrack => tr !== null));
    });

    return () => {
      cancelled = true;
      for (const u of ownedUrls) URL.revokeObjectURL(u);
    };
  }, [draftMusic, museumId]);

  const tracks: PlayableMusicTrack[] = useMemo(() => {
    if (resolvedDraftTracks.length > 0 && !museumId) {
      return resolvedDraftTracks;
    }
    return library.songs.map((s: MuseumSong) => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      durationSec: s.durationSec,
      audioUrl: s.audioUrl,
      coverUrl: s.coverUrl,
    }));
  }, [library.songs, museumId, resolvedDraftTracks]);

  const settings = useMemo(() => {
    if (!museumId && draftMusic?.settings) {
      return draftMusic.settings;
    }
    return library.settings;
  }, [draftMusic?.settings, library.settings, museumId]);

  const controllerRef = useRef<MuseumMusicPlayerController | null>(null);
  const setSnapshotRef = useRef<((snap: MusicPlayerSnapshot) => void) | null>(null);

  const initController = () =>
    new MuseumMusicPlayerController(
      {
        isOwner,
        initialTracks: tracks,
        initialSettings: settings,
        unknownArtistLabel: t(locale, "music.unknownArtist"),
      },
      {
        sendRoomAction: (payload) => mpClientRef.current?.sendMusicAction(payload) ?? false,
        getServerTimeOffsetMs: () => mpClientRef.current?.getServerTimeOffsetMs() ?? 0,
        isRoomConnected: () => mpClientRef.current?.getLiveState().status === "connected",
      },
      (nextSnap) => setSnapshotRef.current?.(nextSnap),
      (playing) => onAudibleRef.current(playing),
    );

  if (!controllerRef.current) {
    controllerRef.current = initController();
  }
  const [snapshot, setSnapshot] = useState<MusicPlayerSnapshot>(() =>
    controllerRef.current!.getSnapshot(),
  );
  setSnapshotRef.current = setSnapshot;

  // Keep controller's localized "Unknown artist" label synchronized
  useEffect(() => {
    controllerRef.current?.setUnknownArtistLabel(t(locale, "music.unknownArtist"));
  }, [locale]);

  // Only emit 2-4 Hz audio progress ticks to React while the Music Panel is actually open!
  useEffect(() => {
    controllerRef.current?.setProgressEmitEnabled(panelOpen);
  }, [panelOpen]);

  // Keep controller synchronized when tracks or settings update
  useEffect(() => {
    controllerRef.current?.updateLibrary(tracks, settings);
  }, [tracks, settings]);

  // Re-fetch library helper (for `music_library_changed` and reconnects)
  const refreshLibrary = useCallback(async () => {
    if (!apiBaseUrl) return;
    if (shareToken) {
      const res = await fetchShareMuseumMusic(apiBaseUrl, shareToken);
      if (res.ok) {
        setLibrary(res.library);
      }
      return;
    }
    if (museumId) {
      const res = await fetchUserMuseumMusic(apiBaseUrl, museumId);
      if (res.ok) {
        setLibrary(res.library);
      }
    }
  }, [apiBaseUrl, museumId, shareToken]);

  // Fetch initial server library if museumId or shareToken exists and initialLibrary wasn't passed
  useEffect(() => {
    if (initialLibrary || !apiBaseUrl) return;
    if (!museumId && !shareToken) return;
    void refreshLibrary();
  }, [apiBaseUrl, initialLibrary, museumId, refreshLibrary, shareToken]);

  // Renew share-link HttpOnly media cookie every 45 min while the visit is active
  useEffect(() => {
    if (!shareToken || !apiBaseUrl) return;
    let cancelled = false;
    const renew = () => {
      if (cancelled) return;
      lastCookieRenewAtRef.current = Date.now();
      void renewShareMediaCookieApi(apiBaseUrl, shareToken);
    };
    const timer = window.setInterval(renew, SHARE_COOKIE_RENEW_INTERVAL_MS);
    const onVis = () => {
      if (!document.hidden && Date.now() - lastCookieRenewAtRef.current > 40 * 60 * 1000) {
        renew();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [apiBaseUrl, shareToken]);

  // Expose live callbacks to feed realtime client events directly into controller
  const handleRemoteMusicState = useCallback(
    (roomState: import("@our-museum/shared").MusicRoomState) => {
      controllerRef.current?.applyServerRoomState(roomState);
    },
    [],
  );

  const handleRemoteMusicLibraryChanged = useCallback(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  // Sync any musicState already present when realtime client connects
  useEffect(() => {
    if (!mpConnected) return;
    const live = mpClientRef.current?.getLiveState();
    if (live?.musicState) {
      controllerRef.current?.applyServerRoomState(live.musicState);
    }
  }, [mpClientRef, mpConnected]);

  // Cleanup controller, timers & pending purge on unmount (and re-init cleanly under StrictMode)
  useEffect(() => {
    if (!controllerRef.current) {
      const ctrl = initController();
      controllerRef.current = ctrl;
      setSnapshot(ctrl.getSnapshot());
    }
    return () => {
      uploadAbortRef.current?.abort();
      const pending = pendingDeleteRef.current;
      if (pending) {
        clearTimeout(pending.timer);
        pendingDeleteRef.current = null;
        if (apiBaseUrl) {
          void purgeMuseumSongApi(apiBaseUrl, pending.museumId, pending.songId);
        }
      }
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBaseUrl]);

  // ── Player Controls ──────────────────────────────────────────────────────
  const joinMusic = useCallback(() => controllerRef.current?.joinMusic(), []);
  const declineJoin = useCallback(() => controllerRef.current?.declineJoin(), []);
  const rejoinMusic = useCallback(() => controllerRef.current?.rejoinMusic(), []);
  const pauseForMe = useCallback(() => controllerRef.current?.pauseForMe(), []);
  const togglePlayPause = useCallback(() => controllerRef.current?.togglePlayPause(), []);
  const previous = useCallback(() => controllerRef.current?.skipPrevious(), []);
  const next = useCallback(() => controllerRef.current?.skipNext(), []);
  const seek = useCallback((sec: number) => controllerRef.current?.seekTo(sec), []);
  const tapSong = useCallback((songId: string) => controllerRef.current?.selectSong(songId), []);
  const playNext = useCallback((songId: string) => controllerRef.current?.playNext(songId), []);
  const toggleShuffle = useCallback(() => controllerRef.current?.toggleShuffle(), []);
  const cycleRepeat = useCallback(() => controllerRef.current?.cycleRepeat(), []);
  const setVolume = useCallback((pct: number) => controllerRef.current?.setVolume(pct), []);
  const toggleMute = useCallback(() => controllerRef.current?.toggleMute(), []);
  const clearNowPlayingNotice = useCallback(
    () => controllerRef.current?.dismissNowPlayingNotice(),
    [],
  );
  const clearHeadphonesNotice = useCallback(
    () => controllerRef.current?.dismissHeadphonesNotice(),
    [],
  );
  const setVoiceChatState = useCallback(
    (connected: boolean, anyoneSpeaking: boolean) =>
      controllerRef.current?.setVoiceChatState({ connected, anyoneSpeaking }),
    [],
  );
  const setMediaInterruption = useCallback(
    (kind: "video" | "voiceNote", active: boolean) =>
      controllerRef.current?.setMediaInterruption(kind, active),
    [],
  );

  // ── Owner Live Library CRUD Inside Viewer ────────────────────────────────
  const flushPendingDelete = useCallback(() => {
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setDeletedUndoVisible(false);
    if (apiBaseUrl) {
      void purgeMuseumSongApi(apiBaseUrl, pending.museumId, pending.songId);
    }
  }, [apiBaseUrl]);

  const addFiles = useCallback(
    async (filesInput: FileList | File[]) => {
      if (!isOwner || !apiBaseUrl || !museumId) return;
      const files = Array.from(filesInput);
      if (files.length === 0) return;

      uploadAbortRef.current?.abort();
      const ac = new AbortController();
      uploadAbortRef.current = ac;
      setDuplicateCount(0);

      const res = await runServerMusicUploadBatch({
        apiBaseUrl,
        museumId,
        files,
        existingSongs: library.songs,
        onProgress: (prog) => {
          setUploadBatch(prog);
          setDuplicateCount(prog.duplicateCount);
        },
        onSongUploaded: (_song, lib) => {
          setLibrary(lib);
        },
        signal: ac.signal,
      });
      if (ac.signal.aborted) {
        setUploadBatch(null);
        return;
      }
      failedFilesRef.current = res.failedItems.map((f) => f.file);
      setDuplicateCount(res.duplicateCount);
      if (res.phase === "done") {
        setUploadBatch(null);
      } else {
        setUploadBatch(res);
      }
    },
    [apiBaseUrl, isOwner, library.songs, museumId],
  );

  const cancelUpload = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadBatch(null);
  }, []);

  const retryFailedUploads = useCallback(() => {
    const retry = failedFilesRef.current;
    if (retry.length === 0) return;
    failedFilesRef.current = [];
    void addFiles(retry);
  }, [addFiles]);

  const renameSong = useCallback(
    async (songId: string, titleRaw: string, artistRaw: string) => {
      if (!isOwner || !apiBaseUrl || !museumId) return;
      const title = sanitizeSongTitle(titleRaw, "Untitled");
      const artist = sanitizeSongArtist(artistRaw);
      setLibrary((prev) => ({
        ...prev,
        songs: prev.songs.map((s) => (s.id === songId ? { ...s, title, artist } : s)),
      }));
      const res = await renameMuseumSongApi(apiBaseUrl, museumId, songId, title, artist);
      if (res.ok) setLibrary(res.library);
    },
    [apiBaseUrl, isOwner, museumId],
  );

  const reorderSongs = useCallback(
    async (orderedIds: string[]) => {
      if (!isOwner || !apiBaseUrl || !museumId) return;
      const byId = new Map(library.songs.map((s) => [s.id, s]));
      const optimistic = orderedIds
        .map((id, idx) => {
          const s = byId.get(id);
          return s ? { ...s, position: idx } : null;
        })
        .filter((s): s is MuseumSong => s !== null);
      if (optimistic.length === library.songs.length) {
        setLibrary((prev) => ({ ...prev, songs: optimistic }));
      }
      const res = await reorderMuseumSongsApi(apiBaseUrl, museumId, orderedIds);
      if (res.ok) setLibrary(res.library);
    },
    [apiBaseUrl, isOwner, library.songs, museumId],
  );

  const deleteSong = useCallback(
    async (songId: string) => {
      if (!isOwner || !apiBaseUrl || !museumId) return;
      flushPendingDelete();
      setLibrary((prev) => ({
        ...prev,
        songs: prev.songs.filter((s) => s.id !== songId),
        settings:
          prev.settings.firstSongId === songId
            ? { ...prev.settings, firstSongId: null }
            : prev.settings,
      }));
      const res = await softDeleteMuseumSongApi(apiBaseUrl, museumId, songId);
      if (res.ok) setLibrary(res.library);
      setDeletedUndoVisible(true);
      const timer = setTimeout(() => {
        pendingDeleteRef.current = null;
        setDeletedUndoVisible(false);
        void purgeMuseumSongApi(apiBaseUrl, museumId, songId);
      }, MUSIC_DELETE_UNDO_WINDOW_MS);
      pendingDeleteRef.current = { museumId, songId, timer };
    },
    [apiBaseUrl, flushPendingDelete, isOwner, museumId],
  );

  const undoDelete = useCallback(async () => {
    const pending = pendingDeleteRef.current;
    if (!pending || !apiBaseUrl) return;
    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setDeletedUndoVisible(false);
    const res = await restoreMuseumSongApi(apiBaseUrl, pending.museumId, pending.songId);
    if (res.ok) setLibrary(res.library);
  }, [apiBaseUrl]);

  const updateSettings = useCallback(
    async (patch: MuseumMusicSettingsPatch) => {
      if (!isOwner || !apiBaseUrl || !museumId) return;
      setLibrary((prev) => ({
        ...prev,
        settings: { ...prev.settings, ...patch },
      }));
      const res = await updateMuseumMusicSettingsApi(apiBaseUrl, museumId, patch);
      if (res.ok) setLibrary(res.library);
    },
    [apiBaseUrl, isOwner, museumId],
  );

  const canControl = isOwner || snapshot.roomState.allowVisitorControl;

  const firstTrackCoverUrl = useMemo(() => {
    if (tracks.length === 0) return null;
    const configured =
      settings.firstSongId ? tracks.find((tr) => tr.id === settings.firstSongId) : null;
    const active = snapshot.currentSongId
      ? tracks.find((tr) => tr.id === snapshot.currentSongId)
      : null;
    return (active ?? configured ?? tracks[0])?.coverUrl ?? null;
  }, [settings.firstSongId, snapshot.currentSongId, tracks]);

  const nowPlayingNoticeTitle = useMemo(() => {
    if (!snapshot.nowPlayingNoticeSongId) return null;
    return tracks.find((tr) => tr.id === snapshot.nowPlayingNoticeSongId)?.title ?? null;
  }, [snapshot.nowPlayingNoticeSongId, tracks]);

  return {
    songs: tracks,
    settings,
    snapshot,
    canControl,
    firstTrackCoverUrl,
    nowPlayingNoticeTitle,
    uploadBatch,
    duplicateCount,
    deletedUndoVisible,
    handleRemoteMusicState,
    handleRemoteMusicLibraryChanged,
    refreshLibrary,
    joinMusic,
    declineJoin,
    rejoinMusic,
    pauseForMe,
    togglePlayPause,
    previous,
    next,
    seek,
    tapSong,
    playNext,
    toggleShuffle,
    cycleRepeat,
    setVolume,
    toggleMute,
    clearNowPlayingNotice,
    clearHeadphonesNotice,
    setVoiceChatState,
    setMediaInterruption,
    addFiles,
    cancelUpload,
    retryFailedUploads,
    renameSong,
    reorderSongs,
    deleteSong,
    undoDelete,
    updateSettings,
  };
}
