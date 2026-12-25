import { describe, expect, it } from "vitest";
import { generateLayout } from "@our-museum/layout";
import type { ThemeModelAsset, ThemePack } from "@our-museum/shared";
import egyptianRaw from "../src/themes/packs/egyptian-temple/theme.json";
import { resolveThemeAnchorPlacements } from "../src/themes/kit/anchorPlacement.js";

function makePackWithModels(models: ThemeModelAsset[]): ThemePack {
  return {
    ...(egyptianRaw as unknown as ThemePack),
    models,
  };
}

describe("B8 resolveThemeAnchorPlacements", () => {
  const sampleModels: ThemeModelAsset[] = [
    {
      id: "hero_l",
      role: "hero",
      anchor: "end_wall_hero",
      lod0: "themes/egyptian-temple/models/hero_l_lod0.glb",
      lod1: "themes/egyptian-temple/models/hero_l_lod1.glb",
      scale: 1,
      smallRoomScale: 0.72,
      colliderHalfExtents: [0.65, 1.4, 0.65],
    },
    {
      id: "hero_r",
      role: "hero",
      anchor: "end_wall_hero",
      lod0: "themes/egyptian-temple/models/hero_r_lod0.glb",
      lod1: "themes/egyptian-temple/models/hero_r_lod1.glb",
      scale: 1,
      smallRoomScale: 0.72,
      colliderHalfExtents: [0.65, 1.4, 0.65],
    },
    {
      id: "flank_sphinx",
      role: "statue",
      anchor: "doorway_flank_l",
      lod0: "themes/egyptian-temple/models/sphinx_lod0.glb",
      lod1: "themes/egyptian-temple/models/sphinx_lod1.glb",
      colliderHalfExtents: [0.45, 0.6, 0.8],
      maxInstances: 2,
    },
    {
      id: "corner_palm",
      role: "furniture",
      anchor: "corner",
      lod0: "themes/egyptian-temple/models/palm_lod0.glb",
      lod1: "themes/egyptian-temple/models/palm_lod1.glb",
      colliderHalfExtents: [0.4, 1.1, 0.4],
      maxInstances: 4,
    },
    {
      id: "arch_wall_skip",
      role: "arch_wall",
      anchor: "between_art",
      lod0: "themes/egyptian-temple/models/wall_lod0.glb",
      lod1: "themes/egyptian-temple/models/wall_lod1.glb",
    },
  ];

  it("is deterministic for the same layout, seed, and pack", () => {
    const layout = generateLayout(
      { photoCount: 40, videosEnabled: false, videoCount: 0 },
      undefined,
      202640,
    );
    const pack = makePackWithModels(sampleModels);
    const a = resolveThemeAnchorPlacements(layout, pack);
    const b = resolveThemeAnchorPlacements(layout, pack);
    expect(a).toEqual(b);
    expect(a.heroPlaced).toBe(true);
    expect(a.heroPosition).not.toBeNull();
  });

  it("always places hero and generates colliders for large props", () => {
    const layout = generateLayout(
      { photoCount: 16, videosEnabled: false, videoCount: 0 },
      undefined,
      1001,
    );
    const pack = makePackWithModels(sampleModels);
    const res = resolveThemeAnchorPlacements(layout, pack);
    expect(res.heroPlaced).toBe(true);
    expect(res.placements.some((p) => p.model.id === "hero_l")).toBe(true);
    expect(res.placements.some((p) => p.model.id === "hero_r")).toBe(true);
    expect(res.placements.some((p) => p.model.id === "arch_wall_skip")).toBe(false);
    expect(res.colliders.length).toBeGreaterThanOrEqual(2);
    expect(res.colliders.every((c) => c.id.startsWith("glb_col_"))).toBe(true);
  });

  it("uses smallRoomScale on compact layouts and never drops the hero", () => {
    const smallLayout = generateLayout(
      { photoCount: 4, videosEnabled: false, videoCount: 0 },
      undefined,
      42,
    );
    const pack = makePackWithModels([sampleModels[0]!]);
    const res = resolveThemeAnchorPlacements(smallLayout, pack);
    expect(res.heroPlaced).toBe(true);
    const heroPl = res.placements[0]!;
    expect(heroPl.model.id).toBe("hero_l");
    const minSpan = Math.min(
      Math.max(...smallLayout.rooms[0]!.footprint.map((p) => p[0])) -
        Math.min(...smallLayout.rooms[0]!.footprint.map((p) => p[0])),
      Math.max(...smallLayout.rooms[0]!.footprint.map((p) => p[1])) -
        Math.min(...smallLayout.rooms[0]!.footprint.map((p) => p[1])),
    );
    expect(heroPl.scale).toBe(minSpan < 6.0 ? 0.72 : 1);
  });

  it("returns empty output when pack has no models", () => {
    const layout = generateLayout(
      { photoCount: 10, videosEnabled: false, videoCount: 0 },
      undefined,
      7,
    );
    const res = resolveThemeAnchorPlacements(layout, makePackWithModels([]));
    expect(res.placements).toEqual([]);
    expect(res.colliders).toEqual([]);
    expect(res.heroPlaced).toBe(false);
  });

  it("places end_wall_hero inside the hostSpawn entrance room so it is visible from entry", () => {
    const layout = generateLayout(
      { photoCount: 40, videosEnabled: false, videoCount: 0 },
      undefined,
      202640,
    );
    const hostSpawn = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0]!;
    const pack = makePackWithModels([sampleModels[0]!]);
    const res = resolveThemeAnchorPlacements(layout, pack);
    expect(res.heroPlaced).toBe(true);
    expect(res.heroPosition).not.toBeNull();
    const hp = res.heroPosition!;
    const containingRoom = layout.rooms.find((r) => {
      const xs = r.footprint.map((p) => p[0]);
      const zs = r.footprint.map((p) => p[1]);
      return (
        hp[0] >= Math.min(...xs) &&
        hp[0] <= Math.max(...xs) &&
        hp[2] >= Math.min(...zs) &&
        hp[2] <= Math.max(...zs)
      );
    });
    expect(containingRoom).toBeDefined();
    const rxs = containingRoom!.footprint.map((p) => p[0]);
    const rzs = containingRoom!.footprint.map((p) => p[1]);
    expect(hostSpawn.position[0]).toBeGreaterThanOrEqual(Math.min(...rxs));
    expect(hostSpawn.position[0]).toBeLessThanOrEqual(Math.max(...rxs));
    expect(hostSpawn.position[2]).toBeGreaterThanOrEqual(Math.min(...rzs));
    expect(hostSpawn.position[2]).toBeLessThanOrEqual(Math.max(...rzs));
  });

  it("skips non-hero floor props closer than 1.0 m to art slots or 0.6 m to doorways", () => {
    const layout = generateLayout(
      { photoCount: 24, videosEnabled: false, videoCount: 0 },
      undefined,
      9001,
    );
    const pack = makePackWithModels([
      {
        id: "between_bench",
        role: "furniture",
        anchor: "between_art",
        lod0: "themes/egyptian-temple/models/bench_lod0.glb",
        lod1: "themes/egyptian-temple/models/bench_lod1.glb",
        colliderHalfExtents: [0.5, 0.4, 0.3],
        maxInstances: 6,
      },
      {
        id: "corner_pot",
        role: "small",
        anchor: "corner",
        lod0: "themes/egyptian-temple/models/pot_lod0.glb",
        lod1: "themes/egyptian-temple/models/pot_lod1.glb",
        colliderHalfExtents: [0.3, 0.3, 0.3],
        maxInstances: 8,
      },
    ]);
    const res = resolveThemeAnchorPlacements(layout, pack);
    for (const pl of res.placements) {
      const ext = pl.model.colliderHalfExtents;
      const radius = ext ? Math.max(ext[0], ext[2]) * pl.scale : 0.35 * pl.scale;
      for (const slot of layout.slots) {
        const dArt = Math.hypot(pl.position[0] - slot.position[0], pl.position[2] - slot.position[2]);
        expect(dArt).toBeGreaterThanOrEqual(1.0 + radius - 1e-6);
      }
      for (const door of layout.doors) {
        const dDoor = Math.hypot(pl.position[0] - door.position[0], pl.position[2] - door.position[2]);
        expect(dDoor).toBeGreaterThanOrEqual(0.6 + radius - 1e-6);
      }
    }
  });
});
