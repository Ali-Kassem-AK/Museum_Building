import {
  REALTIME_ROOM_BOUNDS,
  type RealtimeMoveMessage,
  type RealtimePlayerSnapshot,
} from "@our-museum/shared";

export type MoveDirection = "up" | "down" | "left" | "right";

export interface MoveInputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export interface Pose2D {
  x: number;
  z: number;
  rotY: number;
}

export const LOCAL_MOVE_SPEED = 3.4; // Units per second (consistent across all frame rates)
export const MOVE_SEND_INTERVAL_MS = 66; // ~15.15 Hz max while moving (Cloudflare Free quota safe)
export const MAX_FRAME_DELTA_SEC = 0.1; // Cap delta time to prevent lag-spike teleporting
export const RECONCILE_EPSILON = 0.05; // Tolerance before applying smooth server correction
export const LEGACY_RECONCILE_EPSILON = 0.25;
export const CORRECTION_DECAY_RATE = 12; // Exponential bleed-off speed for smooth corrections
export const REMOTE_DEFAULT_INTERP_DELAY_MS = 95;
export const REMOTE_MIN_INTERP_DELAY_MS = 75;
export const REMOTE_MAX_INTERP_DELAY_MS = 140;
export const REMOTE_SMOOTH_RATE = 20;
export const REMOTE_TELEPORT_THRESHOLD = 4.0;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampToRoomBounds(x: number, z: number): { x: number; z: number } {
  return {
    x: clamp(x, REALTIME_ROOM_BOUNDS.minX, REALTIME_ROOM_BOUNDS.maxX),
    z: clamp(z, REALTIME_ROOM_BOUNDS.minZ, REALTIME_ROOM_BOUNDS.maxZ),
  };
}

/**
 * Shortest-path angular interpolation in degrees (handles -180/+180 wrap cleanly).
 */
export function lerpAngleDeg(fromDeg: number, toDeg: number, alpha: number): number {
  const delta = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  return fromDeg + delta * clamp(alpha, 0, 1);
}

/**
 * Normalizes keyboard + multi-touch pointer inputs without stuck keys.
 */
export class MovementInputController {
  private readonly activeKeys = new Set<MoveDirection>();
  private readonly activePointers = new Map<number, MoveDirection>();

  setKey(key: string, down: boolean): void {
    const k = key.toLowerCase();
    let dir: MoveDirection | null = null;
    if (k === "w" || k === "arrowup") dir = "up";
    else if (k === "s" || k === "arrowdown") dir = "down";
    else if (k === "a" || k === "arrowleft") dir = "left";
    else if (k === "d" || k === "arrowright") dir = "right";
    if (!dir) return;
    if (down) this.activeKeys.add(dir);
    else this.activeKeys.delete(dir);
  }

  pointerDown(pointerId: number, dir: MoveDirection): void {
    this.activePointers.set(pointerId, dir);
  }

  pointerUp(pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  pointerCancel(pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  clearAll(): void {
    this.activeKeys.clear();
    this.activePointers.clear();
  }

  getState(): MoveInputState {
    let up = this.activeKeys.has("up");
    let down = this.activeKeys.has("down");
    let left = this.activeKeys.has("left");
    let right = this.activeKeys.has("right");

    for (const dir of this.activePointers.values()) {
      if (dir === "up") up = true;
      else if (dir === "down") down = true;
      else if (dir === "left") left = true;
      else if (dir === "right") right = true;
    }

    return { up, down, left, right };
  }

  hasActiveInput(): boolean {
    return this.activeKeys.size > 0 || this.activePointers.size > 0;
  }
}

interface PendingMove {
  seq: number;
  x: number;
  z: number;
  rotY: number;
  sentAtMs: number;
}

export interface LocalStepResult {
  moved: boolean;
  movingInput: boolean;
  dt: number;
}

export interface ReconcileResult {
  action: "ignored_stale" | "acknowledged" | "corrected";
  errorDistance: number;
  isBackward: boolean;
}

/**
 * Client-side local movement predictor + monotonic sequence reconciler.
 * Runs at display frame rate (useFrame / rAF) independently of the ~15 Hz network send rate.
 */
export class LocalMovementController {
  private x = 0;
  private z = 0;
  private rotY = 0;
  private correctionX = 0;
  private correctionZ = 0;
  private seq = 0;
  private lastAckSeq = 0;
  private lastSentAtMs = -Infinity;
  private hasUnsentChange = false;
  private lastMoveDirX = 0;
  private lastMoveDirZ = 0;
  private lastMoveInputAtMs = -Infinity;
  private pendingMoves: PendingMove[] = [];

  initializeFromWelcome(snapshot: Pick<RealtimePlayerSnapshot, "x" | "z" | "rotY" | "lastAckSeq">): void {
    const clamped = clampToRoomBounds(snapshot.x, snapshot.z);
    this.x = clamped.x;
    this.z = clamped.z;
    this.rotY = Number.isFinite(snapshot.rotY) ? snapshot.rotY : 0;
    this.correctionX = 0;
    this.correctionZ = 0;
    const ack = typeof snapshot.lastAckSeq === "number" ? snapshot.lastAckSeq : 0;
    this.seq = ack;
    this.lastAckSeq = ack;
    this.lastSentAtMs = -Infinity;
    this.hasUnsentChange = false;
    this.pendingMoves = [];
  }

  step(deltaSec: number, input: MoveInputState, nowMs: number): LocalStepResult {
    const dt = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, MAX_FRAME_DELTA_SEC);

    // Smoothly decay any active genuine server correction offset
    if (this.correctionX !== 0 || this.correctionZ !== 0) {
      const decay = Math.exp(-CORRECTION_DECAY_RATE * dt);
      this.correctionX = Math.abs(this.correctionX * decay) < 1e-4 ? 0 : this.correctionX * decay;
      this.correctionZ = Math.abs(this.correctionZ * decay) < 1e-4 ? 0 : this.correctionZ * decay;
    }

    const ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const iz = (input.down ? 1 : 0) - (input.up ? 1 : 0);

    if (ix === 0 && iz === 0) {
      return { moved: false, movingInput: false, dt };
    }

    // Normalize diagonal movement so diagonal speed equals cardinal speed
    const len = Math.hypot(ix, iz);
    const nx = ix / len;
    const nz = iz / len;

    const clamped = clampToRoomBounds(
      this.x + nx * LOCAL_MOVE_SPEED * dt,
      this.z + nz * LOCAL_MOVE_SPEED * dt,
    );
    const nextRotY = Math.atan2(nx, nz) * (180 / Math.PI);

    const moved =
      Math.abs(clamped.x - this.x) > 1e-6 ||
      Math.abs(clamped.z - this.z) > 1e-6 ||
      Math.abs(nextRotY - this.rotY) > 1e-4;

    this.x = clamped.x;
    this.z = clamped.z;
    this.rotY = nextRotY;
    this.lastMoveDirX = nx;
    this.lastMoveDirZ = nz;
    this.lastMoveInputAtMs = nowMs;

    if (moved) {
      this.hasUnsentChange = true;
    }

    return { moved, movingInput: true, dt };
  }

  /**
   * Emits a throttled (~15 Hz) move packet with the latest predicted position and monotonic seq.
   * Returns null when stationary or within the throttle window.
   */
  maybeCreateMovePacket(nowMs: number): RealtimeMoveMessage | null {
    if (!this.hasUnsentChange) return null;
    if (nowMs - this.lastSentAtMs < MOVE_SEND_INTERVAL_MS) return null;

    this.seq += 1;
    const packet: RealtimeMoveMessage = {
      type: "move",
      x: this.x,
      z: this.z,
      rotY: this.rotY,
      seq: this.seq,
    };

    this.pendingMoves.push({
      seq: this.seq,
      x: this.x,
      z: this.z,
      rotY: this.rotY,
      sentAtMs: nowMs,
    });
    if (this.pendingMoves.length > 64) {
      this.pendingMoves.shift();
    }

    this.lastSentAtMs = nowMs;
    this.hasUnsentChange = false;
    return packet;
  }

  /**
   * Reconciles incoming server `state` snapshot for the local player without snapping
   * backward on stale/older echoes. Applies genuine server corrections smoothly.
   */
  reconcileServerState(
    serverSelf: Pick<RealtimePlayerSnapshot, "x" | "z" | "rotY" | "lastAckSeq">,
    nowMs: number,
  ): ReconcileResult {
    if (typeof serverSelf.lastAckSeq === "number") {
      const ackSeq = serverSelf.lastAckSeq;

      // Strictly out-of-order / older acknowledgement
      if (ackSeq < this.lastAckSeq) {
        return { action: "ignored_stale", errorDistance: 0, isBackward: false };
      }

      // Duplicate ack (e.g. broadcast triggered by remote player's move)
      if (ackSeq === this.lastAckSeq) {
        if (this.seq > ackSeq || this.hasUnsentChange) {
          return { action: "ignored_stale", errorDistance: 0, isBackward: false };
        }
        const errX = serverSelf.x - this.x;
        const errZ = serverSelf.z - this.z;
        const errDist = Math.hypot(errX, errZ);
        if (errDist <= RECONCILE_EPSILON) {
          return { action: "acknowledged", errorDistance: errDist, isBackward: false };
        }
        return this.applySmoothCorrection(errX, errZ, errDist);
      }

      // Newer server acknowledgement (ackSeq > this.lastAckSeq)
      this.lastAckSeq = ackSeq;
      const ackedMove = this.pendingMoves.find((m) => m.seq === ackSeq);
      this.pendingMoves = this.pendingMoves.filter((m) => m.seq > ackSeq);

      if (ackedMove) {
        const errX = serverSelf.x - ackedMove.x;
        const errZ = serverSelf.z - ackedMove.z;
        const errDist = Math.hypot(errX, errZ);
        if (errDist <= RECONCILE_EPSILON) {
          return { action: "acknowledged", errorDistance: errDist, isBackward: false };
        }
        return this.applySmoothCorrection(errX, errZ, errDist);
      }

      // Ack was older than our pending buffer while newer local moves are in flight
      if (ackSeq < this.seq) {
        return { action: "ignored_stale", errorDistance: 0, isBackward: false };
      }

      // Fully caught up (ackSeq >= this.seq) — compare against current position
      const errX = serverSelf.x - this.x;
      const errZ = serverSelf.z - this.z;
      const errDist = Math.hypot(errX, errZ);
      if (errDist <= RECONCILE_EPSILON) {
        return { action: "acknowledged", errorDistance: errDist, isBackward: false };
      }
      return this.applySmoothCorrection(errX, errZ, errDist);
    }

    // Legacy fallback if server snapshot does not include lastAckSeq
    if (
      this.pendingMoves.length > 0 ||
      this.hasUnsentChange ||
      nowMs - this.lastMoveInputAtMs < 400
    ) {
      return { action: "ignored_stale", errorDistance: 0, isBackward: false };
    }
    const errX = serverSelf.x - this.x;
    const errZ = serverSelf.z - this.z;
    const errDist = Math.hypot(errX, errZ);
    if (errDist <= LEGACY_RECONCILE_EPSILON) {
      return { action: "acknowledged", errorDistance: errDist, isBackward: false };
    }
    return this.applySmoothCorrection(errX, errZ, errDist);
  }

  private applySmoothCorrection(errX: number, errZ: number, errDist: number): ReconcileResult {
    const prevX = this.x;
    const prevZ = this.z;
    const clamped = clampToRoomBounds(this.x + errX, this.z + errZ);
    const appliedDx = clamped.x - prevX;
    const appliedDz = clamped.z - prevZ;

    this.x = clamped.x;
    this.z = clamped.z;
    // Offset visual position so it glides smoothly into the corrected target rather than teleporting
    this.correctionX -= appliedDx;
    this.correctionZ -= appliedDz;

    const dot = appliedDx * this.lastMoveDirX + appliedDz * this.lastMoveDirZ;
    const isBackward = dot < -0.01;
    return { action: "corrected", errorDistance: errDist, isBackward };
  }

  getPredictedPose(): Pose2D {
    return { x: this.x, z: this.z, rotY: this.rotY };
  }

  getRenderPose(): Pose2D {
    const clamped = clampToRoomBounds(this.x + this.correctionX, this.z + this.correctionZ);
    return { x: clamped.x, z: clamped.z, rotY: this.rotY };
  }

  getSequenceState(): { seq: number; lastAckSeq: number; pendingCount: number } {
    return {
      seq: this.seq,
      lastAckSeq: this.lastAckSeq,
      pendingCount: this.pendingMoves.length,
    };
  }
}

interface RemoteSnapshotEntry {
  x: number;
  z: number;
  rotY: number;
  timeMs: number;
  lastAckSeq: number;
}

/**
 * Buffered timeline interpolator + frame-rate-independent output smoother for remote players.
 * Eliminates 15 Hz stepping, ignores duplicate peer-echoes and out-of-order packets,
 * and handles network jitter cleanly without excessive delay.
 */
export class RemotePlayerInterpolator {
  private readonly buffer: RemoteSnapshotEntry[] = [];
  private renderX: number;
  private renderZ: number;
  private renderRotY: number;
  private highestAckSeq = -1;
  private lastAcceptedTimeMs = -Infinity;
  private avgIntervalMs = MOVE_SEND_INTERVAL_MS;
  private jitterMs = 15;
  private interpDelayMs = REMOTE_DEFAULT_INTERP_DELAY_MS;

  constructor(initial: Pick<RealtimePlayerSnapshot, "x" | "z" | "rotY" | "lastAckSeq">, nowMs: number) {
    const clamped = clampToRoomBounds(initial.x, initial.z);
    this.renderX = clamped.x;
    this.renderZ = clamped.z;
    this.renderRotY = Number.isFinite(initial.rotY) ? initial.rotY : 0;
    const ack = typeof initial.lastAckSeq === "number" ? initial.lastAckSeq : 0;
    this.highestAckSeq = ack;
    this.lastAcceptedTimeMs = nowMs;
    this.buffer.push({
      x: clamped.x,
      z: clamped.z,
      rotY: this.renderRotY,
      timeMs: nowMs,
      lastAckSeq: ack,
    });
  }

  /**
   * Pushes a remote player snapshot. Returns true if the snapshot represents a new movement
   * update (and was accepted), false if it was an unchanged duplicate or out-of-order stale packet.
   */
  pushSnapshot(
    snapshot: Pick<RealtimePlayerSnapshot, "x" | "z" | "rotY" | "lastAckSeq">,
    nowMs: number,
  ): boolean {
    const clamped = clampToRoomBounds(snapshot.x, snapshot.z);
    const rotY = Number.isFinite(snapshot.rotY) ? snapshot.rotY : this.renderRotY;
    const latest = this.buffer[this.buffer.length - 1];

    if (typeof snapshot.lastAckSeq === "number") {
      const ack = snapshot.lastAckSeq;
      if (ack > 0 && ack < this.highestAckSeq) {
        // Out-of-order stale snapshot — never jump backward
        return false;
      }
      if (ack === 0 && this.highestAckSeq > 0) {
        // Remote player reconnected and reset sequence counter
        this.highestAckSeq = 0;
      } else if (ack === this.highestAckSeq && latest) {
        // Same sequence number: ignore unchanged duplicate (e.g. local player's move triggered broadcast)
        const posChanged =
          Math.abs(clamped.x - latest.x) > 1e-4 ||
          Math.abs(clamped.z - latest.z) > 1e-4 ||
          Math.abs(rotY - latest.rotY) > 1e-2;
        if (!posChanged) return false;
      } else if (ack > this.highestAckSeq) {
        this.highestAckSeq = ack;
      }
    } else if (latest) {
      const posChanged =
        Math.abs(clamped.x - latest.x) > 1e-4 ||
        Math.abs(clamped.z - latest.z) > 1e-4 ||
        Math.abs(rotY - latest.rotY) > 1e-2;
      if (!posChanged) return false;
    }

    // Update adaptive interpolation delay from observed packet spacing and jitter
    if (Number.isFinite(this.lastAcceptedTimeMs)) {
      const interval = nowMs - this.lastAcceptedTimeMs;
      if (interval > 10 && interval < 400) {
        const diff = Math.abs(interval - this.avgIntervalMs);
        this.jitterMs = this.jitterMs * 0.8 + diff * 0.2;
        this.avgIntervalMs = this.avgIntervalMs * 0.85 + interval * 0.15;
        this.interpDelayMs = clamp(
          this.avgIntervalMs + this.jitterMs * 1.5,
          REMOTE_MIN_INTERP_DELAY_MS,
          REMOTE_MAX_INTERP_DELAY_MS,
        );
      }
    }
    this.lastAcceptedTimeMs = nowMs;

    const entryTime = latest && nowMs <= latest.timeMs ? latest.timeMs + 1 : nowMs;
    this.buffer.push({
      x: clamped.x,
      z: clamped.z,
      rotY,
      timeMs: entryTime,
      lastAckSeq: this.highestAckSeq,
    });

    if (this.buffer.length > 16) {
      this.buffer.shift();
    }
    return true;
  }

  sample(deltaSec: number, nowMs: number): Pose2D {
    const dt = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, MAX_FRAME_DELTA_SEC);
    if (this.buffer.length === 0) {
      return { x: this.renderX, z: this.renderZ, rotY: this.renderRotY };
    }

    const renderTime = nowMs - this.interpDelayMs;

    // Keep one snapshot <= renderTime for bracketing
    while (this.buffer.length > 2 && (this.buffer[1]?.timeMs ?? Infinity) <= renderTime) {
      this.buffer.shift();
    }

    let targetX: number;
    let targetZ: number;
    let targetRotY: number;

    const first = this.buffer[0]!;
    const last = this.buffer[this.buffer.length - 1]!;

    if (renderTime <= first.timeMs) {
      targetX = first.x;
      targetZ = first.z;
      targetRotY = first.rotY;
    } else if (renderTime >= last.timeMs) {
      targetX = last.x;
      targetZ = last.z;
      targetRotY = last.rotY;
    } else {
      // Find bracketing pair [prev, next]
      let prev = first;
      let next = last;
      for (let i = 0; i < this.buffer.length - 1; i += 1) {
        const a = this.buffer[i]!;
        const b = this.buffer[i + 1]!;
        if (a.timeMs <= renderTime && b.timeMs >= renderTime) {
          prev = a;
          next = b;
          break;
        }
      }
      const span = Math.max(1, next.timeMs - prev.timeMs);
      const t = clamp((renderTime - prev.timeMs) / span, 0, 1);
      targetX = prev.x + (next.x - prev.x) * t;
      targetZ = prev.z + (next.z - prev.z) * t;
      targetRotY = lerpAngleDeg(prev.rotY, next.rotY, t);
    }

    const dist = Math.hypot(targetX - this.renderX, targetZ - this.renderZ);
    if (dist > REMOTE_TELEPORT_THRESHOLD) {
      this.renderX = targetX;
      this.renderZ = targetZ;
      this.renderRotY = targetRotY;
    } else {
      const alpha = 1 - Math.exp(-REMOTE_SMOOTH_RATE * dt);
      this.renderX += (targetX - this.renderX) * alpha;
      this.renderZ += (targetZ - this.renderZ) * alpha;
      this.renderRotY = lerpAngleDeg(this.renderRotY, targetRotY, alpha);
    }

    return { x: this.renderX, z: this.renderZ, rotY: this.renderRotY };
  }

  getRenderPose(): Pose2D {
    return { x: this.renderX, z: this.renderZ, rotY: this.renderRotY };
  }

  getLatestTargetPose(): Pose2D {
    const last = this.buffer[this.buffer.length - 1];
    if (!last) return this.getRenderPose();
    return { x: last.x, z: last.z, rotY: last.rotY };
  }

  getInterpDelayMs(): number {
    return this.interpDelayMs;
  }
}

export interface MovementDiagnosticsSummary {
  localFps: number;
  localMoveUpdateRateHz: number;
  networkMoveSendRateHz: number;
  remoteStateReceiveRateHz: number;
  localMoveUpdates: number;
  networkMovePacketsSent: number;
  remoteStateUpdatesReceived: number;
  staleLocalEchoesIgnored: number;
  backwardLocalCorrections: number;
  activeMoveSeconds: number;
}

/**
 * Tracks real-time FPS, local movement update rate, network send rate, remote receive rate,
 * stale local echo filtering, and backward local corrections.
 */
export class MovementDiagnostics {
  private readonly frameTimestampsMs: number[] = [];
  private activeMoveSeconds = 0;
  private localMoveUpdates = 0;
  private networkMovePacketsSent = 0;
  private remoteStateUpdatesReceived = 0;
  private remoteActiveIntervals = 0;
  private remoteActiveSeconds = 0;
  private lastRemoteUpdateMs: number | null = null;
  private staleLocalEchoesIgnored = 0;
  private backwardLocalCorrections = 0;

  reset(): void {
    this.frameTimestampsMs.length = 0;
    this.activeMoveSeconds = 0;
    this.localMoveUpdates = 0;
    this.networkMovePacketsSent = 0;
    this.remoteStateUpdatesReceived = 0;
    this.remoteActiveIntervals = 0;
    this.remoteActiveSeconds = 0;
    this.lastRemoteUpdateMs = null;
    this.staleLocalEchoesIgnored = 0;
    this.backwardLocalCorrections = 0;
  }

  recordFrame(nowMs: number): void {
    this.frameTimestampsMs.push(nowMs);
    const cutoff = nowMs - 2000;
    while (this.frameTimestampsMs.length > 0 && (this.frameTimestampsMs[0] ?? 0) < cutoff) {
      this.frameTimestampsMs.shift();
    }
  }

  recordLocalStep(result: LocalStepResult): void {
    if (result.moved) {
      this.activeMoveSeconds += result.dt;
      this.localMoveUpdates += 1;
    }
  }

  recordNetworkMoveSent(): void {
    this.networkMovePacketsSent += 1;
  }

  recordRemoteStateReceived(nowMs: number): void {
    this.remoteStateUpdatesReceived += 1;
    if (this.lastRemoteUpdateMs !== null) {
      const gapSec = (nowMs - this.lastRemoteUpdateMs) / 1000;
      // Only accumulate active movement spans (ignore idle pauses > 1s)
      if (gapSec > 0 && gapSec <= 1.0) {
        this.remoteActiveSeconds += gapSec;
        this.remoteActiveIntervals += 1;
      }
    }
    this.lastRemoteUpdateMs = nowMs;
  }

  recordReconcile(result: ReconcileResult): void {
    if (result.action === "ignored_stale") {
      this.staleLocalEchoesIgnored += 1;
    }
    if (result.isBackward) {
      this.backwardLocalCorrections += 1;
    }
  }

  getSummary(): MovementDiagnosticsSummary {
    let localFps = 0;
    if (this.frameTimestampsMs.length >= 2) {
      const spanSec =
        ((this.frameTimestampsMs[this.frameTimestampsMs.length - 1] ?? 0) -
          (this.frameTimestampsMs[0] ?? 0)) /
        1000;
      if (spanSec > 0.05) {
        localFps = Math.round((this.frameTimestampsMs.length - 1) / spanSec);
      }
    }

    const localMoveUpdateRateHz =
      this.activeMoveSeconds > 0.05
        ? Number((this.localMoveUpdates / this.activeMoveSeconds).toFixed(1))
        : 0;

    const networkMoveSendRateHz =
      this.activeMoveSeconds > 0.05
        ? Number((this.networkMovePacketsSent / this.activeMoveSeconds).toFixed(1))
        : 0;

    const remoteStateReceiveRateHz =
      this.remoteActiveSeconds > 0.05 && this.remoteActiveIntervals >= 1
        ? Number((this.remoteActiveIntervals / this.remoteActiveSeconds).toFixed(1))
        : 0;

    return {
      localFps,
      localMoveUpdateRateHz,
      networkMoveSendRateHz,
      remoteStateReceiveRateHz,
      localMoveUpdates: this.localMoveUpdates,
      networkMovePacketsSent: this.networkMovePacketsSent,
      remoteStateUpdatesReceived: this.remoteStateUpdatesReceived,
      staleLocalEchoesIgnored: this.staleLocalEchoesIgnored,
      backwardLocalCorrections: this.backwardLocalCorrections,
      activeMoveSeconds: Number(this.activeMoveSeconds.toFixed(1)),
    };
  }
}

export interface SpikeBReportInput {
  wsUrl: string | null;
  roomCode: string;
  visitorsCount: number;
  status: string;
  durationSec: number;
  rttLast: number;
  rttAvg: number;
  rttP95: number;
  rttSampleCount: number;
  reconnects: number;
  diagnostics: MovementDiagnosticsSummary;
  userAgent: string;
}

export function formatSpikeBReport(input: SpikeBReportInput): string {
  const d = input.diagnostics;
  return [
    "Our Museum — Spike B (Cloudflare Durable Objects Realtime) Results",
    `Server: ${input.wsUrl ?? "not configured"}`,
    `Room code: ${input.roomCode} | Visitors seen: ${input.visitorsCount}/2`,
    `Status: ${input.status} | Connected for: ${input.durationSec}s`,
    `Local FPS: ${d.localFps} | Local move update rate: ${d.localMoveUpdateRateHz} Hz (${d.localMoveUpdates} updates over ${d.activeMoveSeconds}s moving)`,
    `Network move send rate: ${d.networkMoveSendRateHz} Hz (${d.networkMovePacketsSent} sent) | Remote state receive rate: ${d.remoteStateReceiveRateHz} Hz (${d.remoteStateUpdatesReceived} updates)`,
    `RTT: last=${input.rttLast} ms, avg=${input.rttAvg} ms, p95=${input.rttP95} ms (${input.rttSampleCount} pings)`,
    `Reconnects: ${input.reconnects}`,
    `Stale/ignored local server echoes: ${d.staleLocalEchoesIgnored} | Backward local corrections: ${d.backwardLocalCorrections}`,
    `UserAgent: ${input.userAgent}`,
  ].join("\n");
}
