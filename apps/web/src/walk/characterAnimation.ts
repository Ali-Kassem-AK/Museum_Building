import { WALK_SPEED_MPS, type CharacterBase } from "./walkController.js";

export type CharacterAnimState = "idle" | "walk" | "run";

export interface CharacterPose {
  state: CharacterAnimState;
  leftLegRotX: number;
  rightLegRotX: number;
  leftKneeRotX?: number;
  rightKneeRotX?: number;
  leftArmRotX: number;
  rightArmRotX: number;
  torsoBobY: number;
  chestBreathY?: number;
  torsoLeanX: number;
  hipYawY?: number;
  hipSwayX?: number;
  headTiltZ: number;
  footstepTriggered: boolean;
  footstepKind: "walk" | "run" | null;
}

const IDLE_SPEED_THRESHOLD = 0.12;
const RUN_SPEED_THRESHOLD = WALK_SPEED_MPS * 1.2;

/**
 * Pure frame-rate-independent character animation controller (idle / walk / run)
 * with ground-speed-matched stride cadence (zero foot skating) and deterministic
 * footstep triggers.
 */
export class CharacterAnimator {
  private phase = 0;
  private idleTime = 0;
  private lastHalfCycle = 0;
  private currentState: CharacterAnimState = "idle";
  private blendActivity = 0; // 0 = idle, 1 = moving

  reset(): void {
    this.phase = 0;
    this.idleTime = 0;
    this.lastHalfCycle = 0;
    this.currentState = "idle";
    this.blendActivity = 0;
  }

  getState(): CharacterAnimState {
    return this.currentState;
  }

  update(deltaSec: number, actualSpeed: number, base: CharacterBase): CharacterPose {
    const dt = Math.max(0, Math.min(0.1, Number.isFinite(deltaSec) ? deltaSec : 0));
    this.idleTime += dt;

    let targetState: CharacterAnimState = "idle";
    if (actualSpeed >= RUN_SPEED_THRESHOLD) {
      targetState = "run";
    } else if (actualSpeed >= IDLE_SPEED_THRESHOLD) {
      targetState = "walk";
    }
    this.currentState = targetState;

    const isFemale = base === "female";
    const speedRatio = Math.max(0, Math.min(1.6, actualSpeed / WALK_SPEED_MPS));
    const targetActivity = targetState === "idle" ? 0 : Math.min(1, Math.max(0.35, speedRatio));
    const blendAlpha = 1 - Math.exp(-14 * dt);
    this.blendActivity += (targetActivity - this.blendActivity) * blendAlpha;

    let footstepTriggered = false;
    let footstepKind: "walk" | "run" | null = null;

    if (targetState !== "idle") {
      // Match stride frequency to actual floor distance traveled (1 half-cycle = 1 physical step)
      const stepLengthM =
        targetState === "run" ? (isFemale ? 0.84 : 0.9) : isFemale ? 0.62 : 0.68;
      const strideFreq = (Math.max(0.35, actualSpeed) / stepLengthM) * Math.PI;
      this.phase += dt * strideFreq;

      // Trigger one footstep per half-stride on heel-strike (left foot, right foot)
      const halfCycle = Math.floor((this.phase + Math.PI * 0.5) / Math.PI);
      if (halfCycle > this.lastHalfCycle) {
        this.lastHalfCycle = halfCycle;
        footstepTriggered = true;
        footstepKind = targetState;
      }
    } else if (this.blendActivity < 0.02) {
      this.phase = 0;
      this.lastHalfCycle = 0;
    }

    const strideSin = Math.sin(this.phase);
    const strideCos = Math.cos(this.phase);

    // Natural stride amplitudes (male slightly wider stride than female)
    const legAmp =
      targetState === "run" ? (isFemale ? 0.68 : 0.74) : isFemale ? 0.44 : 0.48;
    const armAmp =
      targetState === "run" ? (isFemale ? 0.62 : 0.68) : isFemale ? 0.34 : 0.4;
    const kneeSwingAmp = targetState === "run" ? 0.95 : 0.62;
    const leanTarget = targetState === "run" ? 0.13 : targetState === "walk" ? 0.045 : 0;

    const a = this.blendActivity;

    // Three.js +Z forward: negative thigh X swings forward, positive shin X bends knee backward.
    // When strideCos < 0, Left leg is swinging forward from back -> ahead, so lift its knee!
    const leftSwingLift = Math.max(0, -strideCos);
    const rightSwingLift = Math.max(0, strideCos);

    // Subtle upper-chest breathing ONLY (feet stay 100% planted on y = 0.000 at idle!)
    const chestBreathY = Math.sin(this.idleTime * 2.1) * 0.0045 * (1 - a);

    return {
      state: targetState,
      leftLegRotX: strideSin * legAmp * a,
      rightLegRotX: -strideSin * legAmp * a,
      leftKneeRotX: leftSwingLift * kneeSwingAmp * a,
      rightKneeRotX: rightSwingLift * kneeSwingAmp * a,
      leftArmRotX: -strideSin * armAmp * a,
      rightArmRotX: strideSin * armAmp * a,
      torsoBobY: 0,
      chestBreathY,
      torsoLeanX: leanTarget * a,
      hipYawY: strideSin * 0.065 * a,
      hipSwayX: strideCos * 0.015 * a,
      headTiltZ: Math.sin(this.idleTime * 1.1) * (isFemale ? 0.02 : 0.014) * (1 - a),
      footstepTriggered,
      footstepKind,
    };
  }
}
