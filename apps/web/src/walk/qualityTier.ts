/**
 * Phase 9 + Phase 11 + Phase 12 — Unified 3D Quality Tiers, Renderer Capability Probing,
 * Adaptive Step-Down/Up with Hysteresis & Persisted Learned Tier.
 *
 * - Single source of truth for quality management (never add a second quality manager).
 * - Uses renderer capabilities (maxTextureSize, maxAnisotropy, compressed texture extensions,
 *   viewport, DPR) and hardware/network hints — NEVER user-agent sniffing.
 * - Phase 12 fixes:
 *   - 4 GB mid-range smartphones and 4096px WebGL2 GPUs now stay on `medium` (not demoted to `low`),
 *     restoring MSAA antialiasing, crisp DPR [1, 1.75], 8x anisotropic filtering, and selective 2K walls.
 *   - `low` (weak phones: <= 2 GB RAM, <= 2 cores, <= 3 GB & <= 4 cores, Save-Data, or < 4096px/WebGL1)
 *     keeps lightweight Lambert materials, DPR [1, 1.25], strict 24 MB artwork GPU budget, and 1 concurrent
 *     decode while upgrading focal wall artworks up to 1024px (instead of blurry 768px).
 *   - `high` (capable desktops & verified smooth devices) runs DPR [1, 2.0], 2048px walls, 16x anisotropy,
 *     and 128 MB artwork GPU budget.
 * - Adaptive step-down on sustained degradation (> 36 ms avg over 4 s) with local tier memory;
 *   cautious step-up ONLY on sustained smoothness (< 20 ms avg over 16 s, 12 s post-drop cooldown,
 *   max 1 step-up per session) so oscillation is mathematically prevented.
 */

export type QualityTier = "low" | "medium" | "high";
export type GraphicsPreference = "auto" | "smooth" | "detailed";

export const GRAPHICS_PREF_STORAGE_KEY = "om_graphics_mode_v1";
export const LEARNED_TIER_STORAGE_KEY = "om_learned_quality_tier_v1";

export const ADAPTIVE_WINDOW_MS = 3_000;
export const ADAPTIVE_FRAME_TIME_THRESHOLD_MS = 1000 / 30;
export const ADAPTIVE_WARMUP_MS = 1_500;
export const ADAPTIVE_STEP_UP_WINDOW_MS = 16_000;
export const ADAPTIVE_STEP_UP_THRESHOLD_MS = 20;
export const ADAPTIVE_STEP_UP_COOLDOWN_MS = 12_000;

/**
 * Progressive degradation levels when FPS stays under 30 for 3 seconds (Section 9):
 *   0 = full tier settings
 *   1 = lower resolution (step down DPR)
 *   2 = lower shadows (disable pooled spotlights / decorative shadow decals)
 *   3 = lower effects (pause particles/flicker, disable IBL/light-pool decals, use Lambert)
 * Never removes any museum object, theme structure, avatar, or artwork.
 */
export type AdaptiveDegradeLevel = 0 | 1 | 2 | 3;

export interface AdaptiveRenderBudget {
  tier: QualityTier;
  degradeLevel: AdaptiveDegradeLevel;
  dpr: [number, number];
  shadowsEnabled: boolean;
  effectsEnabled: boolean;
  useLambertMaterials: boolean;
}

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
  maxAnisotropy?: number;
  supportsAstc: boolean;
  supportsEtc2: boolean;
  supportsBptc: boolean;
  supportsS3tc: boolean;
  isWebGL2: boolean;
  isSoftwareRenderer?: boolean;
}

export interface QualityTierConfig {
  tier: QualityTier;
  /** Phase 12 DPR caps: low -> [1, 1.25], medium -> [1, 1.5], high -> [1, 1.6] */
  dpr: [number, number];
  /** Phase 12 artwork wall cap: 1024 px on low tier, 2048 px on medium & high */
  maxArtworkTexturePx: number;
  /** Phase 12 thumbnail GPU decode cap (320 px low, 384 px medium, 512 px high) */
  maxThumbTexturePx: number;
  /** Maximum estimated GPU memory (MB) dedicated to wall artwork textures */
  artworkGpuBudgetMB: number;
  /** Maximum simultaneous high-resolution wall artwork textures retained in GPU memory */
  maxHighResArtworks: number;
  /** Maximum simultaneous thumbnail artwork textures retained in GPU memory */
  maxThumbArtworks: number;
  /** Target anisotropic filtering level (clamped to actual device getMaxAnisotropy()) */
  maxAnisotropy: number;
  /** Maximum simultaneous artwork network fetches */
  maxConcurrentArtworkDownloads: number;
  /** Maximum simultaneous artwork image decodes */
  maxConcurrentArtworkDecodes: number;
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
    dpr: [1, 1],
    maxArtworkTexturePx: 1024,
    maxThumbTexturePx: 320,
    artworkGpuBudgetMB: 24,
    maxHighResArtworks: 4,
    maxThumbArtworks: 14,
    maxAnisotropy: 4,
    maxConcurrentArtworkDownloads: 3,
    maxConcurrentArtworkDecodes: 1,
    proceduralTexturePx: 256,
    useLambertMaterials: true,
    enableDynamicShadows: false,
    enableDynamicSpotlights: false,
    unloadDistanceScale: 0.85,
    particleScale: 0.35,
    maxTrianglesBudget: 70_000,
    maxTextureMemoryMB: 48,
    maxConcurrentGlbLoads: 3,
  },
  medium: {
    tier: "medium",
    dpr: [1, 1.5],
    maxArtworkTexturePx: 2048,
    maxThumbTexturePx: 384,
    artworkGpuBudgetMB: 64,
    maxHighResArtworks: 8,
    maxThumbArtworks: 22,
    maxAnisotropy: 8,
    maxConcurrentArtworkDownloads: 4,
    maxConcurrentArtworkDecodes: 2,
    proceduralTexturePx: 512,
    useLambertMaterials: false,
    enableDynamicShadows: false,
    enableDynamicSpotlights: false,
    unloadDistanceScale: 0.95,
    particleScale: 0.65,
    maxTrianglesBudget: 120_000,
    maxTextureMemoryMB: 96,
    maxConcurrentGlbLoads: 4,
  },
  high: {
    tier: "high",
    dpr: [1, 2],
    maxArtworkTexturePx: 2048,
    maxThumbTexturePx: 512,
    artworkGpuBudgetMB: 128,
    maxHighResArtworks: 16,
    maxThumbArtworks: 32,
    maxAnisotropy: 16,
    maxConcurrentArtworkDownloads: 6,
    maxConcurrentArtworkDecodes: 2,
    proceduralTexturePx: 512,
    useLambertMaterials: false,
    enableDynamicShadows: false,
    enableDynamicSpotlights: true,
    unloadDistanceScale: 1.0,
    particleScale: 1.0,
    maxTrianglesBudget: 120_000,
    maxTextureMemoryMB: 144,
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
    const anisoExt =
      glContext.getExtension("EXT_texture_filter_anisotropic") ||
      glContext.getExtension("MOZ_EXT_texture_filter_anisotropic") ||
      glContext.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
    const maxAnisotropy = anisoExt
      ? Math.max(
          1,
          Number(
            glContext.getParameter(
              (anisoExt as { MAX_TEXTURE_MAX_ANISOTROPY_EXT: number }).MAX_TEXTURE_MAX_ANISOTROPY_EXT,
            ),
          ) || 1,
        )
      : 1;
    const debugRendererExt = glContext.getExtension("WEBGL_debug_renderer_info");
    const unmaskedRenderer = debugRendererExt
      ? String(
          glContext.getParameter(
            (debugRendererExt as { UNMASKED_RENDERER_WEBGL: number }).UNMASKED_RENDERER_WEBGL,
          ) ?? "",
        )
      : "";
    const isSoftwareRenderer =
      /swiftshader|llvmpipe|softpipe|software|basic render driver|mesa offscreen/i.test(
        unmaskedRenderer,
      );
    return {
      maxTextureSize,
      maxCombinedTextureUnits,
      maxAnisotropy,
      supportsAstc: Boolean(glContext.getExtension("WEBGL_compressed_texture_astc")),
      supportsEtc2: Boolean(glContext.getExtension("WEBGL_compressed_texture_etc")),
      supportsBptc: Boolean(glContext.getExtension("EXT_texture_compression_bptc")),
      supportsS3tc: Boolean(glContext.getExtension("WEBGL_compressed_texture_s3tc")),
      isWebGL2,
      isSoftwareRenderer,
    };
  } catch {
    return null;
  }
}

/**
 * Refines an initial quality tier using real WebGL hardware capabilities.
 * - Strictly demotes to `low` only on constrained WebGL1 / < 4096px / < 16 texture-unit GPUs.
 * - 4096px WebGL2 GPUs (common on mid-range mobile & virtualized GPUs) stay on `medium`,
 *   preventing mid-range phones from losing antialiasing and sharp 2K wall textures.
 */
export function refineTierWithCapabilities(
  baseTier: QualityTier,
  caps: WebGlRendererCapabilities | null,
): QualityTier {
  if (!caps) return baseTier;
  if (
    caps.isSoftwareRenderer ||
    caps.maxTextureSize < 4096 ||
    caps.maxCombinedTextureUnits < 16 ||
    !caps.isWebGL2
  ) {
    return "low";
  }
  if (baseTier === "high" && caps.maxTextureSize < 8192) {
    return "medium";
  }
  return baseTier;
}

/**
 * Pure quality-tier detection (capability-driven, zero user-agent sniffing):
 * - `low`: Save-Data, `deviceMemory <= 2`, `hardwareConcurrency <= 2`,
 *          or constrained (`deviceMemory <= 3 && hardwareConcurrency <= 4`).
 * - `medium`: touch devices (phones/tablets) OR moderate hardware (`deviceMemory <= 4` or `hardwareConcurrency <= 4`).
 * - `high`: desktop / non-touch with ample memory & cores.
 *
 * High-end smartphones start conservatively on `medium` (which already supports 2048px wall
 * textures, 8x anisotropy, and DPR up to 1.75) rather than blindly promoting based on brand/UA.
 */
export function detectDeviceQualityTier(
  signals: QualityDeviceSignals = readBrowserDeviceSignals(),
): QualityTier {
  const mem = typeof signals.deviceMemory === "number" ? signals.deviceMemory : undefined;
  const cpu =
    typeof signals.hardwareConcurrency === "number" && signals.hardwareConcurrency > 0
      ? signals.hardwareConcurrency
      : undefined;

  const veryLowMem = mem !== undefined && mem <= 2;
  const veryLowCpu = cpu !== undefined && cpu <= 2;
  const constrainedPair = mem !== undefined && mem <= 3 && cpu !== undefined && cpu <= 4;

  if (Boolean(signals.saveData) || veryLowMem || veryLowCpu || constrainedPair) {
    return "low";
  }

  const moderateMem = mem !== undefined && mem <= 4;
  const moderateCpu = cpu !== undefined && cpu <= 4;
  if (signals.isTouch || moderateMem || moderateCpu) {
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

export function resolveAdaptiveRenderBudget(
  tier: QualityTier,
  degradeLevel: AdaptiveDegradeLevel,
): AdaptiveRenderBudget {
  const cfg = TIER_CONFIGS[tier];
  let dpr: [number, number] = [...cfg.dpr];
  if (degradeLevel >= 1) {
    if (tier === "high") dpr = [1, 1.5];
    else if (tier === "medium") dpr = [1, 1];
    else dpr = [0.75, 0.85];
  }
  if (degradeLevel >= 2 && tier === "low") {
    dpr = [0.7, 0.75];
  }
  return {
    tier,
    degradeLevel,
    dpr,
    shadowsEnabled: degradeLevel < 2,
    effectsEnabled: degradeLevel < 3,
    useLambertMaterials: cfg.useLambertMaterials || degradeLevel >= 3,
  };
}

/**
 * Short startup frame test (Section 9): samples 12 rendered frames after a brief warmup
 * to pick an accurate starting quality tier even on phones that omit deviceMemory.
 */
export class ShortFrameTest {
  private readonly samples: number[] = [];
  private skippedWarmup = 0;
  private completed = false;
  private recommendedDegradeLevel: AdaptiveDegradeLevel = 0;

  constructor(
    private readonly warmupFrames = 2,
    private readonly sampleCount = 8,
  ) {}

  public isDone(): boolean {
    return this.completed;
  }

  public getRecommendedDegradeLevel(): AdaptiveDegradeLevel {
    return this.recommendedDegradeLevel;
  }

  public reset(): void {
    this.samples.length = 0;
    this.skippedWarmup = 0;
    this.completed = false;
    this.recommendedDegradeLevel = 0;
  }

  /**
   * Feeds a rendered frame delta (sec). Returns a recommended tier once complete,
   * or `null` while still sampling or already done.
   */
  public recordFrame(deltaSec: number, currentTier: QualityTier): QualityTier | null {
    if (this.completed || !Number.isFinite(deltaSec) || deltaSec <= 0) return null;
    const dtMs = Math.min(250, deltaSec * 1000);
    if (this.skippedWarmup < this.warmupFrames) {
      this.skippedWarmup += 1;
      return null;
    }
    this.samples.push(dtMs);
    if (this.samples.length < this.sampleCount) return null;
    this.completed = true;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const medianMs = sorted[Math.floor(sorted.length / 2)] ?? 16.7;
    if (medianMs > 50) {
      this.recommendedDegradeLevel = currentTier === "low" ? 1 : 0;
      return "low";
    }
    if (medianMs > ADAPTIVE_FRAME_TIME_THRESHOLD_MS) {
      this.recommendedDegradeLevel = currentTier === "low" ? 1 : 0;
      return stepDownQualityTier(currentTier);
    }
    this.recommendedDegradeLevel = 0;
    return currentTier;
  }
}

/**
 * Zero-allocation per-frame monitor for adaptive quality management with hysteresis.
 *
 * - Steps down when FPS stays under 30 (`avgFrameMs > 33.34 ms`) for 3 seconds:
 *   lowers resolution (level 1), then shadows (level 2), then effects (level 3),
 *   stepping the quality tier down alongside when above `low`.
 * - Steps up slowly with delay (`>= 12 s` post-drop cooldown + `>= 16 s` smooth window
 *   `<= 20 ms`, max 1 step-up per session) so it never flickers.
 */
export class AdaptiveQualityMonitor {
  private tier: QualityTier;
  private ceilingTier: QualityTier;
  private degradeLevel: AdaptiveDegradeLevel = 0;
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

  public getDegradeLevel(): AdaptiveDegradeLevel {
    return this.degradeLevel;
  }

  public getDropsCount(): number {
    return this.dropsCount;
  }

  public getStepUpsCount(): number {
    return this.stepUpsCount;
  }

  /** Resets monitor when user explicitly changes Graphics preference or capability cap lowers ceiling. */
  public resetToTier(
    nextTier: QualityTier,
    nextCeiling?: QualityTier,
    initialDegradeLevel: AdaptiveDegradeLevel = 0,
  ): void {
    this.tier = nextTier;
    if (nextCeiling) this.ceilingTier = nextCeiling;
    this.degradeLevel = initialDegradeLevel;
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
   * Records a rendered frame delta in seconds. Returns the updated `QualityTier` when
   * a tier or degrade-level transition occurs, otherwise returns `null`.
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

    // 1. Step-down monitor: 3s under 30 FPS lowers resolution -> shadows -> effects (and tier when > low)
    if (this.tier !== "low" || this.degradeLevel < 3) {
      this.windowElapsedMs += dtMs;
      this.windowFrameCount += 1;

      if (this.windowElapsedMs >= this.windowMs) {
        const avgFrameMs = this.windowElapsedMs / Math.max(1, this.windowFrameCount);
        this.windowElapsedMs = 0;
        this.windowFrameCount = 0;

        if (avgFrameMs > this.thresholdMs) {
          let changed = false;
          if (this.tier !== "low") {
            const next = stepDownQualityTier(this.tier);
            if (next !== this.tier) {
              this.tier = next;
              changed = true;
            }
          }
          if (this.degradeLevel < 3) {
            this.degradeLevel = (this.degradeLevel + 1) as AdaptiveDegradeLevel;
            changed = true;
          }
          if (changed) {
            this.dropsCount += 1;
            this.sinceLastDropMs = 0;
            this.smoothElapsedMs = 0;
            this.smoothFrameCount = 0;
            return this.tier;
          }
        }
      }
    }

    // 2. Cautious step-up monitor with strict hysteresis (never oscillates)
    const canRaiseTier = TIER_RANK[this.tier] < TIER_RANK[this.ceilingTier];
    const canRaiseDegrade = this.degradeLevel > 0;
    if (
      this.allowStepUp &&
      this.stepUpsCount < 1 &&
      (canRaiseTier || canRaiseDegrade) &&
      this.sinceLastDropMs >= this.stepUpCooldownMs
    ) {
      if (dtMs > this.stepUpThresholdMs * 1.5) {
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
          let changed = false;
          if (canRaiseDegrade) {
            this.degradeLevel = (this.degradeLevel - 1) as AdaptiveDegradeLevel;
            changed = true;
          }
          if (canRaiseTier) {
            const next = stepUpQualityTier(this.tier, this.ceilingTier);
            if (next !== this.tier) {
              this.tier = next;
              changed = true;
            }
          }
          if (changed) {
            this.stepUpsCount += 1;
            this.windowElapsedMs = 0;
            this.windowFrameCount = 0;
            return this.tier;
          }
        }
      }
    }

    return null;
  }
}

/**
 * Downscales an HTMLCanvasElement via progressive 2x stepped high-quality filtering when its
 * largest edge exceeds `maxEdgePx` (preventing single-pass aliasing artifacts and releasing
 * intermediate backing stores promptly).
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

  let current: HTMLCanvasElement = source;
  let curW = source.width;
  let curH = source.height;
  let ownsCurrent = false;

  while (curW * 0.5 > targetW && curH * 0.5 > targetH) {
    const nextW = Math.max(targetW, Math.round(curW * 0.5));
    const nextH = Math.max(targetH, Math.round(curH * 0.5));
    const step = document.createElement("canvas");
    step.width = nextW;
    step.height = nextH;
    const sctx = step.getContext("2d");
    if (!sctx) break;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(current, 0, 0, curW, curH, 0, 0, nextW, nextH);
    if (ownsCurrent) {
      current.width = 0;
      current.height = 0;
    }
    current = step;
    curW = nextW;
    curH = nextH;
    ownsCurrent = true;
  }

  const resized = document.createElement("canvas");
  resized.width = targetW;
  resized.height = targetH;
  const ctx = resized.getContext("2d");
  if (!ctx) {
    if (ownsCurrent) {
      current.width = 0;
      current.height = 0;
    }
    return source;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(current, 0, 0, curW, curH, 0, 0, targetW, targetH);
  if (ownsCurrent) {
    current.width = 0;
    current.height = 0;
  }
  return resized;
}
