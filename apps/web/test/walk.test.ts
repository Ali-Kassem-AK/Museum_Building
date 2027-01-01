import { describe, expect, it } from "vitest";
import { ColliderSchema, type MuseumCollider } from "@our-museum/shared";
import { CharacterAnimator } from "../src/walk/characterAnimation.js";
import { resolveCapsuleMovement, resolveSpringArmCamera } from "../src/walk/collision.js";
import { PHASE1_TEST_ROOM } from "../src/walk/testRoomFixture.js";
import { WalkAudioEngine, type AudioContextLike } from "../src/walk/walkAudio.js";
import { formatWalkReport } from "../src/walk/WalkDemo.js";
import {
  CAMERA_COLLISION_RADIUS,
  CAMERA_MIN_Y,
  FIRST_PERSON_EYE_Y,
  FIRST_PERSON_MAX_PITCH,
  FIRST_PERSON_MIN_PITCH,
  JOYSTICK_MAX_SPEED_MPS,
  PLAYER_CAPSULE_HEIGHT,
  PLAYER_CAPSULE_RADIUS,
  RUN_SPEED_MPS,
  THIRD_PERSON_MAX_PITCH,
  THIRD_PERSON_MIN_PITCH,
  THIRD_PERSON_TARGET_DIST,
  WALK_SPEED_MPS,
  WalkController,
  WalkInputController,
} from "../src/walk/walkController.js";

function createMockAudioContext() {
  let masterGainValue = 1;
  let resumed = false;
  let closed = false;
  let startedSources = 0;

  const makeParam = (onSet?: (v: number) => void) => ({
    value: 1,
    setValueAtTime: (v: number) => {
      onSet?.(v);
    },
    setTargetAtTime: (v: number) => {
      onSet?.(v);
    },
    exponentialRampToValueAtTime: (v: number) => {
      onSet?.(v);
    },
  });

  let gainIndex = 0;
  const ctx: AudioContextLike = {
    state: "suspended",
    currentTime: 0,
    sampleRate: 44100,
    destination: {} as AudioNode,
    async resume() {
      resumed = true;
      ctx.state = "running";
    },
    async close() {
      closed = true;
      ctx.state = "closed";
    },
    createGain() {
      const idx = gainIndex++;
      const gainObj = makeParam((v) => {
        if (idx === 0) masterGainValue = v;
      });
      return {
        gain: new Proxy(gainObj, {
          set(target, prop, value) {
            if (prop === "value" && idx === 0) masterGainValue = Number(value);
            (target as unknown as Record<string | symbol, unknown>)[prop] = value;
            return true;
          },
        }),
        connect() {
          return undefined;
        },
        disconnect() {
          return undefined;
        },
      } as unknown as GainNode;
    },
    createOscillator() {
      return {
        type: "sine",
        frequency: makeParam(),
        connect() {
          return undefined;
        },
        start() {
          return undefined;
        },
        stop() {
          return undefined;
        },
        disconnect() {
          return undefined;
        },
      } as unknown as OscillatorNode;
    },
    createBiquadFilter() {
      return {
        type: "lowpass",
        frequency: makeParam(),
        Q: makeParam(),
        connect() {
          return undefined;
        },
      } as unknown as BiquadFilterNode;
    },
    createBuffer(_ch, len) {
      const data = new Float32Array(len);
      return {
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource() {
      return {
        buffer: null,
        connect() {
          return undefined;
        },
        start() {
          startedSources += 1;
        },
        stop() {
          return undefined;
        },
      } as unknown as AudioBufferSourceNode;
    },
  };

  return {
    ctx,
    getState: () => ({ masterGainValue, resumed, closed, startedSources }),
  };
}

describe("Phase 1 — Walking around (Single Player)", () => {
  it("validates every static test-room collider against the shared ColliderSchema", () => {
    expect(PHASE1_TEST_ROOM.colliders.length).toBeGreaterThanOrEqual(12);
    for (const c of PHASE1_TEST_ROOM.colliders) {
      const parsed = ColliderSchema.safeParse(c);
      expect(parsed.success, `Collider ${c.id} must satisfy ColliderSchema`).toBe(true);
    }
  });

  it("blocks wall pass-through, slides smoothly along axis and rotated walls, and navigates doorways", () => {
    const colliders = PHASE1_TEST_ROOM.colliders;

    // 1. Direct push into north wall (z = -4.5, half-thickness 0.12 => face at -4.38)
    const northHit = resolveCapsuleMovement(
      0,
      -3.8,
      0,
      -5.5,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    expect(northHit.collided).toBe(true);
    expect(northHit.z).toBeGreaterThanOrEqual(-4.38 + PLAYER_CAPSULE_RADIUS - 0.005);

    // 2. Diagonal wall sliding along north wall: retains full +X tangent slide while clamping Z
    const slide = resolveCapsuleMovement(
      0,
      -4.0,
      1.2,
      -4.8,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    expect(slide.collided).toBe(true);
    expect(slide.x).toBeCloseTo(1.2, 1);
    expect(slide.z).toBeGreaterThanOrEqual(-4.38 + PLAYER_CAPSULE_RADIUS - 0.005);

    // 3. Rotated interior partition (32 degrees at [-2.1, 1.5, -1.1]): cannot pass through center
    const angledHit = resolveCapsuleMovement(
      -0.8,
      -1.1,
      -3.4,
      -1.1,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    expect(angledHit.collided).toBe(true);
    expect(angledHit.hitIds).toContain("c_angled_partition");
    expect(angledHit.x).toBeGreaterThan(-2.1);

    // 4. Doorway navigation at x = 6, z = 0 (2.2 m wide, 2.6 m lintel > 1.75 m capsule): passes freely
    const throughDoor = resolveCapsuleMovement(
      4.5,
      0,
      7.5,
      0,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    expect(throughDoor.collided).toBe(false);
    expect(throughDoor.x).toBeCloseTo(7.5, 3);
    expect(throughDoor.z).toBeCloseTo(0, 3);

    // 5. Doorway jamb blocks offset approach at z = 2.0 (jamb wall)
    const jambHit = resolveCapsuleMovement(
      5.0,
      2.0,
      7.0,
      2.0,
      PLAYER_CAPSULE_RADIUS,
      PLAYER_CAPSULE_HEIGHT,
      colliders,
    );
    expect(jambHit.collided).toBe(true);
    expect(jambHit.x).toBeLessThanOrEqual(6 - 0.12 - PLAYER_CAPSULE_RADIUS + 0.01);
  });

  it("prevents third-person camera clipping through walls, rotated walls, corners, ceiling, and oblique grazing", () => {
    const colliders = PHASE1_TEST_ROOM.colliders;

    // 1. Axis-aligned wall behind player: camera pulled safely inside north wall with full radius margin
    const wallCam = resolveSpringArmCamera(
      { x: 0, y: 1.44, z: -3.5 },
      { x: 0, y: 1.44, z: -6.7 },
      CAMERA_COLLISION_RADIUS,
      colliders,
      CAMERA_MIN_Y,
    );
    expect(wallCam.obstructed).toBe(true);
    expect(wallCam.z).toBeGreaterThanOrEqual(-4.38 + CAMERA_COLLISION_RADIUS - 0.01);

    // 2. Rotated partition wall obstruction
    const rotCam = resolveSpringArmCamera(
      { x: -1.1, y: 1.44, z: -1.1 },
      { x: -4.1, y: 1.44, z: -1.1 },
      CAMERA_COLLISION_RADIUS,
      colliders,
      CAMERA_MIN_Y,
    );
    expect(rotCam.obstructed).toBe(true);
    expect(rotCam.hitId).toBe("c_angled_partition");
    expect(rotCam.x).toBeGreaterThan(-2.1);

    // 3. Ceiling obstruction: pitching down pushes desired camera upward past y = 3.8
    const ceilingCam = resolveSpringArmCamera(
      { x: 0, y: 2.8, z: 0 },
      { x: 0, y: 4.8, z: 2.0 },
      CAMERA_COLLISION_RADIUS,
      colliders,
      CAMERA_MIN_Y,
    );
    expect(ceilingCam.obstructed).toBe(true);
    expect(ceilingCam.y).toBeLessThanOrEqual(PHASE1_TEST_ROOM.ceilingHeight - CAMERA_COLLISION_RADIUS + 0.02);

    // 4. Floor clamp: pitching upward pushes desired camera below floor
    const floorCam = resolveSpringArmCamera(
      { x: 0, y: 1.44, z: 0 },
      { x: 0, y: -1.2, z: 2.5 },
      CAMERA_COLLISION_RADIUS,
      colliders,
      CAMERA_MIN_Y,
    );
    expect(floorCam.obstructed).toBe(true);
    expect(floorCam.y).toBeGreaterThanOrEqual(CAMERA_MIN_Y);

    // 5. Volume-aware grazing probe (not just centerline): a centerline ray passing 0.10m outside a box
    //    MUST STILL be obstructed by the camera radius / frustum whiskers!
    const thinPillar: MuseumCollider[] = [
      {
        id: "grazing_pillar",
        type: "box",
        center: [0, 1.5, -2.0],
        size: [0.4, 3.0, 0.4],
        rotationY: 0,
      },
    ];
    // Box X face is at +0.20; centerline passes at x = +0.30 (0.10m clear of face, < cameraRadius 0.24m)
    const grazingCam = resolveSpringArmCamera(
      { x: 0.3, y: 1.44, z: 0 },
      { x: 0.3, y: 1.44, z: -3.2 },
      CAMERA_COLLISION_RADIUS,
      thinPillar,
      CAMERA_MIN_Y,
    );
    expect(grazingCam.obstructed).toBe(true);
    expect(grazingCam.distance).toBeLessThan(2.5);
  });

  it("switches smoothly between first-person and third-person while preserving position, orientation, and clamped pitch", () => {
    const input = new WalkInputController();
    const ctrl = new WalkController({ x: 0.5, z: 0.5, yawRad: 0.4, mode: "first" });

    // Pitch upward beyond 3P limit (+65 deg is valid in 1P max 75 deg)
    input.addLookPixels(0, -1000, 0.01);
    const s1 = ctrl.step(1 / 60, input, PHASE1_TEST_ROOM.colliders);
    expect(s1.cameraMode).toBe("first");
    expect(s1.cameraPos.y).toBeCloseTo(FIRST_PERSON_EYE_Y, 2);
    expect(s1.cameraPitchRad).toBeLessThanOrEqual(FIRST_PERSON_MAX_PITCH + 1e-6);
    expect(s1.cameraPitchRad).toBeGreaterThanOrEqual(FIRST_PERSON_MIN_PITCH - 1e-6);
    expect(s1.showCharacter).toBe(false);

    // Switch to third-person: preserves exact player X/Z and yaw, clamps pitch to 3P max
    ctrl.toggleCameraMode();
    const mid = ctrl.step(1 / 60, input, PHASE1_TEST_ROOM.colliders);
    expect(mid.cameraMode).toBe("third");
    expect(mid.playerPos.x).toBeCloseTo(s1.playerPos.x, 5);
    expect(mid.playerPos.z).toBeCloseTo(s1.playerPos.z, 5);
    expect(mid.cameraYawRad).toBeCloseTo(s1.cameraYawRad, 5);
    expect(mid.cameraPitchRad).toBeLessThanOrEqual(THIRD_PERSON_MAX_PITCH + 1e-6);
    expect(mid.cameraPitchRad).toBeGreaterThanOrEqual(THIRD_PERSON_MIN_PITCH - 1e-6);
    // Smooth blend is in progress (between 0 and 1, not instant jump)
    expect(mid.cameraBlend).toBeGreaterThan(0);
    expect(mid.cameraBlend).toBeLessThan(1);

    // After ~0.6s, blend settles cleanly at 1.0 and character mesh is visible
    let settled = mid;
    for (let i = 0; i < 45; i += 1) {
      settled = ctrl.step(1 / 60, input, PHASE1_TEST_ROOM.colliders);
    }
    expect(settled.cameraBlend).toBeCloseTo(1, 2);
    expect(settled.showCharacter).toBe(true);
    expect(settled.springDistance).toBeLessThanOrEqual(THIRD_PERSON_TARGET_DIST + 0.01);

    // Toggle back to first-person smoothly
    ctrl.toggleCameraMode();
    for (let i = 0; i < 45; i += 1) {
      settled = ctrl.step(1 / 60, input, PHASE1_TEST_ROOM.colliders);
    }
    expect(settled.cameraBlend).toBeCloseTo(0, 2);
    expect(settled.showCharacter).toBe(false);
    expect(settled.cameraPos.y).toBeCloseTo(FIRST_PERSON_EYE_Y, 2);
  });

  it("keeps movement frame-rate independent at 30, 60, and 120 FPS, normalizes diagonals, and follows camera yaw", () => {
    const emptyColliders: MuseumCollider[] = [];
    const fpsList = [30, 60, 120] as const;

    for (const fps of fpsList) {
      const input = new WalkInputController();
      const ctrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });
      input.setKey("w", true);
      const dt = 1 / fps;
      // Settle the 80ms accel ramp first, then measure 1.0 s of steady walking
      for (let i = 0; i < Math.ceil(0.1 * fps); i += 1) {
        ctrl.step(dt, input, emptyColliders);
      }
      const startZ = ctrl.getSnapshot().playerPos.z;
      for (let i = 0; i < fps; i += 1) {
        ctrl.step(dt, input, emptyColliders);
      }
      const snap = ctrl.getSnapshot();
      // 1 second of steady walking forward (-Z) must travel exactly WALK_SPEED_MPS regardless of FPS
      expect(Math.abs(snap.playerPos.z - startZ)).toBeCloseTo(WALK_SPEED_MPS, 2);
      expect(snap.playerPos.x).toBeCloseTo(0, 4);
    }

    // Diagonal movement (W + D) must have exact normalized speed (NOT sqrt(2) * speed)
    const diagInput = new WalkInputController();
    const diagCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });
    diagInput.setKey("w", true);
    diagInput.setKey("d", true);
    for (let i = 0; i < 6; i += 1) diagCtrl.step(1 / 60, diagInput, emptyColliders);
    const diagStart = { ...diagCtrl.getSnapshot().playerPos };
    for (let i = 0; i < 60; i += 1) {
      diagCtrl.step(1 / 60, diagInput, emptyColliders);
    }
    const diagSnap = diagCtrl.getSnapshot();
    expect(Math.hypot(diagSnap.playerPos.x - diagStart.x, diagSnap.playerPos.z - diagStart.z)).toBeCloseTo(
      WALK_SPEED_MPS,
      2,
    );

    // Camera-oriented movement: turning camera +90 deg left (yaw = +PI/2) makes W walk toward -X
    const yawInput = new WalkInputController();
    const yawCtrl = new WalkController({ x: 0, z: 0, yawRad: Math.PI / 2, mode: "first" });
    yawInput.setKey("w", true);
    yawInput.setKey("shift", true); // Sprint check too!
    for (let i = 0; i < 6; i += 1) yawCtrl.step(1 / 60, yawInput, emptyColliders);
    const yawStartX = yawCtrl.getSnapshot().playerPos.x;
    for (let i = 0; i < 60; i += 1) {
      yawCtrl.step(1 / 60, yawInput, emptyColliders);
    }
    const yawSnap = yawCtrl.getSnapshot();
    expect(yawSnap.playerPos.x - yawStartX).toBeCloseTo(-RUN_SPEED_MPS, 2);
    expect(Math.abs(yawSnap.playerPos.z)).toBeLessThan(0.01);
    expect(yawSnap.isRunning).toBe(true);
  });

  it("keeps mobile joystick analog walking only (never auto-sprinting), preserves desktop Shift sprint, and isolates dual-pointer look", () => {
    const input = new WalkInputController();
    const emptyColliders: MuseumCollider[] = [];

    // 1. Deadzone suppresses tiny resting jitter
    expect(input.startJoystick(1, 0.04, 0.04)).toBe(true);
    expect(input.getMovementIntent()).toEqual({ right: 0, forward: 0, run: false });

    // 2. Partial joystick deflection produces proportionally slower walking speed
    expect(input.moveJoystick(1, 0, 0.5)).toBe(true);
    const partialIntent = input.getMovementIntent();
    expect(partialIntent.run).toBe(false);
    expect(partialIntent.forward).toBeGreaterThan(0.3);
    expect(partialIntent.forward).toBeLessThan(0.6);

    const partialCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "third" });
    for (let i = 0; i < 60; i += 1) {
      partialCtrl.step(1 / 60, input, emptyColliders);
    }
    const partialSnap = partialCtrl.getSnapshot();
    expect(partialSnap.actualSpeed).toBeGreaterThan(0.5);
    expect(partialSnap.actualSpeed).toBeLessThan(JOYSTICK_MAX_SPEED_MPS * 0.65);
    expect(partialSnap.isRunning).toBe(false);

    // 3. Maximum joystick deflection reaches JOYSTICK_MAX_SPEED_MPS (3.5 m/s) smoothly without sprinting
    expect(input.moveJoystick(1, 0.85, 0.85)).toBe(true);
    const maxIntent = input.getMovementIntent();
    expect(Math.hypot(maxIntent.right, maxIntent.forward)).toBeCloseTo(1, 2);
    expect(maxIntent.run).toBe(false);

    const fullJoyCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "third" });
    const fullJoyAnim = new CharacterAnimator();
    let fullJoyRunSteps = 0;
    let fullJoyWalkSteps = 0;
    let lastPoseState = "idle";
    for (let i = 0; i < 90; i += 1) {
      const snap = fullJoyCtrl.step(1 / 60, input, emptyColliders);
      expect(snap.actualSpeed).toBeLessThanOrEqual(JOYSTICK_MAX_SPEED_MPS + 1e-4);
      expect(snap.isRunning).toBe(false);
      const pose = fullJoyAnim.update(1 / 60, snap.actualSpeed, "female");
      lastPoseState = pose.state;
      if (pose.footstepTriggered && pose.footstepKind === "walk") fullJoyWalkSteps += 1;
      if (pose.footstepTriggered && pose.footstepKind === "run") fullJoyRunSteps += 1;
    }
    expect(fullJoyCtrl.getSnapshot().actualSpeed).toBeCloseTo(JOYSTICK_MAX_SPEED_MPS, 2);
    expect(lastPoseState).toBe("walk");
    expect(fullJoyWalkSteps).toBeGreaterThanOrEqual(2);
    expect(fullJoyRunSteps).toBe(0);

    // 4. Dual-pointer isolation: pointer 1 cannot steal look drag; pointer 2 looks independently
    expect(input.startLookDrag(1, 300, 200)).toBe(false);
    expect(input.startLookDrag(2, 500, 300)).toBe(true);
    expect(input.moveLookDrag(2, 560, 270)).toBe(true);
    const look = input.consumeLookDelta();
    expect(look.yawDelta).toBeLessThan(0); // Dragging right rotates clockwise (-yaw)
    expect(look.pitchDelta).toBeGreaterThan(0); // Dragging up pitches up (+pitch)
    expect(input.getJoystickState().active).toBe(true);

    // Releasing look pointer 2 does NOT release joystick pointer 1
    expect(input.endLookDrag(2)).toBe(true);
    expect(input.getJoystickState().active).toBe(true);

    // 5. Releasing joystick pointer 1 stops cleanly within 60ms (4 frames @ 60fps)
    expect(input.endJoystick(1)).toBe(true);
    expect(input.getMovementIntent()).toEqual({ right: 0, forward: 0, run: false });
    let stoppedSnap = fullJoyCtrl.step(1 / 60, input, emptyColliders);
    for (let i = 0; i < 4; i += 1) {
      stoppedSnap = fullJoyCtrl.step(1 / 60, input, emptyColliders);
    }
    expect(stoppedSnap.actualSpeed).toBe(0);

    // 6. Desktop Shift still activates running at RUN_SPEED_MPS (5.0 m/s)
    input.setKey("w", true);
    input.setKey("shift", true);
    expect(input.getMovementIntent().run).toBe(true);
    const sprintCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "third" });
    for (let i = 0; i < 60; i += 1) {
      sprintCtrl.step(1 / 60, input, emptyColliders);
    }
    const sprintSnap = sprintCtrl.getSnapshot();
    expect(sprintSnap.actualSpeed).toBeCloseTo(RUN_SPEED_MPS, 2);
    expect(sprintSnap.isRunning).toBe(true);

    // Blur/visibility clearAll resets held desktop keys
    input.clearAll();
    expect(input.getMovementIntent()).toEqual({ right: 0, forward: 0, run: false });
  });

  it("drives male and female idle, walk, and run animation states and emits footstep triggers", () => {
    for (const base of ["male", "female"] as const) {
      const anim = new CharacterAnimator();

      // Idle: zero footsteps, state = idle
      let idleSteps = 0;
      let pose = anim.update(1 / 60, 0, base);
      for (let i = 0; i < 60; i += 1) {
        pose = anim.update(1 / 60, 0, base);
        if (pose.footstepTriggered) idleSteps += 1;
      }
      expect(pose.state).toBe("idle");
      expect(idleSteps).toBe(0);

      // Walk: state = walk, legs swing, emits walk footsteps
      let walkSteps = 0;
      let maxWalkLeg = 0;
      for (let i = 0; i < 90; i += 1) {
        pose = anim.update(1 / 60, WALK_SPEED_MPS, base);
        if (pose.footstepTriggered && pose.footstepKind === "walk") walkSteps += 1;
        maxWalkLeg = Math.max(maxWalkLeg, Math.abs(pose.leftLegRotX));
      }
      expect(pose.state).toBe("walk");
      expect(walkSteps).toBeGreaterThanOrEqual(2);
      expect(maxWalkLeg).toBeGreaterThan(0.3);

      // Run: state = run, wider stride swing & faster run footsteps
      let runSteps = 0;
      let maxRunLeg = 0;
      for (let i = 0; i < 90; i += 1) {
        pose = anim.update(1 / 60, RUN_SPEED_MPS, base);
        if (pose.footstepTriggered && pose.footstepKind === "run") runSteps += 1;
        maxRunLeg = Math.max(maxRunLeg, Math.abs(pose.leftLegRotX));
      }
      expect(pose.state).toBe("run");
      expect(runSteps).toBeGreaterThan(walkSteps);
      expect(maxRunLeg).toBeGreaterThan(maxWalkLeg);
    }
  });

  it("respects autoplay unlock and mute/unmute controls in WalkAudioEngine", async () => {
    const mock = createMockAudioContext();
    const audio = new WalkAudioEngine({
      initialMuted: false,
      createContext: () => mock.ctx,
    });

    // Before user gesture unlock: footsteps do not fire (strict autoplay compliance)
    expect(audio.isUnlocked()).toBe(false);
    expect(audio.playFootstep("walk")).toBe(false);

    // Unlock on user gesture
    expect(audio.unlock()).toBe(true);
    await Promise.resolve();
    expect(audio.isUnlocked()).toBe(true);
    expect(mock.getState().resumed).toBe(true);

    // Unmuted footstep plays
    expect(audio.playFootstep("walk")).toBe(true);
    expect(audio.playFootstep("run")).toBe(true);
    expect(audio.getFootstepCount()).toBe(2);
    expect(mock.getState().startedSources).toBe(2);

    // Muting blocks footsteps and silences master gain
    expect(audio.toggleMute()).toBe(true);
    expect(audio.isMuted()).toBe(true);
    expect(mock.getState().masterGainValue).toBe(0);
    expect(audio.playFootstep("walk")).toBe(false);
    expect(audio.getFootstepCount()).toBe(2);

    // Unmuting restores audio
    expect(audio.toggleMute()).toBe(false);
    expect(mock.getState().masterGainValue).toBe(1);
    expect(audio.playFootstep("walk")).toBe(true);
    expect(audio.getFootstepCount()).toBe(3);

    // Dispose closes context cleanly
    audio.dispose();
    expect(mock.getState().closed).toBe(true);
    expect(audio.playFootstep("walk")).toBe(false);
  });

  it("notifies visual reset listeners and clears all movement, joystick, and look inputs on lifecycle clearAll", () => {
    const input = new WalkInputController();
    let visualResets = 0;
    const unsubscribe = input.onClear(() => {
      visualResets += 1;
    });

    // Activate keyboard, joystick, and look drag simultaneously
    input.setKey("w", true);
    input.setKey("shift", true);
    expect(input.startJoystick(10, 0.9, 0.9)).toBe(true);
    expect(input.startLookDrag(11, 200, 200)).toBe(true);
    expect(input.moveLookDrag(11, 250, 175)).toBe(true);
    expect(input.getJoystickState().active).toBe(true);

    // Simulate lifecycle cleanup (pagehide / pageshow bfcache / blur / visibilitychange)
    input.clearAll();

    expect(visualResets).toBe(1);
    expect(input.getMovementIntent()).toEqual({ right: 0, forward: 0, run: false });
    expect(input.getJoystickState()).toEqual({ active: false, x: 0, y: 0, pointerId: null });
    expect(input.consumeLookDelta()).toEqual({ yawDelta: 0, pitchDelta: 0 });
    // Subsequent stale pointer moves for cleared pointers are safely ignored
    expect(input.moveJoystick(10, 0.5, 0.5)).toBe(false);
    expect(input.moveLookDrag(11, 300, 150)).toBe(false);

    // Unsubscribe cleanly stops further callbacks
    unsubscribe();
    input.clearAll();
    expect(visualResets).toBe(1);
  });

  it("formats complete Phase 1 Copy Results telemetry including GPU memory, JS heap fallback, screen, DPR, orientation, and iframe", () => {
    const withHeap = formatWalkReport({
      perf: {
        fps: 60,
        avgFps: 59,
        rollingMinFps: 54,
        allTimeMinFps: 31,
        durationSec: 45,
        frameMs: 16.6,
        drawCalls: 42,
        triangles: 680,
        textures: 0,
        geometries: 38,
        memoryMB: 18.4,
        animState: "walk",
      },
      cameraMode: "third",
      characterBase: "female",
      audioMuted: false,
      footstepsPlayed: 24,
      viewportWidth: 393,
      viewportHeight: 740,
      visualViewportText: "393x740",
      screenWidth: 393,
      screenHeight: 873,
      dpr: 2.75,
      orientation: "portrait-primary",
      inIframe: false,
      userAgent: "TestMobileAgent",
    });

    expect(withHeap).toContain("Duration: 45s | Camera: third | Character: female");
    expect(withHeap).toContain("FPS: current=60, avg(10s)=59, rollingMin(10s)=54, allTimeMin=31");
    expect(withHeap).toContain("Frame time: 16.6 ms");
    expect(withHeap).toContain("Draw calls: 42 | Triangles: 680");
    expect(withHeap).toContain("GPU objects: textures=0, geometries=38");
    expect(withHeap).toContain("JS Heap: 18.4 MB");
    expect(withHeap).toContain("Audio: on (footsteps=24)");
    expect(withHeap).toContain("Viewport: 393x740 (visualViewport=393x740)");
    expect(withHeap).toContain("Physical screen: 1081x2401 (screen=393x873 @ DPR 2.75)");
    expect(withHeap).toContain("Orientation: portrait-primary | Embedded in iframe: false");
    expect(withHeap).toContain("UserAgent: TestMobileAgent");

    const withoutHeap = formatWalkReport({
      perf: {
        fps: 55,
        avgFps: 55,
        rollingMinFps: 50,
        allTimeMinFps: 40,
        durationSec: 12,
        frameMs: 18.1,
        drawCalls: 40,
        triangles: 650,
        textures: 0,
        geometries: 36,
        memoryMB: null,
        animState: "idle",
      },
      cameraMode: "first",
      characterBase: "male",
      audioMuted: true,
      footstepsPlayed: 0,
      viewportWidth: 1280,
      viewportHeight: 720,
      visualViewportText: "N/A",
      screenWidth: 1280,
      screenHeight: 720,
      dpr: 1,
      orientation: "landscape-primary",
      inIframe: true,
      userAgent: "TestSafariAgent",
    });
    expect(withoutHeap).toContain("JS Heap: N/A on this browser");
    expect(withoutHeap).toContain("Audio: muted (footsteps=0)");
    expect(withoutHeap).toContain("Embedded in iframe: true");
  });

  it("caps walk delta at 50ms, ramps joystick smoothly over 100ms with next-frame motion, and rejects <2m server corrections while blending >=2m over 200ms", () => {
    const input = new WalkInputController();
    const ctrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });

    // 50ms delta cap: a 400ms frame stall must NOT throw the player > 0.05 * WALK_SPEED_MPS
    input.setKey("w", true);
    const stalled = ctrl.step(0.4, input, []);
    expect(Math.abs(stalled.playerPos.z)).toBeLessThanOrEqual(WALK_SPEED_MPS * 0.05 + 1e-4);
    input.clearAll();

    // 8% joystick deadzone: 0.06 ignored, 1.0 produces immediate next-frame motion & reaches 3.5 m/s within 80ms
    const joyCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });
    input.startJoystick(5, 0, 0.06);
    expect(input.getMovementIntent().forward).toBe(0);
    input.moveJoystick(5, 0, 1.0);
    const f1 = joyCtrl.step(0.016, input, []);
    expect(f1.actualSpeed).toBeGreaterThan(0); // Immediate next-frame movement
    expect(f1.actualSpeed).toBeLessThan(JOYSTICK_MAX_SPEED_MPS * 0.5); // Smoothly ramping over 80ms
    let fRamp = f1;
    for (let i = 0; i < 6; i += 1) fRamp = joyCtrl.step(0.016, input, []);
    expect(fRamp.actualSpeed).toBeCloseTo(JOYSTICK_MAX_SPEED_MPS, 2);
    input.endJoystick(5);
    // Crisp stop within 60ms
    for (let i = 0; i < 4; i += 1) joyCtrl.step(0.016, input, []);
    expect(joyCtrl.getSnapshot().actualSpeed).toBe(0);

    // Server corrections: <= 2.0 m ignored during normal play; > 2.0 m blended over 200ms
    const startX = joyCtrl.getSnapshot().playerPos.x;
    const startZ = joyCtrl.getSnapshot().playerPos.z;
    expect(joyCtrl.applyServerCorrection(startX + 1.4, startZ, "server", "drift", [])).toBe(false);
    expect(joyCtrl.applyServerCorrection(startX + 3.0, startZ, "server", "desync", [])).toBe(true);
    const midBlend = joyCtrl.step(0.1, input, []);
    expect(midBlend.playerPos.x).toBeGreaterThan(startX + 0.5);
    expect(midBlend.playerPos.x).toBeLessThan(startX + 2.9);
    for (let i = 0; i < 6; i += 1) joyCtrl.step(0.05, input, []);
    expect(joyCtrl.getSnapshot().playerPos.x).toBeCloseTo(startX + 3.0, 2);
  });
});
