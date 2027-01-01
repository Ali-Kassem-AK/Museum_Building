import {
  MUSIC_DEFAULT_VISITOR_VOLUME,
  MUSIC_DRIFT_THRESHOLD_SEC,
  MUSIC_ERROR_SKIP_DELAY_MS,
  MUSIC_FADE_MS,
  MUSIC_MAX_CONSECUTIVE_ERRORS,
  MUSIC_PRELOAD_REMAINING_SEC,
  MUSIC_PREV_RESTART_THRESHOLD_SEC,
  MUSIC_VOICE_DUCK_FACTOR,
  MUSIC_VOICE_RESTORE_DELAY_MS,
  computeLivePlaybackPosition,
  createDefaultMusicSettings,
  createInitialMusicRoomState,
  resolveConfiguredFirstSongId,
  type MusicRepeatMode,
  type MusicRoomState,
  type MuseumMusicSettings,
} from "@our-museum/shared";

/**
 * Shared Music Audio Controller (Sections 10, 11, 12).
 *
 * Strictly uses plain `<audio>` elements (NEVER Web Audio) + Media Session API:
 * - Syncs to server-authoritative `MusicRoomState` using NTP-style server clock offset,
 *   correcting drift ONLY when > 1.5 seconds.
 * - Preloads next song in the last 20 seconds via a detached secondary `<audio preload="auto">`.
 * - Smooth 300 ms volume fade on play, pause, and track change where browser allows `audio.volume`.
 * - Detects iOS / iPadOS (read-only volume) to skip fades/ducking and hide the volume slider.
 * - Ducks music to 30% while anyone speaks in voice chat; restores 1 second after.
 * - Pauses music for this visitor only while an unmuted museum video or playing voice note is active,
 *   then resumes automatically.
 * - Works offline / alone when no realtime room is connected, resyncing on reconnect / tab foreground.
 * - Handles playback failures: "This song can't be played.", skips after 3 seconds, stops after 3 in a row.
 */

export const MUSIC_VOLUME_STORAGE_KEY = "om_music_vol_v1";
export const MUSIC_HEADPHONES_SEEN_KEY = "om_music_headphones_seen_v1";

export interface PlayableMusicTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  audioUrl: string;
  coverUrl: string | null;
}

export interface MusicPlayerSnapshot {
  roomState: MusicRoomState;
  currentSongId: string | null;
  isPlayingAudibly: boolean;
  isLoading: boolean;
  currentTimeSec: number;
  durationSec: number;
  joined: boolean;
  declinedJoin: boolean;
  pausedForMe: boolean;
  volume: number; // 0..100
  muted: boolean;
  iosVolumeLocked: boolean;
  playbackError: boolean;
  consecutiveErrors: number;
  nowPlayingNoticeSongId: string | null;
  nowPlayingNoticeNonce: number;
  showHeadphonesNotice: boolean;
}

export interface MusicControllerCommandPort {
  sendRoomAction: (payload: {
    action:
      | "play"
      | "pause"
      | "select"
      | "play_next"
      | "next"
      | "prev"
      | "seek"
      | "set_shuffle"
      | "set_repeat"
      | "join_start"
      | "song_ended"
      | "song_error";
    songId?: string;
    position?: number;
    shuffle?: boolean;
    repeat?: MusicRepeatMode;
    baseRevision?: number;
  }) => boolean;
  getServerTimeOffsetMs: () => number;
  isRoomConnected: () => boolean;
}

export function detectIosVolumeLocked(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIphoneIpad = /iPhone|iPad|iPod/i.test(ua);
  const isIpadOsDesktopUa =
    /Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1;
  return isIphoneIpad || isIpadOsDesktopUa;
}

interface SavedVolumePrefs {
  volume: number;
  muted: boolean;
}

function loadSavedVolumePrefs(): SavedVolumePrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MUSIC_VOLUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedVolumePrefs>;
    if (typeof parsed.volume === "number" && Number.isFinite(parsed.volume)) {
      return {
        volume: Math.max(0, Math.min(100, Math.round(parsed.volume))),
        muted: Boolean(parsed.muted),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveVolumePrefs(prefs: SavedVolumePrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUSIC_VOLUME_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

function hasSeenHeadphonesNotice(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(MUSIC_HEADPHONES_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markHeadphonesNoticeSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUSIC_HEADPHONES_SEEN_KEY, "1");
  } catch {
    // Ignore
  }
}

export class MuseumMusicPlayerController {
  private audio: HTMLAudioElement | null = null;
  private preloadAudio: HTMLAudioElement | null = null;
  private preloadedUrl: string | null = null;
  private tracks: PlayableMusicTrack[] = [];
  private trackMap = new Map<string, PlayableMusicTrack>();
  private isOwner: boolean;
  private unknownArtistLabel = "Unknown artist";

  private roomState: MusicRoomState;
  private joined = false;
  private declinedJoin = false;
  private pausedForMe = false;
  private isLoading = false;
  private isPlayingAudibly = false;
  private currentTimeSec = 0;
  private durationSec = 0;
  private loadedSongId: string | null = null;
  private loadedAudioUrl: string | null = null;

  private volume: number;
  private muted: boolean;
  private readonly hasPersonalSavedVolume: boolean;
  private readonly iosVolumeLocked: boolean;

  private voiceSpeaking = false;
  private voiceDucked = false;
  private voiceRestoreTimer: ReturnType<typeof setTimeout> | null = null;
  private showHeadphonesNotice = false;
  private headphonesNoticeShown = false;

  private unmutedVideoActive = false;
  private voiceNoteActive = false;
  private interruptedByMedia = false;

  private playbackError = false;
  private consecutiveErrors = 0;
  private errorSkipTimer: ReturnType<typeof setTimeout> | null = null;

  private nowPlayingNoticeSongId: string | null = null;
  private nowPlayingNoticeNonce = 0;
  private lastAnnouncedSongId: string | null = null;

  private fadeRafId: number | null = null;
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private progressEmitEnabled = true;
  private disposed = false;

  private readonly onVisibilityChange = () => {
    if (this.disposed) return;
    if (typeof document !== "undefined" && !document.hidden) {
      // Resync cleanly when returning from background / locked screen (Section 11)
      this.syncAudioToRoomState(false);
    }
  };

  constructor(
    options: {
      isOwner: boolean;
      initialTracks: readonly PlayableMusicTrack[];
      initialSettings?: MuseumMusicSettings;
      initialRoomState?: MusicRoomState | null;
      unknownArtistLabel?: string;
    },
    private readonly port: MusicControllerCommandPort,
    private readonly onChange: (snapshot: MusicPlayerSnapshot) => void,
    private readonly onAudiblePlayingChange?: (playing: boolean) => void,
  ) {
    this.isOwner = options.isOwner;
    if (options.unknownArtistLabel) this.unknownArtistLabel = options.unknownArtistLabel;
    this.iosVolumeLocked = detectIosVolumeLocked();
    const saved = loadSavedVolumePrefs();
    this.hasPersonalSavedVolume = saved !== null;
    const settings = options.initialSettings ?? createDefaultMusicSettings();
    this.volume = saved ? saved.volume : settings.defaultVisitorVolume ?? MUSIC_DEFAULT_VISITOR_VOLUME;
    this.muted = saved ? saved.muted : false;
    this.headphonesNoticeShown = hasSeenHeadphonesNotice();

    this.setTracksInternal(options.initialTracks);
    this.roomState =
      options.initialRoomState ??
      createInitialMusicRoomState(
        this.tracks.map((t) => t.id),
        settings,
      );

    if (typeof document !== "undefined") {
      this.audio = document.createElement("audio");
      this.audio.preload = "auto";
      this.audio.crossOrigin = "use-credentials";
      this.attachAudioListeners(this.audio);

      this.preloadAudio = document.createElement("audio");
      this.preloadAudio.preload = "auto";
      this.preloadAudio.crossOrigin = "use-credentials";

      document.addEventListener("visibilitychange", this.onVisibilityChange);
    }

    this.syncInterval = setInterval(() => this.onPeriodicTick(), 500);
    this.emit();
  }

  private setTracksInternal(tracks: readonly PlayableMusicTrack[]): void {
    this.tracks = [...tracks];
    this.trackMap.clear();
    for (const tr of this.tracks) {
      this.trackMap.set(tr.id, tr);
    }
  }

  public setProgressEmitEnabled(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.progressEmitEnabled === next) return;
    this.progressEmitEnabled = next;
    if (next) {
      // Immediately flush latest playback time when opening the Music Panel
      this.emit();
    }
  }

  public setUnknownArtistLabel(label: string): void {
    this.unknownArtistLabel = label;
    this.updateMediaSessionMetadata();
  }

  public canControlRoom(): boolean {
    return this.isOwner || this.roomState.allowVisitorControl;
  }

  public getSnapshot(): MusicPlayerSnapshot {
    return {
      roomState: this.roomState,
      currentSongId: this.roomState.songId,
      isPlayingAudibly: this.isPlayingAudibly,
      isLoading: this.isLoading,
      currentTimeSec: this.currentTimeSec,
      durationSec: this.durationSec,
      joined: this.joined,
      declinedJoin: this.declinedJoin,
      pausedForMe: this.pausedForMe,
      volume: this.volume,
      muted: this.muted,
      iosVolumeLocked: this.iosVolumeLocked,
      playbackError: this.playbackError,
      consecutiveErrors: this.consecutiveErrors,
      nowPlayingNoticeSongId: this.nowPlayingNoticeSongId,
      nowPlayingNoticeNonce: this.nowPlayingNoticeNonce,
      showHeadphonesNotice: this.showHeadphonesNotice,
    };
  }

  private emit(): void {
    if (this.disposed) return;
    this.onChange(this.getSnapshot());
  }

  private setAudiblePlaying(next: boolean): void {
    if (this.isPlayingAudibly !== next) {
      this.isPlayingAudibly = next;
      this.onAudiblePlayingChange?.(next);
    }
  }

  private computeTargetVolume(): number {
    if (this.muted) return 0;
    const base = Math.max(0, Math.min(1, this.volume / 100));
    return this.voiceDucked ? base * MUSIC_VOICE_DUCK_FACTOR : base;
  }

  private applyImmediateVolume(val?: number): void {
    if (!this.audio || this.iosVolumeLocked) return;
    try {
      this.audio.volume = Math.max(0, Math.min(1, val ?? this.computeTargetVolume()));
    } catch {
      // Read-only volume on iOS/iPadOS
    }
  }

  private cancelFade(): void {
    if (this.fadeRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
  }

  private fadeVolumeTo(target: number, durationMs = MUSIC_FADE_MS, onDone?: () => void): void {
    if (!this.audio || this.iosVolumeLocked || typeof requestAnimationFrame !== "function") {
      this.applyImmediateVolume(target);
      onDone?.();
      return;
    }
    this.cancelFade();
    const audio = this.audio;
    const startVol = Number.isFinite(audio.volume) ? audio.volume : target;
    const clampedTarget = Math.max(0, Math.min(1, target));
    if (Math.abs(clampedTarget - startVol) < 0.005 || durationMs <= 0) {
      this.applyImmediateVolume(clampedTarget);
      onDone?.();
      return;
    }
    const startedAt = performance.now();
    const step = (now: number) => {
      if (this.disposed || this.audio !== audio) return;
      const frac = Math.min(1, (now - startedAt) / durationMs);
      this.applyImmediateVolume(startVol + (clampedTarget - startVol) * frac);
      if (frac < 1) {
        this.fadeRafId = requestAnimationFrame(step);
      } else {
        this.fadeRafId = null;
        onDone?.();
      }
    };
    this.fadeRafId = requestAnimationFrame(step);
  }

  private attachAudioListeners(audio: HTMLAudioElement): void {
    audio.addEventListener("loadstart", () => {
      if (this.disposed || this.audio !== audio) return;
      this.isLoading = true;
      this.emit();
    });

    audio.addEventListener("loadedmetadata", () => {
      if (this.disposed || this.audio !== audio) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.durationSec = audio.duration;
      }
      this.emit();
    });

    audio.addEventListener("canplay", () => {
      if (this.disposed || this.audio !== audio) return;
      this.isLoading = false;
      this.playbackError = false;
      this.emit();
    });

    audio.addEventListener("playing", () => {
      if (this.disposed || this.audio !== audio) return;
      this.isLoading = false;
      this.playbackError = false;
      this.consecutiveErrors = 0;
      this.clearErrorSkipTimer();
      this.setAudiblePlaying(true);
      this.updateMediaSessionState("playing");
      this.emit();
    });

    audio.addEventListener("pause", () => {
      if (this.disposed || this.audio !== audio) return;
      this.setAudiblePlaying(false);
      this.updateMediaSessionState("paused");
      this.emit();
    });

    audio.addEventListener("timeupdate", () => {
      if (this.disposed || this.audio !== audio) return;
      this.currentTimeSec = audio.currentTime || 0;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.durationSec = audio.duration;
      }
      this.maybePreloadNextTrack();
      // Only trigger React progress re-renders when the Music Panel UI is visible!
      if (this.progressEmitEnabled) {
        this.emit();
      }
    });

    audio.addEventListener("ended", () => {
      if (this.disposed || this.audio !== audio) return;
      this.setAudiblePlaying(false);
      if (!this.joined || this.pausedForMe || this.interruptedByMedia) return;
      const endedId = this.roomState.songId;
      if (!endedId) return;
      if (this.port.isRoomConnected()) {
        this.port.sendRoomAction({
          action: "song_ended",
          songId: endedId,
          baseRevision: this.roomState.revision,
        });
      } else {
        this.applyLocalRoomAction({ action: "song_ended", songId: endedId });
      }
    });

    audio.addEventListener("error", () => {
      if (this.disposed || this.audio !== audio) return;
      if (!this.loadedAudioUrl) return;
      this.handleTrackPlaybackError();
    });
  }

  private clearErrorSkipTimer(): void {
    if (this.errorSkipTimer !== null) {
      clearTimeout(this.errorSkipTimer);
      this.errorSkipTimer = null;
    }
  }

  private handleTrackPlaybackError(): void {
    this.isLoading = false;
    this.setAudiblePlaying(false);
    this.playbackError = true;
    this.consecutiveErrors += 1;
    this.emit();

    this.clearErrorSkipTimer();
    if (this.consecutiveErrors >= MUSIC_MAX_CONSECUTIVE_ERRORS) {
      // Section 12: Stop after 3 failures in a row
      if (!this.port.isRoomConnected()) {
        this.roomState = {
          ...this.roomState,
          playing: false,
          revision: this.roomState.revision + 1,
        };
      }
      this.emit();
      return;
    }

    const failedSongId = this.roomState.songId;
    const failedRev = this.roomState.revision;
    this.errorSkipTimer = setTimeout(() => {
      this.errorSkipTimer = null;
      if (this.disposed || !this.playbackError) return;
      if (this.roomState.songId !== failedSongId) return;
      if (this.port.isRoomConnected() && this.canControlRoom()) {
        this.port.sendRoomAction({
          action: "song_error",
          songId: failedSongId ?? undefined,
          baseRevision: failedRev,
        });
      } else if (!this.port.isRoomConnected()) {
        this.applyLocalRoomAction({ action: "next" });
      }
    }, MUSIC_ERROR_SKIP_DELAY_MS);
  }

  private getNextSongIdInQueue(): string | null {
    const { queueOrder, songId, repeat } = this.roomState;
    if (queueOrder.length === 0) return null;
    if (!songId) return queueOrder[0] ?? null;
    if (repeat === "one") return songId;
    const idx = queueOrder.indexOf(songId);
    if (idx >= 0 && idx + 1 < queueOrder.length) return queueOrder[idx + 1]!;
    if (repeat === "all") return queueOrder[0]!;
    return null;
  }

  private maybePreloadNextTrack(): void {
    if (!this.preloadAudio || !this.joined || this.pausedForMe) return;
    if (this.durationSec <= 0) return;
    const remaining = this.durationSec - this.currentTimeSec;
    if (remaining > MUSIC_PRELOAD_REMAINING_SEC || remaining < 0) return;
    const nextId = this.getNextSongIdInQueue();
    if (!nextId || nextId === this.roomState.songId) return;
    const nextTrack = this.trackMap.get(nextId);
    if (!nextTrack || this.preloadedUrl === nextTrack.audioUrl) return;
    this.preloadedUrl = nextTrack.audioUrl;
    this.preloadAudio.src = nextTrack.audioUrl;
    try {
      this.preloadAudio.load();
    } catch {
      // Ignore preload error
    }
  }

  private onPeriodicTick(): void {
    if (this.disposed || !this.audio) return;
    const song = this.roomState.songId ? this.trackMap.get(this.roomState.songId) : null;
    if (!song) {
      this.currentTimeSec = 0;
      this.durationSec = 0;
      return;
    }
    const dur =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : song.durationSec;
    if (dur > 0) this.durationSec = dur;

    const serverNow = Date.now() + this.port.getServerTimeOffsetMs();
    const expected = computeLivePlaybackPosition(this.roomState, serverNow, dur);

    if (!this.joined || this.pausedForMe || this.interruptedByMedia) {
      // Keep displayed progress accurate internally; only trigger React state updates when Music Panel is open!
      if (Math.abs(this.currentTimeSec - expected) >= 0.4) {
        this.currentTimeSec = expected;
        if (this.progressEmitEnabled) {
          this.emit();
        }
      }
      return;
    }

    if (this.roomState.playing && !this.audio.paused && !this.isLoading) {
      // Section 11: Correct drift ONLY above 1.5 seconds
      const drift = Math.abs(this.audio.currentTime - expected);
      if (drift > MUSIC_DRIFT_THRESHOLD_SEC && Number.isFinite(expected)) {
        try {
          this.audio.currentTime = expected;
          this.currentTimeSec = expected;
        } catch {
          // Ignore seek before metadata loaded
        }
      }
    }
  }

  public updateLibrary(tracks: readonly PlayableMusicTrack[], settings?: MuseumMusicSettings): void {
    this.setTracksInternal(tracks);
    if (settings) {
      if (!this.hasPersonalSavedVolume && !this.joined) {
        this.volume = settings.defaultVisitorVolume;
      }
      // If offline/local, reconcile local roomState settings & queue
      if (!this.port.isRoomConnected()) {
        const ids = this.tracks.map((t) => t.id);
        const idSet = new Set(ids);
        const keptQueue = this.roomState.shuffle
          ? [
              ...this.roomState.queueOrder.filter((id) => idSet.has(id)),
              ...ids.filter((id) => !this.roomState.queueOrder.includes(id)),
            ]
          : ids;
        let nextSongId = this.roomState.songId;
        let nextPlaying = this.roomState.playing;
        let nextPos = this.roomState.position;
        if (nextSongId && !idSet.has(nextSongId)) {
          nextSongId = keptQueue[0] ?? null;
          nextPos = 0;
          nextPlaying = Boolean(nextSongId && this.roomState.playing);
        }
        this.roomState = {
          ...this.roomState,
          queueOrder: keptQueue,
          songId: nextSongId,
          playing: nextPlaying,
          position: nextPos,
          serverStartTime: Date.now(),
          allowVisitorControl: settings.allowVisitorControl,
          startOnEnter: settings.startOnEnter,
          firstSongId: settings.firstSongId && idSet.has(settings.firstSongId) ? settings.firstSongId : null,
          defaultVisitorVolume: settings.defaultVisitorVolume,
        };
      }
    }
    this.syncAudioToRoomState(false);
    this.emit();
  }

  public applyServerRoomState(next: MusicRoomState, forceReplace = false): void {
    if (!forceReplace && next.revision < this.roomState.revision) {
      return; // Ignore stale revisions (Section 11)
    }
    const prevSongId = this.roomState.songId;
    this.roomState = next;
    if (!this.hasPersonalSavedVolume && !this.joined) {
      this.volume = next.defaultVisitorVolume;
    }

    const songChanged = prevSongId !== next.songId;
    if (songChanged && next.songId && next.playing && this.joined && !this.pausedForMe) {
      this.triggerNowPlayingNotice(next.songId);
    }
    this.syncAudioToRoomState(songChanged);
    this.emit();
  }

  private triggerNowPlayingNotice(songId: string): void {
    if (this.lastAnnouncedSongId === songId) return;
    this.lastAnnouncedSongId = songId;
    this.nowPlayingNoticeSongId = songId;
    this.nowPlayingNoticeNonce += 1;
  }

  private syncAudioToRoomState(songChanged: boolean): void {
    const audio = this.audio;
    if (!audio) return;

    const track = this.roomState.songId ? this.trackMap.get(this.roomState.songId) : null;
    if (!track) {
      this.loadedSongId = null;
      this.loadedAudioUrl = null;
      this.isLoading = false;
      this.durationSec = 0;
      this.currentTimeSec = 0;
      if (!audio.paused) {
        audio.pause();
      }
      audio.removeAttribute("src");
      this.setAudiblePlaying(false);
      this.updateMediaSessionMetadata();
      return;
    }

    if (track.durationSec > 0 && this.durationSec === 0) {
      this.durationSec = track.durationSec;
    }

    const shouldPlayLocally =
      this.joined && !this.pausedForMe && !this.interruptedByMedia && this.roomState.playing;
    const serverNow = Date.now() + this.port.getServerTimeOffsetMs();
    const expectedPos = computeLivePlaybackPosition(this.roomState, serverNow, track.durationSec);

    if (this.loadedSongId !== track.id || this.loadedAudioUrl !== track.audioUrl) {
      this.loadedSongId = track.id;
      this.loadedAudioUrl = track.audioUrl;
      this.playbackError = false;
      this.clearErrorSkipTimer();
      this.durationSec = track.durationSec;
      this.currentTimeSec = expectedPos;

      const swapSource = () => {
        if (this.disposed || this.audio !== audio) return;
        this.isLoading = shouldPlayLocally;
        audio.src = track.audioUrl;
        audio.load();
        const seekAndMaybePlay = () => {
          if (this.disposed || this.audio !== audio) return;
          const liveNow = Date.now() + this.port.getServerTimeOffsetMs();
          const targetPos = computeLivePlaybackPosition(
            this.roomState,
            liveNow,
            Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : track.durationSec,
          );
          if (targetPos > 0.2) {
            try {
              audio.currentTime = targetPos;
            } catch {
              // Ignore seek error before ready
            }
          }
          if (this.joined && !this.pausedForMe && !this.interruptedByMedia && this.roomState.playing) {
            this.startAudioWithFade();
          }
        };
        audio.addEventListener("loadedmetadata", seekAndMaybePlay, { once: true });
        if (shouldPlayLocally) {
          this.startAudioWithFade();
        }
      };

      if (songChanged && !audio.paused && !this.iosVolumeLocked) {
        this.fadeVolumeTo(0, MUSIC_FADE_MS, swapSource);
      } else {
        swapSource();
      }

      this.updateMediaSessionMetadata();
      return;
    }

    // Same track already loaded
    if (shouldPlayLocally) {
      const drift = Math.abs((audio.currentTime || 0) - expectedPos);
      if (drift > MUSIC_DRIFT_THRESHOLD_SEC && audio.readyState >= 1) {
        try {
          audio.currentTime = expectedPos;
          this.currentTimeSec = expectedPos;
        } catch {
          // Ignore
        }
      }
      if (audio.paused) {
        this.startAudioWithFade();
      }
    } else if (!audio.paused) {
      this.pauseAudioWithFade();
    } else {
      this.currentTimeSec = expectedPos;
    }
    this.updateMediaSessionMetadata();
  }

  private startAudioWithFade(): void {
    const audio = this.audio;
    if (!audio) return;
    if (!this.iosVolumeLocked) {
      this.applyImmediateVolume(0);
    }
    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        if (this.disposed || this.audio !== audio) return;
        this.fadeVolumeTo(this.computeTargetVolume(), MUSIC_FADE_MS);
      }).catch(() => {
        if (this.disposed || this.audio !== audio) return;
        this.isLoading = false;
        this.setAudiblePlaying(false);
        this.emit();
      });
    } else {
      this.fadeVolumeTo(this.computeTargetVolume(), MUSIC_FADE_MS);
    }
  }

  private pauseAudioWithFade(): void {
    const audio = this.audio;
    if (!audio || audio.paused) return;
    this.fadeVolumeTo(0, MUSIC_FADE_MS, () => {
      if (this.disposed || this.audio !== audio) return;
      audio.pause();
      this.applyImmediateVolume();
    });
  }

  // ── User Join / Local Pause / Rejoin ─────────────────────────────────────

  public joinMusic(): void {
    this.joined = true;
    this.declinedJoin = false;
    this.pausedForMe = false;
    this.consecutiveErrors = 0;
    this.playbackError = false;

    if (!this.roomState.playing && this.roomState.songId === null && this.tracks.length > 0) {
      if (this.port.isRoomConnected()) {
        this.port.sendRoomAction({ action: "join_start" });
      } else {
        this.applyLocalRoomAction({ action: "join_start" });
      }
    } else if (this.roomState.songId) {
      this.triggerNowPlayingNotice(this.roomState.songId);
    }
    this.syncAudioToRoomState(false);
    this.emit();
  }

  public declineJoin(): void {
    this.declinedJoin = true;
    this.joined = false;
    this.pauseAudioWithFade();
    this.emit();
  }

  public pauseForMe(): void {
    this.pausedForMe = true;
    this.pauseAudioWithFade();
    this.emit();
  }

  public rejoinMusic(): void {
    this.joined = true;
    this.declinedJoin = false;
    this.pausedForMe = false;
    this.consecutiveErrors = 0;
    this.playbackError = false;
    if (!this.roomState.playing && this.roomState.songId === null && this.tracks.length > 0) {
      if (this.port.isRoomConnected()) {
        this.port.sendRoomAction({ action: "join_start" });
      } else {
        this.applyLocalRoomAction({ action: "join_start" });
      }
    }
    this.syncAudioToRoomState(false);
    this.emit();
  }

  // ── Room Playback Controls (Enforced Server-Side + Solo Offline Fallback) ─

  public togglePlayPause(): void {
    if (!this.canControlRoom()) {
      if (this.pausedForMe || !this.joined) this.rejoinMusic();
      else this.pauseForMe();
      return;
    }
    if (!this.joined) {
      this.joined = true;
      this.declinedJoin = false;
    }
    this.pausedForMe = false;
    const action = this.roomState.playing ? "pause" : "play";
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action });
    } else {
      this.applyLocalRoomAction({ action });
    }
  }

  public selectSong(songId: string): void {
    if (!this.canControlRoom()) return;
    this.joined = true;
    this.declinedJoin = false;
    this.pausedForMe = false;
    this.consecutiveErrors = 0;
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "select", songId });
    } else {
      this.applyLocalRoomAction({ action: "select", songId });
    }
  }

  public playNext(songId: string): void {
    if (!this.canControlRoom()) return;
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "play_next", songId });
    } else {
      this.applyLocalRoomAction({ action: "play_next", songId });
    }
  }

  public skipNext(): void {
    if (!this.canControlRoom()) return;
    this.joined = true;
    this.pausedForMe = false;
    this.consecutiveErrors = 0;
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "next" });
    } else {
      this.applyLocalRoomAction({ action: "next" });
    }
  }

  public skipPrevious(): void {
    if (!this.canControlRoom()) return;
    this.joined = true;
    this.pausedForMe = false;
    this.consecutiveErrors = 0;
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "prev" });
    } else {
      this.applyLocalRoomAction({ action: "prev" });
    }
  }

  public seekTo(positionSec: number): void {
    if (!this.canControlRoom() || !this.roomState.songId) return;
    const clamped = Math.max(0, this.durationSec > 0 ? Math.min(this.durationSec, positionSec) : positionSec);
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "seek", position: clamped });
    } else {
      this.applyLocalRoomAction({ action: "seek", position: clamped });
    }
  }

  public toggleShuffle(): void {
    if (!this.canControlRoom()) return;
    const want = !this.roomState.shuffle;
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "set_shuffle", shuffle: want });
    } else {
      this.applyLocalRoomAction({ action: "set_shuffle", shuffle: want });
    }
  }

  public cycleRepeat(): void {
    if (!this.canControlRoom()) return;
    const nextRepeat: MusicRepeatMode =
      this.roomState.repeat === "off"
        ? "all"
        : this.roomState.repeat === "all"
          ? "one"
          : "off";
    if (this.port.isRoomConnected()) {
      this.port.sendRoomAction({ action: "set_repeat", repeat: nextRepeat });
    } else {
      this.applyLocalRoomAction({ action: "set_repeat", repeat: nextRepeat });
    }
  }

  // ── Personal Volume & Mute (Saved Locally) ───────────────────────────────

  public setVolume(nextPercent: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPercent)));
    this.volume = clamped;
    if (clamped > 0 && this.muted) {
      this.muted = false;
    }
    saveVolumePrefs({ volume: this.volume, muted: this.muted });
    this.cancelFade();
    this.applyImmediateVolume();
    this.emit();
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    saveVolumePrefs({ volume: this.volume, muted: this.muted });
    this.cancelFade();
    this.applyImmediateVolume();
    this.emit();
  }

  // ── Voice Chat Ducking (30%, restore 1s after) & Headphones Hint ─────────

  public setVoiceChatState(options: { connected: boolean; anyoneSpeaking: boolean }): void {
    const { connected, anyoneSpeaking } = options;

    if (connected && this.isPlayingAudibly && !this.headphonesNoticeShown) {
      this.headphonesNoticeShown = true;
      markHeadphonesNoticeSeen();
      this.showHeadphonesNotice = true;
      this.emit();
    }

    if (this.iosVolumeLocked) return;

    if (anyoneSpeaking === this.voiceSpeaking) return;
    this.voiceSpeaking = anyoneSpeaking;

    if (anyoneSpeaking) {
      if (this.voiceRestoreTimer !== null) {
        clearTimeout(this.voiceRestoreTimer);
        this.voiceRestoreTimer = null;
      }
      if (!this.voiceDucked) {
        this.voiceDucked = true;
        this.fadeVolumeTo(this.computeTargetVolume(), 180);
      }
    } else if (this.voiceDucked) {
      if (this.voiceRestoreTimer !== null) clearTimeout(this.voiceRestoreTimer);
      this.voiceRestoreTimer = setTimeout(() => {
        this.voiceRestoreTimer = null;
        if (this.disposed) return;
        this.voiceDucked = false;
        this.fadeVolumeTo(this.computeTargetVolume(), MUSIC_FADE_MS);
      }, MUSIC_VOICE_RESTORE_DELAY_MS);
    }
  }

  public dismissNowPlayingNotice(): void {
    if (this.nowPlayingNoticeSongId === null) return;
    this.nowPlayingNoticeSongId = null;
    this.emit();
  }

  public dismissHeadphonesNotice(): void {
    if (!this.showHeadphonesNotice) return;
    this.showHeadphonesNotice = false;
    this.emit();
  }

  // ── Unmuted Museum Video / Voice Note Interruption ───────────────────────

  public setMediaInterruption(kind: "video" | "voiceNote", active: boolean): void {
    if (kind === "video") this.unmutedVideoActive = active;
    else this.voiceNoteActive = active;

    const shouldInterrupt = this.unmutedVideoActive || this.voiceNoteActive;
    if (shouldInterrupt === this.interruptedByMedia) return;
    this.interruptedByMedia = shouldInterrupt;

    if (shouldInterrupt) {
      this.pauseAudioWithFade();
    } else {
      this.syncAudioToRoomState(false);
    }
    this.emit();
  }

  // ── Media Session API (Lock Screen) ──────────────────────────────────────

  private updateMediaSessionMetadata(): void {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const track = this.roomState.songId ? this.trackMap.get(this.roomState.songId) : null;
    if (!track) {
      try {
        ms.metadata = null;
      } catch {
        // Ignore
      }
      return;
    }
    try {
      if (typeof MediaMetadata !== "undefined") {
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist || this.unknownArtistLabel,
          ...(track.coverUrl
            ? {
                artwork: [
                  { src: track.coverUrl, sizes: "256x256", type: "image/jpeg" },
                ],
              }
            : {}),
        });
      }
      ms.setActionHandler("play", () => {
        if (this.canControlRoom()) {
          this.togglePlayPause();
        } else {
          this.rejoinMusic();
        }
      });
      ms.setActionHandler("pause", () => {
        if (this.canControlRoom()) {
          if (this.roomState.playing) this.togglePlayPause();
        } else {
          // Lock-screen pause for visitor without control affects ONLY this device (Section 11)
          this.pauseForMe();
        }
      });
      ms.setActionHandler(
        "nexttrack",
        this.canControlRoom() ? () => this.skipNext() : null,
      );
      ms.setActionHandler(
        "previoustrack",
        this.canControlRoom() ? () => this.skipPrevious() : null,
      );
    } catch {
      // Ignore unsupported Media Session action
    }
  }

  private updateMediaSessionState(state: "playing" | "paused"): void {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore
    }
  }

  // ── Solo / Offline Fallback State Machine ────────────────────────────────

  private applyLocalRoomAction(payload: {
    action:
      | "play"
      | "pause"
      | "select"
      | "play_next"
      | "next"
      | "prev"
      | "seek"
      | "set_shuffle"
      | "set_repeat"
      | "join_start"
      | "song_ended";
    songId?: string;
    position?: number;
    shuffle?: boolean;
    repeat?: MusicRepeatMode;
  }): void {
    const now = Date.now();
    const cur = this.roomState;
    const ids = this.tracks.map((t) => t.id);
    const queue = cur.queueOrder.length > 0 ? cur.queueOrder : ids;
    const livePos = computeLivePlaybackPosition(cur, now, this.durationSec);
    let next: MusicRoomState = cur;

    switch (payload.action) {
      case "join_start":
      case "play": {
        const targetId =
          cur.songId && queue.includes(cur.songId)
            ? cur.songId
            : resolveConfiguredFirstSongId(ids, cur.firstSongId) ?? queue[0] ?? null;
        if (!targetId) return;
        next = {
          ...cur,
          queueOrder: queue,
          songId: targetId,
          playing: true,
          position: targetId === cur.songId ? livePos : 0,
          serverStartTime: now,
          revision: cur.revision + 1,
        };
        break;
      }
      case "pause": {
        next = { ...cur, playing: false, position: livePos, serverStartTime: now, revision: cur.revision + 1 };
        break;
      }
      case "select": {
        if (!payload.songId || !queue.includes(payload.songId)) return;
        next = {
          ...cur,
          queueOrder: queue,
          songId: payload.songId,
          playing: true,
          position: 0,
          serverStartTime: now,
          revision: cur.revision + 1,
        };
        break;
      }
      case "play_next": {
        if (!payload.songId || !queue.includes(payload.songId) || payload.songId === cur.songId) return;
        const filtered = queue.filter((id) => id !== payload.songId);
        const curIdx = cur.songId ? filtered.indexOf(cur.songId) : -1;
        filtered.splice(curIdx >= 0 ? curIdx + 1 : 0, 0, payload.songId);
        next = { ...cur, queueOrder: filtered, revision: cur.revision + 1 };
        break;
      }
      case "next": {
        const idx = cur.songId ? queue.indexOf(cur.songId) : -1;
        const nextId =
          idx >= 0 && idx + 1 < queue.length ? queue[idx + 1]! : queue[0] ?? null;
        next = {
          ...cur,
          queueOrder: queue,
          songId: nextId,
          playing: Boolean(nextId),
          position: 0,
          serverStartTime: now,
          revision: cur.revision + 1,
        };
        break;
      }
      case "song_ended": {
        if (cur.repeat === "one") {
          next = { ...cur, playing: true, position: 0, serverStartTime: now, revision: cur.revision + 1 };
        } else {
          const idx = cur.songId ? queue.indexOf(cur.songId) : -1;
          if (idx >= 0 && idx + 1 < queue.length) {
            next = {
              ...cur,
              songId: queue[idx + 1]!,
              playing: true,
              position: 0,
              serverStartTime: now,
              revision: cur.revision + 1,
            };
          } else if (cur.repeat === "all" && queue.length > 0) {
            next = {
              ...cur,
              songId: queue[0]!,
              playing: true,
              position: 0,
              serverStartTime: now,
              revision: cur.revision + 1,
            };
          } else {
            next = { ...cur, playing: false, position: 0, serverStartTime: now, revision: cur.revision + 1 };
          }
        }
        break;
      }
      case "prev": {
        if (cur.songId && livePos > MUSIC_PREV_RESTART_THRESHOLD_SEC) {
          next = { ...cur, position: 0, serverStartTime: now, revision: cur.revision + 1 };
        } else {
          const idx = cur.songId ? queue.indexOf(cur.songId) : 0;
          const prevId =
            idx > 0
              ? queue[idx - 1]!
              : cur.repeat === "all" && queue.length > 0
                ? queue[queue.length - 1]!
                : queue[0] ?? cur.songId;
          next = { ...cur, songId: prevId, position: 0, serverStartTime: now, revision: cur.revision + 1 };
        }
        break;
      }
      case "seek": {
        if (typeof payload.position !== "number") return;
        next = { ...cur, position: payload.position, serverStartTime: now, revision: cur.revision + 1 };
        break;
      }
      case "set_shuffle": {
        const want = payload.shuffle ?? !cur.shuffle;
        let nextOrder = [...ids];
        if (want) {
          const rest = cur.songId ? ids.filter((id) => id !== cur.songId) : [...ids];
          for (let i = rest.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = rest[i]!;
            rest[i] = rest[j]!;
            rest[j] = tmp;
          }
          nextOrder = cur.songId && ids.includes(cur.songId) ? [cur.songId, ...rest] : rest;
        }
        next = { ...cur, shuffle: want, queueOrder: nextOrder, revision: cur.revision + 1 };
        break;
      }
      case "set_repeat": {
        next = { ...cur, repeat: payload.repeat ?? "off", revision: cur.revision + 1 };
        break;
      }
    }

    const songChanged = next.songId !== cur.songId;
    this.roomState = next;
    if (songChanged && next.songId && next.playing && this.joined && !this.pausedForMe) {
      this.triggerNowPlayingNotice(next.songId);
    }
    this.syncAudioToRoomState(songChanged);
    this.emit();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelFade();
    this.clearErrorSkipTimer();
    if (this.voiceRestoreTimer !== null) clearTimeout(this.voiceRestoreTimer);
    if (this.syncInterval !== null) clearInterval(this.syncInterval);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    }
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio = null;
    }
    if (this.preloadAudio) {
      this.preloadAudio.removeAttribute("src");
      this.preloadAudio = null;
    }
    this.setAudiblePlaying(false);
  }
}
