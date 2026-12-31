import * as THREE from "three";
import {
  deriveAvatarNeutrals,
  type AvatarBase,
  type AvatarHairStyleId,
  type AvatarOutfitId,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";

/**
 * Simple Minimalist Gallery-Figurine 3D Avatar Geometry Builder (`apps/web/src/avatar`).
 *
 * Faithful to the beloved pre-Phase-9 simple character aesthetic (`CharacterRig.tsx` +
 * `tools/blender/build_walk_together.py`):
 * - Smooth spherical head with cute dot eyes & clean dome hair cap (zero sculpted face)
 * - Her smooth tapered bodice, softly flared A-line dress skirt, cream waist belt & smooth ponytail
 * - His softly rounded sweater torso, cream neck collar, clean pelvis & straight trousers
 * - Seamless smooth capsule arms + spherical hands, straight capsule legs + rounded shoes
 * - Supports all skin tones, hair colors, 11 hair styles (incl. hijab), 10 outfits, and 17-bone emotes
 *
 * Budgets enforced by design:
 * - Height: 1.70 m (male), 1.66 m (female)
 * - <= 12 draw calls per avatar (11 articulated bone meshes + 1 soft radial blob shadow)
 * - <= 4,000 triangles per avatar
 * - One shared soft-matte vertex-colored material + LRU cache with disposal
 */

export interface AvatarBoneGeometries {
  readonly hips: THREE.BufferGeometry;
  readonly chest: THREE.BufferGeometry;
  readonly head: THREE.BufferGeometry;
  readonly upperArmL: THREE.BufferGeometry;
  readonly forearmL: THREE.BufferGeometry;
  readonly upperArmR: THREE.BufferGeometry;
  readonly forearmR: THREE.BufferGeometry;
  readonly thighL: THREE.BufferGeometry;
  readonly shinL: THREE.BufferGeometry;
  readonly thighR: THREE.BufferGeometry;
  readonly shinR: THREE.BufferGeometry;
  readonly totalTriangles: number;
  readonly totalDrawCalls: number;
}

export interface AvatarProportions {
  readonly totalHeight: number;
  readonly hipY: number;
  readonly spineOffsetY: number;
  readonly chestOffsetY: number;
  readonly headOffsetY: number;
  readonly shoulderX: number;
  readonly shoulderY: number;
  readonly upperArmLen: number;
  readonly forearmLen: number;
  readonly handOffsetY: number;
  readonly hipX: number;
  readonly thighLen: number;
  readonly shinLen: number;
  readonly footOffsetY: number;
}

export function getAvatarProportions(base: AvatarBase): AvatarProportions {
  if (base === "female") {
    return {
      totalHeight: 1.66,
      hipY: 0.7,
      spineOffsetY: 0.12,
      chestOffsetY: 0.25,
      headOffsetY: 0.4,
      shoulderX: 0.194,
      shoulderY: 0.115,
      upperArmLen: 0.19,
      forearmLen: 0.18,
      handOffsetY: -0.18,
      hipX: 0.084,
      thighLen: 0.35,
      shinLen: 0.35,
      footOffsetY: -0.35,
    };
  }
  return {
    totalHeight: 1.7,
    hipY: 0.72,
    spineOffsetY: 0.12,
    chestOffsetY: 0.25,
    headOffsetY: 0.42,
    shoulderX: 0.228,
    shoulderY: 0.115,
    upperArmLen: 0.2,
    forearmLen: 0.19,
    handOffsetY: -0.19,
    hipX: 0.098,
    thighLen: 0.36,
    shinLen: 0.36,
    footOffsetY: -0.36,
  };
}

interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: string;
  shadeStrength?: number;
}

function shadeColorHex(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

function applyTransform(
  geo: THREE.BufferGeometry,
  pos: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
): THREE.BufferGeometry {
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0, "XYZ"),
  );
  mat.compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    quat,
    new THREE.Vector3(scale?.[0] ?? 1, scale?.[1] ?? 1, scale?.[2] ?? 1),
  );
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Builds a silky-smooth welded superellipsoid rounded box (matching Blender Bevel + Subsurf
 * with 100% continuous smooth normals and ZERO cube-face creases).
 * `exponent` around 0.34..0.42 controls corner roundness (lower = boxier, higher = rounder).
 */
function makeRoundedBoxGeometry(
  w: number,
  h: number,
  d: number,
  exponent = 0.36,
  radialSegs = 14,
  heightSegs = 10,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, radialSegs, heightSegs);
  const pos = geo.getAttribute("position");
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;

  for (let i = 0; i < pos.count; i += 1) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const sx = Math.sign(ux) * Math.pow(Math.abs(ux), exponent) * hw;
    const sy = Math.sign(uy) * Math.pow(Math.abs(uy), exponent) * hh;
    const sz = Math.sign(uz) * Math.pow(Math.abs(uz), exponent) * hd;
    pos.setXYZ(i, sx, sy, sz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth softly flared A-line dress/skirt geometry matching `_make_dress_skirt`
 * from `tools/blender/build_walk_together.py`.
 * Points MUST run bottom -> top so Three.js LatheGeometry winds normals outward!
 */
function makeFlaredSkirtGeometry(
  topY: number,
  bottomY: number,
  topR: number,
  bottomR: number,
  zRatio = 0.94,
  radialSegs = 18,
): THREE.BufferGeometry {
  const h = topY - bottomY;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, bottomY + 0.015),
    new THREE.Vector2(bottomR * 0.88, bottomY + 0.004),
    new THREE.Vector2(bottomR * 0.97, bottomY),
    new THREE.Vector2(bottomR, bottomY + 0.018),
    new THREE.Vector2(topR + (bottomR - topR) * 0.72, topY - h * 0.68),
    new THREE.Vector2(topR + (bottomR - topR) * 0.34, topY - h * 0.33),
    new THREE.Vector2(topR, topY),
    new THREE.Vector2(0.001, topY),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.scale(1, 1, zRatio);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth solid dome hair cap built via LatheGeometry (bottom -> top for outward normals)
 * whose lower edge tucks smoothly inward into the head sphere — producing a razor-smooth,
 * zero-zigzag curved hairline from front, side, back, and below!
 */
function makeSmoothHairCapGeometry(
  radius: number,
  maxPolarAngle = Math.PI * 0.54,
  radialSegs = 22,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const rimR = radius * Math.sin(maxPolarAngle);
  const rimY = radius * Math.cos(maxPolarAngle);
  // Tuck rim cleanly inward into the skull so there is zero gap from below
  pts.push(new THREE.Vector2(Math.max(0.01, rimR - 0.022), rimY + 0.004));
  pts.push(new THREE.Vector2(rimR - 0.004, rimY - 0.002));
  const rings = 7;
  for (let i = rings; i >= 0; i -= 1) {
    const phi = (maxPolarAngle * i) / rings;
    pts.push(new THREE.Vector2(Math.max(0.001, radius * Math.sin(phi)), radius * Math.cos(phi)));
  }
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Silky sculpted low ponytail sweeping gracefully down the back of the head
 * (indexed shared-vertex mesh so `computeVertexNormals()` yields buttery-smooth shading!).
 */
function makeSculptedPonytailGeometry(): THREE.BufferGeometry {
  const segs = 14;
  // (zBack offset in -Z, yOffset, rx, rzDepth)
  const profile: readonly [number, number, number, number][] = [
    [-0.115, 0.025, 0.07, 0.06],
    [-0.155, -0.015, 0.112, 0.088],
    [-0.178, -0.075, 0.132, 0.098],
    [-0.184, -0.145, 0.126, 0.092],
    [-0.175, -0.215, 0.104, 0.076],
    [-0.158, -0.275, 0.072, 0.054],
    [-0.142, -0.315, 0.036, 0.028],
  ];

  const verts: number[] = [];
  // Vertex 0: top pole
  verts.push(0, 0.045, -0.095);
  // Ring vertices: 1 .. profile.length * segs
  for (const [zc, yc, rx, rz] of profile) {
    for (let s = 0; s < segs; s += 1) {
      const th = (Math.PI * 2 * s) / segs;
      verts.push(rx * Math.cos(th), yc, zc + rz * Math.sin(th));
    }
  }
  // Last vertex: bottom pole
  const botIdx = 1 + profile.length * segs;
  verts.push(0, -0.335, -0.135);

  const indices: number[] = [];
  // Top cap
  for (let s = 0; s < segs; s += 1) {
    const sn = (s + 1) % segs;
    indices.push(0, 1 + sn, 1 + s);
  }
  // Body quads
  for (let r = 0; r < profile.length - 1; r += 1) {
    const base0 = 1 + r * segs;
    const base1 = 1 + (r + 1) * segs;
    for (let s = 0; s < segs; s += 1) {
      const sn = (s + 1) % segs;
      indices.push(base0 + s, base0 + sn, base1 + s);
      indices.push(base0 + sn, base1 + sn, base1 + s);
    }
  }
  // Bottom cap
  const lastBase = 1 + (profile.length - 1) * segs;
  for (let s = 0; s < segs; s += 1) {
    const sn = (s + 1) % segs;
    indices.push(botIdx, lastBase + s, lastBase + sn);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Merges a list of BufferGeometries into a single non-indexed vertex-colored BufferGeometry
 * with very gentle figurine shading (clean porcelain/matte cloth finish) and disposes inputs.
 */
function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute("position", new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute("normal", new THREE.Float32BufferAttribute([], 3));
    empty.setAttribute("color", new THREE.Float32BufferAttribute([], 3));
    return empty;
  }

  let totalVerts = 0;
  const prepared: Array<{
    pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    norm: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    color: THREE.Color;
    shadeStrength: number;
    minY: number;
    maxY: number;
  }> = [];

  for (const part of parts) {
    const nonIndexed = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!nonIndexed.getAttribute("normal")) {
      nonIndexed.computeVertexNormals();
    }
    const pos = nonIndexed.getAttribute("position");
    const norm = nonIndexed.getAttribute("normal");
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    prepared.push({
      pos,
      norm,
      color: new THREE.Color(part.color),
      shadeStrength: part.shadeStrength ?? 0.06,
      minY,
      maxY: maxY > minY ? maxY : minY + 0.001,
    });
    totalVerts += pos.count;
    if (nonIndexed !== part.geo) {
      part.geo.dispose();
    }
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outColor = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const item of prepared) {
    const { pos, norm, color, shadeStrength, minY, maxY } = item;
    const spanY = maxY - minY;
    for (let i = 0; i < pos.count; i += 1) {
      const idx = (offset + i) * 3;
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      outPos[idx] = x;
      outPos[idx + 1] = y;
      outPos[idx + 2] = z;
      outNorm[idx] = nx;
      outNorm[idx + 1] = ny;
      outNorm[idx + 2] = nz;

      const t = (y - minY) / spanY;
      const shade = 1 - shadeStrength * 0.5 + t * shadeStrength;
      outColor[idx] = Math.min(1, color.r * shade);
      outColor[idx + 1] = Math.min(1, color.g * shade);
      outColor[idx + 2] = Math.min(1, color.b * shade);
    }
    offset += pos.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(outNorm, 3));
  merged.setAttribute("color", new THREE.BufferAttribute(outColor, 3));
  return merged;
}

// --- Clean Simple Hair Builder (all 11 styles, zero lumpy noise) ---

function buildHairParts(
  hairStyleId: AvatarHairStyleId,
  hairColor: string,
  hijabColor: string,
): ColoredPart[] {
  const parts: ColoredPart[] = [];
  const hairAccent = shadeColorHex(hairColor, 0.94);

  if (hairStyleId === "f-hijab") {
    // Clean, seamless matte draped hijab hugging the spherical head & framing the face
    parts.push({
      geo: applyTransform(
        new THREE.SphereGeometry(0.212, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.78),
        [0, 0.012, -0.024],
        [-0.22, 0, 0],
        [1.02, 1.0, 1.05],
      ),
      color: hijabColor,
      shadeStrength: 0.05,
    });
    // Soft neck & back drape
    parts.push({
      geo: applyTransform(
        new THREE.CylinderGeometry(0.15, 0.21, 0.26, 14),
        [0, -0.15, -0.025],
        [0, 0, 0],
        [1.0, 1.0, 0.92],
      ),
      color: shadeColorHex(hijabColor, 0.95),
      shadeStrength: 0.06,
    });
    // Subtle inner under-cap edge at forehead
    parts.push({
      geo: applyTransform(
        new THREE.TorusGeometry(0.165, 0.018, 6, 16, Math.PI * 1.15),
        [0, 0.02, 0.092],
        [0.08, 0, -Math.PI * 0.075],
      ),
      color: shadeColorHex(hijabColor, 0.88),
      shadeStrength: 0.04,
    });
    return parts;
  }

  // Classic smooth solid hair cap with tucked hairline (razor-smooth curve, clear forehead above eyes!)
  const capRadius = hairStyleId === "m-buzz" ? 0.199 : 0.205;
  const capAngle = hairStyleId === "m-buzz" ? Math.PI * 0.47 : Math.PI * 0.51;
  parts.push({
    geo: applyTransform(
      makeSmoothHairCapGeometry(capRadius, capAngle, 22),
      [0, 0.036, -0.012],
      [-0.22, 0, 0],
      [1.0, 0.98, 1.02],
    ),
    color: hairColor,
    shadeStrength: 0.07,
  });

  switch (hairStyleId) {
    case "f-ponytail": {
      // Exact silky sculpted low ponytail from build_walk_together.py
      parts.push({
        geo: makeSculptedPonytailGeometry(),
        color: hairColor,
        shadeStrength: 0.07,
      });
      // Subtle matte cream hair tie at base of ponytail
      parts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.056, 0.014, 6, 12),
          [0, 0.015, -0.135],
          [0.95, 0, 0],
        ),
        color: "#F5EFEA",
        shadeStrength: 0.03,
      });
      break;
    }
    case "f-long-straight": {
      // Smooth curved back sheet sweeping down to upper back
      parts.push({
        geo: applyTransform(
          makeRoundedBoxGeometry(0.35, 0.36, 0.12, 0.48, 12, 8),
          [0, -0.15, -0.115],
        ),
        color: hairColor,
        shadeStrength: 0.07,
      });
      // Gentle smooth side framing locks
      for (const sx of [-0.155, 0.155] as const) {
        parts.push({
          geo: applyTransform(
            new THREE.CapsuleGeometry(0.044, 0.22, 3, 8),
            [sx, -0.11, 0.015],
            [0.06, 0, sx < 0 ? 0.06 : -0.06],
          ),
          color: hairAccent,
          shadeStrength: 0.06,
        });
      }
      break;
    }
    case "f-bob": {
      // Clean chin-length rounded bob wrapping back & sides smoothly
      parts.push({
        geo: applyTransform(
          new THREE.CylinderGeometry(0.205, 0.19, 0.2, 14, 1, false, Math.PI * 0.45, Math.PI * 1.1),
          [0, -0.055, -0.018],
          [0, Math.PI * 0.5, 0],
        ),
        color: hairColor,
        shadeStrength: 0.07,
      });
      for (const sx of [-0.165, 0.165] as const) {
        parts.push({
          geo: applyTransform(
            new THREE.CapsuleGeometry(0.048, 0.12, 3, 8),
            [sx, -0.06, 0.01],
          ),
          color: hairColor,
          shadeStrength: 0.06,
        });
      }
      break;
    }
    case "f-bun": {
      // Neat high smooth chignon bun + subtle cream tie
      parts.push({
        geo: applyTransform(new THREE.SphereGeometry(0.088, 12, 8), [0, 0.215, -0.085]),
        color: hairColor,
        shadeStrength: 0.07,
      });
      parts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.062, 0.014, 6, 12),
          [0, 0.155, -0.07],
          [Math.PI * 0.36, 0, 0],
        ),
        color: "#F5EFEA",
        shadeStrength: 0.03,
      });
      break;
    }
    case "f-curly-full": {
      // Soft rounded curly puffs framing sides & back (clean minimalist silhouette)
      const puffs: readonly [number, number, number, number][] = [
        [-0.175, 0.03, -0.02, 0.082],
        [0.175, 0.03, -0.02, 0.082],
        [-0.185, -0.075, -0.035, 0.086],
        [0.185, -0.075, -0.035, 0.086],
        [-0.12, -0.11, -0.145, 0.092],
        [0.12, -0.11, -0.145, 0.092],
        [0, -0.085, -0.175, 0.098],
      ];
      for (const [x, y, z, r] of puffs) {
        parts.push({
          geo: applyTransform(new THREE.SphereGeometry(r, 7, 5), [x, y, z]),
          color: hairColor,
          shadeStrength: 0.07,
        });
      }
      break;
    }
    case "m-short-crop": {
      // Exact clean rounded crown matching the male figurine in build_walk_together.py
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.184, 12, 8),
          [0, 0.068, -0.028],
          [0, 0, 0],
          [0.98, 0.76, 1.02],
        ),
        color: hairColor,
        shadeStrength: 0.06,
      });
      break;
    }
    case "m-side-part": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.18, 11, 8),
          [0.025, 0.078, -0.005],
          [0, 0, -0.14],
          [1.05, 0.74, 1.0],
        ),
        color: hairColor,
        shadeStrength: 0.06,
      });
      break;
    }
    case "m-curly": {
      const curls: readonly [number, number, number, number][] = [
        [0, 0.165, 0.02, 0.076],
        [-0.085, 0.15, 0.01, 0.07],
        [0.085, 0.15, 0.01, 0.07],
        [-0.065, 0.145, -0.075, 0.072],
        [0.065, 0.145, -0.075, 0.072],
      ];
      for (const [x, y, z, r] of curls) {
        parts.push({
          geo: applyTransform(new THREE.SphereGeometry(r, 8, 6), [x, y, z]),
          color: hairColor,
          shadeStrength: 0.07,
        });
      }
      break;
    }
    case "m-waves-medium": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.195, 13, 8),
          [0, 0.065, -0.04],
          [0, 0, 0],
          [1.06, 0.85, 1.08],
        ),
        color: hairColor,
        shadeStrength: 0.07,
      });
      parts.push({
        geo: applyTransform(
          makeRoundedBoxGeometry(0.28, 0.13, 0.1, 0.45, 10, 6),
          [0, -0.04, -0.14],
        ),
        color: hairAccent,
        shadeStrength: 0.06,
      });
      break;
    }
    case "m-buzz": {
      // Close-cropped clean cap only
      break;
    }
  }

  return parts;
}

function buildHeadGeometry(appearance: ResolvedAvatarAppearance): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];

  // Smooth spherical head (no sculpted nose, ears, or lips — pure friendly minimalist figurine!)
  parts.push({
    geo: new THREE.SphereGeometry(0.192, 16, 12),
    color: appearance.skinTone,
    shadeStrength: 0.05,
  });

  // Two simple dark dot eyes on +Z front (exact placement from build_walk_together.py)
  for (const ex of [-0.064, 0.064] as const) {
    parts.push({
      geo: applyTransform(new THREE.SphereGeometry(0.023, 6, 5), [ex, 0.01, 0.174]),
      color: "#261D1F",
      shadeStrength: 0.02,
    });
  }

  // Hair / Hijab
  parts.push(
    ...buildHairParts(appearance.hairStyleId, appearance.hairColor, appearance.hijabColor),
  );

  return mergeColoredParts(parts);
}

/** Kept exported for compatibility if any caller inspects hair-only geometry. */
export function buildAvatarHairOnlyGeometry(
  appearance: ResolvedAvatarAppearance,
): THREE.BufferGeometry {
  return mergeColoredParts(
    buildHairParts(appearance.hairStyleId, appearance.hairColor, appearance.hijabColor),
  );
}

// --- Clean Simple Torso, Dress, Sweater & Pelvis Builder ---

function outfitUsesBareLegs(base: AvatarBase, outfitId: AvatarOutfitId): boolean {
  return base === "female" && (outfitId === "f-midi-dress" || outfitId === "f-knit-skirt");
}

function buildTorsoAndHipsGeometries(appearance: ResolvedAvatarAppearance): {
  hips: THREE.BufferGeometry;
  chest: THREE.BufferGeometry;
} {
  const isFemale = appearance.base === "female";
  const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
  const topColor = appearance.outfitColor;
  const skirtColor =
    appearance.outfitId === "f-knit-skirt" ? neutrals.trousers : shadeColorHex(topColor, 0.94);
  const beltColor = "#F5EFEA";
  const collarColor = "#F7F4EE";

  const hipParts: ColoredPart[] = [];
  const chestParts: ColoredPart[] = [];

  // Clean seamless neck connecting chest (y=1.07..1.09) smoothly into head sphere (headOffsetY = 0.40..0.42)
  chestParts.push({
    geo: applyTransform(
      new THREE.CylinderGeometry(0.052, 0.056, 0.16, 10),
      [0, 0.25, 0],
    ),
    color: appearance.skinTone,
    shadeStrength: 0.04,
  });

  if (isFemale) {
    // Smooth tapered capsule bodice (matching build_walk_together.py female torso!)
    chestParts.push({
      geo: applyTransform(
        new THREE.CapsuleGeometry(0.146, 0.25, 4, 14),
        [0, 0, 0],
        [0, 0, 0],
        [1.04, 1.0, 0.86],
      ),
      color: topColor,
      shadeStrength: 0.07,
    });

    if (appearance.outfitId === "f-midi-dress" || appearance.outfitId === "f-knit-skirt") {
      // Softly flared A-line dress skirt attached cleanly at hips (world Y: hipY=0.70 -> skirt 0.92..0.44 => local +0.22..-0.26)
      hipParts.push({
        geo: makeFlaredSkirtGeometry(0.22, -0.26, 0.142, 0.292, 0.94, 16),
        color: skirtColor,
        shadeStrength: 0.07,
      });
      // Crisp cream sash belt torus at waist (world Y 0.91 => local +0.21 on hips)
      hipParts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.146, 0.017, 6, 16),
          [0, 0.215, 0],
          [Math.PI * 0.5, 0, 0],
          [1.03, 0.9, 1.0],
        ),
        color: beltColor,
        shadeStrength: 0.03,
      });
      if (appearance.outfitId === "f-knit-skirt") {
        // Subtle cream knit collar
        chestParts.push({
          geo: applyTransform(
            new THREE.TorusGeometry(0.078, 0.016, 6, 14),
            [0, 0.22, 0],
            [Math.PI * 0.5, 0, 0],
          ),
          color: collarColor,
          shadeStrength: 0.03,
        });
      }
    } else if (appearance.outfitId === "f-abaya-modern") {
      // Clean flowing floor-length smooth abaya skirt (world Y 0.92..0.10 => local +0.22..-0.60)
      hipParts.push({
        geo: makeFlaredSkirtGeometry(0.22, -0.58, 0.146, 0.27, 0.94, 16),
        color: shadeColorHex(topColor, 0.96),
        shadeStrength: 0.07,
      });
    } else if (appearance.outfitId === "f-long-coat") {
      // Clean knee-length tailored coat skirt + waist belt
      hipParts.push({
        geo: makeFlaredSkirtGeometry(0.22, -0.34, 0.148, 0.255, 0.92, 16),
        color: shadeColorHex(topColor, 0.96),
        shadeStrength: 0.07,
      });
      hipParts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.15, 0.016, 6, 16),
          [0, 0.205, 0],
          [Math.PI * 0.5, 0, 0],
          [1.03, 0.9, 1.0],
        ),
        color: beltColor,
        shadeStrength: 0.03,
      });
    } else {
      // f-blouse-trousers: clean tucked rounded pelvis + cream collar
      chestParts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.078, 0.016, 6, 14),
          [0, 0.22, 0],
          [Math.PI * 0.5, 0, 0],
        ),
        color: collarColor,
        shadeStrength: 0.03,
      });
      hipParts.push({
        geo: applyTransform(makeRoundedBoxGeometry(0.285, 0.2, 0.19, 0.42, 12, 8), [0, 0.05, 0]),
        color: neutrals.trousers,
        shadeStrength: 0.06,
      });
    }
  } else {
    // Male: clean softly rounded sweater / jacket torso matching build_walk_together.py!
    // Chest pivot is at world Y = 1.09 (0.72 + 0.12 + 0.25); torso spans ~0.77..1.31 => local -0.04 center, h=0.53
    chestParts.push({
      geo: applyTransform(
        makeRoundedBoxGeometry(0.37, 0.53, 0.23, 0.36, 14, 10),
        [0, -0.04, 0],
      ),
      color: topColor,
      shadeStrength: 0.07,
    });

    // Softly rounded trouser pelvis (hipY = 0.72, spans ~0.64..0.82 => local +0.02)
    hipParts.push({
      geo: applyTransform(
        makeRoundedBoxGeometry(0.33, 0.19, 0.205, 0.38, 12, 8),
        [0, 0.02, 0],
      ),
      color: neutrals.trousers,
      shadeStrength: 0.06,
    });

    // Tailored cream neck collar ring hugging the neck cleanly (exact match to screenshot!)
    if (appearance.outfitId === "m-hoodie") {
      // Soft folded hoodie collar/hood behind neck
      chestParts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.115, 0.036, 6, 14),
          [0, 0.215, -0.025],
          [Math.PI * 0.44, 0, 0],
        ),
        color: shadeColorHex(topColor, 0.92),
        shadeStrength: 0.06,
      });
    } else {
      chestParts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.088, 0.02, 6, 14),
          [0, 0.22, 0],
          [Math.PI * 0.5, 0, 0],
        ),
        color: collarColor,
        shadeStrength: 0.03,
      });
    }

    if (appearance.outfitId === "m-blazer") {
      // Clean subtle cream shirt front panel
      chestParts.push({
        geo: applyTransform(
          makeRoundedBoxGeometry(0.09, 0.24, 0.03, 0.35, 8, 6),
          [0, 0.08, 0.106],
        ),
        color: collarColor,
        shadeStrength: 0.03,
      });
    } else if (appearance.outfitId === "m-long-coat") {
      // Clean lower coat extension wrapping over pelvis
      hipParts.push({
        geo: applyTransform(
          makeRoundedBoxGeometry(0.37, 0.28, 0.23, 0.36, 12, 8),
          [0, -0.02, 0],
        ),
        color: shadeColorHex(topColor, 0.96),
        shadeStrength: 0.07,
      });
    }
  }

  return {
    hips: mergeColoredParts(hipParts),
    chest: mergeColoredParts(chestParts),
  };
}

// --- Seamless Smooth Capsule Arms & Spherical Hands ---

function buildArmGeometries(
  appearance: ResolvedAvatarAppearance,
  props: AvatarProportions,
): { upper: THREE.BufferGeometry; forearm: THREE.BufferGeometry } {
  const isFemale = appearance.base === "female";
  const armR = isFemale ? 0.048 : 0.053;
  const handR = isFemale ? 0.045 : 0.05;
  const isShortSleeve = appearance.outfitId === "m-shirt-rolled";
  const sleeveColor = appearance.outfitColor;
  const forearmColor = isShortSleeve ? appearance.skinTone : sleeveColor;

  // Upper arm: smooth shoulder cap + straight sleeve shaft down to elbow (no pinch crease)
  const upperParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CapsuleGeometry(armR, props.upperArmLen, 2, 10),
        [0, -props.upperArmLen * 0.5, 0],
      ),
      color: sleeveColor,
      shadeStrength: 0.05,
    },
  ];

  // Forearm: smooth tapered sleeve ending cleanly at cuff + spherical hand (zero cuff z-fighting!)
  const sleeveLen = props.forearmLen * 0.88;
  const forearmParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CylinderGeometry(armR * 0.99, armR * 0.9, sleeveLen, 10),
        [0, -sleeveLen * 0.5, 0],
      ),
      color: forearmColor,
      shadeStrength: 0.05,
    },
    {
      geo: applyTransform(
        new THREE.SphereGeometry(handR * 0.92, 8, 6),
        [0, -props.forearmLen - handR * 0.1, 0],
      ),
      color: appearance.skinTone,
      shadeStrength: 0.04,
    },
  ];

  return {
    upper: mergeColoredParts(upperParts),
    forearm: mergeColoredParts(forearmParts),
  };
}

// --- Straight Smooth Capsule Legs & Grounded Rounded Shoes (Z=0 / Y=0) ---

function buildLegGeometries(
  appearance: ResolvedAvatarAppearance,
  props: AvatarProportions,
): { thigh: THREE.BufferGeometry; shin: THREE.BufferGeometry } {
  const isFemale = appearance.base === "female";
  const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
  const legColor = outfitUsesBareLegs(appearance.base, appearance.outfitId)
    ? appearance.skinTone
    : neutrals.trousers;
  const shoeColor = isFemale && appearance.outfitId === "f-midi-dress" ? "#F2EAE2" : neutrals.shoes;
  const soleColor = isFemale && appearance.outfitId === "f-midi-dress" ? "#D8CFC4" : "#1E2228";
  const legR = isFemale ? 0.06 : 0.066;

  // Thigh: smooth cylinder from hip pivot (0, 0, 0) down to knee (0, -thighLen, 0)
  const thighParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CapsuleGeometry(legR, props.thighLen, 2, 10),
        [0, -props.thighLen * 0.5, 0],
      ),
      color: legColor,
      shadeStrength: 0.05,
    },
  ];

  // Shin: smooth tapered cylinder into rounded shoe upper + flat sole resting on y = -shinLen (world Y = 0.000!)
  const soleH = 0.018;
  const shoeH = 0.076;
  const soleCenterY = -props.shinLen + soleH * 0.5;
  const shoeCenterY = -props.shinLen + soleH + shoeH * 0.44;
  const shinShaftLen = props.shinLen - soleH - shoeH * 0.45;

  const shinParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CylinderGeometry(legR * 0.99, legR * 0.9, shinShaftLen, 10),
        [0, -shinShaftLen * 0.5, 0],
      ),
      color: legColor,
      shadeStrength: 0.05,
    },
    // Softly rounded shoe upper (superellipsoid, zero heel poke-through)
    {
      geo: applyTransform(
        makeRoundedBoxGeometry(0.122, shoeH, 0.215, 0.42, 10, 8),
        [0, shoeCenterY, 0.026],
      ),
      color: shoeColor,
      shadeStrength: 0.05,
    },
    // Thin flat sole rim grounded cleanly at y = 0
    {
      geo: applyTransform(
        new THREE.BoxGeometry(0.106, soleH, 0.196),
        [0, soleCenterY, 0.026],
      ),
      color: soleColor,
      shadeStrength: 0.03,
    },
  ];

  return {
    thigh: mergeColoredParts(thighParts),
    shin: mergeColoredParts(shinParts),
  };
}

// --- LRU Geometry Cache & Disposal ---

const MAX_AVATAR_CACHE_ENTRIES = 16;
const avatarCache = new Map<string, AvatarBoneGeometries>();

export function avatarCacheKey(appearance: ResolvedAvatarAppearance): string {
  return [
    appearance.base,
    appearance.skinTone,
    appearance.hairStyleId,
    appearance.hairColor,
    appearance.outfitId,
    appearance.outfitColor,
    appearance.hairStyleId === "f-hijab" ? appearance.hijabColor : "-",
  ].join("|");
}

function countTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) return Math.floor(index.count / 3);
  const pos = geo.getAttribute("position");
  return pos ? Math.floor(pos.count / 3) : 0;
}

function disposeBoneGeometries(set: AvatarBoneGeometries): void {
  const unique = new Set<THREE.BufferGeometry>([
    set.hips,
    set.chest,
    set.head,
    set.upperArmL,
    set.forearmL,
    set.upperArmR,
    set.forearmR,
    set.thighL,
    set.shinL,
    set.thighR,
    set.shinR,
  ]);
  for (const geo of unique) {
    geo.dispose();
  }
}

export function getOrBuildAvatarGeometries(
  appearance: ResolvedAvatarAppearance,
): AvatarBoneGeometries {
  const key = avatarCacheKey(appearance);
  const hit = avatarCache.get(key);
  if (hit) {
    avatarCache.delete(key);
    avatarCache.set(key, hit);
    return hit;
  }

  const props = getAvatarProportions(appearance.base);
  const { hips, chest } = buildTorsoAndHipsGeometries(appearance);
  const head = buildHeadGeometry(appearance);
  const arm = buildArmGeometries(appearance, props);
  const leg = buildLegGeometries(appearance, props);

  const totalTriangles =
    countTriangles(hips) +
    countTriangles(chest) +
    countTriangles(head) +
    countTriangles(arm.upper) * 2 +
    countTriangles(arm.forearm) * 2 +
    countTriangles(leg.thigh) * 2 +
    countTriangles(leg.shin) * 2;

  const built: AvatarBoneGeometries = {
    hips,
    chest,
    head,
    upperArmL: arm.upper,
    forearmL: arm.forearm,
    upperArmR: arm.upper,
    forearmR: arm.forearm,
    thighL: leg.thigh,
    shinL: leg.shin,
    thighR: leg.thigh,
    shinR: leg.shin,
    totalTriangles,
    totalDrawCalls: 12,
  };

  avatarCache.set(key, built);

  while (avatarCache.size > MAX_AVATAR_CACHE_ENTRIES) {
    const oldestKey = avatarCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = avatarCache.get(oldestKey);
    avatarCache.delete(oldestKey);
    if (evicted) disposeBoneGeometries(evicted);
  }

  return built;
}

export function clearAvatarGeometryCache(): void {
  for (const entry of avatarCache.values()) {
    disposeBoneGeometries(entry);
  }
  avatarCache.clear();
}

// --- Shared Soft-Matte Material & Radial Blob Shadow Texture ---

let sharedStandardMat: THREE.MeshStandardMaterial | null = null;
let sharedLambertMat: THREE.MeshLambertMaterial | null = null;
let sharedBlobShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedBlobShadowTex: THREE.CanvasTexture | null = null;

export function getSharedAvatarMaterial(useLambert = false): THREE.Material {
  if (useLambert) {
    if (!sharedLambertMat) {
      sharedLambertMat = new THREE.MeshLambertMaterial({
        vertexColors: true,
      });
    }
    return sharedLambertMat;
  }
  if (!sharedStandardMat) {
    sharedStandardMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.64,
      metalness: 0.02,
    });
  }
  return sharedStandardMat;
}

export function getSharedAvatarBlobShadowMaterial(): THREE.MeshBasicMaterial {
  if (sharedBlobShadowMat) return sharedBlobShadowMat;

  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Crisp grounded contact shadow directly beneath both shoes fading smoothly outward
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, "rgba(20, 18, 16, 0.56)");
      grad.addColorStop(0.42, "rgba(20, 18, 16, 0.32)");
      grad.addColorStop(0.75, "rgba(20, 18, 16, 0.10)");
      grad.addColorStop(1, "rgba(20, 18, 16, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      sharedBlobShadowTex = new THREE.CanvasTexture(canvas);
      sharedBlobShadowTex.colorSpace = THREE.SRGBColorSpace;
      sharedBlobShadowTex.needsUpdate = true;
    }
  }

  sharedBlobShadowMat = new THREE.MeshBasicMaterial({
    color: "#141210",
    map: sharedBlobShadowTex ?? null,
    transparent: true,
    opacity: sharedBlobShadowTex ? 1 : 0.36,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return sharedBlobShadowMat;
}
