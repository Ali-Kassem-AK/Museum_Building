import {
  MUSEUM_RT_MAX_SPEED_MPS,
  normalizeAngleDeg,
  type MuseumAnimState,
  type MuseumCameraMode,
  type MuseumCharacterBase,
  type MuseumEmoteId,
  type MuseumRealtimeRole,
  type MuseumRtPlayerSnapshot,
} from "@our-museum/shared";
import { lerpAngleDeg } from "../spikes/movementEngine.js";

/**
 * Frame-rate-independent remote player interpolator, bounded velocity predictor,
 * emote pose synthesizer, and scalable N-player registry.
 *
 * Driven strictly inside `useFrame` via mutable refs (ZERO React re-renders per frame).
 *
 * Latency & smoothness design:
 * - Bounded velocity-assisted dead-reckoning (max 85 ms lead while actively moving,
 *   zeroed immediately on `idle` and smoothly decayed back to the exact authoritative
 *   target if no packet arrives within 240 ms) eliminates inter-packet trailing lag
 *   without ever overshooting walls.
 * - Uses frame `dt` accumulation (`elapsedSincePacketSec`) so clock skew between
 *   `Date.now()` and `performance.now()` can never trigger extrapolation spikes.
 * - Stale-walk auto-idle failsafe (350 ms) guarantees a remote avatar can NEVER march
 *   in place if a stop packet is delayed or lost.
 */

export interface InterpolatedPartnerState {
  visible: boolean;
  participantId: string;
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
  emoteStartedAtMs: number;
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
const POS_SMOOTH_RATE = 20.0;
const ROT_SMOOTH_RATE = 22.0;
const MAX_EXTRAPOLATION_SEC = 0.085;
const EXTRAPOLATION_DECAY_END_SEC = 0.24;
const STALE_WALK_IDLE_SEC = 0.35;

function clampVelocity(vx: number, vz: number): { vx: number; vz: number } {
  if (!Number.isFinite(vx) || !Number.isFinite(vz)) return { vx: 0, vz: 0 };
  const speed = Math.hypot(vx, vz);
  if (speed <= 0.05) return { vx: 0, vz: 0 };
  if (speed <= MUSEUM_RT_MAX_SPEED_MPS) return { vx, vz };
  const scale = MUSEUM_RT_MAX_SPEED_MPS / speed;
  return { vx: vx * scale, vz: vz * scale };
}

export class RemotePartnerInterpolator {
  private target: MuseumRtPlayerSnapshot | null = null;
  private targetParticipantId = "";
  private lastAcceptedSeq = -1;
  private velX = 0;
  private velZ = 0;
  private elapsedSincePacketSec = 0;
  private lastPacketTimeMs = -Infinity;
  private phaseRad = 0;

  private current: InterpolatedPartnerState = {
    visible: false,
    participantId: "",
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
    emoteStartedAtMs: 0,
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

  public setSnapshot(snapshot: MuseumRtPlayerSnapshot | null, receivedAtMs?: number): void {
    if (!snapshot) {
      this.target = null;
      this.targetParticipantId = "";
      this.lastAcceptedSeq = -1;
      this.velX = 0;
      this.velZ = 0;
      this.elapsedSincePacketSec = 0;
      this.lastPacketTimeMs = -Infinity;
      this.current.visible = false;
      return;
    }

    const pid = snapshot.participantId ?? snapshot.role;
    const prevTarget = this.target;
    const firstJoin = !prevTarget || this.targetParticipantId !== pid;

    // Ignore stale out-of-order movement sequence numbers unless this is a fresh join/reconnect (seq=0)
    if (!firstJoin && snapshot.lastAckSeq > 0 && snapshot.lastAckSeq < this.lastAcceptedSeq) {
      return;
    }

    const nowMs =
      typeof receivedAtMs === "number" && Number.isFinite(receivedAtMs)
        ? receivedAtMs
        : typeof performance !== "undefined"
          ? performance.now()
          : Date.now();

    const normRotY = normalizeAngleDeg(snapshot.rotY);

    // Derive velocity: prefer explicit sender velocity (`vx`, `vz`); otherwise infer from spaced samples
    if (snapshot.animState === "idle") {
      this.velX = 0;
      this.velZ = 0;
    } else if (
      typeof snapshot.vx === "number" &&
      typeof snapshot.vz === "number" &&
      Number.isFinite(snapshot.vx) &&
      Number.isFinite(snapshot.vz)
    ) {
      const clamped = clampVelocity(snapshot.vx, snapshot.vz);
      this.velX = clamped.vx;
      this.velZ = clamped.vz;
    } else if (!firstJoin && prevTarget && Number.isFinite(this.lastPacketTimeMs)) {
      const gapSec = (nowMs - this.lastPacketTimeMs) / 1000;
      if (gapSec >= 0.015 && gapSec <= 0.25) {
        const clamped = clampVelocity(
          (snapshot.x - prevTarget.x) / gapSec,
          (snapshot.z - prevTarget.z) / gapSec,
        );
        this.velX = clamped.vx;
        this.velZ = clamped.vz;
      } else {
        this.velX = 0;
        this.velZ = 0;
      }
    } else {
      this.velX = 0;
      this.velZ = 0;
    }

    this.lastAcceptedSeq = snapshot.lastAckSeq;
    this.targetParticipantId = pid;
    this.target = { ...snapshot, participantId: pid, rotY: normRotY };
    this.elapsedSincePacketSec = 0;
    this.lastPacketTimeMs = nowMs;

    this.current.participantId = pid;
    this.current.role = snapshot.role;
    this.current.displayName = snapshot.displayName;
    this.current.characterBase = snapshot.characterBase;
    this.current.cameraMode = snapshot.cameraMode;
    this.current.animState = snapshot.animState;
    this.current.emoteId = snapshot.emoteId;
    this.current.emoteStartedAtMs =
      snapshot.emoteStartedAtMs ?? (snapshot.emoteId ? Date.now() : 0);
    this.current.emoteUntilMs = snapshot.emoteUntilMs;
    this.current.voiceConnected = snapshot.voiceConnected;
    this.current.voiceMuted = snapshot.voiceMuted;
    this.current.voiceSpeaking = snapshot.voiceSpeaking;

    const dist = Math.hypot(snapshot.x - this.current.x, snapshot.z - this.current.z);
    if (firstJoin || dist > SNAP_DISTANCE_M) {
      this.current.x = snapshot.x;
      this.current.y = snapshot.y;
      this.current.z = snapshot.z;
      this.current.rotYDeg = normRotY;
    }
    this.current.visible = true;
  }

  public step(deltaSec: number, nowMs: number = Date.now()): InterpolatedPartnerState {
    if (!this.target || !this.current.visible) {
      return this.current;
    }
    const dt = Math.min(Math.max(Number.isFinite(deltaSec) ? deltaSec : 0, 0), 0.1);
    this.elapsedSincePacketSec += dt;

    // Bounded velocity-assisted target: leads cleanly up to 85 ms while moving, then smoothly
    // decays back to exact authoritative target so stopped/stalled players never overshoot walls.
    let extrapLeadSec = 0;
    if (this.target.animState !== "idle" && (this.velX !== 0 || this.velZ !== 0)) {
      if (this.elapsedSincePacketSec <= MAX_EXTRAPOLATION_SEC) {
        extrapLeadSec = this.elapsedSincePacketSec;
      } else if (this.elapsedSincePacketSec < EXTRAPOLATION_DECAY_END_SEC) {
        const decayProgress =
          (this.elapsedSincePacketSec - MAX_EXTRAPOLATION_SEC) /
          (EXTRAPOLATION_DECAY_END_SEC - MAX_EXTRAPOLATION_SEC);
        extrapLeadSec = MAX_EXTRAPOLATION_SEC * (1 - decayProgress);
      }
    }

    const goalX = this.target.x + this.velX * extrapLeadSec;
    const goalY = this.target.y;
    const goalZ = this.target.z + this.velZ * extrapLeadSec;

    const posAlpha = 1 - Math.exp(-POS_SMOOTH_RATE * dt);
    const rotAlpha = 1 - Math.exp(-ROT_SMOOTH_RATE * dt);

    const prevX = this.current.x;
    const prevZ = this.current.z;
    this.current.x += (goalX - this.current.x) * posAlpha;
    this.current.y += (goalY - this.current.y) * posAlpha;
    this.current.z += (goalZ - this.current.z) * posAlpha;
    this.current.rotYDeg = normalizeAngleDeg(
      lerpAngleDeg(this.current.rotYDeg, this.target.rotY, rotAlpha),
    );

    const movedSpeed =
      dt > 0.001 ? Math.hypot(this.current.x - prevX, this.current.z - prevZ) / dt : 0;

    // Stale-walk auto-idle failsafe: if no movement update arrived for >350ms and avatar has
    // settled, switch to idle instead of marching in place.
    let effectiveAnim: MuseumAnimState;
    if (movedSpeed > 3.6) {
      effectiveAnim = "run";
    } else if (movedSpeed > 0.18) {
      effectiveAnim = "walk";
    } else if (this.elapsedSincePacketSec > STALE_WALK_IDLE_SEC) {
      effectiveAnim = "idle";
    } else {
      effectiveAnim = this.target.animState;
    }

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

/**
 * Scalable multi-player interpolator registry keyed by `participantId`.
 * Supports 2-player couple visits and future >2-player multi-visitor museums
 * with O(1) per-pose updates and zero React re-renders.
 */
export class RemotePlayersRegistry {
  private readonly map = new Map<string, RemotePartnerInterpolator>();

  public getOrCreate(participantId: string): RemotePartnerInterpolator {
    let interp = this.map.get(participantId);
    if (!interp) {
      interp = new RemotePartnerInterpolator();
      this.map.set(participantId, interp);
    }
    return interp;
  }

  public get(participantId: string): RemotePartnerInterpolator | undefined {
    return this.map.get(participantId);
  }

  public applyPose(snapshot: MuseumRtPlayerSnapshot, receivedAtMs?: number): void {
    const pid = snapshot.participantId ?? snapshot.role;
    this.getOrCreate(pid).setSnapshot(snapshot, receivedAtMs);
  }

  public syncRoster(players: readonly MuseumRtPlayerSnapshot[], receivedAtMs?: number): void {
    const keep = new Set<string>();
    for (const p of players) {
      const pid = p.participantId ?? p.role;
      keep.add(pid);
      this.getOrCreate(pid).setSnapshot(p, receivedAtMs);
    }
    for (const [pid, interp] of this.map.entries()) {
      if (!keep.has(pid)) {
        interp.setSnapshot(null);
        this.map.delete(pid);
      }
    }
  }

  public remove(participantId: string): void {
    const existing = this.map.get(participantId);
    if (existing) {
      existing.setSnapshot(null);
      this.map.delete(participantId);
    }
  }

  public getPrimaryState(): InterpolatedPartnerState | null {
    for (const interp of this.map.values()) {
      const st = interp.getState();
      if (st.visible) return st;
    }
    return null;
  }

  public size(): number {
    return this.map.size;
  }

  public clear(): void {
    for (const interp of this.map.values()) {
      interp.setSnapshot(null);
    }
    this.map.clear();
  }
}
