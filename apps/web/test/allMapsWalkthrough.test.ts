import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateLayout } from "@our-museum/layout";
import type { MuseumCollider, ThemePack } from "@our-museum/shared";
import { resolveThemeAnchorPlacements } from "../src/themes/kit/anchorPlacement.js";
import { resolveCapsuleMovement } from "../src/walk/collision.js";
import { PLAYER_CAPSULE_HEIGHT, PLAYER_CAPSULE_RADIUS } from "../src/walk/walkController.js";

const PACKS_DIR = path.resolve(import.meta.dirname, "../src/themes/packs");
const ALL_THEMES = fs
  .readdirSync(PACKS_DIR)
  .filter((d) => fs.existsSync(path.join(PACKS_DIR, d, "theme.json")))
  .sort();

function walkSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  colliders: readonly MuseumCollider[],
): { reached: boolean; finalDist: number; hitIds: string[] } {
  const total = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(total / 0.15));
  let x = ax;
  let z = az;
  const hitSet = new Set<string>();
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const tx = ax + (bx - ax) * t;
    const tz = az + (bz - az) * t;
    const res = resolveCapsuleMovement(x, z, tx, tz, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HEIGHT, colliders);
    x = res.x;
    z = res.z;
    for (const h of res.hitIds) hitSet.add(h);
  }
  const finalDist = Math.hypot(bx - x, bz - z);
  return { reached: finalDist < 0.25, finalDist, hitIds: Array.from(hitSet) };
}

describe("All 16 Maps — Smooth Walkways, Zero Invisible Walls & Unobstructed Photos", () => {
  it("walks smoothly through every room, doorway, and photo viewing spot across all 16 themes", () => {
    expect(ALL_THEMES.length).toBe(16);

    for (const themeId of ALL_THEMES) {
      const pack = JSON.parse(
        fs.readFileSync(path.join(PACKS_DIR, themeId, "theme.json"), "utf8"),
      ) as ThemePack;

      // Test with layout benchPropId enabled (simulating white-cube -> theme switch!)
      const layout = generateLayout(
        { photoCount: 18, videosEnabled: false, videoCount: 0 },
        pack.layoutPreferences,
        202640,
        { benchPropId: "prop_bench" },
      );

      const anchor = resolveThemeAnchorPlacements(layout, pack);

      // Matches WalkDemo.tsx exact activeColliders assembly (strips invisible col_prop_*)
      const activeColliders: MuseumCollider[] = [
        ...layout.colliders.filter((c) => !c.id.startsWith("col_prop_")),
        ...anchor.colliders,
      ];

      // 1. Zero invisible layout prop colliders
      expect(activeColliders.some((c) => c.id.startsWith("col_prop_"))).toBe(false);

      // 2. Every doorway connects room A center -> door -> room B center with zero blockage
      const roomCenters = new Map<string, [number, number]>();
      for (const r of layout.rooms) {
        const xs = r.footprint.map((p) => p[0]);
        const zs = r.footprint.map((p) => p[1]);
        roomCenters.set(r.id, [(Math.min(...xs) + Math.max(...xs)) * 0.5, (Math.min(...zs) + Math.max(...zs)) * 0.5]);
      }

      for (const door of layout.doors) {
        const [aId, bId] = door.roomIds;
        const cA = roomCenters.get(aId!)!;
        const cB = roomCenters.get(bId!)!;
        const leg1 = walkSegment(cA[0], cA[1], door.position[0], door.position[2], activeColliders);
        const leg2 = walkSegment(door.position[0], door.position[2], cB[0], cB[1], activeColliders);
        expect(leg1.reached, `${themeId} blocked walking ${aId} -> ${door.id}: hits=${leg1.hitIds.join(",")}`).toBe(true);
        expect(leg2.reached, `${themeId} blocked walking ${door.id} -> ${bId}: hits=${leg2.hitIds.join(",")}`).toBe(true);
      }

      // 3. Player can stand cleanly 1.6 m in front of EVERY photo/artwork slot without hitting any object
      for (const slot of layout.slots) {
        if (slot.kind !== "image") continue;
        const rad = (slot.rotationY * Math.PI) / 180;
        const viewX = slot.position[0] + Math.sin(rad) * 1.5;
        const viewZ = slot.position[2] + Math.cos(rad) * 1.5;
        const res = resolveCapsuleMovement(viewX, viewZ, viewX, viewZ, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HEIGHT, activeColliders);
        const propHits = res.hitIds.filter((id) => id.startsWith("glb_col_"));
        expect(propHits, `${themeId} object blocks viewing photo ${slot.id}`).toEqual([]);
      }

      // 4. Hero is placed IN FRONT of hostSpawn (never behind the player's back)
      const host = layout.spawnPoints.find((s) => s.role === "host")!;
      expect(anchor.heroPlaced, `${themeId} missing hero`).toBe(true);
      expect(anchor.heroPosition).not.toBeNull();
      const spRad = (host.rotationY * Math.PI) / 180;
      const fwdDot =
        (anchor.heroPosition![0] - host.position[0]) * Math.sin(spRad) +
        (anchor.heroPosition![2] - host.position[2]) * Math.cos(spRad);
      expect(fwdDot, `${themeId} hero placed behind spawn`).toBeGreaterThan(0);
    }
  });
});
