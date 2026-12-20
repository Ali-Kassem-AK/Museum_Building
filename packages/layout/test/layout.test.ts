import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LayoutSchema,
  validateMuseumWithTheme,
  type LayoutShape,
  type LayoutTier,
  type MuseumCollider,
  type MuseumDocument,
  type MuseumLayout,
  type MuseumSlot,
  type ThemePack,
} from "@our-museum/shared";
import {
  CAMPUS_MAX_HOPS,
  CAMPUS_MAX_WALK_DIST_M,
  CORNER_CLEARANCE,
  LayoutGenerationError,
  SLOT_DOOR_MARGIN,
  SLOT_VIEWING_CLEARANCE,
  STANDARD_MAX_HOPS,
  STANDARD_MAX_WALK_DIST_M,
  generateLayout,
  generateLayoutWithStats,
  layoutToSvg,
  validateAndNormalizeInputs,
  verifyLayoutReachability,
  type LayoutGeneratorInputs,
  type ThemeLayoutPreferences,
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../../..");
const snapshotsDir = resolve(__dirname, "__snapshots__");
const themePath = resolve(repoRoot, "packages/shared/examples/theme.cherry-blossom-garden.json");
const theme = JSON.parse(readFileSync(themePath, "utf8")) as ThemePack;
const defaultPrefs: ThemeLayoutPreferences = theme.layoutPreferences;

const DEG_TO_RAD = Math.PI / 180;
const EPS = 1e-3;

function sha256(str: string): string {
  return createHash("sha256").update(str, "utf8").digest("hex");
}

function expectedTierForMediaCount(mediaItemCount: number): LayoutTier {
  if (mediaItemCount <= 8) return "cozy";
  if (mediaItemCount <= 25) return "small";
  if (mediaItemCount <= 80) return "multi";
  if (mediaItemCount <= 200) return "wings";
  return "campus";
}

function wrapInMuseumDoc(layout: MuseumLayout): MuseumDocument {
  return {
    schemaVersion: "1.0.0",
    id: "test-museum-layout",
    meta: {
      title: { en: "Test Museum", ar: "متحف تجريبي" },
      creatorName: "Test",
      recipientName: "Guest",
      occasion: "custom",
      language: "en",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      revision: 1,
    },
    theme: {
      themeId: theme.themeId,
      version: theme.version,
    },
    characters: {
      host: { base: "male", presetId: "boy_01", displayName: "Host" },
      guest: { base: "female", presetId: "girl_01", displayName: "Guest" },
    },
    layout,
    artworks: [],
    wallTexts: [],
  };
}

function getRoomBounds(room: MuseumLayout["rooms"][number]): {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
} {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of room.footprint) {
    if (x < x0) x0 = x;
    if (z < z0) z0 = z;
    if (x > x1) x1 = x;
    if (z > z1) z1 = z;
  }
  return { x0, z0, x1, z1 };
}

/**
 * Full 3D oriented bounding box for a wall-mounted slot rectangle (Condition 3).
 * Gives exact world X, Y, Z extents with a small mounting depth (0.04m).
 */
function slotTo3dAabb(s: MuseumSlot): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  const rad = s.rotationY * DEG_TO_RAD;
  const nx = Math.sin(rad);
  const nz = Math.cos(rad);
  const tx = Math.abs(nz);
  const tz = Math.abs(nx);
  const depthHalf = 0.02;
  const halfX = tx * (s.maxWidth * 0.5) + Math.abs(nx) * depthHalf;
  const halfZ = tz * (s.maxWidth * 0.5) + Math.abs(nz) * depthHalf;
  const halfY = s.maxHeight * 0.5;
  return {
    minX: s.position[0] - halfX,
    maxX: s.position[0] + halfX,
    minY: s.position[1] - halfY,
    maxY: s.position[1] + halfY,
    minZ: s.position[2] - halfZ,
    maxZ: s.position[2] + halfZ,
  };
}

function aabb3dOverlaps(
  a: ReturnType<typeof slotTo3dAabb>,
  b: ReturnType<typeof slotTo3dAabb>,
): boolean {
  return (
    a.minX < b.maxX - EPS &&
    b.minX < a.maxX - EPS &&
    a.minY < b.maxY - EPS &&
    b.minY < a.maxY - EPS &&
    a.minZ < b.maxZ - EPS &&
    b.minZ < a.maxZ - EPS
  );
}

function colliderTo3dAabb(c: MuseumCollider): ReturnType<typeof slotTo3dAabb> {
  const rad = c.rotationY * DEG_TO_RAD;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const hx = (c.size[0] * absCos + c.size[2] * absSin) * 0.5;
  const hz = (c.size[0] * absSin + c.size[2] * absCos) * 0.5;
  const hy = c.size[1] * 0.5;
  return {
    minX: c.center[0] - hx,
    maxX: c.center[0] + hx,
    minY: c.center[1] - hy,
    maxY: c.center[1] + hy,
    minZ: c.center[2] - hz,
    maxZ: c.center[2] + hz,
  };
}

/**
 * Exhaustive geometric, schema, reachability, salon, and walking-tour invariant suite
 * asserted on every generated layout.
 */
function assertLayoutInvariants(layout: MuseumLayout, prefs: ThemeLayoutPreferences): void {
  // 1. Zod schema + cross-reference validator against real theme pack
  expect(() => LayoutSchema.parse(layout)).not.toThrow();
  const doc = wrapInMuseumDoc(layout);
  const cross = validateMuseumWithTheme(doc, theme);
  expect(cross.ok, cross.ok ? "" : `validateMuseumWithTheme errors: ${cross.errors.join("; ")}`).toBe(true);

  // 2. Tier strictly matches mediaItemCount = photoCount + videoCount
  const { photoCount, videosEnabled, videoCount, textWallCount } = layout.generation.inputs;
  const mediaItemCount = photoCount + videoCount;
  expect(layout.generation.tier).toBe(expectedTierForMediaCount(mediaItemCount));

  // 3. Pairwise room footprints do not overlap
  const roomBounds = new Map<string, ReturnType<typeof getRoomBounds>>();
  for (const r of layout.rooms) {
    roomBounds.set(r.id, getRoomBounds(r));
  }
  for (let i = 0; i < layout.rooms.length; i += 1) {
    const a = roomBounds.get(layout.rooms[i]!.id)!;
    for (let j = i + 1; j < layout.rooms.length; j += 1) {
      const b = roomBounds.get(layout.rooms[j]!.id)!;
      const overlaps =
        a.x0 < b.x1 - EPS &&
        b.x0 < a.x1 - EPS &&
        a.z0 < b.z1 - EPS &&
        b.z0 < a.z1 - EPS;
      if (overlaps) {
        expect.fail(`Rooms ${layout.rooms[i]!.id} and ${layout.rooms[j]!.id} overlap`);
      }
    }
  }

  // 4. Dedicated slots by kind + special slots + cinema rule
  const imgSlots = layout.slots.filter((s) => s.kind === "image");
  const vidSlots = layout.slots.filter((s) => s.kind === "video");
  const txtSlots = layout.slots.filter((s) => s.kind === "text");
  expect(imgSlots.length).toBeGreaterThanOrEqual(Math.max(1, photoCount));
  expect(vidSlots.length).toBe(videosEnabled && videoCount > 0 ? videoCount + 1 : 0);
  expect(txtSlots.length).toBeGreaterThanOrEqual(textWallCount + 3);
  expect(layout.slots.some((s) => s.special === "welcome")).toBe(true);
  expect(layout.slots.some((s) => s.special === "mainHall")).toBe(true);
  expect(layout.slots.some((s) => s.special === "guestbook")).toBe(true);
  expect(layout.slots.some((s) => s.special === "message")).toBe(true);

  const roomById = new Map(layout.rooms.map((r) => [r.id, r]));
  const roomIndexById = new Map(layout.rooms.map((r, idx) => [r.id, idx]));
  if (videosEnabled && videoCount > 0) {
    expect(layout.rooms.some((r) => r.kind === "cinema")).toBe(true);
    expect(layout.slots.some((s) => s.special === "cinemaScreen")).toBe(true);
    for (const vs of vidSlots) {
      expect(roomById.get(vs.roomId)?.kind).toBe("cinema");
    }
  } else {
    expect(layout.rooms.some((r) => r.kind === "cinema")).toBe(false);
  }

  // 5. Monotonic walking-tour room order (Condition 4):
  // lobby -> hall -> galleries (in path order) -> cinema -> nooks -> final message wall
  expect(layout.slots[0]?.special).toBe("welcome");
  expect(layout.slots[layout.slots.length - 1]?.special).toBe("message");
  const tourKindRank: Record<string, number> = {
    lobby: 0,
    hall: 1,
    gallery: 2,
    corridor: 2,
    cinema: 3,
    nook: 4,
  };
  let prevKindRank = -1;
  let prevRoomIdx = -1;
  // All slots before the final message wall must follow monotonic room tour order
  for (let i = 0; i < layout.slots.length - 1; i += 1) {
    const s = layout.slots[i]!;
    const room = roomById.get(s.roomId)!;
    const rank = tourKindRank[room.kind] ?? 2;
    const roomIdx = roomIndexById.get(s.roomId)!;
    expect(
      rank,
      `Slot ${s.id} (${room.id}/${room.kind}) regressed behind previous tour stage`,
    ).toBeGreaterThanOrEqual(prevKindRank);
    expect(
      roomIdx,
      `Slot ${s.id} (${room.id}) broke monotonic walking-tour room order (prev room idx ${prevRoomIdx}, got ${roomIdx})`,
    ).toBeGreaterThanOrEqual(prevRoomIdx);
    prevKindRank = rank;
    prevRoomIdx = roomIdx;
  }

  // 6. Full 3D rectangle slot-vs-slot non-overlap + salon vertical clearances (Condition 3)
  const slotBoxes = layout.slots.map(slotTo3dAabb);
  for (let i = 0; i < layout.slots.length; i += 1) {
    const si = layout.slots[i]!;
    const bi = slotBoxes[i]!;
    expect(bi.minY).toBeGreaterThanOrEqual(0.45 - EPS);
    expect(bi.maxY).toBeLessThanOrEqual(prefs.roomHeight - 0.25 + EPS);

    if (si.row === 1) {
      expect(prefs.roomHeight).toBeGreaterThanOrEqual(3.2);
      expect(si.maxHeight).toBeLessThanOrEqual(0.9 + EPS);
      expect(bi.maxY).toBeLessThanOrEqual(prefs.roomHeight - 0.8 + EPS);
    }

    for (let j = i + 1; j < layout.slots.length; j += 1) {
      const sj = layout.slots[j]!;
      const bj = slotBoxes[j]!;
      if (aabb3dOverlaps(bi, bj)) {
        expect.fail(`3D overlap between slots ${si.id} and ${sj.id}`);
      }

      // Verify salon vertical row gap >= 0.10m, row heights, floor & ceiling clearances when sharing a wall column
      if (
        si.roomId === sj.roomId &&
        Math.hypot(si.position[0] - sj.position[0], si.position[2] - sj.position[2]) < 0.1
      ) {
        const lower = bi.minY < bj.minY ? { s: si, b: bi } : { s: sj, b: bj };
        const upper = bi.minY < bj.minY ? { s: sj, b: bj } : { s: si, b: bi };
        expect(lower.s.maxHeight).toBeLessThanOrEqual(0.9 + EPS);
        expect(upper.s.maxHeight).toBeLessThanOrEqual(0.9 + EPS);
        expect(lower.b.minY).toBeGreaterThanOrEqual(0.45 - EPS);
        expect(upper.b.minY - lower.b.maxY).toBeGreaterThanOrEqual(0.1 - EPS);
        expect(prefs.roomHeight - upper.b.maxY).toBeGreaterThanOrEqual(0.8 - EPS);
      }
    }
  }

  // 7. Slots face room interior, stay >= 0.8m from room corners, >= 0.4m from doors, clear of colliders
  const blockingColliderBoxes = layout.colliders
    .filter((c) => c.center[1] - c.size[1] * 0.5 < 1.75)
    .map((c) => ({ id: c.id, box: colliderTo3dAabb(c) }));

  for (let i = 0; i < layout.slots.length; i += 1) {
    const s = layout.slots[i]!;
    const rb = roomBounds.get(s.roomId)!;
    const rad = s.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rad);
    const nz = Math.cos(rad);

    // 1.5m standing point must be strictly inside its own room
    const standX = s.position[0] + nx * SLOT_VIEWING_CLEARANCE;
    const standZ = s.position[2] + nz * SLOT_VIEWING_CLEARANCE;
    expect(standX).toBeGreaterThan(rb.x0);
    expect(standX).toBeLessThan(rb.x1);
    expect(standZ).toBeGreaterThan(rb.z0);
    expect(standZ).toBeLessThan(rb.z1);

    // Corner clearance along wall tangent
    const isHorizWall = Math.abs(nz) > 0.5;
    if (isHorizWall) {
      expect(s.position[0] - s.maxWidth * 0.5).toBeGreaterThanOrEqual(rb.x0 + CORNER_CLEARANCE - 0.02);
      expect(s.position[0] + s.maxWidth * 0.5).toBeLessThanOrEqual(rb.x1 - CORNER_CLEARANCE + 0.02);
    } else {
      expect(s.position[2] - s.maxWidth * 0.5).toBeGreaterThanOrEqual(rb.z0 + CORNER_CLEARANCE - 0.02);
      expect(s.position[2] + s.maxWidth * 0.5).toBeLessThanOrEqual(rb.z1 - CORNER_CLEARANCE + 0.02);
    }

    // No slot within 0.4m of a door on the same wall
    for (const d of layout.doors) {
      if (!d.roomIds.includes(s.roomId)) continue;
      const doorIsVert = d.rotationY === 90 || d.rotationY === 270;
      if (isHorizWall && !doorIsVert && Math.abs(d.position[2] - s.position[2]) < 0.35) {
        const distAlong = Math.abs(s.position[0] - d.position[0]);
        expect(distAlong).toBeGreaterThanOrEqual(d.width * 0.5 + s.maxWidth * 0.5 + SLOT_DOOR_MARGIN - 0.02);
      } else if (!isHorizWall && doorIsVert && Math.abs(d.position[0] - s.position[0]) < 0.35) {
        const distAlong = Math.abs(s.position[2] - d.position[2]);
        expect(distAlong).toBeGreaterThanOrEqual(d.width * 0.5 + s.maxWidth * 0.5 + SLOT_DOOR_MARGIN - 0.02);
      }
    }

    // Slot mounting box must not overlap any collider (offset 0.01m inside wall face)
    const sb = slotBoxes[i]!;
    const shrunk = {
      minX: sb.minX + 0.015,
      maxX: sb.maxX - 0.015,
      minY: sb.minY + 0.015,
      maxY: sb.maxY - 0.015,
      minZ: sb.minZ + 0.015,
      maxZ: sb.maxZ - 0.015,
    };
    for (const { id, box } of blockingColliderBoxes) {
      if (aabb3dOverlaps(shrunk, box)) {
        expect.fail(`Slot ${s.id} overlaps collider ${id}`);
      }
    }
  }

  // 8. Door-graph reachability + physical 0.34m occupancy-grid room/spawn/slot reachability + strict mediaItemCount caps
  const reach = verifyLayoutReachability(layout);
  expect(reach.allRoomsReachable).toBe(true);
  expect(
    reach.allRoomsPhysicallyReachable,
    `Physically unreachable rooms: ${reach.physicallyUnreachableRoomIds.join(",")}`,
  ).toBe(true);
  expect(reach.hostSpawnReachable).toBe(true);
  expect(reach.guestSpawnReachable).toBe(true);
  expect(reach.allSlotsReachable, `Unreachable slots: ${reach.unreachableSlotIds.join(",")}`).toBe(true);

  const expectedMaxHops = mediaItemCount > 200 ? CAMPUS_MAX_HOPS : STANDARD_MAX_HOPS;
  const expectedMaxWalkM = mediaItemCount > 200 ? CAMPUS_MAX_WALK_DIST_M : STANDARD_MAX_WALK_DIST_M;
  expect(reach.maxHopsFromLobby).toBeLessThanOrEqual(expectedMaxHops);
  expect(reach.trueWalkPathM).toBeLessThanOrEqual(expectedMaxWalkM);

  // 9. Minimap bounds contain every room and spawn
  const [mmMinX, mmMinZ] = layout.minimap.bounds.min;
  const [mmMaxX, mmMaxZ] = layout.minimap.bounds.max;
  for (const r of layout.rooms) {
    for (const [x, z] of r.footprint) {
      expect(x).toBeGreaterThanOrEqual(mmMinX);
      expect(x).toBeLessThanOrEqual(mmMaxX);
      expect(z).toBeGreaterThanOrEqual(mmMinZ);
      expect(z).toBeLessThanOrEqual(mmMaxZ);
    }
  }
  for (const sp of layout.spawnPoints) {
    expect(sp.position[0]).toBeGreaterThanOrEqual(mmMinX);
    expect(sp.position[0]).toBeLessThanOrEqual(mmMaxX);
    expect(sp.position[2]).toBeGreaterThanOrEqual(mmMinZ);
    expect(sp.position[2]).toBeLessThanOrEqual(mmMaxZ);
  }
}

describe("@our-museum/layout — Phase 2 Step A", () => {
  describe("strict media-item tier & cap boundaries", () => {
    const photoOnlyBoundaries: Array<{
      mediaCount: number;
      expectedTier: LayoutTier;
      expectedHopsCap: number;
      expectedWalkCap: number;
    }> = [
      { mediaCount: 0, expectedTier: "cozy", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 1, expectedTier: "cozy", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 8, expectedTier: "cozy", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 9, expectedTier: "small", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 25, expectedTier: "small", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 26, expectedTier: "multi", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 80, expectedTier: "multi", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 81, expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 199, expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 200, expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
      { mediaCount: 201, expectedTier: "campus", expectedHopsCap: 6, expectedWalkCap: 140 },
      { mediaCount: 500, expectedTier: "campus", expectedHopsCap: 6, expectedWalkCap: 140 },
    ];

    it.each(photoOnlyBoundaries)(
      "enforces exact tier=$expectedTier and cap=$expectedHopsCap/$expectedWalkCap at $mediaCount photos",
      ({ mediaCount, expectedTier, expectedHopsCap, expectedWalkCap }) => {
        const inputs: LayoutGeneratorInputs = {
          photoCount: mediaCount,
          videosEnabled: false,
          videoCount: 0,
        };
        const norm = validateAndNormalizeInputs(inputs);
        expect(norm.mediaItemCount).toBe(mediaCount);
        expect(norm.tier).toBe(expectedTier);
        expect(norm.maxHopsCap).toBe(expectedHopsCap);
        expect(norm.maxWalkDistCapM).toBe(expectedWalkCap);

        const { layout, stats } = generateLayoutWithStats(inputs, defaultPrefs, 1000 + mediaCount, {
          benchPropId: "prop_bench",
        });
        assertLayoutInvariants(layout, defaultPrefs);
        expect(layout.generation.tier).toBe(expectedTier);
        expect(stats.maxHopsFromLobby).toBeLessThanOrEqual(expectedHopsCap);
        expect(stats.trueWalkPathM).toBeLessThanOrEqual(expectedWalkCap);
        expect(stats.allRoomsPhysicallyReachable).toBe(true);
        if (mediaCount === 0) {
          expect(layout.rooms.some((r) => r.kind === "lobby")).toBe(true);
          expect(layout.rooms.some((r) => r.kind === "nook")).toBe(true);
        }
      },
    );

    const mixedBoundaries: Array<{
      photoCount: number;
      videoCount: number;
      expectedTier: LayoutTier;
      expectedHopsCap: number;
      expectedWalkCap: number;
    }> = [
      { photoCount: 6, videoCount: 2, expectedTier: "cozy", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 6, videoCount: 3, expectedTier: "small", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 20, videoCount: 5, expectedTier: "small", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 21, videoCount: 5, expectedTier: "multi", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 75, videoCount: 5, expectedTier: "multi", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 76, videoCount: 5, expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 180, videoCount: 20, expectedTier: "wings", expectedHopsCap: 5, expectedWalkCap: 90 },
      { photoCount: 181, videoCount: 20, expectedTier: "campus", expectedHopsCap: 6, expectedWalkCap: 140 },
    ];

    it.each(mixedBoundaries)(
      "uses photoCount($photoCount)+videoCount($videoCount) for tier=$expectedTier ($expectedHopsCap/$expectedWalkCap)",
      ({ photoCount, videoCount, expectedTier, expectedHopsCap, expectedWalkCap }) => {
        const inputs: LayoutGeneratorInputs = {
          photoCount,
          videosEnabled: true,
          videoCount,
        };
        const norm = validateAndNormalizeInputs(inputs);
        expect(norm.mediaItemCount).toBe(photoCount + videoCount);
        expect(norm.tier).toBe(expectedTier);
        expect(norm.maxHopsCap).toBe(expectedHopsCap);
        expect(norm.maxWalkDistCapM).toBe(expectedWalkCap);

        const { layout, stats } = generateLayoutWithStats(
          inputs,
          defaultPrefs,
          `mix-${photoCount}-${videoCount}`,
          { benchPropId: "prop_bench" },
        );
        assertLayoutInvariants(layout, defaultPrefs);
        expect(layout.generation.tier).toBe(expectedTier);
        expect(stats.maxHopsFromLobby).toBeLessThanOrEqual(expectedHopsCap);
        expect(stats.trueWalkPathM).toBeLessThanOrEqual(expectedWalkCap);
      },
    );

    it("never lets generated text or structural slots alter tier or caps", () => {
      // 8 photos with 0 vs 30 text walls must BOTH remain cozy with 5/90 limits
      const a = generateLayoutWithStats(
        { photoCount: 8, videosEnabled: false, videoCount: 0, textWallCount: 0 },
        defaultPrefs,
        777,
      );
      const b = generateLayoutWithStats(
        { photoCount: 8, videosEnabled: false, videoCount: 0, textWallCount: 30 },
        defaultPrefs,
        777,
      );
      expect(a.layout.generation.tier).toBe("cozy");
      expect(b.layout.generation.tier).toBe("cozy");
      expect(b.layout.slots.length).toBeGreaterThanOrEqual(8 + 30 + 3);
      expect(b.stats.maxHopsFromLobby).toBeLessThanOrEqual(5);
      expect(b.stats.trueWalkPathM).toBeLessThanOrEqual(90);
      assertLayoutInvariants(a.layout, defaultPrefs);
      assertLayoutInvariants(b.layout, defaultPrefs);

      // 200 photos (223 total slots!) MUST remain wings with strict 5/90 caps
      const w200 = generateLayoutWithStats(
        { photoCount: 200, videosEnabled: false, videoCount: 0 },
        defaultPrefs,
        2026200,
        { benchPropId: "prop_bench" },
      );
      expect(w200.layout.generation.tier).toBe("wings");
      expect(w200.layout.slots.length).toBe(223);
      expect(w200.stats.maxHopsFromLobby).toBeLessThanOrEqual(5);
      expect(w200.stats.trueWalkPathM).toBeLessThanOrEqual(90);
      assertLayoutInvariants(w200.layout, defaultPrefs);
    });
  });

  describe("golden snapshots & determinism (Condition 7)", () => {
    it("matches full-JSON golden snapshot for 3-photo cozy museum", () => {
      const layout = generateLayout(
        { photoCount: 3, videosEnabled: false, videoCount: 0 },
        defaultPrefs,
        202603,
        { benchPropId: "prop_bench" },
      );
      assertLayoutInvariants(layout, defaultPrefs);

      const serialized = `${JSON.stringify(layout, null, 2)}\n`;
      const goldenPath = resolve(snapshotsDir, "layout-3-photos.golden.json");
      if (!existsSync(goldenPath)) {
        mkdirSync(snapshotsDir, { recursive: true });
        writeFileSync(goldenPath, serialized, "utf8");
      }
      expect(serialized).toBe(readFileSync(goldenPath, "utf8").replace(/\r\n/g, "\n"));
    });

    it("matches sha256 + stats golden digests for 25, 25+5v, 80, 200, 250, 500, and 500+30v", () => {
      const cases: Array<{ key: string; inputs: LayoutGeneratorInputs; seed: number }> = [
        { key: "25_photos", inputs: { photoCount: 25, videosEnabled: false, videoCount: 0 }, seed: 202625 },
        { key: "25_photos_5_videos", inputs: { photoCount: 25, videosEnabled: true, videoCount: 5 }, seed: 2026255 },
        { key: "80_photos", inputs: { photoCount: 80, videosEnabled: false, videoCount: 0 }, seed: 202680 },
        { key: "200_photos", inputs: { photoCount: 200, videosEnabled: false, videoCount: 0 }, seed: 2026200 },
        { key: "250_photos", inputs: { photoCount: 250, videosEnabled: false, videoCount: 0 }, seed: 2026250 },
        { key: "500_photos", inputs: { photoCount: 500, videosEnabled: false, videoCount: 0 }, seed: 2026500 },
        { key: "500_photos_30_videos", inputs: { photoCount: 500, videosEnabled: true, videoCount: 30 }, seed: 2026530 },
      ];

      const actual: Record<string, {
        sha256: string;
        tier: LayoutTier;
        shape: string;
        rooms: number;
        slots: number;
        slotsByKind: { image: number; video: number; text: number; any: number };
        floorAreaM2: number;
        totalWallLengthM: number;
        colliderCount: number;
        maxHopsFromLobby: number;
        trueWalkPathM: number;
        jsonBytes: number;
      }> = {};

      for (const c of cases) {
        const { layout, stats } = generateLayoutWithStats(c.inputs, defaultPrefs, c.seed, {
          benchPropId: "prop_bench",
        });
        assertLayoutInvariants(layout, defaultPrefs);
        const json = JSON.stringify(layout);
        actual[c.key] = {
          sha256: sha256(json),
          tier: stats.tier,
          shape: stats.shape,
          rooms: stats.roomCount,
          slots: stats.slotCount,
          slotsByKind: stats.slotsByKind,
          floorAreaM2: stats.floorAreaM2,
          totalWallLengthM: stats.totalWallLengthM,
          colliderCount: stats.colliderCount,
          maxHopsFromLobby: stats.maxHopsFromLobby,
          trueWalkPathM: stats.trueWalkPathM,
          jsonBytes: Buffer.byteLength(json, "utf8"),
        };
      }

      const digestsPath = resolve(snapshotsDir, "layout-digests.golden.json");
      const serialized = `${JSON.stringify(actual, null, 2)}\n`;
      if (!existsSync(digestsPath)) {
        mkdirSync(snapshotsDir, { recursive: true });
        writeFileSync(digestsPath, serialized, "utf8");
      }
      expect(actual).toEqual(JSON.parse(readFileSync(digestsPath, "utf8")));
    });

    it("produces byte-identical JSON across repeated calls and separate Node processes", () => {
      const inputs: LayoutGeneratorInputs = { photoCount: 80, videosEnabled: true, videoCount: 5 };
      const run1 = JSON.stringify(generateLayout(inputs, defaultPrefs, "love-seed-42", { benchPropId: "prop_bench" }));
      const run2 = JSON.stringify(generateLayout(inputs, defaultPrefs, "love-seed-42", { benchPropId: "prop_bench" }));
      expect(run1).toBe(run2);

      const distEntry = resolve(__dirname, "../dist/index.js");
      const childScript = `
        import { generateLayout } from ${JSON.stringify(`file:///${distEntry.replace(/\\/g, "/")}`)};
        const out = generateLayout(${JSON.stringify(inputs)}, ${JSON.stringify(defaultPrefs)}, "love-seed-42", { benchPropId: "prop_bench" });
        process.stdout.write(JSON.stringify(out));
      `;
      const childOut = execFileSync(process.execPath, ["--input-type=module", "-e", childScript], {
        encoding: "utf8",
      });
      expect(childOut).toBe(run1);
    });

    it("produces valid, visibly different layouts for different seeds", () => {
      const inputs: LayoutGeneratorInputs = { photoCount: 40, videosEnabled: true, videoCount: 3 };
      const a = generateLayout(inputs, defaultPrefs, "seed-alpha", { benchPropId: "prop_bench" });
      const b = generateLayout(inputs, defaultPrefs, "seed-beta", { benchPropId: "prop_bench" });
      assertLayoutInvariants(a, defaultPrefs);
      assertLayoutInvariants(b, defaultPrefs);
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    });
  });

  describe("geometry guarantees: shared walls, salon 3D rows, bench props & errors", () => {
    it("places slots on BOTH faces of shared walls with opposite inward normals", () => {
      const layout = generateLayout(
        { photoCount: 80, videosEnabled: false, videoCount: 0 },
        defaultPrefs,
        202680,
        { benchPropId: "prop_bench" },
      );
      assertLayoutInvariants(layout, defaultPrefs);

      const sharedWallIds = new Set(
        layout.walls.filter((w) => w.roomIds.length === 2).map((w) => w.id),
      );
      expect(sharedWallIds.size).toBeGreaterThan(0);

      let dualFaceWallCount = 0;
      for (const wallId of sharedWallIds) {
        const wallSlots = layout.slots.filter((s) => s.wallId === wallId);
        const roomsOnWall = [...new Set(wallSlots.map((s) => s.roomId))];
        if (roomsOnWall.length === 2) {
          dualFaceWallCount += 1;
          const slotA = wallSlots.find((s) => s.roomId === roomsOnWall[0])!;
          const slotB = wallSlots.find((s) => s.roomId === roomsOnWall[1])!;
          const radA = slotA.rotationY * DEG_TO_RAD;
          const radB = slotB.rotationY * DEG_TO_RAD;
          const dot = Math.sin(radA) * Math.sin(radB) + Math.cos(radA) * Math.cos(radB);
          expect(dot).toBeCloseTo(-1, 5);
        }
      }
      expect(dualFaceWallCount).toBeGreaterThan(0);
    });

    it("enforces salon row 0 & row 1 3D clearances for roomHeight >= 3.2 and disables salon below 3.2", () => {
      // Salon active at roomHeight = 3.2 (exact threshold)
      const prefs32: ThemeLayoutPreferences = { ...defaultPrefs, roomHeight: 3.2 };
      const salonLayout = generateLayout(
        { photoCount: 250, videosEnabled: false, videoCount: 0 },
        prefs32,
        2026250,
        { benchPropId: "prop_bench" },
      );
      assertLayoutInvariants(salonLayout, prefs32);
      const row1Slots = salonLayout.slots.filter((s) => s.row === 1);
      expect(row1Slots.length).toBeGreaterThan(0);
      for (const upper of row1Slots) {
        const partner = salonLayout.slots.find(
          (s) =>
            s.row === 0 &&
            s.roomId === upper.roomId &&
            Math.hypot(s.position[0] - upper.position[0], s.position[2] - upper.position[2]) < 0.05,
        );
        expect(partner).toBeDefined();
        const bLow = slotTo3dAabb(partner!);
        const bHigh = slotTo3dAabb(upper);
        expect(aabb3dOverlaps(bLow, bHigh)).toBe(false);
        expect(partner!.maxHeight).toBeLessThanOrEqual(0.9 + EPS);
        expect(upper.maxHeight).toBeLessThanOrEqual(0.9 + EPS);
        expect(bLow.minY).toBeGreaterThanOrEqual(0.45 - EPS);
        expect(bHigh.minY - bLow.maxY).toBeGreaterThanOrEqual(0.1 - EPS);
        expect(prefs32.roomHeight - bHigh.maxY).toBeGreaterThanOrEqual(0.8 - EPS);
      }

      // Salon MUST NOT activate below 3.2m (e.g. 3.1m) even when salonMode=true is requested
      const prefs31: ThemeLayoutPreferences = { ...defaultPrefs, roomHeight: 3.1 };
      const lowCeiling = generateLayout(
        { photoCount: 250, videosEnabled: false, videoCount: 0 },
        prefs31,
        2026250,
        { salonMode: true, benchPropId: "prop_bench" },
      );
      assertLayoutInvariants(lowCeiling, prefs31);
      expect(lowCeiling.slots.some((s) => s.row === 1)).toBe(false);
    });

    it.each([1, 5, 30])("generates valid cinema rooms for videoCount=%i", (videoCount) => {
      const layout = generateLayout(
        { photoCount: 25, videosEnabled: true, videoCount },
        defaultPrefs,
        3000 + videoCount,
        { benchPropId: "prop_bench" },
      );
      assertLayoutInvariants(layout, defaultPrefs);
    });

    it("handles explicit textWallCount=0 while still generating welcome, guestbook, and message slots", () => {
      const layout = generateLayout(
        { photoCount: 0, videosEnabled: false, videoCount: 0, textWallCount: 0 },
        defaultPrefs,
        42,
      );
      assertLayoutInvariants(layout, defaultPrefs);
      expect(layout.slots.filter((s) => s.kind === "text")).toHaveLength(3);
    });

    it("omits props and bench colliders when benchPropId is not provided (Condition 8)", () => {
      const withoutBench = generateLayout(
        { photoCount: 25, videosEnabled: false, videoCount: 0 },
        defaultPrefs,
        202625,
      );
      expect(withoutBench.props).toEqual([]);
      expect(withoutBench.colliders.some((c) => c.id.startsWith("col_prop_"))).toBe(false);
      assertLayoutInvariants(withoutBench, defaultPrefs);

      const withBench = generateLayout(
        { photoCount: 25, videosEnabled: false, videoCount: 0 },
        defaultPrefs,
        202625,
        { benchPropId: "prop_bench" },
      );
      expect((withBench.props ?? []).length).toBeGreaterThan(0);
      expect(withBench.props?.every((p) => p.propId === "prop_bench")).toBe(true);
      expect(withBench.colliders.some((c) => c.id.startsWith("col_prop_"))).toBe(true);
    });

    it("throws typed LayoutGenerationError with stable codes for invalid or oversized inputs", () => {
      const expectCode = (fn: () => unknown, code: string) => {
        try {
          fn();
          expect.fail(`Expected LayoutGenerationError(${code}) to be thrown`);
        } catch (err) {
          expect(err).toBeInstanceOf(LayoutGenerationError);
          expect((err as LayoutGenerationError).code).toBe(code);
        }
      };

      expectCode(() => generateLayout({ photoCount: -1, videosEnabled: false, videoCount: 0 }, defaultPrefs, 1), "INVALID_INPUT");
      expectCode(() => generateLayout({ photoCount: 3.5, videosEnabled: false, videoCount: 0 }, defaultPrefs, 1), "INVALID_INPUT");
      expectCode(() => generateLayout({ photoCount: 501, videosEnabled: false, videoCount: 0 }, defaultPrefs, 1), "TOO_MANY_ITEMS");
      expectCode(() => generateLayout({ photoCount: 10, videosEnabled: false, videoCount: 2 }, defaultPrefs, 1), "INVALID_VIDEO_CONFIG");
      expectCode(() => generateLayout({ photoCount: 10, videosEnabled: true, videoCount: 0 }, defaultPrefs, 1), "INVALID_VIDEO_CONFIG");
      expectCode(() => generateLayout({ photoCount: 10, videosEnabled: true, videoCount: 101 }, defaultPrefs, 1), "TOO_MANY_ITEMS");
      expectCode(() => generateLayout({ photoCount: 10, videosEnabled: false, videoCount: 0, textWallCount: -1 }, defaultPrefs, 1), "INVALID_INPUT");
      expectCode(() => generateLayout({ photoCount: 10, videosEnabled: false, videoCount: 0, textWallCount: 201 }, defaultPrefs, 1), "TOO_MANY_ITEMS");
    });
  });

  describe("500+30 feasibility matrix & full property sweep", () => {
    const matrix500x30: Array<{
      spacing: number;
      roomHeight: number;
      expected: "FEASIBLE" | "LAYOUT_INFEASIBLE";
    }> = [
      { spacing: 1.5, roomHeight: 2.5, expected: "FEASIBLE" },
      { spacing: 1.5, roomHeight: 3.6, expected: "FEASIBLE" },
      { spacing: 1.5, roomHeight: 12, expected: "FEASIBLE" },
      { spacing: 2.4, roomHeight: 2.5, expected: "FEASIBLE" },
      { spacing: 2.4, roomHeight: 3.6, expected: "FEASIBLE" },
      { spacing: 2.4, roomHeight: 12, expected: "FEASIBLE" },
      { spacing: 4.0, roomHeight: 2.5, expected: "LAYOUT_INFEASIBLE" },
      { spacing: 4.0, roomHeight: 3.6, expected: "FEASIBLE" },
      { spacing: 4.0, roomHeight: 12, expected: "FEASIBLE" },
    ];

    it.each(matrix500x30)(
      "500 photos + 30 videos matrix: spacing=$spacing m, roomHeight=$roomHeight m => $expected",
      ({ spacing, roomHeight, expected }) => {
        const prefs: ThemeLayoutPreferences = {
          ...defaultPrefs,
          wallSpacingPerArtwork: spacing,
          roomHeight,
        };
        const seed = `matrix-500-30-${spacing}-${roomHeight}`;
        const inputs: LayoutGeneratorInputs = {
          photoCount: 500,
          videosEnabled: true,
          videoCount: 30,
        };

        if (expected === "LAYOUT_INFEASIBLE") {
          try {
            generateLayoutWithStats(inputs, prefs, seed, { benchPropId: "prop_bench" });
            expect.fail("Expected LAYOUT_INFEASIBLE");
          } catch (err) {
            expect(err).toBeInstanceOf(LayoutGenerationError);
            expect((err as LayoutGenerationError).code).toBe("LAYOUT_INFEASIBLE");
          }
          return;
        }

        const t0 = performance.now();
        const { layout, stats } = generateLayoutWithStats(inputs, prefs, seed, {
          benchPropId: "prop_bench",
        });
        const elapsedMs = performance.now() - t0;
        assertLayoutInvariants(layout, prefs);
        expect(stats.tier).toBe("campus");
        expect(stats.maxHopsFromLobby).toBeLessThanOrEqual(CAMPUS_MAX_HOPS);
        expect(stats.trueWalkPathM).toBeLessThanOrEqual(CAMPUS_MAX_WALK_DIST_M);
        expect(stats.allRoomsPhysicallyReachable).toBe(true);
        if (spacing === 2.4 && roomHeight === 3.6) {
          expect(elapsedMs).toBeLessThan(200);
        }
      },
    );

    it("sweeps all 7 shapes and spacing/height extremes across representative counts", () => {
      const allShapes: LayoutShape[] = [
        "single",
        "corridor",
        "loop",
        "hubSpoke",
        "grid",
        "rotunda",
        "spiral",
      ];
      const counts: LayoutGeneratorInputs[] = [
        { photoCount: 3, videosEnabled: false, videoCount: 0 },
        { photoCount: 25, videosEnabled: false, videoCount: 0 },
        { photoCount: 80, videosEnabled: true, videoCount: 5 },
        { photoCount: 200, videosEnabled: false, videoCount: 0 },
        { photoCount: 250, videosEnabled: false, videoCount: 0 },
        { photoCount: 500, videosEnabled: false, videoCount: 0 },
      ];

      let feasibleCount = 0;
      for (const shape of allShapes) {
        const prefs: ThemeLayoutPreferences = {
          ...defaultPrefs,
          preferredShapes: [shape],
        };
        for (const inputs of counts) {
          const { layout } = generateLayoutWithStats(inputs, prefs, `shape-${shape}-${inputs.photoCount}`, {
            benchPropId: "prop_bench",
          });
          assertLayoutInvariants(layout, prefs);
          feasibleCount += 1;
        }
      }

      // Extreme spacing x height combinations across smaller tiers + 500 photos (0 videos)
      for (const spacing of [1.5, 4.0]) {
        for (const roomHeight of [2.5, 12]) {
          const prefs: ThemeLayoutPreferences = {
            ...defaultPrefs,
            wallSpacingPerArtwork: spacing,
            roomHeight,
            preferredShapes: ["hubSpoke", "grid"],
          };
          for (const inputs of counts) {
            const expectInfeasible =
              inputs.photoCount === 500 && spacing === 4.0 && roomHeight === 2.5;
            if (expectInfeasible) {
              try {
                generateLayoutWithStats(inputs, prefs, `ext-${spacing}-${roomHeight}-${inputs.photoCount}`, {
                  benchPropId: "prop_bench",
                });
                expect.fail("Expected LAYOUT_INFEASIBLE for 500 photos at spacing=4.0, height=2.5");
              } catch (err) {
                expect(err).toBeInstanceOf(LayoutGenerationError);
                expect((err as LayoutGenerationError).code).toBe("LAYOUT_INFEASIBLE");
              }
            } else {
              const { layout } = generateLayoutWithStats(
                inputs,
                prefs,
                `ext-${spacing}-${roomHeight}-${inputs.photoCount}`,
                { benchPropId: "prop_bench" },
              );
              assertLayoutInvariants(layout, prefs);
              feasibleCount += 1;
            }
          }
        }
      }

      expect(feasibleCount).toBe(65);
    }, 30_000);
  });

  describe("SVG floor plan renderer (Condition 6)", () => {
    it("renders valid deterministic SVG containing rooms, walls, doors, slots, and spawns", () => {
      const { layout, stats } = generateLayoutWithStats(
        { photoCount: 25, videosEnabled: true, videoCount: 5 },
        defaultPrefs,
        2026255,
        { benchPropId: "prop_bench" },
      );
      const svg1 = layoutToSvg(layout, { stats });
      const svg2 = layoutToSvg(layout, { stats });
      expect(svg1).toBe(svg2);
      expect(svg1.startsWith("<svg ")).toBe(true);
      expect(svg1.endsWith("</svg>")).toBe(true);
      expect(svg1).toContain('id="rooms"');
      expect(svg1).toContain('id="walls"');
      expect(svg1).toContain('id="doors"');
      expect(svg1).toContain('id="slots"');
      expect(svg1).toContain('id="spawns"');
    });
  });

  describe("Phase 7 — Special Wall Locations (Welcome, Final Message, Guestbook)", () => {
    it("guarantees distinct non-overlapping welcome, final message, and guestbook slots across all museum tiers", () => {
      for (const photoCount of [0, 1, 3, 25, 80, 250, 500]) {
        const layout = generateLayout(
          { photoCount, videosEnabled: photoCount === 25, videoCount: photoCount === 25 ? 2 : 0 },
          defaultPrefs,
          `phase7-special-${photoCount}`,
          { benchPropId: "prop_bench" },
        );
        const lobby = layout.rooms.find((r) => r.kind === "lobby")!;
        const welcome = layout.slots.find((s) => s.special === "welcome");
        const finalMsg = layout.slots.find((s) => s.special === "message");
        const guestbook = layout.slots.find((s) => s.special === "guestbook");

        expect(welcome).toBeDefined();
        expect(finalMsg).toBeDefined();
        expect(guestbook).toBeDefined();
        expect(welcome!.roomId).toBe(lobby.id);
        expect(new Set([welcome!.id, finalMsg!.id, guestbook!.id]).size).toBe(3);
        // Final message wall is placed in a non-lobby room whenever the museum has multiple rooms
        if (layout.rooms.length > 1) {
          expect(finalMsg!.roomId).not.toBe(lobby.id);
        }
        // Final message wall is always emitted last in walking-tour order
        expect(layout.slots[layout.slots.length - 1]!.id).toBe(finalMsg!.id);
      }
    });
  });
});
