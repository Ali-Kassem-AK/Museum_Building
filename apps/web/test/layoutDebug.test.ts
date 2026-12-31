import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LayoutSchema } from "@our-museum/shared";
import { resolveViewFromHash } from "../src/store";
import {
  DEBUG_SHAPE_OPTIONS,
  DEBUG_THEME_PROFILES,
  INITIAL_DEBUG_FORM_STATE,
  buildLayoutExportFilename,
  buildMinimapDoorSegments,
  runLayoutDebugGeneration,
  type LayoutDebugFormState,
} from "../src/debug/layoutDebugModel";

describe("Phase 2 Step B — #layout-debug model & dev-only isolation", () => {
  it("resolves #layout-debug ONLY when isDev=true and falls back to home in production", () => {
    expect(resolveViewFromHash("#layout-debug", true)).toBe("layout-debug");
    expect(resolveViewFromHash("#/layout-debug?foo=1", true)).toBe("layout-debug");
    expect(resolveViewFromHash("#layout-debug", false)).toBe("home");
    expect(resolveViewFromHash("#/layout-debug", false)).toBe("home");
    // Normal routes continue working identically; ALL debug routes stay strictly out of production
    expect(resolveViewFromHash("#walk", false)).toBe("walk");
    expect(resolveViewFromHash("#create", false)).toBe("create");
    expect(resolveViewFromHash("#spike-a", false, "")).toBe("home");
    expect(resolveViewFromHash("#spike-b", false, "")).toBe("home");
    expect(resolveViewFromHash("#ui-gallery", false, "")).toBe("home");
    expect(resolveViewFromHash("#spike-a?debug=1", false, "")).toBe("home");
    expect(resolveViewFromHash("#spike-b?debug=1", false, "")).toBe("home");
    expect(resolveViewFromHash("#ui-gallery", false, "?debug=1")).toBe("home");
    // In dev mode, spike-a and ui-gallery resolve, while unauthenticated spike-b stays disabled
    expect(resolveViewFromHash("#spike-a?debug=1", true, "")).toBe("spike-a");
    expect(resolveViewFromHash("#ui-gallery", true, "?debug=1")).toBe("ui-gallery");
    expect(resolveViewFromHash("#spike-b?debug=1", true, "")).toBe("home");
  });

  it("matches the real theme.cherry-blossom-garden.json layoutPreferences verbatim", () => {
    const themePath = resolve(
      __dirname,
      "../../../packages/shared/examples/theme.cherry-blossom-garden.json",
    );
    const themeJson = JSON.parse(readFileSync(themePath, "utf8")) as {
      themeId: string;
      layoutPreferences: Record<string, unknown>;
    };
    const profile = DEBUG_THEME_PROFILES.find((p) => p.id === themeJson.themeId);
    expect(profile).toBeDefined();
    expect(profile?.layoutPreferences).toEqual(themeJson.layoutPreferences);
  });

  it.each([
    { photos: "3", seed: "202603", expectedTier: "cozy", expectedHopsCap: 5, expectedWalkCap: 90 },
    { photos: "25", seed: "202625", expectedTier: "small", expectedHopsCap: 5, expectedWalkCap: 90 },
    { photos: "80", seed: "202680", expectedTier: "multi", expectedHopsCap: 5, expectedWalkCap: 90 },
    { photos: "200", seed: "2026200", expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
    { photos: "250", seed: "2026250", expectedTier: "campus", expectedHopsCap: 6, expectedWalkCap: 140 },
    { photos: "500", seed: "2026500", expectedTier: "campus", expectedHopsCap: 6, expectedWalkCap: 140 },
  ])(
    "generates deterministic layout, valid JSON, and SVG for $photos photos",
    ({ photos, seed, expectedTier, expectedHopsCap, expectedWalkCap }) => {
      const form: LayoutDebugFormState = {
        ...INITIAL_DEBUG_FORM_STATE,
        photoCount: photos,
        seed,
      };
      const res1 = runLayoutDebugGeneration(form);
      const res2 = runLayoutDebugGeneration(form);
      expect(res1.ok).toBe(true);
      expect(res2.ok).toBe(true);
      if (!res1.ok || !res2.ok) return;

      // Exact determinism
      expect(res1.jsonString).toBe(res2.jsonString);
      expect(res1.svg).toBe(res2.svg);
      expect(() => LayoutSchema.parse(JSON.parse(res1.jsonString))).not.toThrow();

      // Tier & approved D19 caps
      expect(res1.stats.tier).toBe(expectedTier);
      expect(res1.maxHopsCap).toBe(expectedHopsCap);
      expect(res1.maxWalkDistCapM).toBe(expectedWalkCap);
      expect(res1.stats.maxHopsFromLobby).toBeLessThanOrEqual(expectedHopsCap);
      expect(res1.stats.trueWalkPathM).toBeLessThanOrEqual(expectedWalkCap);
      expect(res1.stats.allRoomsPhysicallyReachable).toBe(true);
      expect(res1.svg.startsWith("<svg ")).toBe(true);
      expect(res1.svg).toContain('id="rooms"');
      expect(res1.svg).toContain('id="slots"');
      expect(res1.svg).toContain('id="colliders"');
      expect(res1.svg).toContain('id="room-labels"');

      // Minimap door segments must match layout.doors 1:1
      const doorSegs = buildMinimapDoorSegments(res1.layout);
      expect(doorSegs).toHaveLength(res1.layout.doors.length);
      const [mmMinX, mmMinZ] = res1.layout.minimap.bounds.min;
      const [mmMaxX, mmMaxZ] = res1.layout.minimap.bounds.max;
      for (let i = 0; i < doorSegs.length; i += 1) {
        const seg = doorSegs[i]!;
        const door = res1.layout.doors[i]!;
        expect(seg.id).toBe(door.id);
        expect(Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1)).toBeCloseTo(door.width, 4);
        expect(seg.x1).toBeGreaterThanOrEqual(mmMinX);
        expect(seg.x2).toBeLessThanOrEqual(mmMaxX);
        expect(seg.z1).toBeGreaterThanOrEqual(mmMinZ);
        expect(seg.z2).toBeLessThanOrEqual(mmMaxZ);
      }
    },
  );

  it("excludes deferred spiral shape from DEBUG_SHAPE_OPTIONS", () => {
    const values = DEBUG_SHAPE_OPTIONS.map((o) => o.value);
    expect(values).not.toContain("spiral");
    expect(values).toContain("single");
    expect(values).toContain("corridor");
    expect(values).toContain("loop");
    expect(values).toContain("hubSpoke");
    expect(values).toContain("grid");
  });

  it("maps layer and bench toggles 1:1 to layoutToSvg and generateLayoutWithStats options", () => {
    const resOff = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      photoCount: "25",
      includeBenches: false,
      showColliders: false,
      showRoomLabels: false,
    });
    expect(resOff.ok).toBe(true);
    if (!resOff.ok) return;
    expect(resOff.layout.props).toEqual([]);
    expect(resOff.stats.propCount).toBe(0);
    expect(resOff.svg).not.toContain('id="colliders"');
    expect(resOff.svg).not.toContain('id="room-labels"');
  });

  it("returns LAYOUT_INFEASIBLE cleanly for 500 photos + 30 videos at 4.0 m spacing and 2.5 m ceiling", () => {
    const res = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      photoCount: "500",
      videosEnabled: true,
      videoCount: "30",
      wallSpacing: "4.0",
      roomHeight: "2.5",
      seed: "matrix-500-30-4-2.5",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("LAYOUT_INFEASIBLE");
    expect(res.message).toContain("500 photos");
    expect(res.message).toContain("30 videos");
  });

  it("surfaces INVALID_INPUT, INVALID_VIDEO_CONFIG, and TOO_MANY_ITEMS without crashing", () => {
    const emptyPhoto = runLayoutDebugGeneration({ ...INITIAL_DEBUG_FORM_STATE, photoCount: "" });
    expect(emptyPhoto.ok).toBe(false);
    if (!emptyPhoto.ok) expect(emptyPhoto.code).toBe("INVALID_INPUT");

    const badSpacing = runLayoutDebugGeneration({ ...INITIAL_DEBUG_FORM_STATE, wallSpacing: "9.5" });
    expect(badSpacing.ok).toBe(false);
    if (!badSpacing.ok) expect(badSpacing.code).toBe("INVALID_INPUT");

    const badVideoOn = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      videosEnabled: true,
      videoCount: "0",
    });
    expect(badVideoOn.ok).toBe(false);
    if (!badVideoOn.ok) expect(badVideoOn.code).toBe("INVALID_VIDEO_CONFIG");

    const badVideoOff = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      videosEnabled: false,
      videoCount: "5",
    });
    expect(badVideoOff.ok).toBe(false);
    if (!badVideoOff.ok) expect(badVideoOff.code).toBe("INVALID_VIDEO_CONFIG");

    const tooMany = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      photoCount: "501",
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe("TOO_MANY_ITEMS");
  });

  it("builds clean deterministic JSON export filenames", () => {
    const res = runLayoutDebugGeneration({
      ...INITIAL_DEBUG_FORM_STATE,
      photoCount: "25",
      videosEnabled: true,
      videoCount: "5",
      seed: "love-seed 42",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(buildLayoutExportFilename(res.layout)).toBe(
      "museum-layout-multi-loop-25p-5v-love-seed_42.json",
    );
  });
});
