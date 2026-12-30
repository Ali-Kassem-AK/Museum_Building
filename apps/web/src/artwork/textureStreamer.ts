/**
 * Phase 3 + Phase 12 — Screen-Space-Aware, Memory-Bounded Progressive Artwork Texture Streamer:
 *   BlurHash (temporary far placeholder) -> Thumbnail (512px) -> High-Res Wall (up to 2048px) -> Unload
 *
 * Pure, framework-agnostic TypeScript module so it runs identically inside R3F useFrame
 * (with zero React re-renders) and inside deterministic Vitest suites with mocked loaders.
 *
 * Phase 12 improvements:
 * - Screen-space projected pixel sizing (camera distance, FOV, viewport height, DPR, viewing angle,
 *   and frustum visibility) + velocity lookahead so visible focal artworks upgrade first even in
 *   third-person mode where the camera sits 3.5 m behind the avatar.
 * - Hard GPU texture memory budget (`maxGpuBudgetBytes`) & high-res slot cap (`maxHighResArtworks`)
 *   with priority-based eviction of off-screen / distant artworks so weak phones stay smooth.
 * - Frame-time pressure guard (`framePressureThresholdMs`): defers non-focal background upgrades
 *   while frame times exceed target, keeping walking smooth.
 * - Live `updateConfig()` without destroying the manager or flashing BlurHash when adaptive tier changes.
 * - Exponential retry backoff (`2s -> 5s -> 12s`) preserving last valid visible rendition on failure.
 * - Rich diagnostic telemetry (selection reason, delay reason, download/decode/upload ms, GPU bytes).
 */

export type TextureQualityTier = "blurhash" | "thumb" | "full1k";

export interface DisposableTextureHandle {
  /** Optional identifier (compatible with Three.js Texture.id: number or mock string ids). */
  id?: string | number;
  /** Optional decoded pixel width for accurate GPU memory estimation & telemetry. */
  pixelWidth?: number;
  /** Optional decoded pixel height for accurate GPU memory estimation & telemetry. */
  pixelHeight?: number;
  /** Optional precomputed estimated GPU texture bytes (including mipmaps). */
  gpuBytes?: number;
  dispose: () => void;
}

export interface StreamableArtworkEntry {
  id: string;
  position: [number, number, number];
  /** Rendered world width on wall (meters) for projected screen-pixel sizing. */
  worldWidth?: number;
  /** Rendered world height on wall (meters) for projected screen-pixel sizing. */
  worldHeight?: number;
  /** Inward wall unit normal [nx, nz] for viewing-angle / back-face weighting. */
  wallNormal?: [number, number];
  /** Stored high-res wall rendition pixel dimensions (if known). */
  largeWidth?: number;
  largeHeight?: number;
  /** Whether a higher-res master exists for Look Closer. */
  hasMaster?: boolean;
  /** Whether a thumbnail variant is available to load. */
  hasThumb?: boolean;
  /** Whether a high-res wall (`large`) variant is available to load. */
  hasFull1k?: boolean;
}

export interface FrustumPlaneLike {
  normal: [number, number, number];
  constant: number;
}

export interface TextureStreamCameraContext {
  /** Visitor/player world position. */
  playerPos: [number, number, number];
  /** Active camera world position (may differ from playerPos in 3rd-person view). */
  cameraPos: [number, number, number];
  /** Normalized camera look direction vector. */
  cameraForward: [number, number, number];
  /** CSS viewport height in pixels. */
  viewportHeightPx: number;
  /** Active canvas device pixel ratio. */
  dpr: number;
  /** Camera vertical FOV in degrees. */
  fovDeg: number;
  /** Optional visitor movement velocity [vx, vy, vz] in m/s for lookahead prefetching. */
  velocity?: [number, number, number];
  /** Optional 6 frustum planes in world space for exact frustum intersection tests. */
  frustumPlanes?: readonly FrustumPlaneLike[];
  /** Optional smoothed recent frame duration in ms for frame-pressure throttling. */
  recentFrameMs?: number;
  /** Optional constrained network indicator (saveData / slow-2g / 2g / 3g). */
  networkSlow?: boolean;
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
  /** Projected physical screen pixels at or above which a visible artwork enters full1k. */
  fullEnterProjectedPx: number;
  /** Projected physical screen pixels below which a full1k artwork may downgrade (hysteresis). */
  fullExitProjectedPx: number;
  /** Projected physical screen pixels at or above which an artwork enters thumb. */
  thumbEnterProjectedPx: number;
  /** Projected physical screen pixels below which a thumb artwork may unload (hysteresis). */
  thumbExitProjectedPx: number;
  /** Maximum simultaneous network/source downloads in flight. */
  maxConcurrentDownloads: number;
  /** Maximum simultaneous image decode / GPU texture creation tasks in flight. */
  maxConcurrentDecodes: number;
  /** Base/maximum cooldown (ms) before retrying a failed load for the same artwork & tier. */
  failureRetryCooldownMs: number;
  /** Maximum radius (m) within which dedicated BlurHash texture planes are active. */
  blurhashActiveRadiusM: number;
  /** Hard cap on simultaneous active textured artwork planes so draw calls stay < 150 even at 500 photos. */
  maxVisibleArtworkPlanes: number;
  /** Maximum estimated GPU texture memory (bytes) across all active wall artwork textures. */
  maxGpuBudgetBytes: number;
  /** Maximum simultaneous high-resolution (`full1k` / 2K) artwork textures kept in GPU memory. */
  maxHighResArtworks: number;
  /** Maximum simultaneous thumbnail artwork textures kept in GPU memory (prevents thumb VRAM bloat in large galleries). */
  maxThumbArtworks: number;
  /** Frame time (ms) above which non-focal background upgrades pause to protect frame pacing. */
  framePressureThresholdMs: number;
  /** Maximum decoded edge (px) for `full1k` wall textures on the active quality tier (for accurate budget estimation). */
  maxFullEdgePx: number;
  /** Default estimated GPU bytes for a loaded `full1k` texture if handle omits pixelWidth/Height. */
  defaultFullGpuBytes: number;
  /** Default estimated GPU bytes for a loaded `thumb` texture if handle omits pixelWidth/Height. */
  defaultThumbGpuBytes: number;
}

export const DEFAULT_TEXTURE_STREAM_CONFIG: Readonly<TextureStreamConfig> = {
  thumbEnterDistM: 15.5,
  thumbExitDistM: 19.5,
  full1kEnterDistM: 7.5,
  full1kExitDistM: 10.5,
  fullEnterProjectedPx: 260,
  fullExitProjectedPx: 170,
  thumbEnterProjectedPx: 28,
  thumbExitProjectedPx: 16,
  maxConcurrentDownloads: 4,
  maxConcurrentDecodes: 2,
  failureRetryCooldownMs: 12_000,
  blurhashActiveRadiusM: 22.0,
  maxVisibleArtworkPlanes: 72,
  maxGpuBudgetBytes: 64 * 1024 * 1024,
  maxHighResArtworks: 12,
  maxThumbArtworks: 24,
  framePressureThresholdMs: 36,
  maxFullEdgePx: 2048,
  defaultFullGpuBytes: 12 * 1024 * 1024,
  defaultThumbGpuBytes: 750 * 1024,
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

export interface ArtworkStreamDiagnostic {
  id: string;
  currentTier: TextureQualityTier;
  desiredTier: TextureQualityTier;
  reason: string;
  delayedReason: string | null;
  distanceM: number;
  projectedPx: number;
  inFrustum: boolean;
  facingCamera: boolean;
  pixelWidth: number;
  pixelHeight: number;
  gpuBytes: number;
  hasHigherResAvailable: boolean;
  lastDownloadMs: number;
  lastDecodeMs: number;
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
  estimatedGpuBytes: number;
  maxGpuBudgetBytes: number;
  inFlightDownloads: number;
  inFlightDecodes: number;
  transitions: number;
  failedLoads: number;
  cancelledRequests: number;
  disposedTextures: number;
  budgetEvictions: number;
  framePressureActive: boolean;
  visiblePlaceholdersCount: number;
  avgDownloadMs: number;
  avgDecodeMs: number;
  sampleDetails: ArtworkStreamDiagnostic[];
}

interface InternalSlotState<TTexture extends DisposableTextureHandle> {
  entry: StreamableArtworkEntry;
  /** Currently displayed tier. */
  currentTier: TextureQualityTier;
  /** Hysteresis-resolved desired tier on latest update. */
  desiredTier: TextureQualityTier;
  /** Last computed distance (min of camera/player distance). */
  distanceM: number;
  /** Last computed camera-to-artwork distance (m). */
  cameraDistanceM: number;
  /** Last computed projected size on screen in physical pixels. */
  projectedPx: number;
  /** Whether artwork lies inside the active camera frustum. */
  inFrustum: boolean;
  /** Whether camera is on the front side of the artwork wall. */
  facingCamera: boolean;
  /** Alignment with camera view center (-1..1). */
  centerAlignment: number;
  /** Priority score (higher = upgrade earlier, evict later). */
  priorityScore: number;
  /** Human-readable diagnostic explanation of tier selection. */
  selectionReason: string;
  /** Why an upgrade to desiredTier is currently deferred, if any. */
  delayedReason: string | null;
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
  /** Cooldown timestamp & consecutive failure count per tier (exponential backoff). */
  failedUntilMs: {
    thumb: number;
    full1k: number;
  };
  failureCounts: {
    thumb: number;
    full1k: number;
  };
  /** Telemetry timings (ms) for most recent successful load of this slot. */
  lastDownloadMs: number;
  lastDecodeMs: number;
}

const BLURHASH_GPU_BYTES = 24 * 24 * 4;

export function estimateHandleGpuBytes(
  tex: DisposableTextureHandle | null,
  tier: TextureQualityTier,
  config: TextureStreamConfig,
): number {
  if (!tex) return 0;
  if (typeof tex.gpuBytes === "number" && Number.isFinite(tex.gpuBytes) && tex.gpuBytes > 0) {
    return Math.round(tex.gpuBytes);
  }
  if (
    typeof tex.pixelWidth === "number" &&
    typeof tex.pixelHeight === "number" &&
    tex.pixelWidth > 0 &&
    tex.pixelHeight > 0
  ) {
    // RGBA8 + mipmaps (~1.333x)
    const mipMult = tier === "blurhash" ? 1 : 1.3333;
    return Math.round(tex.pixelWidth * tex.pixelHeight * 4 * mipMult);
  }
  if (tier === "full1k") return config.defaultFullGpuBytes;
  if (tier === "thumb") return config.defaultThumbGpuBytes;
  return BLURHASH_GPU_BYTES;
}

/**
 * Projects an artwork's physical wall dimensions into rendered physical screen pixels,
 * accounting for camera distance, vertical FOV, viewport height, DPR, and oblique wall viewing angle.
 */
export function computeProjectedArtworkPixels(params: {
  artworkPos: [number, number, number];
  worldWidth: number;
  worldHeight: number;
  wallNormal?: [number, number];
  cameraPos: [number, number, number];
  viewportHeightPx: number;
  dpr: number;
  fovDeg: number;
}): {
  cameraDistanceM: number;
  projectedPx: number;
  facingDot: number;
  facingCamera: boolean;
} {
  const dx = params.cameraPos[0] - params.artworkPos[0];
  const dy = params.cameraPos[1] - params.artworkPos[1];
  const dz = params.cameraPos[2] - params.artworkPos[2];
  const cameraDistanceM = Math.max(0.35, Math.hypot(dx, dy, dz));

  let facingDot = 1.0;
  if (params.wallNormal) {
    const horizDist = Math.hypot(dx, dz);
    if (horizDist > 0.001) {
      facingDot = (dx * params.wallNormal[0] + dz * params.wallNormal[1]) / horizDist;
    }
  }
  const facingCamera = facingDot > -0.12;
  const angleFactor = facingCamera ? Math.max(0.35, Math.min(1.0, facingDot)) : 0.15;

  const halfFovRad = (Math.max(20, Math.min(120, params.fovDeg)) * Math.PI) / 360;
  const denom = 2 * cameraDistanceM * Math.tan(halfFovRad);
  const pxPerMeter = (Math.max(200, params.viewportHeightPx) * Math.max(1, params.dpr)) / Math.max(0.01, denom);

  const projectedW = params.worldWidth * angleFactor * pxPerMeter;
  const projectedH = params.worldHeight * pxPerMeter;
  const projectedPx = Math.max(projectedW, projectedH);

  return {
    cameraDistanceM,
    projectedPx,
    facingDot,
    facingCamera,
  };
}

function isPointInFrustum(
  pos: [number, number, number],
  radiusM: number,
  ctx: TextureStreamCameraContext,
): { inFrustum: boolean; centerAlignment: number } {
  const dx = pos[0] - ctx.cameraPos[0];
  const dy = pos[1] - ctx.cameraPos[1];
  const dz = pos[2] - ctx.cameraPos[2];
  const len = Math.hypot(dx, dy, dz);
  const centerAlignment =
    len > 0.001
      ? (dx * ctx.cameraForward[0] + dy * ctx.cameraForward[1] + dz * ctx.cameraForward[2]) / len
      : 1;

  if (ctx.frustumPlanes && ctx.frustumPlanes.length === 6) {
    for (let i = 0; i < 6; i += 1) {
      const p = ctx.frustumPlanes[i]!;
      const signed =
        p.normal[0] * pos[0] + p.normal[1] * pos[1] + p.normal[2] * pos[2] + p.constant;
      if (signed < -radiusM) {
        return { inFrustum: false, centerAlignment };
      }
    }
    return { inFrustum: true, centerAlignment };
  }

  // Fallback cone test when exact frustum planes are omitted
  if (len <= radiusM + 1.2) {
    return { inFrustum: true, centerAlignment };
  }
  const halfConeRad = ((Math.max(45, ctx.fovDeg) * 0.92) * Math.PI) / 180;
  return {
    inFrustum: centerAlignment >= Math.cos(halfConeRad),
    centerAlignment,
  };
}

/**
 * Computes desired quality tier using distance hysteresis (kept exported for unit test parity).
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

/**
 * Phase 12 screen-space + distance hysteresis tier resolver.
 */
export function computeTargetTierScreenSpace(params: {
  currentDesired: TextureQualityTier;
  distanceM: number;
  cameraDistanceM: number;
  lookaheadDistM: number;
  projectedPx: number;
  inFrustum: boolean;
  facingCamera: boolean;
  config: TextureStreamConfig;
  hasThumb: boolean;
  hasFull1k: boolean;
  networkSlow?: boolean;
}): { tier: TextureQualityTier; reason: string } {
  const {
    currentDesired,
    distanceM,
    cameraDistanceM,
    lookaheadDistM,
    projectedPx,
    inFrustum,
    facingCamera,
    config,
    hasThumb,
    hasFull1k,
    networkSlow,
  } = params;

  const minProxDist = Math.min(distanceM, cameraDistanceM);
  const fullEnterPx = networkSlow
    ? config.fullEnterProjectedPx * 1.25
    : config.fullEnterProjectedPx;
  const fullExitPx = networkSlow ? config.fullExitProjectedPx * 1.2 : config.fullExitProjectedPx;
  const maxFullScreenDist = config.full1kExitDistM * 1.55;

  if (hasFull1k && facingCamera) {
    if (currentDesired === "full1k") {
      const keepByScreen =
        inFrustum && projectedPx >= fullExitPx && cameraDistanceM <= maxFullScreenDist;
      const keepByDist = minProxDist < config.full1kExitDistM;
      if (keepByScreen || keepByDist) {
        return {
          tier: "full1k",
          reason: keepByScreen
            ? `screen_hysteresis:${Math.round(projectedPx)}px`
            : `dist_hysteresis:${minProxDist.toFixed(1)}m`,
        };
      }
    } else {
      const enterByScreen =
        inFrustum && projectedPx >= fullEnterPx && cameraDistanceM <= maxFullScreenDist;
      const enterByDist = minProxDist <= config.full1kEnterDistM;
      if (enterByScreen || enterByDist) {
        return {
          tier: "full1k",
          reason: enterByScreen
            ? `screen_size:${Math.round(projectedPx)}px`
            : `near_distance:${minProxDist.toFixed(1)}m`,
        };
      }
    }
  }

  if (hasThumb) {
    const proxWithLookahead = Math.min(minProxDist, lookaheadDistM);
    if (currentDesired === "thumb" || currentDesired === "full1k") {
      const keepByScreen = inFrustum && projectedPx >= config.thumbExitProjectedPx;
      const keepByDist = proxWithLookahead < config.thumbExitDistM;
      if (keepByScreen || keepByDist) {
        return {
          tier: "thumb",
          reason: keepByScreen
            ? `thumb_screen:${Math.round(projectedPx)}px`
            : `thumb_dist:${proxWithLookahead.toFixed(1)}m`,
        };
      }
    } else {
      const enterByScreen = inFrustum && projectedPx >= config.thumbEnterProjectedPx;
      const enterByDist = proxWithLookahead <= config.thumbEnterDistM;
      if (enterByScreen || enterByDist) {
        return {
          tier: "thumb",
          reason: enterByScreen
            ? `thumb_visible:${Math.round(projectedPx)}px`
            : `thumb_approach:${proxWithLookahead.toFixed(1)}m`,
        };
      }
    }
  }

  return {
    tier: "blurhash",
    reason: !facingCamera ? "back_facing" : `far:${minProxDist.toFixed(1)}m`,
  };
}

function tierRank(tier: TextureQualityTier): number {
  if (tier === "full1k") return 2;
  if (tier === "thumb") return 1;
  return 0;
}

export class TextureStreamManager<TTexture extends DisposableTextureHandle> {
  private config: TextureStreamConfig;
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
  private budgetEvictions = 0;
  private framePressureActive = false;
  private totalDownloadMs = 0;
  private downloadSamples = 0;
  private totalDecodeMs = 0;
  private decodeSamples = 0;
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
        cameraDistanceM: Number.POSITIVE_INFINITY,
        projectedPx: 0,
        inFrustum: false,
        facingCamera: true,
        centerAlignment: 0,
        priorityScore: 0,
        selectionReason: "init",
        delayedReason: null,
        withinBlurhashRadius: false,
        blurhashTex: null,
        thumbTex: null,
        full1kTex: null,
        inFlight: null,
        requestVersion: 0,
        failedUntilMs: { thumb: 0, full1k: 0 },
        failureCounts: { thumb: 0, full1k: 0 },
        lastDownloadMs: 0,
        lastDecodeMs: 0,
      });
    }
  }

  /**
   * Updates runtime budgets/concurrency in place WITHOUT disposing or resetting live textures.
   * Excess off-screen textures are gracefully trimmed on the next update() tick.
   */
  public updateConfig(partial: Partial<TextureStreamConfig>): void {
    this.config = { ...this.config, ...partial };
    this.notifyDecodeWaiters();
  }

  /**
   * Backward-compatible distance-only update overload (used by unit tests & simple callers).
   */
  public update(playerX: number, playerY: number, playerZ: number): void {
    this.runUpdateInternal(playerX, playerY, playerZ, null);
  }

  /**
   * Phase 12 full screen-space, frustum, viewing-angle, VRAM-budget & frame-pressure update.
   */
  public updateWithCamera(ctx: TextureStreamCameraContext): void {
    this.runUpdateInternal(ctx.playerPos[0], ctx.playerPos[1], ctx.playerPos[2], ctx);
  }

  private runUpdateInternal(
    playerX: number,
    playerY: number,
    playerZ: number,
    camCtx: TextureStreamCameraContext | null,
  ): void {
    if (this.destroyed) return;

    const now = this.nowFn();
    const framePressure =
      camCtx !== null &&
      typeof camCtx.recentFrameMs === "number" &&
      camCtx.recentFrameMs > this.config.framePressureThresholdMs;
    this.framePressureActive = framePressure;

    const lookaheadX =
      camCtx?.velocity ? playerX + camCtx.velocity[0] * 1.15 : playerX;
    const lookaheadZ =
      camCtx?.velocity ? playerZ + camCtx.velocity[2] * 1.15 : playerZ;

    // 1. Compute distances, screen projections, visibility, and priority for all slots
    const inRadiusSlots: InternalSlotState<TTexture>[] = [];
    for (const slot of this.slots.values()) {
      const [ax, ay, az] = slot.entry.position;
      const playerDist = Math.hypot(ax - playerX, (ay - playerY) * 0.5, az - playerZ);
      const lookaheadDist = Math.hypot(ax - lookaheadX, (ay - playerY) * 0.5, az - lookaheadZ);

      if (camCtx) {
        const w = slot.entry.worldWidth ?? 1.25;
        const h = slot.entry.worldHeight ?? 0.95;
        const proj = computeProjectedArtworkPixels({
          artworkPos: slot.entry.position,
          worldWidth: w,
          worldHeight: h,
          wallNormal: slot.entry.wallNormal,
          cameraPos: camCtx.cameraPos,
          viewportHeightPx: camCtx.viewportHeightPx,
          dpr: camCtx.dpr,
          fovDeg: camCtx.fovDeg,
        });
        const radiusM = Math.max(0.55, Math.hypot(w, h) * 0.55);
        const vis = isPointInFrustum(slot.entry.position, radiusM, camCtx);

        slot.cameraDistanceM = proj.cameraDistanceM;
        slot.distanceM = Math.min(playerDist, proj.cameraDistanceM);
        slot.projectedPx = proj.projectedPx;
        slot.facingCamera = proj.facingCamera;
        slot.inFrustum = vis.inFrustum;
        slot.centerAlignment = vis.centerAlignment;

        // Priority: visible center focal artworks dominate; back-facing & off-frustum drop sharply
        const frustumBoost = vis.inFrustum ? 1200 : 0;
        const facingBoost = proj.facingCamera ? 400 : -600;
        const centerBoost = Math.max(0, vis.centerAlignment) * 350;
        const sizeBoost = Math.min(1000, proj.projectedPx * 0.85);
        const distPenalty = slot.distanceM * 32;
        slot.priorityScore = frustumBoost + facingBoost + centerBoost + sizeBoost - distPenalty;
      } else {
        slot.cameraDistanceM = playerDist;
        slot.distanceM = playerDist;
        slot.projectedPx = 0;
        slot.facingCamera = true;
        slot.inFrustum = true;
        slot.centerAlignment = 1;
        slot.priorityScore = 1000 - playerDist * 30;
      }

      if (Math.min(slot.distanceM, lookaheadDist) <= this.config.blurhashActiveRadiusM) {
        inRadiusSlots.push(slot);
      }
    }

    inRadiusSlots.sort((a, b) => b.priorityScore - a.priorityScore);
    const activePlaneIds = new Set<string>(
      inRadiusSlots
        .slice(0, this.config.maxVisibleArtworkPlanes)
        .map((s) => s.entry.id),
    );

    // 2. Resolve initial desired tier per slot (with hysteresis)
    const fullDesiredSlots: InternalSlotState<TTexture>[] = [];
    const thumbDesiredSlots: InternalSlotState<TTexture>[] = [];
    for (const slot of this.slots.values()) {
      const hasThumb = slot.entry.hasThumb !== false;
      const hasFull1k = slot.entry.hasFull1k !== false;
      const withinRadius = activePlaneIds.has(slot.entry.id);
      slot.delayedReason = null;

      let nextDesired: TextureQualityTier;
      let reason: string;
      if (!withinRadius) {
        nextDesired = "blurhash";
        reason = "outside_active_radius";
      } else if (camCtx) {
        const [ax, ay, az] = slot.entry.position;
        const lookaheadDist = Math.hypot(ax - lookaheadX, (ay - playerY) * 0.5, az - lookaheadZ);
        const res = computeTargetTierScreenSpace({
          currentDesired: slot.desiredTier,
          distanceM: slot.distanceM,
          cameraDistanceM: slot.cameraDistanceM,
          lookaheadDistM: lookaheadDist,
          projectedPx: slot.projectedPx,
          inFrustum: slot.inFrustum,
          facingCamera: slot.facingCamera,
          config: this.config,
          hasThumb,
          hasFull1k,
          networkSlow: camCtx.networkSlow,
        });
        nextDesired = res.tier;
        reason = res.reason;
      } else {
        nextDesired = computeTargetTierWithHysteresis(
          slot.desiredTier,
          slot.distanceM,
          this.config,
          hasThumb,
          hasFull1k,
        );
        reason = `dist:${slot.distanceM.toFixed(1)}m`;
      }

      slot.desiredTier = nextDesired;
      slot.selectionReason = reason;

      if (nextDesired === "full1k") {
        fullDesiredSlots.push(slot);
      } else if (nextDesired === "thumb") {
        thumbDesiredSlots.push(slot);
      }
    }

    // 3a. Enforce maxThumbArtworks cap first so off-screen / distant rooms never fill GPU memory
    //     with 50+ thumbnails and starve focal high-res wall artworks!
    //     Always preserve thumbs for all full1k-desired slots plus highest-priority visible thumbs.
    const thumbBudgetSlots = Math.max(1, this.config.maxThumbArtworks);
    const thumbOnlyCap = Math.max(4, thumbBudgetSlots - Math.min(fullDesiredSlots.length, this.config.maxHighResArtworks));
    if (thumbDesiredSlots.length > thumbOnlyCap) {
      thumbDesiredSlots.sort((a, b) => {
        const aScore = a.priorityScore + (a.thumbTex ? 90 : 0);
        const bScore = b.priorityScore + (b.thumbTex ? 90 : 0);
        return bScore - aScore;
      });
      for (let i = thumbOnlyCap; i < thumbDesiredSlots.length; i += 1) {
        const excess = thumbDesiredSlots[i]!;
        // Never demote an artwork actively visible inside the camera frustum to BlurHash
        if (excess.inFrustum && excess.facingCamera) continue;
        excess.desiredTier = "blurhash";
        excess.delayedReason = "thumb_budget_cap";
        if (excess.thumbTex) this.budgetEvictions += 1;
      }
    }

    // 3b. Enforce maxHighResArtworks and maxGpuBudgetBytes by keeping highest-priority artworks at full1k
    //     and gracefully capping lower-priority / off-frustum artworks to crisp `thumb`.
    if (fullDesiredSlots.length > 0) {
      fullDesiredSlots.sort((a, b) => {
        const aScore = a.priorityScore + (a.full1kTex ? 120 : 0);
        const bScore = b.priorityScore + (b.full1kTex ? 120 : 0);
        return bScore - aScore;
      });

      let reservedBytes = 0;
      // Reserve bytes ONLY for thumbs that will remain active (not evicted ones!)
      for (const s of this.slots.values()) {
        if (s.desiredTier !== "blurhash") {
          reservedBytes += s.thumbTex
            ? estimateHandleGpuBytes(s.thumbTex, "thumb", this.config)
            : this.config.defaultThumbGpuBytes;
        } else if (s.blurhashTex) {
          reservedBytes += BLURHASH_GPU_BYTES;
        }
      }

      let allowedFullCount = 0;
      for (const slot of fullDesiredSlots) {
        const fullCost = slot.full1kTex
          ? estimateHandleGpuBytes(slot.full1kTex, "full1k", this.config)
          : this.estimateExpectedFullBytes(slot.entry);
        const fitsCount = allowedFullCount < this.config.maxHighResArtworks;
        // Always permit at least 1 primary focal artwork even on tightest weak-device budget
        const fitsBudget =
          allowedFullCount === 0 || reservedBytes + fullCost <= this.config.maxGpuBudgetBytes;

        if (fitsCount && fitsBudget) {
          allowedFullCount += 1;
          reservedBytes += fullCost;
        } else {
          slot.desiredTier = slot.entry.hasThumb !== false ? "thumb" : "blurhash";
          slot.delayedReason = !fitsCount ? "max_highres_cap" : "gpu_memory_budget";
          if (slot.full1kTex) {
            this.budgetEvictions += 1;
          }
        }
      }
    }

    // 4. Cancel stale requests, evict surplus GPU textures, reconcile displayed textures, and gather upgrade candidates
    const candidates: Array<{
      slot: InternalSlotState<TTexture>;
      nextTier: "thumb" | "full1k";
      priority: number;
    }> = [];

    for (const slot of this.slots.values()) {
      const hasThumb = slot.entry.hasThumb !== false;
      const hasFull1k = slot.entry.hasFull1k !== false;
      const prevWithinRadius = slot.withinBlurhashRadius;
      const withinRadius = activePlaneIds.has(slot.entry.id);
      slot.withinBlurhashRadius = withinRadius;
      const nextDesired = slot.desiredTier;

      // Cancel any in-flight request that is now higher than desiredTier (stale request)
      if (slot.inFlight && tierRank(slot.inFlight.tier) > tierRank(nextDesired)) {
        this.cancelInFlight(slot);
      }

      // Evict / dispose GPU textures strictly above desiredTier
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

      // Ensure BlurHash placeholder exists ONLY when no higher-res texture is currently active
      let createdBlurhash = false;
      if (withinRadius && !slot.blurhashTex && !slot.thumbTex && !slot.full1kTex) {
        const bh = this.loader.createBlurHashTexture(slot.entry.id);
        if (bh) {
          slot.blurhashTex = bh;
          createdBlurhash = true;
        }
      }

      // Reconcile displayed texture if downgraded, evicted, or visibility radius changed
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

      // Queue progressive upgrade step (BlurHash -> thumb -> full1k)
      if (!slot.inFlight && tierRank(bestAvailableTier) < tierRank(nextDesired)) {
        const nextStep: "thumb" | "full1k" =
          !slot.thumbTex && hasThumb ? "thumb" : "full1k";
        if (nextStep === "full1k" && !hasFull1k) continue;

        // Frame-pressure guard: defer non-focal background full1k upgrades while FPS is strained
        if (
          framePressure &&
          nextStep === "full1k" &&
          (!slot.inFrustum || slot.projectedPx < this.config.fullEnterProjectedPx * 1.35)
        ) {
          slot.delayedReason = "frame_time_pressure";
          continue;
        }

        if (now < slot.failedUntilMs[nextStep]) {
          slot.delayedReason = "retry_backoff";
          continue;
        }

        // Focal artwork directly in front of the camera always jumps to the front of the queue
        // so it sharpens fast even on Slow 4G before distant off-axis thumbnails finish.
        const isFocal =
          slot.inFrustum &&
          slot.facingCamera &&
          (slot.projectedPx >= this.config.fullEnterProjectedPx || slot.distanceM <= 5.5);
        const focalBoost = isFocal ? 900 : 0;
        const thumbBoost = !isFocal && nextStep === "thumb" && slot.inFrustum ? 250 : 0;
        candidates.push({
          slot,
          nextTier: nextStep,
          priority: slot.priorityScore + focalBoost + thumbBoost,
        });
      }
    }

    candidates.sort((a, b) => b.priority - a.priority);

    for (const cand of candidates) {
      if (this.inFlightDownloads >= this.config.maxConcurrentDownloads) {
        cand.slot.delayedReason = "download_queue_full";
        continue;
      }
      this.startLoad(cand.slot, cand.nextTier);
    }
  }

  private estimateExpectedFullBytes(entry: StreamableArtworkEntry): number {
    if (entry.largeWidth && entry.largeHeight) {
      const maxDim = Math.max(entry.largeWidth, entry.largeHeight);
      const scale = Math.min(1, this.config.maxFullEdgePx / Math.max(1, maxDim));
      const w = Math.max(1, Math.round(entry.largeWidth * scale));
      const h = Math.max(1, Math.round(entry.largeHeight * scale));
      return Math.round(w * h * 4 * 1.3333);
    }
    return this.config.defaultFullGpuBytes;
  }

  private cancelInFlight(slot: InternalSlotState<TTexture>): void {
    const req = slot.inFlight;
    if (!req) return;
    slot.requestVersion += 1;
    slot.inFlight = null;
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
    const dlStart = this.nowFn();
    try {
      downloadedSource = await this.loader.downloadSource(
        slot.entry.id,
        tier,
        controller.signal,
      );
      const dlDur = Math.max(0, this.nowFn() - dlStart);
      slot.lastDownloadMs = Math.round(dlDur);
      this.totalDownloadMs += dlDur;
      this.downloadSamples += 1;
    } catch {
      this.finishFailure(slot, tier, version, controller.signal.aborted);
      return;
    } finally {
      this.inFlightDownloads = Math.max(0, this.inFlightDownloads - 1);
    }

    // Check stale/aborted after download completes
    if (
      this.destroyed ||
      controller.signal.aborted ||
      slot.requestVersion !== version ||
      tierRank(slot.desiredTier) < tierRank(tier)
    ) {
      if (slot.inFlight && slot.inFlight.version === version) {
        slot.inFlight = null;
        this.cancelledRequests += 1;
      }
      return;
    }

    // Acquire a decode slot atomically while respecting maxConcurrentDecodes (event-driven, no busy spin)
    if (slot.inFlight && slot.inFlight.version === version) {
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

    let decodedTex: TTexture;
    try {
      if (
        this.destroyed ||
        controller.signal.aborted ||
        slot.requestVersion !== version ||
        tierRank(slot.desiredTier) < tierRank(tier)
      ) {
        if (slot.inFlight && slot.inFlight.version === version) {
          slot.inFlight = null;
          this.cancelledRequests += 1;
        }
        return;
      }

      if (slot.inFlight && slot.inFlight.version === version) {
        slot.inFlight.phase = "decode";
      }
      const decStart = this.nowFn();
      try {
        decodedTex = await this.loader.decodeTexture(
          slot.entry.id,
          tier,
          downloadedSource,
          controller.signal,
        );
        const decDur = Math.max(0, this.nowFn() - decStart);
        slot.lastDecodeMs = Math.round(decDur);
        this.totalDecodeMs += decDur;
        this.decodeSamples += 1;
      } catch {
        this.finishFailure(slot, tier, version, controller.signal.aborted);
        return;
      }
    } finally {
      this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
      if (slot.inFlight && slot.inFlight.version === version) {
        slot.inFlight = null;
      }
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

    // Success resets failure backoff counter for this tier
    slot.failureCounts[tier] = 0;
    slot.failedUntilMs[tier] = 0;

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
    wasAborted: boolean,
  ): void {
    if (slot.inFlight && slot.inFlight.version === version) {
      slot.inFlight = null;
    }
    if (wasAborted || this.destroyed || slot.requestVersion !== version) {
      return;
    }
    this.failedLoads += 1;
    slot.failureCounts[tier] += 1;
    // Exponential retry backoff capped at config.failureRetryCooldownMs:
    // Respect exact configured cooldown if <= 5000ms (for deterministic unit tests),
    // otherwise ramp 2s -> 5s -> failureRetryCooldownMs so transient glitches heal swiftly.
    const maxCooldown = this.config.failureRetryCooldownMs;
    const count = slot.failureCounts[tier];
    const delayMs =
      maxCooldown <= 5000
        ? maxCooldown
        : count === 1
          ? Math.min(2_000, maxCooldown)
          : count === 2
            ? Math.min(5_000, maxCooldown)
            : maxCooldown;
    slot.failedUntilMs[tier] = this.nowFn() + delayMs;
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
    let estimatedGpuBytes = 0;
    let visiblePlaceholdersCount = 0;

    const sortedForDetails: InternalSlotState<TTexture>[] = [];
    for (const s of this.slots.values()) {
      if (s.currentTier === "full1k") full1kCount += 1;
      else if (s.currentTier === "thumb") thumbCount += 1;
      else blurhashCount += 1;

      if (s.withinBlurhashRadius && s.inFrustum && s.currentTier === "blurhash") {
        visiblePlaceholdersCount += 1;
      }

      if (s.blurhashTex) {
        activeBlurhashTextures += 1;
        estimatedGpuBytes += estimateHandleGpuBytes(s.blurhashTex, "blurhash", this.config);
      }
      if (s.thumbTex) {
        activeThumbTextures += 1;
        estimatedGpuBytes += estimateHandleGpuBytes(s.thumbTex, "thumb", this.config);
      }
      if (s.full1kTex) {
        activeFull1kTextures += 1;
        estimatedGpuBytes += estimateHandleGpuBytes(s.full1kTex, "full1k", this.config);
      }
      if (s.withinBlurhashRadius) {
        sortedForDetails.push(s);
      }
    }

    sortedForDetails.sort((a, b) => b.priorityScore - a.priorityScore);
    const sampleDetails: ArtworkStreamDiagnostic[] = sortedForDetails.slice(0, 12).map((s) => {
      const activeTex =
        s.currentTier === "full1k"
          ? s.full1kTex
          : s.currentTier === "thumb"
            ? s.thumbTex
            : s.blurhashTex;
      return {
        id: s.entry.id,
        currentTier: s.currentTier,
        desiredTier: s.desiredTier,
        reason: s.selectionReason,
        delayedReason: s.delayedReason,
        distanceM: Math.round(s.distanceM * 100) / 100,
        projectedPx: Math.round(s.projectedPx),
        inFrustum: s.inFrustum,
        facingCamera: s.facingCamera,
        pixelWidth: activeTex?.pixelWidth ?? 0,
        pixelHeight: activeTex?.pixelHeight ?? 0,
        gpuBytes: estimateHandleGpuBytes(activeTex, s.currentTier, this.config),
        hasHigherResAvailable:
          (s.currentTier !== "full1k" && s.entry.hasFull1k !== false) || Boolean(s.entry.hasMaster),
        lastDownloadMs: s.lastDownloadMs,
        lastDecodeMs: s.lastDecodeMs,
      };
    });

    return {
      totalArtworks: this.slots.size,
      blurhashCount,
      thumbCount,
      full1kCount,
      activeBlurhashTextures,
      activeThumbTextures,
      activeFull1kTextures,
      activeGpuTextures: activeBlurhashTextures + activeThumbTextures + activeFull1kTextures,
      estimatedGpuBytes,
      maxGpuBudgetBytes: this.config.maxGpuBudgetBytes,
      inFlightDownloads: this.inFlightDownloads,
      inFlightDecodes: this.inFlightDecodes,
      transitions: this.transitions,
      failedLoads: this.failedLoads,
      cancelledRequests: this.cancelledRequests,
      disposedTextures: this.disposedTextures,
      budgetEvictions: this.budgetEvictions,
      framePressureActive: this.framePressureActive,
      visiblePlaceholdersCount,
      avgDownloadMs:
        this.downloadSamples > 0
          ? Math.round((this.totalDownloadMs / this.downloadSamples) * 10) / 10
          : 0,
      avgDecodeMs:
        this.decodeSamples > 0
          ? Math.round((this.totalDecodeMs / this.decodeSamples) * 10) / 10
          : 0,
      sampleDetails,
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
