import type { MuseumCollider, MuseumLayout } from "@our-museum/shared";
import { round3 } from "./prng.js";
import {
  OCCUPANCY_GRID_CELL,
  PLAYER_CAPSULE_RADIUS,
  SLOT_VIEWING_CLEARANCE,
  type LayoutStats,
} from "./types.js";

const DEG_TO_RAD = Math.PI / 180;
const PLAYER_HEIGHT = 1.75;

export interface ReachabilityReport {
  allRoomsReachable: boolean;
  allRoomsPhysicallyReachable: boolean;
  physicallyUnreachableRoomIds: string[];
  maxHopsFromLobby: number;
  roomHops: Record<string, number>;
  hostSpawnReachable: boolean;
  guestSpawnReachable: boolean;
  allSlotsReachable: boolean;
  unreachableSlotIds: string[];
  trueWalkPathM: number;
}

function pointInExpandedColliderXZ(
  px: number,
  pz: number,
  c: MuseumCollider,
  radius: number,
): boolean {
  const rad = c.rotationY * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - c.center[0];
  const dz = pz - c.center[2];
  // Local space matching Phase 1 collision.ts worldToBoxLocal
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const hx = c.size[0] * 0.5;
  const hz = c.size[2] * 0.5;
  const cx = Math.max(-hx, Math.min(hx, lx));
  const cz = Math.max(-hz, Math.min(hz, lz));
  const ddx = lx - cx;
  const ddz = lz - cz;
  return ddx * ddx + ddz * ddz < radius * radius;
}

/**
 * Verifies door-graph BFS reachability AND real shortest walking distance on a 0.2m
 * capsule-dilated (0.34m radius) occupancy grid from lobby host spawn to every slot's
 * 1.5m viewing point.
 */
export function verifyLayoutReachability(layout: MuseumLayout): ReachabilityReport {
  // 1. BFS door graph hops from lobby
  const lobby = layout.rooms.find((r) => r.kind === "lobby") ?? layout.rooms[0];
  const adj = new Map<string, string[]>();
  for (const r of layout.rooms) adj.set(r.id, []);
  for (const d of layout.doors) {
    const [a, b] = d.roomIds;
    if (a && b) {
      adj.get(a)?.push(b);
      adj.get(b)?.push(a);
    }
  }

  const hops = new Map<string, number>();
  if (lobby) {
    hops.set(lobby.id, 0);
    const q: string[] = [lobby.id];
    for (let i = 0; i < q.length; i += 1) {
      const cur = q[i]!;
      const h = hops.get(cur)!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!hops.has(nxt)) {
          hops.set(nxt, h + 1);
          q.push(nxt);
        }
      }
    }
  }

  const roomHops: Record<string, number> = {};
  let maxHopsFromLobby = 0;
  for (const r of layout.rooms) {
    const h = hops.get(r.id);
    if (h !== undefined) {
      roomHops[r.id] = h;
      if (h > maxHopsFromLobby) maxHopsFromLobby = h;
    }
  }
  const allRoomsReachable = hops.size === layout.rooms.length;

  // 2. Build 0.2m capsule-dilated occupancy grid
  const cell = OCCUPANCY_GRID_CELL;
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  const roomBoxes: Array<{ x0: number; z0: number; x1: number; z1: number }> = [];
  for (const r of layout.rooms) {
    let rx0 = Number.POSITIVE_INFINITY;
    let rz0 = Number.POSITIVE_INFINITY;
    let rx1 = Number.NEGATIVE_INFINITY;
    let rz1 = Number.NEGATIVE_INFINITY;
    for (const [fx, fz] of r.footprint) {
      if (fx < rx0) rx0 = fx;
      if (fz < rz0) rz0 = fz;
      if (fx > rx1) rx1 = fx;
      if (fz > rz1) rz1 = fz;
    }
    roomBoxes.push({ x0: rx0, z0: rz0, x1: rx1, z1: rz1 });
    if (rx0 < minX) minX = rx0;
    if (rz0 < minZ) minZ = rz0;
    if (rx1 > maxX) maxX = rx1;
    if (rz1 > maxZ) maxZ = rz1;
  }

  const pad = 0.6;
  const originX = Math.floor((minX - pad) / cell) * cell;
  const originZ = Math.floor((minZ - pad) / cell) * cell;
  const cols = Math.ceil((maxX + pad - originX) / cell) + 1;
  const rows = Math.ceil((maxZ + pad - originZ) / cell) + 1;
  const totalCells = cols * rows;

  const walkable = new Uint8Array(totalCells);

  const toGridX = (wx: number): number => Math.floor((wx - originX) / cell);
  const toGridZ = (wz: number): number => Math.floor((wz - originZ) / cell);

  // Mark room interiors walkable
  for (const rb of roomBoxes) {
    const gx0 = Math.max(0, toGridX(rb.x0));
    const gx1 = Math.min(cols - 1, toGridX(rb.x1));
    const gz0 = Math.max(0, toGridZ(rb.z0));
    const gz1 = Math.min(rows - 1, toGridZ(rb.z1));
    for (let gz = gz0; gz <= gz1; gz += 1) {
      const wz = originZ + (gz + 0.5) * cell;
      if (wz < rb.z0 - 1e-5 || wz > rb.z1 + 1e-5) continue;
      const rowOff = gz * cols;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const wx = originX + (gx + 0.5) * cell;
        if (wx >= rb.x0 - 1e-5 && wx <= rb.x1 + 1e-5) {
          walkable[rowOff + gx] = 1;
        }
      }
    }
  }

  // Carve out blocking colliders (bottomY < PLAYER_HEIGHT) dilated by PLAYER_CAPSULE_RADIUS
  const radius = PLAYER_CAPSULE_RADIUS;
  for (const c of layout.colliders) {
    const bottomY = c.center[1] - c.size[1] * 0.5;
    const topY = c.center[1] + c.size[1] * 0.5;
    if (bottomY >= PLAYER_HEIGHT - 1e-4 || topY <= 1e-4) continue;

    const rad = c.rotationY * DEG_TO_RAD;
    const absCos = Math.abs(Math.cos(rad));
    const absSin = Math.abs(Math.sin(rad));
    const hx = c.size[0] * 0.5;
    const hz = c.size[2] * 0.5;
    const worldHalfX = hx * absCos + hz * absSin + radius;
    const worldHalfZ = hx * absSin + hz * absCos + radius;

    const gx0 = Math.max(0, toGridX(c.center[0] - worldHalfX));
    const gx1 = Math.min(cols - 1, toGridX(c.center[0] + worldHalfX));
    const gz0 = Math.max(0, toGridZ(c.center[2] - worldHalfZ));
    const gz1 = Math.min(rows - 1, toGridZ(c.center[2] + worldHalfZ));

    for (let gz = gz0; gz <= gz1; gz += 1) {
      const wz = originZ + (gz + 0.5) * cell;
      const rowOff = gz * cols;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        if (walkable[rowOff + gx] === 0) continue;
        const wx = originX + (gx + 0.5) * cell;
        if (pointInExpandedColliderXZ(wx, wz, c, radius)) {
          walkable[rowOff + gx] = 0;
        }
      }
    }
  }

  // 3. 8-connected Dijkstra using flat typed-array binary min-heap (Float64 + visited bitmap)
  const dist = new Float64Array(totalCells);
  dist.fill(Number.POSITIVE_INFINITY);
  const visited = new Uint8Array(totalCells);

  const hostSpawn = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];
  const guestSpawn = layout.spawnPoints.find((s) => s.role === "guest") ?? layout.spawnPoints[1];

  const getCellIdx = (wx: number, wz: number): number => {
    const gx = toGridX(wx);
    const gz = toGridZ(wz);
    if (gx < 0 || gx >= cols || gz < 0 || gz >= rows) return -1;
    return gz * cols + gx;
  };

  const hostIdx = hostSpawn ? getCellIdx(hostSpawn.position[0], hostSpawn.position[2]) : -1;
  const hostSpawnReachable = hostIdx >= 0 && walkable[hostIdx] === 1;

  if (hostSpawnReachable) {
    // Dynamic typed-array min-heap
    let cap = Math.max(1024, Math.min(totalCells, 16384));
    let heapNode = new Int32Array(cap);
    let heapDist = new Float64Array(cap);
    let heapSize = 0;

    const push = (node: number, d: number): void => {
      if (heapSize >= cap) {
        cap *= 2;
        const nextNode = new Int32Array(cap);
        const nextDist = new Float64Array(cap);
        nextNode.set(heapNode);
        nextDist.set(heapDist);
        heapNode = nextNode;
        heapDist = nextDist;
      }
      let i = heapSize++;
      heapNode[i] = node;
      heapDist[i] = d;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heapDist[parent]! <= heapDist[i]!) break;
        const tn = heapNode[parent]!;
        const td = heapDist[parent]!;
        heapNode[parent] = heapNode[i]!;
        heapDist[parent] = heapDist[i]!;
        heapNode[i] = tn;
        heapDist[i] = td;
        i = parent;
      }
    };

    const popNode = (): { node: number; d: number } => {
      const node = heapNode[0]!;
      const d = heapDist[0]!;
      heapSize -= 1;
      if (heapSize > 0) {
        heapNode[0] = heapNode[heapSize]!;
        heapDist[0] = heapDist[heapSize]!;
        let i = 0;
        while (true) {
          const left = (i << 1) + 1;
          const right = left + 1;
          let smallest = i;
          if (left < heapSize && heapDist[left]! < heapDist[smallest]!) smallest = left;
          if (right < heapSize && heapDist[right]! < heapDist[smallest]!) smallest = right;
          if (smallest === i) break;
          const tn = heapNode[i]!;
          const td = heapDist[i]!;
          heapNode[i] = heapNode[smallest]!;
          heapDist[i] = heapDist[smallest]!;
          heapNode[smallest] = tn;
          heapDist[smallest] = td;
          i = smallest;
        }
      }
      return { node, d };
    };

    dist[hostIdx] = 0;
    push(hostIdx, 0);

    const cardCost = cell;
    const diagCost = cell * Math.SQRT2;
    const dxs = [1, -1, 0, 0, 1, 1, -1, -1];
    const dzs = [0, 0, 1, -1, 1, -1, 1, -1];

    while (heapSize > 0) {
      const { node, d } = popNode();
      if (visited[node] === 1) continue;
      visited[node] = 1;
      const gx = node % cols;
      const gz = (node - gx) / cols;

      for (let k = 0; k < 8; k += 1) {
        const dx = dxs[k]!;
        const dz = dzs[k]!;
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nx >= cols || nz < 0 || nz >= rows) continue;
        const nIdx = nz * cols + nx;
        if (walkable[nIdx] === 0 || visited[nIdx] === 1) continue;

        // Disallow diagonal corner cutting across blocked cells
        if (k >= 4) {
          if (walkable[gz * cols + nx] === 0 || walkable[nz * cols + gx] === 0) continue;
        }

        const nd = d + (k < 4 ? cardCost : diagCost);
        if (nd + 1e-9 < dist[nIdx]!) {
          dist[nIdx] = nd;
          push(nIdx, nd);
        }
      }
    }
  }

  const guestIdx = guestSpawn ? getCellIdx(guestSpawn.position[0], guestSpawn.position[2]) : -1;
  const guestSpawnReachable =
    guestIdx >= 0 && walkable[guestIdx] === 1 && Number.isFinite(dist[guestIdx]!);

  // 4. Verify every room is physically reachable on the 0.2m capsule-dilated occupancy grid
  const physicallyUnreachableRoomIds: string[] = [];
  for (let i = 0; i < layout.rooms.length; i += 1) {
    const r = layout.rooms[i]!;
    const rb = roomBoxes[i]!;
    const gx0 = Math.max(0, toGridX(rb.x0 + radius));
    const gx1 = Math.min(cols - 1, toGridX(rb.x1 - radius));
    const gz0 = Math.max(0, toGridZ(rb.z0 + radius));
    const gz1 = Math.min(rows - 1, toGridZ(rb.z1 - radius));
    let roomReached = false;
    for (let gz = gz0; gz <= gz1 && !roomReached; gz += 1) {
      const rowOff = gz * cols;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        const idx = rowOff + gx;
        if (walkable[idx] === 1 && Number.isFinite(dist[idx]!)) {
          roomReached = true;
          break;
        }
      }
    }
    if (!roomReached) {
      physicallyUnreachableRoomIds.push(r.id);
    }
  }
  const allRoomsPhysicallyReachable = physicallyUnreachableRoomIds.length === 0;

  // 5. Check every slot's 1.5m viewing standing point and record true max walking path
  const unreachableSlotIds: string[] = [];
  let trueWalkPathM = 0;

  for (const s of layout.slots) {
    const rad = s.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rad);
    const nz = Math.cos(rad);
    const standX = s.position[0] + nx * SLOT_VIEWING_CLEARANCE;
    const standZ = s.position[2] + nz * SLOT_VIEWING_CLEARANCE;
    const idx = getCellIdx(standX, standZ);
    const d = idx >= 0 ? dist[idx]! : Number.POSITIVE_INFINITY;

    // Also verify clear viewing corridor at 0.75m in front of the slot (no bench/wall blocking view)
    const midIdx = getCellIdx(
      s.position[0] + nx * (SLOT_VIEWING_CLEARANCE * 0.5),
      s.position[2] + nz * (SLOT_VIEWING_CLEARANCE * 0.5),
    );
    const midClear = midIdx >= 0 && walkable[midIdx] === 1;

    if (!Number.isFinite(d) || !midClear) {
      unreachableSlotIds.push(s.id);
    } else if (d > trueWalkPathM) {
      trueWalkPathM = d;
    }
  }

  return {
    allRoomsReachable,
    allRoomsPhysicallyReachable,
    physicallyUnreachableRoomIds,
    maxHopsFromLobby,
    roomHops,
    hostSpawnReachable,
    guestSpawnReachable,
    allSlotsReachable: unreachableSlotIds.length === 0,
    unreachableSlotIds,
    trueWalkPathM: round3(trueWalkPathM),
  };
}

export function computeLayoutStats(
  layout: MuseumLayout,
  reachability?: ReachabilityReport,
): LayoutStats {
  const reach = reachability ?? verifyLayoutReachability(layout);

  let floorAreaM2 = 0;
  for (const r of layout.rooms) {
    // Polygon shoelace area (exact for axis-aligned rectangles and polygons)
    let area2 = 0;
    const pts = r.footprint;
    for (let i = 0; i < pts.length; i += 1) {
      const [x1, z1] = pts[i]!;
      const [x2, z2] = pts[(i + 1) % pts.length]!;
      area2 += x1 * z2 - x2 * z1;
    }
    floorAreaM2 += Math.abs(area2) * 0.5;
  }

  let totalWallLengthM = 0;
  for (const w of layout.walls) {
    totalWallLengthM += Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
  }

  const slotsByKind = { image: 0, video: 0, text: 0, any: 0 };
  let salonEnabled = false;
  for (const s of layout.slots) {
    slotsByKind[s.kind] += 1;
    if (s.row === 1) salonEnabled = true;
  }

  return {
    tier: layout.generation.tier,
    shape: layout.generation.shape,
    roomCount: layout.rooms.length,
    wallCount: layout.walls.length,
    doorCount: layout.doors.length,
    colliderCount: layout.colliders.length,
    propCount: (layout.props ?? []).length,
    slotCount: layout.slots.length,
    slotsByKind,
    floorAreaM2: round3(floorAreaM2),
    totalWallLengthM: round3(totalWallLengthM),
    maxHopsFromLobby: reach.maxHopsFromLobby,
    trueWalkPathM: reach.trueWalkPathM,
    salonEnabled,
    allRoomsReachable: reach.allRoomsReachable,
    allRoomsPhysicallyReachable: reach.allRoomsPhysicallyReachable,
    allSlotsReachable: reach.allSlotsReachable,
  };
}
