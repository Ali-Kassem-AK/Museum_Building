/**
 * 3-Tier Screen-Space-Aware, Memory-Bounded Progressive Artwork Texture Streamer:
 *   BlurHash -> Thumbnail (400px placeholder ONLY) -> Wall (1024px) -> Sharp (2048px / >=1536px within 4 m) -> Unload
 *
 * Guarantees (1 Jan 2027 photo quality spec):
 * - Thumbnail is ONLY a temporary placeholder; every visible/active artwork upgrades to at least
 *   `wall` (1024px) and NEVER remains stuck on a thumbnail.
 * - Within 4 m and in view: upgrades directly to sharp `full1k` (2048px, or >=1536px on weakest phones).
 * - Hard sharp-texture cap (`maxHighResArtworks`: 6 on weak phones, 12 on others), releasing the
 *   farthest sharp textures FIRST back to `wall` (1024px).
 * - Never blocks photo sharpness upgrades behind frame-time pressure (priority #1 is sharp photos).
 * - Strictly honors `maxConcurrentDownloads` and `maxConcurrentDecodes` (<= 2 off-main-thread decodes).
 * - Deterministic disposal on downgrade, eviction, abort, or unmount (zero GPU texture leaks).
 */

export type TextureQualityTier = "blurhash" | "thumb" | "wall" | "full1k";
export type LoadableTextureTier = "thumb" | "wall" | "full1k";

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
  /** Stored sharp rendition pixel dimensions (if known). */
  largeWidth?: number;
  largeHeight?: number;
  /** Whether a higher-res master exists for Look Closer. */
  hasMaster?: boolean;
  /** Whether a thumbnail placeholder variant is available to load. */
  hasThumb?: boolean;
  /** Whether a 1024px wall variant (or fallback large) is available to load. */
  hasWall?: boolean;
  /** Whether a sharp (2048px / 1536px) variant is available to load. */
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
  /** Optional smoothed recent frame duration in ms (recorded in diagnostics; never blocks photo sharpness). */
  recentFrameMs?: number;
  /** Optional constrained network indicator (saveData / slow-2g / 2g / 3g). */
  networkSlow?: boolean;
}

export interface TextureStreamConfig {
  /** Distance (m) at or below which an artwork enters active wall loading. */
  thumbEnterDistM: number;
  /** Distance (m) at or above which an artwork unloads back to blurhash (hysteresis). */
  thumbExitDistM: number;
  /** Distance (m) at or below which an artwork upgrades to `wall` (1024px). */
  wallEnterDistM: number;
  /** Distance (m) at or above which an artwork unloads `wall` -> blurhash (hysteresis). */
  wallExitDistM: number;
  /** Distance (m) at or below which an in-view artwork upgrades to sharp `full1k` (4.0 m spec). */
  full1kEnterDistM: number;
  /** Distance (m) at or above which an artwork steps down `full1k` -> `wall` (hysteresis). */
  full1kExitDistM: number;
  /** Projected physical screen pixels helper (kept for compatibility). */
  fullEnterProjectedPx: number;
  /** Projected physical screen pixels exit helper (kept for compatibility). */
  fullExitProjectedPx: number;
  /** Projected physical screen pixels at or above which an artwork enters wall/thumb. */
  thumbEnterProjectedPx: number;
  /** Projected physical screen pixels below which an off-distance artwork may unload. */
  thumbExitProjectedPx: number;
  /** Maximum simultaneous network/source downloads in flight. */
  maxConcurrentDownloads: number;
  /** Maximum simultaneous image decode / GPU texture creation tasks in flight (<= 2). */
  maxConcurrentDecodes: number;
  /** Base/maximum cooldown (ms) before retrying a failed load for the same artwork & tier. */
  failureRetryCooldownMs: number;
  /** Maximum radius (m) within which dedicated BlurHash/wall texture planes are active. */
  blurhashActiveRadiusM: number;
  /** Hard cap on simultaneous active textured artwork planes so draw calls stay < 150 even at 500 photos. */
  maxVisibleArtworkPlanes: number;
  /** Maximum estimated GPU texture memory (bytes) across all active wall artwork textures. */
  maxGpuBudgetBytes: number;
  /** Maximum simultaneous sharp (`full1k`) artwork textures kept in GPU memory (6 weak / 12 others). */
  maxHighResArtworks: number;
  /** Maximum simultaneous `wall` (1024px) artwork textures kept in GPU memory. */
  maxWallArtworks: number;
  /** Maximum simultaneous thumbnail placeholder textures kept in GPU memory. */
  maxThumbArtworks: number;
  /** Diagnostic frame-time threshold (ms); does NOT block visible photo upgrades. */
  framePressureThresholdMs: number;
  /** Maximum decoded edge (px) for `wall` textures (1024px). */
  maxWallEdgePx: number;
  /** Maximum decoded edge (px) for sharp `full1k` textures (2048px, >=1536px on weak phones). */
  maxFullEdgePx: number;
  /** Default estimated GPU bytes for a loaded `full1k` texture if handle omits pixelWidth/Height. */
  defaultFullGpuBytes: number;
  /** Default estimated GPU bytes for a loaded `wall` texture if handle omits pixelWidth/Height. */
  defaultWallGpuBytes: number;
  /** Default estimated GPU bytes for a loaded `thumb` texture if handle omits pixelWidth/Height. */
  defaultThumbGpuBytes: number;
}

export const DEFAULT_TEXTURE_STREAM_CONFIG: Readonly<TextureStreamConfig> = {
  thumbEnterDistM: 18.0,
  thumbExitDistM: 22.0,
  wallEnterDistM: 18.0,
  wallExitDistM: 22.0,
  full1kEnterDistM: 4.0,
  full1kExitDistM: 5.5,
  fullEnterProjectedPx: 260,
  fullExitProjectedPx: 170,
  thumbEnterProjectedPx: 20,
  thumbExitProjectedPx: 12,
  maxConcurrentDownloads: 5,
  maxConcurrentDecodes: 2,
  failureRetryCooldownMs: 12_000,
  blurhashActiveRadiusM: 24.0,
  maxVisibleArtworkPlanes: 72,
  maxGpuBudgetBytes: 220 * 1024 * 1024,
  maxHighResArtworks: 12,
  maxWallArtworks: 36,
  maxThumbArtworks: 36,
  framePressureThresholdMs: 36,
  maxWallEdgePx: 1024,
  maxFullEdgePx: 2048,
  defaultFullGpuBytes: 12 * 1024 * 1024,
  defaultWallGpuBytes: 4 * 1024 * 1024,
  defaultThumbGpuBytes: 512 * 1024,
};

export interface TextureStreamLoader<TTexture extends DisposableTextureHandle> {
  /** Create lightweight BlurHash placeholder texture (~24x24). */
  createBlurHashTexture: (artworkId: string) => TTexture | null;
  /** Fetch raw source/bitmap for thumb, wall, or full1k (supports AbortSignal cancellation). */
  downloadSource: (
    artworkId: string,
    tier: LoadableTextureTier,
    signal: AbortSignal,
  ) => Promise<unknown>;
  /** Decode downloaded source into a GPU texture handle (supports AbortSignal). */
  decodeTexture: (
    artworkId: string,
    tier: LoadableTextureTier,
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
  wallCount: number;
  full1kCount: number;
  activeBlurhashTextures: number;
  activeThumbTextures: number;
  activeWallTextures: number;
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
  currentTier: TextureQualityTier;
  desiredTier: TextureQualityTier;
  distanceM: number;
  cameraDistanceM: number;
  projectedPx: number;
  inFrustum: boolean;
  facingCamera: boolean;
  centerAlignment: number;
  priorityScore: number;
  selectionReason: string;
  delayedReason: string | null;
  withinBlurhashRadius: boolean;
  blurhashTex: TTexture | null;
  thumbTex: TTexture | null;
  wallTex: TTexture | null;
  full1kTex: TTexture | null;
  inFlight: {
    tier: LoadableTextureTier;
    version: number;
    phase: "download" | "waitingDecode" | "decode";
    controller: AbortController;
  } | null;
  requestVersion: number;
  failedUntilMs: {
    thumb: number;
    wall: number;
    full1k: number;
  };
  failureCounts: {
    thumb: number;
    wall: number;
    full1k: number;
  };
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
    const mipMult = tier === "blurhash" ? 1 : 1.3333;
    return Math.round(tex.pixelWidth * tex.pixelHeight * 4 * mipMult);
  }
  if (tier === "full1k") return config.defaultFullGpuBytes;
  if (tier === "wall") return config.defaultWallGpuBytes;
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
  const pxPerMeter =
    (Math.max(200, params.viewportHeightPx) * Math.max(1, params.dpr)) / Math.max(0.01, denom);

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

  if (len <= radiusM + 1.2) {
    return { inFrustum: true, centerAlignment };
  }
  const halfConeRad = (Math.max(45, ctx.fovDeg) * 0.92 * Math.PI) / 180;
  return {
    inFrustum: centerAlignment >= Math.cos(halfConeRad),
    centerAlignment,
  };
}

/**
 * Computes desired quality tier using distance hysteresis.
 * Thumbnail is ONLY a temporary loading placeholder — active artworks target `wall` (1024px)
 * and upgrade to sharp `full1k` (2048px / >=1536px) within `full1kEnterDistM` (4.0 m).
 */
export function computeTargetTierWithHysteresis(
  currentDesired: TextureQualityTier,
  distanceM: number,
  config: TextureStreamConfig,
  hasThumb: boolean,
  hasFull1k: boolean,
  hasWall = hasFull1k,
): TextureQualityTier {
  if (hasFull1k) {
    if (currentDesired === "full1k") {
      if (distanceM < config.full1kExitDistM) return "full1k";
    } else if (distanceM <= config.full1kEnterDistM) {
      return "full1k";
    }
  }

  if (hasWall) {
    if (currentDesired === "wall" || currentDesired === "full1k") {
      if (distanceM < config.wallExitDistM) return "wall";
    } else if (distanceM <= config.wallEnterDistM) {
      return "wall";
    }
  }

  if (hasThumb && !hasWall) {
    if (currentDesired === "thumb") {
      if (distanceM < config.thumbExitDistM) return "thumb";
    } else if (distanceM <= config.thumbEnterDistM) {
      return "thumb";
    }
  }

  return "blurhash";
}

/**
 * Screen-space + distance hysteresis tier resolver:
 * - Within 4 m and in view: sharp `full1k` (2048px, or >=1536px on weakest phones).
 * - Farther / visible in gallery: `wall` (1024px) — never leaves visible photos stuck on thumbnails.
 * - Far outside active range: `blurhash`.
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
  hasWall: boolean;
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
    hasWall,
    hasFull1k,
  } = params;

  const minProxDist = Math.min(distanceM, cameraDistanceM);

  // 1. Sharp `full1k` strictly within 4 m and in view (hysteresis exit at 5.5 m)
  if (hasFull1k && facingCamera) {
    if (currentDesired === "full1k") {
      if (minProxDist < config.full1kExitDistM) {
        return {
          tier: "full1k",
          reason: `sharp_hysteresis:${minProxDist.toFixed(1)}m`,
        };
      }
    } else if (inFrustum && minProxDist <= config.full1kEnterDistM) {
      return {
        tier: "full1k",
        reason: `sharp_near_in_view:${minProxDist.toFixed(1)}m`,
      };
    }
  }

  // 2. Every other visible or nearby artwork uses 1024px `wall` (NEVER stays on thumb!)
  const proxWithLookahead = Math.min(minProxDist, lookaheadDistM);
  if (hasWall) {
    if (currentDesired === "wall" || currentDesired === "full1k") {
      const keepVisible = inFrustum && facingCamera && projectedPx >= config.thumbExitProjectedPx;
      const keepByDist = proxWithLookahead < config.wallExitDistM;
      if (keepVisible || keepByDist) {
        return {
          tier: "wall",
          reason: keepVisible
            ? `wall_visible:${Math.round(projectedPx)}px`
            : `wall_dist:${proxWithLookahead.toFixed(1)}m`,
        };
      }
    } else {
      const enterVisible = inFrustum && facingCamera && projectedPx >= config.thumbEnterProjectedPx;
      const enterByDist = proxWithLookahead <= config.wallEnterDistM;
      if (enterVisible || enterByDist) {
        return {
          tier: "wall",
          reason: enterVisible
            ? `wall_in_view:${Math.round(projectedPx)}px`
            : `wall_approach:${proxWithLookahead.toFixed(1)}m`,
        };
      }
    }
  } else if (hasThumb) {
    const enterVisible = inFrustum && facingCamera && projectedPx >= config.thumbEnterProjectedPx;
    if (enterVisible || proxWithLookahead <= config.thumbEnterDistM) {
      return { tier: "thumb", reason: `thumb_only:${proxWithLookahead.toFixed(1)}m` };
    }
  }

  return {
    tier: "blurhash",
    reason: !facingCamera ? "back_facing" : `far:${minProxDist.toFixed(1)}m`,
  };
}

function tierRank(tier: TextureQualityTier): number {
  if (tier === "full1k") return 3;
  if (tier === "wall") return 2;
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
        wallTex: null,
        full1kTex: null,
        inFlight: null,
        requestVersion: 0,
        failedUntilMs: { thumb: 0, wall: 0, full1k: 0 },
        failureCounts: { thumb: 0, wall: 0, full1k: 0 },
        lastDownloadMs: 0,
        lastDecodeMs: 0,
      });
    }
  }

  /**
   * Updates runtime budgets/concurrency in place WITHOUT disposing or resetting live textures.
   */
  public updateConfig(partial: Partial<TextureStreamConfig>): void {
    this.config = { ...this.config, ...partial };
    this.notifyDecodeWaiters();
  }

  public update(playerX: number, playerY: number, playerZ: number): void {
    this.runUpdateInternal(playerX, playerY, playerZ, null);
  }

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
    this.framePressureActive =
      camCtx !== null &&
      typeof camCtx.recentFrameMs === "number" &&
      camCtx.recentFrameMs > this.config.framePressureThresholdMs;

    const lookaheadX = camCtx?.velocity ? playerX + camCtx.velocity[0] * 1.15 : playerX;
    const lookaheadZ = camCtx?.velocity ? playerZ + camCtx.velocity[2] * 1.15 : playerZ;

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

        const frustumBoost = vis.inFrustum ? 1200 : 0;
        const facingBoost = proj.facingCamera ? 400 : -600;
        const centerBoost = Math.max(0, vis.centerAlignment) * 350;
        const sizeBoost = Math.min(1000, proj.projectedPx * 0.85);
        const distPenalty = slot.distanceM * 36;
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
      inRadiusSlots.slice(0, this.config.maxVisibleArtworkPlanes).map((s) => s.entry.id),
    );

    // 2. Resolve desired tier per slot
    const fullDesiredSlots: InternalSlotState<TTexture>[] = [];
    const wallDesiredSlots: InternalSlotState<TTexture>[] = [];

    for (const slot of this.slots.values()) {
      const hasThumb = slot.entry.hasThumb !== false;
      const hasFull1k = slot.entry.hasFull1k !== false;
      const hasWall = slot.entry.hasWall ?? hasFull1k;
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
          hasWall,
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
          hasWall,
        );
        reason = `dist:${slot.distanceM.toFixed(1)}m`;
      }

      slot.desiredTier = nextDesired;
      slot.selectionReason = reason;

      if (nextDesired === "full1k") {
        fullDesiredSlots.push(slot);
      } else if (nextDesired === "wall") {
        wallDesiredSlots.push(slot);
      }
    }

    // 3a. Enforce sharp (`full1k`) cap (6 on weak phones, 12 on others):
    //     Keep closest in-view artworks sharp and release the FARTHEST first back to `wall` (1024px)!
    if (fullDesiredSlots.length > 0) {
      fullDesiredSlots.sort((a, b) => {
        const aInView = a.inFrustum && a.facingCamera ? 0 : 1;
        const bInView = b.inFrustum && b.facingCamera ? 0 : 1;
        if (aInView !== bInView) return aInView - bInView;
        // Closest first (farthest evicted first), with tiny 0.2 m stickiness to avoid midpoint flicker
        const aEffDist = a.distanceM - (a.full1kTex ? 0.2 : 0);
        const bEffDist = b.distanceM - (b.full1kTex ? 0.2 : 0);
        return aEffDist - bEffDist;
      });

      let reservedFullBytes = 0;
      let allowedFullCount = 0;
      for (const slot of fullDesiredSlots) {
        const fullCost = slot.full1kTex
          ? estimateHandleGpuBytes(slot.full1kTex, "full1k", this.config)
          : this.estimateExpectedFullBytes(slot.entry);
        const fitsCount = allowedFullCount < this.config.maxHighResArtworks;
        const fitsBudget =
          allowedFullCount === 0 || reservedFullBytes + fullCost <= this.config.maxGpuBudgetBytes * 0.72;

        if (fitsCount && fitsBudget) {
          allowedFullCount += 1;
          reservedFullBytes += fullCost;
        } else {
          const fallbackHasWall = slot.entry.hasWall ?? slot.entry.hasFull1k !== false;
          slot.desiredTier = fallbackHasWall
            ? "wall"
            : slot.entry.hasThumb !== false
              ? "thumb"
              : "blurhash";
          slot.delayedReason = !fitsCount ? "max_sharp_cap" : "gpu_memory_budget";
          if (slot.desiredTier === "wall") {
            wallDesiredSlots.push(slot);
          }
          if (slot.full1kTex) {
            this.budgetEvictions += 1;
          }
        }
      }
    }

    // 3b. Enforce `maxWallArtworks` cap (never evicting visible in-frustum walls; release farthest off-frustum first)
    const wallCap = Math.max(4, this.config.maxWallArtworks);
    if (wallDesiredSlots.length > wallCap) {
      wallDesiredSlots.sort((a, b) => {
        const aInView = a.inFrustum && a.facingCamera ? 0 : 1;
        const bInView = b.inFrustum && b.facingCamera ? 0 : 1;
        if (aInView !== bInView) return aInView - bInView;
        return a.distanceM - b.distanceM;
      });
      for (let i = wallCap; i < wallDesiredSlots.length; i += 1) {
        const excess = wallDesiredSlots[i]!;
        if (excess.inFrustum && excess.facingCamera) continue;
        excess.desiredTier = "blurhash";
        excess.delayedReason = "wall_budget_cap";
        if (excess.wallTex || excess.thumbTex) this.budgetEvictions += 1;
      }
    }

    // 4. Cancel stale requests, evict surplus GPU textures, reconcile displayed textures, and gather upgrades
    const candidates: Array<{
      slot: InternalSlotState<TTexture>;
      nextTier: LoadableTextureTier;
      priority: number;
    }> = [];

    for (const slot of this.slots.values()) {
      const hasThumb = slot.entry.hasThumb !== false;
      const hasFull1k = slot.entry.hasFull1k !== false;
      const hasWall = slot.entry.hasWall ?? hasFull1k;
      const prevWithinRadius = slot.withinBlurhashRadius;
      const withinRadius = activePlaneIds.has(slot.entry.id);
      slot.withinBlurhashRadius = withinRadius;
      const nextDesired = slot.desiredTier;

      // Cancel stale in-flight request strictly above desiredTier
      if (slot.inFlight && tierRank(slot.inFlight.tier) > tierRank(nextDesired)) {
        this.cancelInFlight(slot);
      }

      // Evict / dispose GPU textures strictly above desiredTier
      let evicted = false;
      if (tierRank(nextDesired) < 3 && slot.full1kTex) {
        this.disposeHandle(slot.full1kTex);
        slot.full1kTex = null;
        evicted = true;
      }
      if (tierRank(nextDesired) < 2 && slot.wallTex) {
        this.disposeHandle(slot.wallTex);
        slot.wallTex = null;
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

      // Ensure BlurHash placeholder exists ONLY when no higher texture is currently active
      let createdBlurhash = false;
      if (withinRadius && !slot.blurhashTex && !slot.thumbTex && !slot.wallTex && !slot.full1kTex) {
        const bh = this.loader.createBlurHashTexture(slot.entry.id);
        if (bh) {
          slot.blurhashTex = bh;
          createdBlurhash = true;
        }
      }

      const bestAvailableTier: TextureQualityTier = slot.full1kTex
        ? "full1k"
        : slot.wallTex
          ? "wall"
          : slot.thumbTex
            ? "thumb"
            : "blurhash";
      const bestAvailableTex =
        bestAvailableTier === "full1k"
          ? slot.full1kTex
          : bestAvailableTier === "wall"
            ? slot.wallTex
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

      // Queue progressive upgrade step:
      // - Placeholder `thumb` loads first ONLY if we have no thumb/wall/sharp yet
      // - If desired is `full1k` (within 4 m & in view): jump straight from thumb/wall -> `full1k` (skip intermediate wall!)
      // - If desired is `wall`: replace thumb placeholder with `wall` (1024px) immediately
      if (!slot.inFlight && tierRank(bestAvailableTier) < tierRank(nextDesired)) {
        let nextStep: LoadableTextureTier | null = null;
        const hasAnyPhoto = Boolean(slot.thumbTex || slot.wallTex || slot.full1kTex);

        if (!hasAnyPhoto && hasThumb && nextDesired !== "blurhash") {
          nextStep = "thumb";
        } else if (nextDesired === "full1k" && hasFull1k) {
          nextStep = "full1k";
        } else if (nextDesired === "wall" && hasWall) {
          nextStep = "wall";
        } else if (nextDesired === "thumb" && hasThumb) {
          nextStep = "thumb";
        }

        if (!nextStep) continue;

        if (now < slot.failedUntilMs[nextStep]) {
          slot.delayedReason = "retry_backoff";
          continue;
        }

        // Priority #1: Nearby in-view sharp photos (< 4 m) ALWAYS win the download queue
        // so they turn sharp within 2 seconds on Fast 4G before distant walls download.
        let stepBoost = 0;
        if (slot.inFrustum && slot.facingCamera) {
          if (nextStep === "full1k" && slot.distanceM <= this.config.full1kExitDistM) {
            stepBoost = 3200;
          } else if (nextStep === "thumb" && slot.distanceM <= this.config.full1kExitDistM) {
            stepBoost = 2400;
          } else if (nextStep === "wall") {
            stepBoost = 1400;
          } else if (nextStep === "thumb") {
            stepBoost = 900;
          }
        }

        candidates.push({
          slot,
          nextTier: nextStep,
          priority: slot.priorityScore + stepBoost,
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

  private startLoad(slot: InternalSlotState<TTexture>, tier: LoadableTextureTier): void {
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
    tier: LoadableTextureTier,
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

    if (
      this.destroyed ||
      controller.signal.aborted ||
      slot.requestVersion !== version ||
      tierRank(slot.desiredTier) < tierRank(tier)
    ) {
      this.disposeHandle(decodedTex);
      return;
    }

    slot.failureCounts[tier] = 0;
    slot.failedUntilMs[tier] = 0;

    if (tier === "thumb") {
      if (slot.thumbTex) this.disposeHandle(slot.thumbTex);
      slot.thumbTex = decodedTex;
      if (!slot.wallTex && !slot.full1kTex) {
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
    } else if (tier === "wall") {
      if (slot.wallTex) this.disposeHandle(slot.wallTex);
      slot.wallTex = decodedTex;
      if (!slot.full1kTex) {
        slot.currentTier = "wall";
        this.transitions += 1;
        this.callbacks.onApplyTexture(
          slot.entry.id,
          "wall",
          decodedTex,
          slot.withinBlurhashRadius,
        );
      }
      // Thumbnail was strictly a placeholder — release its GPU memory once 1024px wall arrives
      if (slot.thumbTex) {
        this.disposeHandle(slot.thumbTex);
        slot.thumbTex = null;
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
      // Free placeholder thumb if a 1024px wall fallback is already held
      if (slot.wallTex && slot.thumbTex) {
        this.disposeHandle(slot.thumbTex);
        slot.thumbTex = null;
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
    tier: LoadableTextureTier,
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
    if (tier === "wall") return s.wallTex !== null;
    if (tier === "thumb") return s.thumbTex !== null;
    return s.blurhashTex !== null;
  }

  public getStats(): TextureStreamStats {
    let blurhashCount = 0;
    let thumbCount = 0;
    let wallCount = 0;
    let full1kCount = 0;
    let activeBlurhashTextures = 0;
    let activeThumbTextures = 0;
    let activeWallTextures = 0;
    let activeFull1kTextures = 0;
    let estimatedGpuBytes = 0;
    let visiblePlaceholdersCount = 0;

    const sortedForDetails: InternalSlotState<TTexture>[] = [];
    for (const s of this.slots.values()) {
      if (s.currentTier === "full1k") full1kCount += 1;
      else if (s.currentTier === "wall") wallCount += 1;
      else if (s.currentTier === "thumb") thumbCount += 1;
      else blurhashCount += 1;

      if (
        s.withinBlurhashRadius &&
        s.inFrustum &&
        (s.currentTier === "blurhash" || s.currentTier === "thumb")
      ) {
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
      if (s.wallTex) {
        activeWallTextures += 1;
        estimatedGpuBytes += estimateHandleGpuBytes(s.wallTex, "wall", this.config);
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
    const sampleDetails: ArtworkStreamDiagnostic[] = sortedForDetails.slice(0, 20).map((s) => {
      const activeTex =
        s.currentTier === "full1k"
          ? s.full1kTex
          : s.currentTier === "wall"
            ? s.wallTex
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
      wallCount,
      full1kCount,
      activeBlurhashTextures,
      activeThumbTextures,
      activeWallTextures,
      activeFull1kTextures,
      activeGpuTextures:
        activeBlurhashTextures + activeThumbTextures + activeWallTextures + activeFull1kTextures,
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
      if (slot.wallTex) {
        this.disposeHandle(slot.wallTex);
        slot.wallTex = null;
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
