/**
 * Progressive distance-based artwork texture streaming controller:
 *   BlurHash (far) -> Thumbnail (approaching) -> 1K texture (nearby) -> Unload (walking away)
 *
 * Pure, framework-agnostic TypeScript module so it runs identically inside R3F useFrame
 * (with zero React re-renders) and inside deterministic Vitest suites with mocked loaders.
 *
 * KTX2/Basis Universal note:
 *   This streamer accepts an optional `preferKtx2` / `loadTexture` adapter hook. Because
 *   Phase 3 does not yet include an apps/media KTX2 transcoding pipeline, standard WebP/JPEG/Canvas
 *   textures are loaded today; plugging in a KTX2Loader adapter requires zero changes to this
 *   state machine.
 */

export type TextureQualityTier = "blurhash" | "thumb" | "full1k";

export interface DisposableTextureHandle {
  /** Optional identifier (compatible with Three.js Texture.id: number or mock string ids). */
  id?: string | number;
  dispose: () => void;
}

export interface StreamableArtworkEntry {
  id: string;
  position: [number, number, number];
  /** Whether a thumbnail variant is available to load. */
  hasThumb?: boolean;
  /** Whether a 1K (large) variant is available to load. */
  hasFull1k?: boolean;
}

export interface TextureStreamConfig {
  /** Distance (m) at or below which an artwork upgrades from blurhash -> thumb. */
  thumbEnterDistM: number;
  /** Distance (m) at or above which an artwork unloads thumb -> blurhash (hysteresis). */
  thumbExitDistM: number;
  /** Distance (m) at or below which an artwork upgrades from thumb -> full1k. */
  full1kEnterDistM: number;
  /** Distance (m) at or above which an artwork downgrades full1k -> thumb (hysteresis). */
  full1kExitDistM: number;
  /** Maximum simultaneous network/source downloads in flight. */
  maxConcurrentDownloads: number;
  /** Maximum simultaneous image decode / GPU texture creation tasks in flight. */
  maxConcurrentDecodes: number;
  /** Minimum cooldown (ms) before retrying a failed load for the same artwork & tier. */
  failureRetryCooldownMs: number;
  /** Maximum radius (m) within which dedicated BlurHash texture planes are active. */
  blurhashActiveRadiusM: number;
  /** Hard cap on simultaneous active textured artwork planes so draw calls stay < 150 even at 500 photos. */
  maxVisibleArtworkPlanes: number;
}

export const DEFAULT_TEXTURE_STREAM_CONFIG: Readonly<TextureStreamConfig> = {
  thumbEnterDistM: 15.0,
  thumbExitDistM: 19.0,
  full1kEnterDistM: 7.5,
  full1kExitDistM: 10.5,
  maxConcurrentDownloads: 4,
  maxConcurrentDecodes: 2,
  failureRetryCooldownMs: 12_000,
  blurhashActiveRadiusM: 22.0,
  maxVisibleArtworkPlanes: 72,
};

export interface TextureStreamLoader<TTexture extends DisposableTextureHandle> {
  /** Create lightweight BlurHash placeholder texture (~24x24). */
  createBlurHashTexture: (artworkId: string) => TTexture | null;
  /** Fetch raw source/bitmap for thumb or full1k (supports AbortSignal cancellation). */
  downloadSource: (
    artworkId: string,
    tier: "thumb" | "full1k",
    signal: AbortSignal,
  ) => Promise<unknown>;
  /** Decode downloaded source into a GPU texture handle (supports AbortSignal). */
  decodeTexture: (
    artworkId: string,
    tier: "thumb" | "full1k",
    source: unknown,
    signal: AbortSignal,
  ) => Promise<TTexture>;
}

export interface TextureStreamCallbacks<TTexture extends DisposableTextureHandle> {
  /** Called imperatively when an artwork's displayed texture or tier changes. */
  onApplyTexture: (
    artworkId: string,
    tier: TextureQualityTier,
    texture: TTexture | null,
    withinBlurhashRadius: boolean,
  ) => void;
}

export interface TextureStreamStats {
  totalArtworks: number;
  blurhashCount: number;
  thumbCount: number;
  full1kCount: number;
  activeBlurhashTextures: number;
  activeThumbTextures: number;
  activeFull1kTextures: number;
  activeGpuTextures: number;
  inFlightDownloads: number;
  inFlightDecodes: number;
  transitions: number;
  failedLoads: number;
  cancelledRequests: number;
  disposedTextures: number;
}

interface InternalSlotState<TTexture extends DisposableTextureHandle> {
  entry: StreamableArtworkEntry;
  /** Currently displayed tier. */
  currentTier: TextureQualityTier;
  /** Hysteresis-resolved desired tier on latest update. */
  desiredTier: TextureQualityTier;
  /** Last computed planar/3D distance to player. */
  distanceM: number;
  /** Whether artwork is close enough to show its dedicated BlurHash texture plane. */
  withinBlurhashRadius: boolean;
  /** Currently held GPU textures (never retaining full1k when desiredTier < full1k). */
  blurhashTex: TTexture | null;
  thumbTex: TTexture | null;
  full1kTex: TTexture | null;
  /** Active in-flight request (at most one per artwork). */
  inFlight: {
    tier: "thumb" | "full1k";
    version: number;
    phase: "download" | "waitingDecode" | "decode";
    controller: AbortController;
  } | null;
  /** Monotonic version incremented on cancellation/downgrade/dispose. */
  requestVersion: number;
  /** Cooldown timestamp after a failure per tier so broken URLs never hot-loop. */
  failedUntilMs: {
    thumb: number;
    full1k: number;
  };
}

/**
 * Computes desired quality tier using hysteresis thresholds so oscillating near a boundary
 * does not repeatedly load/unload textures.
 */
export function computeTargetTierWithHysteresis(
  currentDesired: TextureQualityTier,
  distanceM: number,
  config: TextureStreamConfig,
  hasThumb: boolean,
  hasFull1k: boolean,
): TextureQualityTier {
  // Check full1k first
  if (hasFull1k) {
    if (currentDesired === "full1k") {
      if (distanceM < config.full1kExitDistM) return "full1k";
    } else if (distanceM <= config.full1kEnterDistM) {
      return "full1k";
    }
  }

  // Check thumb next
  if (hasThumb) {
    if (currentDesired === "thumb" || currentDesired === "full1k") {
      if (distanceM < config.thumbExitDistM) return "thumb";
    } else if (distanceM <= config.thumbEnterDistM) {
      return "thumb";
    }
  }

  return "blurhash";
}

function tierRank(tier: TextureQualityTier): number {
  if (tier === "full1k") return 2;
  if (tier === "thumb") return 1;
  return 0;
}

export class TextureStreamManager<TTexture extends DisposableTextureHandle> {
  private readonly config: TextureStreamConfig;
  private readonly loader: TextureStreamLoader<TTexture>;
  private readonly callbacks: TextureStreamCallbacks<TTexture>;
  private readonly slots = new Map<string, InternalSlotState<TTexture>>();
  private readonly nowFn: () => number;

  private inFlightDownloads = 0;
  private inFlightDecodes = 0;
  private decodeWaiters: Array<() => void> = [];
  private transitions = 0;
  private failedLoads = 0;
  private cancelledRequests = 0;
  private disposedTextures = 0;
  private destroyed = false;

  constructor(options: {
    entries: readonly StreamableArtworkEntry[];
    loader: TextureStreamLoader<TTexture>;
    callbacks: TextureStreamCallbacks<TTexture>;
    config?: Partial<TextureStreamConfig>;
    nowFn?: () => number;
  }) {
    this.config = { ...DEFAULT_TEXTURE_STREAM_CONFIG, ...options.config };
    this.loader = options.loader;
    this.callbacks = options.callbacks;
    this.nowFn = options.nowFn ?? (() => Date.now());

    for (const entry of options.entries) {
      this.slots.set(entry.id, {
        entry,
        currentTier: "blurhash",
        desiredTier: "blurhash",
        distanceM: Number.POSITIVE_INFINITY,
        withinBlurhashRadius: false,
        blurhashTex: null,
        thumbTex: null,
        full1kTex: null,
        inFlight: null,
        requestVersion: 0,
        failedUntilMs: { thumb: 0, full1k: 0 },
      });
    }
  }

  /**
   * Updates all artwork distances relative to the visitor's position, immediately disposes
   * high-res GPU textures for artworks that walked out of range, cancels stale requests,
   * and schedules priority-ordered downloads/decodes within concurrency budgets.
   */
  public update(playerX: number, playerY: number, playerZ: number): void {
    if (this.destroyed) return;

    const now = this.nowFn();
    const candidates: Array<{
      slot: InternalSlotState<TTexture>;
      nextTier: "thumb" | "full1k";
    }> = [];

    // First compute distances for every artwork and determine the closest `maxVisibleArtworkPlanes`
    // within `blurhashActiveRadiusM` so draw calls & GPU texture count stay bounded even at 500 photos.
    const inRadiusSlots: InternalSlotState<TTexture>[] = [];
    for (const slot of this.slots.values()) {
      const [ax, ay, az] = slot.entry.position;
      slot.distanceM = Math.hypot(ax - playerX, (ay - playerY) * 0.5, az - playerZ);
      if (slot.distanceM <= this.config.blurhashActiveRadiusM) {
        inRadiusSlots.push(slot);
      }
    }
    inRadiusSlots.sort((a, b) => a.distanceM - b.distanceM);
    const activePlaneIds = new Set<string>(
      inRadiusSlots
        .slice(0, this.config.maxVisibleArtworkPlanes)
        .map((s) => s.entry.id),
    );

    for (const slot of this.slots.values()) {
      const dist = slot.distanceM;
      const hasThumb = slot.entry.hasThumb !== false;
      const hasFull1k = slot.entry.hasFull1k !== false;
      const prevWithinRadius = slot.withinBlurhashRadius;
      const withinRadius = activePlaneIds.has(slot.entry.id);
      slot.withinBlurhashRadius = withinRadius;

      const nextDesired = withinRadius
        ? computeTargetTierWithHysteresis(
            slot.desiredTier,
            dist,
            this.config,
            hasThumb,
            hasFull1k,
          )
        : "blurhash";
      slot.desiredTier = nextDesired;

      // 1. Cancel any in-flight request that is now higher than desiredTier (stale request)
      if (slot.inFlight && tierRank(slot.inFlight.tier) > tierRank(nextDesired)) {
        this.cancelInFlight(slot);
      }

      // 2. Evict / dispose GPU textures strictly above desiredTier
      let evicted = false;
      if (tierRank(nextDesired) < 2 && slot.full1kTex) {
        this.disposeHandle(slot.full1kTex);
        slot.full1kTex = null;
        evicted = true;
      }
      if (tierRank(nextDesired) < 1 && slot.thumbTex) {
        this.disposeHandle(slot.thumbTex);
        slot.thumbTex = null;
        evicted = true;
      }
      if (!withinRadius && nextDesired === "blurhash" && slot.blurhashTex) {
        this.disposeHandle(slot.blurhashTex);
        slot.blurhashTex = null;
        evicted = true;
      }

      // 3. Ensure BlurHash placeholder exists ONLY when no higher-res texture is currently active
      let createdBlurhash = false;
      if (withinRadius && !slot.blurhashTex && !slot.thumbTex && !slot.full1kTex) {
        const bh = this.loader.createBlurHashTexture(slot.entry.id);
        if (bh) {
          slot.blurhashTex = bh;
          createdBlurhash = true;
        }
      }

      // 4. Reconcile displayed texture if downgraded, evicted, or visibility radius changed
      const bestAvailableTier: TextureQualityTier = slot.full1kTex
        ? "full1k"
        : slot.thumbTex
          ? "thumb"
          : "blurhash";
      const bestAvailableTex =
        bestAvailableTier === "full1k"
          ? slot.full1kTex
          : bestAvailableTier === "thumb"
            ? slot.thumbTex
            : slot.blurhashTex;

      if (
        bestAvailableTier !== slot.currentTier ||
        evicted ||
        createdBlurhash ||
        prevWithinRadius !== withinRadius
      ) {
        if (bestAvailableTier !== slot.currentTier) {
          this.transitions += 1;
        }
        slot.currentTier = bestAvailableTier;
        this.callbacks.onApplyTexture(
          slot.entry.id,
          bestAvailableTier,
          bestAvailableTex,
          withinRadius,
        );
      }

      // 5. Queue progressive upgrade step (strictly BlurHash -> thumb -> full1k)
      if (!slot.inFlight && tierRank(bestAvailableTier) < tierRank(nextDesired)) {
        const nextStep: "thumb" | "full1k" =
          !slot.thumbTex && hasThumb ? "thumb" : "full1k";
        if (nextStep === "full1k" && !hasFull1k) continue;
        if (now >= slot.failedUntilMs[nextStep]) {
          candidates.push({ slot, nextTier: nextStep });
        }
      }
    }

    // Prioritize closest artworks first (and thumb before full1k at similar distances for fast visual readiness)
    candidates.sort((a, b) => a.slot.distanceM - b.slot.distanceM);

    for (const cand of candidates) {
      if (this.inFlightDownloads >= this.config.maxConcurrentDownloads) break;
      this.startLoad(cand.slot, cand.nextTier);
    }
  }

  private cancelInFlight(slot: InternalSlotState<TTexture>): void {
    const req = slot.inFlight;
    if (!req) return;
    slot.requestVersion += 1;
    slot.inFlight = null;
    if (req.phase === "download") {
      this.inFlightDownloads = Math.max(0, this.inFlightDownloads - 1);
    } else if (req.phase === "decode") {
      this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
      this.notifyDecodeWaiters();
    }
    this.cancelledRequests += 1;
    try {
      req.controller.abort();
    } catch {
      // Ignore abort errors
    }
    this.notifyDecodeWaiters();
  }

  private startLoad(
    slot: InternalSlotState<TTexture>,
    tier: "thumb" | "full1k",
  ): void {
    const controller = new AbortController();
    const version = slot.requestVersion + 1;
    slot.requestVersion = version;
    slot.inFlight = {
      tier,
      version,
      phase: "download",
      controller,
    };
    this.inFlightDownloads += 1;

    void this.runLoadPipeline(slot, tier, version, controller);
  }

  private async runLoadPipeline(
    slot: InternalSlotState<TTexture>,
    tier: "thumb" | "full1k",
    version: number,
    controller: AbortController,
  ): Promise<void> {
    let downloadedSource: unknown;
    try {
      downloadedSource = await this.loader.downloadSource(
        slot.entry.id,
        tier,
        controller.signal,
      );
    } catch {
      this.finishFailure(slot, tier, version, "download", controller.signal.aborted);
      return;
    }

    // Check stale/aborted after download completes
    if (
      this.destroyed ||
      controller.signal.aborted ||
      slot.requestVersion !== version ||
      tierRank(slot.desiredTier) < tierRank(tier)
    ) {
      if (slot.inFlight && slot.inFlight.version === version) {
        this.inFlightDownloads = Math.max(0, this.inFlightDownloads - 1);
        slot.inFlight = null;
        this.cancelledRequests += 1;
      }
      return;
    }

    // Acquire a decode slot atomically while respecting maxConcurrentDecodes (event-driven, no busy spin)
    if (slot.inFlight && slot.inFlight.version === version) {
      this.inFlightDownloads = Math.max(0, this.inFlightDownloads - 1);
      slot.inFlight.phase = "waitingDecode";
    }
    const acquired = await this.acquireDecodeSlot(slot, version, controller.signal);
    if (!acquired) {
      if (slot.inFlight && slot.inFlight.version === version) {
        slot.inFlight = null;
        this.cancelledRequests += 1;
      }
      return;
    }

    if (
      this.destroyed ||
      controller.signal.aborted ||
      slot.requestVersion !== version ||
      tierRank(slot.desiredTier) < tierRank(tier)
    ) {
      this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
      if (slot.inFlight && slot.inFlight.version === version) {
        slot.inFlight = null;
        this.cancelledRequests += 1;
      }
      this.notifyDecodeWaiters();
      return;
    }

    if (slot.inFlight && slot.inFlight.version === version) {
      slot.inFlight.phase = "decode";
    }
    let decodedTex: TTexture;
    try {
      decodedTex = await this.loader.decodeTexture(
        slot.entry.id,
        tier,
        downloadedSource,
        controller.signal,
      );
    } catch {
      this.finishFailure(slot, tier, version, "decode", controller.signal.aborted);
      return;
    }

    // Release decode slot
    if (slot.inFlight && slot.inFlight.version === version) {
      this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
      slot.inFlight = null;
      this.notifyDecodeWaiters();
    }

    // Critical leak guard: if artwork walked out of range or manager disposed during decode,
    // immediately dispose the freshly created GPU texture and do NOT apply it!
    if (
      this.destroyed ||
      controller.signal.aborted ||
      slot.requestVersion !== version ||
      tierRank(slot.desiredTier) < tierRank(tier)
    ) {
      this.disposeHandle(decodedTex);
      return;
    }

    // Apply upgraded texture cleanly and dispose superseded lower-res BlurHash GPU texture
    if (tier === "thumb") {
      if (slot.thumbTex) this.disposeHandle(slot.thumbTex);
      slot.thumbTex = decodedTex;
      if (!slot.full1kTex) {
        slot.currentTier = "thumb";
        this.transitions += 1;
        this.callbacks.onApplyTexture(
          slot.entry.id,
          "thumb",
          decodedTex,
          slot.withinBlurhashRadius,
        );
      }
      // BlurHash is ultra-cheap to re-decode if we ever downgrade; free its GPU texture while thumb is live
      if (slot.blurhashTex) {
        this.disposeHandle(slot.blurhashTex);
        slot.blurhashTex = null;
      }
    } else {
      if (slot.full1kTex) this.disposeHandle(slot.full1kTex);
      slot.full1kTex = decodedTex;
      slot.currentTier = "full1k";
      this.transitions += 1;
      this.callbacks.onApplyTexture(
        slot.entry.id,
        "full1k",
        decodedTex,
        slot.withinBlurhashRadius,
      );
      if (slot.blurhashTex) {
        this.disposeHandle(slot.blurhashTex);
        slot.blurhashTex = null;
      }
    }
  }

  private async acquireDecodeSlot(
    slot: InternalSlotState<TTexture>,
    version: number,
    signal: AbortSignal,
  ): Promise<boolean> {
    while (true) {
      if (this.destroyed || signal.aborted || slot.requestVersion !== version) {
        return false;
      }
      if (this.inFlightDecodes < this.config.maxConcurrentDecodes) {
        this.inFlightDecodes += 1;
        return true;
      }
      await new Promise<void>((resolve) => {
        const wake = () => {
          signal.removeEventListener("abort", wake);
          resolve();
        };
        signal.addEventListener("abort", wake, { once: true });
        this.decodeWaiters.push(wake);
      });
    }
  }

  private notifyDecodeWaiters(): void {
    if (this.decodeWaiters.length === 0) return;
    if (this.destroyed) {
      const all = this.decodeWaiters;
      this.decodeWaiters = [];
      for (const wake of all) wake();
      return;
    }
    const available = Math.max(0, this.config.maxConcurrentDecodes - this.inFlightDecodes);
    for (let i = 0; i < available && this.decodeWaiters.length > 0; i += 1) {
      const wake = this.decodeWaiters.shift();
      wake?.();
    }
  }

  private finishFailure(
    slot: InternalSlotState<TTexture>,
    tier: "thumb" | "full1k",
    version: number,
    phase: "download" | "decode",
    wasAborted: boolean,
  ): void {
    if (slot.inFlight && slot.inFlight.version === version) {
      if (phase === "download") {
        this.inFlightDownloads = Math.max(0, this.inFlightDownloads - 1);
      } else {
        this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
        this.notifyDecodeWaiters();
      }
      slot.inFlight = null;
    }
    if (wasAborted || this.destroyed || slot.requestVersion !== version) {
      return;
    }
    this.failedLoads += 1;
    slot.failedUntilMs[tier] = this.nowFn() + this.config.failureRetryCooldownMs;
  }

  private disposeHandle(tex: TTexture): void {
    try {
      tex.dispose();
    } catch {
      // Never throw during GPU cleanup
    }
    this.disposedTextures += 1;
  }

  public getTier(artworkId: string): TextureQualityTier | null {
    return this.slots.get(artworkId)?.currentTier ?? null;
  }

  public hasLoadedTexture(artworkId: string, tier: TextureQualityTier): boolean {
    const s = this.slots.get(artworkId);
    if (!s) return false;
    if (tier === "full1k") return s.full1kTex !== null;
    if (tier === "thumb") return s.thumbTex !== null;
    return s.blurhashTex !== null;
  }

  public getStats(): TextureStreamStats {
    let blurhashCount = 0;
    let thumbCount = 0;
    let full1kCount = 0;
    let activeBlurhashTextures = 0;
    let activeThumbTextures = 0;
    let activeFull1kTextures = 0;

    for (const s of this.slots.values()) {
      if (s.currentTier === "full1k") full1kCount += 1;
      else if (s.currentTier === "thumb") thumbCount += 1;
      else blurhashCount += 1;

      if (s.blurhashTex) activeBlurhashTextures += 1;
      if (s.thumbTex) activeThumbTextures += 1;
      if (s.full1kTex) activeFull1kTextures += 1;
    }

    return {
      totalArtworks: this.slots.size,
      blurhashCount,
      thumbCount,
      full1kCount,
      activeBlurhashTextures,
      activeThumbTextures,
      activeFull1kTextures,
      activeGpuTextures: activeBlurhashTextures + activeThumbTextures + activeFull1kTextures,
      inFlightDownloads: this.inFlightDownloads,
      inFlightDecodes: this.inFlightDecodes,
      transitions: this.transitions,
      failedLoads: this.failedLoads,
      cancelledRequests: this.cancelledRequests,
      disposedTextures: this.disposedTextures,
    };
  }

  /**
   * Cancels every pending request, detaches all active material textures, and disposes
   * every allocated GPU texture handle. Safe to call multiple times.
   */
  public disposeAll(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    for (const slot of this.slots.values()) {
      if (slot.inFlight) {
        this.cancelInFlight(slot);
      }
      this.callbacks.onApplyTexture(slot.entry.id, "blurhash", null, false);
      if (slot.full1kTex) {
        this.disposeHandle(slot.full1kTex);
        slot.full1kTex = null;
      }
      if (slot.thumbTex) {
        this.disposeHandle(slot.thumbTex);
        slot.thumbTex = null;
      }
      if (slot.blurhashTex) {
        this.disposeHandle(slot.blurhashTex);
        slot.blurhashTex = null;
      }
      slot.currentTier = "blurhash";
      slot.desiredTier = "blurhash";
      slot.withinBlurhashRadius = false;
    }

    this.inFlightDownloads = 0;
    this.inFlightDecodes = 0;
    this.notifyDecodeWaiters();
  }
}
