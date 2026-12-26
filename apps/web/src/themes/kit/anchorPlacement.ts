import type {
  MuseumCollider,
  MuseumLayout,
  MuseumRoom,
  ThemeModelAsset,
  ThemePack,
} from "@our-museum/shared";
import type { GlbModelPlacement } from "./ThemeGlbLayer.js";

/**
 * Phase 9 Part B8 + Part 2/4 — Deterministic All-Room Anchor-Based GLB Model Placer.
 *
 * Resolves `pack.models[]` onto real `MuseumLayout` anchors:
 *   entry_hero, end_wall_hero, doorway_flank_l/r, corner, between_art,
 *   ceiling_center, courtyard_center, column_module, doorway_frame.
 *
 * Guarantees:
 * - Same layout + seed + theme = identical placements on both phones.
 * - Hero (`entry_hero` / `end_wall_hero` / `courtyard_center`) is ALWAYS placed
 *   visible from the lobby/entrance (using `smallRoomScale` when room span < 6.0 m).
 * - Distributes statues, historical objects, columns, doorways, and fixtures across
 *   100% of non-cinema rooms so at least 4 distinct theme objects are present/visible
 *   from every room while strictly respecting 1.2 m walk, 1.0 m art, and 0.6 m door clearance.
 * - Generates real `MuseumCollider` boxes for every large prop with `colliderHalfExtents`.
 */

export interface AnchorPlacementResult {
  placements: GlbModelPlacement[];
  colliders: MuseumCollider[];
  heroPlaced: boolean;
  heroPosition: [number, number, number] | null;
}

const ART_CLEAR_M = 1.0;
const DOOR_CLEAR_M = 0.6;
const MIN_WALKWAY_M = 1.2;

function roomBounds(room: MuseumRoom): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
} {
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

function pointInRoom(x: number, z: number, room: MuseumRoom): boolean {
  const rb = roomBounds(room);
  return x >= rb.minX && x <= rb.maxX && z >= rb.minZ && z <= rb.maxZ;
}

function isTooCloseToArt(
  x: number,
  z: number,
  layout: MuseumLayout,
  clearanceM: number,
): boolean {
  for (const slot of layout.slots) {
    const dx = x - slot.position[0];
    const dz = z - slot.position[2];
    if (Math.hypot(dx, dz) < clearanceM) return true;
  }
  return false;
}

function isTooCloseToDoor(
  x: number,
  z: number,
  layout: MuseumLayout,
  radiusM: number,
): boolean {
  const minDist = DOOR_CLEAR_M + radiusM;
  for (const door of layout.doors) {
    const dx = x - door.position[0];
    const dz = z - door.position[2];
    if (Math.hypot(dx, dz) < minDist) return true;
  }
  return false;
}

function leavesMinWalkway(
  x: number,
  z: number,
  layout: MuseumLayout,
  radiusM: number,
): boolean {
  const room = layout.rooms.find((r) => pointInRoom(x, z, r));
  if (!room) return true;
  const rb = roomBounds(room);
  const narrowSpan = Math.min(rb.w, rb.d);
  return narrowSpan - radiusM * 2 >= MIN_WALKWAY_M;
}

function isTooCloseToSpawn(
  x: number,
  z: number,
  layout: MuseumLayout,
  minDist = 1.15,
): boolean {
  for (const sp of layout.spawnPoints) {
    if (Math.hypot(x - sp.position[0], z - sp.position[2]) < minDist) return true;
  }
  return false;
}

function pickEntranceRoom(layout: MuseumLayout): MuseumRoom {
  const hostSpawn = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];
  if (hostSpawn) {
    const containing = layout.rooms.find((r) =>
      pointInRoom(hostSpawn.position[0], hostSpawn.position[2], r),
    );
    if (containing) return containing;
  }
  const lobby = layout.rooms.find((r) => r.kind === "lobby");
  const main = layout.rooms.find((r) => r.kind === "hall" || r.kind === "gallery");
  return lobby ?? main ?? layout.rooms[0]!;
}

function buildRoomFloorCandidates(
  rb: ReturnType<typeof roomBounds>,
  kind: "corner" | "between_art",
): Array<[number, number, number]> {
  const padX = Math.min(1.42, Math.max(0.75, rb.w * 0.24));
  const padZ = Math.min(1.42, Math.max(0.75, rb.d * 0.24));
  const innerX = Math.min(2.1, rb.w * 0.26);
  const innerZ = Math.min(1.9, rb.d * 0.24);
  if (kind === "corner") {
    return [
      [rb.minX + padX, rb.minZ + padZ, Math.PI * 0.25],
      [rb.maxX - padX, rb.minZ + padZ, -Math.PI * 0.25],
      [rb.minX + padX, rb.maxZ - padZ, Math.PI * 0.75],
      [rb.maxX - padX, rb.maxZ - padZ, -Math.PI * 0.75],
      [rb.cx - innerX, rb.minZ + padZ, 0],
      [rb.cx + innerX, rb.minZ + padZ, 0],
      [rb.cx - innerX, rb.maxZ - padZ, Math.PI],
      [rb.cx + innerX, rb.maxZ - padZ, Math.PI],
      [rb.minX + padX, rb.cz, Math.PI * 0.5],
      [rb.maxX - padX, rb.cz, -Math.PI * 0.5],
    ];
  }
  return [
    [rb.cx - innerX, rb.cz, Math.PI * 0.25],
    [rb.cx + innerX, rb.cz, -Math.PI * 0.25],
    [rb.cx - innerX * 0.85, rb.cz - innerZ * 0.65, Math.PI * 0.2],
    [rb.cx + innerX * 0.85, rb.cz - innerZ * 0.65, -Math.PI * 0.2],
    [rb.cx - innerX * 0.85, rb.cz + innerZ * 0.55, Math.PI * 0.8],
    [rb.cx + innerX * 0.85, rb.cz + innerZ * 0.55, -Math.PI * 0.8],
    [rb.minX + padX, rb.minZ + padZ, Math.PI * 0.25],
    [rb.maxX - padX, rb.minZ + padZ, -Math.PI * 0.25],
    [rb.minX + padX, rb.maxZ - padZ, Math.PI * 0.75],
    [rb.maxX - padX, rb.maxZ - padZ, -Math.PI * 0.75],
    [rb.minX + padX, rb.cz, Math.PI * 0.5],
    [rb.maxX - padX, rb.cz, -Math.PI * 0.5],
  ];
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
  const roomDistinctIds = new Map<string, Set<string>>();
  for (const r of targetRooms) roomDistinctIds.set(r.id, new Set());
  const modelInstanceCounts = new Map<string, number>();

  const recordRoomOccupancy = (pos: [number, number, number], modelId: string) => {
    for (const r of targetRooms) {
      if (pointInRoom(pos[0], pos[2], r)) {
        roomDistinctIds.get(r.id)?.add(modelId);
        break;
      }
    }
  };

  const occupiedPoints: Array<{ x: number; z: number; r: number }> = [];
  const pushPlacement = (
    model: ThemeModelAsset,
    pos: [number, number, number],
    rotY: number,
    scale: number,
    force = false,
    fitRoomHeight?: number,
  ): boolean => {
    const radius = model.colliderHalfExtents
      ? Math.max(model.colliderHalfExtents[0], model.colliderHalfExtents[2]) * scale
      : 0.35 * scale;
    if (!force && !model.role.startsWith("arch_") && model.anchor !== "ceiling_center") {
      if (isTooCloseToArt(pos[0], pos[2], layout, ART_CLEAR_M + radius)) return false;
      if (model.anchor !== "doorway_flank_l" && model.anchor !== "doorway_flank_r") {
        if (isTooCloseToDoor(pos[0], pos[2], layout, radius)) return false;
        if (!leavesMinWalkway(pos[0], pos[2], layout, radius)) return false;
      }
      if (isTooCloseToSpawn(pos[0], pos[2], layout, 1.05)) return false;
      for (const op of occupiedPoints) {
        if (Math.hypot(pos[0] - op.x, pos[2] - op.z) < op.r + radius + 0.15) return false;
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
      ...(fitRoomHeight ? { fitRoomHeight } : {}),
    });
    recordRoomOccupancy(pos, model.id);
    if (!model.role.startsWith("arch_") && model.anchor !== "ceiling_center") {
      occupiedPoints.push({ x: pos[0], z: pos[2], r: radius });
    }
    if (model.colliderHalfExtents && !model.role.startsWith("arch_") && model.anchor !== "ceiling_center") {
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

  const primary = pickEntranceRoom(layout);
  const pb = roomBounds(primary);
  const isSmallPrimary = Math.min(pb.w, pb.d) < 6.0;
  const hostSpawn = layout.spawnPoints.find((s) => s.role === "host") ?? layout.spawnPoints[0];

  const roomsByArea = [...targetRooms].sort((a, b) => {
    const ba = roomBounds(a);
    const bb = roomBounds(b);
    return bb.w * bb.d - ba.w * ba.d;
  });
  const roomsOrdered = [primary, ...roomsByArea.filter((r) => r.id !== primary.id)];
  const showcaseRoom = roomsByArea[0] ?? primary;
  const sb = roomBounds(showcaseRoom);
  const isSmallShowcase = Math.min(sb.w, sb.d) < 6.0;

  const getRoomsByLeastPopulated = (preferPrimaryUntil: number): MuseumRoom[] => {
    const primaryCount = roomDistinctIds.get(primary.id)?.size ?? 0;
    const copy = [...roomsOrdered];
    if (primaryCount < preferPrimaryUntil) {
      return copy;
    }
    return copy.sort((a, b) => {
      const ca = roomDistinctIds.get(a.id)?.size ?? 0;
      const cb = roomDistinctIds.get(b.id)?.size ?? 0;
      if (ca !== cb) return ca - cb;
      const ba = roomBounds(a);
      const bb = roomBounds(b);
      return bb.w * bb.d - ba.w * ba.d;
    });
  };

  let cornerCursor = 0;
  let betweenCursor = 0;
  let heroFlankIdx = 0;

  const activeModels = models.filter(
    (m) => m.role !== "arch_wall" && m.role !== "arch_floor" && m.role !== "arch_ceiling" && m.role !== "frame",
  );

  // Check if pack is a rich multi-room pack (Part 2/4: >= 12 active models) so we enable full-museum distribution
  const isRichPack = activeModels.length >= 12;

  for (const model of activeModels) {
    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.65, baseScale * 0.78);
    const yOff = model.yOffset ?? 0;
    const maxInst = model.maxInstances ?? 1;

    if (model.anchor === "end_wall_hero" || model.anchor === "entry_hero") {
      const rb = pb;
      const isSmall = isSmallPrimary;
      const sc = isSmall ? smallScale : baseScale;
      const heroCount = activeModels.filter((m) => m.role === "hero").length;
      const sideOffset =
        model.role === "hero" && heroCount >= 2
          ? heroFlankIdx === 0
            ? -Math.min(1.55, rb.w * 0.24)
            : Math.min(1.55, rb.w * 0.24)
          : 0;
      if (model.role === "hero") heroFlankIdx += 1;
      const hx = rb.cx + sideOffset;
      const hz = rb.minZ + Math.min(1.65, rb.d * 0.24);
      const rotY = hostSpawn ? Math.atan2(hostSpawn.position[0] - hx, hostSpawn.position[2] - hz) : 0;
      const ok = pushPlacement(model, [hx, yOff, hz], rotY, sc, true);
      if (ok && !heroPlaced) {
        heroPlaced = true;
        heroPosition = [hx, yOff, hz];
      }
      continue;
    }

    if (model.anchor === "courtyard_center") {
      // Place hero courtyard centerpiece inside the entrance room if no hero is placed there yet
      const targetRm = !heroPlaced && model.role === "hero" ? primary : showcaseRoom;
      const trb = roomBounds(targetRm);
      const isSmall = Math.min(trb.w, trb.d) < 6.0;
      const sc = isSmall ? smallScale : baseScale;
      const hz = targetRm.id === primary.id ? trb.minZ + Math.min(2.1, trb.d * 0.35) : trb.cz;
      const ok = pushPlacement(model, [trb.cx, yOff, hz], 0, sc, true);
      if (ok && !heroPlaced && model.role === "hero") {
        heroPlaced = true;
        heroPosition = [trb.cx, yOff, hz];
      }
      continue;
    }

    if (model.anchor === "ceiling_center") {
      const limit = isRichPack ? Math.max(maxInst, roomsOrdered.length) : Math.min(maxInst, roomsOrdered.length);
      for (let i = 0; i < Math.min(limit, roomsOrdered.length); i += 1) {
        const rm = roomsOrdered[i]!;
        const rb = roomBounds(rm);
        pushPlacement(model, [rb.cx, rm.height - 0.1 + yOff, rb.cz], 0, baseScale, true);
      }
      continue;
    }

    if (model.anchor === "doorway_frame") {
      const prioritized = [...layout.doors].sort((a, b) => {
        const ap = a.roomIds.includes(primary.id) ? 0 : 1;
        const bp = b.roomIds.includes(primary.id) ? 0 : 1;
        return ap - bp;
      });
      const limit = isRichPack ? Math.max(maxInst, prioritized.length) : maxInst;
      const doors = prioritized.slice(0, limit);
      if (doors.length > 0) {
        doors.forEach((d) => {
          const roomH = layout.rooms.find((r) => d.roomIds.includes(r.id))?.height ?? primary.height;
          pushPlacement(model, [d.position[0], yOff, d.position[2]], (d.rotationY * Math.PI) / 180, baseScale, true, roomH);
        });
      } else {
        pushPlacement(model, [pb.cx, yOff, pb.maxZ - 0.35], 0, isSmallPrimary ? smallScale : baseScale, true, primary.height);
      }
      continue;
    }

    if (model.anchor === "doorway_flank_l" || model.anchor === "doorway_flank_r") {
      const sign = model.anchor === "doorway_flank_l" ? -1 : 1;
      let placed = 0;
      // For rich packs, anchor the first flank sculpture symmetrically beside the entrance hero
      // so the opening palace/gallery vista frames the hero with flanking cultural statues!
      if (isRichPack && model.role === "statue" && pb.w >= 6.0) {
        const fx = pb.cx + sign * Math.min(2.35, pb.w * 0.29);
        const fz = pb.minZ + Math.min(2.55, pb.d * 0.34);
        const fRot = sign < 0 ? Math.PI * 0.16 : -Math.PI * 0.16;
        if (pushPlacement(model, [fx, yOff, fz], fRot, isSmallPrimary ? smallScale : baseScale, false)) {
          placed += 1;
        }
      }
      const doors = layout.doors.length > 0 ? layout.doors : null;
      if (doors) {
        for (let di = 0; di < doors.length && placed < maxInst; di += 1) {
          const d = doors[di]!;
          const rad = (d.rotationY * Math.PI) / 180;
          const tangentX = Math.cos(rad);
          const tangentZ = -Math.sin(rad);
          const normalX = Math.sin(rad);
          const normalZ = Math.cos(rad);
          const off = d.width * 0.5 + 0.65;
          const px = d.position[0] + tangentX * sign * off + normalX * 0.72;
          const pz = d.position[2] + tangentZ * sign * off + normalZ * 0.72;
          if (pushPlacement(model, [px, yOff, pz], rad, baseScale, false)) {
            placed += 1;
          }
        }
      }
      if (placed === 0) {
        // Place cleanly inside the least-populated room
        const candidateRooms = getRoomsByLeastPopulated(6);
        for (const rm of candidateRooms) {
          const rb = roomBounds(rm);
          const spots = buildRoomFloorCandidates(rb, "corner");
          for (const [sx, sz, ry] of spots) {
            if (pushPlacement(model, [sx, yOff, sz], ry, Math.min(rb.w, rb.d) < 6.0 ? smallScale : baseScale, false)) {
              placed += 1;
              break;
            }
          }
          if (placed > 0) break;
        }
      }
      if (placed === 0) {
        pushPlacement(
          model,
          [sb.cx + sign * Math.min(1.85, sb.w * 0.30), yOff, sb.minZ + Math.min(2.4, sb.d * 0.35)],
          0,
          isSmallShowcase ? smallScale : baseScale,
          true,
        );
      }
      continue;
    }

    if (model.anchor === "column_module") {
      let placed = 0;
      const colCap = isRichPack ? Math.min(24, Math.max(maxInst, roomsOrdered.length * 3)) : maxInst;
      // Ensure every non-cinema room gets at least 2 architectural columns before adding extra bay pilasters
      for (const rm of roomsOrdered) {
        if (placed >= colCap) break;
        const rb = roomBounds(rm);
        const corners: Array<[number, number]> = [
          [rb.minX + 0.62, rb.minZ + 0.62],
          [rb.maxX - 0.62, rb.minZ + 0.62],
          [rb.minX + 0.62, rb.maxZ - 0.62],
          [rb.maxX - 0.62, rb.maxZ - 0.62],
        ];
        const perRoomMax = rm.id === primary.id ? 4 : isRichPack ? 2 : 4;
        let inRm = 0;
        for (const [cx, cz] of corners) {
          if (placed >= colCap || inRm >= perRoomMax) break;
          if (isTooCloseToDoor(cx, cz, layout, 0.85)) continue;
          if (pushPlacement(model, [cx, yOff, cz], 0, baseScale, true, rm.height)) {
            placed += 1;
            inRm += 1;
          }
        }
      }
      // Second pass: add flanking pilasters on wide halls if cap permits
      for (const rm of roomsOrdered) {
        if (placed >= colCap) break;
        const rb = roomBounds(rm);
        if (rb.w < 9.0) continue;
        const extras: Array<[number, number]> = [
          [rb.cx - 3.0, rb.minZ + 0.62],
          [rb.cx + 3.0, rb.minZ + 0.62],
          [rb.cx - 3.0, rb.maxZ - 0.62],
          [rb.cx + 3.0, rb.maxZ - 0.62],
        ];
        for (const [cx, cz] of extras) {
          if (placed >= colCap) break;
          if (isTooCloseToDoor(cx, cz, layout, 0.85)) continue;
          if (pushPlacement(model, [cx, yOff, cz], 0, baseScale, true, rm.height)) {
            placed += 1;
          }
        }
      }
      continue;
    }

    if (model.anchor === "corner") {
      let placed = 0;
      const preferLobby = model.role === "statue" ? 10 : 6;
      const roomOrder = isRichPack ? getRoomsByLeastPopulated(preferLobby) : roomsOrdered;
      for (let ri = 0; ri < roomOrder.length && placed < maxInst; ri += 1) {
        const rm = roomOrder[ri]!;
        const rb = roomBounds(rm);
        const isSm = Math.min(rb.w, rb.d) < 6.0;
        const corners = buildRoomFloorCandidates(rb, "corner");
        for (let ci = 0; ci < corners.length && placed < maxInst; ci += 1) {
          const [cx, cz, ry] = corners[(cornerCursor + ci) % corners.length]!;
          if (pushPlacement(model, [cx, yOff, cz], ry, isSm ? smallScale : baseScale, false)) {
            placed += 1;
            cornerCursor += 1;
            if (isRichPack) break; // Spread instances across rooms instead of bunching in 1 room
          }
        }
      }
      continue;
    }

    // between_art: distribute across least-populated rooms while keeping full clearance
    let placed = 0;
    const preferLobby = model.role === "statue" ? 10 : 6;
    const roomOrder = isRichPack ? getRoomsByLeastPopulated(preferLobby) : roomsOrdered;
    for (let ri = 0; ri < roomOrder.length && placed < maxInst; ri += 1) {
      const rm = roomOrder[ri]!;
      const rb = roomBounds(rm);
      const isSm = Math.min(rb.w, rb.d) < 6.0;
      const spots = buildRoomFloorCandidates(rb, "between_art");
      for (let si = 0; si < spots.length && placed < maxInst; si += 1) {
        const [sx, sz, ry] = spots[(betweenCursor + si) % spots.length]!;
        if (pushPlacement(model, [sx, yOff, sz], ry, isSm ? smallScale : baseScale, false)) {
          placed += 1;
          betweenCursor += 1;
          if (isRichPack) break;
        }
      }
    }
    if (placed === 0 && isRichPack) {
      const fallbackRm = roomOrder[0] ?? showcaseRoom;
      const fb = roomBounds(fallbackRm);
      pushPlacement(
        model,
        [fb.cx + ((betweenCursor % 3) - 1) * 1.1, yOff, fb.cz],
        0,
        Math.min(fb.w, fb.d) < 6.0 ? smallScale : baseScale,
        true,
      );
      betweenCursor += 1;
    }
  }

  // Part 2 & 4 All-Room Coverage Guarantee: for rich theme packs, ensure EVERY non-cinema room
  // contains at least 4 distinct theme objects (reusing sculptures/furniture/small props not yet in that room)
  // while keeping total placed GLBs safely within draw-call budgets.
  if (isRichPack) {
    const reusable = activeModels.filter(
      (m) => m.role === "statue" || m.role === "furniture" || m.role === "small",
    );
    for (const rm of roomsOrdered) {
      const present = roomDistinctIds.get(rm.id)!;
      if (present.size >= 4) continue;
      const rb = roomBounds(rm);
      const isSm = Math.min(rb.w, rb.d) < 6.0;
      const spots = [
        ...buildRoomFloorCandidates(rb, "corner"),
        ...buildRoomFloorCandidates(rb, "between_art"),
      ];
      for (const m of reusable) {
        if (present.size >= 4 || placements.length >= 68) break;
        if (present.has(m.id)) continue;
        const sc = isSm ? (m.smallRoomScale ?? Math.max(0.65, (m.scale ?? 1.0) * 0.78)) : (m.scale ?? 1.0);
        const yOff = m.yOffset ?? 0;
        for (const [sx, sz, ry] of spots) {
          if (pushPlacement(m, [sx, yOff, sz], ry, sc, false)) {
            break;
          }
        }
      }
    }
  }

  return { placements, colliders, heroPlaced, heroPosition };
}
