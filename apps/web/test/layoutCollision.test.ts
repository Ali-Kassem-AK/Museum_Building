import { describe, expect, it } from "vitest";
import { PLAYER_CAPSULE_RADIUS, generateLayout } from "@our-museum/layout";
import { resolveCapsuleMovement } from "../src/walk/collision";

const PLAYER_HEIGHT = 1.75;

const DEFAULT_PREFS = {
  preferredShapes: ["loop" as const, "rotunda" as const],
  roomHeight: 3.6,
  corridorWidth: 3.0,
  wallSpacingPerArtwork: 2.4,
  ceilingStyle: "glass" as const,
};

describe("Phase 2 layout <-> Phase 1 collision passability", () => {
  it.each([
    { label: "3 photos (cozy)", photoCount: 3, videosEnabled: false, videoCount: 0, seed: 202603 },
    { label: "25 photos + 5 videos (multi)", photoCount: 25, videosEnabled: true, videoCount: 5, seed: 2026255 },
    { label: "80 photos (wings)", photoCount: 80, videosEnabled: false, videoCount: 0, seed: 202680 },
    { label: "250 photos (campus)", photoCount: 250, videosEnabled: false, videoCount: 0, seed: 2026250 },
  ])(
    "passes spawns and every door with zero push-out using real Phase 1 collision ($label)",
    ({ photoCount, videosEnabled, videoCount, seed }) => {
      const layout = generateLayout(
        { photoCount, videosEnabled, videoCount },
        DEFAULT_PREFS,
        seed,
        { benchPropId: "prop_bench" },
      );

      // 1. Both spawns resolve cleanly with zero push-out
      for (const sp of layout.spawnPoints) {
        const res = resolveCapsuleMovement(
          sp.position[0],
          sp.position[2],
          sp.position[0],
          sp.position[2],
          PLAYER_CAPSULE_RADIUS,
          PLAYER_HEIGHT,
          layout.colliders,
        );
        expect(res.collided, `Spawn ${sp.id} collided with ${res.hitIds.join(",")}`).toBe(false);
        expect(res.x).toBeCloseTo(sp.position[0], 4);
        expect(res.z).toBeCloseTo(sp.position[2], 4);
      }

      // 2. Every door center and full walk-through traversal resolves cleanly with zero push-out
      for (const door of layout.doors) {
        const dx = door.position[0];
        const dz = door.position[2];

        const centerRes = resolveCapsuleMovement(
          dx,
          dz,
          dx,
          dz,
          PLAYER_CAPSULE_RADIUS,
          PLAYER_HEIGHT,
          layout.colliders,
        );
        expect(
          centerRes.collided,
          `Door ${door.id} center collided with ${centerRes.hitIds.join(",")}`,
        ).toBe(false);
        expect(centerRes.x).toBeCloseTo(dx, 4);
        expect(centerRes.z).toBeCloseTo(dz, 4);

        // Walk straight through the doorway from -1.0m to +1.0m along the passage axis
        const passageAlongX = door.rotationY === 90 || door.rotationY === 270;
        let curX = passageAlongX ? dx - 1.0 : dx;
        let curZ = passageAlongX ? dz : dz - 1.0;
        const steps = 10;
        for (let s = 1; s <= steps; s += 1) {
          const t = -1.0 + (2.0 * s) / steps;
          const nextX = passageAlongX ? dx + t : dx;
          const nextZ = passageAlongX ? dz : dz + t;
          const stepRes = resolveCapsuleMovement(
            curX,
            curZ,
            nextX,
            nextZ,
            PLAYER_CAPSULE_RADIUS,
            PLAYER_HEIGHT,
            layout.colliders,
          );
          expect(
            stepRes.collided,
            `Door ${door.id} traversal step ${s} collided with ${stepRes.hitIds.join(",")}`,
          ).toBe(false);
          curX = stepRes.x;
          curZ = stepRes.z;
        }
      }

      // 3. Sanity check: walking out past the lobby's exterior south wall IS blocked by solid wall colliders
      const host = layout.spawnPoints.find((s) => s.role === "host")!;
      const wallHit = resolveCapsuleMovement(
        host.position[0],
        host.position[2],
        host.position[0],
        host.position[2] - 12,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_HEIGHT,
        layout.colliders,
      );
      expect(wallHit.collided).toBe(true);
      expect(wallHit.z).toBeGreaterThan(host.position[2] - 10);
    },
  );
});
