import * as THREE from "three";
import {
  deriveAvatarNeutrals,
  type AvatarBase,
  type AvatarHairStyleId,
  type AvatarOutfitId,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";

/**
 * Phase 9 — Stylized Gallery-Maquette Avatar Geometry Builder (`apps/web/src/avatar`).
 *
 * Single geometry builder used by:
 * - Local player rig (`CharacterRig`)
 * - Remote partner rig (`RemotePartnerRig`)
 * - Creator & Guest 3D turntable customizer (`CharacterCustomizer`)
 * - Live 3D Selfie Together capture
 *
 * Budgets enforced by design:
 * - Height: 1.70 m (male), 1.66 m (female); head-to-body ratio ~1:5.5
 * - <= 12 draw calls per avatar (11 articulated bone meshes + 1 soft radial blob shadow)
 * - <= 4,000 triangles per avatar
 * - One shared matte vertex-colored material (Lambert on low tier, Standard on medium/high)
 * - Cached by part signature with LRU disposal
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
      hipY: 0.84,
      spineOffsetY: 0.08,
      chestOffsetY: 0.18,
      headOffsetY: 0.27,
      shoulderX: 0.178,
      shoulderY: 0.175,
      upperArmLen: 0.25,
      forearmLen: 0.23,
      handOffsetY: -0.23,
      hipX: 0.092,
      thighLen: 0.41,
      shinLen: 0.43,
      footOffsetY: -0.43,
    };
  }
  return {
    totalHeight: 1.7,
    hipY: 0.86,
    spineOffsetY: 0.09,
    chestOffsetY: 0.19,
    headOffsetY: 0.28,
    shoulderX: 0.206,
    shoulderY: 0.18,
    upperArmLen: 0.26,
    forearmLen: 0.24,
    handOffsetY: -0.24,
    hipX: 0.104,
    thighLen: 0.42,
    shinLen: 0.44,
    footOffsetY: -0.44,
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
 * Merges a list of BufferGeometries into a single non-indexed vertex-colored BufferGeometry
 * with subtle vertical maquette shading (baked-looking matte occlusion) and disposes inputs.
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
      shadeStrength: part.shadeStrength ?? 0.14,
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
  const outCol = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const item of prepared) {
    const { pos, norm, color, shadeStrength, minY, maxY } = item;
    const span = maxY - minY;
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);

      const idx = (offset + i) * 3;
      outPos[idx] = vx;
      outPos[idx + 1] = vy;
      outPos[idx + 2] = vz;

      outNorm[idx] = nx;
      outNorm[idx + 1] = ny;
      outNorm[idx + 2] = nz;

      // Soft baked maquette shading: slight darkening underneath, gentle warm lift on top
      const heightT = Math.max(0, Math.min(1, (vy - minY) / span));
      const normalLift = ny * 0.5 + 0.5; // 0..1
      const shade = 1 - shadeStrength * 0.65 + shadeStrength * (heightT * 0.45 + normalLift * 0.55);

      outCol[idx] = Math.min(1, color.r * shade);
      outCol[idx + 1] = Math.min(1, color.g * shade);
      outCol[idx + 2] = Math.min(1, color.b * shade);
    }
    offset += pos.count;
  }

  // Dispose temporary non-indexed buffers
  for (const part of parts) {
    part.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(outNorm, 3));
  merged.setAttribute("color", new THREE.BufferAttribute(outCol, 3));
  merged.computeBoundingSphere();
  return merged;
}

function makeRoundedBox(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d, 1, 1, 1);
}

function makeLatheProfile(
  points: ReadonlyArray<readonly [number, number]>,
  segments = 10,
): THREE.BufferGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(vecs, segments);
}

// --- Hair style builders (11 distinct 3 m silhouettes) ---

function addHairParts(
  parts: ColoredPart[],
  hairStyleId: AvatarHairStyleId,
  hairColor: string,
  hijabColor: string,
  headRadiusY: number,
): void {
  const darkHair = shadeColorHex(hairColor, 0.88);
  const hc = hairColor;

  switch (hairStyleId) {
    case "m-buzz": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.126, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.012, -0.014],
          [0.18, 0, 0],
          [0.99, 1.04, 1.03],
        ),
        color: hc,
      });
      return;
    }

    case "m-short-crop": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.132, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.02, -0.018],
          [0.2, 0, 0],
          [1.01, 1.07, 1.05],
        ),
        color: hc,
      });
      // Slight sculpted fringe neatly above brows
      parts.push({
        geo: applyTransform(new THREE.CapsuleGeometry(0.03, 0.115, 3, 7), [0, headRadiusY + 0.105, 0.08], [0, 0, Math.PI / 2]),
        color: hc,
      });
      // Sideburns
      parts.push({
        geo: applyTransform(makeRoundedBox(0.022, 0.068, 0.048), [-0.118, headRadiusY + 0.012, -0.008]),
        color: darkHair,
      });
      parts.push({
        geo: applyTransform(makeRoundedBox(0.022, 0.068, 0.048), [0.118, headRadiusY + 0.012, -0.008]),
        color: darkHair,
      });
      return;
    }

    case "m-side-part": {
      // Base cap tilted back to show forehead & eyes clearly
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.132, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.018, -0.018],
          [0.2, 0, 0],
          [1.01, 1.06, 1.05],
        ),
        color: hc,
      });
      // Asymmetric swept crown wave above forehead
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.044, 0.115, 3, 7),
          [0.032, headRadiusY + 0.128, 0.045],
          [0.12, -0.18, 1.24],
        ),
        color: hc,
      });
      // Subtle part accent on left temple
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.028, 0.075, 3, 6),
          [-0.088, headRadiusY + 0.086, 0.025],
          [0.15, 0.25, 0.3],
        ),
        color: darkHair,
      });
      return;
    }

    case "m-curly": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.54),
          [0, headRadiusY + 0.02, -0.018],
          [0.2, 0, 0],
        ),
        color: darkHair,
      });
      const curls: Array<[number, number, number, number]> = [
        [0, 0.155, 0.036, 0.056],
        [-0.075, 0.142, 0.048, 0.052],
        [0.075, 0.142, 0.048, 0.052],
        [-0.105, 0.085, 0.0, 0.048],
        [0.105, 0.085, 0.0, 0.048],
        [-0.06, 0.144, -0.058, 0.054],
        [0.06, 0.144, -0.058, 0.054],
        [0, 0.095, -0.112, 0.054],
        [-0.085, 0.048, -0.082, 0.048],
        [0.085, 0.048, -0.082, 0.048],
      ];
      for (const [cx, cy, cz, r] of curls) {
        parts.push({
          geo: applyTransform(new THREE.SphereGeometry(r, 7, 5), [cx, headRadiusY + cy, cz]),
          color: hc,
        });
      }
      return;
    }

    case "m-waves-medium": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.136, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
          [0, headRadiusY + 0.02, -0.02],
          [0.2, 0, 0],
          [1.04, 1.07, 1.06],
        ),
        color: hc,
      });
      // Longer wavy sides & nape volume
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.042, 0.12, 3, 7),
          [-0.118, headRadiusY - 0.01, -0.024],
          [0.08, 0, 0.14],
        ),
        color: hc,
      });
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.042, 0.12, 3, 7),
          [0.118, headRadiusY - 0.01, -0.024],
          [0.08, 0, -0.14],
        ),
        color: hc,
      });
      parts.push({
        geo: applyTransform(
          makeRoundedBox(0.21, 0.14, 0.085),
          [0, headRadiusY - 0.032, -0.105],
        ),
        color: darkHair,
      });
      // Swept brow wave neatly above eyes
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.032, 0.12, 3, 7),
          [0.01, headRadiusY + 0.112, 0.078],
          [0.08, -0.1, Math.PI / 2 - 0.12],
        ),
        color: hc,
      });
      return;
    }

    case "f-long-straight": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.133, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.02, -0.018],
          [0.2, 0, 0],
          [1.02, 1.07, 1.05],
        ),
        color: hc,
      });
      // Long straight back sheet flowing past shoulders
      parts.push({
        geo: applyTransform(
          makeRoundedBox(0.23, 0.37, 0.082),
          [0, headRadiusY - 0.145, -0.098],
          [0.07, 0, 0],
        ),
        color: hc,
      });
      // Two front-side framing locks cleanly behind face plane
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.032, 0.25, 3, 7),
          [-0.114, headRadiusY - 0.075, -0.008],
          [0, 0, 0.08],
        ),
        color: hc,
      });
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.032, 0.25, 3, 7),
          [0.114, headRadiusY - 0.075, -0.008],
          [0, 0, -0.08],
        ),
        color: hc,
      });
      return;
    }

    case "f-bob": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.134, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.02, -0.018],
          [0.18, 0, 0],
          [1.03, 1.06, 1.04],
        ),
        color: hc,
      });
      // Chin-length sculpted bob bell curving inward at jaw
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.042, 0.13, 3, 7),
          [-0.116, headRadiusY - 0.028, -0.014],
          [0, 0, -0.1],
        ),
        color: hc,
      });
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.042, 0.13, 3, 7),
          [0.116, headRadiusY - 0.028, -0.014],
          [0, 0, 0.1],
        ),
        color: hc,
      });
      parts.push({
        geo: applyTransform(
          makeRoundedBox(0.24, 0.175, 0.092),
          [0, headRadiusY - 0.04, -0.096],
          [0.04, 0, 0],
        ),
        color: darkHair,
      });
      // Soft straight bangs above brows
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.026, 0.115, 3, 7),
          [0, headRadiusY + 0.098, 0.084],
          [0, 0, Math.PI / 2],
        ),
        color: hc,
      });
      return;
    }

    case "f-ponytail": {
      // Sleek pulled-back crown
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.13, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
          [0, headRadiusY + 0.018, -0.018],
          [0.22, 0, 0],
          [1.01, 1.05, 1.04],
        ),
        color: hc,
      });
      // Hair tie
      parts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.036, 0.011, 6, 10),
          [0, headRadiusY + 0.055, -0.132],
          [0.35, 0, 0],
        ),
        color: "#8E2F2F",
      });
      // High sweeping ponytail tail
      parts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.024, 0.08],
              [0.058, 0.02],
              [0.064, -0.08],
              [0.046, -0.22],
              [0.018, -0.31],
              [0.0, -0.33],
            ],
            10,
          ),
          [0, headRadiusY + 0.025, -0.175],
          [0.24, 0, 0],
        ),
        color: hc,
      });
      return;
    }

    case "f-curly-full": {
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.136, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
          [0, headRadiusY + 0.018, -0.02],
          [0.2, 0, 0],
        ),
        color: darkHair,
      });
      const puffs: Array<[number, number, number, number]> = [
        [0, 0.155, 0.012, 0.064],
        [-0.09, 0.13, 0.01, 0.064],
        [0.09, 0.13, 0.01, 0.064],
        [-0.138, 0.035, -0.022, 0.066],
        [0.138, 0.035, -0.022, 0.066],
        [-0.145, -0.065, -0.032, 0.068],
        [0.145, -0.065, -0.032, 0.068],
        [-0.085, -0.105, -0.098, 0.07],
        [0.085, -0.105, -0.098, 0.07],
        [0, 0.05, -0.135, 0.072],
        [0, -0.06, -0.132, 0.072],
        [-0.09, 0.065, -0.102, 0.064],
        [0.09, 0.065, -0.102, 0.064],
      ];
      for (const [cx, cy, cz, r] of puffs) {
        parts.push({
          geo: applyTransform(new THREE.SphereGeometry(r, 7, 5), [cx, headRadiusY + cy, cz]),
          color: hc,
        });
      }
      return;
    }

    case "f-bun": {
      // Sleek crown
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.13, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
          [0, headRadiusY + 0.018, -0.018],
          [0.22, 0, 0],
          [1.01, 1.05, 1.04],
        ),
        color: hc,
      });
      // Prominent high chignon bun on top-back
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.076, 10, 8),
          [0, headRadiusY + 0.162, -0.058],
          [0, 0, 0],
          [1.08, 0.88, 1.05],
        ),
        color: hc,
      });
      // Subtle ribbon band around bun base
      parts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.056, 0.01, 6, 10),
          [0, headRadiusY + 0.128, -0.044],
          [Math.PI / 2 - 0.35, 0, 0],
        ),
        color: darkHair,
      });
      return;
    }

    case "f-hijab": {
      // Gracefully draped matte head covering wrapping crown, sides & neck while keeping full oval face clear (+Z)
      const foldShade = shadeColorHex(hijabColor, 0.88);
      // Outer dome tilted BACK (+X) so oval face (+Z) is 100% open & cleanly framed
      parts.push({
        geo: applyTransform(
          new THREE.SphereGeometry(0.146, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
          [0, headRadiusY + 0.024, -0.032],
          [0.54, 0, 0],
          [1.04, 1.07, 1.08],
        ),
        color: hijabColor,
      });
      // Clean symmetrical arched forehead trim framing the oval face above brows
      parts.push({
        geo: applyTransform(
          new THREE.TorusGeometry(0.106, 0.016, 6, 14, Math.PI),
          [0, headRadiusY + 0.032, 0.046],
          [-0.45, 0, 0],
        ),
        color: foldShade,
      });
      // Side cloth panels framing jaw softly behind eye plane
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.038, 0.15, 3, 7),
          [-0.116, headRadiusY - 0.036, -0.012],
          [0.05, 0, -0.14],
        ),
        color: hijabColor,
      });
      parts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.038, 0.15, 3, 7),
          [0.116, headRadiusY - 0.036, -0.012],
          [0.05, 0, 0.14],
        ),
        color: hijabColor,
      });
      // Draped neck wrap & soft shawl falling neatly over shoulders
      parts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.095, -0.01],
              [0.118, -0.06],
              [0.158, -0.15],
              [0.175, -0.22],
              [0.145, -0.24],
            ],
            12,
          ),
          [0, headRadiusY - 0.055, -0.022],
          [0.08, 0, 0],
          [1.04, 1.0, 0.92],
        ),
        color: hijabColor,
      });
      return;
    }
  }
}

function buildHeadGeometry(
  appearance: ResolvedAvatarAppearance,
): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const isFemale = appearance.base === "female";
  const headRadiusY = 0.142;

  // Neck
  parts.push({
    geo: applyTransform(
      new THREE.CylinderGeometry(isFemale ? 0.044 : 0.05, isFemale ? 0.05 : 0.058, 0.085, 10),
      [0, 0.02, 0],
    ),
    color: shadeColorHex(appearance.skinTone, 0.94),
  });

  // Sculpted egg-like maquette head (~0.29 m tall => 1:5.5 head-to-body ratio)
  parts.push({
    geo: applyTransform(
      new THREE.SphereGeometry(0.125, 11, 9),
      [0, headRadiusY, 0],
      [0, 0, 0],
      [isFemale ? 0.96 : 1.0, 1.12, 1.02],
    ),
    color: appearance.skinTone,
  });

  // Subtle ears (hidden cleanly inside hijab or long hair, still tiny when exposed)
  if (appearance.hairStyleId !== "f-hijab") {
    const earX = isFemale ? 0.118 : 0.123;
    parts.push({
      geo: applyTransform(new THREE.SphereGeometry(0.022, 6, 6), [-earX, headRadiusY - 0.008, -0.004], [0, 0, 0], [0.6, 1.2, 0.8]),
      color: shadeColorHex(appearance.skinTone, 0.93),
    });
    parts.push({
      geo: applyTransform(new THREE.SphereGeometry(0.022, 6, 6), [earX, headRadiusY - 0.008, -0.004], [0, 0, 0], [0.6, 1.2, 0.8]),
      color: shadeColorHex(appearance.skinTone, 0.93),
    });
  }

  // Calm gallery-maquette face (+Z is forward): simple dot eyes, subtle brows, small mouth line
  const eyeColor = "#1D1B19";
  const browColor = shadeColorHex(appearance.hairColor, 0.85);
  const mouthColor = shadeColorHex(appearance.skinTone, 0.72);

  // Dot eyes
  parts.push({
    geo: applyTransform(new THREE.SphereGeometry(0.0125, 8, 6), [-0.043, headRadiusY + 0.008, 0.121], [0, 0, 0], [1, 1.05, 0.6]),
    color: eyeColor,
    shadeStrength: 0.02,
  });
  parts.push({
    geo: applyTransform(new THREE.SphereGeometry(0.0125, 8, 6), [0.043, headRadiusY + 0.008, 0.121], [0, 0, 0], [1, 1.05, 0.6]),
    color: eyeColor,
    shadeStrength: 0.02,
  });

  // Subtle brows
  parts.push({
    geo: applyTransform(new THREE.CapsuleGeometry(0.0045, 0.024, 3, 5), [-0.044, headRadiusY + 0.036, 0.118], [0, 0.14, Math.PI / 2 - 0.08]),
    color: browColor,
    shadeStrength: 0.04,
  });
  parts.push({
    geo: applyTransform(new THREE.CapsuleGeometry(0.0045, 0.024, 3, 5), [0.044, headRadiusY + 0.036, 0.118], [0, -0.14, Math.PI / 2 + 0.08]),
    color: browColor,
    shadeStrength: 0.04,
  });

  // Small gentle mouth line
  parts.push({
    geo: applyTransform(new THREE.CapsuleGeometry(0.004, 0.022, 3, 5), [0, headRadiusY - 0.048, 0.117], [0, 0, Math.PI / 2]),
    color: mouthColor,
    shadeStrength: 0.04,
  });

  // Hair or hijab
  addHairParts(parts, appearance.hairStyleId, appearance.hairColor, appearance.hijabColor, headRadiusY);

  return mergeColoredParts(parts);
}

/**
 * Builds only the sculpted hair / hijab mesh (matching `buildHeadGeometry` coordinates)
 * so `AvatarFigure` can layer it cleanly over the single-primitive Blender sculpted head
 * (`part_head_male.glb` / `part_head_female.glb`) without z-fighting.
 */
export function buildAvatarHairOnlyGeometry(
  appearance: ResolvedAvatarAppearance,
): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  addHairParts(parts, appearance.hairStyleId, appearance.hairColor, appearance.hijabColor, 0.142);
  return mergeColoredParts(parts);
}

// --- Outfit builders (10 distinct silhouettes) ---

function buildTorsoAndHipsGeometries(
  appearance: ResolvedAvatarAppearance,
): { hips: THREE.BufferGeometry; chest: THREE.BufferGeometry } {
  const hipsParts: ColoredPart[] = [];
  const chestParts: ColoredPart[] = [];

  const isFemale = appearance.base === "female";
  const oc = appearance.outfitColor;
  const ocDark = shadeColorHex(oc, 0.86);
  const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
  const outfitId: AvatarOutfitId = appearance.outfitId;

  // Base torso dimensions
  const w = isFemale ? 0.29 : 0.34;
  const d = isFemale ? 0.17 : 0.195;

  switch (outfitId) {
    case "m-knit-trousers": {
      // Pelvis in trousers + sweater ribbed hem
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.305, 0.15, 0.185), [0, 0.015, 0]),
        color: neutrals.trousers,
      });
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.32, 0.055, 0.198), [0, 0.095, 0]),
        color: ocDark,
      });
      // Crew-neck sweater body
      chestParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.148, -0.17],
              [0.155, -0.02],
              [0.168, 0.14],
              [0.145, 0.22],
              [0.068, 0.24],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.06, 1.0, 0.64],
        ),
        color: oc,
      });
      // Crew collar ring
      chestParts.push({
        geo: applyTransform(new THREE.TorusGeometry(0.068, 0.016, 6, 12), [0, 0.23, 0.005], [Math.PI / 2, 0, 0]),
        color: ocDark,
      });
      break;
    }

    case "m-blazer": {
      // Tailored trousers + lower open blazer panels
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.305, 0.15, 0.185), [0, 0.015, 0]),
        color: neutrals.trousers,
      });
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.115, 0.17, 0.198), [-0.112, 0.015, -0.006]),
        color: oc,
      });
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.115, 0.17, 0.198), [0.112, 0.015, -0.006]),
        color: oc,
      });
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.28, 0.17, 0.08), [0, 0.015, -0.068]),
        color: oc,
      });
      // Inner tee core
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.29, 0.39, 0.165), [0, 0.03, 0.01]),
        color: neutrals.innerTee,
      });
      // Open blazer left/right front + back + notched lapels
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.13, 0.41, 0.195), [-0.112, 0.035, -0.004]),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.13, 0.41, 0.195), [0.112, 0.035, -0.004]),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.34, 0.41, 0.095), [0, 0.035, -0.058]),
        color: oc,
      });
      // Crisp lapels
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.05, 0.19, 0.03), [-0.064, 0.135, 0.098], [0, 0, -0.22]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.05, 0.19, 0.03), [0.064, 0.135, 0.098], [0, 0, 0.22]),
        color: ocDark,
      });
      break;
    }

    case "m-shirt-rolled": {
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.305, 0.155, 0.185), [0, 0.012, 0]),
        color: neutrals.trousers,
      });
      // Subtle leather belt
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.315, 0.032, 0.194), [0, 0.088, 0]),
        color: neutrals.shoes,
      });
      // Crisp button-down shirt torso
      chestParts.push({
        geo: applyTransform(makeRoundedBox(w, 0.39, d), [0, 0.035, 0]),
        color: oc,
      });
      // Center placket & collar points
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.034, 0.35, 0.018), [0, 0.04, d * 0.5 + 0.002]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.058, 0.042, 0.025), [-0.042, 0.225, 0.065], [0.2, 0.2, -0.35]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.058, 0.042, 0.025), [0.042, 0.225, 0.065], [0.2, -0.2, 0.35]),
        color: ocDark,
      });
      break;
    }

    case "m-long-coat": {
      // Lower tailored knee-length coat skirt over trousers
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.30, 0.14, 0.18), [0, 0.02, 0]),
        color: neutrals.trousers,
      });
      hipsParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.165, 0.1],
              [0.178, -0.08],
              [0.196, -0.32],
              [0.182, -0.33],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.06, 1.0, 0.72],
        ),
        color: oc,
      });
      // Upper coat + wide coat collar + inner knit
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.355, 0.42, 0.21), [0, 0.03, 0]),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.11, 0.22, 0.04), [0, 0.12, 0.095]),
        color: neutrals.innerTee,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.065, 0.22, 0.035), [-0.072, 0.13, 0.105], [0, 0, -0.24]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.065, 0.22, 0.035), [0.072, 0.13, 0.105], [0, 0, 0.24]),
        color: ocDark,
      });
      break;
    }

    case "m-hoodie": {
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.305, 0.15, 0.185), [0, 0.015, 0]),
        color: neutrals.trousers,
      });
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.335, 0.065, 0.205), [0, 0.09, 0]),
        color: ocDark,
      });
      // Relaxed hoodie torso
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.355, 0.40, 0.215), [0, 0.035, 0]),
        color: oc,
      });
      // Kangaroo pocket
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.21, 0.125, 0.038), [0, -0.075, 0.105]),
        color: ocDark,
      });
      // Sculpted resting hood behind neck
      chestParts.push({
        geo: applyTransform(
          new THREE.CapsuleGeometry(0.072, 0.12, 4, 8),
          [0, 0.21, -0.088],
          [0.35, 0, Math.PI / 2],
        ),
        color: ocDark,
      });
      // Subtle drawstrings
      chestParts.push({
        geo: applyTransform(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 5), [-0.028, 0.145, 0.112]),
        color: neutrals.trim,
      });
      chestParts.push({
        geo: applyTransform(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 5), [0.028, 0.145, 0.112]),
        color: neutrals.trim,
      });
      break;
    }

    case "f-midi-dress": {
      // Sculpted flared midi skirt via lathe profile
      hipsParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.126, 0.11],
              [0.152, 0.01],
              [0.195, -0.18],
              [0.232, -0.44],
              [0.218, -0.45],
            ],
            16,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.04, 1.0, 0.82],
        ),
        color: oc,
      });
      // Subtle waist sash
      hipsParts.push({
        geo: applyTransform(new THREE.CylinderGeometry(0.132, 0.136, 0.042, 14), [0, 0.095, 0], [0, 0, 0], [1.04, 1, 0.8]),
        color: ocDark,
      });
      // Fitted bodice
      chestParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.124, -0.16],
              [0.136, -0.01],
              [0.152, 0.13],
              [0.126, 0.21],
              [0.064, 0.23],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.05, 1.0, 0.66],
        ),
        color: oc,
      });
      break;
    }

    case "f-blouse-trousers": {
      // High-waisted neutral trousers
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.285, 0.18, 0.175), [0, 0.02, 0]),
        color: neutrals.trousers,
      });
      // Soft draped blouse
      chestParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.132, -0.15],
              [0.148, 0.0],
              [0.154, 0.14],
              [0.128, 0.22],
              [0.068, 0.23],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.06, 1.0, 0.68],
        ),
        color: oc,
      });
      // Gentle V-collar trim
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.08, 0.065, 0.024), [0, 0.185, 0.088]),
        color: appearance.skinTone,
      });
      break;
    }

    case "f-long-coat": {
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.275, 0.14, 0.17), [0, 0.02, 0]),
        color: neutrals.trousers,
      });
      // Belted midi coat lower flare
      hipsParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.142, 0.11],
              [0.168, -0.08],
              [0.205, -0.38],
              [0.19, -0.39],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.05, 1.0, 0.78],
        ),
        color: oc,
      });
      hipsParts.push({
        geo: applyTransform(new THREE.CylinderGeometry(0.146, 0.148, 0.036, 14), [0, 0.092, 0], [0, 0, 0], [1.05, 1, 0.78]),
        color: ocDark,
      });
      // Tailored coat bodice + lapels + warm inner turtleneck
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.31, 0.40, 0.19), [0, 0.03, 0]),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.095, 0.22, 0.036), [0, 0.125, 0.085]),
        color: neutrals.innerTee,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.056, 0.2, 0.03), [-0.062, 0.13, 0.096], [0, 0, -0.22]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.056, 0.2, 0.03), [0.062, 0.13, 0.096], [0, 0, 0.22]),
        color: ocDark,
      });
      break;
    }

    case "f-knit-skirt": {
      // Contrasting A-line skirt (harmonious neutral)
      hipsParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.132, 0.09],
              [0.165, -0.05],
              [0.215, -0.34],
              [0.20, -0.35],
            ],
            16,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.05, 1.0, 0.82],
        ),
        color: neutrals.trousers,
      });
      // Cozy knit sweater top with hem overlap
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.285, 0.06, 0.185), [0, 0.095, 0]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.138, -0.16],
              [0.148, 0.0],
              [0.156, 0.14],
              [0.132, 0.22],
              [0.068, 0.24],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.06, 1.0, 0.68],
        ),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(new THREE.TorusGeometry(0.064, 0.017, 6, 12), [0, 0.23, 0.004], [Math.PI / 2, 0, 0]),
        color: ocDark,
      });
      break;
    }

    case "f-abaya-modern": {
      // Flowing modest silhouette from shoulders down to ankles
      hipsParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.142, 0.11],
              [0.175, -0.1],
              [0.225, -0.45],
              [0.265, -0.74],
              [0.245, -0.76],
            ],
            16,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.05, 1.0, 0.84],
        ),
        color: oc,
      });
      // Subtle front piping trim
      hipsParts.push({
        geo: applyTransform(makeRoundedBox(0.022, 0.82, 0.02), [0, -0.32, 0.162], [-0.11, 0, 0]),
        color: ocDark,
      });
      chestParts.push({
        geo: applyTransform(
          makeLatheProfile(
            [
              [0.144, -0.17],
              [0.156, 0.0],
              [0.166, 0.14],
              [0.142, 0.22],
              [0.068, 0.24],
            ],
            14,
          ),
          [0, 0.0, 0],
          [0, 0, 0],
          [1.06, 1.0, 0.72],
        ),
        color: oc,
      });
      chestParts.push({
        geo: applyTransform(makeRoundedBox(0.022, 0.36, 0.02), [0, 0.04, 0.112]),
        color: ocDark,
      });
      break;
    }
  }

  return {
    hips: mergeColoredParts(hipsParts),
    chest: mergeColoredParts(chestParts),
  };
}

function buildArmGeometries(
  appearance: ResolvedAvatarAppearance,
  props: AvatarProportions,
): { upper: THREE.BufferGeometry; forearm: THREE.BufferGeometry } {
  const isFemale = appearance.base === "female";
  const oc = appearance.outfitColor;
  const ocDark = shadeColorHex(oc, 0.86);
  const skin = appearance.skinTone;
  const r = isFemale ? 0.044 : 0.052;

  const isRolledSleeve = appearance.outfitId === "m-shirt-rolled";
  const isWideSleeve = appearance.outfitId === "f-abaya-modern";

  // Upper arm: origin at shoulder, extends down to -upperArmLen
  const upperParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CapsuleGeometry(isWideSleeve ? r * 1.24 : r, props.upperArmLen - r * 1.3, 3, 7),
        [0, -props.upperArmLen * 0.5, 0],
      ),
      color: oc,
    },
  ];
  if (isRolledSleeve) {
    upperParts.push({
      geo: applyTransform(
        new THREE.CylinderGeometry(r * 1.15, r * 1.12, 0.042, 8),
        [0, -props.upperArmLen + 0.025, 0],
      ),
      color: ocDark,
    });
  }

  // Forearm + sculpted rounded hand: origin at elbow, extends down to -forearmLen
  const forearmParts: ColoredPart[] = [];
  if (isRolledSleeve) {
    forearmParts.push({
      geo: applyTransform(
        new THREE.CapsuleGeometry(r * 0.84, props.forearmLen - r * 1.4, 3, 7),
        [0, -props.forearmLen * 0.46, 0],
      ),
      color: skin,
    });
  } else if (isWideSleeve) {
    forearmParts.push({
      geo: applyTransform(
        new THREE.CylinderGeometry(r * 1.18, r * 1.45, props.forearmLen * 0.9, 8),
        [0, -props.forearmLen * 0.44, 0],
      ),
      color: oc,
    });
  } else {
    forearmParts.push({
      geo: applyTransform(
        new THREE.CapsuleGeometry(r * 0.9, props.forearmLen - r * 1.4, 3, 7),
        [0, -props.forearmLen * 0.45, 0],
      ),
      color: oc,
    });
    // Neat sleeve cuff
    forearmParts.push({
      geo: applyTransform(
        new THREE.CylinderGeometry(r * 0.96, r * 0.94, 0.032, 7),
        [0, -props.forearmLen + 0.042, 0],
      ),
      color: ocDark,
    });
  }

  // Rounded maquette hand (mitten-sculpted palm + subtle thumb profile)
  forearmParts.push({
    geo: applyTransform(
      new THREE.SphereGeometry(isFemale ? 0.04 : 0.044, 7, 5),
      [0, -props.forearmLen - 0.015, 0.008],
      [0, 0, 0],
      [0.78, 1.16, 0.92],
    ),
    color: skin,
  });

  return {
    upper: mergeColoredParts(upperParts),
    forearm: mergeColoredParts(forearmParts),
  };
}

function buildLegGeometries(
  appearance: ResolvedAvatarAppearance,
  props: AvatarProportions,
): { thigh: THREE.BufferGeometry; shin: THREE.BufferGeometry } {
  const isFemale = appearance.base === "female";
  const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
  const r = isFemale ? 0.056 : 0.064;

  const isBareShin =
    appearance.outfitId === "f-midi-dress" || appearance.outfitId === "f-knit-skirt";
  const isAbaya = appearance.outfitId === "f-abaya-modern";

  const thighColor = isBareShin
    ? shadeColorHex(appearance.skinTone, 0.94)
    : isAbaya
      ? shadeColorHex(appearance.outfitColor, 0.85)
      : neutrals.trousers;

  const shinColor = isBareShin
    ? appearance.skinTone
    : isAbaya
      ? shadeColorHex(appearance.outfitColor, 0.82)
      : neutrals.trousers;

  // Thigh: origin at hip, extends to -thighLen
  const thighParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CapsuleGeometry(r, props.thighLen - r * 1.4, 3, 7),
        [0, -props.thighLen * 0.5, 0],
      ),
      color: thighColor,
    },
  ];

  // Shin + rounded gallery shoe: origin at knee, extends to -shinLen (sole at -shinLen)
  const shinParts: ColoredPart[] = [
    {
      geo: applyTransform(
        new THREE.CapsuleGeometry(r * 0.82, props.shinLen - 0.12, 3, 7),
        [0, -props.shinLen * 0.43, 0],
      ),
      color: shinColor,
    },
    // Rounded matte shoe
    {
      geo: applyTransform(
        makeRoundedBox(isFemale ? 0.095 : 0.108, 0.072, isFemale ? 0.195 : 0.215),
        [0, -props.shinLen + 0.036, 0.038],
      ),
      color: neutrals.shoes,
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
    // Refresh LRU order
    avatarCache.delete(key);
    avatarCache.set(key, hit);
    return hit;
  }

  const props = getAvatarProportions(appearance.base);
  const { hips, chest } = buildTorsoAndHipsGeometries(appearance);
  const head = buildHeadGeometry(appearance);
  const arm = buildArmGeometries(appearance, props);
  const leg = buildLegGeometries(appearance, props);

  // Left and right limbs share the exact same BufferGeometry (zero duplicate GPU buffers!)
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
    // 11 bone meshes + 1 soft radial blob shadow = 12 draw calls max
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

// --- Shared Matte Material & Radial Blob Shadow Texture ---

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
      roughness: 0.84,
      metalness: 0.03,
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
      const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
      grad.addColorStop(0, "rgba(29, 27, 25, 0.34)");
      grad.addColorStop(0.55, "rgba(29, 27, 25, 0.14)");
      grad.addColorStop(1, "rgba(29, 27, 25, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      sharedBlobShadowTex = new THREE.CanvasTexture(canvas);
      sharedBlobShadowTex.colorSpace = THREE.SRGBColorSpace;
      sharedBlobShadowTex.needsUpdate = true;
    }
  }

  sharedBlobShadowMat = new THREE.MeshBasicMaterial({
    color: "#1D1B19",
    map: sharedBlobShadowTex ?? null,
    transparent: true,
    opacity: sharedBlobShadowTex ? 1 : 0.24,
    depthWrite: false,
  });
  return sharedBlobShadowMat;
}
