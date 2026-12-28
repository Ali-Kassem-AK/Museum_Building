/**
 * Phase 9 + Phase 11 — Unified 3D Quality Tiers, Renderer Capability Probing,
 * Adaptive Step-Down/Up with Hysteresis & Persisted Learned Tier.
 *
 * - Single source of truth for quality management (never add a second quality manager).
 * - Uses renderer capabilities (maxTextureSize, compressed texture extensions, viewport, DPR)
 *   and hardware/network hints — NEVER user-agent sniffing.
 * - High: highest sensible resolution, richer textures and pooled spotlights.
 * - Medium: tuned mobile DPR [1, 1.35], LOD1 default with close-range LOD0 upgrade, zero shadows.
 * - Low: stable DPR [1, 1.25], LOD1 only, MeshLambertMaterial, 768 px artwork cap, 256 px procedural.
 * - Adaptive step-down on sustained degradation (> 36 ms avg over 4 s) with local tier memory;
 *   cautious step-up ONLY on sustained smoothness (< 20 ms avg over 16 s, 12 s post-drop cooldown,
 *   max 1 step-up per session) so oscillation is mathematically prevented.
 */

export type QualityTier = "low" | "medium" | "high";
export type GraphicsPreference = "auto" | "smooth" | "detailed";

export const GRAPHICS_PREF_STORAGE_KEY = "om_graphics_mode_v1";
export const LEARNED_TIER_STORAGE_KEY = "om_learned_quality_tier_v1";

export const ADAPTIVE_WINDOW_MS = 4_000;
export const ADAPTIVE_FRAME_TIME_THRESHOLD_MS = 36;
export const ADAPTIVE_WARMUP_MS = 1_500;
export const ADAPTIVE_STEP_UP_WINDOW_MS = 16_000;
export const ADAPTIVE_STEP_UP_THRESHOLD_MS = 20;
export const ADAPTIVE_STEP_UP_COOLDOWN_MS = 12_000;

export interface QualityDeviceSignals {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
  isTouch?: boolean;
  viewportMinPx?: number;
  devicePixelRatio?: number;
}

export interface WebGlRendererCapabilities {
  maxTextureSize: number;
  maxCombinedTextureUnits: number;
  supportsAstc: boolean;
  supportsEtc2: boolean;
  supportsBptc: boolean;
  supportsS3tc: boolean;
  isWebGL2: boolean;
}

export interface QualityTierConfig {
  tier: QualityTier;
  /** P-01 + P11: low -> [1, 1.25], medium -> [1, 1.35], high -> [1, 1.5] */
  dpr: [number, number];
  /** P-02: 768 px cap on low tier, 1024 px on medium & high */
  maxArtworkTexturePx: number;
  /** Procedural canvas texture size (256 px low, 512 px medium/high) */
  proceduralTexturePx: 256 | 512;
  /** P-03: Lambert materials on low tier, matte Standard on medium & high */
  useLambertMaterials: boolean;
  /** No real-time dynamic shadow maps on phones */
  enableDynamicShadows: boolean;
  /** Disable pooled real-time SpotLights on low & medium tiers */
  enableDynamicSpotlights: boolean;
  /** Tighter far-room unload radius on low tier */
  unloadDistanceScale: number;
  /** Particle count multiplier per tier */
  particleScale: number;
  /** Maximum triangles budget per theme for this tier */
  maxTrianglesBudget: number;
  /** Maximum texture memory budget (MB) per theme for this tier */
  maxTextureMemoryMB: number;
  /** Maximum concurrent GLB downloads for this tier */
  maxConcurrentGlbLoads: number;
}

const TIER_CONFIGS: Readonly<Record<QualityTier, QualityTierConfig>> = {
  low: {
    tier: "low",
    dpr: [1, 1.25],
    maxArtworkTexturePx: 768,
    proceduralTexturePx: 256,
    useLambertMaterials: true,
    enableDynamicShadows: false,
    enableDynamicSpotlights: false,
    unloadDistanceScale: 0.8,
    particleScale: 0.35,
    maxTrianglesBudget: 70_000,
    maxTextureMemoryMB: 48,
    maxConcurrentGlbLoads: 3,
  },
  medium: {
    tier: "medium",
    dpr: [1, 1.35],
    maxArtworkTexturePx: 1024,
    proceduralTexturePx: 512,
    useLambertMaterials: false,
    enableDynamicShadows: false,
    enableDynamicSpotlights: false,
    unloadDistanceScale: 0.92,
    particleScale: 0.65,
    maxTrianglesBudget: 120_000,
    maxTextureMemoryMB: 96,
    maxConcurrentGlbLoads: 4,
  },
  high: {
    tier: "high",
    dpr: [1, 1.5],
    maxArtworkTexturePx: 1024,
    proceduralTexturePx: 512,
    useLambertMaterials: false,
    enableDynamicShadows: false,
    enableDynamicSpotlights: true,
    unloadDistanceScale: 1.0,
    particleScale: 1.0,
    maxTrianglesBudget: 120_000,
    maxTextureMemoryMB: 96,
    maxConcurrentGlbLoads: 6,
  },
};

export function getQualityTierConfig(tier: QualityTier): QualityTierConfig {
  return TIER_CONFIGS[tier];
}

interface NavigatorHints extends Navigator {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
  };
}

export function readBrowserDeviceSignals(): QualityDeviceSignals {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { isTouch: false };
  }
  const nav = navigator as NavigatorHints;
  const prefersReducedData =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-data: reduce)").matches;
  const isTouch =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(pointer: coarse)").matches ||
      window.matchMedia("(any-pointer: coarse)").matches);

  return {
    deviceMemory: typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : undefined,
    saveData: Boolean(nav.connection?.saveData) || prefersReducedData,
    isTouch,
    viewportMinPx: Math.min(window.innerWidth || 1024, window.innerHeight || 768),
    devicePixelRatio: typeof window.devicePixelRatio === "number" ? window.devicePixelRatio : 1,
  };
}

/**
 * Inspects live WebGL renderer capabilities without touching user-agent strings.
 */
export function probeWebGlCapabilities(
  glContext: WebGLRenderingContext | WebGL2RenderingContext | null | undefined,
): WebGlRendererCapabilities | null {
  if (!glContext) return null;
  try {
    const maxTextureSize = Number(glContext.getParameter(glContext.MAX_TEXTURE_SIZE)) || 4096;
    const maxCombinedTextureUnits =
      Number(glContext.getParameter(glContext.MAX_COMBINED_TEXTURE_IMAGE_UNITS)) || 16;
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" && glContext instanceof WebGL2RenderingContext;
    return {
      maxTextureSize,
      maxCombinedTextureUnits,
      supportsAstc: Boolean(glContext.getExtension("WEBGL_compressed_texture_astc")),
      supportsEtc2: Boolean(glContext.getExtension("WEBGL_compressed_texture_etc")),
      supportsBptc: Boolean(glContext.getExtension("EXT_texture_compression_bptc")),
      supportsS3tc: Boolean(glContext.getExtension("WEBGL_compressed_texture_s3tc")),
      isWebGL2,
    };
  } catch {
    return null;
  }
}

/**
 * Refines an initial quality tier using real WebGL hardware capabilities.
 */
export function refineTierWithCapabilities(
  baseTier: QualityTier,
  caps: WebGlRendererCapabilities | null,
): QualityTier {
  if (!caps) return baseTier;
  if (caps.maxTextureSize <= 4096 || caps.maxCombinedTextureUnits < 16 || !caps.isWebGL2) {
    return "low";
  }
  if (baseTier === "high" && caps.maxTextureSize < 8192) {
    return "medium";
  }
  return baseTier;
}

/**
 * Pure quality-tier detection:
 * - `low`: `deviceMemory <= 4` OR `hardwareConcurrency <= 4` OR `Save-Data`
 * - `medium`: touch default
 * - `high`: desktop default
 */
export function detectDeviceQualityTier(
  signals: QualityDeviceSignals = readBrowserDeviceSignals(),
): QualityTier {
  const lowMem = typeof signals.deviceMemory === "number" && signals.deviceMemory <= 4;
  const lowCpu =
    typeof signals.hardwareConcurrency === "number" &&
    signals.hardwareConcurrency > 0 &&
    signals.hardwareConcurrency <= 4;
  if (lowMem || lowCpu || Boolean(signals.saveData)) {
    return "low";
  }
  if (signals.isTouch) {
    return "medium";
  }
  return "high";
}

const TIER_RANK: Readonly<Record<QualityTier, number>> = {
  low: 0,
  medium: 1,
  high: 2,
};

export function minQualityTier(a: QualityTier, b: QualityTier): QualityTier {
  return TIER_RANK[a] <= TIER_RANK[b] ? a : b;
}

export function stepDownQualityTier(tier: QualityTier): QualityTier {
  if (tier === "high") return "medium";
  if (tier === "medium") return "low";
  return "low";
}

export function stepUpQualityTier(tier: QualityTier, ceiling: QualityTier = "high"): QualityTier {
  const next: QualityTier = tier === "low" ? "medium" : tier === "medium" ? "high" : "high";
  return minQualityTier(next, ceiling);
}

export function resolveEffectiveQualityTier(
  preference: GraphicsPreference,
  detectedTier: QualityTier,
  adaptiveDrops: number,
  learnedTier?: QualityTier | null,
): QualityTier {
  if (preference === "smooth") return "low";
  if (preference === "detailed") return "high";
  let tier = learnedTier ? minQualityTier(detectedTier, learnedTier) : detectedTier;
  const drops = Math.max(0, Math.min(2, Math.floor(adaptiveDrops)));
  for (let i = 0; i < drops; i += 1) {
    tier = stepDownQualityTier(tier);
  }
  return tier;
}

export function loadGraphicsPreference(): GraphicsPreference {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(GRAPHICS_PREF_STORAGE_KEY);
    if (raw === "auto" || raw === "smooth" || raw === "detailed") {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return "auto";
}

export function saveGraphicsPreference(pref: GraphicsPreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GRAPHICS_PREF_STORAGE_KEY, pref);
  } catch {
    // Ignore quota/privacy errors
  }
}

export function loadLearnedQualityTier(): QualityTier | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LEARNED_TIER_STORAGE_KEY);
    if (raw === "low" || raw === "medium" || raw === "high") {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function saveLearnedQualityTier(tier: QualityTier): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEARNED_TIER_STORAGE_KEY, tier);
  } catch {
    // Ignore storage errors
  }
}

export function clearLearnedQualityTier(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEARNED_TIER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Zero-allocation per-frame monitor for adaptive quality management with hysteresis.
 *
 * - Steps down on sustained degradation (`avgFrameMs > 36 ms` over `4 s`, after `1.5 s` warmup).
 * - Steps up cautiously ONLY when `allowStepUp` is enabled, `tier < ceilingTier`, at least
 *   `12 s` have passed since the last step-down, average frame time stays `< 20 ms` (> 50 FPS)
 *   for a continuous `16 s` window, and at most `1` step-up has occurred this session.
 *   Never oscillates.
 */
export class AdaptiveQualityMonitor {
  private tier: QualityTier;
  private ceilingTier: QualityTier;
  private warmupElapsedMs = 0;
  private windowElapsedMs = 0;
  private windowFrameCount = 0;
  private smoothElapsedMs = 0;
  private smoothFrameCount = 0;
  private sinceLastDropMs = Number.POSITIVE_INFINITY;
  private dropsCount = 0;
  private stepUpsCount = 0;

  constructor(
    initialTier: QualityTier,
    private readonly windowMs = ADAPTIVE_WINDOW_MS,
    private readonly thresholdMs = ADAPTIVE_FRAME_TIME_THRESHOLD_MS,
    private readonly warmupMs = ADAPTIVE_WARMUP_MS,
    options?: {
      ceilingTier?: QualityTier;
      allowStepUp?: boolean;
      stepUpWindowMs?: number;
      stepUpThresholdMs?: number;
      stepUpCooldownMs?: number;
    },
  ) {
    this.tier = initialTier;
    this.ceilingTier = options?.ceilingTier ?? initialTier;
    this.allowStepUp = options?.allowStepUp ?? false;
    this.stepUpWindowMs = options?.stepUpWindowMs ?? ADAPTIVE_STEP_UP_WINDOW_MS;
    this.stepUpThresholdMs = options?.stepUpThresholdMs ?? ADAPTIVE_STEP_UP_THRESHOLD_MS;
    this.stepUpCooldownMs = options?.stepUpCooldownMs ?? ADAPTIVE_STEP_UP_COOLDOWN_MS;
  }

  private readonly allowStepUp: boolean;
  private readonly stepUpWindowMs: number;
  private readonly stepUpThresholdMs: number;
  private readonly stepUpCooldownMs: number;

  public getTier(): QualityTier {
    return this.tier;
  }

  public getDropsCount(): number {
    return this.dropsCount;
  }

  public getStepUpsCount(): number {
    return this.stepUpsCount;
  }

  /** Resets monitor when user explicitly changes Graphics preference or capability cap lowers ceiling. */
  public resetToTier(nextTier: QualityTier, nextCeiling?: QualityTier): void {
    this.tier = nextTier;
    if (nextCeiling) this.ceilingTier = nextCeiling;
    this.warmupElapsedMs = 0;
    this.windowElapsedMs = 0;
    this.windowFrameCount = 0;
    this.smoothElapsedMs = 0;
    this.smoothFrameCount = 0;
    this.sinceLastDropMs = Number.POSITIVE_INFINITY;
    this.dropsCount = 0;
    this.stepUpsCount = 0;
  }

  /**
   * Records a rendered frame delta in seconds. Returns the new `QualityTier` ONLY when a
   * tier transition occurs, otherwise returns `null` (zero React state churn).
   */
  public recordFrame(deltaSec: number): QualityTier | null {
    if (!Number.isFinite(deltaSec) || deltaSec <= 0) return null;

    // Cap extreme background-tab spike deltas so resuming from another tab does not false-trigger
    const dtMs = Math.min(250, deltaSec * 1000);

    if (this.warmupElapsedMs < this.warmupMs) {
      this.warmupElapsedMs += dtMs;
      return null;
    }

    this.sinceLastDropMs += dtMs;

    // 1. Step-down monitor (if not already at low)
    if (this.tier !== "low") {
      this.windowElapsedMs += dtMs;
      this.windowFrameCount += 1;

      if (this.windowElapsedMs >= this.windowMs) {
        const avgFrameMs = this.windowElapsedMs / Math.max(1, this.windowFrameCount);
        this.windowElapsedMs = 0;
        this.windowFrameCount = 0;

        if (avgFrameMs > this.thresholdMs) {
          const next = stepDownQualityTier(this.tier);
          if (next !== this.tier) {
            this.tier = next;
            this.dropsCount += 1;
            this.sinceLastDropMs = 0;
            this.smoothElapsedMs = 0;
            this.smoothFrameCount = 0;
            return next;
          }
        }
      }
    }

    // 2. Cautious step-up monitor with strict hysteresis (never oscillates)
    if (
      this.allowStepUp &&
      this.stepUpsCount < 1 &&
      TIER_RANK[this.tier] < TIER_RANK[this.ceilingTier] &&
      this.sinceLastDropMs >= this.stepUpCooldownMs
    ) {
      if (dtMs > this.stepUpThresholdMs * 1.5) {
        // Any heavy frame resets smooth streak immediately
        this.smoothElapsedMs = 0;
        this.smoothFrameCount = 0;
        return null;
      }
      this.smoothElapsedMs += dtMs;
      this.smoothFrameCount += 1;
      if (this.smoothElapsedMs >= this.stepUpWindowMs) {
        const avgSmoothMs = this.smoothElapsedMs / Math.max(1, this.smoothFrameCount);
        this.smoothElapsedMs = 0;
        this.smoothFrameCount = 0;
        if (avgSmoothMs <= this.stepUpThresholdMs) {
          const next = stepUpQualityTier(this.tier, this.ceilingTier);
          if (next !== this.tier) {
            this.tier = next;
            this.stepUpsCount += 1;
            this.windowElapsedMs = 0;
            this.windowFrameCount = 0;
            return next;
          }
        }
      }
    }

    return null;
  }
}

/**
 * Downscales an HTMLCanvasElement in place (returning a new resized canvas) when its
 * largest edge exceeds `maxEdgePx` (used for P-02: 768 px cap on low tier).
 */
export function downscaleCanvasToMaxEdge(
  source: HTMLCanvasElement,
  maxEdgePx: number,
): HTMLCanvasElement {
  const maxDim = Math.max(source.width, source.height);
  if (maxDim <= maxEdgePx || maxEdgePx <= 0 || typeof document === "undefined") {
    return source;
  }
  const scale = maxEdgePx / maxDim;
  const targetW = Math.max(1, Math.round(source.width * scale));
  const targetH = Math.max(1, Math.round(source.height * scale));
  const resized = document.createElement("canvas");
  resized.width = targetW;
  resized.height = targetH;
  const ctx = resized.getContext("2d");
  if (!ctx) return source;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return resized;
}
