import { JOYSTICK_MAX_SPEED_MPS, type CharacterBase } from "./walkController.js";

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
const RUN_SPEED_THRESHOLD = JOYSTICK_MAX_SPEED_MPS * 1.1;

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
    const targetActivity = targetState === "idle" ? 0 : 1;
    const blendAlpha = 1 - Math.exp(-12 * dt);
    this.blendActivity += (targetActivity - this.blendActivity) * blendAlpha;

    let footstepTriggered = false;
    let footstepKind: "walk" | "run" | null = null;

    if (targetState !== "idle") {
      // Smooth, calm gallery stride cadence (exact original feel)
      const strideFreq = targetState === "run" ? 11.2 : 7.2;
      this.phase += dt * strideFreq;

      // Trigger one footstep per half-stride (left foot, right foot)
      const halfCycle = Math.floor(this.phase / Math.PI);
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

    // Smooth, gentle stride amplitudes
    const legAmp =
      targetState === "run" ? (isFemale ? 0.68 : 0.74) : isFemale ? 0.4 : 0.45;
    const armAmp =
      targetState === "run" ? (isFemale ? 0.6 : 0.66) : isFemale ? 0.32 : 0.38;
    const leanTarget = targetState === "run" ? 0.12 : targetState === "walk" ? 0.035 : 0;

    const a = this.blendActivity;

    // Gentle upper-chest breathing ONLY at idle (feet stay 100% planted on y = 0.000 — zero floating!)
    const chestBreathY = Math.sin(this.idleTime * 2.0) * 0.003 * (1 - a);

    // Smooth downward-only stride dip (never lifts hips above hipY, so shoes stay grounded!)
    const strideAngle = strideSin * legAmp * a;
    const groundedDipY = -(1 - Math.cos(strideAngle)) * 0.34;

    return {
      state: targetState,
      leftLegRotX: strideAngle,
      rightLegRotX: -strideAngle,
      leftArmRotX: -strideSin * armAmp * a,
      rightArmRotX: strideSin * armAmp * a,
      torsoBobY: groundedDipY,
      chestBreathY,
      torsoLeanX: leanTarget * a,
      headTiltZ: Math.sin(this.idleTime * 1.1) * (isFemale ? 0.018 : 0.012) * (1 - a),
      footstepTriggered,
      footstepKind,
    };
  }
}
