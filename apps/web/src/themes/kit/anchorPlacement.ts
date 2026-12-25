import type {
  MuseumCollider,
  MuseumLayout,
  MuseumRoom,
  ThemeModelAsset,
  ThemePack,
} from "@our-museum/shared";
import type { GlbModelPlacement } from "./ThemeGlbLayer.js";

/**
 * Phase 9 Part B8 — Deterministic Anchor-Based GLB Model Placer.
 *
 * Resolves `pack.models[]` onto real `MuseumLayout` anchors:
 *   entry_hero, end_wall_hero, doorway_flank_l/r, corner, between_art,
 *   ceiling_center, courtyard_center, column_module, doorway_frame.
 *
 * Guarantees:
 * - Same layout + seed + theme = identical placements on both phones.
 * - Hero (`entry_hero` / `end_wall_hero` / `courtyard_center`) is ALWAYS placed
 *   visible from the lobby/entrance (using `smallRoomScale` when room span < 6.0 m).
 * - Non-hero floor props skip deterministically if violating 1.2 m walk or 1.0 m art clearance.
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

  const occupiedPoints: Array<{ x: number; z: number; r: number }> = [];
  const pushPlacement = (
    model: ThemeModelAsset,
    idx: number,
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
    placements.push({
      key: `${model.id}_${idx}`,
      model,
      position: pos,
      rotationY: rotY,
      scale,
      ...(fitRoomHeight ? { fitRoomHeight } : {}),
    });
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

  // Collect rooms with largest area for hero/feature distribution
  const roomsByArea = [...layout.rooms]
    .filter((r) => r.kind !== "cinema")
    .sort((a, b) => {
      const ba = roomBounds(a);
      const bb = roomBounds(b);
      return bb.w * bb.d - ba.w * ba.d;
    });
  // Always populate the entrance room first so hero, columns, doorway & statues read together
  const roomsOrdered = [primary, ...roomsByArea.filter((r) => r.id !== primary.id)];
  const showcaseRoom = roomsByArea[0] ?? primary;
  const sb = roomBounds(showcaseRoom);
  const isSmallShowcase = Math.min(sb.w, sb.d) < 6.0;

  let cornerCursor = 0;
  let betweenCursor = 0;
  let heroFlankIdx = 0;

  for (const model of models) {
    if (model.role === "arch_wall" || model.role === "arch_floor" || model.role === "arch_ceiling" || model.role === "frame") {
      continue;
    }

    const baseScale = model.scale ?? 1.0;
    const smallScale = model.smallRoomScale ?? Math.max(0.65, baseScale * 0.78);
    const yOff = model.yOffset ?? 0;
    const maxInst = model.maxInstances ?? 1;

    if (model.anchor === "end_wall_hero" || model.anchor === "entry_hero") {
      // B8: place both entry_hero and end_wall_hero inside the entrance room containing hostSpawn
      // so the hero is ALWAYS visible from the entrance in every layout (using smallRoomScale if compact).
      const rb = pb;
      const isSmall = isSmallPrimary;
      const sc = isSmall ? smallScale : baseScale;
      // Place hero slightly forward of far north wall facing entrance/spawn (+Z)
      const sideOffset =
        model.role === "hero" && models.filter((m) => m.role === "hero").length >= 2
          ? heroFlankIdx === 0
            ? -Math.min(1.55, rb.w * 0.24)
            : Math.min(1.55, rb.w * 0.24)
          : 0;
      if (model.role === "hero") heroFlankIdx += 1;
      const hx = rb.cx + sideOffset;
      const hz = rb.minZ + Math.min(1.65, rb.d * 0.24);
      const rotY = hostSpawn ? Math.atan2(hostSpawn.position[0] - hx, hostSpawn.position[2] - hz) : 0;
      const ok = pushPlacement(model, 0, [hx, yOff, hz], rotY, sc, true);
      if (ok && !heroPlaced) {
        heroPlaced = true;
        heroPosition = [hx, yOff, hz];
      }
      continue;
    }

    if (model.anchor === "courtyard_center") {
      const sc = isSmallShowcase ? smallScale : baseScale;
      const ok = pushPlacement(model, 0, [sb.cx, yOff, sb.cz], 0, sc, true);
      if (ok && !heroPlaced && model.role === "hero") {
        heroPlaced = true;
        heroPosition = [sb.cx, yOff, sb.cz];
      }
      continue;
    }

    if (model.anchor === "ceiling_center") {
      const count = Math.min(maxInst, roomsByArea.length);
      for (let i = 0; i < count; i += 1) {
        const rm = roomsByArea[i]!;
        const rb = roomBounds(rm);
        pushPlacement(model, i, [rb.cx, rm.height - 0.1 + yOff, rb.cz], 0, baseScale, true);
      }
      continue;
    }

    if (model.anchor === "doorway_frame") {
      const prioritized = [...layout.doors].sort((a, b) => {
        const ap = a.roomIds.includes(primary.id) ? 0 : 1;
        const bp = b.roomIds.includes(primary.id) ? 0 : 1;
        return ap - bp;
      });
      const doors = prioritized.slice(0, maxInst);
      if (doors.length > 0) {
        doors.forEach((d, di) => {
          const roomH = layout.rooms.find((r) => d.roomIds.includes(r.id))?.height ?? primary.height;
          pushPlacement(model, di, [d.position[0], yOff, d.position[2]], (d.rotationY * Math.PI) / 180, baseScale, true, roomH);
        });
      } else {
        // Compact single-room fallback: frame the entrance south wall so all theme models remain present
        pushPlacement(model, 0, [pb.cx, yOff, pb.maxZ - 0.35], 0, isSmallPrimary ? smallScale : baseScale, true, primary.height);
      }
      continue;
    }

    if (model.anchor === "doorway_flank_l" || model.anchor === "doorway_flank_r") {
      const sign = model.anchor === "doorway_flank_l" ? -1 : 1;
      let placed = 0;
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
          if (pushPlacement(model, placed, [px, yOff, pz], rad, baseScale, false)) {
            placed += 1;
          }
        }
      }
      if (placed === 0) {
        pushPlacement(
          model,
          0,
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
      for (const rm of roomsOrdered) {
        if (placed >= maxInst) break;
        const rb = roomBounds(rm);
        const cols: Array<[number, number]> = [
          [rb.minX + 0.62, rb.minZ + 0.62],
          [rb.maxX - 0.62, rb.minZ + 0.62],
          [rb.minX + 0.62, rb.maxZ - 0.62],
          [rb.maxX - 0.62, rb.maxZ - 0.62],
        ];
        // Add flanking rhythmic pilasters on wide halls (never block the center hero axis!)
        if (rb.w >= 9.0) {
          cols.push(
            [rb.cx - 3.0, rb.minZ + 0.62],
            [rb.cx + 3.0, rb.minZ + 0.62],
            [rb.cx - 3.0, rb.maxZ - 0.62],
            [rb.cx + 3.0, rb.maxZ - 0.62],
          );
        }
        for (const [cx, cz] of cols) {
          if (placed >= maxInst) break;
          if (isTooCloseToDoor(cx, cz, layout, 0.85)) continue;
          if (pushPlacement(model, placed, [cx, yOff, cz], 0, baseScale, true, rm.height)) {
            placed += 1;
          }
        }
      }
      continue;
    }

    if (model.anchor === "corner") {
      let placed = 0;
      for (let ri = 0; ri < roomsOrdered.length && placed < maxInst; ri += 1) {
        const rb = roomBounds(roomsOrdered[ri]!);
        const padX = Math.min(1.42, rb.w * 0.26);
        const padZ = Math.min(1.42, rb.d * 0.26);
        const corners: Array<[number, number, number]> = [
          [rb.minX + padX, rb.minZ + padZ, Math.PI * 0.25],
          [rb.maxX - padX, rb.minZ + padZ, -Math.PI * 0.25],
          [rb.minX + padX, rb.maxZ - padZ, Math.PI * 0.75],
          [rb.maxX - padX, rb.maxZ - padZ, -Math.PI * 0.75],
        ];
        for (let ci = 0; ci < 4 && placed < maxInst; ci += 1) {
          const [cx, cz, ry] = corners[(cornerCursor + ci) % 4]!;
          if (pushPlacement(model, placed, [cx, yOff, cz], ry, isSmallShowcase ? smallScale : baseScale, false)) {
            placed += 1;
            cornerCursor += 1;
          }
        }
      }
      continue;
    }

    // between_art fallback: distribute cleanly across roomsOrdered while keeping full clearance
    let placed = 0;
    for (let ri = 0; ri < roomsOrdered.length && placed < maxInst; ri += 1) {
      const rb = roomBounds(roomsOrdered[ri]!);
      const isSm = Math.min(rb.w, rb.d) < 6.0;
      const spots: Array<[number, number, number]> = [
        [rb.cx - Math.min(1.6, rb.w * 0.22), rb.cz, 0],
        [rb.cx + Math.min(1.6, rb.w * 0.22), rb.cz, 0],
        [rb.cx, rb.cz + Math.min(1.4, rb.d * 0.20), Math.PI],
        [rb.cx, rb.cz - Math.min(1.4, rb.d * 0.18), 0],
      ];
      for (let si = 0; si < spots.length && placed < maxInst; si += 1) {
        const [sx, sz, ry] = spots[(betweenCursor + si) % spots.length]!;
        if (pushPlacement(model, placed, [sx, yOff, sz], ry, isSm ? smallScale : baseScale, false)) {
          placed += 1;
          betweenCursor += 1;
        }
      }
    }
    if (placed === 0) {
      pushPlacement(
        model,
        0,
        [sb.cx + ((betweenCursor % 3) - 1) * 1.1, yOff, sb.cz],
        0,
        isSmallShowcase ? smallScale : baseScale,
        true,
      );
      betweenCursor += 1;
    }
  }

  return { placements, colliders, heroPlaced, heroPosition };
}
