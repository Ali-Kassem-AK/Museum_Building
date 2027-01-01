import type { MuseumCollider } from "@our-museum/shared";

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface CapsuleResolveResult {
  x: number;
  z: number;
  collided: boolean;
  hitIds: string[];
}

export interface SpringArmResolveResult {
  x: number;
  y: number;
  z: number;
  distance: number;
  obstructed: boolean;
  hitId: string | null;
}

export interface CapsuleResolveInPlaceOut {
  x: number;
  z: number;
  collided: boolean;
  hitIds: string[];
}

export interface SpringArmResolveInPlaceOut {
  x: number;
  y: number;
  z: number;
  distance: number;
  obstructed: boolean;
  hitId: string | null;
}

const DEG_TO_RAD = Math.PI / 180;
const EPSILON = 1e-6;
const PUSH_SKIN = 1e-4;

// Reusable module-level scratch structs for zero-allocation per-frame collision checks
const SCRATCH_LOCAL = { lx: 0, ly: 0, lz: 0, cos: 1, sin: 0 };
const SCRATCH_PUSH_2D = { x: 0, z: 0, hit: false };
const SCRATCH_PUSH_3D = { x: 0, y: 0, z: 0, hit: false };
const SCRATCH_PROBES: ReadonlyArray<{ ox: number; oy: number; oz: number; pad: number }> = [
  { ox: 0, oy: 0, oz: 0, pad: 0 },
  { ox: 0, oy: 0, oz: 0, pad: 0 },
  { ox: 0, oy: 0, oz: 0, pad: 0 },
  { ox: 0, oy: 0, oz: 0, pad: 0 },
  { ox: 0, oy: 0, oz: 0, pad: 0 },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function worldToBoxLocalInPlace(
  px: number,
  py: number,
  pz: number,
  c: MuseumCollider,
): typeof SCRATCH_LOCAL {
  const rad = c.rotationY * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - c.center[0];
  const dy = py - c.center[1];
  const dz = pz - c.center[2];
  SCRATCH_LOCAL.lx = dx * cos - dz * sin;
  SCRATCH_LOCAL.ly = dy;
  SCRATCH_LOCAL.lz = dx * sin + dz * cos;
  SCRATCH_LOCAL.cos = cos;
  SCRATCH_LOCAL.sin = sin;
  return SCRATCH_LOCAL;
}

function pushCapsuleOutOfBoxInPlace(
  x: number,
  z: number,
  capsuleRadius: number,
  capsuleBottomY: number,
  capsuleTopY: number,
  c: MuseumCollider,
): typeof SCRATCH_PUSH_2D {
  const hy = c.size[1] * 0.5;
  const boxBottomY = c.center[1] - hy;
  const boxTopY = c.center[1] + hy;
  if (capsuleTopY <= boxBottomY + EPSILON || capsuleBottomY >= boxTopY - EPSILON) {
    SCRATCH_PUSH_2D.x = x;
    SCRATCH_PUSH_2D.z = z;
    SCRATCH_PUSH_2D.hit = false;
    return SCRATCH_PUSH_2D;
  }

  const hx = c.size[0] * 0.5;
  const hz = c.size[2] * 0.5;
  const loc = worldToBoxLocalInPlace(x, capsuleBottomY, z, c);
  const lx = loc.lx;
  const lz = loc.lz;
  const cos = loc.cos;
  const sin = loc.sin;

  const clampedX = clamp(lx, -hx, hx);
  const clampedZ = clamp(lz, -hz, hz);
  const diffX = lx - clampedX;
  const diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= capsuleRadius * capsuleRadius) {
    SCRATCH_PUSH_2D.x = x;
    SCRATCH_PUSH_2D.z = z;
    SCRATCH_PUSH_2D.hit = false;
    return SCRATCH_PUSH_2D;
  }

  let pushLx = 0;
  let pushLz = 0;
  if (distSq > EPSILON * EPSILON) {
    const dist = Math.sqrt(distSq);
    const overlap = capsuleRadius - dist + PUSH_SKIN;
    pushLx = (diffX / dist) * overlap;
    pushLz = (diffZ / dist) * overlap;
  } else {
    const penX = hx - Math.abs(lx);
    const penZ = hz - Math.abs(lz);
    if (penX <= penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * (penX + capsuleRadius + PUSH_SKIN);
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * (penZ + capsuleRadius + PUSH_SKIN);
    }
  }

  SCRATCH_PUSH_2D.x = x + (pushLx * cos + pushLz * sin);
  SCRATCH_PUSH_2D.z = z + (-pushLx * sin + pushLz * cos);
  SCRATCH_PUSH_2D.hit = true;
  return SCRATCH_PUSH_2D;
}

/**
 * Zero-allocation per-frame capsule-vs-OBB movement resolver (reuses `out` & `out.hitIds`).
 */
export function resolveCapsuleMovementInPlace(
  out: CapsuleResolveInPlaceOut,
  currentX: number,
  currentZ: number,
  desiredX: number,
  desiredZ: number,
  capsuleRadius: number,
  capsuleHeight: number,
  colliders: readonly MuseumCollider[],
  capsuleBottomY = 0,
): CapsuleResolveInPlaceOut {
  const totalDx = desiredX - currentX;
  const totalDz = desiredZ - currentZ;
  const totalDist = Math.hypot(totalDx, totalDz);

  const maxStep = Math.max(0.05, capsuleRadius * 0.45);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = totalDx / steps;
  const stepDz = totalDz / steps;

  let x = currentX;
  let z = currentZ;
  let collided = false;
  out.hitIds.length = 0;
  const capsuleTopY = capsuleBottomY + capsuleHeight;

  for (let s = 0; s < steps; s += 1) {
    x += stepDx;
    z += stepDz;

    for (let iter = 0; iter < 6; iter += 1) {
      let anyHit = false;
      for (let ci = 0; ci < colliders.length; ci += 1) {
        const c = colliders[ci]!;
        const res = pushCapsuleOutOfBoxInPlace(x, z, capsuleRadius, capsuleBottomY, capsuleTopY, c);
        if (res.hit) {
          x = res.x;
          z = res.z;
          collided = true;
          anyHit = true;
          if (out.hitIds.indexOf(c.id) === -1) {
            out.hitIds.push(c.id);
          }
        }
      }
      if (!anyHit) break;
    }
  }

  out.x = x;
  out.z = z;
  out.collided = collided;
  return out;
}

/**
 * Checks whether a point `(x, z)` violates any simple wall collider (for server-correction validation).
 */
export function isCapsulePenetratingColliders(
  x: number,
  z: number,
  capsuleRadius: number,
  capsuleHeight: number,
  colliders: readonly MuseumCollider[],
  capsuleBottomY = 0,
): boolean {
  const topY = capsuleBottomY + capsuleHeight;
  for (let i = 0; i < colliders.length; i += 1) {
    if (pushCapsuleOutOfBoxInPlace(x, z, capsuleRadius * 0.9, capsuleBottomY, topY, colliders[i]!).hit) {
      return true;
    }
  }
  return false;
}

function intersectSegmentExpandedBoxFast(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: MuseumCollider,
  expandRadius: number,
): number | null {
  const loc = worldToBoxLocalInPlace(ox, oy, oz, c);
  const cos = loc.cos;
  const sin = loc.sin;

  const ldx = dx * cos - dz * sin;
  const ldy = dy;
  const ldz = dx * sin + dz * cos;

  const hx = c.size[0] * 0.5 + expandRadius;
  const hy = c.size[1] * 0.5 + expandRadius;
  const hz = c.size[2] * 0.5 + expandRadius;

  let tMin = 0;
  let tMax = 1;

  // X slab
  if (Math.abs(ldx) < EPSILON) {
    if (loc.lx < -hx || loc.lx > hx) return null;
  } else {
    const inv = 1 / ldx;
    let t1 = (-hx - loc.lx) * inv;
    let t2 = (hx - loc.lx) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  // Y slab
  if (Math.abs(ldy) < EPSILON) {
    if (loc.ly < -hy || loc.ly > hy) return null;
  } else {
    const inv = 1 / ldy;
    let t1 = (-hy - loc.ly) * inv;
    let t2 = (hy - loc.ly) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  // Z slab
  if (Math.abs(ldz) < EPSILON) {
    if (loc.lz < -hz || loc.lz > hz) return null;
  } else {
    const inv = 1 / ldz;
    let t1 = (-hz - loc.lz) * inv;
    let t2 = (hz - loc.lz) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMax < 0 || tMin > 1) return null;
  return clamp(tMin, 0, 1);
}

function pushSphereOutOfBoxInPlace(
  px: number,
  py: number,
  pz: number,
  radius: number,
  c: MuseumCollider,
): typeof SCRATCH_PUSH_3D {
  const hx = c.size[0] * 0.5;
  const hy = c.size[1] * 0.5;
  const hz = c.size[2] * 0.5;
  const loc = worldToBoxLocalInPlace(px, py, pz, c);
  const lx = loc.lx;
  const ly = loc.ly;
  const lz = loc.lz;
  const cos = loc.cos;
  const sin = loc.sin;

  const cx = clamp(lx, -hx, hx);
  const cy = clamp(ly, -hy, hy);
  const cz = clamp(lz, -hz, hz);

  const diffX = lx - cx;
  const diffY = ly - cy;
  const diffZ = lz - cz;
  const distSq = diffX * diffX + diffY * diffY + diffZ * diffZ;

  if (distSq >= radius * radius) {
    SCRATCH_PUSH_3D.x = px;
    SCRATCH_PUSH_3D.y = py;
    SCRATCH_PUSH_3D.z = pz;
    SCRATCH_PUSH_3D.hit = false;
    return SCRATCH_PUSH_3D;
  }

  let pushLx = 0;
  let pushLy = 0;
  let pushLz = 0;
  if (distSq > EPSILON * EPSILON) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist + PUSH_SKIN;
    pushLx = (diffX / dist) * overlap;
    pushLy = (diffY / dist) * overlap;
    pushLz = (diffZ / dist) * overlap;
  } else {
    const penX = hx - Math.abs(lx);
    const penY = hy - Math.abs(ly);
    const penZ = hz - Math.abs(lz);
    if (penX <= penY && penX <= penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * (penX + radius + PUSH_SKIN);
    } else if (penY <= penX && penY <= penZ) {
      pushLy = (ly >= 0 ? 1 : -1) * (penY + radius + PUSH_SKIN);
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * (penZ + radius + PUSH_SKIN);
    }
  }

  SCRATCH_PUSH_3D.x = px + (pushLx * cos + pushLz * sin);
  SCRATCH_PUSH_3D.y = py + pushLy;
  SCRATCH_PUSH_3D.z = pz + (-pushLx * sin + pushLz * cos);
  SCRATCH_PUSH_3D.hit = true;
  return SCRATCH_PUSH_3D;
}

/**
 * Zero-allocation volume-aware third-person spring-arm camera collision resolver.
 */
export function resolveSpringArmCameraInPlace(
  out: SpringArmResolveInPlaceOut,
  pivotX: number,
  pivotY: number,
  pivotZ: number,
  desiredX: number,
  desiredY: number,
  desiredZ: number,
  cameraRadius: number,
  colliders: readonly MuseumCollider[],
  minCameraY = 0.35,
): SpringArmResolveInPlaceOut {
  const segX = desiredX - pivotX;
  const segY = desiredY - pivotY;
  const segZ = desiredZ - pivotZ;
  const fullDist = Math.hypot(segX, segY, segZ);

  if (fullDist < EPSILON) {
    out.x = pivotX;
    out.y = Math.max(minCameraY, pivotY);
    out.z = pivotZ;
    out.distance = 0;
    out.obstructed = false;
    out.hitId = null;
    return out;
  }

  const dirX = segX / fullDist;
  const dirY = segY / fullDist;
  const dirZ = segZ / fullDist;

  let refUpX = 0;
  let refUpY = 1;
  let refUpZ = 0;
  if (Math.abs(dirY) > 0.96) {
    refUpX = 0;
    refUpY = 0;
    refUpZ = 1;
  }

  let rightX = dirY * refUpZ - dirZ * refUpY;
  let rightY = dirZ * refUpX - dirX * refUpZ;
  let rightZ = dirX * refUpY - dirY * refUpX;
  const rightLen = Math.hypot(rightX, rightY, rightZ) || 1;
  rightX /= rightLen;
  rightY /= rightLen;
  rightZ /= rightLen;

  const upX = rightY * dirZ - rightZ * dirY;
  const upY = rightZ * dirX - rightX * dirZ;
  const upZ = rightX * dirY - rightY * dirX;

  const wW = cameraRadius * 0.65;
  const wH = cameraRadius * 0.48;
  const whiskerPad = cameraRadius * 0.45;

  const p0 = SCRATCH_PROBES[0] as { ox: number; oy: number; oz: number; pad: number };
  p0.ox = pivotX; p0.oy = pivotY; p0.oz = pivotZ; p0.pad = cameraRadius;
  const p1 = SCRATCH_PROBES[1] as { ox: number; oy: number; oz: number; pad: number };
  p1.ox = pivotX + rightX * wW + upX * wH; p1.oy = pivotY + rightY * wW + upY * wH; p1.oz = pivotZ + rightZ * wW + upZ * wH; p1.pad = whiskerPad;
  const p2 = SCRATCH_PROBES[2] as { ox: number; oy: number; oz: number; pad: number };
  p2.ox = pivotX - rightX * wW + upX * wH; p2.oy = pivotY - rightY * wW + upY * wH; p2.oz = pivotZ - rightZ * wW + upZ * wH; p2.pad = whiskerPad;
  const p3 = SCRATCH_PROBES[3] as { ox: number; oy: number; oz: number; pad: number };
  p3.ox = pivotX + rightX * wW - upX * wH; p3.oy = pivotY + rightY * wW - upY * wH; p3.oz = pivotZ + rightZ * wW - upZ * wH; p3.pad = whiskerPad;
  const p4 = SCRATCH_PROBES[4] as { ox: number; oy: number; oz: number; pad: number };
  p4.ox = pivotX - rightX * wW - upX * wH; p4.oy = pivotY - rightY * wW - upY * wH; p4.oz = pivotZ - rightZ * wW - upZ * wH; p4.pad = whiskerPad;

  let bestT = 1;
  let hitId: string | null = null;
  let obstructed = false;

  for (let ci = 0; ci < colliders.length; ci += 1) {
    const c = colliders[ci]!;
    for (let pi = 0; pi < 5; pi += 1) {
      const probe = SCRATCH_PROBES[pi]!;
      const hitT = intersectSegmentExpandedBoxFast(
        probe.ox,
        probe.oy,
        probe.oz,
        segX,
        segY,
        segZ,
        c,
        probe.pad,
      );
      if (hitT !== null && hitT < bestT) {
        bestT = hitT;
        hitId = c.id;
        obstructed = true;
      }
    }
  }

  if (desiredY < minCameraY && pivotY > minCameraY && segY < -EPSILON) {
    const floorT = clamp((minCameraY - pivotY) / segY, 0, 1);
    if (floorT < bestT) {
      bestT = floorT;
      obstructed = true;
      hitId = "floor";
    }
  }

  let camX = pivotX + segX * bestT;
  let camY = Math.max(minCameraY, pivotY + segY * bestT);
  let camZ = pivotZ + segZ * bestT;

  for (let iter = 0; iter < 4; iter += 1) {
    let anyPush = false;
    for (let ci = 0; ci < colliders.length; ci += 1) {
      const c = colliders[ci]!;
      const pushed = pushSphereOutOfBoxInPlace(camX, camY, camZ, cameraRadius, c);
      if (pushed.hit) {
        camX = pushed.x;
        camY = Math.max(minCameraY, pushed.y);
        camZ = pushed.z;
        obstructed = true;
        anyPush = true;
        if (!hitId) hitId = c.id;
      }
    }
    if (!anyPush) break;
  }

  out.x = camX;
  out.y = camY;
  out.z = camZ;
  out.distance = Math.hypot(camX - pivotX, camY - pivotY, camZ - pivotZ);
  out.obstructed = obstructed;
  out.hitId = hitId;
  return out;
}

/**
 * Transforms a world-space point into a collider's local space (inverse Y-rotation around center).
 * Matches Three.js right-handed rotationY convention (degrees in ColliderSchema).
 */
function worldToBoxLocal(
  px: number,
  py: number,
  pz: number,
  c: MuseumCollider,
): { lx: number; ly: number; lz: number; cos: number; sin: number } {
  const rad = c.rotationY * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - c.center[0];
  const dy = py - c.center[1];
  const dz = pz - c.center[2];
  return {
    lx: dx * cos - dz * sin,
    ly: dy,
    lz: dx * sin + dz * cos,
    cos,
    sin,
  };
}

/**
 * Transforms a local-space direction/offset vector back into world space.
 */
function boxLocalVecToWorld(
  vx: number,
  vy: number,
  vz: number,
  cos: number,
  sin: number,
): { wx: number; wy: number; wz: number } {
  return {
    wx: vx * cos + vz * sin,
    wy: vy,
    wz: -vx * sin + vz * cos,
  };
}

/**
 * Single pass of 2D/3D capsule-vs-OBB penetration resolution.
 * Handles axis-aligned walls, rotated walls, corners, and doorway jambs accurately.
 */
function pushCapsuleOutOfBox(
  x: number,
  z: number,
  capsuleRadius: number,
  capsuleBottomY: number,
  capsuleTopY: number,
  c: MuseumCollider,
): { x: number; z: number; hit: boolean } {
  const hy = c.size[1] * 0.5;
  const boxBottomY = c.center[1] - hy;
  const boxTopY = c.center[1] + hy;
  if (capsuleTopY <= boxBottomY + EPSILON || capsuleBottomY >= boxTopY - EPSILON) {
    return { x, z, hit: false };
  }

  const hx = c.size[0] * 0.5;
  const hz = c.size[2] * 0.5;
  const { lx, lz, cos, sin } = worldToBoxLocal(x, capsuleBottomY, z, c);

  const clampedX = clamp(lx, -hx, hx);
  const clampedZ = clamp(lz, -hz, hz);
  const diffX = lx - clampedX;
  const diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= capsuleRadius * capsuleRadius) {
    return { x, z, hit: false };
  }

  let pushLx = 0;
  let pushLz = 0;

  if (distSq > EPSILON * EPSILON) {
    // Capsule center is outside box: push out along exact closest-point normal (smooth around corners)
    const dist = Math.sqrt(distSq);
    const overlap = capsuleRadius - dist + PUSH_SKIN;
    pushLx = (diffX / dist) * overlap;
    pushLz = (diffZ / dist) * overlap;
  } else {
    // Capsule center is inside box: push out along shallowest axis
    const penX = hx - Math.abs(lx);
    const penZ = hz - Math.abs(lz);
    if (penX <= penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * (penX + capsuleRadius + PUSH_SKIN);
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * (penZ + capsuleRadius + PUSH_SKIN);
    }
  }

  const worldPush = boxLocalVecToWorld(pushLx, 0, pushLz, cos, sin);
  return {
    x: x + worldPush.wx,
    z: z + worldPush.wz,
    hit: true,
  };
}

/**
 * Resolves horizontal capsule movement against rotated and axis-aligned OBB colliders.
 * Uses substepping to prevent tunneling and multi-pass iteration for smooth corner/wall sliding.
 */
export function resolveCapsuleMovement(
  currentX: number,
  currentZ: number,
  desiredX: number,
  desiredZ: number,
  capsuleRadius: number,
  capsuleHeight: number,
  colliders: readonly MuseumCollider[],
  capsuleBottomY = 0,
): CapsuleResolveResult {
  const totalDx = desiredX - currentX;
  const totalDz = desiredZ - currentZ;
  const totalDist = Math.hypot(totalDx, totalDz);

  const maxStep = Math.max(0.05, capsuleRadius * 0.45);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = totalDx / steps;
  const stepDz = totalDz / steps;

  let x = currentX;
  let z = currentZ;
  let collided = false;
  const hitSet = new Set<string>();
  const capsuleTopY = capsuleBottomY + capsuleHeight;

  for (let s = 0; s < steps; s += 1) {
    x += stepDx;
    z += stepDz;

    // 6 solver passes cleanly converge at sharp corners, angled walls, and narrow doorways
    for (let iter = 0; iter < 6; iter += 1) {
      let anyHit = false;
      for (const c of colliders) {
        const res = pushCapsuleOutOfBox(x, z, capsuleRadius, capsuleBottomY, capsuleTopY, c);
        if (res.hit) {
          x = res.x;
          z = res.z;
          collided = true;
          anyHit = true;
          hitSet.add(c.id);
        }
      }
      if (!anyHit) break;
    }
  }

  return {
    x,
    z,
    collided,
    hitIds: Array.from(hitSet),
  };
}

/**
 * Exact 3D ray-vs-Minkowski-expanded-OBB slab intersection.
 * Returns parametric hit fraction t in [0, 1] along segment [origin -> origin + dir * maxDist], or null.
 */
function intersectSegmentExpandedBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: MuseumCollider,
  expandRadius: number,
): number | null {
  const originLocal = worldToBoxLocal(ox, oy, oz, c);
  const { cos, sin } = originLocal;

  // Transform segment delta into box-local coordinates
  const ldx = dx * cos - dz * sin;
  const ldy = dy;
  const ldz = dx * sin + dz * cos;

  const hx = c.size[0] * 0.5 + expandRadius;
  const hy = c.size[1] * 0.5 + expandRadius;
  const hz = c.size[2] * 0.5 + expandRadius;

  let tMin = 0;
  let tMax = 1;

  const axes: Array<[number, number, number]> = [
    [originLocal.lx, ldx, hx],
    [originLocal.ly, ldy, hy],
    [originLocal.lz, ldz, hz],
  ];

  for (const [o, d, h] of axes) {
    if (Math.abs(d) < EPSILON) {
      if (o < -h || o > h) return null;
    } else {
      const invD = 1 / d;
      let t1 = (-h - o) * invD;
      let t2 = (h - o) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }

  if (tMax < 0 || tMin > 1) return null;
  return clamp(tMin, 0, 1);
}

/**
 * 3D sphere-vs-OBB push-out pass so the camera sphere is guaranteed outside all colliders.
 */
function pushSphereOutOfBox(
  px: number,
  py: number,
  pz: number,
  radius: number,
  c: MuseumCollider,
): { x: number; y: number; z: number; hit: boolean } {
  const hx = c.size[0] * 0.5;
  const hy = c.size[1] * 0.5;
  const hz = c.size[2] * 0.5;
  const { lx, ly, lz, cos, sin } = worldToBoxLocal(px, py, pz, c);

  const cx = clamp(lx, -hx, hx);
  const cy = clamp(ly, -hy, hy);
  const cz = clamp(lz, -hz, hz);

  const diffX = lx - cx;
  const diffY = ly - cy;
  const diffZ = lz - cz;
  const distSq = diffX * diffX + diffY * diffY + diffZ * diffZ;

  if (distSq >= radius * radius) {
    return { x: px, y: py, z: pz, hit: false };
  }

  let pushLx = 0;
  let pushLy = 0;
  let pushLz = 0;

  if (distSq > EPSILON * EPSILON) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist + PUSH_SKIN;
    pushLx = (diffX / dist) * overlap;
    pushLy = (diffY / dist) * overlap;
    pushLz = (diffZ / dist) * overlap;
  } else {
    const penX = hx - Math.abs(lx);
    const penY = hy - Math.abs(ly);
    const penZ = hz - Math.abs(lz);
    if (penX <= penY && penX <= penZ) {
      pushLx = (lx >= 0 ? 1 : -1) * (penX + radius + PUSH_SKIN);
    } else if (penY <= penX && penY <= penZ) {
      pushLy = (ly >= 0 ? 1 : -1) * (penY + radius + PUSH_SKIN);
    } else {
      pushLz = (lz >= 0 ? 1 : -1) * (penZ + radius + PUSH_SKIN);
    }
  }

  const worldPush = boxLocalVecToWorld(pushLx, pushLy, pushLz, cos, sin);
  return {
    x: px + worldPush.wx,
    y: py + worldPush.wy,
    z: pz + worldPush.wz,
    hit: true,
  };
}

/**
 * Volume-aware third-person spring-arm camera collision resolver.
 * Uses a Minkowski-expanded swept-sphere cast PLUS 4 near-plane frustum whisker probes
 * PLUS a final 3D sphere-vs-OBB push-out and floor clamp so the camera near plane
 * never clips into walls, rotated partitions, corners, doorway lintels, or ceilings.
 */
export function resolveSpringArmCamera(
  pivot: Vec3Tuple,
  desiredPos: Vec3Tuple,
  cameraRadius: number,
  colliders: readonly MuseumCollider[],
  minCameraY = 0.35,
): SpringArmResolveResult {
  const segX = desiredPos.x - pivot.x;
  const segY = desiredPos.y - pivot.y;
  const segZ = desiredPos.z - pivot.z;
  const fullDist = Math.hypot(segX, segY, segZ);

  if (fullDist < EPSILON) {
    return {
      x: pivot.x,
      y: Math.max(minCameraY, pivot.y),
      z: pivot.z,
      distance: 0,
      obstructed: false,
      hitId: null,
    };
  }

  // Orthonormal basis perpendicular to the spring arm for near-plane whisker probes
  const dirX = segX / fullDist;
  const dirY = segY / fullDist;
  const dirZ = segZ / fullDist;

  // Pick world up (0, 1, 0) unless looking nearly straight up/down
  let refUpX = 0;
  let refUpY = 1;
  let refUpZ = 0;
  if (Math.abs(dirY) > 0.96) {
    refUpX = 0;
    refUpY = 0;
    refUpZ = 1;
  }

  // right = normalize(cross(dir, refUp))
  let rightX = dirY * refUpZ - dirZ * refUpY;
  let rightY = dirZ * refUpX - dirX * refUpZ;
  let rightZ = dirX * refUpY - dirY * refUpX;
  const rightLen = Math.hypot(rightX, rightY, rightZ) || 1;
  rightX /= rightLen;
  rightY /= rightLen;
  rightZ /= rightLen;

  // up = cross(right, dir)
  const upX = rightY * dirZ - rightZ * dirY;
  const upY = rightZ * dirX - rightX * dirZ;
  const upZ = rightX * dirY - rightY * dirX;

  const whiskerHalfW = cameraRadius * 0.65;
  const whiskerHalfH = cameraRadius * 0.48;

  // Probe bundle: centerline swept-sphere (full radius) + 4 near-plane frustum corners (padded radius)
  const probes: Array<{ ox: number; oy: number; oz: number; pad: number }> = [
    { ox: pivot.x, oy: pivot.y, oz: pivot.z, pad: cameraRadius },
    {
      ox: pivot.x + rightX * whiskerHalfW + upX * whiskerHalfH,
      oy: pivot.y + rightY * whiskerHalfW + upY * whiskerHalfH,
      oz: pivot.z + rightZ * whiskerHalfW + upZ * whiskerHalfH,
      pad: cameraRadius * 0.45,
    },
    {
      ox: pivot.x - rightX * whiskerHalfW + upX * whiskerHalfH,
      oy: pivot.y - rightY * whiskerHalfW + upY * whiskerHalfH,
      oz: pivot.z - rightZ * whiskerHalfW + upZ * whiskerHalfH,
      pad: cameraRadius * 0.45,
    },
    {
      ox: pivot.x + rightX * whiskerHalfW - upX * whiskerHalfH,
      oy: pivot.y + rightY * whiskerHalfW - upY * whiskerHalfH,
      oz: pivot.z + rightZ * whiskerHalfW - upZ * whiskerHalfH,
      pad: cameraRadius * 0.45,
    },
    {
      ox: pivot.x - rightX * whiskerHalfW - upX * whiskerHalfH,
      oy: pivot.y - rightY * whiskerHalfW - upY * whiskerHalfH,
      oz: pivot.z - rightZ * whiskerHalfW - upZ * whiskerHalfH,
      pad: cameraRadius * 0.45,
    },
  ];

  let bestT = 1;
  let hitId: string | null = null;
  let obstructed = false;

  for (const c of colliders) {
    for (const probe of probes) {
      const hitT = intersectSegmentExpandedBox(
        probe.ox,
        probe.oy,
        probe.oz,
        segX,
        segY,
        segZ,
        c,
        probe.pad,
      );
      if (hitT !== null && hitT < bestT) {
        bestT = hitT;
        hitId = c.id;
        obstructed = true;
      }
    }
  }

  // Also check floor plane along the spring arm
  if (desiredPos.y < minCameraY && pivot.y > minCameraY && segY < -EPSILON) {
    const floorT = clamp((minCameraY - pivot.y) / segY, 0, 1);
    if (floorT < bestT) {
      bestT = floorT;
      obstructed = true;
      hitId = "floor";
    }
  }

  let camX = pivot.x + segX * bestT;
  let camY = Math.max(minCameraY, pivot.y + segY * bestT);
  let camZ = pivot.z + segZ * bestT;

  // Final 3D sphere-vs-OBB push-out pass to guarantee zero penetration even in acute corners
  for (let iter = 0; iter < 4; iter += 1) {
    let anyPush = false;
    for (const c of colliders) {
      const pushed = pushSphereOutOfBox(camX, camY, camZ, cameraRadius, c);
      if (pushed.hit) {
        camX = pushed.x;
        camY = Math.max(minCameraY, pushed.y);
        camZ = pushed.z;
        obstructed = true;
        anyPush = true;
        if (!hitId) hitId = c.id;
      }
    }
    if (!anyPush) break;
  }

  const resolvedDist = Math.hypot(camX - pivot.x, camY - pivot.y, camZ - pivot.z);
  return {
    x: camX,
    y: camY,
    z: camZ,
    distance: resolvedDist,
    obstructed,
    hitId,
  };
}
