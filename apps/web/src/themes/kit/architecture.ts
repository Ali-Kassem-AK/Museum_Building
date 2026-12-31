import * as THREE from "three";
import type {
  CeilingType,
  ColumnType,
  MuseumLayout,
  MuseumRoom,
  OpeningType,
  ThemePack,
} from "@our-museum/shared";
import { resolveClearArtworkSlots } from "../../artwork/wallClearance.js";
import type { BoxInstanceSpec } from "../../walk/generatedLayoutMeshData.js";

/**
 * Phase 9 Declarative 3D Architecture Kit Builder (Sections 2 & 3.3).
 *
 * Strictly data-driven — zero per-theme `if (themeId === ...)` branches.
 * Every architectural feature dispatches purely on:
 * - `architecture.wallKit`, `floorKit`, `ceilingKit`, `openingKit`, `columnKit`
 * - `palette`, `materials`, `lighting`
 *
 * Includes:
 * - Vertex-color AO darkening (0.25 m floor-wall & wall-ceiling band, 18% darker)
 * - Rhythmic 3.0 m column module avoiding artworks (>= 0.9 m) & openings (>= 0.6 m)
 * - Warm gradient artwork light-pool decals above/behind artworks
 * - Optional stained-glass / mashrabiya / lantern floor decals
 * - Outdoor freestanding plaster art panels on timber feet with perimeter garden hedge
 */

const DEG_TO_RAD = Math.PI / 180;

export interface CylinderInstanceSpec {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number]; // [radiusTop/Bottom scale X, height Y, radius Z]
  color: string;
}

export interface PlaneDecalSpec {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number];
  color: string;
}

export interface ArchPieceSpec {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  color: string;
}

export interface ThemeArchitectureSceneData {
  floors: BoxInstanceSpec[];
  walkways: BoxInstanceSpec[];
  ceilings: BoxInstanceSpec[];
  ceilingDetails: BoxInstanceSpec[];
  wallsPrimary: BoxInstanceSpec[];
  wallsSecondary: BoxInstanceSpec[];
  wallLintels: BoxInstanceSpec[];
  hedges: BoxInstanceSpec[];
  baseboards: BoxInstanceSpec[];
  cornices: BoxInstanceSpec[];
  openingTrims: ArchPieceSpec[];
  openingAccents: ArchPieceSpec[];
  columnBoxes: BoxInstanceSpec[];
  columnCylinders: CylinderInstanceSpec[];
  lightPools: PlaneDecalSpec[];
  floorDecals: PlaneDecalSpec[];
  stainedGlassPanes: BoxInstanceSpec[];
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

/**
 * Creates a unit 1×1×1 box geometry subdivided vertically into 3 bands with baked
 * vertex-color ambient occlusion: bottom & top `aoBandFrac` strips darken by `darkenAmount` (18%).
 * Zero extra draw calls or textures needed.
 */
export function createAoWallBoxGeometry(aoBandFrac = 0.075, darkenAmount = 0.18): THREE.BufferGeometry {
  const geom = new THREE.BoxGeometry(1, 1, 1, 1, 6, 1);
  const pos = geom.attributes.position;
  if (!pos) return geom;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const f = Math.max(0.02, Math.min(0.25, aoBandFrac));
  const dark = Math.max(0.5, 1 - darkenAmount);

  for (let i = 0; i < count; i += 1) {
    const y = pos.getY(i); // -0.5 .. +0.5
    const distFromEdge = Math.min(y + 0.5, 0.5 - y);
    const t = Math.min(1, distFromEdge / f);
    const shade = dark + (1 - dark) * t;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geom;
}

function getRoomBounds(room: MuseumRoom): {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  w: number;
  d: number;
  cx: number;
  cz: number;
} {
  let x0 = Number.POSITIVE_INFINITY;
  let z0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let z1 = Number.NEGATIVE_INFINITY;
  for (const [fx, fz] of room.footprint) {
    if (fx < x0) x0 = fx;
    if (fx > x1) x1 = fx;
    if (fz < z0) z0 = fz;
    if (fz > z1) z1 = fz;
  }
  return {
    x0,
    z0,
    x1,
    z1,
    w: Math.max(0.5, x1 - x0),
    d: Math.max(0.5, z1 - z0),
    cx: (x0 + x1) * 0.5,
    cz: (z0 + z1) * 0.5,
  };
}

function addOpeningGeometry(
  openingKit: OpeningType,
  door: MuseumLayout["doors"][number],
  trimColor: string,
  accentColor: string,
  trims: ArchPieceSpec[],
  accents: ArchPieceSpec[],
): void {
  const isVert = door.rotationY === 90 || door.rotationY === 270;
  const dx = door.position[0];
  const dz = door.position[2];
  const halfW = door.width * 0.5;
  const h = door.height;
  const baseRotY = isVert ? Math.PI / 2 : 0;

  // Helper placing piece in door-local space: lx along opening width, ly vertical, lz through wall
  const pushLocal = (
    target: ArchPieceSpec[],
    lx: number,
    ly: number,
    lz: number,
    sx: number,
    sy: number,
    sz: number,
    color: string,
    rollZ = 0,
  ) => {
    const cos = Math.cos(baseRotY);
    const sin = Math.sin(baseRotY);
    target.push({
      position: [dx + lx * cos + lz * sin, ly, dz - lx * sin + lz * cos],
      rotation: [0, baseRotY, rollZ],
      scale: [sx, sy, sz],
      color,
    });
  };

  const depth = 0.31;
  const jambW = openingKit === "steel-frame" ? 0.045 : openingKit === "pylon" ? 0.16 : 0.085;
  const jambX = halfW + jambW * 0.5 - 0.005;

  // Jambs (left & right)
  if (openingKit === "pylon") {
    // Battered tapered pylon piers (slight inward lean)
    pushLocal(trims, -jambX - 0.05, h * 0.5, 0, 0.24, h + 0.18, depth + 0.06, trimColor, -0.055);
    pushLocal(trims, jambX + 0.05, h * 0.5, 0, 0.24, h + 0.18, depth + 0.06, trimColor, 0.055);
    // Cavetto cornice lintel
    pushLocal(trims, 0, h + 0.14, 0, door.width + 0.72, 0.22, depth + 0.12, trimColor);
    pushLocal(accents, 0, h + 0.27, 0, door.width + 0.84, 0.06, depth + 0.18, accentColor);
    return;
  }

  pushLocal(trims, -jambX, h * 0.5, 0, jambW, h, depth, trimColor);
  pushLocal(trims, jambX, h * 0.5, 0, jambW, h, depth, trimColor);

  if (openingKit === "rect-moulded") {
    pushLocal(trims, 0, h + 0.06, 0, door.width + jambW * 2 + 0.08, 0.12, depth + 0.03, trimColor);
    pushLocal(accents, 0, h + 0.15, 0, door.width + jambW * 2 + 0.2, 0.05, depth + 0.07, accentColor);
  } else if (openingKit === "post-and-lintel" || openingKit === "timber-cottage") {
    const lintelH = openingKit === "timber-cottage" ? 0.16 : 0.11;
    pushLocal(trims, 0, h + lintelH * 0.5, 0, door.width + jambW * 2 + 0.14, lintelH, depth + 0.04, trimColor);
    if (openingKit === "timber-cottage") {
      // Angled timber knee braces at top corners
      pushLocal(accents, -halfW + 0.18, h - 0.18, 0, 0.07, 0.42, depth * 0.7, trimColor, -Math.PI / 4);
      pushLocal(accents, halfW - 0.18, h - 0.18, 0, 0.07, 0.42, depth * 0.7, trimColor, Math.PI / 4);
    }
  } else if (openingKit === "steel-frame") {
    pushLocal(trims, 0, h + 0.025, 0, door.width + jambW * 2, 0.05, depth + 0.01, trimColor);
    // Subtle industrial transom mullion bar above lintel
    pushLocal(accents, 0, h + 0.24, 0, door.width + jambW * 2, 0.03, depth * 0.6, trimColor);
    pushLocal(accents, -halfW * 0.45, h + 0.13, 0, 0.025, 0.22, depth * 0.5, trimColor);
    pushLocal(accents, halfW * 0.45, h + 0.13, 0, 0.025, 0.22, depth * 0.5, trimColor);
  } else if (openingKit === "shoji-frame") {
    pushLocal(trims, 0, h + 0.04, 0, door.width + jambW * 2 + 0.04, 0.08, depth + 0.02, trimColor);
    // Clean Kumiko lattice transom above opening
    pushLocal(trims, 0, h + 0.34, 0, door.width + jambW * 2 + 0.04, 0.06, depth, trimColor);
    for (let i = -2; i <= 2; i += 1) {
      pushLocal(accents, (i * door.width) / 6, h + 0.19, 0, 0.028, 0.26, depth * 0.45, trimColor);
    }
  } else if (openingKit === "stepped-deco") {
    // Three signature Art Deco ziggurat steps with brass edge accents
    for (let s = 0; s < 3; s += 1) {
      const w = door.width + jambW * 2 + 0.18 - s * 0.34;
      const y = h + 0.06 + s * 0.11;
      pushLocal(trims, 0, y, 0, w, 0.1, depth + 0.03 - s * 0.01, trimColor);
      pushLocal(accents, 0, y + 0.052, 0, w + 0.02, 0.02, depth + 0.05 - s * 0.01, accentColor);
    }
  } else if (openingKit === "flower-arbor") {
    // Timber pergola posts + lattice arch beam + subtle blossom clusters strictly at top
    pushLocal(trims, 0, h + 0.08, 0, door.width + 0.44, 0.09, depth + 0.2, trimColor);
    for (let i = -2; i <= 2; i += 1) {
      pushLocal(trims, (i * door.width) / 4.2, h + 0.15, 0, 0.06, 0.06, depth + 0.38, trimColor);
    }
    pushLocal(accents, -halfW * 0.65, h + 0.18, 0.1, 0.28, 0.14, 0.22, accentColor);
    pushLocal(accents, halfW * 0.65, h + 0.18, -0.08, 0.26, 0.14, 0.2, accentColor);
  } else {
    // Arched openings: roman-arch, pointed-arch, horseshoe-arch, keyhole-arch
    const segs = 7;
    const archRise =
      openingKit === "pointed-arch"
        ? 0.56
        : openingKit === "keyhole-arch"
          ? 0.52
          : openingKit === "horseshoe-arch"
            ? 0.48
            : 0.42;
    const startY = h - archRise * 0.55;
    for (let i = 0; i < segs; i += 1) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const tm = (t0 + t1) * 0.5;
      const a0 = Math.PI * (1 - t0);
      const a1 = Math.PI * (1 - t1);

      const pinch =
        openingKit === "keyhole-arch" && (i === 0 || i === segs - 1)
          ? 0.86
          : openingKit === "horseshoe-arch" && (i === 0 || i === segs - 1)
            ? 0.92
            : 1.0;

      const x0 = Math.cos(a0) * halfW * pinch;
      const x1 = Math.cos(a1) * halfW * pinch;
      const yFactor0 = openingKit === "pointed-arch" ? Math.pow(Math.sin(a0), 0.72) : Math.sin(a0);
      const yFactor1 = openingKit === "pointed-arch" ? Math.pow(Math.sin(a1), 0.72) : Math.sin(a1);
      const y0 = startY + yFactor0 * archRise;
      const y1 = startY + yFactor1 * archRise;

      const segLen = Math.hypot(x1 - x0, y1 - y0) + 0.05;
      const segAng = Math.atan2(y1 - y0, x1 - x0);
      const col = i === Math.floor(segs / 2) ? accentColor : trimColor;
      pushLocal(
        trims,
        (x0 + x1) * 0.5,
        (y0 + y1) * 0.5,
        0,
        segLen,
        0.1,
        depth + 0.02,
        col,
        segAng,
      );
      if (openingKit === "keyhole-arch" && (i === 0 || i === segs - 1)) {
        // Distinctive inward corbel shoulder of Moroccan keyhole arch
        const side = tm < 0.5 ? -1 : 1;
        pushLocal(accents, side * (halfW - 0.08), startY - 0.05, 0, 0.16, 0.07, depth + 0.03, accentColor);
      }
    }
  }
}

function addColumnAt(
  kit: ColumnType,
  x: number,
  z: number,
  height: number,
  rotY: number,
  colColor: string,
  accentColor: string,
  boxes: BoxInstanceSpec[],
  cyls: CylinderInstanceSpec[],
): void {
  if (kit === "none") return;

  if (kit === "doric") {
    cyls.push({ position: [x, height * 0.5, z], rotation: [0, 0, 0], scale: [0.16, height - 0.24, 0.16], color: colColor });
    boxes.push(
      { position: [x, 0.1, z], rotationYRad: rotY, scale: [0.42, 0.2, 0.42], color: colColor },
      { position: [x, height - 0.1, z], rotationYRad: rotY, scale: [0.44, 0.18, 0.44], color: colColor },
    );
  } else if (kit === "ionic-pilaster") {
    boxes.push(
      { position: [x, height * 0.5, z], rotationYRad: rotY, scale: [0.28, height - 0.28, 0.12], color: colColor },
      { position: [x, 0.12, z], rotationYRad: rotY, scale: [0.34, 0.24, 0.16], color: colColor },
      { position: [x, height - 0.12, z], rotationYRad: rotY, scale: [0.38, 0.16, 0.18], color: accentColor },
    );
  } else if (kit === "compound-gothic") {
    cyls.push(
      { position: [x, height * 0.5, z], rotation: [0, 0, 0], scale: [0.14, height, 0.14], color: colColor },
      { position: [x + 0.1, height * 0.5, z], rotation: [0, 0, 0], scale: [0.075, height, 0.075], color: colColor },
      { position: [x - 0.1, height * 0.5, z], rotation: [0, 0, 0], scale: [0.075, height, 0.075], color: colColor },
    );
    boxes.push({ position: [x, height - 0.14, z], rotationYRad: rotY, scale: [0.36, 0.18, 0.36], color: colColor });
  } else if (kit === "papyrus") {
    cyls.push(
      { position: [x, height * 0.46, z], rotation: [0, 0, 0], scale: [0.17, height - 0.45, 0.17], color: colColor },
      // Papyrus bell capital with turquoise necking band
      { position: [x, height - 0.26, z], rotation: [0, 0, 0], scale: [0.24, 0.22, 0.24], color: colColor },
      { position: [x, height - 0.4, z], rotation: [0, 0, 0], scale: [0.19, 0.08, 0.19], color: accentColor },
    );
    boxes.push({ position: [x, 0.1, z], rotationYRad: rotY, scale: [0.46, 0.2, 0.46], color: colColor });
  } else if (kit === "slender-twin") {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const off = 0.11;
    cyls.push(
      { position: [x + off * cos, height * 0.5, z - off * sin], rotation: [0, 0, 0], scale: [0.065, height - 0.28, 0.065], color: colColor },
      { position: [x - off * cos, height * 0.5, z + off * sin], rotation: [0, 0, 0], scale: [0.065, height - 0.28, 0.065], color: colColor },
    );
    boxes.push(
      { position: [x, 0.1, z], rotationYRad: rotY, scale: [0.38, 0.2, 0.22], color: colColor },
      { position: [x, height - 0.12, z], rotationYRad: rotY, scale: [0.42, 0.18, 0.24], color: accentColor },
    );
  } else if (kit === "steel-i") {
    // I-beam web + two flanges
    boxes.push(
      { position: [x, height * 0.5, z], rotationYRad: rotY, scale: [0.22, height, 0.04], color: colColor },
      { position: [x, height * 0.5, z], rotationYRad: rotY, scale: [0.04, height, 0.22], color: colColor },
      { position: [x, 0.04, z], rotationYRad: rotY, scale: [0.32, 0.08, 0.32], color: accentColor },
    );
  } else if (kit === "timber-post") {
    boxes.push(
      { position: [x, height * 0.5, z], rotationYRad: rotY, scale: [0.16, height, 0.16], color: colColor },
      { position: [x, 0.08, z], rotationYRad: rotY, scale: [0.22, 0.16, 0.22], color: colColor },
    );
  } else if (kit === "fluted-deco") {
    boxes.push(
      { position: [x, height * 0.5, z], rotationYRad: rotY, scale: [0.26, height - 0.22, 0.16], color: colColor },
      { position: [x, 0.14, z], rotationYRad: rotY, scale: [0.32, 0.28, 0.22], color: accentColor },
      { position: [x, height - 0.14, z], rotationYRad: rotY, scale: [0.34, 0.24, 0.22], color: accentColor },
    );
  }
}

function addCeilingDetails(
  ceilingKit: CeilingType,
  rb: ReturnType<typeof getRoomBounds>,
  roomHeight: number,
  floorY: number,
  pack: ThemePack,
  details: BoxInstanceSpec[],
): void {
  const yTop = floorY + roomHeight;
  const ribColor = pack.architecture?.ceilingRibColor ?? pack.palette.accent;
  const ceilColor = pack.palette.ceiling;

  if (ceilingKit === "beams-timber" || ceilingKit === "pitched-cottage") {
    const count = Math.max(2, Math.floor(rb.w / 2.2));
    for (let i = 1; i <= count; i += 1) {
      const bx = rb.x0 + (rb.w * i) / (count + 1);
      details.push({
        position: [bx, yTop - 0.12, rb.cz],
        rotationYRad: 0,
        scale: [0.14, 0.2, rb.d - 0.12],
        color: ribColor,
      });
    }
    if (ceilingKit === "pitched-cottage") {
      // Ridge beam running length of room
      details.push({
        position: [rb.cx, yTop - 0.05, rb.cz],
        rotationYRad: 0,
        scale: [rb.w - 0.12, 0.16, 0.18],
        color: ribColor,
      });
    }
  } else if (ceilingKit === "steel-truss") {
    const count = Math.max(2, Math.floor(rb.w / 3.0));
    for (let i = 1; i <= count; i += 1) {
      const bx = rb.x0 + (rb.w * i) / (count + 1);
      // Top & bottom steel chords + vertical posts
      details.push(
        { position: [bx, yTop - 0.12, rb.cz], rotationYRad: 0, scale: [0.08, 0.08, rb.d - 0.2], color: ribColor },
        { position: [bx, yTop - 0.54, rb.cz], rotationYRad: 0, scale: [0.07, 0.07, rb.d - 0.2], color: ribColor },
      );
      const struts = Math.max(2, Math.floor(rb.d / 2.2));
      for (let s = 1; s <= struts; s += 1) {
        const bz = rb.z0 + (rb.d * s) / (struts + 1);
        details.push({
          position: [bx, yTop - 0.33, bz],
          rotationYRad: 0,
          scale: [0.06, 0.42, 0.06],
          color: ribColor,
        });
      }
    }
  } else if (ceilingKit === "coffered") {
    // Deep gallery coffer perimeter frame beams
    const step = 3.0;
    const nx = Math.max(1, Math.floor(rb.w / step));
    const nz = Math.max(1, Math.floor(rb.d / step));
    for (let i = 1; i < nx; i += 1) {
      details.push({
        position: [rb.x0 + (rb.w * i) / nx, yTop - 0.11, rb.cz],
        rotationYRad: 0,
        scale: [0.18, 0.2, rb.d - 0.1],
        color: ceilColor,
      });
    }
    for (let j = 1; j < nz; j += 1) {
      details.push({
        position: [rb.cx, yTop - 0.11, rb.z0 + (rb.d * j) / nz],
        rotationYRad: 0,
        scale: [rb.w - 0.1, 0.2, 0.18],
        color: ceilColor,
      });
    }
  } else if (ceilingKit === "vault-ribbed") {
    const bays = Math.max(2, Math.floor(Math.max(rb.w, rb.d) / 3.0));
    const alongX = rb.w >= rb.d;
    for (let i = 1; i < bays; i += 1) {
      if (alongX) {
        const x = rb.x0 + (rb.w * i) / bays;
        details.push({ position: [x, yTop - 0.16, rb.cz], rotationYRad: 0, scale: [0.16, 0.26, rb.d - 0.1], color: ribColor });
      } else {
        const z = rb.z0 + (rb.d * i) / bays;
        details.push({ position: [rb.cx, yTop - 0.16, z], rotationYRad: 0, scale: [rb.w - 0.1, 0.26, 0.16], color: ribColor });
      }
    }
  } else if (ceilingKit === "barrel-painted") {
    const bays = Math.max(2, Math.floor(rb.w / 3.0));
    for (let i = 1; i < bays; i += 1) {
      details.push({
        position: [rb.x0 + (rb.w * i) / bays, yTop - 0.12, rb.cz],
        rotationYRad: 0,
        scale: [0.14, 0.18, rb.d - 0.12],
        color: ribColor,
      });
    }
  } else if (ceilingKit === "stepped-deco") {
    // Stepped tray ceiling inset with brass highlight rim
    const insetW = Math.max(1.2, rb.w - 1.2);
    const insetD = Math.max(1.2, rb.d - 1.2);
    details.push(
      { position: [rb.cx, yTop - 0.14, rb.z0 + 0.3], rotationYRad: 0, scale: [rb.w - 0.1, 0.24, 0.6], color: ceilColor },
      { position: [rb.cx, yTop - 0.14, rb.z1 - 0.3], rotationYRad: 0, scale: [rb.w - 0.1, 0.24, 0.6], color: ceilColor },
      { position: [rb.x0 + 0.3, yTop - 0.14, rb.cz], rotationYRad: 0, scale: [0.6, 0.24, insetD], color: ceilColor },
      { position: [rb.x1 - 0.3, yTop - 0.14, rb.cz], rotationYRad: 0, scale: [0.6, 0.24, insetD], color: ceilColor },
      // Thin brass inner cove edge
      { position: [rb.cx, yTop - 0.25, rb.z0 + 0.61], rotationYRad: 0, scale: [insetW, 0.04, 0.04], color: ribColor },
      { position: [rb.cx, yTop - 0.25, rb.z1 - 0.61], rotationYRad: 0, scale: [insetW, 0.04, 0.04], color: ribColor },
    );
  } else if (ceilingKit === "muqarnas-lite") {
    // Open courtyard sky in center surrounded by stepped muqarnas-lite gallery eaves & corner tiers
    const eave = Math.min(1.15, Math.min(rb.w, rb.d) * 0.24);
    details.push(
      { position: [rb.cx, yTop - 0.1, rb.z0 + eave * 0.5], rotationYRad: 0, scale: [rb.w, 0.2, eave], color: ceilColor },
      { position: [rb.cx, yTop - 0.1, rb.z1 - eave * 0.5], rotationYRad: 0, scale: [rb.w, 0.2, eave], color: ceilColor },
      { position: [rb.x0 + eave * 0.5, yTop - 0.1, rb.cz], rotationYRad: 0, scale: [eave, 0.2, rb.d - eave * 2], color: ceilColor },
      { position: [rb.x1 - eave * 0.5, yTop - 0.1, rb.cz], rotationYRad: 0, scale: [eave, 0.2, rb.d - eave * 2], color: ceilColor },
    );
    // Stepped muqarnas-lite geometric corner brackets at all 4 room corners
    for (const [cx, cz] of [
      [rb.x0 + 0.45, rb.z0 + 0.45],
      [rb.x1 - 0.45, rb.z0 + 0.45],
      [rb.x0 + 0.45, rb.z1 - 0.45],
      [rb.x1 - 0.45, rb.z1 - 0.45],
    ] as const) {
      details.push(
        { position: [cx, yTop - 0.26, cz], rotationYRad: Math.PI / 4, scale: [0.58, 0.14, 0.58], color: ceilColor },
        { position: [cx, yTop - 0.38, cz], rotationYRad: Math.PI / 4, scale: [0.36, 0.12, 0.36], color: ribColor },
      );
    }
  } else if (ceilingKit === "lattice-wood") {
    const count = Math.max(2, Math.floor(rb.w / 1.8));
    for (let i = 1; i <= count; i += 1) {
      details.push({
        position: [rb.x0 + (rb.w * i) / (count + 1), yTop - 0.08, rb.cz],
        rotationYRad: 0,
        scale: [0.09, 0.12, rb.d - 0.1],
        color: ribColor,
      });
    }
  } else if (ceilingKit === "flat-skylight") {
    // Crisp recessed skylight border curb
    const insetW = Math.max(1.2, rb.w * 0.55);
    const insetD = Math.max(1.2, rb.d * 0.55);
    details.push(
      { position: [rb.cx, yTop - 0.07, rb.cz - insetD * 0.5], rotationYRad: 0, scale: [insetW, 0.12, 0.09], color: ribColor },
      { position: [rb.cx, yTop - 0.07, rb.cz + insetD * 0.5], rotationYRad: 0, scale: [insetW, 0.12, 0.09], color: ribColor },
      { position: [rb.cx - insetW * 0.5, yTop - 0.07, rb.cz], rotationYRad: 0, scale: [0.09, 0.12, insetD], color: ribColor },
      { position: [rb.cx + insetW * 0.5, yTop - 0.07, rb.cz], rotationYRad: 0, scale: [0.09, 0.12, insetD], color: ribColor },
    );
  }
}

/**
 * Pure builder converting `(MuseumLayout, ThemePack)` into batched architectural instances.
 */
export function buildThemeArchitectureData(
  layout: MuseumLayout,
  pack: ThemePack,
  occupiedSlotIds?: ReadonlySet<string>,
): ThemeArchitectureSceneData {
  const arch = pack.architecture;
  const ceilingKit: CeilingType = arch?.ceilingKit ?? "coffered";
  const openingKit: OpeningType = arch?.openingKit ?? "rect-moulded";
  const columnKit: ColumnType = arch?.columnKit ?? "none";
  const isOutdoorPanels = Boolean(arch?.outdoorWallPanels);
  const columnModuleM = arch?.columnModuleM ?? 3.0;

  const floors: BoxInstanceSpec[] = [];
  const walkways: BoxInstanceSpec[] = [];
  const ceilings: BoxInstanceSpec[] = [];
  const ceilingDetails: BoxInstanceSpec[] = [];
  const wallsPrimary: BoxInstanceSpec[] = [];
  const wallsSecondary: BoxInstanceSpec[] = [];
  const wallLintels: BoxInstanceSpec[] = [];
  const hedges: BoxInstanceSpec[] = [];
  const baseboards: BoxInstanceSpec[] = [];
  const cornices: BoxInstanceSpec[] = [];
  const openingTrims: ArchPieceSpec[] = [];
  const openingAccents: ArchPieceSpec[] = [];
  const columnBoxes: BoxInstanceSpec[] = [];
  const columnCylinders: CylinderInstanceSpec[] = [];
  const lightPools: PlaneDecalSpec[] = [];
  const floorDecals: PlaneDecalSpec[] = [];
  const stainedGlassPanes: BoxInstanceSpec[] = [];

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let maxRoomHeight = 3.6;

  // 1. Rooms: Floors, Walkways, Ceilings, Ceiling Architecture, Floor Decals, High Stained Glass
  for (let rIdx = 0; rIdx < layout.rooms.length; rIdx += 1) {
    const room = layout.rooms[rIdx]!;
    const rb = getRoomBounds(room);
    if (rb.x0 < minX) minX = rb.x0;
    if (rb.x1 > maxX) maxX = rb.x1;
    if (rb.z0 < minZ) minZ = rb.z0;
    if (rb.z1 > maxZ) maxZ = rb.z1;
    if (room.height > maxRoomHeight) maxRoomHeight = room.height;

    const floorY = room.floorY ?? 0;
    const isCinema = room.kind === "cinema";
    const floorColor = isCinema ? "#2A242E" : "#ffffff"; // Multiplied by procedural floor texture

    floors.push({
      position: [rb.cx, floorY - 0.02, rb.cz],
      rotationYRad: 0,
      scale: [rb.w + 0.04, 0.04, rb.d + 0.04],
      color: floorColor,
    });

    // Optional walkway border (e.g., Japanese Zen dark plank walkways around tatami rooms)
    if (arch?.walkwayColor && !isCinema) {
      const strip = 0.55;
      walkways.push(
        { position: [rb.cx, floorY + 0.005, rb.z0 + strip * 0.5], rotationYRad: 0, scale: [rb.w, 0.01, strip], color: arch.walkwayColor },
        { position: [rb.cx, floorY + 0.005, rb.z1 - strip * 0.5], rotationYRad: 0, scale: [rb.w, 0.01, strip], color: arch.walkwayColor },
      );
    }

    // Ceiling slab (omitted for open-sky and muqarnas-lite open courtyard center)
    if (ceilingKit !== "open-sky" && ceilingKit !== "muqarnas-lite") {
      ceilings.push({
        position: [rb.cx, floorY + room.height + 0.03, rb.cz],
        rotationYRad: 0,
        scale: [rb.w + 0.24, 0.06, rb.d + 0.24],
        color: isCinema ? "#201C26" : "#ffffff",
      });
    }

    if (!isCinema) {
      addCeilingDetails(ceilingKit, rb, room.height, floorY, pack, ceilingDetails);
    }

    // Soft colored floor decal patches (stained glass / mashrabiya / lantern light pools)
    if (pack.lighting.floorDecalPattern && pack.lighting.floorDecalPattern !== "none" && !isCinema) {
      const decalSize = Math.min(rb.w, rb.d) * 0.52;
      floorDecals.push({
        position: [rb.cx, floorY + 0.012, rb.cz],
        rotation: [-Math.PI / 2, 0, 0],
        scale: [decalSize, decalSize],
        color: "#ffffff",
      });
    }

    // High clerestory abstract geometric stained-glass windows (Gothic Cathedral, strictly high >= 3.2 m, no figures/symbols)
    if (arch?.stainedGlassColors && arch.stainedGlassColors.length > 0 && room.height >= 4.0) {
      const glassY = Math.min(room.height - 0.9, Math.max(3.35, room.height * 0.72));
      const cA = arch.stainedGlassColors[0]!;
      const cB = arch.stainedGlassColors[1] ?? cA;
      stainedGlassPanes.push(
        { position: [rb.cx - rb.w * 0.2, glassY, rb.z0 + 0.16], rotationYRad: 0, scale: [0.72, 1.25, 0.06], color: cA },
        { position: [rb.cx + rb.w * 0.2, glassY, rb.z0 + 0.16], rotationYRad: 0, scale: [0.72, 1.25, 0.06], color: cB },
        { position: [rb.cx, glassY, rb.z1 - 0.16], rotationYRad: 0, scale: [0.85, 1.3, 0.06], color: cA },
      );
    }

    // Rhythmic 3 m architectural columns along room perimeter (never blocking artworks or openings)
    if (columnKit !== "none" && !isCinema) {
      const colColor = pack.materials?.trimColor ?? pack.palette.secondary;
      const colAccent = pack.palette.accent;
      const inset = 0.22;
      const candidates: Array<{ x: number; z: number; rotY: number }> = [];

      const countX = Math.max(1, Math.floor(rb.w / columnModuleM));
      for (let i = 0; i <= countX; i += 1) {
        const cx = rb.x0 + 0.35 + ((rb.w - 0.7) * i) / Math.max(1, countX);
        candidates.push({ x: cx, z: rb.z0 + inset, rotY: 0 });
        candidates.push({ x: cx, z: rb.z1 - inset, rotY: Math.PI });
      }
      const countZ = Math.max(1, Math.floor(rb.d / columnModuleM));
      for (let j = 1; j < countZ; j += 1) {
        const cz = rb.z0 + 0.35 + ((rb.d - 0.7) * j) / Math.max(1, countZ);
        candidates.push({ x: rb.x0 + inset, z: cz, rotY: Math.PI / 2 });
        candidates.push({ x: rb.x1 - inset, z: cz, rotY: -Math.PI / 2 });
      }

      for (const cand of candidates) {
        let blocked = false;
        for (const door of layout.doors) {
          if (Math.hypot(cand.x - door.position[0], cand.z - door.position[2]) < door.width * 0.5 + 0.65) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        for (const slot of layout.slots) {
          if (Math.hypot(cand.x - slot.position[0], cand.z - slot.position[2]) < slot.maxWidth * 0.5 + 0.45) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        addColumnAt(
          columnKit,
          cand.x,
          cand.z,
          room.height,
          cand.rotY,
          colColor,
          colAccent,
          columnBoxes,
          columnCylinders,
        );
      }
    }
  }

  // 2. Structural walls derived 1:1 from layout.colliders
  const hasSecondaryWall = Boolean(pack.materials?.secondaryWallColor);
  const baseboardH = arch?.baseboard.height ?? 0.14;
  const baseboardColor = arch?.baseboard.color ?? pack.palette.secondary;
  const corniceH = arch?.cornice?.height ?? 0;
  const corniceColor = arch?.cornice?.color ?? pack.palette.ceiling;

  let wallIdx = 0;
  for (const col of layout.colliders) {
    if (col.id.startsWith("col_ceil_") || col.id.startsWith("col_prop_")) continue;
    const isLintel = col.id.startsWith("col_lintel_");
    const rotRad = col.rotationY * DEG_TO_RAD;

    if (isOutdoorPanels) {
      // Outdoor garden (Cherry Blossom Garden): low trimmed garden hedge along perimeter,
      // with clean freestanding plaster art panels on timber feet!
      if (!isLintel) {
        hedges.push({
          position: [col.center[0], 0.95, col.center[2]],
          rotationYRad: rotRad,
          scale: [col.size[0], 1.9, col.size[2] + 0.12],
          color: "#5E7B52",
        });
      }
      wallIdx += 1;
      continue;
    }

    if (isLintel) {
      // Door lintels sit strictly above openings (~2.6m..top), so render plain calm wall tone
      // without repeating lower floor-level wainscot or tile dado patterns!
      wallLintels.push({
        position: [col.center[0], col.center[1], col.center[2]],
        rotationYRad: rotRad,
        scale: [col.size[0], col.size[1], col.size[2]],
        color: pack.palette.wall,
      });
      wallIdx += 1;
      continue;
    }

    const useAlt = hasSecondaryWall && wallIdx % 3 === 1;
    const spec: BoxInstanceSpec = {
      position: [col.center[0], col.center[1], col.center[2]],
      rotationYRad: rotRad,
      scale: [col.size[0], col.size[1], col.size[2]],
      color: "#ffffff",
    };
    if (useAlt) wallsSecondary.push(spec);
    else wallsPrimary.push(spec);

    // Architectural baseboard & cornice bands along full-height walls
    if (!isLintel && baseboardH > 0.01) {
      baseboards.push({
        position: [col.center[0], baseboardH * 0.5, col.center[2]],
        rotationYRad: rotRad,
        scale: [col.size[0] + 0.02, baseboardH, col.size[2] + 0.04],
        color: baseboardColor,
      });
    }
    if (!isLintel && corniceH > 0.01) {
      const topY = col.center[1] + col.size[1] * 0.5;
      cornices.push({
        position: [col.center[0], topY - corniceH * 0.5, col.center[2]],
        rotationYRad: rotRad,
        scale: [col.size[0] + 0.03, corniceH, col.size[2] + 0.08],
        color: corniceColor,
      });
    }
    wallIdx += 1;
  }

  // Outdoor freestanding pale plaster art panels on timber feet behind every slot
  if (isOutdoorPanels) {
    for (const slot of layout.slots) {
      const rotRad = slot.rotationY * DEG_TO_RAD;
      const nx = Math.sin(rotRad);
      const nz = Math.cos(rotRad);
      const panelW = Math.max(1.5, slot.maxWidth + 0.42);
      const panelH = Math.max(2.25, slot.maxHeight + 0.65);
      const panelCenterY = Math.max(1.22, slot.position[1]);
      // Freestanding pale plaster art panel slightly behind slot
      wallsPrimary.push({
        position: [slot.position[0] - nx * 0.04, panelCenterY, slot.position[2] - nz * 0.04],
        rotationYRad: rotRad,
        scale: [panelW, panelH, 0.09],
        color: "#ffffff",
      });
      // Timber feet posts left & right supporting the panel
      const cos = Math.cos(rotRad);
      const sin = Math.sin(rotRad);
      for (const side of [-1, 1]) {
        const lx = side * (panelW * 0.42);
        baseboards.push({
          position: [
            slot.position[0] - nx * 0.04 + lx * cos,
            0.18,
            slot.position[2] - nz * 0.04 - lx * sin,
          ],
          rotationYRad: rotRad,
          scale: [0.1, 0.36, 0.34],
          color: "#8D633F",
        });
      }
    }
  }

  // 3. Declarative Door / Opening Trim + clean solid doorway jamb liners
  // The jamb liners cap the 0.24 m exposed wall end-faces inside every doorway so
  // horizontal wall patterns (zellige/dado/blocks) never stretch vertically across door reveals.
  const trimColor = pack.materials?.trimColor ?? pack.palette.secondary;
  const accentColor = pack.palette.accent;
  const jambLinerColor = pack.materials?.trimColor ?? pack.palette.wall;
  for (const door of layout.doors) {
    addOpeningGeometry(openingKit, door, trimColor, accentColor, openingTrims, openingAccents);
    if (!isOutdoorPanels) {
      const isVert = door.rotationY === 90 || door.rotationY === 270;
      const halfW = door.width * 0.5;
      const dx = door.position[0];
      const dz = door.position[2];
      const linerThick = 0.018;
      const linerDepth = 0.256; // slightly proud of 0.24m wall thickness to prevent z-fighting
      if (isVert) {
        wallLintels.push(
          { position: [dx, door.height * 0.5, dz - halfW + linerThick * 0.35], rotationYRad: 0, scale: [linerDepth, door.height, linerThick], color: jambLinerColor },
          { position: [dx, door.height * 0.5, dz + halfW - linerThick * 0.35], rotationYRad: 0, scale: [linerDepth, door.height, linerThick], color: jambLinerColor },
        );
      } else {
        wallLintels.push(
          { position: [dx - halfW + linerThick * 0.35, door.height * 0.5, dz], rotationYRad: 0, scale: [linerThick, door.height, linerDepth], color: jambLinerColor },
          { position: [dx + halfW - linerThick * 0.35, door.height * 0.5, dz], rotationYRad: 0, scale: [linerThick, door.height, linerDepth], color: jambLinerColor },
        );
      }
    }
  }

  // 4. Warm Gradient Artwork Light-Pool Decals above every artwork slot (Section 2)
  const poolRadius = pack.lighting.artworkPool?.radius ?? 1.25;
  const clearSlotMap = resolveClearArtworkSlots(layout, pack);
  for (const rawSlot of layout.slots) {
    const slot = clearSlotMap.get(rawSlot.id) ?? rawSlot;
    if (slot.kind === "text" || slot.special === "cinemaScreen") continue;
    // Show pools on occupied slots (or all image/video slots when previewing empty museum)
    if (occupiedSlotIds && occupiedSlotIds.size > 0 && !occupiedSlotIds.has(slot.id)) {
      continue;
    }
    const rotRad = slot.rotationY * DEG_TO_RAD;
    const nx = Math.sin(rotRad);
    const nz = Math.cos(rotRad);
    lightPools.push({
      position: [
        slot.position[0] + nx * 0.006,
        slot.position[1] + slot.maxHeight * 0.16,
        slot.position[2] + nz * 0.006,
      ],
      rotation: [0, rotRad, 0],
      scale: [Math.max(1.3, slot.maxWidth * 1.45), Math.max(1.3, slot.maxHeight * 1.55) * (poolRadius / 1.25)],
      color: "#ffffff",
    });
  }

  if (!Number.isFinite(minX)) {
    minX = -5;
    maxX = 5;
    minZ = -5;
    maxZ = 5;
  }

  return {
    floors,
    walkways,
    ceilings,
    ceilingDetails,
    wallsPrimary,
    wallsSecondary,
    wallLintels,
    hedges,
    baseboards,
    cornices,
    openingTrims,
    openingAccents,
    columnBoxes,
    columnCylinders,
    lightPools,
    floorDecals,
    stainedGlassPanes,
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX: (minX + maxX) * 0.5,
      centerZ: (minZ + maxZ) * 0.5,
      span: Math.max(10, maxX - minX, maxZ - minZ),
      maxRoomHeight,
    },
  };
}
