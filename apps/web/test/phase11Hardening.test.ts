import { describe, expect, it, beforeEach } from "vitest";
import {
  AdaptiveQualityMonitor,
  clearLearnedQualityTier,
  detectDeviceQualityTier,
  getQualityTierConfig,
  loadLearnedQualityTier,
  refineTierWithCapabilities,
  resolveEffectiveQualityTier,
  saveLearnedQualityTier,
} from "../src/walk/qualityTier.js";
import {
  computeGalleryLoadingState,
  LOADING_ANTI_FLASH_MS,
  LOADING_ESCAPE_THRESHOLD_MS,
  LOADING_SLOW_THRESHOLD_MS,
} from "../src/walk/loadingTelemetry.js";

describe("Phase 11 P1 — Quality Tiers, WebGL Capabilities, Hysteresis & Learned Tier", () => {
  beforeEach(() => {
    clearLearnedQualityTier();
  });

  it("refines tier using real WebGL hardware capabilities (no UA sniffing)", () => {
    // 2048px GPU -> low; 4096px WebGL2 GPU -> medium (Phase 12: keeps MSAA + 2K wall textures)
    expect(
      refineTierWithCapabilities("high", {
        maxTextureSize: 2048,
        maxCombinedTextureUnits: 16,
        supportsAstc: false,
        supportsEtc2: false,
        supportsBptc: false,
        supportsS3tc: false,
        isWebGL2: true,
      }),
    ).toBe("low");

    expect(
      refineTierWithCapabilities("high", {
        maxTextureSize: 4096,
        maxCombinedTextureUnits: 16,
        supportsAstc: false,
        supportsEtc2: false,
        supportsBptc: false,
        supportsS3tc: false,
        isWebGL2: true,
      }),
    ).toBe("medium");

    expect(
      refineTierWithCapabilities("high", {
        maxTextureSize: 8192,
        maxCombinedTextureUnits: 16,
        supportsAstc: true,
        supportsEtc2: true,
        supportsBptc: false,
        supportsS3tc: false,
        isWebGL2: false,
      }),
    ).toBe("low");

    expect(
      refineTierWithCapabilities("high", {
        maxTextureSize: 8192,
        maxCombinedTextureUnits: 32,
        supportsAstc: false,
        supportsEtc2: false,
        supportsBptc: true,
        supportsS3tc: true,
        isWebGL2: true,
      }),
    ).toBe("high");
  });

  it("caps low DPR [1, 1.25], medium DPR [1, 1.5], high DPR [1, 1.6] with bounded GLB & artwork concurrency", () => {
    const low = getQualityTierConfig("low");
    const med = getQualityTierConfig("medium");
    const high = getQualityTierConfig("high");
    expect(low.dpr).toEqual([1, 1.25]);
    expect(med.dpr).toEqual([1, 1.5]);
    expect(high.dpr).toEqual([1, 1.6]);
    expect(low.maxConcurrentGlbLoads).toBeLessThanOrEqual(med.maxConcurrentGlbLoads);
    expect(med.maxConcurrentGlbLoads).toBeLessThanOrEqual(high.maxConcurrentGlbLoads);
    expect(low.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(med.maxConcurrentArtworkDecodes);
    expect(med.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(high.maxConcurrentArtworkDecodes);
  });

  it("persists learned tier locally and respects manual Smooth/Detailed overrides", () => {
    const store = new Map<string, string>();
    const prevWin = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    try {
      expect(loadLearnedQualityTier()).toBeNull();
      saveLearnedQualityTier("low");
      expect(loadLearnedQualityTier()).toBe("low");

      expect(resolveEffectiveQualityTier("auto", "high", 0, "low")).toBe("low");
      expect(resolveEffectiveQualityTier("detailed", "high", 0, "low")).toBe("high");
      expect(resolveEffectiveQualityTier("smooth", "high", 0, "high")).toBe("low");
      clearLearnedQualityTier();
      expect(loadLearnedQualityTier()).toBeNull();
    } finally {
      (globalThis as { window?: unknown }).window = prevWin;
    }
  });

  it("steps down on sustained slow frames and steps up cautiously at most once with hysteresis (never oscillates)", () => {
    const mon = new AdaptiveQualityMonitor("high", 1000, 36, 200, {
      ceilingTier: "high",
      allowStepUp: true,
      stepUpWindowMs: 2000,
      stepUpThresholdMs: 20,
      stepUpCooldownMs: 1000,
    });

    // Warmup (250 ms)
    expect(mon.recordFrame(0.25)).toBeNull();

    // 1.1 s of 50 ms frames (20 FPS) -> step down high -> medium
    let dropped: string | null = null;
    for (let i = 0; i < 25; i += 1) {
      const res = mon.recordFrame(0.05);
      if (res) dropped = res;
    }
    expect(dropped).toBe("medium");
    expect(mon.getDropsCount()).toBe(1);

    // During cooldown (1 s), even fast 16 ms frames must NOT step up
    for (let i = 0; i < 50; i += 1) {
      expect(mon.recordFrame(0.016)).toBeNull();
    }

    // After cooldown + 2 s of sustained smooth 16 ms frames -> cautious single step-up medium -> high
    let steppedUp: string | null = null;
    for (let i = 0; i < 160; i += 1) {
      const res = mon.recordFrame(0.016);
      if (res) steppedUp = res;
    }
    expect(steppedUp).toBe("high");
    expect(mon.getStepUpsCount()).toBe(1);

    // If it drops again (full >1s window of slow 50ms frames), max 1 step-up per session prevents oscillation!
    for (let i = 0; i < 60; i += 1) {
      if (mon.recordFrame(0.05) === "medium") break;
    }
    expect(mon.getTier()).toBe("medium");
    for (let i = 0; i < 400; i += 1) {
      expect(mon.recordFrame(0.016)).toBeNull();
    }
    expect(mon.getTier()).toBe("medium");
  });

  it("detects touch device without low memory as medium tier and 2 GB device as low tier", () => {
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 6, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 4, hardwareConcurrency: 8, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 2, hardwareConcurrency: 4, isTouch: true })).toBe("low");
  });
});

describe("Phase 11 P1 — D32 Gallery Loading Stage & Anti-Flash / Slow-Network Guards", () => {
  it("suppresses overlay flash on fast loads (< 180 ms) and shows honest indeterminate state before counts arrive", () => {
    const fast = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: LOADING_ANTI_FLASH_MS - 50,
      first3dFrameReady: false,
      themeReady: false,
      glbExpected: 0,
      glbLoaded: 0,
      glbFailed: 0,
      artTotal: 12,
      artReady: 0,
      artInFlight: 0,
    });
    expect(fast.showOverlay).toBe(false);
    expect(fast.percent).toBeUndefined();
    expect(fast.stage).toBe("theme");
  });

  it("reports real object and artwork counts without fake 100% until room and visible artworks are ready", () => {
    const midObj = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 600,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 20,
      glbLoaded: 10,
      glbFailed: 0,
      artTotal: 12,
      artReady: 2,
      artInFlight: 4,
    });
    expect(midObj.showOverlay).toBe(true);
    expect(midObj.stage).toBe("objects");
    expect(midObj.done).toBe(10);
    expect(midObj.total).toBe(20);
    expect(midObj.percent).toBeGreaterThan(0);
    expect(midObj.percent).toBeLessThan(100);
    expect(midObj.isReadyToEnter).toBe(false);

    const ready = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 1400,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 20,
      glbLoaded: 20,
      glbFailed: 0,
      artTotal: 12,
      artReady: 6,
      artInFlight: 0,
    });
    expect(ready.isReadyToEnter).toBe(true);
    expect(ready.stage).toBe("ready");
    expect(ready.percent).toBe(100);
    expect(ready.showOverlay).toBe(false);
  });

  it("surfaces slow-network retry at 10 s and Enter-anyway escape hatch at 16 s so it never spins forever", () => {
    const slow = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: LOADING_SLOW_THRESHOLD_MS + 100,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 20,
      glbLoaded: 4,
      glbFailed: 0,
      artTotal: 12,
      artReady: 0,
      artInFlight: 4,
    });
    expect(slow.isSlow).toBe(true);
    expect(slow.canEnterAnyway).toBe(false);

    const escape = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: LOADING_ESCAPE_THRESHOLD_MS + 100,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 20,
      glbLoaded: 4,
      glbFailed: 2,
      artTotal: 12,
      artReady: 0,
      artInFlight: 0,
    });
    expect(escape.isSlow).toBe(true);
    expect(escape.canEnterAnyway).toBe(true);
  });
});
