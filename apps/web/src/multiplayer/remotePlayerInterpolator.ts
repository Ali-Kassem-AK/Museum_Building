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
import { WALK_SPEED_MPS } from "../walk/walkController.js";

/**
 * Jitter-adaptive timestamped sample-buffer remote player interpolator (Section 4):
 * - Displays other players ~120 ms in the past and interpolates smoothly between buffered samples.
 * - Adapts interpolation delay dynamically between 80 ms and 250 ms based on observed packet jitter.
 * - When the sample buffer runs dry, extrapolates forward for at most 250 ms while easing smoothly
 *   to a stop (ZERO backward pull / snap-back!).
 * - Strictly ignores old or out-of-order messages (`seq` / timestamp guard).
 * - Driven inside `useFrame` via mutable refs with ZERO React re-renders per frame.
 */

export const INTERP_BASE_DELAY_MS = 120;
export const INTERP_MIN_DELAY_MS = 80;
export const INTERP_MAX_DELAY_MS = 250;
export const MAX_EXTRAPOLATION_SEC = 0.25;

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

interface BufferedPoseSample {
  /** Sample timestamp mapped onto the local monotonic playback clock (ms). */
  sampleTimeMs: number;
  /** Raw sender timestamp if provided (ms). */
  remoteTsMs: number | null;
  seq: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  animState: MuseumAnimState;
}

const SNAP_DISTANCE_M = 6.0;
const MAX_BUFFER_SAMPLES = 20;
const EXPECTED_SEND_INTERVAL_MS = 83;
const BLEND_CATCHUP_RATE = 18.0;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampVelocity(vx: number, vz: number): { vx: number; vz: number } {
  if (!Number.isFinite(vx) || !Number.isFinite(vz)) return { vx: 0, vz: 0 };
  const speed = Math.hypot(vx, vz);
  if (speed <= 0.05) return { vx: 0, vz: 0 };
  if (speed <= MUSEUM_RT_MAX_SPEED_MPS) return { vx, vz };
  const scale = MUSEUM_RT_MAX_SPEED_MPS / speed;
  return { vx: vx * scale, vz: vz * scale };
}

export class RemotePartnerInterpolator {
  private readonly samples: BufferedPoseSample[] = [];
  private targetParticipantId = "";
  private lastAcceptedSeq = -1;
  private lastAcceptedRemoteTs = -Infinity;
  private lastArrivalRxMs = -Infinity;
  private localClockMs = 0;
  private jitterMs = 0;
  private interpDelayMs = INTERP_BASE_DELAY_MS;
  private targetInterpDelayMs = INTERP_BASE_DELAY_MS;
  private phaseRad = 0;
  private blendActivity = 0;
  private smoothedSpeedRatio = 1;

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

  public getInterpDelayMs(): number {
    return Math.round(this.interpDelayMs);
  }

  public getJitterMs(): number {
    return Math.round(this.jitterMs * 10) / 10;
  }

  public setSnapshot(snapshot: MuseumRtPlayerSnapshot | null, receivedAtMs?: number): void {
    if (!snapshot) {
      this.samples.length = 0;
      this.targetParticipantId = "";
      this.lastAcceptedSeq = -1;
      this.lastAcceptedRemoteTs = -Infinity;
      this.lastArrivalRxMs = -Infinity;
      this.jitterMs = 0;
      this.interpDelayMs = INTERP_BASE_DELAY_MS;
      this.targetInterpDelayMs = INTERP_BASE_DELAY_MS;
      this.blendActivity = 0;
      this.smoothedSpeedRatio = 1;
      this.current.visible = false;
      return;
    }

    const pid = snapshot.participantId ?? snapshot.role;
    const firstJoin = this.samples.length === 0 || this.targetParticipantId !== pid;
    const remoteTs =
      typeof snapshot.ts === "number" && Number.isFinite(snapshot.ts) ? snapshot.ts : null;

    // On a seamless mid-walk reconnect, the server may rebroadcast a cached `player_joined`
    // snapshot with `lastAckSeq === 0` and no fresh `ts` while we already have live sequenced
    // motion for this same participant. Keep our smooth live position & metadata only, and wait
    // ~80 ms for the partner's live `forceSendPose()` instead of snapping backwards.
    if (!firstJoin && snapshot.lastAckSeq === 0 && remoteTs === null && this.lastAcceptedSeq > 0) {
      this.current.displayName = snapshot.displayName;
      this.current.characterBase = snapshot.characterBase;
      this.current.cameraMode = snapshot.cameraMode;
      this.current.voiceConnected = snapshot.voiceConnected;
      this.current.voiceMuted = snapshot.voiceMuted;
      this.current.voiceSpeaking = snapshot.voiceSpeaking;
      return;
    }

    // Ignore old or out-of-order packets (allow fresh sequence restart if wall-clock ts jumped >1.5s ahead)
    const seqRestartAfterReload =
      remoteTs !== null &&
      Number.isFinite(this.lastAcceptedRemoteTs) &&
      remoteTs > this.lastAcceptedRemoteTs + 1500;
    if (
      !firstJoin &&
      !seqRestartAfterReload &&
      snapshot.lastAckSeq > 0 &&
      snapshot.lastAckSeq <= this.lastAcceptedSeq
    ) {
      return;
    }
    if (
      !firstJoin &&
      remoteTs !== null &&
      Number.isFinite(this.lastAcceptedRemoteTs) &&
      snapshot.lastAckSeq > 0 &&
      remoteTs < this.lastAcceptedRemoteTs
    ) {
      return;
    }

    const hasExplicitRx = typeof receivedAtMs === "number" && Number.isFinite(receivedAtMs);
    const rxMs = hasExplicitRx ? receivedAtMs : this.localClockMs;

    if (firstJoin) {
      this.localClockMs = rxMs;
      this.samples.length = 0;
      this.jitterMs = 0;
      this.interpDelayMs = INTERP_BASE_DELAY_MS;
      this.targetInterpDelayMs = INTERP_BASE_DELAY_MS;
      this.blendActivity = 0;
      this.smoothedSpeedRatio = 1;
    } else if (hasExplicitRx && rxMs - this.localClockMs > 60) {
      // Only hard-advance localClockMs on large gaps (tab resume or synthetic unit tests that
      // inject multiple snapshots before calling step()); never lurch localClockMs at 12 Hz!
      this.localClockMs = rxMs;
    }

    const normRotY = normalizeAngleDeg(snapshot.rotY);
    const prevSample = this.samples.length > 0 ? this.samples[this.samples.length - 1]! : null;

    // Compute jitter & monotonic sample timestamp in local playback time using true arrival time
    let sampleTimeMs = rxMs;
    if (prevSample) {
      const arrivalGapMs = Math.max(0, rxMs - this.lastArrivalRxMs);
      const remoteGapMs =
        remoteTs !== null && prevSample.remoteTsMs !== null
          ? clamp(remoteTs - prevSample.remoteTsMs, 15, 500)
          : EXPECTED_SEND_INTERVAL_MS;

      if (arrivalGapMs > 0 && arrivalGapMs <= 1000) {
        const instJitter = Math.abs(arrivalGapMs - remoteGapMs);
        this.jitterMs = this.jitterMs * 0.82 + instJitter * 0.18;
        this.targetInterpDelayMs = clamp(
          INTERP_BASE_DELAY_MS + (this.jitterMs - 15) * 1.4,
          INTERP_MIN_DELAY_MS,
          INTERP_MAX_DELAY_MS,
        );
      }

      // Advance sample timeline using sender interval when available, gently anchored to true rxMs
      if (remoteTs !== null && prevSample.remoteTsMs !== null && remoteGapMs <= 400) {
        const predicted = prevSample.sampleTimeMs + remoteGapMs;
        const drift = rxMs - predicted;
        sampleTimeMs = predicted + clamp(drift, -25, 25) * 0.25;
        if (sampleTimeMs <= prevSample.sampleTimeMs) {
          sampleTimeMs = prevSample.sampleTimeMs + 1;
        }
      } else {
        // Ensure spaced samples even if two packets arrive back-to-back in a burst
        sampleTimeMs = Math.max(rxMs, prevSample.sampleTimeMs + 1);
      }
    }

    // Derive horizontal velocity for bounded ease-out extrapolation
    let vx = 0;
    let vz = 0;
    if (snapshot.animState !== "idle") {
      if (
        typeof snapshot.vx === "number" &&
        typeof snapshot.vz === "number" &&
        Number.isFinite(snapshot.vx) &&
        Number.isFinite(snapshot.vz)
      ) {
        const clamped = clampVelocity(snapshot.vx, snapshot.vz);
        vx = clamped.vx;
        vz = clamped.vz;
      } else if (prevSample) {
        const gapSec = (sampleTimeMs - prevSample.sampleTimeMs) / 1000;
        if (gapSec >= 0.015 && gapSec <= 0.4) {
          const clamped = clampVelocity(
            (snapshot.x - prevSample.x) / gapSec,
            (snapshot.z - prevSample.z) / gapSec,
          );
          vx = clamped.vx;
          vz = clamped.vz;
        }
      }
    }

    this.lastAcceptedSeq = snapshot.lastAckSeq;
    if (remoteTs !== null) this.lastAcceptedRemoteTs = remoteTs;
    this.lastArrivalRxMs = rxMs;
    this.targetParticipantId = pid;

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
      this.samples.length = 0;
      this.current.x = snapshot.x;
      this.current.y = snapshot.y;
      this.current.z = snapshot.z;
      this.current.rotYDeg = normRotY;
    }

    this.samples.push({
      sampleTimeMs,
      remoteTsMs: remoteTs,
      seq: snapshot.lastAckSeq,
      x: snapshot.x,
      y: snapshot.y,
      z: snapshot.z,
      rotY: normRotY,
      vx,
      vz,
      animState: snapshot.animState,
    });
    if (this.samples.length > MAX_BUFFER_SAMPLES) {
      this.samples.shift();
    }

    this.current.visible = true;
  }

  public step(deltaSec: number, nowMs: number = Date.now()): InterpolatedPartnerState {
    if (this.samples.length === 0 || !this.current.visible) {
      return this.current;
    }

    const dt = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, 0.05);
    this.localClockMs += dt * 1000;

    // Continuously slew interpolation delay per frame (widen faster on jitter, tighten gently on calm networks)
    // so renderTimeMs advances smoothly with zero 12 Hz packet-arrival lurches.
    const delayRate = this.targetInterpDelayMs > this.interpDelayMs ? 4.5 : 1.2;
    this.interpDelayMs +=
      (this.targetInterpDelayMs - this.interpDelayMs) * (1 - Math.exp(-delayRate * dt));

    // Gently keep playback clock aligned with latest sample arrival without sudden jumps
    const latestSample = this.samples[this.samples.length - 1]!;
    const clockDriftMs = latestSample.sampleTimeMs - this.localClockMs;
    if (clockDriftMs > 20) {
      this.localClockMs += Math.min(2.0, clockDriftMs * 0.08);
    }

    // Show remote player `interpDelayMs` (80..250 ms, baseline 120 ms) in the past
    const renderTimeMs = this.localClockMs - this.interpDelayMs;

    // Drop samples older than needed (keep at least 1 sample strictly <= renderTimeMs when available)
    while (this.samples.length > 2 && this.samples[1]!.sampleTimeMs <= renderTimeMs) {
      this.samples.shift();
    }

    const latest = this.samples[this.samples.length - 1]!;
    let goalX = latest.x;
    let goalY = latest.y;
    let goalZ = latest.z;
    let goalRotY = latest.rotY;
    let targetAnim: MuseumAnimState = latest.animState;
    let extrapolatedStopped = false;

    if (this.samples.length >= 2 && renderTimeMs <= latest.sampleTimeMs) {
      // Find bracketing pair [s0, s1] spanning renderTimeMs
      let s0 = this.samples[0]!;
      let s1 = this.samples[1]!;
      for (let i = 0; i < this.samples.length - 1; i += 1) {
        const a = this.samples[i]!;
        const b = this.samples[i + 1]!;
        if (b.sampleTimeMs >= renderTimeMs) {
          s0 = a;
          s1 = b;
          break;
        }
      }
      const span = s1.sampleTimeMs - s0.sampleTimeMs;
      const t = span > 0.5 ? clamp((renderTimeMs - s0.sampleTimeMs) / span, 0, 1) : 1;
      goalX = s0.x + (s1.x - s0.x) * t;
      goalY = s0.y + (s1.y - s0.y) * t;
      goalZ = s0.z + (s1.z - s0.z) * t;
      goalRotY = normalizeAngleDeg(lerpAngleDeg(s0.rotY, s1.rotY, t));
      targetAnim = t < 0.99 ? s1.animState : s1.animState;
    } else if (renderTimeMs > latest.sampleTimeMs) {
      // Buffer ran dry: extrapolate forward at most 250 ms, easing velocity smoothly to zero (NEVER pulls backwards!)
      const extrapSec = Math.max(0, (renderTimeMs - latest.sampleTimeMs) / 1000);
      if (latest.animState !== "idle" && (latest.vx !== 0 || latest.vz !== 0)) {
        const clampedT = Math.min(extrapSec, MAX_EXTRAPOLATION_SEC);
        // Integral of v(t) = v0 * (1 - t / T) over [0, clampedT] => strictly forward, smooth ease-out to rest
        const effTime = clampedT - (clampedT * clampedT) / (2 * MAX_EXTRAPOLATION_SEC);
        goalX = latest.x + latest.vx * effTime;
        goalZ = latest.z + latest.vz * effTime;
        if (extrapSec >= MAX_EXTRAPOLATION_SEC) {
          extrapolatedStopped = true;
        }
      } else if (extrapSec >= MAX_EXTRAPOLATION_SEC) {
        extrapolatedStopped = true;
      }
    }

    const prevX = this.current.x;
    const prevZ = this.current.z;
    const smoothAlpha = dt > 0 ? 1 - Math.exp(-BLEND_CATCHUP_RATE * dt) : 1;
    this.current.x += (goalX - this.current.x) * smoothAlpha;
    this.current.y += (goalY - this.current.y) * smoothAlpha;
    this.current.z += (goalZ - this.current.z) * smoothAlpha;
    this.current.rotYDeg = normalizeAngleDeg(
      lerpAngleDeg(this.current.rotYDeg, goalRotY, smoothAlpha),
    );

    const movedSpeed =
      dt > 0.001 ? Math.hypot(this.current.x - prevX, this.current.z - prevZ) / dt : 0;

    let effectiveAnim: MuseumAnimState;
    if (movedSpeed > 3.6) {
      effectiveAnim = "run";
    } else if (movedSpeed > 0.14) {
      effectiveAnim = "walk";
    } else if (extrapolatedStopped) {
      effectiveAnim = "idle";
    } else {
      effectiveAnim = targetAnim;
    }
    this.current.animState = effectiveAnim;

    const activeEmote =
      this.current.emoteId !== null && this.current.emoteUntilMs > nowMs
        ? this.current.emoteId
        : null;

    const isMoving = effectiveAnim === "walk" || effectiveAnim === "run";
    const targetActivity = isMoving ? 1 : 0;
    this.blendActivity += (targetActivity - this.blendActivity) * (1 - Math.exp(-12 * dt));
    if (!isMoving && this.blendActivity < 0.02) {
      this.blendActivity = 0;
      this.phaseRad = 0;
    }

    const rawSpeedRatio = clamp(movedSpeed / WALK_SPEED_MPS, 0.25, 1.35);
    this.smoothedSpeedRatio +=
      (rawSpeedRatio - this.smoothedSpeedRatio) * (1 - Math.exp(-14 * dt));

    const strideFreq =
      effectiveAnim === "run"
        ? 11.2
        : isMoving
          ? 7.2 * clamp(this.smoothedSpeedRatio, 0.35, 1.32)
          : 2.0;
    this.phaseRad += dt * strideFreq;

    let torsoBobY = 0;
    let torsoLeanX = 0;
    let headTiltZ = Math.sin(this.phaseRad * 0.55) * 0.015 * (1 - this.blendActivity);
    let leftArmRotX = 0;
    let rightArmRotX = 0;
    let rightArmRotZ = 0;
    let leftLegRotX = 0;
    let rightLegRotX = 0;
    let rootDropY = 0;

    if (this.blendActivity > 0.02) {
      const a = this.blendActivity;
      const walkAmpScale = clamp(0.35 + 0.65 * this.smoothedSpeedRatio, 0.35, 1.15);
      const swing = effectiveAnim === "run" ? 0.72 : 0.42 * walkAmpScale;
      leftLegRotX = Math.sin(this.phaseRad) * swing * a;
      rightLegRotX = -leftLegRotX;
      leftArmRotX = -leftLegRotX * 0.85;
      rightArmRotX = leftLegRotX * 0.85;
      // Grounded downward-only stride dip matching local CharacterAnimator (zero upward floating/hopping!)
      torsoBobY = -(1 - Math.cos(leftLegRotX)) * 0.34;
      torsoLeanX =
        (effectiveAnim === "run" ? 0.12 : 0.035 * clamp(this.smoothedSpeedRatio, 0.4, 1.2)) * a;
    }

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
