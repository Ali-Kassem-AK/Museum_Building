import { WALK_SPEED_MPS, type CharacterBase } from "./walkController.js";

export type CharacterAnimState = "idle" | "walk" | "run";

export interface CharacterPose {
  state: CharacterAnimState;
  leftLegRotX: number;
  rightLegRotX: number;
  leftArmRotX: number;
  rightArmRotX: number;
  torsoBobY: number;
  torsoLeanX: number;
  headTiltZ: number;
  footstepTriggered: boolean;
  footstepKind: "walk" | "run" | null;
}

const IDLE_SPEED_THRESHOLD = 0.15;
const RUN_SPEED_THRESHOLD = WALK_SPEED_MPS * 1.2;

/**
 * Pure frame-rate-independent character animation controller (idle / walk / run)
 * with deterministic footstep stride triggers.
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

    const targetActivity = targetState === "idle" ? 0 : 1;
    const blendAlpha = 1 - Math.exp(-12 * dt);
    this.blendActivity += (targetActivity - this.blendActivity) * blendAlpha;

    let footstepTriggered = false;
    let footstepKind: "walk" | "run" | null = null;

    if (targetState !== "idle") {
      // Stride angular frequency scales naturally with walk vs run speed
      const strideFreq = targetState === "run" ? 11.5 : 7.4;
      this.phase += dt * strideFreq;

      // Trigger one footstep per half-stride (left foot, right foot)
      const halfCycle = Math.floor(this.phase / Math.PI);
      if (halfCycle > this.lastHalfCycle) {
        this.lastHalfCycle = halfCycle;
        footstepTriggered = true;
        footstepKind = targetState;
      }
    } else {
      // Reset stride cadence smoothly on stop so next walk starts cleanly
      this.phase = 0;
      this.lastHalfCycle = 0;
    }

    const strideSin = Math.sin(this.phase);
    const strideBounce = Math.abs(Math.cos(this.phase));

    // Slightly distinct walk cadence/posture nuances for male vs female placeholders
    const isFemale = base === "female";
    const legAmp =
      targetState === "run" ? (isFemale ? 0.72 : 0.78) : isFemale ? 0.42 : 0.48;
    const armAmp =
      targetState === "run" ? (isFemale ? 0.65 : 0.72) : isFemale ? 0.34 : 0.4;
    const leanTarget = targetState === "run" ? 0.14 : targetState === "walk" ? 0.04 : 0;

    const idleBreath = Math.sin(this.idleTime * 2.2) * 0.015;
    const moveBob = strideBounce * (targetState === "run" ? 0.07 : 0.035);

    const a = this.blendActivity;
    return {
      state: targetState,
      leftLegRotX: strideSin * legAmp * a,
      rightLegRotX: -strideSin * legAmp * a,
      leftArmRotX: -strideSin * armAmp * a,
      rightArmRotX: strideSin * armAmp * a,
      torsoBobY: idleBreath * (1 - a) + moveBob * a,
      torsoLeanX: leanTarget * a,
      headTiltZ: Math.sin(this.idleTime * 1.1) * (isFemale ? 0.03 : 0.02) * (1 - a),
      footstepTriggered,
      footstepKind,
    };
  }
}
