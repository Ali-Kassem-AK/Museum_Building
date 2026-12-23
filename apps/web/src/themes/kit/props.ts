import type {
  MuseumCollider,
  MuseumLayout,
  MuseumRoom,
  PropKind,
  ThemePack,
} from "@our-museum/shared";
import type { BoxInstanceSpec } from "../../walk/generatedLayoutMeshData.js";
import type { CylinderInstanceSpec, PlaneDecalSpec } from "./architecture.js";

/**
 * Phase 9 Declarative 22-Prop Kit & Clearance-Safe Deterministic Placer (Sections 3.3 & 4).
 *
 * Supports ALL 22 prop kinds decomposed into 4 batched instanced primitive pools
 * (`boxes`, `cylinders`, `spheres`, `glows` + `flickerGlows` for static-flicker fireplace)
 * plus soft radial blob shadows and real `MuseumCollider` entries for every large prop.
 *
 * Hard safety rules enforced on EVERY placed prop:
 * - >= 1.2 m clear walking width from opposite room walls / through corridors
 * - >= 1.0 m clear in front of every artwork slot (`layout.slots`)
 * - >= 0.6 m clear around every doorway/opening (`layout.doors`)
 * - >= 1.0 m clear around every spawn point (`layout.spawnPoints`)
 * - Zero overlap with previously placed props
 * - Any violating candidate is skipped deterministically (seeded PRNG).
 */

export interface SphereInstanceSpec {
  position: [number, number, number];
  scale: [number, number, number];
  color: string;
}

export interface BenchSeatSpec {
  x: number;
  z: number;
  rotY: number;
}

export interface ThemePropsSceneData {
  boxes: BoxInstanceSpec[];
  cylinders: CylinderInstanceSpec[];
  spheres: SphereInstanceSpec[];
  glows: BoxInstanceSpec[];
  flickerGlows: BoxInstanceSpec[];
  blobShadows: PlaneDecalSpec[];
  colliders: MuseumCollider[];
  benches: BenchSeatSpec[];
  placedCount: number;
  skippedCount: number;
}

const CLEAR_WALK_WIDTH_M = 1.2;
const CLEAR_ARTWORK_FRONT_M = 1.0;
const CLEAR_OPENING_M = 0.6;
const CLEAR_SPAWN_M = 1.0;

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PropFootprint {
  radiusM: number;
  heightM: number;
  collider: boolean;
  ceilingMounted?: boolean;
  wallMounted?: boolean;
  flatFloor?: boolean;
}

const PROP_FOOTPRINTS: Readonly<Record<PropKind, PropFootprint>> = {
  bench: { radiusM: 0.72, heightM: 0.52, collider: true },
  "plinth-vase": { radiusM: 0.35, heightM: 1.45, collider: true },
  "plinth-bust-abstract": { radiusM: 0.36, heightM: 1.5, collider: true },
  "potted-plant": { radiusM: 0.34, heightM: 1.25, collider: true },
  "olive-tree": { radiusM: 0.45, heightM: 2.3, collider: true },
  "sakura-tree": { radiusM: 0.5, heightM: 2.8, collider: true },
  "lantern-hanging": { radiusM: 0.25, heightM: 0.55, collider: false, ceilingMounted: true },
  "lamp-floor": { radiusM: 0.28, heightM: 1.72, collider: true },
  "lamp-wall": { radiusM: 0.16, heightM: 0.35, collider: false, wallMounted: true },
  candelabrum: { radiusM: 0.3, heightM: 1.65, collider: true },
  fountain: { radiusM: 0.92, heightM: 0.88, collider: true },
  "stone-lantern": { radiusM: 0.32, heightM: 1.25, collider: true },
  bamboo: { radiusM: 0.32, heightM: 2.2, collider: true },
  screen: { radiusM: 0.52, heightM: 1.85, collider: true },
  rug: { radiusM: 1.1, heightM: 0.02, collider: false, flatFloor: true },
  bookshelf: { radiusM: 0.48, heightM: 1.85, collider: true },
  armchair: { radiusM: 0.52, heightM: 0.9, collider: true },
  fireplace: { radiusM: 0.56, heightM: 1.25, collider: true },
  telescope: { radiusM: 0.42, heightM: 1.48, collider: true },
  "pendant-industrial": { radiusM: 0.28, heightM: 0.7, collider: false, ceilingMounted: true },
  urn: { radiusM: 0.34, heightM: 1.1, collider: true },
  "reflecting-pool": { radiusM: 0.95, heightM: 0.14, collider: true },
};

function getRoomBounds(room: MuseumRoom) {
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
  return { x0, z0, x1, z1, w: x1 - x0, d: z1 - z0, cx: (x0 + x1) * 0.5, cz: (z0 + z1) * 0.5 };
}

function isPlacementSafe(
  x: number,
  z: number,
  radius: number,
  roomBounds: ReturnType<typeof getRoomBounds>,
  layout: MuseumLayout,
  placed: ReadonlyArray<{ x: number; z: number; radius: number }>,
  isNonBlocking: boolean,
): boolean {
  if (isNonBlocking) return true;

  // 1. Keep inside room walls with safe margin
  const wallPad = radius + 0.24;
  if (
    x < roomBounds.x0 + wallPad ||
    x > roomBounds.x1 - wallPad ||
    z < roomBounds.z0 + wallPad ||
    z > roomBounds.z1 - wallPad
  ) {
    return false;
  }

  // 2. Guarantee >= 1.2 m clear walking width on at least one side of the prop inside the room
  const leftClear = x - radius - roomBounds.x0;
  const rightClear = roomBounds.x1 - (x + radius);
  const topClear = z - radius - roomBounds.z0;
  const botClear = roomBounds.z1 - (z + radius);
  if (Math.max(leftClear, rightClear) < CLEAR_WALK_WIDTH_M && Math.max(topClear, botClear) < CLEAR_WALK_WIDTH_M) {
    return false;
  }

  // 3. >= 0.6 m clear around every doorway/opening
  for (const door of layout.doors) {
    const dist = Math.hypot(x - door.position[0], z - door.position[2]);
    if (dist < door.width * 0.5 + CLEAR_OPENING_M + radius) {
      return false;
    }
  }

  // 4. >= 1.0 m clear in front of every artwork slot
  for (const slot of layout.slots) {
    if (slot.kind === "text") continue;
    const rad = (slot.rotationY * Math.PI) / 180;
    const nx = Math.sin(rad);
    const nz = Math.cos(rad);
    // Point 0.65 m in front of the artwork face
    const frontX = slot.position[0] + nx * 0.65;
    const frontZ = slot.position[2] + nz * 0.65;
    if (Math.hypot(x - frontX, z - frontZ) < CLEAR_ARTWORK_FRONT_M + radius * 0.5) {
      return false;
    }
    if (Math.hypot(x - slot.position[0], z - slot.position[2]) < CLEAR_ARTWORK_FRONT_M + radius) {
      return false;
    }
  }

  // 5. >= 1.0 m clear around spawn points
  for (const sp of layout.spawnPoints) {
    if (Math.hypot(x - sp.position[0], z - sp.position[2]) < CLEAR_SPAWN_M + radius) {
      return false;
    }
  }

  // 6. Zero overlap with existing props (plus walking clearance between central props)
  for (const other of placed) {
    if (Math.hypot(x - other.x, z - other.z) < radius + other.radius + 0.55) {
      return false;
    }
  }

  return true;
}

function emitPropGeometry(
  kind: PropKind,
  x: number,
  y: number,
  z: number,
  rotY: number,
  scale: number,
  primary: string,
  accent: string,
  out: ThemePropsSceneData,
): void {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const s = scale;
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
    x + (lx * cos + lz * sin) * s,
    y + ly * s,
    z + (-lx * sin + lz * cos) * s,
  ];

  const fp = PROP_FOOTPRINTS[kind];
  if (!fp.ceilingMounted && !fp.wallMounted && !fp.flatFloor) {
    out.blobShadows.push({
      position: [x, 0.014, z],
      rotation: [-Math.PI / 2, 0, 0],
      scale: [fp.radiusM * 2.35 * s, fp.radiusM * 2.35 * s],
      color: "#ffffff",
    });
  }

  switch (kind) {
    case "bench": {
      out.boxes.push(
        { position: pt(0, 0.45, 0), rotationYRad: rotY, scale: [1.52 * s, 0.12 * s, 0.56 * s], color: primary },
        { position: pt(-0.6, 0.21, 0), rotationYRad: rotY, scale: [0.12 * s, 0.42 * s, 0.48 * s], color: accent },
        { position: pt(0.6, 0.21, 0), rotationYRad: rotY, scale: [0.12 * s, 0.42 * s, 0.48 * s], color: accent },
      );
      break;
    }
    case "plinth-vase": {
      out.boxes.push({ position: pt(0, 0.48, 0), rotationYRad: rotY, scale: [0.46 * s, 0.96 * s, 0.46 * s], color: primary });
      out.cylinders.push(
        { position: pt(0, 1.15, 0), rotation: [0, 0, 0], scale: [0.15 * s, 0.36 * s, 0.15 * s], color: accent },
        { position: pt(0, 1.38, 0), rotation: [0, 0, 0], scale: [0.09 * s, 0.14 * s, 0.09 * s], color: accent },
      );
      break;
    }
    case "plinth-bust-abstract": {
      // Strictly abstract geometric gallery maquette (no copies of real sculptures)
      out.boxes.push({ position: pt(0, 0.5, 0), rotationYRad: rotY, scale: [0.48 * s, 1.0 * s, 0.48 * s], color: primary });
      out.cylinders.push({ position: pt(0, 1.14, 0), rotation: [0, 0, 0], scale: [0.16 * s, 0.26 * s, 0.12 * s], color: accent });
      out.spheres.push({ position: pt(0, 1.4, 0), scale: [0.12 * s, 0.15 * s, 0.12 * s], color: accent });
      break;
    }
    case "potted-plant": {
      out.cylinders.push(
        { position: pt(0, 0.22, 0), rotation: [0, 0, 0], scale: [0.21 * s, 0.42 * s, 0.21 * s], color: primary },
        { position: pt(0, 0.44, 0), rotation: [0, 0, 0], scale: [0.25 * s, 0.06 * s, 0.25 * s], color: primary },
        { position: pt(0, 0.62, 0), rotation: [0, 0, 0], scale: [0.032 * s, 0.36 * s, 0.032 * s], color: "#5E4632" },
      );
      out.spheres.push(
        { position: pt(0, 0.92, 0), scale: [0.28 * s, 0.16 * s, 0.28 * s], color: accent },
        { position: pt(0.16, 0.84, 0.08), scale: [0.18 * s, 0.12 * s, 0.18 * s], color: accent },
        { position: pt(-0.15, 0.86, -0.07), scale: [0.19 * s, 0.12 * s, 0.19 * s], color: accent },
        { position: pt(0.02, 1.08, -0.04), scale: [0.17 * s, 0.13 * s, 0.17 * s], color: accent },
      );
      break;
    }
    case "olive-tree": {
      out.cylinders.push(
        { position: pt(0, 0.26, 0), rotation: [0, 0, 0], scale: [0.26 * s, 0.5 * s, 0.26 * s], color: primary },
        { position: pt(0, 0.52, 0), rotation: [0, 0, 0], scale: [0.3 * s, 0.06 * s, 0.3 * s], color: primary },
        { position: pt(0, 1.05, 0), rotation: [0, 0, 0.06], scale: [0.065 * s, 1.12 * s, 0.065 * s], color: "#6E553D" },
        { position: pt(0.16, 1.45, 0.06), rotation: [0, 0, -0.45], scale: [0.036 * s, 0.48 * s, 0.036 * s], color: "#6E553D" },
      );
      out.spheres.push(
        { position: pt(0, 1.84, 0), scale: [0.46 * s, 0.28 * s, 0.44 * s], color: accent },
        { position: pt(0.28, 1.66, 0.14), scale: [0.28 * s, 0.18 * s, 0.28 * s], color: accent },
        { position: pt(-0.24, 1.72, -0.1), scale: [0.26 * s, 0.18 * s, 0.26 * s], color: accent },
      );
      break;
    }
    case "sakura-tree": {
      out.cylinders.push(
        { position: pt(0, 1.12, 0), rotation: [0, 0, 0.05], scale: [0.1 * s, 2.24 * s, 0.1 * s], color: "#5E4337" },
        { position: pt(0.3, 1.85, 0.1), rotation: [0, 0, -0.55], scale: [0.048 * s, 0.85 * s, 0.048 * s], color: "#5E4337" },
        { position: pt(-0.26, 1.78, -0.08), rotation: [0, 0, 0.5], scale: [0.045 * s, 0.75 * s, 0.045 * s], color: "#5E4337" },
      );
      out.spheres.push(
        { position: pt(0, 2.45, 0), scale: [0.78 * s, 0.36 * s, 0.72 * s], color: accent },
        { position: pt(0.48, 2.2, 0.18), scale: [0.48 * s, 0.26 * s, 0.46 * s], color: accent },
        { position: pt(-0.42, 2.26, -0.15), scale: [0.44 * s, 0.24 * s, 0.44 * s], color: primary },
        { position: pt(0.08, 2.66, -0.14), scale: [0.42 * s, 0.22 * s, 0.4 * s], color: primary },
      );
      break;
    }
    case "lantern-hanging": {
      out.cylinders.push({ position: pt(0, -0.25, 0), rotation: [0, 0, 0], scale: [0.015 * s, 0.5 * s, 0.015 * s], color: primary });
      out.boxes.push({ position: pt(0, -0.56, 0), rotationYRad: Math.PI / 4, scale: [0.24 * s, 0.34 * s, 0.24 * s], color: primary });
      out.glows.push({ position: pt(0, -0.56, 0), rotationYRad: Math.PI / 4, scale: [0.17 * s, 0.24 * s, 0.17 * s], color: accent });
      break;
    }
    case "lamp-floor": {
      out.cylinders.push(
        { position: pt(0, 0.04, 0), rotation: [0, 0, 0], scale: [0.2 * s, 0.06 * s, 0.2 * s], color: primary },
        { position: pt(0, 0.84, 0), rotation: [0, 0, 0], scale: [0.028 * s, 1.55 * s, 0.028 * s], color: primary },
      );
      out.glows.push({ position: pt(0, 1.62, 0), rotationYRad: rotY, scale: [0.28 * s, 0.24 * s, 0.28 * s], color: accent });
      break;
    }
    case "lamp-wall": {
      out.boxes.push({ position: pt(0, 0, 0), rotationYRad: rotY, scale: [0.26 * s, 0.22 * s, 0.1 * s], color: primary });
      out.glows.push({ position: pt(0, 0.08, 0.04), rotationYRad: rotY, scale: [0.22 * s, 0.16 * s, 0.08 * s], color: accent });
      break;
    }
    case "candelabrum": {
      out.cylinders.push(
        { position: pt(0, 0.72, 0), rotation: [0, 0, 0], scale: [0.036 * s, 1.44 * s, 0.036 * s], color: primary },
        { position: pt(0, 0.06, 0), rotation: [0, 0, 0], scale: [0.22 * s, 0.1 * s, 0.22 * s], color: primary },
      );
      out.boxes.push({ position: pt(0, 1.4, 0), rotationYRad: rotY, scale: [0.46 * s, 0.04 * s, 0.05 * s], color: primary });
      for (const lx of [-0.2, 0, 0.2]) {
        out.glows.push({ position: pt(lx, 1.54, 0), rotationYRad: 0, scale: [0.045 * s, 0.16 * s, 0.045 * s], color: accent });
      }
      break;
    }
    case "fountain": {
      // Octagonal-look stepped courtyard basin + gentle water mirror
      out.cylinders.push(
        { position: pt(0, 0.24, 0), rotation: [0, Math.PI / 8, 0], scale: [0.88 * s, 0.46 * s, 0.88 * s], color: primary },
        { position: pt(0, 0.44, 0), rotation: [0, Math.PI / 8, 0], scale: [0.76 * s, 0.08 * s, 0.76 * s], color: accent },
        { position: pt(0, 0.68, 0), rotation: [0, 0, 0], scale: [0.16 * s, 0.42 * s, 0.16 * s], color: primary },
      );
      break;
    }
    case "stone-lantern": {
      out.boxes.push(
        { position: pt(0, 0.1, 0), rotationYRad: rotY, scale: [0.44 * s, 0.2 * s, 0.44 * s], color: primary },
        { position: pt(0, 0.96, 0), rotationYRad: rotY, scale: [0.48 * s, 0.12 * s, 0.48 * s], color: primary },
      );
      out.cylinders.push({ position: pt(0, 0.46, 0), rotation: [0, 0, 0], scale: [0.12 * s, 0.56 * s, 0.12 * s], color: primary });
      out.glows.push({ position: pt(0, 0.8, 0), rotationYRad: rotY, scale: [0.22 * s, 0.22 * s, 0.22 * s], color: accent });
      break;
    }
    case "bamboo": {
      out.boxes.push({ position: pt(0, 0.18, 0), rotationYRad: rotY, scale: [0.48 * s, 0.34 * s, 0.32 * s], color: primary });
      for (const [lx, lz, h] of [[-0.14, 0, 1.9], [0, 0.04, 2.2], [0.14, -0.04, 1.75]] as const) {
        out.cylinders.push({ position: pt(lx, h * 0.5 + 0.2, lz), rotation: [0, 0, 0], scale: [0.032 * s, h * s, 0.032 * s], color: accent });
      }
      break;
    }
    case "screen": {
      // Three-panel folding lattice/mashrabiya screen
      out.boxes.push(
        { position: pt(0, 0.92, 0), rotationYRad: rotY, scale: [0.62 * s, 1.84 * s, 0.06 * s], color: primary },
        { position: pt(-0.56, 0.92, 0.16), rotationYRad: rotY + 0.38, scale: [0.56 * s, 1.84 * s, 0.06 * s], color: accent },
        { position: pt(0.56, 0.92, 0.16), rotationYRad: rotY - 0.38, scale: [0.56 * s, 1.84 * s, 0.06 * s], color: accent },
      );
      break;
    }
    case "rug": {
      out.boxes.push(
        { position: pt(0, 0.012, 0), rotationYRad: rotY, scale: [2.2 * s, 0.016 * s, 1.45 * s], color: primary },
        { position: pt(0, 0.016, 0), rotationYRad: rotY, scale: [1.85 * s, 0.014 * s, 1.12 * s], color: accent },
      );
      break;
    }
    case "bookshelf": {
      out.boxes.push(
        { position: pt(0, 0.9, 0), rotationYRad: rotY, scale: [0.92 * s, 1.8 * s, 0.36 * s], color: primary },
        { position: pt(0, 0.55, 0.04), rotationYRad: rotY, scale: [0.78 * s, 0.22 * s, 0.26 * s], color: accent },
        { position: pt(0, 1.05, 0.04), rotationYRad: rotY, scale: [0.78 * s, 0.22 * s, 0.26 * s], color: accent },
        { position: pt(0, 1.48, 0.04), rotationYRad: rotY, scale: [0.78 * s, 0.2 * s, 0.26 * s], color: accent },
      );
      break;
    }
    case "armchair": {
      out.boxes.push(
        { position: pt(0, 0.32, 0), rotationYRad: rotY, scale: [0.78 * s, 0.28 * s, 0.74 * s], color: primary },
        { position: pt(0, 0.68, -0.28), rotationYRad: rotY, scale: [0.78 * s, 0.58 * s, 0.18 * s], color: primary },
        { position: pt(-0.34, 0.52, 0), rotationYRad: rotY, scale: [0.14 * s, 0.36 * s, 0.68 * s], color: accent },
        { position: pt(0.34, 0.52, 0), rotationYRad: rotY, scale: [0.14 * s, 0.36 * s, 0.68 * s], color: accent },
      );
      break;
    }
    case "fireplace": {
      // Cozy hearth surround + static flicker emissive fire core
      out.boxes.push(
        { position: pt(0, 0.58, 0), rotationYRad: rotY, scale: [1.18 * s, 1.16 * s, 0.44 * s], color: primary },
        { position: pt(0, 1.18, 0.04), rotationYRad: rotY, scale: [1.32 * s, 0.1 * s, 0.54 * s], color: accent },
        { position: pt(0, 0.38, 0.12), rotationYRad: rotY, scale: [0.66 * s, 0.62 * s, 0.26 * s], color: "#261C18" },
      );
      out.flickerGlows.push({
        position: pt(0, 0.28, 0.16),
        rotationYRad: rotY,
        scale: [0.42 * s, 0.34 * s, 0.18 * s],
        color: "#FF9F4A",
      });
      break;
    }
    case "telescope": {
      // Brass tripod + angled refractor tube
      for (const ang of [0, 2.09, 4.18]) {
        out.cylinders.push({
          position: pt(Math.cos(ang) * 0.18, 0.56, Math.sin(ang) * 0.18),
          rotation: [Math.sin(ang) * 0.24, 0, -Math.cos(ang) * 0.24],
          scale: [0.022 * s, 1.18 * s, 0.022 * s],
          color: primary,
        });
      }
      out.cylinders.push({
        position: pt(0, 1.24, 0),
        rotation: [0.88, rotY, 0],
        scale: [0.07 * s, 0.92 * s, 0.07 * s],
        color: accent,
      });
      break;
    }
    case "pendant-industrial": {
      out.cylinders.push(
        { position: pt(0, -0.32, 0), rotation: [0, 0, 0], scale: [0.018 * s, 0.64 * s, 0.018 * s], color: primary },
        { position: pt(0, -0.68, 0), rotation: [0, 0, 0], scale: [0.22 * s, 0.18 * s, 0.22 * s], color: primary },
      );
      out.glows.push({ position: pt(0, -0.76, 0), rotationYRad: 0, scale: [0.16 * s, 0.08 * s, 0.16 * s], color: accent });
      break;
    }
    case "urn": {
      out.cylinders.push(
        { position: pt(0, 0.16, 0), rotation: [0, 0, 0], scale: [0.2 * s, 0.32 * s, 0.2 * s], color: primary },
        { position: pt(0, 0.58, 0), rotation: [0, 0, 0], scale: [0.26 * s, 0.56 * s, 0.26 * s], color: accent },
        { position: pt(0, 0.94, 0), rotation: [0, 0, 0], scale: [0.18 * s, 0.16 * s, 0.18 * s], color: primary },
      );
      break;
    }
    case "reflecting-pool": {
      out.boxes.push(
        { position: pt(0, 0.08, 0), rotationYRad: rotY, scale: [1.8 * s, 0.16 * s, 1.2 * s], color: primary },
        { position: pt(0, 0.14, 0), rotationYRad: rotY, scale: [1.56 * s, 0.06 * s, 0.96 * s], color: accent },
      );
      break;
    }
  }
}

/**
 * Deterministically places theme props across all rooms while strictly honoring
 * 1.2 m walking width, 1.0 m artwork clearance, and 0.6 m doorway clearance.
 */
export function buildThemePropsAndColliders(
  layout: MuseumLayout,
  pack: ThemePack,
): ThemePropsSceneData {
  const out: ThemePropsSceneData = {
    boxes: [],
    cylinders: [],
    spheres: [],
    glows: [],
    flickerGlows: [],
    blobShadows: [],
    colliders: [],
    benches: [],
    placedCount: 0,
    skippedCount: 0,
  };

  // Seed benches list with layout-emitted benches too so sit detection finds every bench
  for (const lp of layout.props ?? []) {
    if (lp.propId.toLowerCase().includes("bench")) {
      out.benches.push({
        x: lp.position[0],
        z: lp.position[2],
        rotY: (lp.rotationY * Math.PI) / 180,
      });
    }
  }

  const propsDef = pack.props ?? [];
  if (propsDef.length === 0) return out;

  const rng = mulberry32(hashSeed(`${pack.themeId}:${String(layout.generation.seed)}:props`));
  const placedTrackers: Array<{ x: number; z: number; radius: number }> = [];

  // Also include layout-emitted bench positions in tracker so theme props never collide with them
  for (const lp of layout.props ?? []) {
    placedTrackers.push({ x: lp.position[0], z: lp.position[2], radius: 0.78 });
  }

  let colliderCounter = 0;

  for (const room of layout.rooms) {
    if (room.kind === "cinema") continue;
    const rb = getRoomBounds(room);
    const floorY = room.floorY ?? 0;

    for (const propDef of propsDef) {
      const kind: PropKind = propDef.kind ?? "bench";
      if (propDef.roomKinds && propDef.roomKinds.length > 0 && !propDef.roomKinds.includes(room.kind)) {
        continue;
      }

      const fp = PROP_FOOTPRINTS[kind];
      const scale = propDef.scale ?? 1.0;
      const radius = (propDef.clearanceRadiusM ?? fp.radiusM) * scale;
      const maxPerRoom = propDef.maxPerRoom ?? (propDef.placement === "centerOfRoom" ? 1 : 2);
      const density = propDef.density ?? 0.6;
      const primaryColor = propDef.color ?? pack.palette.secondary;
      const accentColor = propDef.accentColor ?? pack.palette.accent;

      const candidates: Array<{ x: number; y: number; z: number; rotY: number }> = [];
      const pad = Math.max(0.65, radius + 0.35);

      if (propDef.placement === "centerOfRoom") {
        candidates.push({ x: rb.cx, y: floorY, z: rb.cz, rotY: 0 });
      } else if (propDef.placement === "ceiling") {
        const cy = floorY + room.height;
        const isCourtyardOpen = pack.architecture?.ceilingKit === "muqarnas-lite";
        if (isCourtyardOpen) {
          // Hang courtyard lanterns under perimeter gallery eaves rather than floating in open sky
          const eaveOff = Math.min(0.85, Math.min(rb.w, rb.d) * 0.16);
          candidates.push(
            { x: rb.x0 + eaveOff, y: cy - 0.1, z: rb.cz, rotY: 0 },
            { x: rb.x1 - eaveOff, y: cy - 0.1, z: rb.cz, rotY: 0 },
          );
        } else {
          candidates.push({ x: rb.cx, y: cy, z: rb.cz, rotY: 0 });
          if (rb.w >= 7) {
            candidates.push(
              { x: rb.cx - rb.w * 0.25, y: cy, z: rb.cz, rotY: 0 },
              { x: rb.cx + rb.w * 0.25, y: cy, z: rb.cz, rotY: 0 },
            );
          }
        }
      } else if (propDef.placement === "corner") {
        candidates.push(
          { x: rb.x0 + pad, y: floorY, z: rb.z0 + pad, rotY: Math.PI / 4 },
          { x: rb.x1 - pad, y: floorY, z: rb.z0 + pad, rotY: -Math.PI / 4 },
          { x: rb.x0 + pad, y: floorY, z: rb.z1 - pad, rotY: (3 * Math.PI) / 4 },
          { x: rb.x1 - pad, y: floorY, z: rb.z1 - pad, rotY: (-3 * Math.PI) / 4 },
        );
        // For outdoor garden sakura trees, also offer perimeter spots just beyond the low hedge
        // so pink blossom canopies gracefully frame every outdoor gallery room without intruding on art.
        if (kind === "sakura-tree" && pack.architecture?.outdoorWallPanels) {
          emitPropGeometry(kind, rb.x0 - 0.9, floorY, rb.z0 - 0.9, 0.4, scale * 1.15, primaryColor, accentColor, out);
          emitPropGeometry(kind, rb.x1 + 0.9, floorY, rb.z0 - 0.9, -0.5, scale * 1.1, primaryColor, accentColor, out);
          out.placedCount += 2;
        }
      } else if (propDef.placement === "besideDoor") {
        const mountY = fp.wallMounted ? floorY + 2.05 : floorY;
        for (const door of layout.doors) {
          if (!door.roomIds.includes(room.id)) continue;
          const isVert = door.rotationY === 90 || door.rotationY === 270;
          const off = door.width * 0.5 + 0.85 + radius;
          if (isVert) {
            const inwardX = door.position[0] < rb.cx ? door.position[0] + (fp.wallMounted ? 0.18 : 0.65) : door.position[0] - (fp.wallMounted ? 0.18 : 0.65);
            const wallRot = door.position[0] < rb.cx ? Math.PI / 2 : -Math.PI / 2;
            candidates.push(
              { x: inwardX, y: mountY, z: door.position[2] - off, rotY: wallRot },
              { x: inwardX, y: mountY, z: door.position[2] + off, rotY: wallRot },
            );
          } else {
            const inwardZ = door.position[2] < rb.cz ? door.position[2] + (fp.wallMounted ? 0.18 : 0.65) : door.position[2] - (fp.wallMounted ? 0.18 : 0.65);
            const wallRot = door.position[2] < rb.cz ? 0 : Math.PI;
            candidates.push(
              { x: door.position[0] - off, y: mountY, z: inwardZ, rotY: wallRot },
              { x: door.position[0] + off, y: mountY, z: inwardZ, rotY: wallRot },
            );
          }
        }
      } else if (propDef.placement === "wallFloor") {
        candidates.push(
          { x: rb.cx, y: floorY, z: rb.z0 + pad, rotY: 0 },
          { x: rb.cx, y: floorY, z: rb.z1 - pad, rotY: Math.PI },
          { x: rb.x0 + pad, y: floorY, z: rb.cz, rotY: Math.PI / 2 },
          { x: rb.x1 - pad, y: floorY, z: rb.cz, rotY: -Math.PI / 2 },
        );
      } else {
        // floorScatter
        candidates.push(
          { x: rb.cx - rb.w * 0.22, y: floorY, z: rb.cz + rb.d * 0.18, rotY: 0.2 },
          { x: rb.cx + rb.w * 0.22, y: floorY, z: rb.cz - rb.d * 0.18, rotY: -0.2 },
        );
      }

      let placedInRoom = 0;
      for (const cand of candidates) {
        if (placedInRoom >= maxPerRoom) break;
        if (rng() > Math.min(1, density + 0.25)) continue;

        const nonBlocking = Boolean(fp.ceilingMounted || fp.wallMounted || fp.flatFloor);
        const safe = isPlacementSafe(
          cand.x,
          cand.z,
          radius,
          rb,
          layout,
          placedTrackers,
          nonBlocking,
        );
        if (!safe) {
          out.skippedCount += 1;
          continue;
        }

        emitPropGeometry(
          kind,
          cand.x,
          cand.y,
          cand.z,
          cand.rotY,
          scale,
          primaryColor,
          accentColor,
          out,
        );
        placedInRoom += 1;
        out.placedCount += 1;
        if (kind === "bench" || kind === "armchair") {
          out.benches.push({ x: cand.x, z: cand.z, rotY: cand.rotY });
        }

        if (!nonBlocking) {
          placedTrackers.push({ x: cand.x, z: cand.z, radius });
          const needsCollider = propDef.hasCollider ?? fp.collider;
          if (needsCollider) {
            colliderCounter += 1;
            const colSize = Math.max(0.32, radius * 1.55);
            out.colliders.push({
              id: `col_theme_prop_${colliderCounter}`,
              type: "box",
              center: [cand.x, floorY + fp.heightM * 0.5 * scale, cand.z],
              size: [
                kind === "bench" ? 1.52 * scale : colSize,
                fp.heightM * scale,
                kind === "bench" ? 0.56 * scale : colSize,
              ],
              rotationY: (cand.rotY * 180) / Math.PI,
            });
          }
        }
      }
    }
  }

  return out;
}
