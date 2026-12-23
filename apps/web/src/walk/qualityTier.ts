/**
 * Phase 9 Step 1.2 — Unified 3D Quality Tiers, Adaptive Step-Down & Graphics Preference.
 *
 * Implements approved proposals:
 * - P-01: Canvas DPR `[1, 1.25]` on low tier, `[1, 1.5]` on medium & high tiers.
 * - P-02: 768 px near gallery texture cap when `deviceMemory <= 4` (low tier) + 20% tighter unload distance.
 * - P-03: Zero dynamic shadows and `MeshLambertMaterial` on low tier (no real-time shadows on low or medium).
 *
 * Tier detection:
 * - `low`: `deviceMemory <= 4` OR `hardwareConcurrency <= 4` OR `Save-Data`
 * - `medium`: touch default (`pointer: coarse` / `any-pointer: coarse` / touch mobile)
 * - `high`: desktop default
 *
 * Adaptive step-down:
 * - Monitors frame time over a 4-second window (after 1.5 s warmup).
 * - If average frame time over 4 s exceeds 36 ms, drops one tier (`high -> medium -> low`).
 * - NEVER oscillates upward in the same session.
 */

export type QualityTier = "low" | "medium" | "high";
export type GraphicsPreference = "auto" | "smooth" | "detailed";

export const GRAPHICS_PREF_STORAGE_KEY = "om_graphics_mode_v1";

export const ADAPTIVE_WINDOW_MS = 4_000;
export const ADAPTIVE_FRAME_TIME_THRESHOLD_MS = 36;
export const ADAPTIVE_WARMUP_MS = 1_500;

export interface QualityDeviceSignals {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  saveData?: boolean;
  isTouch?: boolean;
}

export interface QualityTierConfig {
  tier: QualityTier;
  /** P-01: low -> [1, 1.25], medium & high -> [1, 1.5] */
  dpr: [number, number];
  /** P-02: 768 px cap on low tier, 1024 px on medium & high */
  maxArtworkTexturePx: number;
  /** Section 3.3: procedural canvas texture size (256 px low, 512 px medium/high) */
  proceduralTexturePx: 256 | 512;
  /** P-03: Lambert materials on low tier, matte Standard on medium & high */
  useLambertMaterials: boolean;
  /** P-03 & Section 3.6: no dynamic shadows on low or medium */
  enableDynamicShadows: boolean;
  /** Disable pooled real-time SpotLights on low tier (rely on warm light-pool decals) */
  enableDynamicSpotlights: boolean;
  /** P-02: tighter far-room unload radius on low tier */
  unloadDistanceScale: number;
  /** Particle count multiplier per tier */
  particleScale: number;
  /** Maximum triangles budget per theme for this tier */
  maxTrianglesBudget: number;
  /** Maximum texture memory budget (MB) per theme for this tier */
  maxTextureMemoryMB: number;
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
  },
  medium: {
    tier: "medium",
    dpr: [1, 1.5],
    maxArtworkTexturePx: 1024,
    proceduralTexturePx: 512,
    useLambertMaterials: false,
    enableDynamicShadows: false,
    enableDynamicSpotlights: false,
    unloadDistanceScale: 1.0,
    particleScale: 0.7,
    maxTrianglesBudget: 120_000,
    maxTextureMemoryMB: 96,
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
  };
}

/**
 * Pure quality-tier detection per Section 1.2:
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

export function stepDownQualityTier(tier: QualityTier): QualityTier {
  if (tier === "high") return "medium";
  if (tier === "medium") return "low";
  return "low";
}

export function resolveEffectiveQualityTier(
  preference: GraphicsPreference,
  detectedTier: QualityTier,
  adaptiveDrops: number,
): QualityTier {
  if (preference === "smooth") return "low";
  if (preference === "detailed") return "high";
  let tier = detectedTier;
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

/**
 * Zero-allocation per-frame monitor for adaptive quality step-down (Section 1.2).
 * If average frame time over 4 seconds exceeds 36 ms, drops one tier and resets its window.
 * Never oscillates upward within the same session.
 */
export class AdaptiveQualityMonitor {
  private tier: QualityTier;
  private warmupElapsedMs = 0;
  private windowElapsedMs = 0;
  private windowFrameCount = 0;
  private dropsCount = 0;

  constructor(
    initialTier: QualityTier,
    private readonly windowMs = ADAPTIVE_WINDOW_MS,
    private readonly thresholdMs = ADAPTIVE_FRAME_TIME_THRESHOLD_MS,
    private readonly warmupMs = ADAPTIVE_WARMUP_MS,
  ) {
    this.tier = initialTier;
  }

  public getTier(): QualityTier {
    return this.tier;
  }

  public getDropsCount(): number {
    return this.dropsCount;
  }

  /** Resets monitor only when the user explicitly changes the Graphics preference. */
  public resetToTier(nextTier: QualityTier): void {
    this.tier = nextTier;
    this.warmupElapsedMs = 0;
    this.windowElapsedMs = 0;
    this.windowFrameCount = 0;
    this.dropsCount = 0;
  }

  /**
   * Records a rendered frame delta in seconds. Returns the new `QualityTier` ONLY when a
   * step-down occurs, otherwise returns `null` (so callers never trigger unnecessary React updates).
   */
  public recordFrame(deltaSec: number): QualityTier | null {
    if (this.tier === "low") return null;
    if (!Number.isFinite(deltaSec) || deltaSec <= 0) return null;

    // Cap extreme background-tab spike deltas so resuming from another tab does not false-trigger
    const dtMs = Math.min(250, deltaSec * 1000);

    if (this.warmupElapsedMs < this.warmupMs) {
      this.warmupElapsedMs += dtMs;
      return null;
    }

    this.windowElapsedMs += dtMs;
    this.windowFrameCount += 1;

    if (this.windowElapsedMs < this.windowMs) {
      return null;
    }

    const avgFrameMs = this.windowElapsedMs / Math.max(1, this.windowFrameCount);
    this.windowElapsedMs = 0;
    this.windowFrameCount = 0;

    if (avgFrameMs > this.thresholdMs) {
      const next = stepDownQualityTier(this.tier);
      if (next !== this.tier) {
        this.tier = next;
        this.dropsCount += 1;
        return next;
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
