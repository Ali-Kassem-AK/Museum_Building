import type { RoomKind } from "@our-museum/shared";
import { buildRoomName } from "./names.js";
import type { RoomProgram } from "./planner.js";
import { clamp, round3, snapGrid, type SeededRng } from "./prng.js";
import {
  CORNER_CLEARANCE,
  DOOR_HEIGHT,
  DOOR_WIDTH,
  type DoorSpec,
  type RoomRectSpec,
} from "./types.js";

const EPS = 1e-4;
const MIN_SHARED_EDGE = DOOR_WIDTH + 2 * CORNER_CLEARANCE; // 3.6m

export interface ShapeBuildResult {
  rooms: RoomRectSpec[];
  doors: DoorSpec[];
}

export interface SharedEdge {
  axis: "vertical" | "horizontal";
  coord: number;
  min: number;
  max: number;
  length: number;
}

export function rectsOverlap(
  a: Pick<RoomRectSpec, "x0" | "z0" | "x1" | "z1">,
  b: Pick<RoomRectSpec, "x0" | "z0" | "x1" | "z1">,
): boolean {
  return !(
    a.x1 <= b.x0 + EPS ||
    b.x1 <= a.x0 + EPS ||
    a.z1 <= b.z0 + EPS ||
    b.z1 <= a.z0 + EPS
  );
}

export function findSharedEdge(
  a: Pick<RoomRectSpec, "x0" | "z0" | "x1" | "z1">,
  b: Pick<RoomRectSpec, "x0" | "z0" | "x1" | "z1">,
): SharedEdge | null {
  if (Math.abs(a.x1 - b.x0) < EPS || Math.abs(b.x1 - a.x0) < EPS) {
    const coord = Math.abs(a.x1 - b.x0) < EPS ? a.x1 : a.x0;
    const min = Math.max(a.z0, b.z0);
    const max = Math.min(a.z1, b.z1);
    const length = max - min;
    if (length > EPS) {
      return { axis: "vertical", coord: round3(coord), min: round3(min), max: round3(max), length: round3(length) };
    }
  }
  if (Math.abs(a.z1 - b.z0) < EPS || Math.abs(b.z1 - a.z0) < EPS) {
    const coord = Math.abs(a.z1 - b.z0) < EPS ? a.z1 : a.z0;
    const min = Math.max(a.x0, b.x0);
    const max = Math.min(a.x1, b.x1);
    const length = max - min;
    if (length > EPS) {
      return { axis: "horizontal", coord: round3(coord), min: round3(min), max: round3(max), length: round3(length) };
    }
  }
  return null;
}

function createDoorBetween(
  id: string,
  roomA: RoomRectSpec,
  roomB: RoomRectSpec,
  roomHeight: number,
  rng: SeededRng,
  style: "open" | "arch" = "open",
): DoorSpec | null {
  const edge = findSharedEdge(roomA, roomB);
  if (!edge || edge.length < MIN_SHARED_EDGE - EPS) {
    return null;
  }

  const safeMin = edge.min + CORNER_CLEARANCE + DOOR_WIDTH / 2;
  const safeMax = edge.max - CORNER_CLEARANCE - DOOR_WIDTH / 2;
  const mid = (safeMin + safeMax) / 2;
  const slack = Math.max(0, (safeMax - safeMin) / 2);
  const jitter = slack > 0.2 ? rng.range(-Math.min(0.6, slack), Math.min(0.6, slack)) : 0;
  const center = clamp(snapGrid(mid + jitter), round3(safeMin), round3(safeMax));

  const doorHeight = round3(Math.min(DOOR_HEIGHT, roomHeight - 0.25));
  return {
    id,
    roomA: roomA.id,
    roomB: roomB.id,
    x: edge.axis === "vertical" ? round3(edge.coord) : round3(center),
    z: edge.axis === "horizontal" ? round3(edge.coord) : round3(center),
    axis: edge.axis,
    width: DOOR_WIDTH,
    height: doorHeight,
    style,
  };
}

type Side = "north" | "south" | "east" | "west";

function computeAttachedRect(
  host: RoomRectSpec,
  side: Side,
  w: number,
  d: number,
  align: "center" | "start" | "end",
): { x0: number; z0: number; x1: number; z1: number } {
  const rw = snapGrid(w);
  const rd = snapGrid(d);
  if (side === "north" || side === "south") {
    let x0: number;
    if (align === "center") {
      x0 = snapGrid((host.x0 + host.x1 - rw) / 2);
    } else if (align === "start") {
      x0 = host.x0;
    } else {
      x0 = snapGrid(host.x1 - rw);
    }
    const z0 = side === "north" ? host.z1 : snapGrid(host.z0 - rd);
    return { x0: round3(x0), z0: round3(z0), x1: round3(x0 + rw), z1: round3(z0 + rd) };
  }
  let z0: number;
  if (align === "center") {
    z0 = snapGrid((host.z0 + host.z1 - rd) / 2);
  } else if (align === "start") {
    z0 = host.z0;
  } else {
    z0 = snapGrid(host.z1 - rd);
  }
  const x0 = side === "east" ? host.x1 : snapGrid(host.x0 - rw);
  return { x0: round3(x0), z0: round3(z0), x1: round3(x0 + rw), z1: round3(z0 + rd) };
}

function attachExteriorRoom(
  rooms: RoomRectSpec[],
  doors: DoorSpec[],
  hostCandidates: RoomRectSpec[],
  preferredSides: readonly Side[],
  id: string,
  kind: RoomKind,
  nameIndex: number,
  size: [number, number],
  roomHeight: number,
  tourOrder: number,
  rng: SeededRng,
  style: "open" | "arch" = "open",
): RoomRectSpec | null {
  const aligns: Array<"center" | "start" | "end"> = ["center", "start", "end"];
  const orientations: Array<[number, number]> =
    Math.abs(size[0] - size[1]) < 0.1 ? [size] : [size, [size[1], size[0]]];

  for (const host of hostCandidates) {
    for (const side of preferredSides) {
      for (const [w, d] of orientations) {
        for (const align of aligns) {
          const rect = computeAttachedRect(host, side, w, d, align);
          const edge = findSharedEdge(host, rect);
          if (!edge || edge.length < MIN_SHARED_EDGE - EPS) continue;
          if (rooms.some((r) => rectsOverlap(r, rect))) continue;

          const room: RoomRectSpec = {
            id,
            kind,
            name: buildRoomName(kind, nameIndex),
            x0: rect.x0,
            z0: rect.z0,
            x1: rect.x1,
            z1: rect.z1,
            height: round3(roomHeight),
            salonRows: 1,
            tourOrder,
          };
          const door = createDoorBetween(
            `door_${doors.length + 1}`,
            host,
            room,
            roomHeight,
            rng,
            style,
          );
          if (!door) continue;
          rooms.push(room);
          doors.push(door);
          return room;
        }
      }
    }
  }
  return null;
}

function computeRoomHops(rooms: RoomRectSpec[], doors: DoorSpec[], startId: string): Map<string, number> {
  const adj = new Map<string, string[]>();
  for (const r of rooms) adj.set(r.id, []);
  for (const d of doors) {
    adj.get(d.roomA)?.push(d.roomB);
    adj.get(d.roomB)?.push(d.roomA);
  }
  const dist = new Map<string, number>();
  dist.set(startId, 0);
  const queue: string[] = [startId];
  for (let i = 0; i < queue.length; i += 1) {
    const cur = queue[i]!;
    const h = dist.get(cur)!;
    for (const nxt of adj.get(cur) ?? []) {
      if (!dist.has(nxt)) {
        dist.set(nxt, h + 1);
        queue.push(nxt);
      }
    }
  }
  return dist;
}

/**
 * Builds the cozy single-room (merged lobby + mainHall) + nook (+ optional cinema) layout.
 */
function buildCozySingle(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  const rooms: RoomRectSpec[] = [];
  const doors: DoorSpec[] = [];

  const [lw, ld] = program.lobbySize;
  const lobby: RoomRectSpec = {
    id: "room_lobby",
    kind: "lobby",
    name: buildRoomName("lobby", 1, true),
    x0: round3(-snapGrid(lw / 2)),
    z0: 0,
    x1: round3(snapGrid(lw / 2)),
    z1: round3(snapGrid(ld)),
    height: round3(roomHeight),
    mergedMainHall: true,
    salonRows: 1,
    tourOrder: 0,
  };
  rooms.push(lobby);

  const sideOrder = rng.shuffle<Side>(["north", "east", "west"]);
  let cinemaOrder = 1000;
  for (let c = 0; c < program.cinemaCount; c += 1) {
    attachExteriorRoom(
      rooms,
      doors,
      [lobby, ...rooms.slice(1)],
      sideOrder,
      `room_cinema_${c + 1}`,
      "cinema",
      c + 1,
      program.cinemaSize,
      roomHeight,
      cinemaOrder++,
      rng,
      "arch",
    );
  }

  let nookOrder = 2000;
  for (let n = 0; n < program.nookCount; n += 1) {
    attachExteriorRoom(
      rooms,
      doors,
      [lobby, ...rooms.slice(1)],
      [...sideOrder, "south"],
      `room_nook_${n + 1}`,
      "nook",
      n + 1,
      program.nookSize,
      roomHeight,
      nookOrder++,
      rng,
      "open",
    );
  }

  return { rooms, doors };
}

interface GridCellPlacement {
  col: number;
  row: number;
  parentKey?: string;
}

/**
 * Places core rooms (hall + galleries) on an integer lattice (col, row) with cell pitch (cellW, cellD),
 * ensuring zero overlap and exact shared edges, then attaches lobby (south of hall), cinemas, and nooks.
 */
function buildFromGridPlan(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
  cells: GridCellPlacement[],
  extraEdges: Array<[string, string]>,
  tourKeys: string[],
): ShapeBuildResult {
  const rooms: RoomRectSpec[] = [];
  const doors: DoorSpec[] = [];

  const cellW = snapGrid(Math.max(program.hallSize[0], program.gallerySize[0]));
  const cellD = snapGrid(Math.max(program.hallSize[1], program.gallerySize[1]));
  const halfW = snapGrid(cellW / 2);

  const roomByKey = new Map<string, RoomRectSpec>();
  const tourRank = new Map<string, number>();
  tourKeys.forEach((k, idx) => tourRank.set(k, idx));

  let galleryIdx = 0;
  for (const cell of cells) {
    const key = `${cell.col},${cell.row}`;
    const isHall = cell.col === 0 && cell.row === 0;
    const x0 = round3(cell.col * cellW - halfW);
    const z0 = round3(cell.row * cellD);
    const x1 = round3(x0 + cellW);
    const z1 = round3(z0 + cellD);

    if (isHall) {
      const hall: RoomRectSpec = {
        id: "room_hall",
        kind: "hall",
        name: buildRoomName("hall", 1),
        x0,
        z0,
        x1,
        z1,
        height: round3(roomHeight),
        salonRows: program.salonRows,
        tourOrder: 1,
      };
      rooms.push(hall);
      roomByKey.set(key, hall);
    } else {
      galleryIdx += 1;
      const g: RoomRectSpec = {
        id: `room_gallery_${galleryIdx}`,
        kind: "gallery",
        name: buildRoomName("gallery", galleryIdx),
        x0,
        z0,
        x1,
        z1,
        height: round3(roomHeight),
        salonRows: program.salonRows,
        tourOrder: 10 + (tourRank.get(key) ?? galleryIdx),
      };
      rooms.push(g);
      roomByKey.set(key, g);
    }
  }

  const hall = roomByKey.get("0,0")!;

  // Attach Lobby directly South of Main Hall (hop 0 -> hop 1)
  const [lw, ld] = program.lobbySize;
  const lobbyHalf = snapGrid(Math.min(lw, cellW) / 2);
  const lobbyW = round3(lobbyHalf * 2);
  const lobbyD = round3(snapGrid(ld));
  const maxShift = Math.max(0, (cellW - lobbyW) / 2 - 0.2);
  const lobbyShift = maxShift > 0.2 ? snapGrid(rng.range(-Math.min(0.8, maxShift), Math.min(0.8, maxShift))) : 0;
  const lobby: RoomRectSpec = {
    id: "room_lobby",
    kind: "lobby",
    name: buildRoomName("lobby", 1),
    x0: round3(-lobbyHalf + lobbyShift),
    z0: round3(hall.z0 - lobbyD),
    x1: round3(lobbyHalf + lobbyShift),
    z1: round3(hall.z0),
    height: round3(roomHeight),
    salonRows: 1,
    tourOrder: 0,
  };
  rooms.unshift(lobby);

  const lobbyDoor = createDoorBetween("door_1", lobby, hall, roomHeight, rng, "arch");
  if (lobbyDoor) doors.push(lobbyDoor);

  const addedEdgeKeys = new Set<string>();
  const addDoorByKey = (kA: string, kB: string): void => {
    const pair = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
    if (addedEdgeKeys.has(pair)) return;
    const rA = roomByKey.get(kA);
    const rB = roomByKey.get(kB);
    if (!rA || !rB) return;
    const door = createDoorBetween(
      `door_${doors.length + 1}`,
      rA,
      rB,
      roomHeight,
      rng,
      rA.kind === "hall" || rB.kind === "hall" ? "arch" : "open",
    );
    if (door) {
      doors.push(door);
      addedEdgeKeys.add(pair);
    }
  };

  for (const cell of cells) {
    if (cell.parentKey) {
      addDoorByKey(cell.parentKey, `${cell.col},${cell.row}`);
    }
  }
  for (const [a, b] of extraEdges) {
    addDoorByKey(a, b);
  }

  // Attach Cinema(s) near the hub (sorted by lowest hop from lobby so max hops stay small)
  const hopsAfterCore = computeRoomHops(rooms, doors, lobby.id);
  const coreByHops = rooms
    .filter((r) => r.kind === "hall" || r.kind === "gallery")
    .sort((a, b) => (hopsAfterCore.get(a.id) ?? 99) - (hopsAfterCore.get(b.id) ?? 99) || a.tourOrder - b.tourOrder);

  const cinemaSides = rng.shuffle<Side>(["east", "west", "north", "south"]);
  for (let c = 0; c < program.cinemaCount; c += 1) {
    attachExteriorRoom(
      rooms,
      doors,
      coreByHops,
      cinemaSides,
      `room_cinema_${c + 1}`,
      "cinema",
      c + 1,
      program.cinemaSize,
      roomHeight,
      1000 + c,
      rng,
      "arch",
    );
  }

  // Attach Rest Nook(s) to galleries/hall (spread out across distinct hosts when nookCount > 1)
  const nookSides = rng.shuffle<Side>(["north", "west", "east", "south"]);
  const usedNookHosts = new Set<string>();
  for (let n = 0; n < program.nookCount; n += 1) {
    const hopsNow = computeRoomHops(rooms, doors, lobby.id);
    const candidates = rooms
      .filter((r) => r.kind === "gallery" || r.kind === "hall")
      .sort((a, b) => {
        const aUsed = usedNookHosts.has(a.id) ? 1 : 0;
        const bUsed = usedNookHosts.has(b.id) ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        const ha = hopsNow.get(a.id) ?? 99;
        const hb = hopsNow.get(b.id) ?? 99;
        // Prefer mid-hop galleries (hop 2-3) over deepest outer tips so nooks don't exceed hop caps
        return ha - hb || b.tourOrder - a.tourOrder;
      });

    const beforeCount = doors.length;
    const placed = attachExteriorRoom(
      rooms,
      doors,
      candidates,
      nookSides,
      `room_nook_${n + 1}`,
      "nook",
      n + 1,
      program.nookSize,
      roomHeight,
      2000 + n,
      rng,
      "open",
    );
    if (placed && doors.length > beforeCount) {
      usedNookHosts.add(doors[doors.length - 1]!.roomA);
    }
  }

  return { rooms, doors };
}

function buildCorridor(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  const cells: GridCellPlacement[] = [{ col: 0, row: 0 }];
  const occupied = new Set<string>(["0,0"]);
  const tourKeys: string[] = ["0,0"];

  const firstSide = rng.next() < 0.5 ? 1 : -1;
  const G = program.galleryCount;

  // Spine up to 3 galleries north: (0,1), (0,2), (0,3) -> hops 2, 3, 4
  const spineLen = Math.min(G, 3);
  for (let r = 1; r <= spineLen; r += 1) {
    const key = `0,${r}`;
    cells.push({ col: 0, row: r, parentKey: `0,${r - 1}` });
    occupied.add(key);
    tourKeys.push(key);
  }

  // Remaining galleries branch East/West off spine rooms (keeps hops <= 5)
  const branchCandidates: GridCellPlacement[] = [];
  for (let r = 0; r <= spineLen; r += 1) {
    branchCandidates.push({ col: firstSide, row: r, parentKey: `0,${r}` });
    branchCandidates.push({ col: -firstSide, row: r, parentKey: `0,${r}` });
  }
  for (let r = 0; r <= spineLen; r += 1) {
    branchCandidates.push({ col: firstSide * 2, row: r, parentKey: `${firstSide},${r}` });
    branchCandidates.push({ col: -firstSide * 2, row: r, parentKey: `${-firstSide},${r}` });
  }

  for (const cand of branchCandidates) {
    if (cells.length >= G + 1) break;
    const key = `${cand.col},${cand.row}`;
    if (occupied.has(key)) continue;
    cells.push(cand);
    occupied.add(key);
    tourKeys.push(key);
  }

  return buildFromGridPlan(program, roomHeight, rng, cells, [], tourKeys);
}

function buildLoop(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  const G = program.galleryCount;
  const dir = rng.next() < 0.5 ? 1 : -1; // clockwise vs counterclockwise loop

  // Special clean 5-room loop (Hall + 4 galleries) uses custom non-uniform top row so it's a true 5-room cycle
  if (G === 4) {
    return buildFiveRoomLoop(program, roomHeight, rng, dir);
  }

  // Ring coordinates starting at Hall (0,0)
  let ring: Array<[number, number]>;
  if (G <= 3) {
    // 2x2 closed ring (4 rooms)
    ring = [
      [0, 0],
      [dir, 0],
      [dir, 1],
      [0, 1],
    ];
  } else if (G <= 5) {
    // 3x2 closed ring (6 rooms)
    ring = [
      [0, 0],
      [dir, 0],
      [dir * 2, 0],
      [dir * 2, 1],
      [dir, 1],
      [0, 1],
    ];
  } else {
    // 3x3 hollow-courtyard closed ring (8 rooms)
    ring = [
      [0, 0],
      [dir, 0],
      [dir * 2, 0],
      [dir * 2, 1],
      [dir * 2, 2],
      [dir, 2],
      [0, 2],
      [0, 1],
    ];
  }

  const ringSlice = ring.slice(0, Math.min(ring.length, G + 1));
  const cells: GridCellPlacement[] = [];
  const occupied = new Set<string>();
  const tourKeys: string[] = [];
  const extraEdges: Array<[string, string]> = [];

  for (let i = 0; i < ringSlice.length; i += 1) {
    const [col, row] = ringSlice[i]!;
    const key = `${col},${row}`;
    const prev = i > 0 ? `${ringSlice[i - 1]![0]},${ringSlice[i - 1]![1]}` : undefined;
    cells.push({ col, row, parentKey: prev });
    occupied.add(key);
    tourKeys.push(key);
  }

  // Close the loop back to Hall (0,0) when the ring is complete
  if (ringSlice.length === ring.length) {
    const last = ringSlice[ringSlice.length - 1]!;
    extraEdges.push([`${last[0]},${last[1]}`, "0,0"]);
  }

  // If G > 7, attach extra galleries off outer ring edges (staying off (0,-1) lobby slot)
  if (cells.length < G + 1) {
    const dirs: Array<[number, number]> = [
      [0, 1],
      [dir, 0],
      [-dir, 0],
      [0, -1],
    ];
    for (const [rc, rr] of ringSlice) {
      for (const [dc, dr] of dirs) {
        if (cells.length >= G + 1) break;
        const nc = rc + dc;
        const nr = rr + dr;
        if (nc === 0 && (nr === -1 || nr === -2)) continue;
        // Keep central courtyard hollow on 3x3 ring unless needed
        const key = `${nc},${nr}`;
        if (occupied.has(key)) continue;
        cells.push({ col: nc, row: nr, parentKey: `${rc},${rr}` });
        occupied.add(key);
        tourKeys.push(key);
      }
      if (cells.length >= G + 1) break;
    }
  }

  return buildFromGridPlan(program, roomHeight, rng, cells, extraEdges, tourKeys);
}

function buildFiveRoomLoop(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
  dir: number,
): ShapeBuildResult {
  const rooms: RoomRectSpec[] = [];
  const doors: DoorSpec[] = [];
  const cw = snapGrid(Math.max(program.hallSize[0], program.gallerySize[0]));
  const cd = snapGrid(Math.max(program.hallSize[1], program.gallerySize[1]));
  const topW = snapGrid(cw * 1.5);

  const makeX = (startCol: number, width: number): [number, number] => {
    if (dir > 0) {
      const x0 = round3(startCol * cw - snapGrid(cw / 2));
      return [x0, round3(x0 + width)];
    }
    const x1 = round3(-startCol * cw + snapGrid(cw / 2));
    return [round3(x1 - width), x1];
  };

  const [hx0, hx1] = makeX(0, cw);
  const hall: RoomRectSpec = {
    id: "room_hall",
    kind: "hall",
    name: buildRoomName("hall", 1),
    x0: hx0,
    z0: 0,
    x1: hx1,
    z1: round3(cd),
    height: round3(roomHeight),
    salonRows: program.salonRows,
    tourOrder: 1,
  };

  const [g1x0, g1x1] = makeX(1, cw);
  const g1: RoomRectSpec = {
    id: "room_gallery_1",
    kind: "gallery",
    name: buildRoomName("gallery", 1),
    x0: g1x0,
    z0: 0,
    x1: g1x1,
    z1: round3(cd),
    height: round3(roomHeight),
    salonRows: program.salonRows,
    tourOrder: 10,
  };

  const [g2x0, g2x1] = makeX(2, cw);
  const g2: RoomRectSpec = {
    id: "room_gallery_2",
    kind: "gallery",
    name: buildRoomName("gallery", 2),
    x0: g2x0,
    z0: 0,
    x1: g2x1,
    z1: round3(cd),
    height: round3(roomHeight),
    salonRows: program.salonRows,
    tourOrder: 11,
  };

  const [g3x0, g3x1] = makeX(1.5, topW);
  const g3: RoomRectSpec = {
    id: "room_gallery_3",
    kind: "gallery",
    name: buildRoomName("gallery", 3),
    x0: g3x0,
    z0: round3(cd),
    x1: g3x1,
    z1: round3(cd * 2),
    height: round3(roomHeight),
    salonRows: program.salonRows,
    tourOrder: 12,
  };

  const [g4x0, g4x1] = makeX(0, topW);
  const g4: RoomRectSpec = {
    id: "room_gallery_4",
    kind: "gallery",
    name: buildRoomName("gallery", 4),
    x0: g4x0,
    z0: round3(cd),
    x1: g4x1,
    z1: round3(cd * 2),
    height: round3(roomHeight),
    salonRows: program.salonRows,
    tourOrder: 13,
  };

  const [lw, ld] = program.lobbySize;
  const lobbyHalf = snapGrid(Math.min(lw, cw) / 2);
  const lobby: RoomRectSpec = {
    id: "room_lobby",
    kind: "lobby",
    name: buildRoomName("lobby", 1),
    x0: round3(-lobbyHalf),
    z0: round3(-snapGrid(ld)),
    x1: round3(lobbyHalf),
    z1: 0,
    height: round3(roomHeight),
    salonRows: 1,
    tourOrder: 0,
  };

  rooms.push(lobby, hall, g1, g2, g3, g4);
  const pairs: Array<[RoomRectSpec, RoomRectSpec, "open" | "arch"]> = [
    [lobby, hall, "arch"],
    [hall, g1, "arch"],
    [g1, g2, "open"],
    [g2, g3, "open"],
    [g3, g4, "open"],
    [g4, hall, "arch"],
  ];
  for (const [a, b, style] of pairs) {
    const d = createDoorBetween(`door_${doors.length + 1}`, a, b, roomHeight, rng, style);
    if (d) doors.push(d);
  }

  const sides = rng.shuffle<Side>(["north", "east", "west", "south"]);
  for (let c = 0; c < program.cinemaCount; c += 1) {
    attachExteriorRoom(
      rooms,
      doors,
      [hall, g1, g4, g2, g3],
      sides,
      `room_cinema_${c + 1}`,
      "cinema",
      c + 1,
      program.cinemaSize,
      roomHeight,
      1000 + c,
      rng,
      "arch",
    );
  }
  for (let n = 0; n < program.nookCount; n += 1) {
    attachExteriorRoom(
      rooms,
      doors,
      [g4, g3, g1, g2, hall],
      sides,
      `room_nook_${n + 1}`,
      "nook",
      n + 1,
      program.nookSize,
      roomHeight,
      2000 + n,
      rng,
      "open",
    );
  }

  return { rooms, doors };
}

function buildHubSpoke(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  const cells: GridCellPlacement[] = [{ col: 0, row: 0 }];
  const occupied = new Set<string>(["0,0"]);
  const G = program.galleryCount;

  // Deterministic radial arm ordering (North, East, West) shuffled by seed
  type ArmId = "N" | "E" | "W";
  const arms = rng.shuffle<ArmId>(["N", "E", "W"]);

  // Build candidate rings around the hub in tree-wing order so each arm expands cleanly outward
  const armCandidates: Record<ArmId, GridCellPlacement[]> = {
    N: [
      { col: 0, row: 1, parentKey: "0,0" },
      { col: 0, row: 2, parentKey: "0,1" },
      { col: -1, row: 2, parentKey: "0,2" },
      { col: 1, row: 2, parentKey: "0,2" },
      { col: 0, row: 3, parentKey: "0,2" },
      { col: -1, row: 3, parentKey: "0,3" },
      { col: 1, row: 3, parentKey: "0,3" },
      { col: -2, row: 2, parentKey: "-1,2" },
      { col: 2, row: 2, parentKey: "1,2" },
      { col: 0, row: 4, parentKey: "0,3" },
    ],
    E: [
      { col: 1, row: 0, parentKey: "0,0" },
      { col: 2, row: 0, parentKey: "1,0" },
      { col: 1, row: 1, parentKey: "1,0" },
      { col: 1, row: -1, parentKey: "1,0" },
      { col: 2, row: 1, parentKey: "2,0" },
      { col: 2, row: -1, parentKey: "2,0" },
      { col: 3, row: 0, parentKey: "2,0" },
      { col: 1, row: -2, parentKey: "1,-1" },
      { col: 3, row: 1, parentKey: "3,0" },
      { col: 3, row: -1, parentKey: "3,0" },
      { col: 2, row: -2, parentKey: "2,-1" },
      { col: 4, row: 0, parentKey: "3,0" },
    ],
    W: [
      { col: -1, row: 0, parentKey: "0,0" },
      { col: -2, row: 0, parentKey: "-1,0" },
      { col: -1, row: 1, parentKey: "-1,0" },
      { col: -1, row: -1, parentKey: "-1,0" },
      { col: -2, row: 1, parentKey: "-2,0" },
      { col: -2, row: -1, parentKey: "-2,0" },
      { col: -3, row: 0, parentKey: "-2,0" },
      { col: -1, row: -2, parentKey: "-1,-1" },
      { col: -3, row: 1, parentKey: "-3,0" },
      { col: -3, row: -1, parentKey: "-3,0" },
      { col: -2, row: -2, parentKey: "-2,-1" },
      { col: -4, row: 0, parentKey: "-3,0" },
    ],
  };

  // Interleave across the 3 arms round-robin so wings stay balanced and hops minimal
  const pickedByArm: Record<ArmId, string[]> = { N: [], E: [], W: [] };
  const armCursor: Record<ArmId, number> = { N: 0, E: 0, W: 0 };

  let progress = true;
  while (cells.length < G + 1 && progress) {
    progress = false;
    for (const arm of arms) {
      if (cells.length >= G + 1) break;
      const list = armCandidates[arm];
      while (armCursor[arm] < list.length) {
        const cand = list[armCursor[arm]++]!;
        const key = `${cand.col},${cand.row}`;
        if (!occupied.has(key) && cand.parentKey && occupied.has(cand.parentKey)) {
          cells.push(cand);
          occupied.add(key);
          pickedByArm[arm].push(key);
          progress = true;
          break;
        }
      }
    }
  }

  // Fallback BFS expansion if campus needs even more cells than prelisted arms
  if (cells.length < G + 1) {
    expandBfsCells(cells, occupied, G + 1);
  }

  // Walking tour visits Hall, then arm 1 completely, then arm 2, then arm 3
  const tourKeys: string[] = ["0,0"];
  for (const arm of arms) {
    tourKeys.push(...pickedByArm[arm]);
  }
  for (const c of cells) {
    const k = `${c.col},${c.row}`;
    if (!tourKeys.includes(k)) tourKeys.push(k);
  }

  return buildFromGridPlan(program, roomHeight, rng, cells, [], tourKeys);
}

function buildGrid(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  const cells: GridCellPlacement[] = [{ col: 0, row: 0 }];
  const occupied = new Set<string>(["0,0"]);
  const G = program.galleryCount;

  expandBfsCells(cells, occupied, G + 1, rng);

  // Add selective cross-doors in grid layout so visitors have multiple paths while keeping <= 3 doors/gallery
  const doorDegree = new Map<string, number>();
  for (const c of cells) {
    const k = `${c.col},${c.row}`;
    doorDegree.set(k, 0);
  }
  for (const c of cells) {
    if (c.parentKey) {
      const k = `${c.col},${c.row}`;
      doorDegree.set(k, (doorDegree.get(k) ?? 0) + 1);
      doorDegree.set(c.parentKey, (doorDegree.get(c.parentKey) ?? 0) + 1);
    }
  }

  const extraEdges: Array<[string, string]> = [];
  const treePairs = new Set<string>();
  for (const c of cells) {
    if (c.parentKey) {
      const k = `${c.col},${c.row}`;
      treePairs.add(k < c.parentKey ? `${k}|${c.parentKey}` : `${c.parentKey}|${k}`);
    }
  }

  for (const c of cells) {
    const k = `${c.col},${c.row}`;
    const neighbors = [
      `${c.col + 1},${c.row}`,
      `${c.col},${c.row + 1}`,
    ];
    for (const nk of neighbors) {
      if (!occupied.has(nk)) continue;
      const pair = k < nk ? `${k}|${nk}` : `${nk}|${k}`;
      if (treePairs.has(pair)) continue;
      const degA = doorDegree.get(k) ?? 0;
      const degB = doorDegree.get(nk) ?? 0;
      const maxA = k === "0,0" ? 4 : 3;
      const maxB = nk === "0,0" ? 4 : 3;
      if (degA < maxA && degB < maxB) {
        extraEdges.push([k, nk]);
        treePairs.add(pair);
        doorDegree.set(k, degA + 1);
        doorDegree.set(nk, degB + 1);
      }
    }
  }

  // Tour order: snake row-by-row from Hall outward
  const tourKeys = cells
    .map((c) => ({ key: `${c.col},${c.row}`, col: c.col, row: c.row }))
    .sort((a, b) => {
      if (a.key === "0,0") return -1;
      if (b.key === "0,0") return 1;
      if (a.row !== b.row) return a.row - b.row;
      return a.row % 2 === 0 ? a.col - b.col : b.col - a.col;
    })
    .map((x) => x.key);

  return buildFromGridPlan(program, roomHeight, rng, cells, extraEdges, tourKeys);
}

function expandBfsCells(
  cells: GridCellPlacement[],
  occupied: Set<string>,
  targetCount: number,
  rng?: SeededRng,
): void {
  const baseDirs: Array<[number, number]> = [
    [0, 1],
    [1, 0],
    [-1, 0],
    [0, -1],
  ];
  const dirs = rng ? rng.shuffle(baseDirs) : baseDirs;

  // Compact concentric expansion prioritized by Manhattan + Euclidean distance from (0,0)
  const frontier: Array<{ col: number; row: number; parentKey: string; dist: number; seq: number }> = [];
  const inFrontier = new Set<string>();
  let seq = 0;

  const pushNeighbors = (col: number, row: number): void => {
    const pk = `${col},${row}`;
    for (const [dc, dr] of dirs) {
      const nc = col + dc;
      const nr = row + dr;
      // Reserve (0,-1) and (0,-2) for Lobby south of Hall
      if (nc === 0 && (nr === -1 || nr === -2)) continue;
      const key = `${nc},${nr}`;
      if (occupied.has(key) || inFrontier.has(key)) continue;
      inFrontier.add(key);
      const dist = Math.abs(nc) + Math.abs(nr) + 0.15 * Math.hypot(nc, nr);
      frontier.push({ col: nc, row: nr, parentKey: pk, dist, seq: seq++ });
    }
  };

  for (const c of cells) {
    pushNeighbors(c.col, c.row);
  }

  while (cells.length < targetCount && frontier.length > 0) {
    frontier.sort((a, b) => a.dist - b.dist || a.seq - b.seq);
    const next = frontier.shift()!;
    const key = `${next.col},${next.row}`;
    if (occupied.has(key)) continue;
    cells.push({ col: next.col, row: next.row, parentKey: next.parentKey });
    occupied.add(key);
    pushNeighbors(next.col, next.row);
  }
}

export function buildShapeRooms(
  program: RoomProgram,
  roomHeight: number,
  rng: SeededRng,
): ShapeBuildResult {
  if (program.mergedCozyLobby || program.shape === "single") {
    return buildCozySingle(program, roomHeight, rng);
  }
  if (program.shape === "corridor") {
    return buildCorridor(program, roomHeight, rng);
  }
  if (program.shape === "loop") {
    return buildLoop(program, roomHeight, rng);
  }
  if (program.shape === "hubSpoke") {
    return buildHubSpoke(program, roomHeight, rng);
  }
  return buildGrid(program, roomHeight, rng);
}
