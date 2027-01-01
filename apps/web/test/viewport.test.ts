import { describe, expect, it } from "vitest";
import {
  getResponsiveCameraFraming,
  isDebugModeEnabled,
  isPointerLockAllowed,
  parseHashRoute,
  shouldShowLandscapeGate,
} from "../src/lib/viewport.js";

describe("mobile viewport, portrait orientation gate, debug flag & responsive framing", () => {
  it("shows landscape gate ONLY on portrait mobile phones — never on desktop, landscape phones, or large tablets", () => {
    // 1. Portrait mobile phone (360x800, coarse pointer) -> SHOW gate
    expect(
      shouldShowLandscapeGate({
        innerWidth: 360,
        innerHeight: 800,
        orientationPortraitMatch: true,
        coarsePointer: true,
        maxTouchPoints: 5,
      }),
    ).toBe(true);

    // 2. Portrait mobile phone (390x844, maxTouchPoints fallback) -> SHOW gate
    expect(
      shouldShowLandscapeGate({
        innerWidth: 390,
        innerHeight: 844,
        orientationPortraitMatch: null,
        coarsePointer: false,
        maxTouchPoints: 5,
      }),
    ).toBe(true);

    // 3. Landscape mobile phones (800x360, 844x390, 932x430, 1080x480) -> NEVER show gate
    for (const [w, h] of [
      [800, 360],
      [844, 390],
      [932, 430],
      [1080, 480],
    ] as const) {
      expect(
        shouldShowLandscapeGate({
          innerWidth: w,
          innerHeight: h,
          orientationPortraitMatch: false,
          coarsePointer: true,
          maxTouchPoints: 5,
        }),
      ).toBe(false);
    }

    // 4. Desktop browser (1365x768 or even a narrow portrait desktop window 500x900) -> NEVER show gate
    expect(
      shouldShowLandscapeGate({
        innerWidth: 1365,
        innerHeight: 768,
        orientationPortraitMatch: false,
        coarsePointer: false,
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(
      shouldShowLandscapeGate({
        innerWidth: 500,
        innerHeight: 900,
        orientationPortraitMatch: true,
        coarsePointer: false,
        maxTouchPoints: 0,
      }),
    ).toBe(false);

    // 5. Large tablet in portrait (768x1024, short side >= 600px) -> avoid showing phone gate
    expect(
      shouldShowLandscapeGate({
        innerWidth: 768,
        innerHeight: 1024,
        orientationPortraitMatch: true,
        coarsePointer: true,
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("parses ?debug=1 from both query search and hash query, and strips query when parsing hash route", () => {
    expect(isDebugModeEnabled("", "#walk")).toBe(false);
    expect(isDebugModeEnabled("?debug=0", "#walk")).toBe(false);
    expect(isDebugModeEnabled("?debug=1", "#walk")).toBe(true);
    expect(isDebugModeEnabled("", "#walk?debug=1")).toBe(true);
    expect(isDebugModeEnabled("", "#/walk?debug=true")).toBe(true);

    expect(parseHashRoute("#walk")).toBe("walk");
    expect(parseHashRoute("#walk?debug=1")).toBe("walk");
    expect(parseHashRoute("#/spike-b?foo=bar")).toBe("spike-b");
    expect(parseHashRoute("")).toBe("");
  });

  it("provides balanced responsive third-person framing for short landscape phones vs desktop", () => {
    const mobileLandscape = getResponsiveCameraFraming(800, 360);
    const desktop = getResponsiveCameraFraming(1365, 768);

    // Short landscape phone keeps a comfortable compact third-person distance that avoids wall collisions
    expect(mobileLandscape.thirdPersonDist).toBeGreaterThanOrEqual(2.5);
    expect(mobileLandscape.thirdPersonDist).toBeLessThanOrEqual(3.0);
    expect(mobileLandscape.thirdPersonLookOffsetY).toBeLessThan(0);
    expect(desktop.thirdPersonDist).toBeGreaterThanOrEqual(3.2);
  });

  it("strictly forbids Pointer Lock on all smartphones, tablets, touch devices, and touch/pen input", () => {
    // Android / iOS phone
    expect(
      isPointerLockAllowed({
        coarsePointer: true,
        anyCoarsePointer: true,
        finePointer: false,
        hoverNone: true,
        maxTouchPoints: 5,
        hasTouchEvents: true,
      }),
    ).toBe(false);

    // Tablet or touchscreen laptop (has touch points or any-pointer: coarse)
    expect(
      isPointerLockAllowed({
        coarsePointer: false,
        anyCoarsePointer: true,
        finePointer: true,
        hoverNone: false,
        maxTouchPoints: 10,
        hasTouchEvents: true,
      }),
    ).toBe(false);

    // Even if touch media queries report false, active touch or pen pointer blocks pointer lock
    expect(
      isPointerLockAllowed({
        coarsePointer: false,
        anyCoarsePointer: false,
        finePointer: true,
        hoverNone: false,
        maxTouchPoints: 0,
        hasTouchEvents: false,
        lastPointerType: "touch",
      }),
    ).toBe(false);

    expect(
      isPointerLockAllowed({
        coarsePointer: false,
        anyCoarsePointer: false,
        finePointer: true,
        hoverNone: false,
        maxTouchPoints: 0,
        hasTouchEvents: false,
        lastPointerType: "pen",
      }),
    ).toBe(false);

    // Pure non-touch desktop with fine mouse pointer -> allowed
    expect(
      isPointerLockAllowed({
        coarsePointer: false,
        anyCoarsePointer: false,
        finePointer: true,
        hoverNone: false,
        maxTouchPoints: 0,
        hasTouchEvents: false,
        lastPointerType: "mouse",
      }),
    ).toBe(true);
  });
});
