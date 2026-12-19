/**
 * Centralized global video playback & concurrency manager for Our Museum.
 *
 * Enforces the hard Phase 3 / Phase 5 invariants across ALL wall video artworks
 * AND the cinema room screen:
 * - Maximum 2 simultaneously playing videos globally (`maxConcurrentPlaying = 2`).
 * - Far away: display poster only (zero `<video>` element or GPU VideoTexture allocated).
 * - Approaching: prepare muted `playsInline` video (iOS-safe).
 * - Nearby: auto-play muted when within the top-2 priority slots.
 * - Autoplay-blocked videos keep their prepared surface alive and report `autoplay_blocked`
 *   so an explicit user Play tap starts playback immediately inside the user gesture.
 * - Slow or transiently failed video loads retry safely with bounded backoff instead of
 *   permanently locking a video while nearby.
 * - Unmute requires a deliberate user gesture (`setMuted(id, false)` / `toggleMute(id)`).
 * - Leaving range or switching scenes pauses playback and releases video & GPU resources.
 */

export type VideoPlaybackState =
  | "far"
  | "preparing"
  | "playing"
  | "paused"
  | "error";

export type VideoErrorReason =
  | "autoplay_blocked"
  | "codec_unsupported"
  | "load_timeout"
  | "load_failed"
  | "stalled"
  | null;

export interface ManagedVideoSurface<TVideoTexture = unknown> {
  /** Whether the underlying video element is muted. */
  muted: boolean;
  /** Whether playsInline is enabled (iOS requirement). */
  playsInline: boolean;
  /** Starts playback; may reject under browser autoplay or unsupported codec policies. */
  play: () => Promise<void>;
  /** Pauses playback. */
  pause: () => void;
  /** GPU texture bound to the video frame (null if failed or disposed). */
  texture: TVideoTexture | null;
  /** Releases video element, clears src, removes listeners, and disposes GPU VideoTexture. */
  dispose: () => void;
  /** Optional raw HTMLVideoElement for modal preview synchronization & diagnostics. */
  element?: HTMLVideoElement | null;
}

export interface ManagedVideoEntry {
  id: string;
  position: [number, number, number];
  /** True for the Cinema Room's main screen (gets slight priority bump when nearby/manual). */
  isCinemaScreen?: boolean;
  /** Whether a playable video source exists for this entry. */
  hasVideoSource?: boolean;
}

export interface VideoManagerConfig {
  /** Hard global ceiling on simultaneously playing videos across the entire museum. */
  maxConcurrentPlaying: number;
  /** Distance (m) within which a video enters "preparing" (allocates muted playsInline video). */
  prepareDistM: number;
  /** Distance (m) within which a video is eligible to auto-play (muted). */
  playDistM: number;
  /** Distance (m) beyond which a video pauses and releases its element & VideoTexture (hysteresis). */
  unloadDistM: number;
  /** Distance (m) within which the nearby video HUD control pill appears. */
  controlRadiusM: number;
  /** Automatic retry delay (ms) after a slow/transient load failure while still nearby. */
  retryDelayMs: number;
  /** Maximum automatic retries for transient load failures before requiring manual Play/Retry. */
  maxAutoRetries: number;
}

export const DEFAULT_VIDEO_MANAGER_CONFIG: Readonly<VideoManagerConfig> = {
  maxConcurrentPlaying: 2,
  prepareDistM: 11.5,
  playDistM: 7.2,
  unloadDistM: 14.5,
  controlRadiusM: 7.2,
  retryDelayMs: 3000,
  maxAutoRetries: 2,
};

export interface SurfaceCreateFailure {
  surface: null;
  reason: Exclude<VideoErrorReason, null | "autoplay_blocked">;
}

export interface SurfaceCreateSuccess<TVideoTexture> {
  surface: ManagedVideoSurface<TVideoTexture>;
  reason?: null;
}

export type VideoSurfaceCreateResult<TVideoTexture> =
  | ManagedVideoSurface<TVideoTexture>
  | SurfaceCreateSuccess<TVideoTexture>
  | SurfaceCreateFailure
  | null;

export interface VideoSurfaceFactory<TVideoTexture = unknown> {
  /**
   * Optional synchronous hook invoked INSIDE a user Play click when no surface exists yet,
   * creating/unlocking an `HTMLVideoElement` while browser user activation is active.
   */
  primeSurfaceInGesture?: (entryId: string) => HTMLVideoElement | null;
  /** Resolves or creates a muted, playsInline video surface & GPU texture for an entry. */
  createSurface: (
    entryId: string,
    signal: AbortSignal,
    primedElement?: HTMLVideoElement | null,
  ) => Promise<VideoSurfaceCreateResult<TVideoTexture>>;
}

export interface VideoManagerCallbacks<TVideoTexture = unknown> {
  /** Called imperatively when a video artwork should switch between poster (null) and VideoTexture. */
  onSurfaceChange: (
    entryId: string,
    state: VideoPlaybackState,
    texture: TVideoTexture | null,
    muted: boolean,
  ) => void;
  /** Optional listener fired when the active nearby/playing summary changes (for HUD controls). */
  onStateSummaryChange?: () => void;
}

export interface VideoItemSnapshot {
  id: string;
  isCinemaScreen: boolean;
  state: VideoPlaybackState;
  muted: boolean;
  distanceM: number;
  userPaused: boolean;
  hasSurface: boolean;
  errorReason: VideoErrorReason;
}

export interface VideoManagerStats {
  totalVideos: number;
  allocatedVideos: number;
  playingVideos: number;
  peakConcurrentPlaying: number;
  preparingVideos: number;
  pausedVideos: number;
  failedVideos: number;
  disposedVideos: number;
  maxConcurrentPlaying: number;
  unmutedVideoId: string | null;
}

interface InternalVideoRecord<TVideoTexture> {
  entry: ManagedVideoEntry;
  state: VideoPlaybackState;
  errorReason: VideoErrorReason;
  distanceM: number;
  surface: ManagedVideoSurface<TVideoTexture> | null;
  muted: boolean;
  /** True if the user explicitly paused this video while nearby. */
  userPaused: boolean;
  /** True if the user explicitly pressed Play (e.g., on cinema screen or Look Closer). */
  userRequestedPlay: boolean;
  /** Monotonic version for cancelling stale async surface creation. */
  loadVersion: number;
  loadController: AbortController | null;
  /** True only for unrecoverable errors (e.g., unsupported codec) until visitor leaves or taps Retry. */
  unrecoverableWhileNear: boolean;
  /** Bounded automatic retry counter & timestamp for transient slow-load failures. */
  autoRetryCount: number;
  nextRetryAtMs: number;
  /** True when autoplay was blocked by browser policy so automatic update ticks don't spam play(). */
  autoplayBlocked: boolean;
}

function classifyPlayRejection(err: unknown): VideoErrorReason {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: unknown }).name ?? "")
      : "";
  const msg =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? "").toLowerCase()
      : "";
  if (name === "NotAllowedError" || msg.includes("notallowed") || msg.includes("autoplay")) {
    return "autoplay_blocked";
  }
  if (name === "NotSupportedError" || msg.includes("notsupported") || msg.includes("not supported")) {
    return "codec_unsupported";
  }
  if (name === "AbortError") return null;
  return "load_failed";
}

function normalizeCreateResult<TVideoTexture>(
  result: VideoSurfaceCreateResult<TVideoTexture>,
): { surface: ManagedVideoSurface<TVideoTexture> | null; reason: VideoErrorReason } {
  if (!result) return { surface: null, reason: "load_failed" };
  if (typeof result === "object" && "surface" in result) {
    if (result.surface) return { surface: result.surface, reason: null };
    return { surface: null, reason: result.reason ?? "load_failed" };
  }
  return { surface: result, reason: null };
}

export class VideoPlaybackManager<TVideoTexture = unknown> {
  private readonly config: VideoManagerConfig;
  private readonly factory: VideoSurfaceFactory<TVideoTexture>;
  private readonly callbacks: VideoManagerCallbacks<TVideoTexture>;
  private readonly records = new Map<string, InternalVideoRecord<TVideoTexture>>();
  private readonly nowFn: () => number;

  private peakConcurrentPlaying = 0;
  private failedVideos = 0;
  private disposedVideos = 0;
  private destroyed = false;

  constructor(options: {
    entries: readonly ManagedVideoEntry[];
    factory: VideoSurfaceFactory<TVideoTexture>;
    callbacks: VideoManagerCallbacks<TVideoTexture>;
    config?: Partial<VideoManagerConfig>;
    nowFn?: () => number;
  }) {
    const requestedMax =
      options.config?.maxConcurrentPlaying ?? DEFAULT_VIDEO_MANAGER_CONFIG.maxConcurrentPlaying;
    // Hard architectural cap: never allow more than 2 simultaneous videos globally
    const clampedMax = Math.max(1, Math.min(2, Math.floor(requestedMax)));
    this.config = {
      ...DEFAULT_VIDEO_MANAGER_CONFIG,
      ...options.config,
      maxConcurrentPlaying: clampedMax,
    };
    this.factory = options.factory;
    this.callbacks = options.callbacks;
    this.nowFn = options.nowFn ?? (() => Date.now());

    for (const entry of options.entries) {
      this.records.set(entry.id, {
        entry,
        state: "far",
        errorReason: null,
        distanceM: Number.POSITIVE_INFINITY,
        surface: null,
        muted: true,
        userPaused: false,
        userRequestedPlay: false,
        loadVersion: 0,
        loadController: null,
        unrecoverableWhileNear: false,
        autoRetryCount: 0,
        nextRetryAtMs: 0,
        autoplayBlocked: false,
      });
    }
  }

  /**
   * Distance-driven update tick (call throttled from R3F useFrame, zero React state per frame).
   */
  public update(playerX: number, playerY: number, playerZ: number): void {
    if (this.destroyed) return;
    let changed = false;
    const nowMs = this.nowFn();

    for (const rec of this.records.values()) {
      const [vx, vy, vz] = rec.entry.position;
      rec.distanceM = Math.hypot(vx - playerX, (vy - playerY) * 0.5, vz - playerZ);

      // Unload & release GPU/media resources when visitor walks past unloadDistM
      if (rec.distanceM >= this.config.unloadDistM && !rec.userRequestedPlay) {
        if (rec.surface || rec.loadController || rec.state !== "far") {
          this.releaseRecordResources(rec, "far");
          rec.userPaused = false;
          rec.unrecoverableWhileNear = false;
          rec.autoRetryCount = 0;
          rec.nextRetryAtMs = 0;
          rec.autoplayBlocked = false;
          rec.errorReason = null;
          changed = true;
        }
        continue;
      }

      // Prepare surface when approaching within prepareDistM (or retrying after backoff)
      const canRetryTransient =
        rec.autoRetryCount <= this.config.maxAutoRetries && nowMs >= rec.nextRetryAtMs;
      if (
        rec.entry.hasVideoSource !== false &&
        !rec.unrecoverableWhileNear &&
        !rec.surface &&
        !rec.loadController &&
        canRetryTransient &&
        (rec.distanceM <= this.config.prepareDistM || rec.userRequestedPlay)
      ) {
        this.beginPrepare(rec, null);
        changed = true;
      }
    }

    if (this.reconcilePlaybackBudget(false)) {
      changed = true;
    }

    if (changed) {
      this.callbacks.onStateSummaryChange?.();
    }
  }

  /**
   * Deliberate user gesture: toggle play/pause for a video artwork or cinema screen.
   * Calls `play()` synchronously on an existing `<video>` OR primes a gesture-unlocked
   * `<video>` element synchronously before async loading begins.
   */
  public togglePlay(entryId: string): boolean {
    if (this.destroyed) return false;
    const rec = this.records.get(entryId);
    if (!rec || rec.entry.hasVideoSource === false) return false;

    if (rec.state === "playing") {
      rec.userPaused = true;
      rec.userRequestedPlay = false;
      this.pauseRecord(rec);
      this.reconcilePlaybackBudget(false);
      this.callbacks.onStateSummaryChange?.();
      return false;
    }

    // User explicitly requested Play inside a real click/tap gesture!
    rec.userPaused = false;
    rec.userRequestedPlay = true;
    rec.unrecoverableWhileNear = false;
    rec.autoplayBlocked = false;
    rec.autoRetryCount = 0;
    rec.nextRetryAtMs = 0;
    rec.errorReason = null;

    if (!rec.surface && !rec.loadController) {
      // Prime a gesture-unlocked HTMLVideoElement synchronously inside this click handler!
      const primed = this.factory.primeSurfaceInGesture?.(entryId) ?? null;
      this.beginPrepare(rec, primed);
    }

    // Reconcile synchronously so if `rec.surface` already exists, `surface.play()` fires
    // INSIDE this exact user gesture call stack!
    this.reconcilePlaybackBudget(true);
    this.callbacks.onStateSummaryChange?.();
    return this.getItem(entryId)?.state === "playing";
  }

  /**
   * Reports live runtime events from the underlying `<video>` element (`playing`, `stalled`, `error`).
   */
  public reportRuntimeEvent(
    entryId: string,
    event: "playing" | "stalled" | "error",
    reason?: VideoErrorReason,
  ): void {
    if (this.destroyed) return;
    const rec = this.records.get(entryId);
    if (!rec || !rec.surface) return;

    if (event === "playing") {
      rec.autoplayBlocked = false;
      rec.errorReason = null;
      if (rec.state !== "playing") {
        rec.state = "playing";
        this.callbacks.onSurfaceChange(entryId, "playing", rec.surface.texture, rec.muted);
      }
      this.callbacks.onStateSummaryChange?.();
    } else if (event === "stalled") {
      rec.errorReason = "stalled";
      this.callbacks.onStateSummaryChange?.();
    } else if (event === "error") {
      this.failedVideos += 1;
      rec.errorReason = reason ?? "load_failed";
      rec.unrecoverableWhileNear = rec.errorReason === "codec_unsupported";
      rec.userRequestedPlay = false;
      rec.state = "error";
      this.callbacks.onSurfaceChange(entryId, "error", null, true);
      this.callbacks.onStateSummaryChange?.();
    }
  }

  /**
   * Deliberate user gesture: mute or unmute a video.
   * When unmuting one video, automatically mutes any other playing video so audio stays clean.
   */
  public setMuted(entryId: string, muted: boolean): boolean {
    if (this.destroyed) return true;
    const rec = this.records.get(entryId);
    if (!rec) return true;

    if (!muted) {
      for (const other of this.records.values()) {
        if (other.entry.id !== entryId && !other.muted) {
          other.muted = true;
          if (other.surface) other.surface.muted = true;
          this.callbacks.onSurfaceChange(
            other.entry.id,
            other.state,
            other.state === "playing" || other.state === "paused"
              ? other.surface?.texture ?? null
              : null,
            true,
          );
        }
      }
    }

    rec.muted = muted;
    if (rec.surface) {
      rec.surface.muted = muted;
    }
    this.callbacks.onSurfaceChange(
      rec.entry.id,
      rec.state,
      rec.state === "playing" || rec.state === "paused" ? rec.surface?.texture ?? null : null,
      rec.muted,
    );
    this.callbacks.onStateSummaryChange?.();
    return rec.muted;
  }

  public toggleMute(entryId: string): boolean {
    const rec = this.records.get(entryId);
    if (!rec) return true;
    return this.setMuted(entryId, !rec.muted);
  }

  /**
   * Releases any manual playback pin (e.g., when closing Look Closer modal).
   */
  public clearManualPlay(entryId: string): void {
    const rec = this.records.get(entryId);
    if (!rec) return;
    rec.userRequestedPlay = false;
    this.reconcilePlaybackBudget(false);
    this.callbacks.onStateSummaryChange?.();
  }

  private beginPrepare(
    rec: InternalVideoRecord<TVideoTexture>,
    primedElement: HTMLVideoElement | null,
  ): void {
    const controller = new AbortController();
    const version = rec.loadVersion + 1;
    rec.loadVersion = version;
    rec.loadController = controller;
    rec.state = "preparing";
    rec.errorReason = null;
    this.callbacks.onSurfaceChange(rec.entry.id, "preparing", null, rec.muted);

    void this.loadSurfaceAsync(rec, version, controller, primedElement);
  }

  private async loadSurfaceAsync(
    rec: InternalVideoRecord<TVideoTexture>,
    version: number,
    controller: AbortController,
    primedElement: HTMLVideoElement | null,
  ): Promise<void> {
    let rawResult: VideoSurfaceCreateResult<TVideoTexture> = null;
    try {
      rawResult = await this.factory.createSurface(rec.entry.id, controller.signal, primedElement);
    } catch {
      rawResult = { surface: null, reason: "load_failed" };
    }

    const { surface, reason } = normalizeCreateResult(rawResult);

    // Abort / stale / disposed guard
    if (this.destroyed || controller.signal.aborted || rec.loadVersion !== version) {
      if (surface) {
        try {
          surface.dispose();
        } catch {
          // Ignore cleanup errors
        }
        this.disposedVideos += 1;
      }
      return;
    }

    rec.loadController = null;

    if (!surface) {
      this.failedVideos += 1;
      const errReason = reason ?? "load_failed";
      rec.errorReason = errReason;
      rec.userRequestedPlay = false;
      rec.state = "error";
      if (errReason === "codec_unsupported") {
        rec.unrecoverableWhileNear = true;
      } else {
        rec.autoRetryCount += 1;
        rec.nextRetryAtMs = this.nowFn() + this.config.retryDelayMs * rec.autoRetryCount;
      }
      this.callbacks.onSurfaceChange(rec.entry.id, "error", null, true);
      this.callbacks.onStateSummaryChange?.();
      return;
    }

    // Enforce iOS-safe muted + playsInline startup
    surface.playsInline = true;
    surface.muted = rec.muted;
    rec.surface = surface;
    rec.state = "paused";
    rec.errorReason = null;
    rec.autoRetryCount = 0;
    rec.nextRetryAtMs = 0;
    this.callbacks.onSurfaceChange(rec.entry.id, "paused", surface.texture, rec.muted);

    this.reconcilePlaybackBudget(false);
    this.callbacks.onStateSummaryChange?.();
  }

  /**
   * Selects at most `maxConcurrentPlaying` (<= 2) highest-priority eligible videos to play,
   * pausing any displaced or out-of-range videos BEFORE starting new ones so the global
   * playing count NEVER exceeds 2 at any instant.
   */
  private reconcilePlaybackBudget(fromUserGesture: boolean): boolean {
    let changed = false;

    const eligible: InternalVideoRecord<TVideoTexture>[] = [];
    for (const rec of this.records.values()) {
      const wantPlay =
        rec.surface !== null &&
        !rec.userPaused &&
        (!rec.autoplayBlocked || fromUserGesture) &&
        (rec.userRequestedPlay || rec.distanceM <= this.config.playDistM);

      if (wantPlay) {
        eligible.push(rec);
      } else if (rec.state === "playing") {
        this.pauseRecord(rec);
        changed = true;
      }
    }

    eligible.sort((a, b) => {
      const scoreA =
        (a.userRequestedPlay ? -1000 : 0) +
        (!a.muted ? -500 : 0) +
        (a.entry.isCinemaScreen ? -2.0 : 0) +
        a.distanceM;
      const scoreB =
        (b.userRequestedPlay ? -1000 : 0) +
        (!b.muted ? -500 : 0) +
        (b.entry.isCinemaScreen ? -2.0 : 0) +
        b.distanceM;
      return scoreA - scoreB;
    });

    const allowedIds = new Set<string>(
      eligible.slice(0, this.config.maxConcurrentPlaying).map((r) => r.entry.id),
    );

    // Phase 1: Pause every currently playing video NOT in allowedIds FIRST
    for (const rec of this.records.values()) {
      if (rec.state === "playing" && !allowedIds.has(rec.entry.id)) {
        this.pauseRecord(rec);
        changed = true;
      }
    }

    // Phase 2: Start every allowed video that isn't already playing
    for (const rec of eligible) {
      if (!allowedIds.has(rec.entry.id)) continue;
      if (rec.state !== "playing" && rec.surface) {
        this.startRecordPlayback(rec);
        changed = true;
      }
    }

    let playingCount = 0;
    for (const rec of this.records.values()) {
      if (rec.state === "playing") playingCount += 1;
    }
    if (playingCount > this.peakConcurrentPlaying) {
      this.peakConcurrentPlaying = playingCount;
    }

    return changed;
  }

  private startRecordPlayback(rec: InternalVideoRecord<TVideoTexture>): void {
    const surface = rec.surface;
    if (!surface) return;
    surface.playsInline = true;
    surface.muted = rec.muted;
    rec.state = "playing";
    rec.errorReason = null;
    this.callbacks.onSurfaceChange(rec.entry.id, "playing", surface.texture, rec.muted);

    const version = rec.loadVersion;
    try {
      const promise = surface.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch((err: unknown) => {
          if (this.destroyed || rec.loadVersion !== version) return;
          const reason = classifyPlayRejection(err);
          if (reason === null) return; // Normal AbortError from rapid pause/leave
          rec.userRequestedPlay = false;

          if (reason === "autoplay_blocked") {
            // Keep surface & texture alive; show explicit Play prompt without throwing away the video!
            rec.autoplayBlocked = true;
            rec.errorReason = "autoplay_blocked";
            rec.state = "paused";
            try {
              surface.pause();
            } catch {
              // Ignore pause errors
            }
            this.callbacks.onSurfaceChange(rec.entry.id, "paused", surface.texture, rec.muted);
            this.callbacks.onStateSummaryChange?.();
            return;
          }

          this.failedVideos += 1;
          rec.errorReason = reason;
          if (reason === "codec_unsupported") {
            rec.unrecoverableWhileNear = true;
            rec.state = "error";
            this.callbacks.onSurfaceChange(rec.entry.id, "error", null, true);
          } else {
            rec.state = "paused";
            try {
              surface.pause();
            } catch {
              // Ignore pause errors
            }
            this.callbacks.onSurfaceChange(rec.entry.id, "paused", surface.texture, rec.muted);
          }
          this.callbacks.onStateSummaryChange?.();
        });
      }
    } catch (err) {
      this.failedVideos += 1;
      const reason = classifyPlayRejection(err) ?? "load_failed";
      rec.errorReason = reason;
      rec.state = "error";
      rec.unrecoverableWhileNear = reason === "codec_unsupported";
      this.callbacks.onSurfaceChange(rec.entry.id, "error", null, true);
    }
  }

  private pauseRecord(rec: InternalVideoRecord<TVideoTexture>): void {
    if (rec.surface) {
      try {
        rec.surface.pause();
      } catch {
        // Ignore pause errors
      }
    }
    if (rec.state === "playing") {
      rec.state = "paused";
      this.callbacks.onSurfaceChange(
        rec.entry.id,
        "paused",
        rec.surface?.texture ?? null,
        rec.muted,
      );
    }
  }

  private releaseRecordResources(
    rec: InternalVideoRecord<TVideoTexture>,
    nextState: VideoPlaybackState,
  ): void {
    rec.loadVersion += 1;
    if (rec.loadController) {
      try {
        rec.loadController.abort();
      } catch {
        // Ignore abort errors
      }
      rec.loadController = null;
    }
    rec.muted = true;
    rec.state = nextState;
    // Detach texture from material BEFORE disposing GPU VideoTexture
    this.callbacks.onSurfaceChange(rec.entry.id, nextState, null, true);
    if (rec.surface) {
      try {
        rec.surface.pause();
        rec.surface.dispose();
      } catch {
        // Ignore disposal errors
      }
      rec.surface = null;
      this.disposedVideos += 1;
    }
  }

  public getItem(entryId: string): VideoItemSnapshot | null {
    const rec = this.records.get(entryId);
    if (!rec) return null;
    return {
      id: rec.entry.id,
      isCinemaScreen: Boolean(rec.entry.isCinemaScreen),
      state: rec.state,
      muted: rec.muted,
      distanceM: rec.distanceM,
      userPaused: rec.userPaused,
      hasSurface: rec.surface !== null,
      errorReason: rec.errorReason,
    };
  }

  public getVideoElement(entryId: string): HTMLVideoElement | null {
    return this.records.get(entryId)?.surface?.element ?? null;
  }

  public getAllVideoItems(): VideoItemSnapshot[] {
    return Array.from(this.records.keys(), (id) => this.getItem(id)!).filter(Boolean);
  }

  /**
   * Returns the closest active/nearby video within `controlRadiusM` so the HUD can offer
   * non-intrusive Play/Pause, Mute/Unmute, Retry, and status controls.
   */
  public getNearestControllableVideo(): VideoItemSnapshot | null {
    let best: InternalVideoRecord<TVideoTexture> | null = null;
    for (const rec of this.records.values()) {
      if (rec.entry.hasVideoSource === false) continue;
      if (rec.distanceM > this.config.controlRadiusM && rec.state !== "playing") continue;
      if (!best || rec.distanceM < best.distanceM) {
        best = rec;
      }
    }
    return best ? this.getItem(best.entry.id) : null;
  }

  public getStats(): VideoManagerStats {
    let allocatedVideos = 0;
    let playingVideos = 0;
    let preparingVideos = 0;
    let pausedVideos = 0;
    let unmutedVideoId: string | null = null;

    for (const rec of this.records.values()) {
      if (rec.surface) allocatedVideos += 1;
      if (rec.state === "playing") playingVideos += 1;
      else if (rec.state === "preparing") preparingVideos += 1;
      else if (rec.state === "paused") pausedVideos += 1;
      if (!rec.muted && rec.surface) {
        unmutedVideoId = rec.entry.id;
      }
    }

    return {
      totalVideos: this.records.size,
      allocatedVideos,
      playingVideos,
      peakConcurrentPlaying: this.peakConcurrentPlaying,
      preparingVideos,
      pausedVideos,
      failedVideos: this.failedVideos,
      disposedVideos: this.disposedVideos,
      maxConcurrentPlaying: this.config.maxConcurrentPlaying,
      unmutedVideoId,
    };
  }

  /**
   * Pauses all videos, cancels pending preparations, detaches materials, and releases
   * every `<video>` element and GPU VideoTexture cleanly.
   */
  public disposeAll(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const rec of this.records.values()) {
      this.releaseRecordResources(rec, "far");
    }
  }
}
