import type {
  MuseumCollider,
  MuseumLayout,
  MuseumRoom,
  MuseumSlot,
} from "@our-museum/shared";

type MuseumWall = MuseumLayout["walls"][number];
type MuseumDoor = MuseumLayout["doors"][number];
type PlacedProp = NonNullable<MuseumLayout["props"]>[number];
type SpawnPoint = MuseumLayout["spawnPoints"][number];
import { round3, snapGrid } from "./prng.js";
import {
  CORNER_CLEARANCE,
  GENERATOR_VERSION,
  MIN_SALON_ROOM_HEIGHT,
  PLAYER_CAPSULE_RADIUS,
  SALON_ROW_0_Y,
  SALON_ROW_1_Y,
  SALON_SLOT_HEIGHT,
  SLOT_DOOR_MARGIN,
  SLOT_VIEWING_CLEARANCE,
  WALL_THICKNESS,
  type DoorSpec,
  type LayoutGeneratorOptions,
  type NormalizedInputs,
  type RoomRectSpec,
  type SupportedLayoutShape,
  type ThemeLayoutPreferences,
} from "./types.js";

const EPS = 1e-4;
const SLOT_WALL_INSET = WALL_THICKNESS / 2 + 0.01; // 0.13m from wall centerline into room

interface WallSegmentInternal {
  id: string;
  axis: "horizontal" | "vertical";
  coord: number; // z for horizontal, x for vertical
  start: number; // min x or min z
  end: number; // max x or max z
  roomIds: string[];
  height: number;
  startTouchesDoor: boolean;
  endTouchesDoor: boolean;
}

type FaceSide = "south" | "west" | "north" | "east";

interface WallFaceCandidate {
  roomId: string;
  side: FaceSide;
  wallId: string;
  /** Position along the wall axis (x for north/south, z for east/west) */
  u: number;
  /** World X, Z at the interior wall face (offset by SLOT_WALL_INSET) */
  x: number;
  z: number;
  /** Inward-facing rotation in degrees: 0 (+Z), 90 (+X), 180 (-Z), 270 (-X) */
  rotationY: number;
  /** Inward unit normal (nx, nz) */
  nx: number;
  nz: number;
  /** Available usable width around u before hitting corners/doors/neighbors */
  maxSlotWidth: number;
  /** Whether this column supports 2 salon rows */
  salonRows: 1 | 2;
  /** True when this face is opposite the room's primary entrance door (good focal wall) */
  isFocalFace: boolean;
  /** Distance from center of its wall segment (smaller = more centered) */
  centerBias: number;
}

export interface GeometryBuildOutput {
  layout: MuseumLayout;
  /** Non-zero when wall space was insufficient to hold all required slots */
  missingImageSlots: number;
  missingVideoSlots: number;
  missingTextSlots: number;
}

function approxEq(a: number, b: number): boolean {
  return Math.abs(a - b) < EPS;
}

/**
 * Deduplicates shared walls across rooms and splits every wall segment around door openings.
 */
function buildWalls(rooms: RoomRectSpec[], doors: DoorSpec[]): WallSegmentInternal[] {
  // Group raw edges by (axis, coord)
  interface RawEdge {
    roomId: string;
    start: number;
    end: number;
    height: number;
  }

  const groups = new Map<string, { axis: "horizontal" | "vertical"; coord: number; edges: RawEdge[] }>();

  const addRaw = (
    axis: "horizontal" | "vertical",
    coord: number,
    start: number,
    end: number,
    roomId: string,
    height: number,
  ): void => {
    const c = round3(coord);
    const key = `${axis}:${c.toFixed(3)}`;
    let g = groups.get(key);
    if (!g) {
      g = { axis, coord: c, edges: [] };
      groups.set(key, g);
    }
    g.edges.push({ roomId, start: round3(Math.min(start, end)), end: round3(Math.max(start, end)), height });
  };

  for (const r of rooms) {
    addRaw("horizontal", r.z0, r.x0, r.x1, r.id, r.height);
    addRaw("horizontal", r.z1, r.x0, r.x1, r.id, r.height);
    addRaw("vertical", r.x0, r.z0, r.z1, r.id, r.height);
    addRaw("vertical", r.x1, r.z0, r.z1, r.id, r.height);
  }

  const segments: WallSegmentInternal[] = [];
  const sortedGroupKeys = [...groups.keys()].sort();

  for (const key of sortedGroupKeys) {
    const group = groups.get(key)!;
    const { axis, coord, edges } = group;

    // Collect all break points from room edge endpoints AND doors lying on this (axis, coord) line
    const breaks = new Set<number>();
    for (const e of edges) {
      breaks.add(e.start);
      breaks.add(e.end);
    }

    const lineDoors = doors.filter(
      (d) =>
        d.axis === axis &&
        approxEq(axis === "horizontal" ? d.z : d.x, coord),
    );
    const doorIntervals: Array<[number, number]> = [];
    for (const d of lineDoors) {
      const dc = axis === "horizontal" ? d.x : d.z;
      const d0 = round3(dc - d.width / 2);
      const d1 = round3(dc + d.width / 2);
      breaks.add(d0);
      breaks.add(d1);
      doorIntervals.push([d0, d1]);
    }

    const sortedBreaks = [...breaks].sort((a, b) => a - b);
    // Deduplicate near-identical breaks
    const pts: number[] = [];
    for (const p of sortedBreaks) {
      if (pts.length === 0 || p - pts[pts.length - 1]! > EPS) {
        pts.push(p);
      }
    }

    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (b - a < 0.05) continue;
      const mid = (a + b) / 2;

      // Skip if inside a door opening
      const inDoor = doorIntervals.some(([d0, d1]) => mid > d0 + EPS && mid < d1 - EPS);
      if (inDoor) continue;

      // Find all rooms whose edge covers [a, b]
      const covering = edges.filter((e) => e.start <= mid + EPS && e.end >= mid - EPS);
      if (covering.length === 0) continue;

      const roomIds = [...new Set(covering.map((c) => c.roomId))].sort().slice(0, 2);
      const height = Math.max(...covering.map((c) => c.height));
      const startTouchesDoor = doorIntervals.some(([, d1]) => approxEq(a, d1));
      const endTouchesDoor = doorIntervals.some(([d0]) => approxEq(b, d0));

      segments.push({
        id: `wall_${segments.length + 1}`,
        axis,
        coord,
        start: round3(a),
        end: round3(b),
        roomIds,
        height: round3(height),
        startTouchesDoor,
        endTouchesDoor,
      });
    }
  }

  return segments;
}

function toSchemaWalls(segments: WallSegmentInternal[]): MuseumWall[] {
  return segments.map((s) => ({
    id: s.id,
    roomIds: s.roomIds,
    start: s.axis === "horizontal" ? [s.start, s.coord] : [s.coord, s.start],
    end: s.axis === "horizontal" ? [s.end, s.coord] : [s.coord, s.end],
    level: 0,
    height: s.height,
    thickness: WALL_THICKNESS,
  }));
}

function toSchemaDoors(doors: DoorSpec[]): MuseumDoor[] {
  return doors.map((d) => ({
    id: d.id,
    roomIds: [d.roomA, d.roomB],
    position: [d.x, 0, d.z],
    // Vertical wall runs along Z; doorway passage is along X -> rotationY = 90 (matches museum.example.json)
    // Horizontal wall runs along X; doorway passage is along Z -> rotationY = 0
    rotationY: d.axis === "vertical" ? 90 : 0,
    width: d.width,
    height: d.height,
    style: d.style,
  }));
}

/**
 * Generates gapless wall colliders (extending non-door ends by WALL_THICKNESS/2 to seal corners),
 * doorway lintel colliders (above DOOR_HEIGHT), and room ceiling colliders for 3rd-person camera safety.
 */
function buildStructuralColliders(
  rooms: RoomRectSpec[],
  segments: WallSegmentInternal[],
  doors: DoorSpec[],
): MuseumCollider[] {
  const colliders: MuseumCollider[] = [];
  const halfT = WALL_THICKNESS / 2;

  for (const s of segments) {
    const extStart = s.startTouchesDoor ? s.start : s.start - halfT;
    const extEnd = s.endTouchesDoor ? s.end : s.end + halfT;
    const len = round3(extEnd - extStart);
    const mid = round3((extStart + extEnd) / 2);
    const cy = round3(s.height / 2);

    if (s.axis === "vertical") {
      colliders.push({
        id: `col_${s.id}`,
        type: "box",
        center: [s.coord, cy, mid],
        size: [WALL_THICKNESS, s.height, len],
        rotationY: 0,
      });
    } else {
      colliders.push({
        id: `col_${s.id}`,
        type: "box",
        center: [mid, cy, s.coord],
        size: [WALL_THICKNESS, s.height, len],
        rotationY: 90,
      });
    }
  }

  // Doorway lintel colliders (so 3rd-person spring-arm cannot poke above doorways)
  const roomHeightMap = new Map(rooms.map((r) => [r.id, r.height]));
  for (const d of doors) {
    const rh = Math.max(roomHeightMap.get(d.roomA) ?? 3.6, roomHeightMap.get(d.roomB) ?? 3.6);
    const lintelH = round3(rh - d.height);
    if (lintelH <= 0.08) continue;
    const cy = round3(d.height + lintelH / 2);
    colliders.push({
      id: `col_lintel_${d.id}`,
      type: "box",
      center: [d.x, cy, d.z],
      size: [WALL_THICKNESS, lintelH, d.width],
      rotationY: d.axis === "vertical" ? 0 : 90,
    });
  }

  // Room ceiling slabs (above roomHeight, prevents 3rd-person camera clipping through ceiling)
  const ceilThick = 0.24;
  for (const r of rooms) {
    const w = round3(r.x1 - r.x0);
    const d = round3(r.z1 - r.z0);
    colliders.push({
      id: `col_ceil_${r.id}`,
      type: "box",
      center: [round3((r.x0 + r.x1) / 2), round3(r.height + ceilThick / 2), round3((r.z0 + r.z1) / 2)],
      size: [w, ceilThick, d],
      rotationY: 0,
    });
  }

  return colliders;
}

/**
 * Subtract a list of blocked intervals from [lo, hi].
 */
function subtractIntervals(
  lo: number,
  hi: number,
  blocked: Array<[number, number]>,
): Array<[number, number]> {
  let intervals: Array<[number, number]> = [[lo, hi]];
  for (const [b0, b1] of blocked) {
    const next: Array<[number, number]> = [];
    for (const [a, b] of intervals) {
      if (b1 <= a + EPS || b0 >= b - EPS) {
        next.push([a, b]);
      } else {
        if (b0 > a + EPS) next.push([a, b0]);
        if (b1 < b - EPS) next.push([b1, b]);
      }
    }
    intervals = next;
  }
  return intervals.filter(([a, b]) => b - a > EPS);
}

/**
 * Finds the wall segment that owns (axis, coord, u) for the given roomId.
 */
function findOwningWallSegment(
  segments: WallSegmentInternal[],
  roomId: string,
  axis: "horizontal" | "vertical",
  coord: number,
  u: number,
): WallSegmentInternal | null {
  for (const s of segments) {
    if (
      s.axis === axis &&
      approxEq(s.coord, coord) &&
      s.roomIds.includes(roomId) &&
      u >= s.start - EPS &&
      u <= s.end + EPS
    ) {
      return s;
    }
  }
  return null;
}

/**
 * Generates candidate slot columns along all 4 interior faces of a room in clockwise order,
 * respecting CORNER_CLEARANCE (0.8m) and SLOT_DOOR_MARGIN (0.4m from door edges).
 */
function buildRoomWallCandidates(
  room: RoomRectSpec,
  doors: DoorSpec[],
  segments: WallSegmentInternal[],
  spacing: number,
  minSlotWidth: number,
  focalSide: FaceSide,
  allowSalon: boolean,
): WallFaceCandidate[] {
  const roomDoors = doors.filter((d) => d.roomA === room.id || d.roomB === room.id);

  // Clockwise wall order starting with focal wall first for natural walking tour progression
  const clockwise: FaceSide[] = ["west", "north", "east", "south"];
  const startIdx = clockwise.indexOf(focalSide);
  const orderedSides: FaceSide[] = [
    ...clockwise.slice(startIdx),
    ...clockwise.slice(0, startIdx),
  ];

  const out: WallFaceCandidate[] = [];

  for (const side of orderedSides) {
    const isHoriz = side === "north" || side === "south";
    const axis: "horizontal" | "vertical" = isHoriz ? "horizontal" : "vertical";
    const coord =
      side === "south"
        ? room.z0
        : side === "north"
          ? room.z1
          : side === "west"
            ? room.x0
            : room.x1;
    const spanLo = isHoriz ? room.x0 : room.z0;
    const spanHi = isHoriz ? room.x1 : room.z1;

    const rotationY =
      side === "south" ? 0 : side === "west" ? 90 : side === "north" ? 180 : 270;
    const nx = side === "west" ? 1 : side === "east" ? -1 : 0;
    const nz = side === "south" ? 1 : side === "north" ? -1 : 0;

    // Doors touching this room along this exact edge
    const blocked: Array<[number, number]> = [];
    for (const d of roomDoors) {
      if (d.axis !== axis) continue;
      const dCoord = isHoriz ? d.z : d.x;
      if (!approxEq(dCoord, coord)) continue;
      const dc = isHoriz ? d.x : d.z;
      const halfBlock = d.width / 2 + SLOT_DOOR_MARGIN;
      blocked.push([dc - halfBlock, dc + halfBlock]);
    }

    const usableLo = spanLo + CORNER_CLEARANCE;
    const usableHi = spanHi - CORNER_CLEARANCE;
    if (usableHi - usableLo < minSlotWidth - EPS) continue;

    const intervals = subtractIntervals(usableLo, usableHi, blocked);
    // Walk intervals in clockwise direction along the wall face
    const reverseTraversal = side === "east" || side === "south";
    const orderedIntervals = reverseTraversal ? [...intervals].reverse() : intervals;

    const pitch = Math.max(spacing, minSlotWidth + 0.25);

    for (const [a, b] of orderedIntervals) {
      const intervalLen = b - a;
      if (intervalLen < minSlotWidth - EPS) continue;
      const avail = intervalLen - minSlotWidth;
      const count = 1 + Math.floor((avail + EPS) / pitch);
      const span = (count - 1) * pitch;
      const firstCenter = (a + b - span) / 2;
      const wallMid = (spanLo + spanHi) / 2;

      const positions: number[] = [];
      for (let i = 0; i < count; i += 1) {
        positions.push(round3(firstCenter + i * pitch));
      }
      if (reverseTraversal) positions.reverse();

      const maxPerCol = round3(
        Math.min(
          intervalLen / count - 0.15,
          pitch - 0.2,
          b - a,
        ),
      );

      for (const u of positions) {
        // Ensure full slot width stays inside [a, b]
        const distToEdge = Math.min(u - a, b - u);
        const safeWidth = round3(Math.min(maxPerCol, distToEdge * 2));
        if (safeWidth < 0.7) continue;

        const wall = findOwningWallSegment(segments, room.id, axis, coord, u);
        if (!wall) continue;

        const x = isHoriz ? u : round3(coord + nx * SLOT_WALL_INSET);
        const z = isHoriz ? round3(coord + nz * SLOT_WALL_INSET) : u;

        out.push({
          roomId: room.id,
          side,
          wallId: wall.id,
          u,
          x,
          z,
          rotationY,
          nx,
          nz,
          maxSlotWidth: safeWidth,
          salonRows: allowSalon && room.salonRows === 2 ? 2 : 1,
          isFocalFace: side === focalSide,
          centerBias: Math.abs(u - wallMid),
        });
      }
    }
  }

  return out;
}

/**
 * Determines the focal wall face opposite the room's primary entrance door.
 */
function findFocalSide(room: RoomRectSpec, doors: DoorSpec[]): FaceSide {
  const roomDoors = doors.filter((d) => d.roomA === room.id || d.roomB === room.id);
  if (roomDoors.length === 0) return "north";
  const entry = roomDoors[0]!;
  if (entry.axis === "horizontal") {
    return approxEq(entry.z, room.z0) ? "north" : "south";
  }
  return approxEq(entry.x, room.x0) ? "east" : "west";
}

function pickBestCandidateIndex(
  candidates: WallFaceCandidate[],
  used: Set<number>,
  minWidth: number,
  preferFocal = true,
): number {
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 0; i < candidates.length; i += 1) {
    if (used.has(i)) continue;
    const c = candidates[i]!;
    if (c.maxSlotWidth + EPS < minWidth) continue;
    const focalPenalty = preferFocal && !c.isFocalFace ? 100 : 0;
    const score = focalPenalty + c.centerBias;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function selectEvenlyIndices(available: number[], count: number): number[] {
  if (count <= 0) return [];
  if (count >= available.length) return [...available];
  const out: number[] = [];
  const step = available.length / count;
  for (let i = 0; i < count; i += 1) {
    const idx = Math.min(available.length - 1, Math.floor(i * step + step * 0.5));
    out.push(available[idx]!);
  }
  // Ensure strict uniqueness if floor collided
  const uniq = [...new Set(out)];
  for (const idx of available) {
    if (uniq.length >= count) break;
    if (!uniq.includes(idx)) uniq.push(idx);
  }
  uniq.sort((a, b) => a - b);
  return uniq.slice(0, count);
}

/**
 * Computes safe vertical geometry for single-row image, text, and video slots across all roomHeights (2.5m..12m).
 */
function computeSlotVerticals(roomHeight: number): {
  imageY: number;
  imageH: number;
  mainHallY: number;
  mainHallH: number;
  textY: number;
  textH: number;
  videoY: number;
  videoH: number;
  cinemaScreenY: number;
  cinemaScreenW: number;
  cinemaScreenH: number;
} {
  const ceilMargin = 0.35;
  const floorMargin = 0.55;

  const imageH = round3(Math.min(1.4, Math.max(0.8, roomHeight - floorMargin - ceilMargin - 0.25)));
  const imageY = round3(Math.min(1.5, roomHeight - ceilMargin - imageH / 2));

  const mainHallH = round3(Math.min(1.6, Math.max(0.9, roomHeight - floorMargin - ceilMargin - 0.15)));
  const mainHallY = round3(Math.min(1.5, roomHeight - ceilMargin - mainHallH / 2));

  const textH = round3(Math.min(0.9, Math.max(0.6, roomHeight - 1.5)));
  const textY = round3(Math.min(1.9, roomHeight - ceilMargin - textH / 2));

  const videoH = round3(Math.min(1.12, Math.max(0.72, roomHeight - floorMargin - ceilMargin - 0.25)));
  const videoY = round3(Math.min(1.55, roomHeight - ceilMargin - videoH / 2));

  const cinemaScreenH = round3(Math.min(1.8, Math.max(1.05, roomHeight - floorMargin - ceilMargin - 0.15)));
  const cinemaScreenW = round3((cinemaScreenH * 16) / 9);
  const cinemaScreenY = round3(Math.min(1.55, roomHeight - ceilMargin - cinemaScreenH / 2));

  return {
    imageY,
    imageH,
    mainHallY,
    mainHallH,
    textY,
    textH,
    videoY,
    videoH,
    cinemaScreenY,
    cinemaScreenW,
    cinemaScreenH,
  };
}

function buildSpawns(lobby: RoomRectSpec, doors: DoorSpec[]): SpawnPoint[] {
  const cx = (lobby.x0 + lobby.x1) / 2;
  const cz = (lobby.z0 + lobby.z1) / 2;

  // Determine facing direction toward the primary door out of lobby (or North if none)
  const lobbyDoors = doors.filter((d) => d.roomA === lobby.id || d.roomB === lobby.id);
  let targetX = cx;
  let targetZ = lobby.z1;
  if (lobbyDoors.length > 0) {
    targetX = lobbyDoors[0]!.x;
    targetZ = lobbyDoors[0]!.z;
  }

  const dx = targetX - cx;
  const dz = targetZ - cz;
  let rotationY = 0;
  if (Math.abs(dx) > Math.abs(dz)) {
    rotationY = dx >= 0 ? 90 : 270;
  } else {
    rotationY = dz >= 0 ? 0 : 180;
  }

  // Place host and guest side-by-side >= 1.2m apart and >= 1.2m from all walls
  const maxOffsetX = Math.max(0.6, Math.min(0.9, (lobby.x1 - lobby.x0) / 2 - 1.25));
  const maxOffsetZ = Math.max(0.6, Math.min(0.9, (lobby.z1 - lobby.z0) / 2 - 1.25));

  // Offset slightly away from the exit door so players spawn with clear view into the museum
  let baseX = cx;
  let baseZ = cz;
  if (rotationY === 0) baseZ = Math.max(lobby.z0 + 1.35, cz - 0.4);
  else if (rotationY === 180) baseZ = Math.min(lobby.z1 - 1.35, cz + 0.4);
  else if (rotationY === 90) baseX = Math.max(lobby.x0 + 1.35, cx - 0.4);
  else baseX = Math.min(lobby.x1 - 1.35, cx + 0.4);

  const perpAlongX = rotationY === 0 || rotationY === 180;
  const hostPos: [number, number, number] = perpAlongX
    ? [round3(baseX - maxOffsetX), 0, round3(baseZ)]
    : [round3(baseX), 0, round3(baseZ - maxOffsetZ)];
  const guestPos: [number, number, number] = perpAlongX
    ? [round3(baseX + maxOffsetX), 0, round3(baseZ)]
    : [round3(baseX), 0, round3(baseZ + maxOffsetZ)];

  return [
    { id: "spawn_host", role: "host", position: hostPos, rotationY },
    { id: "spawn_guest", role: "guest", position: guestPos, rotationY },
  ];
}

/**
 * Optionally places benches in nooks (and large hall/cinema rooms) ONLY when options.benchPropId is supplied.
 * Strictly verifies clearance against all walls, doors, spawns, and every slot's 1.5m viewing space.
 */
function buildOptionalBenches(
  rooms: RoomRectSpec[],
  doors: DoorSpec[],
  slots: MuseumSlot[],
  spawns: SpawnPoint[],
  benchPropId?: string,
): { props: PlacedProp[]; colliders: MuseumCollider[] } {
  if (!benchPropId) {
    return { props: [], colliders: [] };
  }

  const props: PlacedProp[] = [];
  const colliders: MuseumCollider[] = [];
  const benchW = 1.6;
  const benchH = 0.56;
  const benchD = 0.64;
  const pad = PLAYER_CAPSULE_RADIUS + 0.22;

  const benchRooms = rooms.filter(
    (r) =>
      r.kind === "nook" ||
      r.kind === "cinema" ||
      (r.kind === "hall" && r.x1 - r.x0 >= 8.0 && r.z1 - r.z0 >= 6.8),
  );

  for (const room of benchRooms) {
    const rw = room.x1 - room.x0;
    const rd = room.z1 - room.z0;
    const orientX = rw >= rd;
    const bxSize = orientX ? benchW : benchD;
    const bzSize = orientX ? benchD : benchW;
    const rotY = orientX ? 0 : 90;

    // Need enough room around center so capsule can walk around AND not invade 1.5m slot viewing strips
    const minNeededX = bxSize + 2 * (SLOT_VIEWING_CLEARANCE + pad);
    const minNeededZ = bzSize + 2 * (SLOT_VIEWING_CLEARANCE + pad);
    if (rw < minNeededX - EPS && rd < minNeededZ - EPS) {
      // Still try if room only has slots on some sides: check exact candidate center
    }

    const cx = round3((room.x0 + room.x1) / 2);
    const cz = round3((room.z0 + room.z1) / 2);

    const minX = cx - bxSize / 2 - pad;
    const maxX = cx + bxSize / 2 + pad;
    const minZ = cz - bzSize / 2 - pad;
    const maxZ = cz + bzSize / 2 + pad;

    // Must stay well inside room walls
    if (
      minX < room.x0 + WALL_THICKNESS / 2 + 0.4 ||
      maxX > room.x1 - WALL_THICKNESS / 2 - 0.4 ||
      minZ < room.z0 + WALL_THICKNESS / 2 + 0.4 ||
      maxZ > room.z1 - WALL_THICKNESS / 2 - 0.4
    ) {
      continue;
    }

    // Must stay clear of all doors into this room
    const roomDoors = doors.filter((d) => d.roomA === room.id || d.roomB === room.id);
    const blocksDoor = roomDoors.some((d) => {
      const dx = Math.max(minX - d.x, 0, d.x - maxX);
      const dz = Math.max(minZ - d.z, 0, d.z - maxZ);
      return Math.hypot(dx, dz) < 1.35;
    });
    if (blocksDoor) continue;

    // Must stay clear of all spawn points
    const blocksSpawn = spawns.some((sp) => {
      const dx = Math.max(minX - sp.position[0], 0, sp.position[0] - maxX);
      const dz = Math.max(minZ - sp.position[2], 0, sp.position[2] - maxZ);
      return Math.hypot(dx, dz) < 0.9;
    });
    if (blocksSpawn) continue;

    // Must NOT block any slot's 1.5m viewing space in this room
    const roomSlots = slots.filter((s) => s.roomId === room.id);
    const blocksSlotView = roomSlots.some((s) => {
      const rad = (s.rotationY * Math.PI) / 180;
      const nx = Math.sin(rad);
      const nz = Math.cos(rad);
      // Sample points along viewing corridor from 0.4m to 1.6m in front of the slot
      for (const dist of [0.5, 1.0, SLOT_VIEWING_CLEARANCE]) {
        const vx = s.position[0] + nx * dist;
        const vz = s.position[2] + nz * dist;
        if (vx >= minX && vx <= maxX && vz >= minZ && vz <= maxZ) {
          return true;
        }
      }
      return false;
    });
    if (blocksSlotView) continue;

    const idx = props.length + 1;
    props.push({
      id: `prop_bench_${idx}`,
      propId: benchPropId,
      position: [cx, 0, cz],
      rotationY: rotY,
      scale: 1,
    });
    colliders.push({
      id: `col_prop_bench_${idx}`,
      type: "box",
      center: [cx, round3(benchH / 2), cz],
      size: [benchW, benchH, benchD],
      rotationY: rotY,
    });
  }

  return { props, colliders };
}

export function buildLayoutGeometry(
  rooms: RoomRectSpec[],
  doors: DoorSpec[],
  norm: NormalizedInputs,
  prefs: ThemeLayoutPreferences,
  shape: SupportedLayoutShape,
  seed: number | string,
  options?: LayoutGeneratorOptions,
): GeometryBuildOutput {
  const segments = buildWalls(rooms, doors);
  const schemaWalls = toSchemaWalls(segments);
  const schemaDoors = toSchemaDoors(doors);
  const structuralColliders = buildStructuralColliders(rooms, segments, doors);

  const verts = computeSlotVerticals(prefs.roomHeight);
  const canSalon = prefs.roomHeight >= MIN_SALON_ROOM_HEIGHT;
  const spacing = prefs.wallSpacingPerArtwork;
  const imageSlotW = round3(Math.min(1.6, Math.max(0.95, spacing * 0.6)));
  const salonSlotW = round3(Math.min(1.35, Math.max(0.9, spacing * 0.56)));
  const textSlotW = round3(Math.min(1.5, Math.max(0.95, spacing * 0.58)));
  const videoSpacing = Math.max(2.4, spacing);
  const videoSlotW = round3(Math.min(2.0, Math.max(1.5, videoSpacing * 0.7)));
  const videoSlotH = round3(Math.min(verts.videoH, (videoSlotW * 9) / 16));
  const actualVideoW = round3((videoSlotH * 16) / 9);

  // Sort rooms into walking-tour order: lobby -> hall -> galleries (path order) -> cinema -> nooks
  const sortedRooms = [...rooms].sort((a, b) => a.tourOrder - b.tourOrder);
  const lobby = sortedRooms.find((r) => r.kind === "lobby")!;
  const hall = sortedRooms.find((r) => r.kind === "hall");
  const galleries = sortedRooms.filter((r) => r.kind === "gallery");
  const cinemas = sortedRooms.filter((r) => r.kind === "cinema");
  const nooks = sortedRooms.filter((r) => r.kind === "nook");

  // Precompute wall candidates per room
  const roomCandidates = new Map<string, WallFaceCandidate[]>();
  const roomUsed = new Map<string, Set<number>>();

  for (const room of sortedRooms) {
    const focalSide = findFocalSide(room, doors);
    const isCinema = room.kind === "cinema";
    const cands = buildRoomWallCandidates(
      room,
      doors,
      segments,
      isCinema ? videoSpacing : spacing,
      isCinema ? actualVideoW : Math.min(imageSlotW, textSlotW),
      focalSide,
      canSalon && room.salonRows === 2 && (room.kind === "hall" || room.kind === "gallery"),
    );
    roomCandidates.set(room.id, cands);
    roomUsed.set(room.id, new Set<number>());
  }

  // Helper to claim a candidate column in a room
  const claimColumn = (roomId: string, minWidth: number, preferFocal = true): WallFaceCandidate | null => {
    const cands = roomCandidates.get(roomId) ?? [];
    const used = roomUsed.get(roomId)!;
    const idx = pickBestCandidateIndex(cands, used, minWidth, preferFocal);
    if (idx < 0) return null;
    used.add(idx);
    return cands[idx]!;
  };

  // --- Reserve special slots FIRST so they always get prime focal wall placements ---

  // 1. Welcome text slot (in Lobby)
  const welcomeCand = claimColumn(lobby.id, textSlotW, true) ?? claimColumn(lobby.id, 0.7, false);

  // 2. Main Hall featured image slot (in Main Hall, or in merged cozy Lobby)
  const mainHallRoom = hall ?? lobby;
  const mainHallCand =
    claimColumn(mainHallRoom.id, Math.min(2.0, imageSlotW + 0.3), true) ??
    claimColumn(mainHallRoom.id, 0.7, false);

  // 3. Cinema Screen special slot (first Cinema room, if videos enabled)
  let cinemaScreenCand: WallFaceCandidate | null = null;
  if (norm.requiredVideoSlots > 0 && cinemas.length > 0) {
    const firstCinema = cinemas[0]!;
    // Try to fit the wide cinemaScreen on its focal wall
    const cinemaFocal = findFocalSide(firstCinema, doors);
    const wideCands = buildRoomWallCandidates(
      firstCinema,
      doors,
      segments,
      Math.max(verts.cinemaScreenW + 0.3, videoSpacing),
      Math.min(verts.cinemaScreenW, 2.2),
      cinemaFocal,
      false,
    );
    const screenTarget = wideCands.find((c) => c.isFocalFace) ?? wideCands[0];
    if (screenTarget) {
      cinemaScreenCand = screenTarget;
      // Block any standard cinema candidates on the same wall face within half-width of the screen
      const standardCands = roomCandidates.get(firstCinema.id) ?? [];
      const used = roomUsed.get(firstCinema.id)!;
      const halfSpan = verts.cinemaScreenW / 2 + actualVideoW / 2 + 0.2;
      standardCands.forEach((sc, idx) => {
        if (sc.side === screenTarget.side && Math.abs(sc.u - screenTarget.u) < halfSpan) {
          used.add(idx);
        }
      });
    } else {
      cinemaScreenCand = claimColumn(firstCinema.id, actualVideoW, true);
    }
  }

  // 4. Guestbook text slot (in first/last nook, fallback to hall/lobby)
  const guestbookHost = nooks[0] ?? lobby;
  const guestbookCand =
    claimColumn(guestbookHost.id, textSlotW, true) ??
    claimColumn(lobby.id, 0.7, false);

  // 5. Final Message Wall text slot (in final nook, fallback to last gallery / lobby)
  const messageHost = nooks[nooks.length - 1] ?? galleries[galleries.length - 1] ?? lobby;
  const messageCand =
    claimColumn(messageHost.id, textSlotW, true) ??
    claimColumn(messageHost.id, 0.7, false) ??
    claimColumn(lobby.id, 0.7, false);

  // --- Distribute remaining regular Image & Text slots proportionally across Hall + Galleries (+ Lobby/Nooks if cozy/overflow) ---
  const remainingImages = Math.max(0, norm.requiredImageSlots - (mainHallCand ? 1 : 0));
  let remainingTexts = norm.textWallCount;

  // Pool of rooms eligible for regular art/text displays, in walking-tour order
  const exhibitRooms: RoomRectSpec[] = [];
  if (lobby.mergedMainHall) {
    exhibitRooms.push(lobby);
  }
  if (hall) exhibitRooms.push(hall);
  exhibitRooms.push(...galleries);
  // Nooks and lobby can absorb extra text walls (or cozy images) cleanly
  const textOverflowRooms: RoomRectSpec[] = [...nooks, ...(lobby.mergedMainHall ? [] : [lobby])];

  // Track which columns per room are assigned to "text" vs "image"
  const roomSlotAssignments = new Map<string, Map<number, "text" | "image">>();
  for (const r of sortedRooms) {
    roomSlotAssignments.set(r.id, new Map());
  }

  // Step 1: Allocate regular textWallCount columns spread evenly across exhibit rooms + nooks
  const allTextEligible: Array<{ roomId: string; colIdx: number }> = [];
  for (const r of [...exhibitRooms, ...textOverflowRooms]) {
    const cands = roomCandidates.get(r.id) ?? [];
    const used = roomUsed.get(r.id)!;
    for (let i = 0; i < cands.length; i += 1) {
      if (!used.has(i)) allTextEligible.push({ roomId: r.id, colIdx: i });
    }
  }

  // Reserve enough column capacity for images first: prefer assigning text slots to single-row rooms (nooks/lobby) first, then exhibit rooms
  const singleRowTextPool: Array<{ roomId: string; colIdx: number }> = [];
  const multiRowTextPool: Array<{ roomId: string; colIdx: number }> = [];
  for (const entry of allTextEligible) {
    const c = roomCandidates.get(entry.roomId)![entry.colIdx]!;
    if (c.salonRows === 1) singleRowTextPool.push(entry);
    else multiRowTextPool.push(entry);
  }

  // Calculate total image capacity if we don't steal salon columns unnecessarily
  const totalImageCapacityRaw = (): number => {
    let cap = 0;
    for (const r of [...exhibitRooms, ...textOverflowRooms]) {
      const cands = roomCandidates.get(r.id) ?? [];
      const used = roomUsed.get(r.id)!;
      const assigned = roomSlotAssignments.get(r.id)!;
      for (let i = 0; i < cands.length; i += 1) {
        if (used.has(i) || assigned.has(i)) continue;
        cap += cands[i]!.salonRows;
      }
    }
    return cap;
  };

  // Pick text wall positions spread across rooms in tour order
  const textPool =
    totalImageCapacityRaw() - remainingTexts * 2 >= remainingImages
      ? allTextEligible
      : [...singleRowTextPool, ...multiRowTextPool];

  const chosenTextIndices = selectEvenlyIndices(
    textPool.map((_, i) => i),
    Math.min(remainingTexts, textPool.length),
  );
  for (const pick of chosenTextIndices) {
    const entry = textPool[pick]!;
    roomSlotAssignments.get(entry.roomId)!.set(entry.colIdx, "text");
    remainingTexts -= 1;
  }

  // Step 2: Allocate remaining image slots proportionally across exhibit rooms (then nooks/lobby if cozy or overflow)
  const imageRoomPool = [...exhibitRooms, ...textOverflowRooms];
  const freeColsByRoom = new Map<string, number[]>();

  for (const r of imageRoomPool) {
    const cands = roomCandidates.get(r.id) ?? [];
    const used = roomUsed.get(r.id)!;
    const assigned = roomSlotAssignments.get(r.id)!;
    const free: number[] = [];
    for (let i = 0; i < cands.length; i += 1) {
      if (!used.has(i) && !assigned.has(i)) {
        free.push(i);
      }
    }
    freeColsByRoom.set(r.id, free);
  }

  // Prefer filling exhibit rooms (Hall + Galleries) evenly before touching nooks/lobby
  const exhibitFreeImageSlots = exhibitRooms.reduce((sum, r) => {
    const cands = roomCandidates.get(r.id) ?? [];
    const free = freeColsByRoom.get(r.id) ?? [];
    return sum + free.reduce((s, idx) => s + cands[idx]!.salonRows, 0);
  }, 0);

  const activeImageRooms =
    exhibitFreeImageSlots >= remainingImages ? exhibitRooms : imageRoomPool;

  // Compute per-room target image count proportionally to room free image capacity
  const roomImageTargets = new Map<string, number>();
  const activeTotalCap = activeImageRooms.reduce((sum, r) => {
    const cands = roomCandidates.get(r.id) ?? [];
    const free = freeColsByRoom.get(r.id) ?? [];
    return sum + free.reduce((s, idx) => s + cands[idx]!.salonRows, 0);
  }, 0);

  let allocatedImages = 0;
  for (const r of activeImageRooms) {
    const cands = roomCandidates.get(r.id) ?? [];
    const free = freeColsByRoom.get(r.id) ?? [];
    const cap = free.reduce((s, idx) => s + cands[idx]!.salonRows, 0);
    const share =
      activeTotalCap > 0
        ? Math.min(cap, Math.floor((remainingImages * cap) / activeTotalCap))
        : 0;
    roomImageTargets.set(r.id, share);
    allocatedImages += share;
  }

  // Distribute integer rounding remainder across rooms with spare capacity
  for (const r of activeImageRooms) {
    if (allocatedImages >= remainingImages) break;
    const cands = roomCandidates.get(r.id) ?? [];
    const free = freeColsByRoom.get(r.id) ?? [];
    const cap = free.reduce((s, idx) => s + cands[idx]!.salonRows, 0);
    const cur = roomImageTargets.get(r.id) ?? 0;
    const add = Math.min(cap - cur, remainingImages - allocatedImages);
    if (add > 0) {
      roomImageTargets.set(r.id, cur + add);
      allocatedImages += add;
    }
  }

  // Expand selected columns in each room to exact slot count (1 or 2 rows per column)
  const roomImageColumnRows = new Map<string, Map<number, 1 | 2>>();
  let placedExtraImages = 0;
  for (const r of activeImageRooms) {
    const target = roomImageTargets.get(r.id) ?? 0;
    const cands = roomCandidates.get(r.id) ?? [];
    const free = freeColsByRoom.get(r.id) ?? [];
    const colRows = new Map<number, 1 | 2>();
    roomImageColumnRows.set(r.id, colRows);

    if (target <= 0 || free.length === 0) continue;
    if (target <= free.length) {
      // Single row across evenly selected columns
      const picked = selectEvenlyIndices(free, target);
      for (const idx of picked) {
        colRows.set(idx, 1);
        placedExtraImages += 1;
      }
    } else {
      // Fill row 0 on all free columns, then add row 1 on salon-capable columns until target reached
      for (const idx of free) {
        colRows.set(idx, 1);
        placedExtraImages += 1;
      }
      let extraNeeded = target - free.length;
      const salonCols = free.filter((idx) => cands[idx]!.salonRows === 2);
      const secondRowPicked = selectEvenlyIndices(salonCols, Math.min(extraNeeded, salonCols.length));
      for (const idx of secondRowPicked) {
        colRows.set(idx, 2);
        placedExtraImages += 1;
        extraNeeded -= 1;
      }
    }
  }

  const missingImageSlots = Math.max(0, norm.requiredImageSlots - (mainHallCand ? 1 : 0) - placedExtraImages);
  const missingTextSlots = Math.max(
    0,
    remainingTexts +
      (welcomeCand ? 0 : 1) +
      (guestbookCand ? 0 : 1) +
      (messageCand ? 0 : 1),
  );

  // --- Distribute Video slots strictly inside Cinema rooms ---
  const remainingVideos = Math.max(0, norm.requiredVideoSlots - (cinemaScreenCand ? 1 : 0));
  const cinemaPickedCols = new Map<string, number[]>();
  const totalCinemaCap = cinemas.reduce((sum, c) => {
    const cands = roomCandidates.get(c.id) ?? [];
    const used = roomUsed.get(c.id)!;
    return sum + cands.filter((_, idx) => !used.has(idx)).length;
  }, 0);

  let placedVideos = 0;
  for (const cinema of cinemas) {
    const cands = roomCandidates.get(cinema.id) ?? [];
    const used = roomUsed.get(cinema.id)!;
    const free: number[] = [];
    for (let i = 0; i < cands.length; i += 1) {
      if (!used.has(i)) free.push(i);
    }
    const share =
      totalCinemaCap > 0
        ? Math.min(free.length, Math.ceil((remainingVideos * free.length) / totalCinemaCap))
        : 0;
    const take = Math.min(share, remainingVideos - placedVideos);
    const picked = selectEvenlyIndices(free, take);
    cinemaPickedCols.set(cinema.id, picked);
    placedVideos += picked.length;
  }
  // Top up any rounding gap
  for (const cinema of cinemas) {
    if (placedVideos >= remainingVideos) break;
    const cands = roomCandidates.get(cinema.id) ?? [];
    const used = roomUsed.get(cinema.id)!;
    const already = new Set(cinemaPickedCols.get(cinema.id) ?? []);
    for (let i = 0; i < cands.length && placedVideos < remainingVideos; i += 1) {
      if (!used.has(i) && !already.has(i)) {
        already.add(i);
        placedVideos += 1;
      }
    }
    cinemaPickedCols.set(cinema.id, [...already].sort((a, b) => a - b));
  }
  const missingVideoSlots = Math.max(
    0,
    norm.requiredVideoSlots - (cinemaScreenCand ? 1 : 0) - placedVideos,
  );

  // --- Emit layout.slots in strict WALKING-TOUR ORDER (Condition 4) ---
  // Order: lobby -> main hall -> galleries (path order) -> cinema -> nooks -> final message wall
  const slots: MuseumSlot[] = [];
  let imageSeq = 0;
  let videoSeq = 0;
  let textSeq = 0;

  const emitRoomRegularSlots = (room: RoomRectSpec): void => {
    const cands = roomCandidates.get(room.id) ?? [];
    const textAssign = roomSlotAssignments.get(room.id)!;
    const imgRows = roomImageColumnRows.get(room.id);

    for (let i = 0; i < cands.length; i += 1) {
      const c = cands[i]!;
      if (textAssign.get(i) === "text") {
        textSeq += 1;
        slots.push({
          id: `slot_text_${textSeq}`,
          roomId: room.id,
          wallId: c.wallId,
          kind: "text",
          position: [c.x, verts.textY, c.z],
          rotationY: c.rotationY,
          maxWidth: round3(Math.min(textSlotW, c.maxSlotWidth)),
          maxHeight: verts.textH,
        });
      } else if (imgRows && imgRows.has(i)) {
        const rows = imgRows.get(i)!;
        if (rows === 2 && canSalon) {
          const sw = round3(Math.min(salonSlotW, c.maxSlotWidth));
          imageSeq += 1;
          slots.push({
            id: `slot_img_${imageSeq}`,
            roomId: room.id,
            wallId: c.wallId,
            kind: "image",
            position: [c.x, SALON_ROW_0_Y, c.z],
            rotationY: c.rotationY,
            maxWidth: sw,
            maxHeight: SALON_SLOT_HEIGHT,
            row: 0,
          });
          imageSeq += 1;
          slots.push({
            id: `slot_img_${imageSeq}`,
            roomId: room.id,
            wallId: c.wallId,
            kind: "image",
            position: [c.x, SALON_ROW_1_Y, c.z],
            rotationY: c.rotationY,
            maxWidth: sw,
            maxHeight: SALON_SLOT_HEIGHT,
            row: 1,
          });
        } else {
          imageSeq += 1;
          slots.push({
            id: `slot_img_${imageSeq}`,
            roomId: room.id,
            wallId: c.wallId,
            kind: "image",
            position: [c.x, verts.imageY, c.z],
            rotationY: c.rotationY,
            maxWidth: round3(Math.min(imageSlotW, c.maxSlotWidth)),
            maxHeight: verts.imageH,
            row: 0,
          });
        }
      }
    }
  };

  // 1. Lobby
  if (welcomeCand) {
    slots.push({
      id: "slot_welcome",
      roomId: welcomeCand.roomId,
      wallId: welcomeCand.wallId,
      kind: "text",
      position: [welcomeCand.x, verts.textY, welcomeCand.z],
      rotationY: welcomeCand.rotationY,
      maxWidth: round3(Math.min(textSlotW, welcomeCand.maxSlotWidth)),
      maxHeight: verts.textH,
      special: "welcome",
    });
  }
  if (lobby.mergedMainHall && mainHallCand) {
    slots.push({
      id: "slot_main_hall",
      roomId: mainHallCand.roomId,
      wallId: mainHallCand.wallId,
      kind: "image",
      position: [mainHallCand.x, verts.mainHallY, mainHallCand.z],
      rotationY: mainHallCand.rotationY,
      maxWidth: round3(Math.min(2.0, mainHallCand.maxSlotWidth)),
      maxHeight: verts.mainHallH,
      row: 0,
      special: "mainHall",
    });
  }
  emitRoomRegularSlots(lobby);

  // 2. Main Hall (when separate)
  if (hall) {
    if (mainHallCand) {
      slots.push({
        id: "slot_main_hall",
        roomId: mainHallCand.roomId,
        wallId: mainHallCand.wallId,
        kind: "image",
        position: [mainHallCand.x, verts.mainHallY, mainHallCand.z],
        rotationY: mainHallCand.rotationY,
        maxWidth: round3(Math.min(2.2, mainHallCand.maxSlotWidth)),
        maxHeight: verts.mainHallH,
        row: 0,
        special: "mainHall",
      });
    }
    emitRoomRegularSlots(hall);
  }

  // 3. Galleries in walking-tour path order
  for (const g of galleries) {
    emitRoomRegularSlots(g);
  }

  // 4. Cinemas (cinemaScreen first, then 16:9 video slots)
  if (cinemaScreenCand) {
    slots.push({
      id: "slot_cinema_screen",
      roomId: cinemaScreenCand.roomId,
      wallId: cinemaScreenCand.wallId,
      kind: "video",
      position: [cinemaScreenCand.x, verts.cinemaScreenY, cinemaScreenCand.z],
      rotationY: cinemaScreenCand.rotationY,
      maxWidth: round3(Math.min(verts.cinemaScreenW, cinemaScreenCand.maxSlotWidth)),
      maxHeight: round3(
        Math.min(
          verts.cinemaScreenH,
          (Math.min(verts.cinemaScreenW, cinemaScreenCand.maxSlotWidth) * 9) / 16,
        ),
      ),
      special: "cinemaScreen",
    });
  }
  for (const cinema of cinemas) {
    const cands = roomCandidates.get(cinema.id) ?? [];
    const picked = cinemaPickedCols.get(cinema.id) ?? [];
    for (const idx of picked) {
      const c = cands[idx]!;
      videoSeq += 1;
      const vw = round3(Math.min(actualVideoW, c.maxSlotWidth));
      const vh = round3((vw * 9) / 16);
      slots.push({
        id: `slot_video_${videoSeq}`,
        roomId: cinema.id,
        wallId: c.wallId,
        kind: "video",
        position: [c.x, verts.videoY, c.z],
        rotationY: c.rotationY,
        maxWidth: vw,
        maxHeight: vh,
      });
    }
  }

  // 5. Rest Nooks (guestbook + any nook text/image slots)
  if (guestbookCand) {
    slots.push({
      id: "slot_guestbook",
      roomId: guestbookCand.roomId,
      wallId: guestbookCand.wallId,
      kind: "text",
      position: [guestbookCand.x, verts.textY, guestbookCand.z],
      rotationY: guestbookCand.rotationY,
      maxWidth: round3(Math.min(textSlotW, guestbookCand.maxSlotWidth)),
      maxHeight: verts.textH,
      special: "guestbook",
    });
  }
  for (const n of nooks) {
    emitRoomRegularSlots(n);
  }

  // 6. Final Message Wall (ALWAYS last slot in walking-tour order)
  if (messageCand) {
    slots.push({
      id: "slot_message",
      roomId: messageCand.roomId,
      wallId: messageCand.wallId,
      kind: "text",
      position: [messageCand.x, verts.textY, messageCand.z],
      rotationY: messageCand.rotationY,
      maxWidth: round3(Math.min(textSlotW, messageCand.maxSlotWidth)),
      maxHeight: verts.textH,
      special: "message",
    });
  }

  // Spawns & optional benches
  const spawnPoints = buildSpawns(lobby, doors);
  const { props, colliders: benchColliders } = buildOptionalBenches(
    sortedRooms,
    doors,
    slots,
    spawnPoints,
    options?.benchPropId,
  );

  // Schema rooms
  const schemaRooms: MuseumRoom[] = sortedRooms.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    level: 0,
    floorY: 0,
    footprint: [
      [r.x0, r.z0],
      [r.x1, r.z0],
      [r.x1, r.z1],
      [r.x0, r.z1],
    ],
    height: r.height,
  }));

  // Minimap bounds covering every room + wall thickness margin
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const r of sortedRooms) {
    if (r.x0 < minX) minX = r.x0;
    if (r.z0 < minZ) minZ = r.z0;
    if (r.x1 > maxX) maxX = r.x1;
    if (r.z1 > maxZ) maxZ = r.z1;
  }
  const mmPad = snapGrid(WALL_THICKNESS + 0.6);

  const layout: MuseumLayout = {
    generation: {
      generatorVersion: GENERATOR_VERSION,
      seed,
      inputs: {
        photoCount: norm.photoCount,
        videosEnabled: norm.videosEnabled,
        videoCount: norm.videoCount,
        textWallCount: norm.textWallCount,
      },
      tier: norm.tier,
      shape,
    },
    rooms: schemaRooms,
    walls: schemaWalls,
    doors: schemaDoors,
    colliders: [...structuralColliders, ...benchColliders],
    slots,
    props,
    spawnPoints,
    minimap: {
      bounds: {
        min: [round3(minX - mmPad), round3(minZ - mmPad)],
        max: [round3(maxX + mmPad), round3(maxZ + mmPad)],
      },
      levels: 1,
    },
  };

  return {
    layout,
    missingImageSlots,
    missingVideoSlots,
    missingTextSlots,
  };
}
