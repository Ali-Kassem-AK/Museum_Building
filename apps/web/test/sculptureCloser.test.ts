import { describe, expect, it } from "vitest";
import { selectGlbLod } from "../src/themes/runtime/glbAssetLoader.js";
import {
  clampInspectOrbit,
  computeInspectCameraPosition,
  INSPECT_PITCH_MAX,
  INSPECT_PITCH_MIN,
  type InspectOrbitState,
} from "../src/walk/SculptureCloserModal.js";

describe("B9 SculptureCloserModal orbit math & forced LOD0", () => {
  const baseOrbit: InspectOrbitState = {
    active: true,
    target: [2, 1.4, -3],
    yaw: 0,
    pitch: 0.16,
    distance: 2.5,
    minDist: 1.1,
    maxDist: 4.6,
  };

  it("clamps pitch to safe vertical bounds and distance to [minDist, maxDist]", () => {
    const high = clampInspectOrbit(baseOrbit, 0.5, 5.0, 10.0);
    expect(high.pitch).toBe(INSPECT_PITCH_MAX);
    expect(high.distance).toBe(baseOrbit.maxDist);
    expect(high.yaw).toBeCloseTo(0.5);

    const low = clampInspectOrbit(baseOrbit, -0.75, -5.0, -10.0);
    expect(low.pitch).toBe(INSPECT_PITCH_MIN);
    expect(low.distance).toBe(baseOrbit.minDist);
    expect(low.yaw).toBeCloseTo(-0.75);
  });

  it("computes camera position on orbit sphere above floor clamp", () => {
    const pos = computeInspectCameraPosition(baseOrbit);
    const dx = pos[0] - baseOrbit.target[0];
    const dy = pos[1] - baseOrbit.target[1];
    const dz = pos[2] - baseOrbit.target[2];
    expect(Math.hypot(dx, dy, dz)).toBeCloseTo(baseOrbit.distance, 4);

    const floorClamped = computeInspectCameraPosition({
      ...baseOrbit,
      target: [0, 0.2, 0],
      pitch: -0.3,
      distance: 4.0,
    });
    expect(floorClamped[1]).toBeGreaterThanOrEqual(0.35);
  });

  it("forces LOD0 on demand during B9 inspection regardless of quality tier or distance", () => {
    expect(selectGlbLod(12, "low", false)).toBe("lod1");
    expect(selectGlbLod(12, "low", true)).toBe("lod0");
    expect(selectGlbLod(9, "medium", false)).toBe("lod1");
    expect(selectGlbLod(9, "medium", true)).toBe("lod0");
    expect(selectGlbLod(2.5, "high", false)).toBe("lod0");
  });
});
