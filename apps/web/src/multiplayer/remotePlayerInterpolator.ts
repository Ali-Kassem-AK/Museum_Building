import type {
  MuseumAnimState,
  MuseumCameraMode,
  MuseumCharacterBase,
  MuseumEmoteId,
  MuseumRealtimeRole,
  MuseumRtPlayerSnapshot,
} from "@our-museum/shared";
import { lerpAngleDeg } from "../spikes/movementEngine.js";

/**
 * Frame-rate-independent remote partner interpolator + emote pose synthesizer.
 *
 * Driven strictly inside `useFrame` via mutable refs (ZERO React re-renders per frame).
 * Smoothly blends 10-15 Hz network snapshots while snapping only on initial join or genuine
 * teleport/large-gap corrections (> 6.0 m).
 */

export interface InterpolatedPartnerState {
  visible: boolean;
  role: MuseumRealtimeRole;
  displayName: string;
  characterBase: MuseumCharacterBase;
  cameraMode: MuseumCameraMode;
  animState: MuseumAnimState;
  x: number;
  y: number;
  z: number;
  rotYDeg: number;
  emoteId: MuseumEmoteId | null;
  emoteUntilMs: number;
  voiceConnected: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
  // Synthesized skeletal limb rotations
  torsoBobY: number;
  torsoLeanX: number;
  headTiltZ: number;
  leftArmRotX: number;
  rightArmRotX: number;
  rightArmRotZ: number;
  leftLegRotX: number;
  rightLegRotX: number;
  rootDropY: number;
}

const SNAP_DISTANCE_M = 6.0;
const POS_SMOOTH_RATE = 12.5;
const ROT_SMOOTH_RATE = 14.0;

export class RemotePartnerInterpolator {
  private target: MuseumRtPlayerSnapshot | null = null;
  private lastAcceptedSeq = -1;
  private phaseRad = 0;

  private current: InterpolatedPartnerState = {
    visible: false,
    role: "guest",
    displayName: "",
    characterBase: "female",
    cameraMode: "first",
    animState: "idle",
    x: 0,
    y: 0,
    z: 0,
    rotYDeg: 0,
    emoteId: null,
    emoteUntilMs: 0,
    voiceConnected: false,
    voiceMuted: true,
    voiceSpeaking: false,
    torsoBobY: 0,
    torsoLeanX: 0,
    headTiltZ: 0,
    leftArmRotX: 0,
    rightArmRotX: 0,
    rightArmRotZ: 0,
    leftLegRotX: 0,
    rightLegRotX: 0,
    rootDropY: 0,
  };

  public setSnapshot(snapshot: MuseumRtPlayerSnapshot | null): void {
    if (!snapshot) {
      this.target = null;
      this.lastAcceptedSeq = -1;
      this.current.visible = false;
      return;
    }

    const firstJoin = !this.target || this.target.role !== snapshot.role;
    // Ignore stale out-of-order movement sequence numbers unless this is a fresh join/reconnect (seq=0)
    if (!firstJoin && snapshot.lastAckSeq > 0 && snapshot.lastAckSeq < this.lastAcceptedSeq) {
      return;
    }
    this.lastAcceptedSeq = snapshot.lastAckSeq;
    this.target = snapshot;

    this.current.role = snapshot.role;
    this.current.displayName = snapshot.displayName;
    this.current.characterBase = snapshot.characterBase;
    this.current.cameraMode = snapshot.cameraMode;
    this.current.animState = snapshot.animState;
    this.current.emoteId = snapshot.emoteId;
    this.current.emoteUntilMs = snapshot.emoteUntilMs;
    this.current.voiceConnected = snapshot.voiceConnected;
    this.current.voiceMuted = snapshot.voiceMuted;
    this.current.voiceSpeaking = snapshot.voiceSpeaking;

    const dist = Math.hypot(snapshot.x - this.current.x, snapshot.z - this.current.z);
    if (firstJoin || dist > SNAP_DISTANCE_M) {
      this.current.x = snapshot.x;
      this.current.y = snapshot.y;
      this.current.z = snapshot.z;
      this.current.rotYDeg = snapshot.rotY;
    }
    this.current.visible = true;
  }

  public step(deltaSec: number, nowMs: number = Date.now()): InterpolatedPartnerState {
    if (!this.target || !this.current.visible) {
      return this.current;
    }
    const dt = Math.min(Math.max(deltaSec, 0), 0.1);
    const posAlpha = 1 - Math.exp(-POS_SMOOTH_RATE * dt);
    const rotAlpha = 1 - Math.exp(-ROT_SMOOTH_RATE * dt);

    const prevX = this.current.x;
    const prevZ = this.current.z;
    this.current.x += (this.target.x - this.current.x) * posAlpha;
    this.current.y += (this.target.y - this.current.y) * posAlpha;
    this.current.z += (this.target.z - this.current.z) * posAlpha;
    this.current.rotYDeg = lerpAngleDeg(this.current.rotYDeg, this.target.rotY, rotAlpha);

    const movedSpeed = dt > 0.001 ? Math.hypot(this.current.x - prevX, this.current.z - prevZ) / dt : 0;
    const effectiveAnim: MuseumAnimState =
      movedSpeed > 3.6
        ? "run"
        : movedSpeed > 0.18
          ? "walk"
          : this.target.animState;

    const activeEmote =
      this.current.emoteId !== null && this.current.emoteUntilMs > nowMs
        ? this.current.emoteId
        : null;

    this.phaseRad += dt * (effectiveAnim === "run" ? 11.5 : effectiveAnim === "walk" ? 7.2 : 3.2);

    // Base locomotion pose
    let torsoBobY = Math.sin(this.phaseRad) * 0.014;
    let torsoLeanX = 0;
    let headTiltZ = Math.sin(this.phaseRad * 0.5) * 0.025;
    let leftArmRotX = 0;
    let rightArmRotX = 0;
    let rightArmRotZ = 0;
    let leftLegRotX = 0;
    let rightLegRotX = 0;
    let rootDropY = 0;

    if (effectiveAnim === "walk" || effectiveAnim === "run") {
      const swing = effectiveAnim === "run" ? 0.72 : 0.42;
      leftLegRotX = Math.sin(this.phaseRad) * swing;
      rightLegRotX = -leftLegRotX;
      leftArmRotX = -leftLegRotX * 0.85;
      rightArmRotX = leftLegRotX * 0.85;
      torsoBobY = Math.abs(Math.sin(this.phaseRad)) * (effectiveAnim === "run" ? 0.055 : 0.032);
      torsoLeanX = effectiveAnim === "run" ? 0.12 : 0.04;
    }

    // Emote overlays (using existing character limbs without heavy animation rigs)
    if (activeEmote === "wave") {
      rightArmRotX = -2.35;
      rightArmRotZ = 0.25 + Math.sin(this.phaseRad * 3.0) * 0.38;
      headTiltZ = 0.12;
    } else if (activeEmote === "happy") {
      torsoBobY = Math.abs(Math.sin(this.phaseRad * 2.5)) * 0.14;
      leftArmRotX = -2.4;
      rightArmRotX = -2.4;
    } else if (activeEmote === "dance") {
      torsoBobY = Math.abs(Math.sin(this.phaseRad * 2.4)) * 0.09;
      headTiltZ = Math.sin(this.phaseRad * 2.4) * 0.18;
      leftArmRotX = -1.6 + Math.sin(this.phaseRad * 2.4) * 0.65;
      rightArmRotX = -1.6 - Math.sin(this.phaseRad * 2.4) * 0.65;
    } else if (activeEmote === "heart") {
      leftArmRotX = -1.9;
      rightArmRotX = -1.9;
      torsoBobY = 0.04 + Math.sin(this.phaseRad * 1.8) * 0.025;
    } else if (activeEmote === "sit") {
      rootDropY = -0.34;
      leftLegRotX = -1.35;
      rightLegRotX = -1.35;
      torsoBobY = 0;
    }

    this.current.torsoBobY = torsoBobY;
    this.current.torsoLeanX = torsoLeanX;
    this.current.headTiltZ = headTiltZ;
    this.current.leftArmRotX = leftArmRotX;
    this.current.rightArmRotX = rightArmRotX;
    this.current.rightArmRotZ = rightArmRotZ;
    this.current.leftLegRotX = leftLegRotX;
    this.current.rightLegRotX = rightLegRotX;
    this.current.rootDropY = rootDropY;
    return this.current;
  }

  public getState(): InterpolatedPartnerState {
    return this.current;
  }
}
