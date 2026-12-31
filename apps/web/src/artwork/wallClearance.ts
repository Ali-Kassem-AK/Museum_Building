import type { MuseumLayout, MuseumRoom, MuseumSlot, ThemePack } from "@our-museum/shared";

/**
 * Exact measured half-widths (meters, at scale 1.0) of every theme's `arch_opening` GLB
 * along the doorway wall axis. Used to guarantee zero clipping between doorway arch piers
 * and adjacent framed artworks (both for newly generated and already-saved museums).
 */
export const ARCH_OPENING_HALF_WIDTH_BY_ID: Readonly<Record<string, number>> = {
  ad_door: 1.45,
  cb_arbor: 1.66,
  cc_door: 1.28,
  egy_pylon_door: 1.84,
  go_lancet: 1.38,
  gg_door: 1.62,
  gr_pediment: 1.59,
  il_window_wall: 1.27,
  is_arcade: 1.55,
  jp_shoji: 1.22,
  mr_arch: 1.5,
  rp_niche: 1.45,
  sc_door: 1.22,
  sn_arch: 1.34,
  tr_arch: 1.76,
  wc_arch_shell: 1.16,
};

/**
 * Exact measured half-widths (meters, at scale 1.0) of every theme's corner `arch_column` GLB.
 * Corner columns are anchored 0.48 m inward from each room corner wall (`anchorPlacement.ts`).
 */
export const ARCH_COLUMN_HALF_WIDTH_BY_ID: Readonly<Record<string, number>> = {
  ad_column: 0.45,
  egy_column: 0.584,
  go_pier: 0.5,
  gg_column: 0.452,
  gr_column: 0.45,
  il_column: 0.28,
  jp_post_beam: 0.48,
  rp_column: 0.38,
  sn_column: 0.305,
  tr_column: 0.29,
};

const CORNER_COLUMN_INSET_M = 0.48; // matches anchorPlacement.ts column_module corner inset
const OBSTACLE_BREATHING_M = 0.14; // crisp gallery breathing gap beside arch piers & columns
const BARE_CORNER_MARGIN_M = 0.3; // 0.12 m half wall thickness + 0.18 m corner margin
const MIN_ARTWORK_GAP_M = 0.12;
const MIN_SAFE_SLOT_WIDTH_M = 0.45;
const EPS = 1e-4;

export interface ThemeWallObstacleMargins {
  /** Total horizontal clearance from a door center (meters), including breathing gap. */
  doorHalfBlock: (doorWidth: number) => number;
  /** Whether the theme places corner column GLBs in room corners. */
  hasCornerColumns: boolean;
  /** Distance from corner wall centerline blocked by a corner column + breathing gap. */
  cornerColumnBlockM: number;
}

export function getThemeWallObstacleMargins(
  pack?: ThemePack | null,
): ThemeWallObstacleMargins {
  const models = pack?.models ?? [];
  const archModel = models.find((m) => m.role === "arch_opening");
  const colModel = models.find(
    (m) => m.role === "arch_column" && m.anchor === "column_module",
  );

  const archHalfRaw = archModel
    ? (ARCH_OPENING_HALF_WIDTH_BY_ID[archModel.id] ?? 1.65) * (archModel.scale ?? 1)
    : null;
  const colHalfRaw = colModel
    ? (ARCH_COLUMN_HALF_WIDTH_BY_ID[colModel.id] ?? 0.45) * (colModel.scale ?? 1)
    : null;

  return {
    doorHalfBlock: (doorWidth: number) => {
      const openingHalf = doorWidth * 0.5;
      if (archHalfRaw !== null) {
        return Math.max(openingHalf + 0.2, archHalfRaw) + OBSTACLE_BREATHING_M;
      }
      return openingHalf + 0.24;
    },
    hasCornerColumns: colHalfRaw !== null,
    cornerColumnBlockM:
      colHalfRaw !== null
        ? CORNER_COLUMN_INSET_M + colHalfRaw + OBSTACLE_BREATHING_M
        : BARE_CORNER_MARGIN_M,
  };
}

interface RoomBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function getRoomBounds(room: MuseumRoom): RoomBounds {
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
  return { minX, maxX, minZ, maxZ };
}

function subtractIntervals(
  lo: number,
  hi: number,
  blocked: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  if (hi <= lo + EPS) return [];
  const merged = blocked
    .map(([a, b]): [number, number] => [Math.max(lo, a), Math.min(hi, b)])
    .filter(([a, b]) => b > a + EPS)
    .sort((x, y) => x[0] - y[0]);

  const out: Array<[number, number]> = [];
  let cur = lo;
  for (const [a, b] of merged) {
    if (a > cur + EPS) out.push([cur, a]);
    if (b > cur) cur = b;
  }
  if (hi > cur + EPS) out.push([cur, hi]);
  return out;
}

function cornerHasColumn(
  cx: number,
  cz: number,
  layout: MuseumLayout,
  hasCornerColumns: boolean,
): boolean {
  if (!hasCornerColumns) return false;
  // Mirrors anchorPlacement.ts: isTooCloseToDoor(cx, cz, layout, 0.75) skips corner column
  for (const door of layout.doors) {
    const minDist = Math.max(0.75, door.width * 0.5 + 0.35) + 0.75;
    if (Math.hypot(cx - door.position[0], cz - door.position[2]) < minDist) {
      return false;
    }
  }
  return true;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Resolves safe horizontal wall coordinates & maxWidths for every non-cinema image/video slot
 * so NO artwork frame ever clips into a theme's doorway arch pier, corner column, wall text,
 * or adjacent artwork — while leaving already-clear slots completely untouched and preserving
 * 100% original aspect ratios when passed into `fitArtworkToSlot`.
 */
export function resolveClearArtworkSlots(
  layout: MuseumLayout,
  pack?: ThemePack | null,
): Map<string, MuseumSlot> {
  const result = new Map<string, MuseumSlot>();
  for (const slot of layout.slots) {
    result.set(slot.id, slot);
  }

  const margins = getThemeWallObstacleMargins(pack);
  const roomById = new Map<string, MuseumRoom>();
  const roomBoundsById = new Map<string, RoomBounds>();
  for (const room of layout.rooms) {
    roomById.set(room.id, room);
    roomBoundsById.set(room.id, getRoomBounds(room));
  }

  // Group wall artworks by (roomId, wallSideRotY, row)
  type GroupKey = string;
  const groups = new Map<
    GroupKey,
    {
      roomId: string;
      rotY: number;
      row: number;
      slots: MuseumSlot[];
    }
  >();

  for (const slot of layout.slots) {
    if (slot.kind === "text" || slot.special === "cinemaScreen") continue;
    const normRot = ((Math.round(slot.rotationY) % 360) + 360) % 360;
    if (normRot !== 0 && normRot !== 90 && normRot !== 180 && normRot !== 270) continue;
    const row = slot.row ?? 0;
    const key = `${slot.roomId}|${normRot}|${row}`;
    let grp = groups.get(key);
    if (!grp) {
      grp = { roomId: slot.roomId, rotY: normRot, row, slots: [] };
      groups.set(key, grp);
    }
    grp.slots.push(slot);
  }

  for (const grp of groups.values()) {
    const rb = roomBoundsById.get(grp.roomId);
    if (!rb) continue;

    // Wall geometry from inward-facing rotationY:
    // 0 (+Z normal) -> south wall at z = minZ, axis = X
    // 180 (-Z normal) -> north wall at z = maxZ, axis = X
    // 90 (+X normal) -> west wall at x = minX, axis = Z
    // 270 (-X normal) -> east wall at x = maxX, axis = Z
    const isHoriz = grp.rotY === 0 || grp.rotY === 180;
    const wallCoord =
      grp.rotY === 0
        ? rb.minZ
        : grp.rotY === 180
          ? rb.maxZ
          : grp.rotY === 90
            ? rb.minX
            : rb.maxX;
    const wallMinU = isHoriz ? rb.minX : rb.minZ;
    const wallMaxU = isHoriz ? rb.maxX : rb.maxZ;

    // Corner column clearance at each end of this wall
    const loCornerX = isHoriz
      ? wallMinU + CORNER_COLUMN_INSET_M
      : wallCoord + (grp.rotY === 90 ? CORNER_COLUMN_INSET_M : -CORNER_COLUMN_INSET_M);
    const loCornerZ = isHoriz
      ? wallCoord + (grp.rotY === 0 ? CORNER_COLUMN_INSET_M : -CORNER_COLUMN_INSET_M)
      : wallMinU + CORNER_COLUMN_INSET_M;
    const hiCornerX = isHoriz
      ? wallMaxU - CORNER_COLUMN_INSET_M
      : wallCoord + (grp.rotY === 90 ? CORNER_COLUMN_INSET_M : -CORNER_COLUMN_INSET_M);
    const hiCornerZ = isHoriz
      ? wallCoord + (grp.rotY === 0 ? CORNER_COLUMN_INSET_M : -CORNER_COLUMN_INSET_M)
      : wallMaxU - CORNER_COLUMN_INSET_M;

    const loMargin = cornerHasColumn(loCornerX, loCornerZ, layout, margins.hasCornerColumns)
      ? margins.cornerColumnBlockM
      : BARE_CORNER_MARGIN_M;
    const hiMargin = cornerHasColumn(hiCornerX, hiCornerZ, layout, margins.hasCornerColumns)
      ? margins.cornerColumnBlockM
      : BARE_CORNER_MARGIN_M;

    const blocked: Array<[number, number]> = [
      [wallMinU, wallMinU + loMargin],
      [wallMaxU - hiMargin, wallMaxU],
    ];

    // Doorways on this exact wall face
    for (const door of layout.doors) {
      if (!door.roomIds.includes(grp.roomId)) continue;
      const doorHoriz = door.rotationY === 0 || door.rotationY === 180;
      if (doorHoriz !== isHoriz) continue;
      const doorCoord = isHoriz ? door.position[2] : door.position[0];
      if (Math.abs(doorCoord - wallCoord) > 0.35) continue;
      const doorU = isHoriz ? door.position[0] : door.position[2];
      const halfBlock = margins.doorHalfBlock(door.width);
      blocked.push([doorU - halfBlock, doorU + halfBlock]);
    }

    // Non-artwork text slots on this exact wall face (so shifting never overlaps wall texts)
    for (const other of layout.slots) {
      if (other.roomId !== grp.roomId || other.kind !== "text") continue;
      const otherRot = ((Math.round(other.rotationY) % 360) + 360) % 360;
      if (otherRot !== grp.rotY) continue;
      const otherU = isHoriz ? other.position[0] : other.position[2];
      const halfW = other.maxWidth * 0.5 + OBSTACLE_BREATHING_M;
      blocked.push([otherU - halfW, otherU + halfW]);
    }

    const bays = subtractIntervals(wallMinU, wallMaxU, blocked);
    if (bays.length === 0) continue;

    // Assign each artwork slot to its unobstructed wall bay
    const slotsByBay = new Map<number, Array<{ slot: MuseumSlot; u: number }>>();
    for (const slot of grp.slots) {
      const u = isHoriz ? slot.position[0] : slot.position[2];
      let bestBayIdx = 0;
      let bestDist = Infinity;
      for (let bi = 0; bi < bays.length; bi += 1) {
        const [bLo, bHi] = bays[bi]!;
        const dist = u < bLo ? bLo - u : u > bHi ? u - bHi : 0;
        if (dist < bestDist) {
          bestDist = dist;
          bestBayIdx = bi;
        }
      }
      const list = slotsByBay.get(bestBayIdx) ?? [];
      list.push({ slot, u });
      slotsByBay.set(bestBayIdx, list);
    }

    // Resolve each bay independently
    for (const [bayIdx, items] of slotsByBay.entries()) {
      const [bayLo, bayHi] = bays[bayIdx]!;
      const baySpan = bayHi - bayLo;
      if (baySpan < MIN_SAFE_SLOT_WIDTH_M) continue;

      items.sort((a, b) => a.u - b.u);

      // Check if every slot in this bay is ALREADY 100% unobstructed and non-overlapping
      let allClear = true;
      for (let i = 0; i < items.length; i += 1) {
        const { slot, u } = items[i]!;
        const halfW = slot.maxWidth * 0.5;
        if (u - halfW < bayLo - EPS || u + halfW > bayHi + EPS) {
          allClear = false;
          break;
        }
        if (i > 0) {
          const prev = items[i - 1]!;
          const prevRight = prev.u + prev.slot.maxWidth * 0.5;
          if (u - halfW < prevRight + MIN_ARTWORK_GAP_M - EPS) {
            allClear = false;
            break;
          }
        }
      }
      if (allClear) continue;

      // Refit cleanly inside [bayLo, bayHi]
      const k = items.length;
      if (k === 1) {
        const { slot } = items[0]!;
        const safeWidth = round3(Math.min(slot.maxWidth, Math.max(MIN_SAFE_SLOT_WIDTH_M, baySpan)));
        const newU = round3((bayLo + bayHi) * 0.5);
        const nextPos: [number, number, number] = isHoriz
          ? [newU, slot.position[1], slot.position[2]]
          : [slot.position[0], slot.position[1], newU];
        result.set(slot.id, {
          ...slot,
          position: nextPos,
          maxWidth: safeWidth,
        });
      } else {
        const totalNaturalW = items.reduce((s, it) => s + it.slot.maxWidth, 0);
        const gap = Math.min(0.18, Math.max(0.08, (baySpan - totalNaturalW) / (k + 1)));
        const availW = Math.max(MIN_SAFE_SLOT_WIDTH_M * k, baySpan - gap * (k - 1));
        const widthScale = totalNaturalW > availW ? availW / totalNaturalW : 1;
        const widths = items.map((it) =>
          round3(Math.max(MIN_SAFE_SLOT_WIDTH_M, it.slot.maxWidth * widthScale)),
        );
        const usedSpan = widths.reduce((s, w) => s + w, 0) + gap * (k - 1);
        let cursor = bayLo + Math.max(0, (baySpan - usedSpan) * 0.5);
        for (let i = 0; i < k; i += 1) {
          const { slot } = items[i]!;
          const w = widths[i]!;
          const newU = round3(cursor + w * 0.5);
          cursor += w + gap;
          const nextPos: [number, number, number] = isHoriz
            ? [newU, slot.position[1], slot.position[2]]
            : [slot.position[0], slot.position[1], newU];
          result.set(slot.id, {
            ...slot,
            position: nextPos,
            maxWidth: w,
          });
        }
      }
    }
  }

  return result;
}
