import { describe, expect, it, vi } from "vitest";
import {
  isIPhoneUserAgent,
  isPhoneDevice,
  isSafariBrowserUserAgent,
  resolveStep2Variant,
  shouldStartMobileWelcome,
  supportsElementFullscreen,
  type MobileEntryCapabilities,
} from "../src/mobile/fullscreen.js";
import { getWelcomeCopy } from "../src/mobile/welcomeCopy.js";
import { createScreenWakeLockController } from "../src/mobile/wakeLock.js";
import {
  ADAPTIVE_FRAME_TIME_THRESHOLD_MS,
  ADAPTIVE_WINDOW_MS,
  AdaptiveQualityMonitor,
  ShortFrameTest,
  resolveAdaptiveRenderBudget,
} from "../src/walk/qualityTier.js";
import en from "../../../packages/ui/src/i18n/en.json" with { type: "json" };
import ar from "../../../packages/ui/src/i18n/ar.json" with { type: "json" };

describe("Mobile Entry Flow — Phone Gating, Feature Detection & Step Routing (Sections 1, 4, 5, 6)", () => {
  const baseAndroidPortrait: MobileEntryCapabilities = {
    isPhone: true,
    isLandscape: false,
    isInAppBrowser: false,
    canFullscreen: true,
    canOrientationLock: true,
    isIPhone: false,
    isSafari: false,
    isFullscreen: false,
    isStandalone: false,
  };

  it("triggers ONLY on coarse-pointer phones with short side < 600px (never desktop or tablets)", () => {
    expect(isPhoneDevice({ coarsePointer: true, width: 320, height: 568 })).toBe(true);
    expect(isPhoneDevice({ coarsePointer: true, width: 390, height: 844 })).toBe(true);
    expect(isPhoneDevice({ coarsePointer: true, width: 568, height: 260 })).toBe(true);
    expect(isPhoneDevice({ coarsePointer: true, width: 844, height: 390 })).toBe(true);
    // Tablets (>= 600px short side) and desktops (fine pointer) NEVER trigger
    expect(isPhoneDevice({ coarsePointer: true, width: 768, height: 1024 })).toBe(false);
    expect(isPhoneDevice({ coarsePointer: true, width: 600, height: 960 })).toBe(false);
    expect(isPhoneDevice({ coarsePointer: false, width: 390, height: 844 })).toBe(false);
  });

  it("routes portrait phone -> rotate, landscape phone -> fullscreen, in-app/completed -> skip", () => {
    expect(shouldStartMobileWelcome(baseAndroidPortrait, false)).toBe("rotate");
    expect(shouldStartMobileWelcome({ ...baseAndroidPortrait, isLandscape: true }, false)).toBe("fullscreen");
    // Already completed in sessionStorage -> skip
    expect(shouldStartMobileWelcome(baseAndroidPortrait, true)).toBeNull();
    // In-app browser (Instagram/Facebook/etc.) -> skip
    expect(shouldStartMobileWelcome({ ...baseAndroidPortrait, isInAppBrowser: true }, false)).toBeNull();
    // Desktop / tablet -> skip
    expect(shouldStartMobileWelcome({ ...baseAndroidPortrait, isPhone: false }, false)).toBeNull();
  });

  it("detects feature support and iPhone Safari vs other iPhone browsers honestly", () => {
    const safariUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1";
    const chromeIosUa =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1";
    const androidChromeUa =
      "Mozilla/5.0 (Linux; Android 13; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

    expect(isIPhoneUserAgent(safariUa)).toBe(true);
    expect(isSafariBrowserUserAgent(safariUa)).toBe(true);
    expect(isIPhoneUserAgent(chromeIosUa)).toBe(true);
    expect(isSafariBrowserUserAgent(chromeIosUa)).toBe(false);
    expect(isIPhoneUserAgent(androidChromeUa)).toBe(false);
    expect(isSafariBrowserUserAgent(androidChromeUa)).toBe(false);

    // Feature check respects fullscreenEnabled: false even on non-iPhone UA
    const disabledDoc = {
      fullscreenEnabled: false,
      documentElement: { requestFullscreen: () => Promise.resolve() },
    } as unknown as Document;
    expect(supportsElementFullscreen(disabledDoc, androidChromeUa)).toBe(false);

    // iPhone Safari -> iphone-safari Step 2; iPhone Chrome -> skip Step 2
    expect(
      resolveStep2Variant({
        canFullscreen: false,
        isFullscreen: false,
        isSafari: true,
        isStandalone: false,
      }),
    ).toBe("iphone-safari");
    expect(
      resolveStep2Variant({
        canFullscreen: false,
        isFullscreen: false,
        isSafari: false,
        isStandalone: false,
      }),
    ).toBe("skip");

    // Landscape iPhone Chrome skips entirely
    expect(
      shouldStartMobileWelcome(
        {
          ...baseAndroidPortrait,
          isLandscape: true,
          canFullscreen: false,
          canOrientationLock: false,
          isIPhone: true,
          isSafari: false,
        },
        false,
      ),
    ).toBeNull();
  });

  it("keeps embedded EN/AR welcome & loading copy strictly identical to Section 10 & i18n JSON", () => {
    const enCopy = getWelcomeCopy("en");
    const arCopy = getWelcomeCopy("ar");
    expect(enCopy.rotateTitle).toBe(en["welcome.rotateTitle"]);
    expect(enCopy.rotateHint).toBe(en["welcome.rotateHint"]);
    expect(enCopy.rotateForMe).toBe(en["welcome.rotateForMe"]);
    expect(enCopy.continueUpright).toBe(en["welcome.continueUpright"]);
    expect(enCopy.fullscreenTitle).toBe(en["welcome.fullscreenTitle"]);
    expect(enCopy.enterFullscreen).toBe(en["welcome.enterFullscreen"]);
    expect(enCopy.exitFullscreen).toBe(en["welcome.exitFullscreen"]);
    expect(enCopy.notNow).toBe(en["welcome.notNow"]);
    expect(enCopy.iphoneTitle).toBe(en["welcome.iphoneTitle"]);
    expect(enCopy.continueLabel).toBe(en["welcome.continue"]);
    expect(enCopy.fullscreenUnavailable).toBe(en["welcome.fullscreenUnavailable"]);
    expect(enCopy.loadingOpening).toBe(en["loading.opening"]);
    expect(enCopy.loadingHanging).toBe(en["loading.hanging"]);
    expect(enCopy.loadingAlmostReady).toBe(en["loading.almostReady"]);
    expect(enCopy.loadingTakingLonger).toBe(en["loading.takingLonger"]);
    expect(enCopy.loadingFailed).toBe(en["loading.failed"]);
    expect(enCopy.loadingTryAgain).toBe(en["loading.tryAgain"]);

    expect(arCopy.rotateTitle).toBe(ar["welcome.rotateTitle"]);
    expect(arCopy.rotateHint).toBe(ar["welcome.rotateHint"]);
    expect(arCopy.rotateForMe).toBe(ar["welcome.rotateForMe"]);
    expect(arCopy.continueUpright).toBe(ar["welcome.continueUpright"]);
    expect(arCopy.fullscreenTitle).toBe(ar["welcome.fullscreenTitle"]);
    expect(arCopy.enterFullscreen).toBe(ar["welcome.enterFullscreen"]);
    expect(arCopy.exitFullscreen).toBe(ar["welcome.exitFullscreen"]);
    expect(arCopy.notNow).toBe(ar["welcome.notNow"]);
    expect(arCopy.iphoneTitle).toBe(ar["welcome.iphoneTitle"]);
    expect(arCopy.continueLabel).toBe(ar["welcome.continue"]);
    expect(arCopy.fullscreenUnavailable).toBe(ar["welcome.fullscreenUnavailable"]);
    expect(arCopy.loadingOpening).toBe(ar["loading.opening"]);
    expect(arCopy.loadingHanging).toBe(ar["loading.hanging"]);
    expect(arCopy.loadingAlmostReady).toBe(ar["loading.almostReady"]);
    expect(arCopy.loadingTakingLonger).toBe(ar["loading.takingLonger"]);
    expect(arCopy.loadingFailed).toBe(ar["loading.failed"]);
    expect(arCopy.loadingTryAgain).toBe(ar["loading.tryAgain"]);
  });
});

describe("Screen Wake Lock Controller (Section 7)", () => {
  it("requests wake lock when visible, re-requests after returning, and releases on stop", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const sentinel = { released: false, release };
    const request = vi.fn().mockResolvedValue(sentinel);
    const listeners = new Map<string, Set<() => void>>();
    let visibilityState: DocumentVisibilityState = "visible";

    const fakeDoc = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      },
    } as unknown as Document;

    const ctrl = createScreenWakeLockController(
      { wakeLock: { request } } as unknown as Navigator,
      fakeDoc,
    );

    ctrl.start();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
    expect(ctrl.isHeld()).toBe(true);

    // Simulate OS releasing lock while backgrounded, then returning to foreground
    sentinel.released = true;
    visibilityState = "visible";
    for (const fn of listeners.get("visibilitychange") ?? []) fn();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);

    await ctrl.stop();
    expect(release).toHaveBeenCalled();
    expect(ctrl.isHeld()).toBe(false);
  });
});

describe("3D Smoothness — Short Frame Test & 3s Staged Adaptive Degradation (Section 9)", () => {
  it("picks lower tier when short startup frame test detects slow rendering", () => {
    const test = new ShortFrameTest(2, 6);
    expect(test.recordFrame(0.05, "medium")).toBeNull(); // warmup 1
    expect(test.recordFrame(0.05, "medium")).toBeNull(); // warmup 2
    let result: string | null = null;
    for (let i = 0; i < 6; i += 1) {
      result = test.recordFrame(0.045, "medium");
    }
    expect(result).toBe("low");
    expect(test.isDone()).toBe(true);
  });

  it("sacrifices shadows -> effects -> DPR down to 1.5 floor (never below 1.5) every 3s under 30 FPS", () => {
    expect(ADAPTIVE_WINDOW_MS).toBe(3_000);
    expect(ADAPTIVE_FRAME_TIME_THRESHOLD_MS).toBeCloseTo(33.333, 2);

    const mon = new AdaptiveQualityMonitor("medium", 3000, 1000 / 30, 500, {
      ceilingTier: "medium",
      allowStepUp: true,
    });
    // Warmup 500ms
    for (let i = 0; i < 10; i += 1) mon.recordFrame(0.05);
    expect(mon.getDegradeLevel()).toBe(0);

    // 3s under 30 FPS -> level 1 (sacrifice shadows first, preserve DPR!)
    for (let i = 0; i < 61; i += 1) mon.recordFrame(0.05);
    expect(mon.getDegradeLevel()).toBe(1);
    const b1 = resolveAdaptiveRenderBudget("medium", 1, 3);
    expect(b1.shadowsEnabled).toBe(false);
    expect(b1.effectsEnabled).toBe(true);
    expect(b1.dpr).toEqual([1.5, 2]);

    // Another 3s under 30 FPS -> level 2 (sacrifice effects & decoration)
    for (let i = 0; i < 61; i += 1) mon.recordFrame(0.05);
    expect(mon.getDegradeLevel()).toBe(2);
    const b2 = resolveAdaptiveRenderBudget("medium", 2, 3);
    expect(b2.shadowsEnabled).toBe(false);
    expect(b2.effectsEnabled).toBe(false);
    expect(b2.dpr[0]).toBeGreaterThanOrEqual(1.5);

    // Another 3s under 30 FPS -> level 3 (step DPR only to 1.5 floor, NEVER below 1.5)
    for (let i = 0; i < 61; i += 1) mon.recordFrame(0.05);
    expect(mon.getDegradeLevel()).toBe(3);
    const b3 = resolveAdaptiveRenderBudget("low", 3, 3);
    expect(b3.shadowsEnabled).toBe(false);
    expect(b3.effectsEnabled).toBe(false);
    expect(b3.dpr).toEqual([1.5, 1.5]);
  });
});
