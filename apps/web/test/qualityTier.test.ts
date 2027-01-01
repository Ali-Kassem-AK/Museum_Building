import { describe, expect, it } from "vitest";
import {
  AdaptiveQualityMonitor,
  MIN_RENDER_DPR_FLOOR,
  detectDeviceQualityTier,
  getPhotoTexturePolicy,
  getQualityTierConfig,
  resolveAdaptiveRenderBudget,
  resolveDprRangeForDevice,
  resolveEffectiveQualityTier,
} from "../src/walk/qualityTier.js";

describe("Phase 9 Step 1.2 — Unified Quality Tiers & Adaptive Step-Down", () => {
  it("detects low tier on weak hardware (<= 2 GB RAM, <= 2 cores, 3 GB + <= 4 cores, or Save-Data) and medium on 4 GB mid-range phones", () => {
    expect(detectDeviceQualityTier({ deviceMemory: 2, hardwareConcurrency: 8, isTouch: true })).toBe("low");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 2, isTouch: false })).toBe("low");
    expect(detectDeviceQualityTier({ deviceMemory: 3, hardwareConcurrency: 4, isTouch: true })).toBe("low");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 8, saveData: true, isTouch: false })).toBe("low");
    // Phase 12: 4 GB mid-range phones stay on medium (retaining MSAA, crisp DPR, and selective 2K wall textures)
    expect(detectDeviceQualityTier({ deviceMemory: 4, hardwareConcurrency: 6, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 4, hardwareConcurrency: 8, isTouch: false })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 4, isTouch: false })).toBe("medium");
  });

  it("detects medium on touch devices and high on desktop devices", () => {
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 8, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 8, isTouch: false })).toBe("high");
    expect(detectDeviceQualityTier({ isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ isTouch: false })).toBe("high");
  });

  it("enforces DPR range [1.5, 2.0] (or native DPR if lower), 2048px/1536px near sharp & 1024px wall caps, 6/12 sharp limits, anisotropy 8, and hardware-isolated photo policy", () => {
    const low = getQualityTierConfig("low");
    const med = getQualityTierConfig("medium");
    const high = getQualityTierConfig("high");

    expect(low.dpr).toEqual([1.5, 2]);
    expect(med.dpr).toEqual([1.5, 2]);
    expect(high.dpr).toEqual([1.5, 2]);

    // DPR floor never drops below 1.5 on phones, caps at 2.0, and respects 1.0x native displays
    expect(resolveDprRangeForDevice(low.dpr, 3)).toEqual([1.5, 2]);
    expect(resolveDprRangeForDevice(med.dpr, 3)).toEqual([1.5, 2]);
    expect(resolveDprRangeForDevice(high.dpr, 3)).toEqual([1.5, 2]);
    expect(resolveDprRangeForDevice(high.dpr, 1)).toEqual([1, 1]);
    expect(resolveAdaptiveRenderBudget("low", 3, 3).dpr[0]).toBeGreaterThanOrEqual(MIN_RENDER_DPR_FLOOR);
    expect(resolveAdaptiveRenderBudget("medium", 3, 3).dpr[0]).toBeGreaterThanOrEqual(MIN_RENDER_DPR_FLOOR);

    expect(low.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(2);
    expect(med.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(2);
    expect(high.maxConcurrentArtworkDecodes).toBeLessThanOrEqual(2);

    expect(low.maxArtworkTexturePx).toBe(1536);
    expect(med.maxArtworkTexturePx).toBe(2048);
    expect(high.maxArtworkTexturePx).toBe(2048);
    expect(low.maxWallTexturePx).toBe(1024);
    expect(med.maxWallTexturePx).toBe(1024);
    expect(high.maxWallTexturePx).toBe(1024);
    expect(low.maxHighResArtworks).toBe(6);
    expect(med.maxHighResArtworks).toBe(12);
    expect(high.maxHighResArtworks).toBe(12);
    expect(low.maxAnisotropy).toBe(8);
    expect(med.maxAnisotropy).toBe(8);
    expect(high.maxAnisotropy).toBe(8);

    // Hardware photo policy stays locked to device hardware regardless of Graphics setting
    const weakPol = getPhotoTexturePolicy("low");
    const stdPol = getPhotoTexturePolicy("medium");
    expect(weakPol.maxSharpTexturePx).toBe(1536);
    expect(weakPol.maxSharpArtworks).toBe(6);
    expect(stdPol.maxSharpTexturePx).toBe(2048);
    expect(stdPol.maxSharpArtworks).toBe(12);

    expect(low.proceduralTexturePx).toBe(256);
    expect(med.proceduralTexturePx).toBe(512);
    expect(high.proceduralTexturePx).toBe(512);

    expect(low.useLambertMaterials).toBe(true);
    expect(med.useLambertMaterials).toBe(false);
    expect(low.enableDynamicShadows).toBe(false);
    expect(med.enableDynamicShadows).toBe(false);
    expect(low.enableDynamicSpotlights).toBe(false);
  });

  it("resolves manual Auto / Smooth / Detailed preferences cleanly", () => {
    expect(resolveEffectiveQualityTier("smooth", "high", 0)).toBe("low");
    expect(resolveEffectiveQualityTier("detailed", "low", 2)).toBe("high");
    expect(resolveEffectiveQualityTier("auto", "high", 0)).toBe("high");
    expect(resolveEffectiveQualityTier("auto", "high", 1)).toBe("medium");
    expect(resolveEffectiveQualityTier("auto", "high", 2)).toBe("low");
    expect(resolveEffectiveQualityTier("auto", "high", 5)).toBe("low");
  });

  it("drops one tier when 4s average frame time > 36ms and never oscillates upward", () => {
    const mon = new AdaptiveQualityMonitor("high", 4000, 36, 1000);
    // Warmup 1s at slow frames should NOT trigger step-down
    for (let i = 0; i < 20; i += 1) {
      expect(mon.recordFrame(0.05)).toBeNull();
    }
    expect(mon.getTier()).toBe("high");

    // 4s window of 50ms frames (> 36ms) drops high -> medium
    let dropped: string | null = null;
    for (let i = 0; i < 85; i += 1) {
      const res = mon.recordFrame(0.05);
      if (res) {
        dropped = res;
        break;
      }
    }
    expect(dropped).toBe("medium");
    expect(mon.getTier()).toBe("medium");

    // Fast 16ms frames for 10 seconds MUST NEVER oscillate upward
    for (let i = 0; i < 650; i += 1) {
      expect(mon.recordFrame(0.016)).toBeNull();
    }
    expect(mon.getTier()).toBe("medium");

    // Another full 4s+ window of 45ms frames drops medium -> low
    let dropped2: string | null = null;
    for (let i = 0; i < 150; i += 1) {
      const res = mon.recordFrame(0.045);
      if (res) {
        dropped2 = res;
        break;
      }
    }
    expect(dropped2).toBe("low");
    expect(mon.getTier()).toBe("low");
    expect(mon.getDropsCount()).toBe(2);
  });
});
