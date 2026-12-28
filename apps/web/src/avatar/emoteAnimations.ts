import * as THREE from "three";
import {
  MUSEUM_EMOTE_DURATIONS_MS,
  type MuseumEmoteId,
  type MuseumLayout,
} from "@our-museum/shared";
import type { AvatarBoneRefs } from "./AvatarFigure.js";
import type { AvatarProportions } from "./avatarGeometry.js";
import type { BenchSeatSpec } from "../themes/kit/props.js";

type LayoutWall = MuseumLayout["walls"][number];
type LayoutDoor = MuseumLayout["doors"][number];

/**
 * Phase 9 — Synchronized Avatar Emote Animations, Hold Hands Arm-Reach Pose & LOS Helpers (Section 8).
 *
 * Pure, deterministic, zero-allocation per-frame evaluation driven from `(emoteId, startedAtMs, nowMs)`
 * so local and remote clients always see the exact same animation phase.
 */

export const EMOTE_BLEND_SEC = 0.2;
export const SIT_STANDUP_SEC = 0.35;
export const SIT_BENCH_DETECT_RADIUS_M = 0.6;
export const DANCE_BPM = 100;
export const DANCE_BEAT_SEC = 60 / DANCE_BPM; // 0.6 s per beat

export interface BaseLocomotionPose {
  torsoBobY: number;
  torsoLeanX: number;
  headTiltZ: number;
  leftArmRotX: number;
  rightArmRotX: number;
  leftLegRotX: number;
  rightLegRotX: number;
  leftKneeRotX?: number;
  rightKneeRotX?: number;
  chestBreathY?: number;
  hipYawY?: number;
  hipSwayX?: number;
}

export interface EmoteBoneOverlay {
  weight: number;
  hipsOffsetX: number;
  hipsOffsetY: number;
  spineRotX: number;
  spineRotZ: number;
  chestRotX: number;
  chestRotZ: number;
  headRotX: number;
  headRotZ: number;
  upperArmLX: number;
  upperArmLZ: number;
  forearmLX: number;
  forearmLZ: number;
  upperArmRX: number;
  upperArmRZ: number;
  forearmRX: number;
  forearmRZ: number;
  thighLX: number;
  thighLY: number;
  thighLZ: number;
  shinLX: number;
  shinLZ: number;
  thighRX: number;
  thighRY: number;
  thighRZ: number;
  shinRX: number;
  shinRZ: number;
  /** 0..1 progress for the 3 instanced #8E2F2F rising 3D heart meshes (0 = hidden). */
  heartEffectProgress: number;
}

export function createEmoteBoneOverlay(): EmoteBoneOverlay {
  return {
    weight: 0,
    hipsOffsetX: 0,
    hipsOffsetY: 0,
    spineRotX: 0,
    spineRotZ: 0,
    chestRotX: 0,
    chestRotZ: 0,
    headRotX: 0,
    headRotZ: 0,
    upperArmLX: 0,
    upperArmLZ: 0,
    forearmLX: 0,
    forearmLZ: 0,
    upperArmRX: 0,
    upperArmRZ: 0,
    forearmRX: 0,
    forearmRZ: 0,
    thighLX: 0,
    thighLY: 0,
    thighLZ: 0,
    shinLX: 0,
    shinLZ: 0,
    thighRX: 0,
    thighRY: 0,
    thighRZ: 0,
    shinRX: 0,
    shinRZ: 0,
    heartEffectProgress: 0,
  };
}

export function resetEmoteBoneOverlay(out: EmoteBoneOverlay): void {
  out.weight = 0;
  out.hipsOffsetX = 0;
  out.hipsOffsetY = 0;
  out.spineRotX = 0;
  out.spineRotZ = 0;
  out.chestRotX = 0;
  out.chestRotZ = 0;
  out.headRotX = 0;
  out.headRotZ = 0;
  out.upperArmLX = 0;
  out.upperArmLZ = 0;
  out.forearmLX = 0;
  out.forearmLZ = 0;
  out.upperArmRX = 0;
  out.upperArmRZ = 0;
  out.forearmRX = 0;
  out.forearmRZ = 0;
  out.thighLX = 0;
  out.thighLY = 0;
  out.thighLZ = 0;
  out.shinLX = 0;
  out.shinLZ = 0;
  out.thighRX = 0;
  out.thighRY = 0;
  out.thighRZ = 0;
  out.shinRX = 0;
  out.shinRZ = 0;
  out.heartEffectProgress = 0;
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

const DEG = Math.PI / 180;

/**
 * Evaluates a synchronized body emote at `(emoteId, elapsedSec)` into `out` with zero allocations.
 *
 * @param emoteId Active emote id, or null
 * @param elapsedSec Seconds elapsed since synchronized `startedAt`
 * @param standUpProgress 0 while sitting/active, 0..1 while standing up from sit (350 ms) or blending out
 * @param isOnBench True when sitting within 0.6 m of a bench (knees 90° vs floor cross-legged)
 * @param out Reusable output struct
 */
export function evaluateEmotePose(
  emoteId: MuseumEmoteId | null,
  elapsedSec: number,
  standUpProgress: number,
  isOnBench: boolean,
  out: EmoteBoneOverlay,
): boolean {
  resetEmoteBoneOverlay(out);
  if (!emoteId || elapsedSec < 0) return false;

  const durationMs = MUSEUM_EMOTE_DURATIONS_MS[emoteId];
  const durationSec = durationMs > 0 ? durationMs / 1000 : Infinity;
  if (durationSec !== Infinity && elapsedSec >= durationSec) {
    return false;
  }

  // Eased 200 ms blend-in and 200 ms blend-out (or 350 ms stand-up progress)
  const blendIn = smoothstep01(elapsedSec / EMOTE_BLEND_SEC);
  let blendOut = 1;
  if (durationSec !== Infinity) {
    const remaining = durationSec - elapsedSec;
    if (remaining < EMOTE_BLEND_SEC) {
      blendOut = smoothstep01(remaining / EMOTE_BLEND_SEC);
    }
  }
  if (standUpProgress > 0) {
    blendOut *= 1 - smoothstep01(standUpProgress);
  }
  const weight = blendIn * blendOut;
  if (weight <= 0.001) return false;
  out.weight = weight;

  switch (emoteId) {
    case "wave": {
      // 2.2 s: slight anticipation dip (0..0.18s), right upperArm raises ~140°,
      // forearm swings ±25° three times cleanly, head tilts 6°
      const t = elapsedSec;
      const raiseProgress = smoothstep01((t - 0.06) / 0.28);
      const anticipation = t < 0.14 ? Math.sin((t / 0.14) * Math.PI) * 0.12 : 0;
      const waveWindow = Math.max(0, Math.min(1, (t - 0.28) / 1.56));
      const waveEnvelope = smoothstep01(waveWindow * 5) * smoothstep01((1 - waveWindow) * 5);
      const swing = Math.sin(waveWindow * Math.PI * 6) * (25 * DEG) * waveEnvelope; // 3 full oscillations

      out.upperArmRX = -140 * DEG * raiseProgress + anticipation;
      out.upperArmRZ = 24 * DEG * raiseProgress;
      out.forearmRX = -18 * DEG * raiseProgress;
      out.forearmRZ = swing;
      out.headRotZ = 6 * DEG * raiseProgress;
      out.chestRotZ = -2.5 * DEG * raiseProgress;
      return true;
    }

    case "heart": {
      // 2.4 s: both hands meet at chest forming a heart, chest leans 5°,
      // 3 small #8E2F2F 3D heart meshes rise 0.5 m and fade
      const t = elapsedSec;
      const hold = smoothstep01(t / 0.35) * smoothstep01((2.4 - t) / 0.35);
      const pulse = 1 + Math.sin(t * Math.PI * 2.5) * 0.04;
      out.chestRotX = 5 * DEG * hold;
      out.spineRotX = 2 * DEG * hold;
      out.headRotX = 4 * DEG * hold;
      out.upperArmLX = -74 * DEG * hold * pulse;
      out.upperArmLZ = -30 * DEG * hold;
      out.forearmLX = -68 * DEG * hold;
      out.forearmLZ = 36 * DEG * hold;
      out.upperArmRX = -74 * DEG * hold * pulse;
      out.upperArmRZ = 30 * DEG * hold;
      out.forearmRX = -68 * DEG * hold;
      out.forearmRZ = -36 * DEG * hold;
      out.heartEffectProgress = Math.max(0.001, Math.min(1, t / 2.4));
      return true;
    }

    case "happy": {
      // 1.6 s: two small hops (6 cm = 0.06 m), arms lift to 60°, head lifts
      const t = elapsedSec;
      let hopY = 0;
      let kneeBend = 0;
      // Anticipation crouch before hop 1 (0..0.15s)
      if (t < 0.16) {
        const p = Math.sin((t / 0.16) * Math.PI);
        hopY = -0.022 * p;
        kneeBend = 0.22 * p;
      } else if (t < 0.72) {
        // First 6 cm hop
        const u = (t - 0.16) / 0.56;
        hopY = Math.sin(u * Math.PI) * 0.06;
        kneeBend = (1 - Math.sin(u * Math.PI)) * 0.1;
      } else if (t < 0.88) {
        // Brief bounce absorb between hops
        const p = Math.sin(((t - 0.72) / 0.16) * Math.PI);
        hopY = -0.018 * p;
        kneeBend = 0.18 * p;
      } else if (t < 1.44) {
        // Second 6 cm hop
        const u = (t - 0.88) / 0.56;
        hopY = Math.sin(u * Math.PI) * 0.06;
        kneeBend = (1 - Math.sin(u * Math.PI)) * 0.08;
      }

      const armLift = smoothstep01(t / 0.24) * smoothstep01((1.6 - t) / 0.24);
      out.hipsOffsetY = hopY;
      out.upperArmLX = -60 * DEG * armLift;
      out.upperArmLZ = -26 * DEG * armLift;
      out.forearmLX = -22 * DEG * armLift;
      out.upperArmRX = -60 * DEG * armLift;
      out.upperArmRZ = 26 * DEG * armLift;
      out.forearmRX = -22 * DEG * armLift;
      out.headRotX = -10 * DEG * armLift;
      out.thighLX = -kneeBend;
      out.shinLX = kneeBend * 1.6;
      out.thighRX = -kneeBend;
      out.shinRX = kneeBend * 1.6;
      return true;
    }

    case "dance": {
      // Loop, max 12 s (20 full beats at 100 BPM = 0.6 s/beat):
      // hips sway ±8 cm, weight shifts, arms alternate, head counter-tilts; stops cleanly on beat
      const beatPhase = (elapsedSec / DANCE_BEAT_SEC) * Math.PI; // π per beat => 2π per 2-beat sway
      const sway = Math.sin(beatPhase);
      const bounce = Math.abs(Math.sin(beatPhase)); // peaks every beat
      out.hipsOffsetX = sway * 0.08;
      out.hipsOffsetY = -0.025 + bounce * 0.04;
      out.spineRotZ = -sway * 5 * DEG;
      out.chestRotZ = sway * 4 * DEG;
      out.headRotZ = -sway * 8 * DEG; // counter-tilt
      out.upperArmLX = -52 * DEG + sway * 28 * DEG;
      out.upperArmLZ = -18 * DEG;
      out.forearmLX = -44 * DEG - sway * 16 * DEG;
      out.upperArmRX = -52 * DEG - sway * 28 * DEG;
      out.upperArmRZ = 18 * DEG;
      out.forearmRX = -44 * DEG + sway * 16 * DEG;
      // Weight shift through knees
      const leftLoad = Math.max(0, -sway);
      const rightLoad = Math.max(0, sway);
      out.thighLX = -14 * DEG * leftLoad - 6 * DEG * (1 - bounce);
      out.shinLX = 26 * DEG * leftLoad + 10 * DEG * (1 - bounce);
      out.thighRX = -14 * DEG * rightLoad - 6 * DEG * (1 - bounce);
      out.shinRX = 26 * DEG * rightLoad + 10 * DEG * (1 - bounce);
      return true;
    }

    case "sit": {
      // Until cancelled: hips lower 0.45 m, thighs to 90°, hands rest on knees;
      // bench within 0.6 m -> neat 90° bench sit; else floor cross-legged
      out.hipsOffsetY = -0.45;
      out.spineRotX = 4 * DEG;
      out.upperArmLX = -30 * DEG;
      out.upperArmLZ = -6 * DEG;
      out.forearmLX = -34 * DEG;
      out.upperArmRX = -30 * DEG;
      out.upperArmRZ = 6 * DEG;
      out.forearmRX = -34 * DEG;
      if (isOnBench) {
        out.thighLX = -90 * DEG;
        out.shinLX = 90 * DEG;
        out.thighRX = -90 * DEG;
        out.shinRX = 90 * DEG;
      } else {
        // Cross-legged floor sit
        out.thighLX = -86 * DEG;
        out.thighLY = 32 * DEG;
        out.thighLZ = -18 * DEG;
        out.shinLX = 112 * DEG;
        out.shinLZ = 24 * DEG;
        out.thighRX = -86 * DEG;
        out.thighRY = -32 * DEG;
        out.thighRZ = 18 * DEG;
        out.shinRX = 112 * DEG;
        out.shinRZ = -24 * DEG;
      }
      return true;
    }
  }
}

/**
 * Applies base locomotion + synchronized emote overlay to all 17 bones cleanly with zero allocations.
 */
export function applyAvatarPoseToBones(
  bones: AvatarBoneRefs,
  proportions: AvatarProportions,
  base: BaseLocomotionPose,
  emote: EmoteBoneOverlay,
): void {
  const w = emote.weight;
  const inv = 1 - w;

  // Compute exact locomotion leg & knee angles first so we can ground-lock hips to y = 0.000!
  const baseThighL = base.leftLegRotX;
  const baseThighR = base.rightLegRotX;
  const baseKneeL = base.leftKneeRotX ?? Math.max(0, -baseThighL * 0.52);
  const baseKneeR = base.rightKneeRotX ?? Math.max(0, -baseThighR * 0.52);

  // Forward-kinematics distance from hip pivot down to the lowest planted shoe sole:
  // ensures the stance foot ALWAYS rests solidly on y = 0.000 (zero floating, realistic inverted-pendulum dip!)
  const reachL =
    proportions.thighLen * Math.cos(baseThighL) +
    proportions.shinLen * Math.cos(baseThighL + baseKneeL);
  const reachR =
    proportions.thighLen * Math.cos(baseThighR) +
    proportions.shinLen * Math.cos(baseThighR + baseKneeR);
  const groundedHipY = Math.max(reachL, reachR);

  const hipYaw = base.hipYawY ?? 0;
  const hipSwayX = base.hipSwayX ?? 0;
  const chestBreathY = base.chestBreathY ?? 0;

  if (bones.hips) {
    bones.hips.position.x = hipSwayX * inv + emote.hipsOffsetX * w;
    bones.hips.position.y = groundedHipY * inv + (proportions.hipY + emote.hipsOffsetY) * w;
    bones.hips.rotation.y = hipYaw * inv;
    bones.hips.rotation.z = -hipSwayX * 1.4 * inv;
  }
  if (bones.spine) {
    bones.spine.rotation.x = base.torsoLeanX * 0.6 * inv + emote.spineRotX * w;
    bones.spine.rotation.y = -hipYaw * 0.45 * inv;
    bones.spine.rotation.z = emote.spineRotZ * w;
  }
  if (bones.chest) {
    bones.chest.position.y = proportions.chestOffsetY + chestBreathY * inv;
    bones.chest.rotation.x = base.torsoLeanX * 0.4 * inv + emote.chestRotX * w;
    bones.chest.rotation.y = -hipYaw * 0.75 * inv;
    bones.chest.rotation.z = emote.chestRotZ * w;
  }
  if (bones.head) {
    bones.head.rotation.x = emote.headRotX * w;
    bones.head.rotation.y = hipYaw * 0.2 * inv;
    bones.head.rotation.z = base.headTiltZ * inv + emote.headRotZ * w;
  }

  if (bones.upperArmL) {
    bones.upperArmL.rotation.x = base.leftArmRotX * inv + emote.upperArmLX * w;
    bones.upperArmL.rotation.z = emote.upperArmLZ * w;
  }
  if (bones.forearmL) {
    // Natural forward elbow bend only when swinging forward (arms hang relaxed & straight at idle)
    const baseElbowL = Math.min(0, base.leftArmRotX * 0.42);
    bones.forearmL.rotation.x = baseElbowL * inv + emote.forearmLX * w;
    bones.forearmL.rotation.z = emote.forearmLZ * w;
  }
  if (bones.upperArmR) {
    bones.upperArmR.rotation.x = base.rightArmRotX * inv + emote.upperArmRX * w;
    bones.upperArmR.rotation.z = emote.upperArmRZ * w;
  }
  if (bones.forearmR) {
    const baseElbowR = Math.min(0, base.rightArmRotX * 0.42);
    bones.forearmR.rotation.x = baseElbowR * inv + emote.forearmRX * w;
    bones.forearmR.rotation.z = emote.forearmRZ * w;
  }

  if (bones.thighL) {
    bones.thighL.rotation.x = baseThighL * inv + emote.thighLX * w;
    bones.thighL.rotation.y = emote.thighLY * w;
    bones.thighL.rotation.z = emote.thighLZ * w;
  }
  if (bones.shinL) {
    bones.shinL.rotation.x = baseKneeL * inv + emote.shinLX * w;
    bones.shinL.rotation.z = emote.shinLZ * w;
  }
  if (bones.thighR) {
    bones.thighR.rotation.x = baseThighR * inv + emote.thighRX * w;
    bones.thighR.rotation.y = emote.thighRY * w;
    bones.thighR.rotation.z = emote.thighRZ * w;
  }
  if (bones.shinR) {
    bones.shinR.rotation.x = baseKneeR * inv + emote.shinRX * w;
    bones.shinR.rotation.z = emote.shinRZ * w;
  }
}

/**
 * Simple two-bone clamped arm-reach solver for Hold hands (Section 8.2):
 * Reaches the nearer arm toward the shared midpoint between the two avatars;
 * relaxes gracefully when out of comfortable arm reach. Zero allocations.
 */
export function applyHoldHandsArmReach(
  bones: AvatarBoneRefs,
  proportions: AvatarProportions,
  selfX: number,
  selfY: number,
  selfZ: number,
  selfRotYRad: number,
  partnerX: number,
  partnerY: number,
  partnerZ: number,
): void {
  const dist = Math.hypot(partnerX - selfX, partnerZ - selfZ);
  if (dist < 0.05 || dist > 2.25) return;

  // Reach blend: full reach up to 1.45 m, smoothly relaxes toward 2.2 m
  const reachBlend =
    dist <= 1.45 ? 1 : Math.max(0, 1 - (dist - 1.45) / 0.75);
  if (reachBlend <= 0.01) return;

  // Shared hand-holding midpoint in world space
  const midX = (selfX + partnerX) * 0.5;
  const midY = (selfY + partnerY) * 0.5 + 0.95;
  const midZ = (selfZ + partnerZ) * 0.5;

  // Transform world vector (mid - self) into avatar local space (rotate by -selfRotYRad around Y)
  const dx = midX - selfX;
  const dz = midZ - selfZ;
  const cos = Math.cos(-selfRotYRad);
  const sin = Math.sin(-selfRotYRad);
  const localMidX = dx * cos + dz * sin;
  const localMidZ = -dx * sin + dz * cos;

  // Choose nearer arm (Left shoulder is at -shoulderX, Right shoulder is at +shoulderX)
  const useLeft = localMidX < 0;
  const shoulderX = useLeft ? -proportions.shoulderX : proportions.shoulderX;
  const shoulderY =
    proportions.hipY +
    proportions.spineOffsetY +
    proportions.chestOffsetY +
    proportions.shoulderY;

  const relX = localMidX - shoulderX;
  const relY = midY - (selfY + shoulderY); // negative = below shoulder
  const relZ = localMidZ;

  // Pitch forward/back around X (-X raises arm forward toward +Z)
  const pitch = Math.atan2(relZ, -relY);
  const clampedPitch = Math.max(-1.35, Math.min(0.65, -pitch));

  // Side abduct/adduct around Z
  const horiz = Math.hypot(relZ, -relY);
  const sideAngle = Math.atan2(relX, Math.max(0.12, horiz));
  const clampedSide = useLeft
    ? Math.max(-0.95, Math.min(0.35, -sideAngle))
    : Math.max(-0.35, Math.min(0.95, -sideAngle));

  // Gentle natural elbow bend scaled by proximity
  const targetDist = Math.hypot(relX, relY, relZ);
  const maxArmReach = proportions.upperArmLen + proportions.forearmLen;
  const flexRatio = Math.max(0, Math.min(1, 1 - targetDist / (maxArmReach * 1.05)));
  const elbowBend = -0.18 - flexRatio * 0.75;

  const upper = useLeft ? bones.upperArmL : bones.upperArmR;
  const forearm = useLeft ? bones.forearmL : bones.forearmR;
  if (upper) {
    upper.rotation.x = upper.rotation.x * (1 - reachBlend) + clampedPitch * reachBlend;
    upper.rotation.z = upper.rotation.z * (1 - reachBlend) + clampedSide * reachBlend;
  }
  if (forearm) {
    forearm.rotation.x = forearm.rotation.x * (1 - reachBlend) + elbowBend * reachBlend;
  }
}

// --- 3D Instanced Rising Heart Particles (#8E2F2F, NOT emoji) ---

const _heartDummy = new THREE.Object3D();

/**
 * Updates 3 instanced 3D heart meshes rising 0.5 m above the avatar's chest and fading cleanly.
 * Zero allocations per frame.
 */
export function updateInstancedHeartParticles(
  mesh: THREE.InstancedMesh | null,
  progress: number,
  chestHeightY: number,
): void {
  if (!mesh) return;
  if (progress <= 0 || progress >= 1) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  const offsets: ReadonlyArray<readonly [number, number, number]> = [
    [-0.14, 0.0, 0.18],
    [0.0, 0.14, 0.22],
    [0.14, 0.28, 0.18],
  ];
  for (let i = 0; i < 3; i += 1) {
    const [ox, delay, oz] = offsets[i]!;
    const localT = Math.max(0, Math.min(1, (progress - delay) / (1 - delay)));
    const fadeIn = smoothstep01(localT * 4.5);
    const fadeOut = smoothstep01((1 - localT) * 2.8);
    const scale = 0.055 * fadeIn * fadeOut;
    const riseY = localT * 0.5;
    const swayX = Math.sin(localT * Math.PI * 2 + i * 1.4) * 0.045;
    _heartDummy.position.set(ox + swayX, chestHeightY + 0.25 + riseY, oz);
    _heartDummy.rotation.set(0, Math.sin(localT * Math.PI + i) * 0.35, 0);
    _heartDummy.scale.setScalar(scale > 0.0005 ? scale : 0.0001);
    _heartDummy.updateMatrix();
    mesh.setMatrixAt(i, _heartDummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

// --- Bench Detection & Clear Line-of-Sight Helpers ---

export function findNearbyBench(
  x: number,
  z: number,
  benches: readonly BenchSeatSpec[] | null | undefined,
  maxDistM = SIT_BENCH_DETECT_RADIUS_M,
): BenchSeatSpec | null {
  if (!benches || benches.length === 0) return null;
  let best: BenchSeatSpec | null = null;
  let bestDist = maxDistM;
  for (const bench of benches) {
    const d = Math.hypot(x - bench.x, z - bench.z);
    if (d <= bestDist) {
      bestDist = d;
      best = bench;
    }
  }
  return best;
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): { hit: boolean; ix: number; iz: number } {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-6) return { hit: false, ix: 0, iz: 0 };
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sZ - qpz * sX) / denom;
  const u = (qpx * rZ - qpz * rX) / denom;
  if (t > 0.01 && t < 0.99 && u >= 0 && u <= 1) {
    return { hit: true, ix: ax + t * rX, iz: az + t * rZ };
  }
  return { hit: false, ix: 0, iz: 0 };
}

/**
 * Checks whether the straight 2D line between two avatars is unobstructed by any solid wall
 * segment (allowing passages through door openings).
 */
export function hasClearLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  walls: readonly LayoutWall[] | null | undefined,
  doors: readonly LayoutDoor[] | null | undefined,
): boolean {
  if (!walls || walls.length === 0) return true;
  for (const wall of walls) {
    const [wx1, wz1] = wall.start;
    const [wx2, wz2] = wall.end;
    const hit = segmentsIntersect2D(ax, az, bx, bz, wx1, wz1, wx2, wz2);
    if (!hit.hit) continue;

    // Check if the intersection point falls inside an open doorway span
    let insideDoor = false;
    if (doors && doors.length > 0) {
      for (const door of doors) {
        const halfW = (door.width || 1.4) * 0.5 + 0.15;
        const distToDoor = Math.hypot(hit.ix - door.position[0], hit.iz - door.position[2]);
        if (distToDoor <= halfW) {
          insideDoor = true;
          break;
        }
      }
    }
    if (!insideDoor) return false;
  }
  return true;
}
