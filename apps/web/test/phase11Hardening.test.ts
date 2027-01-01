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
  LOADING_CROSSFADE_MS,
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

  it("enforces DPR floor >= 1.5 (low [1.5, 1.5], medium [1.5, 2], high [1.5, 2.5]) with parallel decode cap <= 2", () => {
    const low = getQualityTierConfig("low");
    const med = getQualityTierConfig("medium");
    const high = getQualityTierConfig("high");
    expect(low.dpr).toEqual([1.5, 1.5]);
    expect(med.dpr).toEqual([1.5, 2]);
    expect(high.dpr).toEqual([1.5, 2.5]);
    expect(low.maxConcurrentGlbLoads).toBeLessThanOrEqual(med.maxConcurrentGlbLoads);
    expect(med.maxConcurrentGlbLoads).toBeLessThanOrEqual(high.maxConcurrentGlbLoads);
    expect(low.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(med.maxConcurrentArtworkDecodes);
    expect(med.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(2);
    expect(high.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(2);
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

describe("Section 8 — Real-Progress Monotonic Museum Loading Screen & 15s Slow Notice", () => {
  it("reports real non-faked progress starting at 0% and never moves backward", () => {
    const initial = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 50,
      first3dFrameReady: false,
      themeReady: false,
      glbExpected: 10,
      glbLoaded: 0,
      glbFailed: 0,
      glbProgressUnits: 0,
      artTotal: 6,
      artReady: 0,
      artInFlight: 0,
      previousPercent: 0,
    });
    expect(initial.showOverlay).toBe(true);
    expect(initial.percent).toBe(0);
    expect(initial.stage).toBe("opening");

    const mid = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 600,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 10,
      glbLoaded: 10,
      glbFailed: 0,
      glbProgressUnits: 10,
      artTotal: 6,
      artReady: 2,
      artInFlight: 2,
      previousPercent: initial.percent,
    });
    expect(mid.stage).toBe("hanging");
    expect(mid.percent).toBeGreaterThan(50);
    expect(mid.percent).toBeLessThan(100);
    expect(mid.isReadyToEnter).toBe(false);

    // Even if inputs fluctuate or expected count grows, percent NEVER moves backward
    const neverBackward = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 700,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 20,
      glbLoaded: 10,
      glbFailed: 0,
      artTotal: 6,
      artReady: 2,
      artInFlight: 2,
      previousPercent: mid.percent,
    });
    expect(neverBackward.percent).toBeGreaterThanOrEqual(mid.percent);

    const ready = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 1400,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 10,
      glbLoaded: 10,
      glbFailed: 0,
      artTotal: 6,
      artReady: 6,
      artInFlight: 0,
      previousPercent: mid.percent,
    });
    expect(ready.isReadyToEnter).toBe(true);
    expect(ready.stage).toBe("almost-ready");
    expect(ready.percent).toBe(100);
    expect(ready.showOverlay).toBe(false);
    expect(LOADING_CROSSFADE_MS).toBe(300);
  });

  it("shows slow notice at 15s and keeps loading; supports honest failure state", () => {
    expect(LOADING_SLOW_THRESHOLD_MS).toBe(15_000);
    const before15s = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 14_500,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 10,
      glbLoaded: 4,
      glbFailed: 0,
      artTotal: 6,
      artReady: 0,
      artInFlight: 2,
    });
    expect(before15s.isSlow).toBe(false);

    const after15s = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 15_100,
      first3dFrameReady: true,
      themeReady: true,
      glbExpected: 10,
      glbLoaded: 4,
      glbFailed: 0,
      artTotal: 6,
      artReady: 0,
      artInFlight: 2,
    });
    expect(after15s.isSlow).toBe(true);
    expect(after15s.isReadyToEnter).toBe(false);
    expect(after15s.failed).toBe(false);

    const failed = computeGalleryLoadingState({
      hasSession: true,
      elapsedMs: 3_000,
      first3dFrameReady: false,
      themeReady: false,
      glbExpected: 10,
      glbLoaded: 0,
      glbFailed: 0,
      artTotal: 6,
      artReady: 0,
      artInFlight: 0,
      failed: true,
    });
    expect(failed.failed).toBe(true);
    expect(failed.showOverlay).toBe(true);
  });
});
