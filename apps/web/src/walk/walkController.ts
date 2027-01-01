import { normalizeAngleDeg, type MuseumCollider } from "@our-museum/shared";
import { clamp, lerpAngleDeg } from "../spikes/movementEngine.js";
import {
  isCapsulePenetratingColliders,
  resolveCapsuleMovementInPlace,
  resolveSpringArmCameraInPlace,
  type CapsuleResolveInPlaceOut,
  type SpringArmResolveInPlaceOut,
  type Vec3Tuple,
} from "./collision.js";

function normalizeAngleRad(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const twoPi = Math.PI * 2;
  const wrapped = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

export type CameraMode = "first" | "third";
export type CharacterBase = "male" | "female";

export const PLAYER_CAPSULE_RADIUS = 0.34;
export const PLAYER_CAPSULE_HEIGHT = 1.75;
export const WALK_SPEED_MPS = 2.5; // Normal walking speed ~2.5 m/s
export const JOYSTICK_MAX_SPEED_MPS = 3.5; // Full joystick push ~3.5 m/s
export const RUN_SPEED_MPS = 5.0;
export const FIRST_PERSON_EYE_Y = 1.56;
export const THIRD_PERSON_PIVOT_Y = 1.44;
export const THIRD_PERSON_TARGET_DIST = 3.2;
export const CAMERA_COLLISION_RADIUS = 0.24;
export const CAMERA_MIN_Y = 0.35;
export const MAX_WALK_DELTA_SEC = 0.05; // 50 ms step cap so slow frames never throw the player
export const JOYSTICK_ACCEL_SEC = 0.08; // Reach full speed in 80 ms (starts on very next frame)
export const MOVE_STOP_SEC = 0.06; // Crisp stop in 60 ms (no floaty inertia)
export const SPRING_EXPAND_HOLD_SEC = 0.18; // Hold 180 ms before extending camera arm so corners never bounce
export const SERVER_CORRECTION_THRESHOLD_M = 2.0; // Ignore server corrections under 2 m during normal play
export const SERVER_CORRECTION_BLEND_SEC = 0.2; // Blend accepted corrections smoothly over 200 ms

/**
 * Stabilizes jittery mobile browser `rAF` wake-up intervals (e.g. Android Chrome firing
 * `25.8 ms` then `7.5 ms`, or `42.5 ms` then `6.0 ms` on a steady `60 Hz` / `90 Hz` display)
 * onto the display's real vsync period using a bounded time-debt buffer so every physical
 * refresh moves the camera by the exact same distance — eliminating room vibration while
 * staying locked to real wall-clock speed across 30 / 60 / 90 / 120 / 144 / 240 Hz displays.
 */
export class FramePacingStabilizer {
  private readonly historyMs: number[] = [];
  private readonly scratchSorted: number[] = [];
  private lockedVsyncMs = 1000 / 60;
  private debtMs = 0;

  public reset(): void {
    this.historyMs.length = 0;
    this.lockedVsyncMs = 1000 / 60;
    this.debtMs = 0;
  }

  public getLockedVsyncMs(): number {
    return this.lockedVsyncMs;
  }

  public stabilize(rawDeltaSec: number): number {
    if (!Number.isFinite(rawDeltaSec) || rawDeltaSec <= 0) return 0;
    const rawMs = rawDeltaSec * 1000;

    // Track plausible single-frame display periods across 30..240 Hz (ignore GC/tab stalls)
    if (rawMs >= 3.5 && rawMs <= 36) {
      this.historyMs.push(rawMs);
      if (this.historyMs.length > 15) this.historyMs.shift();
      if (this.historyMs.length >= 5) {
        const len = this.historyMs.length;
        this.scratchSorted.length = len;
        for (let i = 0; i < len; i += 1) this.scratchSorted[i] = this.historyMs[i]!;
        this.scratchSorted.sort((a, b) => a - b);
        const median = this.scratchSorted[len >> 1]!;
        if (Math.abs(median - 1000 / 60) <= 1.5) this.lockedVsyncMs = 1000 / 60;
        else if (Math.abs(median - 1000 / 90) <= 1.2) this.lockedVsyncMs = 1000 / 90;
        else if (Math.abs(median - 1000 / 120) <= 1.0) this.lockedVsyncMs = 1000 / 120;
        else if (Math.abs(median - 1000 / 144) <= 0.6) this.lockedVsyncMs = 1000 / 144;
        else if (Math.abs(median - 1000 / 240) <= 0.4) this.lockedVsyncMs = 1000 / 240;
        else if (Math.abs(median - 1000 / 30) <= 2.0) this.lockedVsyncMs = 1000 / 30;
        else this.lockedVsyncMs = clamp(median, 4.0, 35.0);
      }
    }

    const vsync = this.lockedVsyncMs;
    const clampedMs = Math.min(rawMs, MAX_WALK_DELTA_SEC * 1000);
    this.debtMs = clamp(this.debtMs + clampedMs, 0, vsync * 3.2);

    let outMs: number;
    if (this.debtMs < vsync * 0.35) {
      // Unpaired tiny delta with no buffered debt (never outrun wall-clock on high-Hz switch)
      outMs = this.debtMs;
    } else if (this.debtMs > vsync * 2.9) {
      // Real frame drop or GC hiccup: catch up gently (<= 1.35x vsync, zero 2x/3x teleport)
      outMs = Math.min(MAX_WALK_DELTA_SEC * 1000, vsync * 1.35);
    } else {
      outMs = vsync;
    }

    this.debtMs = Math.max(0, this.debtMs - outMs);
    return Math.min(MAX_WALK_DELTA_SEC, outMs / 1000);
  }
}

export const FIRST_PERSON_MIN_PITCH = (-65 * Math.PI) / 180;
export const FIRST_PERSON_MAX_PITCH = (75 * Math.PI) / 180;
export const THIRD_PERSON_MIN_PITCH = (-45 * Math.PI) / 180;
export const THIRD_PERSON_MAX_PITCH = (55 * Math.PI) / 180;

export const JOYSTICK_DEADZONE = 0.08;
export const MOUSE_LOOK_SENSITIVITY = 0.0024;
export const TOUCH_LOOK_DEG_PER_PX = 0.25;
export const TOUCH_LOOK_SENSITIVITY = (TOUCH_LOOK_DEG_PER_PX * Math.PI) / 180; // ~0.25 deg/px 1:1
export const LOOK_SENSITIVITY_STORAGE_KEY = "om_look_sensitivity_v1";
export const DEFAULT_LOOK_SENSITIVITY = 1.0;
export const CAMERA_VIEW_CHOICE_STORAGE_KEY = "om_camera_view_choice_v2";
export const DEFAULT_USER_CAMERA_MODE: CameraMode = "third";

/**
 * Loads ONLY an explicit user-chosen camera mode (`{ mode, userChosen: true }`).
 * Never lets an old automatically saved `"first"` setting override the `"third"` default.
 */
export function loadPreferredCameraMode(): CameraMode {
  if (typeof window === "undefined") return DEFAULT_USER_CAMERA_MODE;
  try {
    const raw = window.localStorage.getItem(CAMERA_VIEW_CHOICE_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_CAMERA_MODE;
    const parsed = JSON.parse(raw) as { mode?: unknown; userChosen?: unknown } | null;
    if (
      parsed &&
      parsed.userChosen === true &&
      (parsed.mode === "first" || parsed.mode === "third")
    ) {
      return parsed.mode;
    }
  } catch {
    // Ignore storage/parse errors
  }
  return DEFAULT_USER_CAMERA_MODE;
}

export function savePreferredCameraMode(mode: CameraMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CAMERA_VIEW_CHOICE_STORAGE_KEY,
      JSON.stringify({ mode, userChosen: true }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadLookSensitivity(): number {
  if (typeof window === "undefined") return DEFAULT_LOOK_SENSITIVITY;
  try {
    const raw = window.localStorage.getItem(LOOK_SENSITIVITY_STORAGE_KEY);
    if (raw !== null) {
      const n = Number.parseFloat(raw);
      if (Number.isFinite(n)) return clamp(n, 0.5, 2.0);
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_LOOK_SENSITIVITY;
}

export function saveLookSensitivity(multiplier: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LOOK_SENSITIVITY_STORAGE_KEY,
      String(Math.round(clamp(multiplier, 0.5, 2.0) * 100) / 100),
    );
  } catch {
    // Ignore storage errors
  }
}

export interface ServerCorrectionRecord {
  ts: number;
  sender: string;
  reason: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  distanceM: number;
  accepted: boolean;
}

export interface MovementIntent {
  /** -1 (left) to +1 (right) relative to camera facing */
  right: number;
  /** -1 (backward) to +1 (forward) relative to camera facing */
  forward: number;
  /** True when sprinting (desktop Shift only) */
  run: boolean;
}

/**
 * Pure input aggregator separating desktop keyboard/mouse from dual-pointer mobile touch controls
 * (virtual joystick pointerId + independent drag-to-look pointerId).
 */
export class WalkInputController {
  private readonly keys = new Set<string>();
  private joystickPointerId: number | null = null;
  private joystickX = 0; // -1..1 (right positive)
  private joystickY = 0; // -1..1 (forward positive)
  private lookPointerId: number | null = null;
  private lookIsTouch = false;
  private lastLookX = 0;
  private lastLookY = 0;
  private pendingYawDelta = 0;
  private pendingPitchDelta = 0;
  private carryLookYaw = 0;
  private carryLookPitch = 0;
  private readonly clearListeners = new Set<() => void>();

  onClear(listener: () => void): () => void {
    this.clearListeners.add(listener);
    return () => {
      this.clearListeners.delete(listener);
    };
  }

  setKey(key: string, down: boolean): void {
    const k = key.toLowerCase();
    if (
      k === "w" ||
      k === "a" ||
      k === "s" ||
      k === "d" ||
      k === "arrowup" ||
      k === "arrowdown" ||
      k === "arrowleft" ||
      k === "arrowright" ||
      k === "shift"
    ) {
      if (down) this.keys.add(k);
      else this.keys.delete(k);
    }
  }

  /**
   * Starts tracking the mobile virtual joystick on a dedicated pointerId.
   */
  startJoystick(pointerId: number, normRight: number, normForward: number): boolean {
    if (this.joystickPointerId !== null && this.joystickPointerId !== pointerId) {
      return false;
    }
    this.joystickPointerId = pointerId;
    this.updateJoystickVector(normRight, normForward);
    return true;
  }

  moveJoystick(pointerId: number, normRight: number, normForward: number): boolean {
    if (this.joystickPointerId !== pointerId) return false;
    this.updateJoystickVector(normRight, normForward);
    return true;
  }

  endJoystick(pointerId: number): boolean {
    if (this.joystickPointerId !== pointerId) return false;
    this.joystickPointerId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    return true;
  }

  private updateJoystickVector(rawRight: number, rawForward: number): void {
    const mag = Math.hypot(rawRight, rawForward);
    if (mag < JOYSTICK_DEADZONE) {
      this.joystickX = 0;
      this.joystickY = 0;
      return;
    }
    const clampedMag = Math.min(1, mag);
    const scale = (clampedMag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
    this.joystickX = (rawRight / mag) * scale;
    this.joystickY = (rawForward / mag) * scale;
  }

  getLookPointerId(): number | null {
    return this.lookPointerId;
  }

  getJoystickState(): { active: boolean; x: number; y: number; pointerId: number | null } {
    return {
      active: this.joystickPointerId !== null,
      x: this.joystickX,
      y: this.joystickY,
      pointerId: this.joystickPointerId,
    };
  }

  /**
   * Starts tracking an independent drag-to-look pointer (never steals the joystick pointer).
   */
  startLookDrag(pointerId: number, clientX: number, clientY: number, isTouch = false): boolean {
    if (pointerId === this.joystickPointerId) return false;
    if (this.lookPointerId !== null && this.lookPointerId !== pointerId) return false;
    this.lookPointerId = pointerId;
    this.lookIsTouch = isTouch;
    this.lastLookX = clientX;
    this.lastLookY = clientY;
    return true;
  }

  moveLookDrag(
    pointerId: number,
    clientX: number,
    clientY: number,
    sensitivity = TOUCH_LOOK_SENSITIVITY,
  ): boolean {
    if (this.lookPointerId !== pointerId) return false;
    const dx = clientX - this.lastLookX;
    const dy = clientY - this.lastLookY;
    this.lastLookX = clientX;
    this.lastLookY = clientY;
    this.addLookPixels(dx, dy, sensitivity);
    return true;
  }

  endLookDrag(pointerId: number): boolean {
    if (this.lookPointerId !== pointerId) return false;
    this.lookPointerId = null;
    this.lookIsTouch = false;
    return true;
  }

  /**
   * Adds raw mouse movementX / movementY (pointer-lock) or drag pixel deltas.
   * Dragging/moving right turns camera clockwise (-yaw); moving up pitches camera up (+pitch).
   */
  addLookPixels(dx: number, dy: number, sensitivity = MOUSE_LOOK_SENSITIVITY): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.pendingYawDelta -= dx * sensitivity;
    this.pendingPitchDelta -= dy * sensitivity;
  }

  private readonly scratchLookDelta = { yawDelta: 0, pitchDelta: 0 };
  private readonly scratchIntent: MovementIntent = { right: 0, forward: 0, run: false };

  consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    const res = this.consumeLookDeltaInPlace();
    return { yawDelta: res.yawDelta, pitchDelta: res.pitchDelta };
  }

  /**
   * Zero-allocation look delta consumer for per-frame useFrame loop.
   * During active touch drags, applies a 2-tap half-frame (8.3 ms) anti-aliasing split
   * (`0.5 * pending + carry`) to eliminate Android Chrome touch-vs-rAF 0x/2x phase judder
   * while preserving exact 1:1 total rotation and instant stop on finger lift (zero coasting).
   */
  consumeLookDeltaInPlace(): { yawDelta: number; pitchDelta: number } {
    if (this.lookPointerId !== null && this.lookIsTouch) {
      const halfYaw = this.pendingYawDelta * 0.5;
      const halfPitch = this.pendingPitchDelta * 0.5;
      this.scratchLookDelta.yawDelta = this.carryLookYaw + halfYaw;
      this.scratchLookDelta.pitchDelta = this.carryLookPitch + halfPitch;
      this.carryLookYaw = halfYaw;
      this.carryLookPitch = halfPitch;
    } else {
      this.scratchLookDelta.yawDelta = this.pendingYawDelta + this.carryLookYaw;
      this.scratchLookDelta.pitchDelta = this.pendingPitchDelta + this.carryLookPitch;
      this.carryLookYaw = 0;
      this.carryLookPitch = 0;
    }
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;
    return this.scratchLookDelta;
  }

  isJoystickDriving(): boolean {
    return this.joystickPointerId !== null && (this.joystickX !== 0 || this.joystickY !== 0);
  }

  getMovementIntent(): MovementIntent {
    const res = this.getMovementIntentInPlace();
    return { right: res.right, forward: res.forward, run: res.run };
  }

  /** Zero-allocation movement intent reader for per-frame useFrame loop. */
  getMovementIntentInPlace(): MovementIntent {
    const keyRight =
      (this.keys.has("d") || this.keys.has("arrowright") ? 1 : 0) -
      (this.keys.has("a") || this.keys.has("arrowleft") ? 1 : 0);
    const keyForward =
      (this.keys.has("w") || this.keys.has("arrowup") ? 1 : 0) -
      (this.keys.has("s") || this.keys.has("arrowdown") ? 1 : 0);

    let right = keyRight + this.joystickX;
    let forward = keyForward + this.joystickY;
    const mag = Math.hypot(right, forward);
    if (mag > 1) {
      right /= mag;
      forward /= mag;
    }

    this.scratchIntent.right = right;
    this.scratchIntent.forward = forward;
    this.scratchIntent.run = this.keys.has("shift");
    return this.scratchIntent;
  }

  clearAll(): void {
    this.keys.clear();
    this.joystickPointerId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    this.lookPointerId = null;
    this.lookIsTouch = false;
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;
    this.carryLookYaw = 0;
    this.carryLookPitch = 0;
    for (const listener of this.clearListeners) {
      listener();
    }
  }
}

export interface WalkStepSnapshot {
  playerPos: Vec3Tuple;
  /** Instantaneous horizontal velocity in m/s (zero when idle) for low-latency multiplayer sync. */
  playerVel: { x: number; z: number };
  characterRotYRad: number;
  cameraPos: Vec3Tuple;
  cameraLookAt: Vec3Tuple;
  cameraMode: CameraMode;
  cameraBlend: number; // 0 = first-person, 1 = third-person
  showCharacter: boolean;
  cameraYawRad: number;
  cameraPitchRad: number;
  springDistance: number;
  cameraObstructed: boolean;
  actualSpeed: number;
  isRunning: boolean;
  collided: boolean;
  hitIds: string[];
}

/**
 * Pure single-player movement, collision, and dual first/third-person spring-arm camera controller.
 * Driven inside R3F useFrame with zero per-frame React state updates.
 */
export class WalkController {
  private x: number;
  private z: number;
  private cameraYawRad: number;
  private cameraPitchRad = 0;
  private characterRotYDeg: number;
  private cameraMode: CameraMode;
  private cameraBlend: number;
  private thirdPersonDist = THIRD_PERSON_TARGET_DIST;
  private thirdPersonPivotY = THIRD_PERSON_PIVOT_Y;
  private thirdPersonLookOffsetY = 0.1;
  private smoothedSpringDist = THIRD_PERSON_TARGET_DIST;
  private springExpandHoldRemainingSec = 0;
  private currentSpeed = 0;
  private lastMoveDirX = 0;
  private lastMoveDirZ = 0;
  private correctionActive = false;
  private correctionElapsedSec = 0;
  private correctionStartX = 0;
  private correctionStartZ = 0;
  private correctionTargetX = 0;
  private correctionTargetZ = 0;
  private readonly correctionLog: ServerCorrectionRecord[] = [];
  private readonly scratchCapsuleOut: CapsuleResolveInPlaceOut = {
    x: 0,
    z: 0,
    collided: false,
    hitIds: [],
  };
  private readonly scratchSpringOut: SpringArmResolveInPlaceOut = {
    x: 0,
    y: 0,
    z: 0,
    distance: 0,
    obstructed: false,
    hitId: null,
  };
  private lastSnapshot: WalkStepSnapshot;

  constructor(initial: { x: number; z: number; yawRad?: number; mode?: CameraMode }) {
    this.x = initial.x;
    this.z = initial.z;
    this.cameraYawRad = normalizeAngleRad(initial.yawRad ?? 0);
    // Character mesh faces +Z locally; camera yaw=0 faces -Z => characterRotY = yaw + PI
    this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    this.cameraMode = initial.mode ?? "first";
    this.cameraBlend = this.cameraMode === "third" ? 1 : 0;
    this.lastSnapshot = {
      playerPos: { x: this.x, y: 0, z: this.z },
      playerVel: { x: 0, z: 0 },
      characterRotYRad: (this.characterRotYDeg * Math.PI) / 180,
      cameraPos: { x: this.x, y: FIRST_PERSON_EYE_Y, z: this.z },
      cameraLookAt: { x: this.x, y: FIRST_PERSON_EYE_Y, z: this.z - 4 },
      cameraMode: this.cameraMode,
      cameraBlend: this.cameraBlend,
      showCharacter: this.cameraBlend >= 0.25,
      cameraYawRad: this.cameraYawRad,
      cameraPitchRad: this.cameraPitchRad,
      springDistance: this.thirdPersonDist,
      cameraObstructed: false,
      actualSpeed: 0,
      isRunning: false,
      collided: false,
      hitIds: [],
    };
    this.updateSnapshotInPlace(0, false, false, [], 0, 0, 0);
  }

  /**
   * Evaluates a server-sent correction against Section 3 rules:
   * - Never moves the local player during normal play.
   * - Applies ONLY if distance exceeds 2.0 m OR current local position violates a wall rule,
   *   blending smoothly over 200 ms instead of snapping backwards.
   */
  applyServerCorrection(
    targetX: number,
    targetZ: number,
    sender: string,
    reason: string,
    colliders: readonly MuseumCollider[],
  ): boolean {
    const distanceM = Math.hypot(targetX - this.x, targetZ - this.z);
    const wallBroken = isCapsulePenetratingColliders(
      this.x,
      this.z,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
      0,
    );
    const accepted = distanceM > SERVER_CORRECTION_THRESHOLD_M || wallBroken;
    this.correctionLog.push({
      ts: Date.now(),
      sender,
      reason,
      fromX: Number(this.x.toFixed(3)),
      fromZ: Number(this.z.toFixed(3)),
      toX: Number(targetX.toFixed(3)),
      toZ: Number(targetZ.toFixed(3)),
      distanceM: Number(distanceM.toFixed(3)),
      accepted,
    });
    if (this.correctionLog.length > 50) {
      this.correctionLog.shift();
    }
    if (!accepted) return false;
    this.correctionActive = true;
    this.correctionElapsedSec = 0;
    this.correctionStartX = this.x;
    this.correctionStartZ = this.z;
    this.correctionTargetX = targetX;
    this.correctionTargetZ = targetZ;
    return true;
  }

  getCorrectionLog(): readonly ServerCorrectionRecord[] {
    return this.correctionLog;
  }

  /**
   * Cleanly resets player position, facing, pitch, and camera blend when entering a new museum.
   */
  resetPose(pose: {
    x: number;
    z: number;
    yawRad: number;
    pitchRad?: number;
    mode?: CameraMode;
  }): WalkStepSnapshot {
    this.x = pose.x;
    this.z = pose.z;
    this.currentSpeed = 0;
    this.lastMoveDirX = 0;
    this.lastMoveDirZ = 0;
    this.springExpandHoldRemainingSec = 0;
    this.correctionActive = false;
    this.cameraYawRad = normalizeAngleRad(pose.yawRad);
    if (pose.mode) {
      this.cameraMode = pose.mode;
    }
    this.cameraPitchRad = this.clampPitchForMode(pose.pitchRad ?? 0, this.cameraMode);
    this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    this.cameraBlend = this.cameraMode === "third" ? 1 : 0;
    this.smoothedSpringDist = this.thirdPersonDist;
    this.scratchCapsuleOut.hitIds.length = 0;
    this.updateSnapshotInPlace(0, false, false, [], 0, 0, 0);
    return this.cloneSnapshot();
  }

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    // Preserve player position and camera yaw; clamp pitch safely for target mode
    this.cameraPitchRad = this.clampPitchForMode(this.cameraPitchRad, mode);
  }

  toggleCameraMode(): CameraMode {
    const next: CameraMode = this.cameraMode === "first" ? "third" : "first";
    this.setCameraMode(next);
    return next;
  }

  /**
   * Tunes third-person framing responsively for landscape phones vs desktop
   * while preserving all spring-arm collision protections.
   */
  setThirdPersonFraming(options: {
    distance: number;
    pivotY: number;
    lookOffsetY: number;
  }): void {
    this.thirdPersonDist = clamp(options.distance, 1.8, 4.5);
    this.thirdPersonPivotY = clamp(options.pivotY, 1.1, 1.7);
    this.thirdPersonLookOffsetY = clamp(options.lookOffsetY, -0.4, 0.3);
    this.smoothedSpringDist = Math.min(this.smoothedSpringDist, this.thirdPersonDist);
  }

  private clampPitchForMode(pitch: number, mode: CameraMode): number {
    if (mode === "first") {
      return clamp(pitch, FIRST_PERSON_MIN_PITCH, FIRST_PERSON_MAX_PITCH);
    }
    return clamp(pitch, THIRD_PERSON_MIN_PITCH, THIRD_PERSON_MAX_PITCH);
  }

  /**
   * Zero-allocation per-frame step for R3F `useFrame`: updates internal snapshot in place
   * with 50 ms delta cap, smooth 100 ms joystick acceleration, and 200 ms server correction blend.
   */
  stepInPlace(
    deltaSec: number,
    input: WalkInputController,
    colliders: readonly MuseumCollider[],
  ): WalkStepSnapshot {
    const dt = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, MAX_WALK_DELTA_SEC);

    // 1. Apply camera look deltas & clamp vertical pitch (always wrap yaw to [-PI, PI))
    const lookDelta =
      typeof input.consumeLookDeltaInPlace === "function"
        ? input.consumeLookDeltaInPlace()
        : input.consumeLookDelta();
    this.cameraYawRad = normalizeAngleRad(this.cameraYawRad + lookDelta.yawDelta);
    this.cameraPitchRad = this.clampPitchForMode(
      this.cameraPitchRad + lookDelta.pitchDelta,
      this.cameraMode,
    );

    // 2. Compute camera-relative horizontal movement:
    // - Starts on the very next frame, reaches full speed in 80 ms, stops cleanly in 60 ms.
    // - Zero direction inertia (instant direction tracking); walking ~2.5 m/s, full joystick ~3.5 m/s.
    const intent =
      typeof input.getMovementIntentInPlace === "function"
        ? input.getMovementIntentInPlace()
        : input.getMovementIntent();
    const sinY = Math.sin(this.cameraYawRad);
    const cosY = Math.cos(this.cameraYawRad);

    const rawWorldX = -sinY * intent.forward + cosY * intent.right;
    const rawWorldZ = -cosY * intent.forward - sinY * intent.right;
    const moveMag = Math.hypot(rawWorldX, rawWorldZ);

    const joystickActive =
      typeof input.isJoystickDriving === "function" ? input.isJoystickDriving() : false;
    const baseMaxSpeed = intent.run
      ? RUN_SPEED_MPS
      : joystickActive
        ? JOYSTICK_MAX_SPEED_MPS
        : WALK_SPEED_MPS;

    let moveVelX = 0;
    let moveVelZ = 0;
    const accelRate = baseMaxSpeed / JOYSTICK_ACCEL_SEC;
    const decelRate = Math.max(JOYSTICK_MAX_SPEED_MPS, this.currentSpeed, baseMaxSpeed) / MOVE_STOP_SEC;
    if (moveMag > 1e-4) {
      // Slew-rate speed envelope: reaches full speed in 80 ms on instant push, tracks gradual
      // analog thumb motion 1:1 with zero double-ramp lag, and tracks direction instantaneously.
      const dirX = rawWorldX / moveMag;
      const dirZ = rawWorldZ / moveMag;
      const targetSpeed = Math.min(1, moveMag) * baseMaxSpeed;
      if (targetSpeed > this.currentSpeed) {
        this.currentSpeed = Math.min(targetSpeed, this.currentSpeed + accelRate * dt);
      } else {
        this.currentSpeed = Math.max(targetSpeed, this.currentSpeed - decelRate * dt);
      }
      this.lastMoveDirX = dirX;
      this.lastMoveDirZ = dirZ;
      moveVelX = dirX * this.currentSpeed;
      moveVelZ = dirZ * this.currentSpeed;
    } else if (this.currentSpeed > 0) {
      // Crisp 60 ms stop ramp (no floaty inertia)
      this.currentSpeed = Math.max(0, this.currentSpeed - decelRate * dt);
      if (this.currentSpeed > 1e-4) {
        moveVelX = this.lastMoveDirX * this.currentSpeed;
        moveVelZ = this.lastMoveDirZ * this.currentSpeed;
      } else {
        this.currentSpeed = 0;
      }
    }

    let desiredX = this.x + moveVelX * dt;
    let desiredZ = this.z + moveVelZ * dt;

    // Optional 200ms smooth blend ONLY when an accepted server correction (> 2 m or wall rule broken) is active
    if (this.correctionActive) {
      this.correctionElapsedSec += dt;
      const t = Math.min(1, this.correctionElapsedSec / SERVER_CORRECTION_BLEND_SEC);
      const blendedX = this.correctionStartX + (this.correctionTargetX - this.correctionStartX) * t;
      const blendedZ = this.correctionStartZ + (this.correctionTargetZ - this.correctionStartZ) * t;
      desiredX = blendedX + moveVelX * dt;
      desiredZ = blendedZ + moveVelZ * dt;
      this.correctionStartX += moveVelX * dt;
      this.correctionStartZ += moveVelZ * dt;
      this.correctionTargetX += moveVelX * dt;
      this.correctionTargetZ += moveVelZ * dt;
      if (t >= 1) {
        this.correctionActive = false;
      }
    }

    // 3. Zero-allocation capsule-vs-OBB wall collision & sliding
    const prevX = this.x;
    const prevZ = this.z;
    const resolved = resolveCapsuleMovementInPlace(
      this.scratchCapsuleOut,
      this.x,
      this.z,
      desiredX,
      desiredZ,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
      0,
    );
    this.x = resolved.x;
    this.z = resolved.z;

    const actualDx = this.x - prevX;
    const actualDz = this.z - prevZ;
    const actualDist = Math.hypot(actualDx, actualDz);
    const actualSpeed = dt > 1e-5 ? actualDist / dt : 0;
    const velX = dt > 1e-5 ? actualDx / dt : 0;
    const velZ = dt > 1e-5 ? actualDz / dt : 0;
    const isRunning = intent.run && actualSpeed > WALK_SPEED_MPS * 1.1;

    // 4. Update character facing orientation (normalized to [-180, 180))
    if (this.cameraMode === "first") {
      this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    } else if (moveMag > 0.05) {
      const targetFacingDeg = (Math.atan2(rawWorldX, rawWorldZ) * 180) / Math.PI;
      const turnAlpha = 1 - Math.exp(-14 * dt);
      this.characterRotYDeg = normalizeAngleDeg(
        lerpAngleDeg(this.characterRotYDeg, targetFacingDeg, turnAlpha),
      );
    }

    // 5. Smooth first-person <-> third-person transition blend
    const targetBlend = this.cameraMode === "third" ? 1 : 0;
    const blendAlpha = 1 - Math.exp(-12 * dt);
    this.cameraBlend += (targetBlend - this.cameraBlend) * blendAlpha;
    if (Math.abs(targetBlend - this.cameraBlend) < 0.002) {
      this.cameraBlend = targetBlend;
    }

    // 6. Update snapshot in place with volume-aware third-person spring-arm collision
    this.updateSnapshotInPlace(
      dt,
      isRunning,
      resolved.collided,
      colliders,
      actualSpeed,
      velX,
      velZ,
    );
    return this.lastSnapshot;
  }

  /**
   * Snapshot-safe step returning an immutable copy (used by unit tests comparing consecutive frames).
   */
  step(
    deltaSec: number,
    input: WalkInputController,
    colliders: readonly MuseumCollider[],
  ): WalkStepSnapshot {
    this.stepInPlace(deltaSec, input, colliders);
    return this.cloneSnapshot();
  }

  private cloneSnapshot(): WalkStepSnapshot {
    const s = this.lastSnapshot;
    return {
      playerPos: { x: s.playerPos.x, y: s.playerPos.y, z: s.playerPos.z },
      playerVel: { x: s.playerVel.x, z: s.playerVel.z },
      characterRotYRad: s.characterRotYRad,
      cameraPos: { x: s.cameraPos.x, y: s.cameraPos.y, z: s.cameraPos.z },
      cameraLookAt: { x: s.cameraLookAt.x, y: s.cameraLookAt.y, z: s.cameraLookAt.z },
      cameraMode: s.cameraMode,
      cameraBlend: s.cameraBlend,
      showCharacter: s.showCharacter,
      cameraYawRad: s.cameraYawRad,
      cameraPitchRad: s.cameraPitchRad,
      springDistance: s.springDistance,
      cameraObstructed: s.cameraObstructed,
      actualSpeed: s.actualSpeed,
      isRunning: s.isRunning,
      collided: s.collided,
      hitIds: [...s.hitIds],
    };
  }

  private updateSnapshotInPlace(
    dt: number,
    isRunning: boolean,
    collided: boolean,
    colliders: readonly MuseumCollider[],
    actualSpeed = 0,
    velX = 0,
    velZ = 0,
  ): void {
    const sinY = Math.sin(this.cameraYawRad);
    const cosY = Math.cos(this.cameraYawRad);
    const sinP = Math.sin(this.cameraPitchRad);
    const cosP = Math.cos(this.cameraPitchRad);

    const lookDirX = -sinY * cosP;
    const lookDirY = sinP;
    const lookDirZ = -cosY * cosP;

    const fpPosX = this.x;
    const fpPosY = FIRST_PERSON_EYE_Y;
    const fpPosZ = this.z;
    const fpLookX = fpPosX + lookDirX * 4;
    const fpLookY = fpPosY + lookDirY * 4;
    const fpLookZ = fpPosZ + lookDirZ * 4;

    const tpPivotX = this.x;
    const tpPivotY = this.thirdPersonPivotY;
    const tpPivotZ = this.z;

    let tpPosX = tpPivotX;
    let tpPosY = tpPivotY;
    let tpPosZ = tpPivotZ;
    let clampedDist = this.thirdPersonDist;
    let obstructed = false;

    // Skip 3P spring-arm raycasts completely when pure first-person (saves CPU every frame!)
    if (this.cameraBlend > 0.001 || this.cameraMode === "third") {
      const tpResolved = resolveSpringArmCameraInPlace(
        this.scratchSpringOut,
        tpPivotX,
        tpPivotY,
        tpPivotZ,
        tpPivotX - lookDirX * this.thirdPersonDist,
        tpPivotY - lookDirY * this.thirdPersonDist,
        tpPivotZ - lookDirZ * this.thirdPersonDist,
        CAMERA_COLLISION_RADIUS,
        colliders,
        CAMERA_MIN_Y,
        true,
      );

      // Anchor (`pivot`) follows playerPos 1:1 on EVERY frame; pull in immediately on real
      // structural walls (zero wall clipping), then hold 180 ms and glide smoothly back out
      // so corners never bounce in/out or snap backwards.
      const targetDist = Math.min(this.thirdPersonDist, tpResolved.distance);
      if (targetDist < this.smoothedSpringDist - 1e-4) {
        this.smoothedSpringDist = targetDist;
        this.springExpandHoldRemainingSec = SPRING_EXPAND_HOLD_SEC;
      } else if (targetDist > this.smoothedSpringDist + 1e-4) {
        if (this.springExpandHoldRemainingSec > 0) {
          this.springExpandHoldRemainingSec = Math.max(0, this.springExpandHoldRemainingSec - dt);
        } else {
          // Gentle, bounce-free return back to full arm length (<= 6cm/frame, zero backward snap!)
          const expandStep = (targetDist - this.smoothedSpringDist) * (1 - Math.exp(-5.5 * Math.max(dt, 1 / 60)));
          this.smoothedSpringDist = Math.min(targetDist, this.smoothedSpringDist + Math.min(0.06, expandStep));
        }
      }

      const resolvedDx = tpResolved.x - tpPivotX;
      const resolvedDy = tpResolved.y - tpPivotY;
      const resolvedDz = tpResolved.z - tpPivotZ;
      const resolvedLen = Math.hypot(resolvedDx, resolvedDy, resolvedDz);
      clampedDist = this.smoothedSpringDist;
      obstructed = tpResolved.obstructed;

      if (resolvedLen > 1e-5) {
        tpPosX = tpPivotX + (resolvedDx / resolvedLen) * clampedDist;
        tpPosY = Math.max(CAMERA_MIN_Y, tpPivotY + (resolvedDy / resolvedLen) * clampedDist);
        tpPosZ = tpPivotZ + (resolvedDz / resolvedLen) * clampedDist;
      } else {
        tpPosX = tpPivotX - lookDirX * clampedDist;
        tpPosY = Math.max(CAMERA_MIN_Y, tpPivotY - lookDirY * clampedDist);
        tpPosZ = tpPivotZ - lookDirZ * clampedDist;
      }
    }

    const tpLookX = tpPivotX + lookDirX * 2.5;
    const tpLookY = tpPivotY + this.thirdPersonLookOffsetY + lookDirY * 2.0;
    const tpLookZ = tpPivotZ + lookDirZ * 2.5;

    const b = this.cameraBlend;
    const snap = this.lastSnapshot;
    snap.playerPos.x = this.x;
    snap.playerPos.y = 0;
    snap.playerPos.z = this.z;
    snap.playerVel.x = velX;
    snap.playerVel.z = velZ;
    snap.characterRotYRad = (this.characterRotYDeg * Math.PI) / 180;
    snap.cameraPos.x = fpPosX + (tpPosX - fpPosX) * b;
    snap.cameraPos.y = fpPosY + (tpPosY - fpPosY) * b;
    snap.cameraPos.z = fpPosZ + (tpPosZ - fpPosZ) * b;
    snap.cameraLookAt.x = fpLookX + (tpLookX - fpLookX) * b;
    snap.cameraLookAt.y = fpLookY + (tpLookY - fpLookY) * b;
    snap.cameraLookAt.z = fpLookZ + (tpLookZ - fpLookZ) * b;
    snap.cameraMode = this.cameraMode;
    snap.cameraBlend = b;
    snap.showCharacter = b >= 0.25;
    snap.cameraYawRad = this.cameraYawRad;
    snap.cameraPitchRad = this.cameraPitchRad;
    snap.springDistance = clampedDist;
    snap.cameraObstructed = obstructed;
    snap.actualSpeed = actualSpeed;
    snap.isRunning = isRunning;
    snap.collided = collided;
    snap.hitIds = this.scratchCapsuleOut.hitIds;
  }

  getSnapshot(): WalkStepSnapshot {
    return this.lastSnapshot;
  }
}
