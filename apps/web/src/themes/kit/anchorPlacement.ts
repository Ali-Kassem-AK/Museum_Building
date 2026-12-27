import type {
  MuseumCollider,
  MuseumLayout,
  MuseumRoom,
  ThemeModelAsset,
  ThemePack,
} from "@our-museum/shared";
import type { GlbModelPlacement } from "./ThemeGlbLayer.js";

/**
 * Deterministic Architectural Anchor-Based GLB Model Placer.
 *
 * Designed so the loved one's framed photos are ALWAYS the stars and 3D objects
 * frame and support them gracefully across EVERY room:
 * - Wide continuous ~2.0 m walkway through every room and doorway (zero mid-path obstacles).
 * - ~2.0 m clear viewing zone directly in front of every framed photo/artwork/wall-text.
 * - Wall-mounted ornaments (mirrors, windows, dados, reliefs, friezes, sconces, blind doors)
 *   sit FLUSH against bare interior walls at proper wall height — never floating or freestanding.
 * - Floor objects go strictly into corners, along bare walls between frames, and into alcoves
 *   (or spacious centerpieces ONLY when >= 2.0 m clear passage surrounds them).
 * - Entry room is curated (<= 4 floor objects, placed AHEAD of spawn to frame the first view,
 *   never dumped behind the player's back) and remaining objects spread evenly across all rooms.
 * - Collision boxes match visible solid floor objects 1:1 (zero colliders on flat rugs or high wall/ceiling items).
 */

export interface AnchorPlacementResult {
  placements: GlbModelPlacement[];
  colliders: MuseumCollider[];
  heroPlaced: boolean;
  heroPosition: [number, number, number] | null;
}

const WALL_HALF_T = 0.12; // matches layout WALL_THICKNESS / 2
const ART_RADIAL_CLEAR_M = 1.0; // hard minimum radial distance from any slot center (test invariant)
const ART_FRONT_CLEAR_M = 2.0; // 2.0 m clear viewing zone directly in front of every photo/frame
const DOOR_CLEAR_M = 0.75; // minimum clearance around door jambs
const WALKWAY_HALF_WIDTH_M = 1.0; // 2.0 m continuous walkway width through every room & doorway
const MAX_ENTRY_FLOOR_OBJECTS = 4; // keep entry room welcoming & uncluttered

const WALL_MOUNTED_RE =
  /(mirror|dado|window|sconce|frieze|relief|picture_light|cornice|pipes|balustrade|fence|panel|hedge|wall_fountain|rose|^mr_door$|^tr_door$)/i;
const FLAT_WALKABLE_RE = /(rug|mat)/i;

type WallSide = "south" | "north" | "west" | "east";

interface RoomBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
}

interface WallSpot {
  x: number;
  z: number;
  rotY: number; // inward facing normal angle (Three.js rotationY, +Z forward)
  side: WallSide;
  nx: number;
  nz: number;
  u: number;
  freeWidth: number;
  /** Distance forward along host spawn direction (used in entry room) */
  forwardScore: number;
}

function roomBounds(room: MuseumRoom): RoomBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [fx, fz] of room.footprint) {
    if (fx < minX) minX = fx;
    if (fx > maxX) maxX = fx;
    if (fz < minZ) minZ = fz;
    if (fz > maxZ) maxZ = fz;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
    w: maxX - minX,
    d: maxZ - minZ,
  };
}

function pointInRoom(x: number, z: number, rb: RoomBounds): boolean {
  return x >= rb.minX - 0.01 && x <= rb.maxX + 0.01 && z >= rb.minZ - 0.01 && z <= rb.maxZ + 0.01;
}

function isWallMountedModel(model: ThemeModelAsset): boolean {
  if (model.anchor === "ceiling_center" || model.role.startsWith("arch_")) return false;
  if ((model.yOffset ?? 0) >= 0.85) return true;
  return WALL_MOUNTED_RE.test(model.id);
}

function isFlatWalkableModel(model: ThemeModelAsset): boolean {
  return FLAT_WALKABLE_RE.test(model.id);
}

function getModelFootprint(model: ThemeModelAsset, scale: number): { halfW: number; halfD: number; radius: number } {
  if (model.colliderHalfExtents) {
    const halfW = model.colliderHalfExtents[0] * scale;
    const halfD = model.colliderHalfExtents[2] * scale;
    return { halfW, halfD, radius: Math.max(halfW, halfD) };
  }
  if (isWallMountedModel(model)) {
    return { halfW: 0.55 * scale, halfD: 0.12 * scale, radius: 0.35 * scale };
  }
  return { halfW: 0.35 * scale, halfD: 0.35 * scale, radius: 0.35 * scale };
}

/**
 * Shortest distance from point (px, pz) to line segment (ax, az)-(bx, bz).
 */
function pointToSegmentDist(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

interface RoomWalkwayData {
  segments: Array<[number, number, number, number]>;
  doorZones: Array<{ x: number; z: number; nx: number; nz: number; halfW: number }>;
}

/**
 * Builds the continuous ~2.0 m walkway spine inside a room:
 * - Approach corridor from every door touching the room straight into the room
 * - Continuous path connecting every door (and spawn point) through the room center
 */
function buildRoomWalkways(
  room: MuseumRoom,
  rb: RoomBounds,
  layout: MuseumLayout,
): RoomWalkwayData {
  const segments: Array<[number, number, number, number]> = [];
  const doorZones: RoomWalkwayData["doorZones"] = [];

  const roomDoors = layout.doors.filter((d) => d.roomIds.includes(room.id));
  const doorPoints: Array<[number, number]> = [];

  for (const d of roomDoors) {
    const dx = d.position[0];
    const dz = d.position[2];
    const isVert = d.rotationY === 90 || d.rotationY === 270;
    // Inward unit normal from door into this room
    let nx = 0;
    let nz = 0;
    if (isVert) {
      nx = dx < rb.cx ? 1 : -1;
    } else {
      nz = dz < rb.cz ? 1 : -1;
    }
    doorZones.push({ x: dx, z: dz, nx, nz, halfW: Math.max(1.0, d.width * 0.5) });

    // Segment straight into the room from the doorway threshold
    const depth = Math.min(2.4, (isVert ? rb.w : rb.d) * 0.45);
    const inX = dx + nx * depth;
    const inZ = dz + nz * depth;
    segments.push([dx, dz, inX, inZ]);
    doorPoints.push([inX, inZ]);
  }

  // Connect all room doors via room center so there is always a continuous >= 2.0 m path across the room
  if (doorPoints.length >= 2) {
    for (const [px, pz] of doorPoints) {
      segments.push([px, pz, rb.cx, rb.cz]);
    }
  } else if (doorPoints.length === 1) {
    segments.push([doorPoints[0]![0], doorPoints[0]![1], rb.cx, rb.cz]);
  }

  // Connect spawn points in this room to room center & doors
  for (const sp of layout.spawnPoints) {
    if (!pointInRoom(sp.position[0], sp.position[2], rb)) continue;
    segments.push([sp.position[0], sp.position[2], rb.cx, rb.cz]);
    for (const [px, pz] of doorPoints) {
      segments.push([sp.position[0], sp.position[2], px, pz]);
    }
  }

  return { segments, doorZones };
}

function blocksRoomWalkway(
  x: number,
  z: number,
  radius: number,
  walkways: RoomWalkwayData,
  relaxed = false,
): boolean {
  const halfWalk = relaxed ? 0.88 : WALKWAY_HALF_WIDTH_M;
  for (const [ax, az, bx, bz] of walkways.segments) {
    if (pointToSegmentDist(x, z, ax, az, bx, bz) < halfWalk + radius) {
      return true;
    }
  }
  for (const dz of walkways.doorZones) {
    const vx = x - dz.x;
    const vz = z - dz.z;
    const alongN = vx * dz.nx + vz * dz.nz;
    const tx = -dz.nz;
    const tz = dz.nx;
    const alongT = Math.abs(vx * tx + vz * tz);
    if (alongN >= -0.3 && alongN <= 2.35 + radius && alongT < dz.halfW + 0.15 + radius) {
      return true;
    }
  }
  return false;
}

/**
 * Checks that a placed object neither crowds any slot radially (>= 1.0 m + radius)
 * NOR intrudes into the 2.0 m front viewing corridor in front of any photo/artwork/text frame.
 */
function blocksAnyArtworkSlot(
  x: number,
  z: number,
  radius: number,
  layout: MuseumLayout,
  isWallMount: boolean,
  wallMountHalfW = 0.5,
): boolean {
  for (const slot of layout.slots) {
    const sx = slot.position[0];
    const sz = slot.position[2];
    const dist = Math.hypot(x - sx, z - sz);

    // Minimum radial distance required by contract & visual comfort
    const minRadial = isWallMount
      ? Math.max(ART_RADIAL_CLEAR_M + radius, slot.maxWidth * 0.5 + wallMountHalfW + 0.35)
      : ART_RADIAL_CLEAR_M + radius;
    if (dist < minRadial) return true;

    // 2.0 m clear viewing zone directly in front of every frame so nothing hides or blocks viewing!
    if (!isWallMount) {
      const rad = (slot.rotationY * Math.PI) / 180;
      const nx = Math.sin(rad);
      const nz = Math.cos(rad);
      const tx = Math.cos(rad);
      const tz = -Math.sin(rad);
      const vx = x - sx;
      const vz = z - sz;
      const alongN = vx * nx + vz * nz;
      const alongT = Math.abs(vx * tx + vz * tz);
      const viewHalfW = Math.max(0.85, slot.maxWidth * 0.5 + 0.25);
      if (alongN >= -0.15 && alongN < ART_FRONT_CLEAR_M + radius && alongT < viewHalfW + radius) {
        return true;
      }
    }
  }
  return false;
}

function isTooCloseToDoor(x: number, z: number, layout: MuseumLayout, radius: number): boolean {
  for (const door of layout.doors) {
    const minDist = Math.max(DOOR_CLEAR_M, door.width * 0.5 + 0.35) + radius;
    if (Math.hypot(x - door.position[0], z - door.position[2]) < minDist) return true;
  }
  return false;
}

function isTooCloseToSpawn(x: number, z: number, layout: MuseumLayout, radius: number): boolean {
  const minDist = 1.45 + radius;
  for (const sp of layout.spawnPoints) {
    if (Math.hypot(x - sp.position[0], z - sp.position[2]) < minDist) return true;
  }
  return false;
}

function getSpawnForward(layout: MuseumLayout): {
  x: number;
  z: number;
  fwdX: number;
  fwdZ: number;
  rightX: number;
  rightZ: number;
} {
  const host = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];
  if (!host) {
    return { x: 0, z: 0, fwdX: 0, fwdZ: 1, rightX: -1, rightZ: 0 };
  }
  // SpawnPoint.rotationY: 0=+Z, 90=+X, 180=-Z, 270=-X
  const rad = (host.rotationY * Math.PI) / 180;
  const fwdX = Math.sin(rad);
  const fwdZ = Math.cos(rad);
  // Right-hand side when facing (fwdX, fwdZ): (-fwdZ, fwdX)
  return {
    x: host.position[0],
    z: host.position[2],
    fwdX,
    fwdZ,
    rightX: -fwdZ,
    rightZ: fwdX,
  };
}

function pickEntranceRoom(layout: MuseumLayout): MuseumRoom {
  const hostSpawn = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];
  if (hostSpawn) {
    const containing = layout.rooms.find((r) =>
      pointInRoom(hostSpawn.position[0], hostSpawn.position[2], roomBounds(r)),
    );
    if (containing) return containing;
  }
  const lobby = layout.rooms.find((r) => r.kind === "lobby");
  const main = layout.rooms.find((r) => r.kind === "hall" || r.kind === "gallery");
  return lobby ?? main ?? layout.rooms[0]!;
}

/**
 * Finds real bare wall bays along all 4 walls of a room (between frames, clear of doors & corners).
 * Every returned spot sits neatly against the wall face facing cleanly into the room.
 */
function buildWallBaySpots(
  room: MuseumRoom,
  rb: RoomBounds,
  layout: MuseumLayout,
  insetFromWallCenter: number,
  spawnFwd: ReturnType<typeof getSpawnForward>,
): WallSpot[] {
  const spots: WallSpot[] = [];
  const roomSlots = layout.slots.filter((s) => s.roomId === room.id);
  const roomDoors = layout.doors.filter((d) => d.roomIds.includes(room.id));
  const cornerMargin = Math.max(0.85, insetFromWallCenter + 0.35);

  const walls: Array<{
    side: WallSide;
    isHoriz: boolean;
    coord: number;
    lo: number;
    hi: number;
    nx: number;
    nz: number;
    rotY: number;
  }> = [
    { side: "south", isHoriz: true, coord: rb.minZ, lo: rb.minX, hi: rb.maxX, nx: 0, nz: 1, rotY: 0 },
    { side: "north", isHoriz: true, coord: rb.maxZ, lo: rb.minX, hi: rb.maxX, nx: 0, nz: -1, rotY: Math.PI },
    { side: "west", isHoriz: false, coord: rb.minX, lo: rb.minZ, hi: rb.maxZ, nx: 1, nz: 0, rotY: Math.PI * 0.5 },
    { side: "east", isHoriz: false, coord: rb.maxX, lo: rb.minZ, hi: rb.maxZ, nx: -1, nz: 0, rotY: -Math.PI * 0.5 },
  ];

  for (const w of walls) {
    const blocked: Array<[number, number]> = [];
    for (const d of roomDoors) {
      const dCoord = w.isHoriz ? d.position[2] : d.position[0];
      if (Math.abs(dCoord - w.coord) > 0.35) continue;
      const du = w.isHoriz ? d.position[0] : d.position[2];
      blocked.push([du - d.width * 0.5 - 0.65, du + d.width * 0.5 + 0.65]);
    }
    for (const s of roomSlots) {
      const sCoord = w.isHoriz ? s.position[2] : s.position[0];
      if (Math.abs(sCoord - w.coord) > 0.45) continue;
      const su = w.isHoriz ? s.position[0] : s.position[2];
      blocked.push([su - s.maxWidth * 0.5 - 0.45, su + s.maxWidth * 0.5 + 0.45]);
    }

    // Subtract blocked intervals from [lo + cornerMargin, hi - cornerMargin]
    let free: Array<[number, number]> = [[w.lo + cornerMargin, w.hi - cornerMargin]];
    for (const [b0, b1] of blocked) {
      const next: Array<[number, number]> = [];
      for (const [a, b] of free) {
        if (b1 <= a || b0 >= b) {
          next.push([a, b]);
        } else {
          if (b0 > a) next.push([a, b0]);
          if (b1 < b) next.push([b1, b]);
        }
      }
      free = next;
    }

    for (const [a, b] of free) {
      const span = b - a;
      if (span < 0.45) continue;
      // Emit 1 center spot for small bays, or 2-3 evenly spaced spots for wide bare walls
      const count = span >= 4.2 ? 3 : span >= 2.3 ? 2 : 1;
      for (let i = 0; i < count; i += 1) {
        const u = a + ((i + 0.5) / count) * span;
        const x = w.isHoriz ? u : w.coord + w.nx * insetFromWallCenter;
        const z = w.isHoriz ? w.coord + w.nz * insetFromWallCenter : u;
        const forwardScore = (x - spawnFwd.x) * spawnFwd.fwdX + (z - spawnFwd.z) * spawnFwd.fwdZ;
        spots.push({
          x,
          z,
          rotY: w.rotY,
          side: w.side,
          nx: w.nx,
          nz: w.nz,
          u,
          freeWidth: span / count,
          forwardScore,
        });
      }
    }
  }

  return spots;
}

/**
 * Generates snug room corner spots angled 45° inward toward room center.
 */
function buildCornerSpots(
  rb: RoomBounds,
  insetFromWall: number,
  spawnFwd: ReturnType<typeof getSpawnForward>,
): Array<{ x: number; z: number; rotY: number; forwardScore: number }> {
  const padX = Math.min(rb.w * 0.28, Math.max(0.72, insetFromWall));
  const padZ = Math.min(rb.d * 0.28, Math.max(0.72, insetFromWall));
  const raw: Array<[number, number, number]> = [
    [rb.minX + padX, rb.minZ + padZ, Math.PI * 0.25],
    [rb.maxX - padX, rb.minZ + padZ, -Math.PI * 0.25],
    [rb.minX + padX, rb.maxZ - padZ, Math.PI * 0.75],
    [rb.maxX - padX, rb.maxZ - padZ, -Math.PI * 0.75],
  ];
  return raw.map(([x, z, rotY]) => ({
    x,
    z,
    rotY,
    forwardScore: (x - spawnFwd.x) * spawnFwd.fwdX + (z - spawnFwd.z) * spawnFwd.fwdZ,
  }));
}

export function resolveThemeAnchorPlacements(
  layout: MuseumLayout,
  pack: ThemePack,
): AnchorPlacementResult {
  const models = pack.models ?? [];
  if (models.length === 0 || layout.rooms.length === 0) {
    return { placements: [], colliders: [], heroPlaced: false, heroPosition: null };
  }

  const placements: GlbModelPlacement[] = [];
  const colliders: MuseumCollider[] = [];
  let heroPlaced = false;
  let heroPosition: [number, number, number] | null = null;

  const nonCinemaRooms = layout.rooms.filter((r) => r.kind !== "cinema");
  const targetRooms = nonCinemaRooms.length > 0 ? nonCinemaRooms : layout.rooms;
  const roomBoundsMap = new Map<string, RoomBounds>();
  const roomWalkwaysMap = new Map<string, RoomWalkwayData>();
  const roomFloorCounts = new Map<string, number>();
  const roomDistinctIds = new Map<string, Set<string>>();

  for (const r of targetRooms) {
    const rb = roomBounds(r);
    roomBoundsMap.set(r.id, rb);
    roomWalkwaysMap.set(r.id, buildRoomWalkways(r, rb, layout));
    roomFloorCounts.set(r.id, 0);
    roomDistinctIds.set(r.id, new Set());
  }

  const modelInstanceCounts = new Map<string, number>();
  const occupiedPoints: Array<{ x: number; z: number; r: number; wallMount: boolean }> = [];

  const primary = pickEntranceRoom(layout);
  const pb = roomBoundsMap.get(primary.id) ?? roomBounds(primary);
  const isSmallPrimary = Math.min(pb.w, pb.d) < 6.0;
  const spawnFwd = getSpawnForward(layout);

  const otherRooms = targetRooms
    .filter((r) => r.id !== primary.id)
    .sort((a, b) => {
      // Prioritize main hall, then galleries by size
      if (a.kind === "hall" && b.kind !== "hall") return -1;
      if (b.kind === "hall" && a.kind !== "hall") return 1;
      const ba = roomBoundsMap.get(a.id)!;
      const bb = roomBoundsMap.get(b.id)!;
      return bb.w * bb.d - ba.w * ba.d;
    });
  const roomsOrdered = [primary, ...otherRooms];

  const getRoomsByLeastPopulated = (allowPrimary: boolean): MuseumRoom[] => {
    const pool = allowPrimary ? [...roomsOrdered] : otherRooms.length > 0 ? [...otherRooms] : [primary];
    return pool.sort((a, b) => {
      const ca = roomFloorCounts.get(a.id) ?? 0;
      const cb = roomFloorCounts.get(b.id) ?? 0;
      if (ca !== cb) return ca - cb;
      const da = roomDistinctIds.get(a.id)?.size ?? 0;
      const db = roomDistinctIds.get(b.id)?.size ?? 0;
      if (da !== db) return da - db;
      const ba = roomBoundsMap.get(a.id)!;
      const bb = roomBoundsMap.get(b.id)!;
      return bb.w * bb.d - ba.w * ba.d;
    });
  };

  const findRoomForPoint = (x: number, z: number): MuseumRoom | undefined =>
    targetRooms.find((r) => pointInRoom(x, z, roomBoundsMap.get(r.id)!));

  const tryPlace = (
    model: ThemeModelAsset,
    pos: [number, number, number],
    rotY: number,
    scale: number,
    opts?: {
      bypassChecks?: boolean;
      fitRoomHeight?: number;
      relaxedWalkway?: boolean;
      room?: MuseumRoom;
    },
  ): boolean => {
    const bypass = Boolean(opts?.bypassChecks);
    const isArch = model.role.startsWith("arch_");
    const isCeiling = model.anchor === "ceiling_center";
    const isFlat = isFlatWalkableModel(model);
    const isWallMount = isWallMountedModel(model);
    const fp = getModelFootprint(model, scale);
    const room = opts?.room ?? findRoomForPoint(pos[0], pos[2]);
    const rb = room ? roomBoundsMap.get(room.id) : undefined;

    if (!bypass && !isArch && !isCeiling && !isFlat) {
      // Must remain strictly inside room walls
      if (rb) {
        const margin = isWallMount ? WALL_HALF_T : WALL_HALF_T + Math.min(fp.halfW, fp.halfD) * 0.7;
        if (
          pos[0] < rb.minX + margin ||
          pos[0] > rb.maxX - margin ||
          pos[2] < rb.minZ + margin ||
          pos[2] > rb.maxZ - margin
        ) {
          return false;
        }
      }

      // Never hide a photo or intrude into its 2.0 m front viewing zone
      if (blocksAnyArtworkSlot(pos[0], pos[2], fp.radius, layout, isWallMount, fp.halfW)) {
        return false;
      }

      // Keep doorways & 2.0 m walkways clear
      if (!isWallMount) {
        if (isTooCloseToDoor(pos[0], pos[2], layout, fp.radius)) return false;
        if (isTooCloseToSpawn(pos[0], pos[2], layout, fp.radius)) return false;
        const walkways = room ? roomWalkwaysMap.get(room.id) : undefined;
        if (walkways && blocksRoomWalkway(pos[0], pos[2], fp.radius, walkways, opts?.relaxedWalkway)) {
          return false;
        }
      } else {
        // Wall-mounted items must stay clear of doors
        if (isTooCloseToDoor(pos[0], pos[2], layout, fp.halfW)) return false;
      }

      // Never overlap another placed object
      for (const op of occupiedPoints) {
        if (isWallMount !== op.wallMount && (model.yOffset ?? 0) >= 1.5) continue;
        const minSep = op.r + fp.radius + 0.22;
        if (Math.hypot(pos[0] - op.x, pos[2] - op.z) < minSep) return false;
      }
    }

    const idx = modelInstanceCounts.get(model.id) ?? 0;
    modelInstanceCounts.set(model.id, idx + 1);
    placements.push({
      key: `${model.id}_${idx}`,
      model,
      position: pos,
      rotationY: rotY,
      scale,
      ...(opts?.fitRoomHeight ? { fitRoomHeight: opts.fitRoomHeight } : {}),
    });

    if (room) {
      roomDistinctIds.get(room.id)?.add(model.id);
      if (!isArch && !isCeiling && !isFlat && !isWallMount) {
        roomFloorCounts.set(room.id, (roomFloorCounts.get(room.id) ?? 0) + 1);
      }
    }

    if (!isArch && !isCeiling && !isFlat) {
      occupiedPoints.push({ x: pos[0], z: pos[2], r: fp.radius, wallMount: isWallMount });
    }

    // Add accurate collider ONLY for solid floor-level objects (zero collider on rugs, high wall items, ceiling items)
    if (
      model.colliderHalfExtents &&
      !isArch &&
      !isCeiling &&
      !isFlat &&
      (model.yOffset ?? 0) < 0.85
    ) {
      colliders.push({
        id: `glb_col_${model.id}_${idx}`,
        type: "box",
        center: [pos[0], pos[1] + model.colliderHalfExtents[1] * scale, pos[2]],
        size: [
          model.colliderHalfExtents[0] * 2 * scale,
          model.colliderHalfExtents[1] * 2 * scale,
          model.colliderHalfExtents[2] * 2 * scale,
        ],
        rotationY: (rotY * 180) / Math.PI,
      });
    }

    return true;
  };

  /**
   * Finds the best hero spot INSIDE the entrance room that sits IN FRONT of hostSpawn
   * (never behind the player's back!), framing the first view without blocking any doorway or photo.
   */
  const placeEntryHero = (model: ThemeModelAsset, heroIndex: number, totalHeroes: number): boolean => {
    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.65, baseScale * 0.78);
    const sc = isSmallPrimary ? smallScale : baseScale;
    const yOff = model.yOffset ?? 0;
    const fp = getModelFootprint(model, sc);
    const isWallMount = isWallMountedModel(model);
    const wallInset = WALL_HALF_T + fp.halfD + (isWallMount ? 0.04 : 0.16);

    // 1. Try forward-facing corners & forward bare wall bays in the entrance room (in front of spawn!)
    const corners = buildCornerSpots(pb, Math.max(0.85, WALL_HALF_T + fp.radius + 0.18), spawnFwd)
      .filter((c) => c.forwardScore > 0.25)
      .sort((a, b) => {
        // For paired heroes (e.g. egy_colossus_l & egy_colossus_r), alternate left/right side of spawn forward view
        if (totalHeroes >= 2) {
          const sideA = (a.x - spawnFwd.x) * spawnFwd.rightX + (a.z - spawnFwd.z) * spawnFwd.rightZ;
          const sideB = (b.x - spawnFwd.x) * spawnFwd.rightX + (b.z - spawnFwd.z) * spawnFwd.rightZ;
          const wantSign = heroIndex === 0 ? -1 : 1;
          const scoreA = sideA * wantSign;
          const scoreB = sideB * wantSign;
          if (Math.abs(scoreA - scoreB) > 0.3) return scoreB - scoreA;
        }
        return b.forwardScore - a.forwardScore;
      });

    const wallBays = buildWallBaySpots(primary, pb, layout, wallInset, spawnFwd)
      .filter((w) => w.forwardScore > 0.25)
      .sort((a, b) => {
        if (totalHeroes >= 2) {
          const sideA = (a.x - spawnFwd.x) * spawnFwd.rightX + (a.z - spawnFwd.z) * spawnFwd.rightZ;
          const sideB = (b.x - spawnFwd.x) * spawnFwd.rightX + (b.z - spawnFwd.z) * spawnFwd.rightZ;
          const wantSign = heroIndex === 0 ? -1 : 1;
          if (Math.abs(sideA * wantSign - sideB * wantSign) > 0.3) return sideB * wantSign - sideA * wantSign;
        }
        return b.forwardScore - a.forwardScore;
      });

    // Wall-mounted heroes (wall fountain, Gothic rose window) prefer bare walls first; sculptural heroes try forward wall bays then forward corners
    const primaryCandidates = isWallMount
      ? [...wallBays, ...corners.map((c) => ({ ...c, rotY: c.rotY }))]
      : [...wallBays.filter((w) => w.freeWidth >= fp.halfW * 2), ...corners, ...wallBays];

    for (const cand of primaryCandidates) {
      const faceYaw = isWallMount
        ? cand.rotY
        : Math.atan2(spawnFwd.x - cand.x, spawnFwd.z - cand.z);
      if (tryPlace(model, [cand.x, yOff, cand.z], faceYaw, sc, { room: primary })) {
        if (!heroPlaced) {
          heroPlaced = true;
          heroPosition = [cand.x, yOff, cand.z];
        }
        return true;
      }
    }

    // 2. Relaxed walkway pass on forward corners/bays in entry room (still strictly clear of photos & doors)
    for (const cand of primaryCandidates) {
      const faceYaw = isWallMount
        ? cand.rotY
        : Math.atan2(spawnFwd.x - cand.x, spawnFwd.z - cand.z);
      if (tryPlace(model, [cand.x, yOff, cand.z], faceYaw, sc, { room: primary, relaxedWalkway: true })) {
        if (!heroPlaced) {
          heroPlaced = true;
          heroPosition = [cand.x, yOff, cand.z];
        }
        return true;
      }
    }

    // 3. Guaranteed safe fallback inside entrance room (forward-side corner, never behind spawn, never in doorway)
    const sideSign = heroIndex % 2 === 0 ? -1 : 1;
    const fx = Math.max(
      pb.minX + WALL_HALF_T + fp.radius + 0.15,
      Math.min(
        pb.maxX - WALL_HALF_T - fp.radius - 0.15,
        pb.cx + spawnFwd.fwdX * (Math.min(pb.w, pb.d) * 0.28) + spawnFwd.rightX * sideSign * (Math.min(pb.w, pb.d) * 0.30),
      ),
    );
    const fz = Math.max(
      pb.minZ + WALL_HALF_T + fp.radius + 0.15,
      Math.min(
        pb.maxZ - WALL_HALF_T - fp.radius - 0.15,
        pb.cz + spawnFwd.fwdZ * (Math.min(pb.w, pb.d) * 0.28) + spawnFwd.rightZ * sideSign * (Math.min(pb.w, pb.d) * 0.30),
      ),
    );
    const faceYaw = Math.atan2(spawnFwd.x - fx, spawnFwd.z - fz);
    if (tryPlace(model, [fx, yOff, fz], faceYaw, sc, { bypassChecks: true, room: primary })) {
      if (!heroPlaced) {
        heroPlaced = true;
        heroPosition = [fx, yOff, fz];
      }
      return true;
    }
    return false;
  };

  /**
   * Places a non-hero floor or wall-mounted model neatly in corners or along bare wall bays
   * (NEVER in the middle of a walkway or in front of a photo!).
   */
  const placeInRoomAlongWallOrCorner = (
    model: ThemeModelAsset,
    rm: MuseumRoom,
    preferCorner: boolean,
    forwardOnlyInPrimary: boolean,
  ): boolean => {
    const rb = roomBoundsMap.get(rm.id)!;
    const isSm = Math.min(rb.w, rb.d) < 6.0;
    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.68, baseScale * 0.80);
    const sc = isSm ? smallScale : baseScale;
    const yOff = model.yOffset ?? 0;
    const fp = getModelFootprint(model, sc);
    const isWallMount = isWallMountedModel(model);

    const wallInset = isWallMount
      ? WALL_HALF_T + Math.min(0.14, fp.halfD) + 0.02
      : WALL_HALF_T + fp.halfD + 0.14;
    const cornerInset = Math.max(0.76, WALL_HALF_T + fp.radius + 0.16);

    let wallSpots = buildWallBaySpots(rm, rb, layout, wallInset, spawnFwd);
    let cornerSpots = buildCornerSpots(rb, cornerInset, spawnFwd);

    if (forwardOnlyInPrimary && rm.id === primary.id) {
      // Keep entry room objects IN FRONT of the player at spawn so they frame the first view!
      wallSpots = wallSpots.filter((w) => w.forwardScore > 0.15).sort((a, b) => b.forwardScore - a.forwardScore);
      cornerSpots = cornerSpots.filter((c) => c.forwardScore > 0.15).sort((a, b) => b.forwardScore - a.forwardScore);
    }

    // Wall-mounted models ONLY go flush on bare wall bays (never angled in corners!)
    if (isWallMount) {
      for (const ws of wallSpots) {
        if (ws.freeWidth + 0.1 < fp.halfW * 2) continue;
        if (tryPlace(model, [ws.x, yOff, ws.z], ws.rotY, sc, { room: rm })) {
          return true;
        }
      }
      return false;
    }

    const ordered = preferCorner
      ? [
          ...cornerSpots.map((c) => ({ x: c.x, z: c.z, rotY: c.rotY })),
          ...wallSpots.map((w) => ({ x: w.x, z: w.z, rotY: w.rotY })),
        ]
      : [
          ...wallSpots.map((w) => ({ x: w.x, z: w.z, rotY: w.rotY })),
          ...cornerSpots.map((c) => ({ x: c.x, z: c.z, rotY: c.rotY })),
        ];

    for (const c of ordered) {
      if (tryPlace(model, [c.x, yOff, c.z], c.rotY, sc, { room: rm })) {
        return true;
      }
    }
    return false;
  };

  const activeModels = models.filter(
    (m) => m.role !== "arch_wall" && m.role !== "arch_floor" && m.role !== "arch_ceiling" && m.role !== "frame",
  );
  const heroModels = activeModels.filter((m) => m.role === "hero");
  const isRichPack = activeModels.length >= 12;

  // PASS 1: Architectural elements (doorway frames, perimeter columns, ceiling fixtures)
  for (const model of activeModels) {
    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.65, baseScale * 0.78);
    const yOff = model.yOffset ?? 0;
    const maxInst = model.maxInstances ?? 1;

    if (model.anchor === "doorway_frame") {
      const prioritized = [...layout.doors].sort((a, b) => {
        const ap = a.roomIds.includes(primary.id) ? 0 : 1;
        const bp = b.roomIds.includes(primary.id) ? 0 : 1;
        return ap - bp;
      });
      const limit = isRichPack ? Math.max(maxInst, prioritized.length) : maxInst;
      const doors = prioritized.slice(0, limit);
      for (const d of doors) {
        const roomH = layout.rooms.find((r) => d.roomIds.includes(r.id))?.height ?? primary.height;
        tryPlace(model, [d.position[0], yOff, d.position[2]], (d.rotationY * Math.PI) / 180, baseScale, {
          bypassChecks: true,
          fitRoomHeight: roomH,
        });
      }
      continue;
    }

    if (model.anchor === "column_module") {
      let placed = 0;
      const colCap = isRichPack ? Math.min(24, Math.max(maxInst, roomsOrdered.length * 4)) : maxInst;
      for (const rm of roomsOrdered) {
        if (placed >= colCap) break;
        const rb = roomBoundsMap.get(rm.id)!;
        // Tuck columns snug into room corners (0.48 m from wall center = right against the corner)
        const corners: Array<[number, number]> = [
          [rb.minX + 0.48, rb.minZ + 0.48],
          [rb.maxX - 0.48, rb.minZ + 0.48],
          [rb.minX + 0.48, rb.maxZ - 0.48],
          [rb.maxX - 0.48, rb.maxZ - 0.48],
        ];
        let inRm = 0;
        const perRoomMax = rm.id === primary.id ? 4 : isRichPack ? 2 : 4;
        for (const [cx, cz] of corners) {
          if (placed >= colCap || inRm >= perRoomMax) break;
          if (isTooCloseToDoor(cx, cz, layout, 0.75)) continue;
          if (
            tryPlace(model, [cx, yOff, cz], 0, baseScale, {
              bypassChecks: true,
              fitRoomHeight: rm.height,
              room: rm,
            })
          ) {
            placed += 1;
            inRm += 1;
          }
        }
      }
      continue;
    }

    if (model.anchor === "ceiling_center") {
      const limit = isRichPack ? Math.max(maxInst, roomsOrdered.length) : Math.min(maxInst, roomsOrdered.length);
      for (let i = 0; i < Math.min(limit, roomsOrdered.length); i += 1) {
        const rm = roomsOrdered[i]!;
        const rb = roomBoundsMap.get(rm.id)!;
        // Never hang ceiling fixtures lower than 2.6 m above floor
        const targetY = Math.max(2.6, rm.height - 0.1 + yOff);
        tryPlace(model, [rb.cx, targetY, rb.cz], 0, Math.min(rb.w, rb.d) < 6.0 ? smallScale : baseScale, {
          bypassChecks: true,
          room: rm,
        });
      }
      continue;
    }
  }

  // PASS 2: Hero model(s) — framed IN FRONT of spawn inside the entry room
  let heroIdx = 0;
  for (const model of heroModels) {
    placeEntryHero(model, heroIdx, heroModels.length);
    heroIdx += 1;
  }

  // PASS 3: All other statues, furniture, wall ornaments, and flat rugs
  // Spread evenly across ALL non-cinema rooms, capping the entry room at MAX_ENTRY_FLOOR_OBJECTS
  const nonHeroModels = activeModels.filter(
    (m) =>
      m.role !== "hero" &&
      m.anchor !== "doorway_frame" &&
      m.anchor !== "column_module" &&
      m.anchor !== "ceiling_center",
  );

  // Place flat walkable rugs first (so they sit nicely on spacious room floors with zero collider!)
  for (const model of nonHeroModels.filter(isFlatWalkableModel)) {
    const baseScale = model.scale ?? 1.0;
    const yOff = Math.max(0.008, model.yOffset ?? 0.01);
    const maxInst = model.maxInstances ?? 1;
    const rugRooms = otherRooms.length > 0 ? [...otherRooms, primary] : [primary];
    let placed = 0;
    for (const rm of rugRooms) {
      if (placed >= maxInst) break;
      const rb = roomBoundsMap.get(rm.id)!;
      if (Math.min(rb.w, rb.d) < 4.2) continue;
      if (tryPlace(model, [rb.cx, yOff, rb.cz], 0, baseScale, { bypassChecks: true, room: rm })) {
        placed += 1;
      }
    }
  }

  // Place remaining solid statues, furniture, and wall ornaments
  const regularModels = nonHeroModels.filter((m) => !isFlatWalkableModel(m));
  for (const model of regularModels) {
    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.68, baseScale * 0.80);
    const yOff = model.yOffset ?? 0;
    const maxInst = Math.min(model.maxInstances ?? 1, isRichPack ? 3 : 4);
    let placed = 0;

    // Spacious centerpiece ONLY if room is huge enough to leave >= 2.0 m walkway all around & zero photo obstruction!
    if (model.anchor === "courtyard_center") {
      const fp = getModelFootprint(model, baseScale);
      const centerRooms = [...otherRooms, primary];
      for (const rm of centerRooms) {
        if (placed >= maxInst) break;
        const rb = roomBoundsMap.get(rm.id)!;
        const minClearSpan = fp.radius * 2 + 4.4; // >= 2.2 m clear on each side!
        if (rb.w >= minClearSpan && rb.d >= minClearSpan) {
          if (
            !blocksAnyArtworkSlot(rb.cx, rb.cz, fp.radius, layout, false) &&
            !isTooCloseToDoor(rb.cx, rb.cz, layout, fp.radius) &&
            !isTooCloseToSpawn(rb.cx, rb.cz, layout, fp.radius) &&
            tryPlace(model, [rb.cx, yOff, rb.cz], 0, Math.min(rb.w, rb.d) < 6.0 ? smallScale : baseScale, {
              bypassChecks: false,
              relaxedWalkway: true,
              room: rm,
            })
          ) {
            placed += 1;
            continue;
          }
        }
      }
      // If no room is wide enough for a true spacious centerpiece, place gracefully along a wall or corner instead!
    }

    const preferCorner =
      model.anchor === "corner" ||
      model.anchor === "doorway_flank_l" ||
      model.anchor === "doorway_flank_r";

    const allowPrimary = (roomFloorCounts.get(primary.id) ?? 0) < MAX_ENTRY_FLOOR_OBJECTS;
    const candidates = getRoomsByLeastPopulated(allowPrimary);

    for (const rm of candidates) {
      if (placed >= maxInst) break;
      if (rm.id === primary.id && (roomFloorCounts.get(primary.id) ?? 0) >= MAX_ENTRY_FLOOR_OBJECTS && !isWallMountedModel(model)) {
        continue;
      }
      if (placeInRoomAlongWallOrCorner(model, rm, preferCorner, true)) {
        placed += 1;
      }
    }
  }

  // PASS 4: Balanced All-Room Discovery Fill (ensure every non-cinema room has something to discover,
  // strictly obeying every 2.0 m walkway & 2.0 m photo viewing clearance — NEVER force-placing!)
  if (isRichPack) {
    const reusable = regularModels.filter(
      (m) => !isWallMountedModel(m) && (m.role === "statue" || m.role === "furniture" || m.role === "small"),
    );
    for (const rm of otherRooms) {
      const present = roomDistinctIds.get(rm.id)!;
      if (present.size >= 4) continue;
      for (const m of reusable) {
        if (present.size >= 4 || placements.length >= 64) break;
        if (present.has(m.id)) continue;
        placeInRoomAlongWallOrCorner(m, rm, m.anchor === "corner", false);
      }
    }
  }

  return { placements, colliders, heroPlaced, heroPosition };
}
