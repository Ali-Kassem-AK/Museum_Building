import { normalizeAngleDeg, type MuseumCollider } from "@our-museum/shared";
import { clamp, lerpAngleDeg } from "../spikes/movementEngine.js";
import { resolveCapsuleMovement, resolveSpringArmCamera, type Vec3Tuple } from "./collision.js";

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
export const WALK_SPEED_MPS = 2.8;
export const RUN_SPEED_MPS = 5.0;
export const FIRST_PERSON_EYE_Y = 1.56;
export const THIRD_PERSON_PIVOT_Y = 1.44;
export const THIRD_PERSON_TARGET_DIST = 3.2;
export const CAMERA_COLLISION_RADIUS = 0.24;
export const CAMERA_MIN_Y = 0.35;
export const MAX_WALK_DELTA_SEC = 0.1;

export const FIRST_PERSON_MIN_PITCH = (-65 * Math.PI) / 180;
export const FIRST_PERSON_MAX_PITCH = (75 * Math.PI) / 180;
export const THIRD_PERSON_MIN_PITCH = (-45 * Math.PI) / 180;
export const THIRD_PERSON_MAX_PITCH = (55 * Math.PI) / 180;

export const JOYSTICK_DEADZONE = 0.12;
export const MOUSE_LOOK_SENSITIVITY = 0.0024;
export const TOUCH_LOOK_SENSITIVITY = 0.0052;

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
  private lastLookX = 0;
  private lastLookY = 0;
  private pendingYawDelta = 0;
  private pendingPitchDelta = 0;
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
  startLookDrag(pointerId: number, clientX: number, clientY: number): boolean {
    if (pointerId === this.joystickPointerId) return false;
    if (this.lookPointerId !== null && this.lookPointerId !== pointerId) return false;
    this.lookPointerId = pointerId;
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

  consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    const yawDelta = this.pendingYawDelta;
    const pitchDelta = this.pendingPitchDelta;
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;
    return { yawDelta, pitchDelta };
  }

  getMovementIntent(): MovementIntent {
    const keyRight =
      (this.keys.has("d") || this.keys.has("arrowright") ? 1 : 0) -
      (this.keys.has("a") || this.keys.has("arrowleft") ? 1 : 0);
    const keyForward =
      (this.keys.has("w") || this.keys.has("arrowup") ? 1 : 0) -
      (this.keys.has("s") || this.keys.has("arrowdown") ? 1 : 0);

    // Combine keyboard + joystick, preserving normalized length <= 1
    let right = keyRight + this.joystickX;
    let forward = keyForward + this.joystickY;
    const mag = Math.hypot(right, forward);
    if (mag > 1) {
      right /= mag;
      forward /= mag;
    }

    const run = this.keys.has("shift");

    return { right, forward, run };
  }

  clearAll(): void {
    this.keys.clear();
    this.joystickPointerId = null;
    this.joystickX = 0;
    this.joystickY = 0;
    this.lookPointerId = null;
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;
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
  private lastSnapshot: WalkStepSnapshot;

  constructor(initial: { x: number; z: number; yawRad?: number; mode?: CameraMode }) {
    this.x = initial.x;
    this.z = initial.z;
    this.cameraYawRad = normalizeAngleRad(initial.yawRad ?? 0);
    // Character mesh faces +Z locally; camera yaw=0 faces -Z => characterRotY = yaw + PI
    this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    this.cameraMode = initial.mode ?? "first";
    this.cameraBlend = this.cameraMode === "third" ? 1 : 0;
    this.lastSnapshot = this.buildSnapshot(0, false, false, [], [], 0, 0, 0);
  }

  /**
   * Cleanly resets player position, facing, pitch, and camera blend when switching
   * between the Phase 1 test room and a generated museum layout.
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
    this.cameraYawRad = normalizeAngleRad(pose.yawRad);
    if (pose.mode) {
      this.cameraMode = pose.mode;
    }
    this.cameraPitchRad = this.clampPitchForMode(pose.pitchRad ?? 0, this.cameraMode);
    this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    this.cameraBlend = this.cameraMode === "third" ? 1 : 0;
    this.smoothedSpringDist = this.thirdPersonDist;
    this.lastSnapshot = this.buildSnapshot(0, false, false, [], [], 0, 0, 0);
    return this.lastSnapshot;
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
  }

  private clampPitchForMode(pitch: number, mode: CameraMode): number {
    if (mode === "first") {
      return clamp(pitch, FIRST_PERSON_MIN_PITCH, FIRST_PERSON_MAX_PITCH);
    }
    return clamp(pitch, THIRD_PERSON_MIN_PITCH, THIRD_PERSON_MAX_PITCH);
  }

  step(
    deltaSec: number,
    input: WalkInputController,
    colliders: readonly MuseumCollider[],
  ): WalkStepSnapshot {
    const dt = clamp(Number.isFinite(deltaSec) ? deltaSec : 0, 0, MAX_WALK_DELTA_SEC);

    // 1. Apply camera look deltas & clamp vertical pitch (always wrap yaw to [-PI, PI))
    const { yawDelta, pitchDelta } = input.consumeLookDelta();
    this.cameraYawRad = normalizeAngleRad(this.cameraYawRad + yawDelta);
    this.cameraPitchRad = this.clampPitchForMode(
      this.cameraPitchRad + pitchDelta,
      this.cameraMode,
    );

    // 2. Compute camera-relative horizontal movement
    const intent = input.getMovementIntent();
    const sinY = Math.sin(this.cameraYawRad);
    const cosY = Math.cos(this.cameraYawRad);

    // yaw=0 => forward=(0, -1), right=(1, 0)
    const moveWorldX = -sinY * intent.forward + cosY * intent.right;
    const moveWorldZ = -cosY * intent.forward - sinY * intent.right;
    const moveMag = Math.hypot(moveWorldX, moveWorldZ);

    const maxSpeed = intent.run ? RUN_SPEED_MPS : WALK_SPEED_MPS;
    const desiredDx = moveWorldX * maxSpeed * dt;
    const desiredDz = moveWorldZ * maxSpeed * dt;

    // 3. Capsule-vs-OBB wall collision & sliding
    const prevX = this.x;
    const prevZ = this.z;
    const resolved = resolveCapsuleMovement(
      this.x,
      this.z,
      this.x + desiredDx,
      this.z + desiredDz,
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

    // 4. Update character facing orientation (always normalized to [-180, 180) so turns never overflow)
    if (this.cameraMode === "first") {
      // In first-person, keep character aligned with camera yaw so switching to 3P preserves orientation
      this.characterRotYDeg = normalizeAngleDeg(((this.cameraYawRad + Math.PI) * 180) / Math.PI);
    } else if (moveMag > 0.05) {
      const targetFacingDeg = (Math.atan2(moveWorldX, moveWorldZ) * 180) / Math.PI;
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

    // 6. Compute camera pose with volume-aware third-person spring-arm collision
    this.lastSnapshot = this.buildSnapshot(
      dt,
      isRunning,
      resolved.collided,
      resolved.hitIds,
      colliders,
      actualSpeed,
      velX,
      velZ,
    );
    return this.lastSnapshot;
  }

  private buildSnapshot(
    dt: number,
    isRunning: boolean,
    collided: boolean,
    hitIds: string[],
    colliders: readonly MuseumCollider[],
    actualSpeed = 0,
    velX = 0,
    velZ = 0,
  ): WalkStepSnapshot {
    const sinY = Math.sin(this.cameraYawRad);
    const cosY = Math.cos(this.cameraYawRad);
    const sinP = Math.sin(this.cameraPitchRad);
    const cosP = Math.cos(this.cameraPitchRad);

    // Forward look vector from yaw & pitch (yaw=0, pitch=0 => (0, 0, -1))
    const lookDirX = -sinY * cosP;
    const lookDirY = sinP;
    const lookDirZ = -cosY * cosP;

    // First-person eye pose
    const fpPos: Vec3Tuple = { x: this.x, y: FIRST_PERSON_EYE_Y, z: this.z };
    const fpLookAt: Vec3Tuple = {
      x: fpPos.x + lookDirX * 4,
      y: fpPos.y + lookDirY * 4,
      z: fpPos.z + lookDirZ * 4,
    };

    // Third-person spring-arm pose (volume-aware collision against all walls, corners & ceiling)
    const tpPivot: Vec3Tuple = { x: this.x, y: this.thirdPersonPivotY, z: this.z };
    const tpDesired: Vec3Tuple = {
      x: tpPivot.x - lookDirX * this.thirdPersonDist,
      y: tpPivot.y - lookDirY * this.thirdPersonDist,
      z: tpPivot.z - lookDirZ * this.thirdPersonDist,
    };

    const tpResolved = resolveSpringArmCamera(
      tpPivot,
      tpDesired,
      CAMERA_COLLISION_RADIUS,
      colliders,
      CAMERA_MIN_Y,
    );

    // Snap IN immediately on obstruction (zero wall clipping frames); ease OUT smoothly when clear
    if (tpResolved.distance < this.smoothedSpringDist || dt <= 0) {
      this.smoothedSpringDist = tpResolved.distance;
    } else {
      const recoverAlpha = 1 - Math.exp(-8 * dt);
      this.smoothedSpringDist += (tpResolved.distance - this.smoothedSpringDist) * recoverAlpha;
    }

    // Recompute smoothed 3P camera position along resolved direction, clamped safely inside hit point
    const resolvedDx = tpResolved.x - tpPivot.x;
    const resolvedDy = tpResolved.y - tpPivot.y;
    const resolvedDz = tpResolved.z - tpPivot.z;
    const resolvedLen = Math.hypot(resolvedDx, resolvedDy, resolvedDz);
    const clampedDist = Math.min(this.smoothedSpringDist, resolvedLen);

    const tpPos: Vec3Tuple =
      resolvedLen > 1e-5
        ? {
            x: tpPivot.x + (resolvedDx / resolvedLen) * clampedDist,
            y: Math.max(CAMERA_MIN_Y, tpPivot.y + (resolvedDy / resolvedLen) * clampedDist),
            z: tpPivot.z + (resolvedDz / resolvedLen) * clampedDist,
          }
        : tpPivot;

    // Look slightly ahead of the character with responsive vertical offset for clean full-body framing
    const tpLookAt: Vec3Tuple = {
      x: tpPivot.x + lookDirX * 2.5,
      y: tpPivot.y + this.thirdPersonLookOffsetY + lookDirY * 2.0,
      z: tpPivot.z + lookDirZ * 2.5,
    };

    const b = this.cameraBlend;
    const cameraPos: Vec3Tuple = {
      x: fpPos.x + (tpPos.x - fpPos.x) * b,
      y: fpPos.y + (tpPos.y - fpPos.y) * b,
      z: fpPos.z + (tpPos.z - fpPos.z) * b,
    };
    const cameraLookAt: Vec3Tuple = {
      x: fpLookAt.x + (tpLookAt.x - fpLookAt.x) * b,
      y: fpLookAt.y + (tpLookAt.y - fpLookAt.y) * b,
      z: fpLookAt.z + (tpLookAt.z - fpLookAt.z) * b,
    };

    return {
      playerPos: { x: this.x, y: 0, z: this.z },
      playerVel: { x: velX, z: velZ },
      characterRotYRad: (this.characterRotYDeg * Math.PI) / 180,
      cameraPos,
      cameraLookAt,
      cameraMode: this.cameraMode,
      cameraBlend: b,
      showCharacter: b >= 0.25,
      cameraYawRad: this.cameraYawRad,
      cameraPitchRad: this.cameraPitchRad,
      springDistance: clampedDist,
      cameraObstructed: tpResolved.obstructed,
      actualSpeed,
      isRunning,
      collided,
      hitIds,
    };
  }

  getSnapshot(): WalkStepSnapshot {
    return this.lastSnapshot;
  }
}
