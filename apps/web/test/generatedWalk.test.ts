import { describe, expect, it } from "vitest";
import type { MuseumCollider, MuseumLayout } from "@our-museum/shared";
import { generateLayout } from "@our-museum/layout";
import { resolveCapsuleMovement } from "../src/walk/collision";
import {
  PLAYER_CAPSULE_HEIGHT,
  PLAYER_CAPSULE_RADIUS,
  WalkController,
  WalkInputController,
} from "../src/walk/walkController";
import {
  buildGeneratedSceneData,
  resolveHostSpawn,
  schemaRotationDegToWalkYawRad,
} from "../src/walk/generatedLayoutMeshData";
import { useAppStore } from "../src/store";

const CHERRY_BLOSSOM_PREFS = {
  preferredShapes: ["loop" as const, "hubSpoke" as const, "rotunda" as const],
  roomHeight: 3.6,
  corridorWidth: 3.0,
  wallSpacingPerArtwork: 2.4,
  ceilingStyle: "open-sky" as const,
  outdoorFeel: true,
};

function getRoomRect(room: MuseumLayout["rooms"][number]): {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  cx: number;
  cz: number;
} {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [fx, fz] of room.footprint) {
    if (fx < x0) x0 = fx;
    if (fz < z0) z0 = fz;
    if (fx > x1) x1 = fx;
    if (fz > z1) z1 = fz;
  }
  return { x0, z0, x1, z1, cx: (x0 + x1) * 0.5, cz: (z0 + z1) * 0.5 };
}

function pointStrictlyInsideRoom(
  x: number,
  z: number,
  rect: ReturnType<typeof getRoomRect>,
  margin = PLAYER_CAPSULE_RADIUS,
): boolean {
  return (
    x >= rect.x0 + margin - 0.02 &&
    x <= rect.x1 - margin + 0.02 &&
    z >= rect.z0 + margin - 0.02 &&
    z <= rect.z1 - margin + 0.02
  );
}

/**
 * Picks a guaranteed collision-free interior waypoint inside a room (offset from center
 * if a centered bench occupies the exact room midpoint).
 */
function findSafeRoomInteriorPoint(
  rect: ReturnType<typeof getRoomRect>,
  colliders: readonly MuseumCollider[],
): [number, number] {
  const candidates: Array<[number, number]> = [
    [rect.cx, rect.cz],
    [rect.cx + 1.4, rect.cz],
    [rect.cx - 1.4, rect.cz],
    [rect.cx, rect.cz + 1.4],
    [rect.cx, rect.cz - 1.4],
    [rect.x0 + 1.2, rect.z0 + 1.2],
    [rect.x1 - 1.2, rect.z1 - 1.2],
  ];
  for (const [cx, cz] of candidates) {
    if (!pointStrictlyInsideRoom(cx, cz, rect, PLAYER_CAPSULE_RADIUS + 0.15)) continue;
    const res = resolveCapsuleMovement(
      cx,
      cz,
      cx,
      cz,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    if (!res.collided) return [cx, cz];
  }
  return [rect.cx, rect.cz];
}

/**
 * Walks the real Phase 1 capsule collision solver step-by-step from (x0, z0) toward (tx, tz),
 * steering around any centered bench collider via a lateral waypoint if needed.
 */
function walkCapsuleToPoint(
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  colliders: readonly MuseumCollider[],
  roomRect?: ReturnType<typeof getRoomRect>,
): { x: number; z: number; reached: boolean } {
  const stepStraight = (sx: number, sz: number, gx: number, gz: number) => {
    let x = sx;
    let z = sz;
    const dist = Math.hypot(gx - sx, gz - sz);
    const steps = Math.max(1, Math.ceil(dist / 0.15));
    for (let i = 0; i < steps + 4; i += 1) {
      const rx = gx - x;
      const rz = gz - z;
      const rem = Math.hypot(rx, rz);
      if (rem < 0.08) return { x, z, reached: true };
      const step = Math.min(0.15, rem);
      const res = resolveCapsuleMovement(
        x,
        z,
        x + (rx / rem) * step,
        z + (rz / rem) * step,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        colliders,
      );
      x = res.x;
      z = res.z;
    }
    return { x, z, reached: Math.hypot(gx - x, gz - z) < 0.25 };
  };

  const direct = stepStraight(startX, startZ, targetX, targetZ);
  if (direct.reached) return direct;

  // If a centered bench sits directly on the chord between two doors, route around it inside the room
  if (roomRect) {
    const detours: Array<[number, number]> = [
      [roomRect.cx, roomRect.z0 + 1.2],
      [roomRect.cx, roomRect.z1 - 1.2],
      [roomRect.x0 + 1.2, roomRect.cz],
      [roomRect.x1 - 1.2, roomRect.cz],
    ];
    for (const [wx, wz] of detours) {
      const leg1 = stepStraight(startX, startZ, wx, wz);
      if (!leg1.reached) continue;
      const leg2 = stepStraight(leg1.x, leg1.z, targetX, targetZ);
      if (leg2.reached) return leg2;
    }
  }
  return direct;
}

describe("Phase 2 Step C — Generated 3D Walking, Spawn Orientation & Real Collision Navigation", () => {
  describe("spawn facing conversion (schema rotationY -> WalkController yawRad)", () => {
    it.each([
      { rotDeg: 0, expectDx: 0, expectDz: 1, label: "0° -> +Z" },
      { rotDeg: 90, expectDx: 1, expectDz: 0, label: "90° -> +X" },
      { rotDeg: 180, expectDx: 0, expectDz: -1, label: "180° -> -Z" },
      { rotDeg: 270, expectDx: -1, expectDz: 0, label: "270° -> -X" },
    ])("walks strictly along $label when pressing forward", ({ rotDeg, expectDx, expectDz }) => {
      const yawRad = schemaRotationDegToWalkYawRad(rotDeg);
      const ctrl = new WalkController({ x: 0, z: 0, yawRad, mode: "first" });
      const input = new WalkInputController();
      input.setKey("w", true);

      ctrl.step(0.05, input, []);
      const snap = ctrl.step(0.05, input, []);
      const mag = Math.hypot(snap.playerPos.x, snap.playerPos.z);
      expect(mag).toBeGreaterThan(0.2);
      expect(snap.playerPos.x / mag).toBeCloseTo(expectDx, 4);
      expect(snap.playerPos.z / mag).toBeCloseTo(expectDz, 4);
    });
  });

  describe("pure 3D scene data builder (buildGeneratedSceneData)", () => {
    it("matches rooms, walls/lintels, doors, slots, and optional benches 1:1", () => {
      const withBenches = generateLayout(
        { photoCount: 25, videosEnabled: true, videoCount: 5 },
        CHERRY_BLOSSOM_PREFS,
        2026255,
        { benchPropId: "prop_bench" },
      );
      const data = buildGeneratedSceneData(withBenches);
      expect(data.floors).toHaveLength(withBenches.rooms.length);
      expect(data.ceilings).toHaveLength(withBenches.rooms.length);
      const structuralCount = withBenches.colliders.filter(
        (c) => !c.id.startsWith("col_ceil_") && !c.id.startsWith("col_prop_"),
      ).length;
      expect(data.walls).toHaveLength(structuralCount);
      expect(data.doorTrims).toHaveLength(withBenches.doors.length * 3);
      expect(data.slotFrames).toHaveLength(withBenches.slots.length);
      expect(data.slotPanels).toHaveLength(withBenches.slots.length);
      expect(data.benches).toHaveLength((withBenches.props ?? []).length * 3);

      // Without benchPropId: zero benches emitted
      const noBenches = generateLayout(
        { photoCount: 25, videosEnabled: false, videoCount: 0 },
        CHERRY_BLOSSOM_PREFS,
        202625,
      );
      const dataNoBench = buildGeneratedSceneData(noBenches);
      expect(dataNoBench.benches).toHaveLength(0);
    });
  });

  describe("walls, boundaries, corners, rotated walls, lintels, sliding & 3P camera", () => {
    const layout25 = generateLayout(
      { photoCount: 25, videosEnabled: false, videoCount: 0 },
      CHERRY_BLOSSOM_PREFS,
      202625,
      { benchPropId: "prop_bench" },
    );
    const spawn = resolveHostSpawn(layout25);
    const lobby = layout25.rooms.find((r) => r.kind === "lobby")!;
    const lobbyRect = getRoomRect(lobby);

    it("starts player at clear host spawn inside lobby facing into the museum", () => {
      expect(pointStrictlyInsideRoom(spawn.x, spawn.z, lobbyRect)).toBe(true);
      const res = resolveCapsuleMovement(
        spawn.x,
        spawn.z,
        spawn.x,
        spawn.z,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
      );
      expect(res.collided).toBe(false);
    });

    it("blocks exterior walls, interior walls, corners, rotated walls, and doorway lintels; slides smoothly", () => {
      // 1. Exterior south wall behind lobby spawn
      const southTry = resolveCapsuleMovement(
        spawn.x,
        spawn.z,
        spawn.x,
        lobbyRect.z0 - 4,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
      );
      expect(southTry.collided).toBe(true);
      expect(southTry.z).toBeGreaterThanOrEqual(lobbyRect.z0 + PLAYER_CAPSULE_RADIUS);

      // 2. Corner push (south-west corner of lobby) stays strictly inside lobby
      const cornerTry = resolveCapsuleMovement(
        spawn.x,
        spawn.z,
        lobbyRect.x0 - 3,
        lobbyRect.z0 - 3,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
      );
      expect(cornerTry.collided).toBe(true);
      expect(cornerTry.x).toBeGreaterThanOrEqual(lobbyRect.x0 + PLAYER_CAPSULE_RADIUS);
      expect(cornerTry.z).toBeGreaterThanOrEqual(lobbyRect.z0 + PLAYER_CAPSULE_RADIUS);

      // 3. Wall sliding: moving diagonally into lobby west wall advances along Z
      const slideStartX = lobbyRect.x0 + 0.55;
      const slideStartZ = lobbyRect.cz;
      const slide = resolveCapsuleMovement(
        slideStartX,
        slideStartZ,
        lobbyRect.x0 - 1.0,
        slideStartZ + 0.8,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
      );
      expect(slide.collided).toBe(true);
      expect(slide.x).toBeGreaterThanOrEqual(lobbyRect.x0 + PLAYER_CAPSULE_RADIUS);
      expect(slide.z).toBeGreaterThan(slideStartZ + 0.4);

      // 4. Interior solid wall next to lobby->hall door (away from door opening) blocks passage
      const lobbyDoor = layout25.doors.find((d) => d.roomIds.includes(lobby.id))!;
      const solidX = lobbyRect.x0 + 0.65;
      const interiorHit = resolveCapsuleMovement(
        solidX,
        lobbyRect.z1 - 0.8,
        solidX,
        lobbyRect.z1 + 1.5,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
      );
      expect(interiorHit.collided).toBe(true);
      expect(interiorHit.z).toBeLessThanOrEqual(lobbyRect.z1 - PLAYER_CAPSULE_RADIUS);

      // 5. Doorway lintel blocks capsule at lintel height (> 2.6m) while floor height (0m) passes cleanly
      const underDoor = resolveCapsuleMovement(
        lobbyDoor.position[0],
        lobbyDoor.position[2] - 0.8,
        lobbyDoor.position[0],
        lobbyDoor.position[2] + 0.8,
        PLAYER_CAPSULE_RADIUS,
        PLAYER_CAPSULE_HEIGHT,
        layout25.colliders,
        0,
      );
      expect(underDoor.collided).toBe(false);

      const lintelHit = resolveCapsuleMovement(
        lobbyDoor.position[0],
        lobbyDoor.position[2] - 0.8,
        lobbyDoor.position[0],
        lobbyDoor.position[2] + 0.8,
        PLAYER_CAPSULE_RADIUS,
        0.5,
        layout25.colliders,
        2.7,
      );
      expect(lintelHit.collided).toBe(true);

      // 6. Rotated wall (35°) blocks diagonal pass-through
      const rotatedWall: MuseumCollider[] = [
        {
          id: "c_rot_test",
          type: "box",
          center: [0, 1.8, 0],
          size: [0.24, 3.6, 4.0],
          rotationY: 35,
        },
      ];
      const rotHit = resolveCapsuleMovement(-1.2, 0, 1.2, 0, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HEIGHT, rotatedWall);
      expect(rotHit.collided).toBe(true);
      // Verify capsule stayed strictly on the entry (-lx) side of the 35° rotated wall face
      const rad35 = (35 * Math.PI) / 180;
      const localX = rotHit.x * Math.cos(rad35) - rotHit.z * Math.sin(rad35);
      expect(localX).toBeLessThanOrEqual(-(0.12 + PLAYER_CAPSULE_RADIUS) + 0.01);
    });

    it("clamps third-person spring-arm camera inside generated walls and below ceiling", () => {
      const ctrl = new WalkController({
        x: spawn.x,
        z: lobbyRect.z0 + 0.65,
        yawRad: spawn.yawRad, // facing +Z, so 3P camera extends toward -Z (into south wall)
        mode: "third",
      });
      const input = new WalkInputController();
      const snap = ctrl.step(0.016, input, layout25.colliders);
      expect(snap.cameraObstructed).toBe(true);
      expect(snap.cameraPos.z).toBeGreaterThan(lobbyRect.z0);
      expect(snap.cameraPos.y).toBeLessThan(lobby.height);
    });
  });

  describe("complete physical multi-room 3D capsule navigation across all required sizes", () => {
    const requiredLayouts = [
      { label: "3 photos (cozy)", photoCount: 3, videosEnabled: false, videoCount: 0, seed: 202603 },
      { label: "25 photos (small)", photoCount: 25, videosEnabled: false, videoCount: 0, seed: 202625 },
      { label: "80 photos (multi)", photoCount: 80, videosEnabled: false, videoCount: 0, seed: 202680 },
      { label: "250 photos (campus)", photoCount: 250, videosEnabled: false, videoCount: 0, seed: 2026250 },
      { label: "500 photos (campus)", photoCount: 500, videosEnabled: false, videoCount: 0, seed: 2026500 },
      { label: "500 photos + 30 videos (campus stress)", photoCount: 500, videosEnabled: true, videoCount: 30, seed: 2026530 },
    ];

    it.each(requiredLayouts)(
      "physically navigates from host spawn into EVERY room and across EVERY door using real Phase 1 collision ($label)",
      ({ photoCount, videosEnabled, videoCount, seed }) => {
        const layout = generateLayout(
          { photoCount, videosEnabled, videoCount },
          CHERRY_BLOSSOM_PREFS,
          seed,
          { benchPropId: "prop_bench" },
        );
        const roomRects = new Map(layout.rooms.map((r) => [r.id, getRoomRect(r)]));
        const lobby = layout.rooms.find((r) => r.kind === "lobby")!;
        const spawn = resolveHostSpawn(layout);

        // 1. Cross every door in BOTH directions with real capsule collision
        for (const door of layout.doors) {
          const alongX = door.rotationY === 90 || door.rotationY === 270;
          const ax = alongX ? door.position[0] - 1.0 : door.position[0];
          const az = alongX ? door.position[2] : door.position[2] - 1.0;
          const bx = alongX ? door.position[0] + 1.0 : door.position[0];
          const bz = alongX ? door.position[2] : door.position[2] + 1.0;

          const fwd = walkCapsuleToPoint(ax, az, bx, bz, layout.colliders);
          expect(fwd.reached, `Failed forward crossing of ${door.id}`).toBe(true);
          const rev = walkCapsuleToPoint(bx, bz, ax, az, layout.colliders);
          expect(rev.reached, `Failed reverse crossing of ${door.id}`).toBe(true);
        }

        // 2. Build BFS parent door tree from lobby, then physically walk a collision-respecting
        //    capsule route from host spawn into EVERY room's interior!
        const adj = new Map<string, Array<{ to: string; door: MuseumLayout["doors"][number] }>>();
        for (const r of layout.rooms) adj.set(r.id, []);
        for (const d of layout.doors) {
          const [a, b] = d.roomIds;
          if (a && b) {
            adj.get(a)?.push({ to: b, door: d });
            adj.get(b)?.push({ to: a, door: d });
          }
        }

        const parentMap = new Map<string, { from: string; door: MuseumLayout["doors"][number] } | null>();
        parentMap.set(lobby.id, null);
        const queue: string[] = [lobby.id];
        for (let i = 0; i < queue.length; i += 1) {
          const cur = queue[i]!;
          for (const edge of adj.get(cur) ?? []) {
            if (!parentMap.has(edge.to)) {
              parentMap.set(edge.to, { from: cur, door: edge.door });
              queue.push(edge.to);
            }
          }
        }
        expect(parentMap.size).toBe(layout.rooms.length);

        for (const targetRoom of layout.rooms) {
          // Reconstruct room chain [lobby, ..., targetRoom]
          const chain: Array<{ roomId: string; doorToNext?: MuseumLayout["doors"][number] }> = [];
          let curId: string | null = targetRoom.id;
          while (curId) {
            const p = parentMap.get(curId);
            chain.unshift({ roomId: curId });
            if (p) {
              chain[0] = { roomId: curId };
              curId = p.from;
            } else {
              curId = null;
            }
          }
          for (let i = 0; i < chain.length - 1; i += 1) {
            const nextId = chain[i + 1]!.roomId;
            chain[i]!.doorToNext = parentMap.get(nextId)!.door;
          }

          let px = spawn.x;
          let pz = spawn.z;

          for (let i = 0; i < chain.length - 1; i += 1) {
            const curRoomRect = roomRects.get(chain[i]!.roomId)!;
            const nextRoomRect = roomRects.get(chain[i + 1]!.roomId)!;
            const door = chain[i]!.doorToNext!;
            const alongX = door.rotationY === 90 || door.rotationY === 270;
            // Approach point inside current room, exit point inside next room
            const sign = alongX
              ? Math.sign(nextRoomRect.cx - curRoomRect.cx) || 1
              : Math.sign(nextRoomRect.cz - curRoomRect.cz) || 1;
            const approachX = alongX ? door.position[0] - sign * 1.0 : door.position[0];
            const approachZ = alongX ? door.position[2] : door.position[2] - sign * 1.0;
            const exitX = alongX ? door.position[0] + sign * 1.0 : door.position[0];
            const exitZ = alongX ? door.position[2] : door.position[2] + sign * 1.0;

            const toDoor = walkCapsuleToPoint(px, pz, approachX, approachZ, layout.colliders, curRoomRect);
            expect(toDoor.reached, `Could not reach approach to ${door.id} inside ${chain[i]!.roomId}`).toBe(true);

            const throughDoor = walkCapsuleToPoint(toDoor.x, toDoor.z, exitX, exitZ, layout.colliders);
            expect(throughDoor.reached, `Could not cross ${door.id} into ${chain[i + 1]!.roomId}`).toBe(true);
            px = throughDoor.x;
            pz = throughDoor.z;
          }

          const targetRect = roomRects.get(targetRoom.id)!;
          const [goalX, goalZ] = findSafeRoomInteriorPoint(targetRect, layout.colliders);
          const finalLeg = walkCapsuleToPoint(px, pz, goalX, goalZ, layout.colliders, targetRect);
          expect(finalLeg.reached, `Could not reach interior of ${targetRoom.id}`).toBe(true);
          expect(pointStrictlyInsideRoom(finalLeg.x, finalLeg.z, targetRect)).toBe(true);
        }
      },
    );
  });

  describe("in-memory Zustand generated walk handoff", () => {
    it("enters generated walk in memory, preserves session on #walk hash sync, and clears cleanly on exit or direct #walk", () => {
      const layout = generateLayout(
        { photoCount: 3, videosEnabled: false, videoCount: 0 },
        CHERRY_BLOSSOM_PREFS,
        202603,
      );
      const spawn = resolveHostSpawn(layout);

      useAppStore.getState().enterGeneratedWalk(layout, { x: spawn.x, z: spawn.z, yawRad: spawn.yawRad });
      expect(useAppStore.getState().view).toBe("walk");
      expect(useAppStore.getState().walkSession?.layout).toBe(layout);
      expect(useAppStore.getState().walkReturnPath).toBe("/#layout-debug");

      // Asynchronous hashchange to #walk must NOT wipe walkSession
      useAppStore.getState().syncViewFromHash("#walk");
      expect(useAppStore.getState().walkSession?.layout).toBe(layout);

      // Exit clears layout and returns to #layout-debug
      useAppStore.getState().exitWalk();
      expect(useAppStore.getState().walkSession).toBeNull();
      expect(useAppStore.getState().view).toBe("layout-debug");

      // Ordinary #walk clears any session and exits back to home
      useAppStore.getState().setView("walk");
      expect(useAppStore.getState().walkSession).toBeNull();
      expect(useAppStore.getState().walkReturnPath).toBe("/");
      useAppStore.getState().exitWalk();
      expect(useAppStore.getState().view).toBe("home");
    });
  });
});
