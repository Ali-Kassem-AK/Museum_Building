import type { MuseumLayout, RoomKind } from "@our-museum/shared";

const DEG_TO_RAD = Math.PI / 180;

export interface BoxInstanceSpec {
  position: [number, number, number];
  rotationYRad: number;
  scale: [number, number, number];
  color: string;
}

export interface GeneratedSpawnPose {
  x: number;
  z: number;
  yawRad: number;
  rotationYDeg: number;
}

export interface GeneratedSceneData {
  spawn: GeneratedSpawnPose;
  floors: BoxInstanceSpec[];
  ceilings: BoxInstanceSpec[];
  walls: BoxInstanceSpec[];
  doorTrims: BoxInstanceSpec[];
  slotFrames: BoxInstanceSpec[];
  slotPanels: BoxInstanceSpec[];
  benches: BoxInstanceSpec[];
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    centerX: number;
    centerZ: number;
    span: number;
    maxRoomHeight: number;
  };
}

const FLOOR_COLORS: Record<RoomKind, string> = {
  lobby: "#F1DEC9",
  hall: "#E9D5C0",
  gallery: "#E5D1BC",
  cinema: "#3B3140",
  nook: "#DCE7DF",
  corridor: "#E7D7C5",
  loveLetter: "#F3DCE4",
  secret: "#DFD7EB",
  outdoor: "#D6E8D4",
};

const CEILING_COLORS: Record<RoomKind, string> = {
  lobby: "#FFFBFC",
  hall: "#FFF9F5",
  gallery: "#FFFBFC",
  cinema: "#2B2230",
  nook: "#FAFBF9",
  corridor: "#FFFBFC",
  loveLetter: "#FFF7FA",
  secret: "#F6F2FA",
  outdoor: "#FFFDF9",
};

/**
 * Normalizes any angle in radians into (-Math.PI, Math.PI].
 */
export function normalizeAngleRad(rad: number): number {
  let a = rad % (2 * Math.PI);
  if (a <= -Math.PI) a += 2 * Math.PI;
  if (a > Math.PI) a -= 2 * Math.PI;
  return Object.is(a, -0) ? 0 : a;
}

/**
 * Converts @our-museum/shared SpawnPoint.rotationY (degrees: 0=+Z, 90=+X, 180=-Z, 270=-X)
 * into WalkController.cameraYawRad (radians: 0=-Z, forward=(-sin(yaw), -cos(yaw))).
 * Formula: yawRad = normalizeAngleRad(rotationY * Math.PI / 180 - Math.PI)
 */
export function schemaRotationDegToWalkYawRad(rotationYDeg: number): number {
  return normalizeAngleRad(rotationYDeg * DEG_TO_RAD - Math.PI);
}

/**
 * Resolves the lobby host spawn point from a generated MuseumLayout.
 */
export function resolveHostSpawn(layout: MuseumLayout): GeneratedSpawnPose {
  const host =
    layout.spawnPoints.find((sp) => sp.role === "host") ??
    layout.spawnPoints[0];

  if (!host) {
    return { x: 0, z: 0, yawRad: normalizeAngleRad(-Math.PI), rotationYDeg: 0 };
  }

  return {
    x: host.position[0],
    z: host.position[2],
    yawRad: schemaRotationDegToWalkYawRad(host.rotationY),
    rotationYDeg: host.rotationY,
  };
}

function getFootprintBounds(footprint: readonly [number, number][]): {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
} {
  let x0 = Number.POSITIVE_INFINITY;
  let z0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let z1 = Number.NEGATIVE_INFINITY;
  for (const [fx, fz] of footprint) {
    if (fx < x0) x0 = fx;
    if (fz < z0) z0 = fz;
    if (fx > x1) x1 = fx;
    if (fz > z1) z1 = fz;
  }
  return { x0, z0, x1, z1 };
}

/**
 * Pure converter turning any single-level MuseumLayout into batched BoxInstanceSpec arrays
 * for low-draw-call InstancedMesh rendering that matches layout.colliders 1:1.
 * When `occupiedSlotIds` is provided (Phase 3 ArtworkLayer), generic placeholder boxes are
 * omitted for slots rendered with real framed artworks or the cinema screen.
 */
export function buildGeneratedSceneData(
  layout: MuseumLayout,
  occupiedSlotIds?: ReadonlySet<string>,
): GeneratedSceneData {
  const spawn = resolveHostSpawn(layout);

  const floors: BoxInstanceSpec[] = [];
  const ceilings: BoxInstanceSpec[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let maxRoomHeight = 3.6;

  // 1. Floors & Ceilings from actual layout.rooms footprints (single-level y = room.floorY = 0)
  for (const room of layout.rooms) {
    const rb = getFootprintBounds(room.footprint);
    const w = Math.max(0.2, rb.x1 - rb.x0);
    const d = Math.max(0.2, rb.z1 - rb.z0);
    const cx = (rb.x0 + rb.x1) * 0.5;
    const cz = (rb.z0 + rb.z1) * 0.5;

    if (rb.x0 < minX) minX = rb.x0;
    if (rb.x1 > maxX) maxX = rb.x1;
    if (rb.z0 < minZ) minZ = rb.z0;
    if (rb.z1 > maxZ) maxZ = rb.z1;
    if (room.height > maxRoomHeight) maxRoomHeight = room.height;

    const floorY = room.floorY ?? 0;
    const floorThickness = 0.04;
    floors.push({
      position: [cx, floorY - floorThickness * 0.5, cz],
      rotationYRad: 0,
      scale: [w + 0.02, floorThickness, d + 0.02],
      color: FLOOR_COLORS[room.kind] ?? "#E9D5C0",
    });

    const ceilThickness = 0.06;
    ceilings.push({
      position: [cx, floorY + room.height + ceilThickness * 0.5, cz],
      rotationYRad: 0,
      scale: [w + 0.24, ceilThickness, d + 0.24],
      color: CEILING_COLORS[room.kind] ?? "#FFFBFC",
    });
  }

  // 2. Structural walls & doorway lintels derived 1:1 from layout.colliders
  // Guarantees visible geometry matches collision boxes with genuine open doorways.
  const walls: BoxInstanceSpec[] = [];
  for (const col of layout.colliders) {
    if (col.id.startsWith("col_ceil_") || col.id.startsWith("col_prop_")) {
      continue;
    }
    const isLintel = col.id.startsWith("col_lintel_");
    walls.push({
      position: [col.center[0], col.center[1], col.center[2]],
      rotationYRad: col.rotationY * DEG_TO_RAD,
      scale: [col.size[0], col.size[1], col.size[2]],
      color: isLintel ? "#FCEFF3" : "#FFF4F7",
    });
  }

  // 3. Tasteful doorway trim framing each opening WITHOUT encroaching into the clear 2.0m passage
  // Offset 4mm proud of wall/lintel end faces to eliminate coplanar z-fighting.
  const doorTrims: BoxInstanceSpec[] = [];
  const trimThickness = 0.06;
  const trimDepth = 0.30; // slightly deeper than 0.24m wall thickness so frame reads crisply
  const zFightBias = 0.004;
  for (const door of layout.doors) {
    const isVertWall = door.rotationY === 90 || door.rotationY === 270;
    const trimColor = door.style === "arch" ? "#C89B74" : "#D6B292";
    const jambOffset = door.width * 0.5 + trimThickness * 0.5 - zFightBias;
    const headerY = door.height + trimThickness * 0.5 - zFightBias;
    const dx = door.position[0];
    const dz = door.position[2];

    if (isVertWall) {
      // Wall runs along Z; doorway passage is along X
      doorTrims.push(
        {
          position: [dx, door.height * 0.5, dz - jambOffset],
          rotationYRad: 0,
          scale: [trimDepth, door.height, trimThickness],
          color: trimColor,
        },
        {
          position: [dx, door.height * 0.5, dz + jambOffset],
          rotationYRad: 0,
          scale: [trimDepth, door.height, trimThickness],
          color: trimColor,
        },
        {
          position: [dx, headerY, dz],
          rotationYRad: 0,
          scale: [trimDepth, trimThickness, door.width + trimThickness * 2],
          color: trimColor,
        },
      );
    } else {
      // Wall runs along X; doorway passage is along Z
      doorTrims.push(
        {
          position: [dx - jambOffset, door.height * 0.5, dz],
          rotationYRad: 0,
          scale: [trimThickness, door.height, trimDepth],
          color: trimColor,
        },
        {
          position: [dx + jambOffset, door.height * 0.5, dz],
          rotationYRad: 0,
          scale: [trimThickness, door.height, trimDepth],
          color: trimColor,
        },
        {
          position: [dx, headerY, dz],
          rotationYRad: 0,
          scale: [door.width + trimThickness * 2, trimThickness, trimDepth],
          color: trimColor,
        },
      );
    }
  }

  // 4. Placeholder artwork / video / text slots at exact layout.slots positions & orientations
  const slotFrames: BoxInstanceSpec[] = [];
  const slotPanels: BoxInstanceSpec[] = [];
  const frameDepth = 0.03;
  const panelDepth = 0.015;

  for (const slot of layout.slots) {
    if (occupiedSlotIds?.has(slot.id)) {
      continue;
    }
    const rotRad = slot.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rotRad);
    const nz = Math.cos(rotRad);
    const frameW = slot.maxWidth;
    const frameH = slot.maxHeight;
    const innerW = Math.max(0.25, frameW - 0.12);
    const innerH = Math.max(0.25, frameH - 0.12);

    let frameColor = "#C69B75";
    let panelColor = "#F7D6DF";
    if (slot.kind === "video") {
      frameColor = slot.special === "cinemaScreen" ? "#4C3B6E" : "#6D5BD0";
      panelColor = slot.special === "cinemaScreen" ? "#1E1A2B" : "#2D2740";
    } else if (slot.kind === "text") {
      frameColor = slot.special ? "#0F766E" : "#5B9A8B";
      panelColor = slot.special ? "#CCFBF1" : "#E6F7F3";
    } else if (slot.special === "mainHall") {
      frameColor = "#D4A84F";
      panelColor = "#FDE2EA";
    } else if (slot.row === 1) {
      panelColor = "#F3C6D4";
    }

    // Offset slightly inward along wall normal so backing sits cleanly flush on wall surface
    const fx = slot.position[0] + nx * (frameDepth * 0.5 + 0.005);
    const fz = slot.position[2] + nz * (frameDepth * 0.5 + 0.005);
    slotFrames.push({
      position: [fx, slot.position[1], fz],
      rotationYRad: rotRad,
      scale: [frameW, frameH, frameDepth],
      color: frameColor,
    });

    const px = slot.position[0] + nx * (frameDepth + panelDepth * 0.5 + 0.006);
    const pz = slot.position[2] + nz * (frameDepth + panelDepth * 0.5 + 0.006);
    slotPanels.push({
      position: [px, slot.position[1], pz],
      rotationYRad: rotRad,
      scale: [innerW, innerH, panelDepth],
      color: panelColor,
    });
  }

  // 5. Optional theme-linked benches (ONLY emitted when present in layout.props)
  const benches: BoxInstanceSpec[] = [];
  for (const prop of layout.props ?? []) {
    const rotRad = prop.rotationY * DEG_TO_RAD;
    const s = prop.scale ?? 1;
    const seatW = 1.6 * s;
    const seatD = 0.64 * s;
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    const px = prop.position[0];
    const py = prop.position[1];
    const pz = prop.position[2];

    // Bench seat
    benches.push({
      position: [px, py + 0.48 * s, pz],
      rotationYRad: rotRad,
      scale: [seatW, 0.1 * s, seatD],
      color: "#C4956A",
    });

    // Two supporting legs in rotated local frame
    const legOffset = 0.62 * s;
    for (const sign of [-1, 1]) {
      const lx = sign * legOffset;
      benches.push({
        position: [px + lx * cos, py + 0.22 * s, pz - lx * sin],
        rotationYRad: rotRad,
        scale: [0.12 * s, 0.44 * s, seatD * 0.85],
        color: "#A4744F",
      });
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -5;
    maxX = 5;
    minZ = -5;
    maxZ = 5;
  }
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const span = Math.max(10, maxX - minX, maxZ - minZ);

  return {
    spawn,
    floors,
    ceilings,
    walls,
    doorTrims,
    slotFrames,
    slotPanels,
    benches,
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX,
      centerZ,
      span,
      maxRoomHeight,
    },
  };
}
