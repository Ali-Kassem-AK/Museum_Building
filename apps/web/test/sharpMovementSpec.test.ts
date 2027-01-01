import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MUSEUM_RT_SEND_INTERVAL_MS,
  type MuseumCollider,
  type MuseumRtPlayerSnapshot,
} from "@our-museum/shared";
import { RotatePhoneSvg } from "../src/mobile/MobileWelcomeFlow.js";
import {
  INTERP_MAX_DELAY_MS,
  INTERP_MIN_DELAY_MS,
  RemotePartnerInterpolator,
} from "../src/multiplayer/remotePlayerInterpolator.js";
import { isCameraBlockingCollider, resolveCapsuleMovementInPlace } from "../src/walk/collision.js";
import { formatPerfOverlayReport, parsePerfAblationParams } from "../src/walk/PerfOverlay.js";
import {
  DynamicDprController,
  MAX_RENDER_DPR_CAP,
  MIN_RENDER_DPR_FLOOR,
  isWeakMobileGpuRenderer,
  resolveDynamicDprBounds,
} from "../src/walk/qualityTier.js";
import {
  CAMERA_VIEW_CHOICE_STORAGE_KEY,
  DEFAULT_USER_CAMERA_MODE,
  FramePacingStabilizer,
  JOYSTICK_ACCEL_SEC,
  JOYSTICK_MAX_SPEED_MPS,
  MOVE_STOP_SEC,
  PLAYER_CAPSULE_RADIUS,
  SPRING_EXPAND_HOLD_SEC,
  TOUCH_LOOK_DEG_PER_PX,
  TOUCH_LOOK_SENSITIVITY,
  WalkController,
  WalkInputController,
  WALK_SPEED_MPS,
  loadPreferredCameraMode,
  savePreferredCameraMode,
} from "../src/walk/walkController.js";
import { CharacterAnimator } from "../src/walk/characterAnimation.js";
import { computeFixedBaseJoystickVector, KNOB_MAX_TRAVEL_PX } from "../src/walk/TouchControls.js";

function makeRemoteSnap(
  seq: number,
  ts: number,
  x: number,
  z: number,
  vx: number,
  vz: number,
  animState: "idle" | "walk" | "run" = "walk",
): MuseumRtPlayerSnapshot {
  return {
    participantId: "guest",
    role: "guest",
    displayName: "Guest",
    characterBase: "female",
    cameraMode: "third",
    animState,
    x,
    y: 0,
    z,
    rotY: 90,
    vx,
    vz,
    lastAckSeq: seq,
    ts,
    emoteId: null,
    emoteUntilMs: 0,
    voiceConnected: false,
    voiceMuted: true,
    voiceSpeaking: false,
  };
}

describe("1 Jan 2027 Spec — 5-Minute Walk, 150ms/300ms Two-Client Interpolation & Counterclockwise Rotate SVG", () => {
  it("completes a full 5-minute (300s / 18,000-frame) continuous walk with ZERO backward jumps and strict 50ms delta cap", () => {
    const input = new WalkInputController();
    const ctrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });
    input.startJoystick(1, 0, 1.0); // straight forward along -Z

    let prevZ = 0;
    let backwardJumps = 0;
    let maxStepDist = 0;

    // 300 seconds = 18,000 frames @ 60 Hz, including simulated 150ms frame spikes & server drift pings
    for (let frame = 0; frame < 18_000; frame += 1) {
      const dt = frame % 1200 === 600 ? 0.18 : 1 / 60;
      const snap = ctrl.stepInPlace(dt, input, []);
      const stepZ = prevZ - snap.playerPos.z; // positive = forward (-Z)
      if (stepZ < -1e-5) {
        backwardJumps += 1;
      }
      maxStepDist = Math.max(maxStepDist, Math.abs(stepZ));
      prevZ = snap.playerPos.z;

      // Simulate server echoes / minor < 2m drift messages every second: MUST NEVER move local player!
      if (frame % 60 === 30) {
        const accepted = ctrl.applyServerCorrection(
          snap.playerPos.x,
          snap.playerPos.z + 0.85,
          "server",
          "normal_drift",
          [],
        );
        expect(accepted).toBe(false);
      }
    }

    expect(backwardJumps).toBe(0);
    // Max single-frame displacement must obey 50ms cap: 0.05 * 3.5 m/s = 0.175 m (full joystick)
    expect(maxStepDist).toBeLessThanOrEqual(JOYSTICK_MAX_SPEED_MPS * 0.05 + 1e-4);
    expect(Math.abs(prevZ)).toBeGreaterThan(800);
  });

  it("keeps remote player movement smooth with ZERO teleporting or backward snaps under 150ms and 300ms delay + jitter", () => {
    expect(MUSEUM_RT_SEND_INTERVAL_MS).toBe(83); // ~12 Hz

    for (const profile of [
      { delayMs: 150, jitterAmpMs: 35 },
      { delayMs: 300, jitterAmpMs: 70 },
    ]) {
      const interp = new RemotePartnerInterpolator();
      const totalSec = 12;
      const sendIntervalMs = MUSEUM_RT_SEND_INTERVAL_MS;
      const speed = WALK_SPEED_MPS;

      // Build delayed + jittered packet arrival schedule (deterministic pseudo-jitter)
      const queue: Array<{ arriveAtMs: number; snap: MuseumRtPlayerSnapshot }> = [];
      let seq = 0;
      for (let tMs = 0; tMs <= totalSec * 1000; tMs += sendIntervalMs) {
        seq += 1;
        const moving = tMs < (totalSec - 1.5) * 1000;
        const effectiveT = Math.min(tMs, (totalSec - 1.5) * 1000) / 1000;
        const x = effectiveT * speed;
        const jitter = Math.sin(seq * 1.7) * profile.jitterAmpMs;
        const arriveAtMs = Math.max(0, tMs + profile.delayMs + jitter);
        queue.push({
          arriveAtMs,
          snap: makeRemoteSnap(seq, tMs, x, 0, moving ? speed : 0, 0, moving ? "walk" : "idle"),
        });
      }
      queue.sort((a, b) => a.arriveAtMs - b.arriveAtMs);

      let qIdx = 0;
      let prevX = 0;
      let backwardSnaps = 0;
      let maxFrameJumpM = 0;
      let startedMoving = false;
      const dtMs = 16.6667;

      for (let clockMs = 0; clockMs <= (totalSec + 1) * 1000; clockMs += dtMs) {
        while (qIdx < queue.length && queue[qIdx]!.arriveAtMs <= clockMs) {
          interp.setSnapshot(queue[qIdx]!.snap, clockMs);
          qIdx += 1;
        }
        const st = interp.step(dtMs / 1000, clockMs);
        if (st.visible) {
          if (startedMoving) {
            const dx = st.x - prevX;
            if (dx < -0.005) backwardSnaps += 1;
            maxFrameJumpM = Math.max(maxFrameJumpM, Math.abs(dx));
          }
          if (st.x > 0.05) startedMoving = true;
          prevX = st.x;
        }
      }

      expect(backwardSnaps).toBe(0);
      expect(maxFrameJumpM).toBeLessThan(0.35); // Zero teleports
      expect(interp.getInterpDelayMs()).toBeGreaterThanOrEqual(INTERP_MIN_DELAY_MS);
      expect(interp.getInterpDelayMs()).toBeLessThanOrEqual(INTERP_MAX_DELAY_MS);
      expect(interp.getState().x).toBeGreaterThan((totalSec - 2.2) * speed);
    }
  });

  it("renders the exact counterclockwise rotate arrow SVG and does not mirror it in Arabic", () => {
    const html = renderToStaticMarkup(createElement(RotatePhoneSvg));
    expect(html).toContain('d="M54.7 10.5 A74 74 0 0 0 10.5 54.7"');
    expect(html).toContain('points="17.1,50.1 10.5,54.7 8.4,47"');
    expect(html).toContain('stroke="#8FA0F5"');
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('stroke-linecap="round"');
    expect(html).toContain('dir="ltr"');
  });

  it("ignores stale cached player_joined snapshots (lastAckSeq=0) during mid-walk reconnect so remote partner never snaps backwards", () => {
    const interp = new RemotePartnerInterpolator();
    interp.setSnapshot(makeRemoteSnap(1, 100, 0, 0, 2.8, 0), 100);
    interp.setSnapshot(makeRemoteSnap(2, 183, 0.25, 0, 2.8, 0), 183);
    interp.setSnapshot(makeRemoteSnap(3, 266, 0.5, 0, 2.8, 0), 266);
    interp.setSnapshot(makeRemoteSnap(4, 350, 0.75, 0, 2.8, 0), 350);
    for (let t = 0; t < 18; t += 1) {
      interp.step(1 / 60, 350 + t * 16.67);
    }
    const beforeX = interp.getState().x;
    expect(beforeX).toBeGreaterThan(0.4);

    // Server broadcasts cached stale position (-3.5) with lastAckSeq=0 and no ts on reconnect
    const cachedReconnect: MuseumRtPlayerSnapshot = {
      ...makeRemoteSnap(0, 0, -3.5, 0, 0, 0, "idle"),
      ts: undefined,
    };
    interp.setSnapshot(cachedReconnect, 650);
    const afterReconnect = interp.step(1 / 60, 667);
    expect(afterReconnect.x).toBeGreaterThanOrEqual(beforeX - 0.001);
  });

  it("enforces responsive mobile walking feel (80ms accel, 60ms stop, 2.5/3.5 m/s, 0.25 deg/px look, snag-free sliding)", () => {
    expect(WALK_SPEED_MPS).toBe(2.5);
    expect(JOYSTICK_MAX_SPEED_MPS).toBe(3.5);
    expect(JOYSTICK_ACCEL_SEC).toBe(0.08);
    expect(MOVE_STOP_SEC).toBe(0.06);
    expect(TOUCH_LOOK_DEG_PER_PX).toBe(0.25);
    expect(TOUCH_LOOK_SENSITIVITY).toBeCloseTo((0.25 * Math.PI) / 180, 6);

    const input = new WalkInputController();
    const ctrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "first" });

    // Next-frame motion + full speed 3.5 m/s reached within 80ms (5 frames @ 60fps = 83.3ms)
    input.startJoystick(10, 0, 1.0);
    const f1 = ctrl.step(1 / 60, input, []);
    expect(f1.actualSpeed).toBeGreaterThan(0);
    let snap = f1;
    for (let i = 0; i < 4; i += 1) snap = ctrl.step(1 / 60, input, []);
    expect(snap.actualSpeed).toBeCloseTo(3.5, 2);

    // Instant direction reversal (zero directional inertia): switching +Z -> -Z moves cleanly backward on next frame
    input.moveJoystick(10, 0, -1.0);
    const rev = ctrl.step(1 / 60, input, []);
    expect(rev.playerVel.z).toBeGreaterThan(0);

    // Full stop within 60ms (4 frames @ 60fps = 66.7ms)
    input.endJoystick(10);
    for (let i = 0; i < 4; i += 1) snap = ctrl.step(1 / 60, input, []);
    expect(snap.actualSpeed).toBe(0);

    // Snag-free sliding across a collinear wall seam (two walls meeting at x=0 along z=-2)
    const seamWalls: MuseumCollider[] = [
      { id: "w_left", type: "box", center: [-3, 1.5, -2], size: [6, 3, 0.3], rotationY: 0 },
      { id: "w_right", type: "box", center: [3, 1.5, -2], size: [6, 3, 0.3], rotationY: 0 },
    ];
    const out = { x: -1.0, z: -1.52, collided: false, hitIds: [] as string[] };
    // Push diagonally into the wall while sliding right across the x=0 seam
    for (let i = 0; i < 40; i += 1) {
      resolveCapsuleMovementInPlace(out, out.x, out.z, out.x + 0.06, out.z - 0.04, 0.34, 1.75, seamWalls, 0);
    }
    expect(out.x).toBeGreaterThan(1.2); // Slid smoothly past the seam without snagging!
    expect(out.z).toBeGreaterThanOrEqual(-1.515); // Stayed outside the wall face
  });

  it("detects weak mobile GPUs (Adreno 610) and adapts DPR strictly within [1.5, 2.0] without ever going below 1.5", () => {
    expect(isWeakMobileGpuRenderer("ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2)")).toBe(true);
    expect(isWeakMobileGpuRenderer("Mali-G52 MC2")).toBe(true);
    expect(isWeakMobileGpuRenderer("ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)")).toBe(false);
    expect(isWeakMobileGpuRenderer("Apple GPU")).toBe(false);

    expect(MIN_RENDER_DPR_FLOOR).toBe(1.5);
    expect(MAX_RENDER_DPR_CAP).toBe(2.0);

    const bounds = resolveDynamicDprBounds("low", true, 2.8125);
    expect(bounds).toEqual({ initialDpr: 1.5, floorDpr: 1.5, ceilDpr: 2.0 });

    const dyn = new DynamicDprController(2.0, 1.5, 2.0);
    // Sustained 25ms frames (~40 FPS) step DPR down smoothly, NEVER below 1.5
    for (let i = 0; i < 400; i += 1) {
      dyn.recordFrameMs(25);
    }
    expect(dyn.getCurrentDpr()).toBe(1.5);

    // Sustained 12ms frames (~83 FPS) step DPR back up gradually after cooldown, NEVER above 2.0
    for (let i = 0; i < 3000; i += 1) {
      dyn.recordFrameMs(12);
    }
    expect(dyn.getCurrentDpr()).toBe(2.0);
  });

  it("parses ?perf=1 ablation query params and formats the diagnostic report", () => {
    const flags = parsePerfAblationParams("?perf=1&perfDpr=1.5&perfAa=0&perfEffects=0&perfUploads=0");
    expect(flags.enabled).toBe(true);
    expect(flags.dprOverride).toBe(1.5);
    expect(flags.aaOverride).toBe(false);
    expect(flags.effectsOverride).toBe(false);
    expect(flags.uploadsPaused).toBe(true);

    const text = formatPerfOverlayReport({
      fps: 60,
      avgFps: 59,
      minFps: 55,
      worstFrameMs: 28.4,
      rollingWorstFrameMs: 18.1,
      frameTimeMs: 16.7,
      p95FrameMs: 17.2,
      renderWidth: 1280,
      renderHeight: 576,
      cssWidth: 853,
      cssHeight: 384,
      effectiveDpr: 1.5,
      deviceDpr: 2.81,
      antialias: false,
      drawCalls: 54,
      triangles: 48200,
      textureMemoryMB: 62.5,
      textureCount: 28,
      pingMs: 64,
      avgPingMs: 66,
      mpStatus: "connected",
      correctionsAccepted: 0,
      correctionsTotal: 0,
      reactCommits: 0,
      reactTotalMs: 0,
      qualityTier: "low",
      graphicsPref: "auto",
      gpuRenderer: "ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2)",
      themeId: "ottoman-turkish-palace",
      activeSharp: 4,
      activeWall: 16,
      activeThumb: 0,
      avgUploadMs: 1.2,
      ablationSummary: "",
    });
    expect(text).toContain("FPS: 60");
    expect(text).toContain("1280x576");
    expect(text).toContain("Adreno (TM) 610");
  });

  it("stabilizes noisy mobile rAF wake-up sawtooth onto exact 60/90Hz vsync period without room vibration", () => {
    const pacer = new FramePacingStabilizer();
    // Simulate Android Chrome 60Hz sawtooth AND late-then-early bursts observed in real A05s recordings
    const noisy60HzMs = [16.7, 16.6, 16.8, 16.5, 16.7, 25.8, 7.5, 28.5, 4.1, 33.8, 3.1, 42.5, 6.0, 18.9, 14.3];
    const stabilized = noisy60HzMs.map((ms) => pacer.stabilize(ms / 1000) * 1000);
    for (const dtMs of stabilized) {
      expect(dtMs).toBeCloseTo(1000 / 60, 2);
    }
    // Massive GC stall (180ms) catches up gently (<= 1.35x vsync, never a 3x teleport) and <= 50ms cap
    const gcStepMs = pacer.stabilize(0.18) * 1000;
    expect(gcStepMs).toBeGreaterThan(16.6);
    expect(gcStepMs).toBeLessThanOrEqual(23.0);

    // Adapts automatically when the display switches to 90Hz Seamless (11.11ms)
    for (let i = 0; i < 16; i += 1) {
      pacer.stabilize(1 / 90);
    }
    expect(pacer.getLockedVsyncMs()).toBeCloseTo(1000 / 90, 2);
    expect(pacer.stabilize(0.0165) * 1000).toBeCloseTo(1000 / 90, 2);
    expect(pacer.stabilize(0.0058) * 1000).toBeCloseTo(1000 / 90, 2);

    // Adapts cleanly to a steady 30 FPS weak device (33.33ms) so walk speed stays 100% real-time
    const pacer30 = new FramePacingStabilizer();
    for (let i = 0; i < 16; i += 1) {
      pacer30.stabilize(1 / 30);
    }
    expect(pacer30.getLockedVsyncMs()).toBeCloseTo(1000 / 30, 2);
    expect(pacer30.stabilize(1 / 30) * 1000).toBeCloseTo(1000 / 30, 2);
  });

  it("prevents 3P camera slams on doorway lintels/props/wall-grazing and eliminates corner bounce-back snaps", () => {
    // 1. Overhead doorway lintels and interior props never block the 3P camera; structural walls do
    expect(
      isCameraBlockingCollider({
        id: "col_lintel_door_1",
        type: "box",
        center: [0, 3.3, 0],
        size: [2.2, 1.4, 0.3],
        rotationY: 0,
      }),
    ).toBe(false);
    expect(
      isCameraBlockingCollider({
        id: "glb_col_tr_fountain_0",
        type: "box",
        center: [0, 0.9, 0],
        size: [1.8, 1.8, 1.8],
        rotationY: 0,
      }),
    ).toBe(false);
    expect(
      isCameraBlockingCollider({
        id: "col_wall_14",
        type: "box",
        center: [0, 2.0, 0],
        size: [0.3, 4.0, 10.0],
        rotationY: 0,
      }),
    ).toBe(true);

    const colliders: MuseumCollider[] = [
      // Structural side wall at x = -0.50 (inner face at x = -0.35)
      { id: "col_wall_14", type: "box", center: [-0.5, 2.0, 0], size: [0.3, 4.0, 20.0], rotationY: 0 },
      // Overhead lintel and fountain right behind player
      { id: "col_lintel_door_1", type: "box", center: [0, 2.0, 1.2], size: [2.0, 1.4, 0.3], rotationY: 0 },
      { id: "glb_col_tr_fountain_0", type: "box", center: [0, 1.2, 1.8], size: [1.8, 1.8, 1.8], rotationY: 0 },
    ];

    // 2. Sliding flush along wall (0.34m capsule radius from wall face x = -0.35 -> player at x = -0.01)
    // must NOT collapse the 3P camera via shoulder-graze, nor slam into lintel or fountain!
    const input = new WalkInputController();
    const ctrl = new WalkController({ x: -0.35 + PLAYER_CAPSULE_RADIUS + 0.002, z: 0, yawRad: 0, mode: "third" });
    ctrl.setThirdPersonFraming({ distance: 2.75, pivotY: 1.42, lookOffsetY: -0.08 });
    const flushSnap = ctrl.step(1 / 60, input, colliders);
    expect(flushSnap.cameraObstructed).toBe(false);
    expect(flushSnap.springDistance).toBeCloseTo(2.75, 2);

    // 3. Passing behind a real structural wall pulls in immediately (zero wall clipping),
    // then holds for SPRING_EXPAND_HOLD_SEC and glides smoothly back out (<= 6cm/frame, zero +2m snap!)
    const wallBehind: MuseumCollider[] = [
      { id: "col_wall_back", type: "box", center: [0, 2.0, 1.15], size: [6.0, 4.0, 0.3], rotationY: 0 },
    ];
    const cornerCtrl = new WalkController({ x: 0, z: 0, yawRad: 0, mode: "third" });
    cornerCtrl.setThirdPersonFraming({ distance: 2.75, pivotY: 1.42, lookOffsetY: -0.08 });
    const pulled = cornerCtrl.step(1 / 60, input, wallBehind);
    expect(pulled.cameraObstructed).toBe(true);
    expect(pulled.cameraPos.z).toBeLessThan(1.0); // Strictly inside wall face (z = 1.0)
    const pulledDist = pulled.springDistance;

    // Wall clears (e.g., player walks past corner): must hold during SPRING_EXPAND_HOLD_SEC
    const holdFrames = Math.floor(SPRING_EXPAND_HOLD_SEC * 60) - 1;
    let prevDist = pulledDist;
    for (let i = 0; i < holdFrames; i += 1) {
      const s = cornerCtrl.step(1 / 60, input, []);
      expect(s.springDistance).toBeCloseTo(pulledDist, 4);
      prevDist = s.springDistance;
    }
    // After hold expires, spring expands smoothly <= 6cm/frame back to 2.75m
    let maxStep = 0;
    for (let i = 0; i < 120; i += 1) {
      const s = cornerCtrl.step(1 / 60, input, []);
      maxStep = Math.max(maxStep, Math.abs(s.springDistance - prevDist));
      prevDist = s.springDistance;
    }
    expect(maxStep).toBeLessThanOrEqual(0.0601);
    expect(prevDist).toBeGreaterThan(2.65);
  });

  it("defaults to third person while remembering explicit user camera choice and ignoring legacy auto-saved first-person values", () => {
    expect(DEFAULT_USER_CAMERA_MODE).toBe("third");
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
    try {
      // Fresh session -> third person
      expect(loadPreferredCameraMode()).toBe("third");

      // Legacy / non-explicit auto-saved `"first"` MUST NOT override `"third"`
      store.set(CAMERA_VIEW_CHOICE_STORAGE_KEY, JSON.stringify({ mode: "first", userChosen: false }));
      expect(loadPreferredCameraMode()).toBe("third");
      store.set(CAMERA_VIEW_CHOICE_STORAGE_KEY, "first");
      expect(loadPreferredCameraMode()).toBe("third");

      // Explicit user choice IS remembered
      savePreferredCameraMode("first");
      expect(loadPreferredCameraMode()).toBe("first");
      savePreferredCameraMode("third");
      expect(loadPreferredCameraMode()).toBe("third");
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("matches local and remote walk stride cadence to ground speed with grounded hips (zero floating)", () => {
    const slowAnim = new CharacterAnimator();
    const fastAnim = new CharacterAnimator();
    let slowSteps = 0;
    let fastSteps = 0;
    let slowMaxLeg = 0;
    let fastMaxLeg = 0;

    for (let i = 0; i < 120; i += 1) {
      const slowPose = slowAnim.update(1 / 60, 0.55, "male");
      const fastPose = fastAnim.update(1 / 60, JOYSTICK_MAX_SPEED_MPS, "male");
      expect(slowPose.torsoBobY).toBeLessThanOrEqual(0);
      expect(fastPose.torsoBobY).toBeLessThanOrEqual(0);
      if (slowPose.footstepTriggered) slowSteps += 1;
      if (fastPose.footstepTriggered) fastSteps += 1;
      slowMaxLeg = Math.max(slowMaxLeg, Math.abs(slowPose.leftLegRotX));
      fastMaxLeg = Math.max(fastMaxLeg, Math.abs(fastPose.leftLegRotX));
    }
    expect(fastSteps).toBeGreaterThan(slowSteps);
    expect(fastMaxLeg).toBeGreaterThan(slowMaxLeg * 1.4);

    // Remote partner also keeps grounded downward-only torsoBobY (zero upward bounce) while walking
    const interp = new RemotePartnerInterpolator();
    for (let s = 1; s <= 15; s += 1) {
      const t = s * 83;
      interp.setSnapshot(makeRemoteSnap(s, t, (t / 1000) * WALK_SPEED_MPS, 0, WALK_SPEED_MPS, 0), t);
      for (let f = 0; f < 5; f += 1) {
        const st = interp.step(1 / 60, t + f * 16.67);
        expect(st.torsoBobY).toBeLessThanOrEqual(0);
      }
    }
  });

  it("eliminates 0x/2x touch-look phase judder while keeping exact 1:1 total rotation and instant stop on lift", () => {
    const input = new WalkInputController();
    expect(input.startLookDrag(5, 400, 200, true)).toBe(true);

    // Simulate Android Chrome alternating 0-event and 2-event (20px) touch batches
    let x = 400;
    const perFrameYaw: number[] = [];
    let totalYaw = 0;
    const batchPx = [20, 0, 20, 0, 20, 0, 20, 0];
    for (const dx of batchPx) {
      if (dx > 0) {
        x += dx;
        input.moveLookDrag(5, x, 200, TOUCH_LOOK_SENSITIVITY);
      }
      const d = input.consumeLookDelta();
      perFrameYaw.push(d.yawDelta);
      totalYaw += d.yawDelta;
    }

    // Lift finger -> immediate flush of remaining carry with ZERO coasting on subsequent frames
    expect(input.endLookDrag(5)).toBe(true);
    const flush = input.consumeLookDelta();
    totalYaw += flush.yawDelta;
    expect(input.consumeLookDelta()).toEqual({ yawDelta: 0, pitchDelta: 0 });

    // 1. Every single active turn frame had non-zero, constant smooth rotation (zero 0x/2x beat!)
    for (const y of perFrameYaw) {
      expect(y).toBeCloseTo(-10 * TOUCH_LOOK_SENSITIVITY, 6);
    }
    // 2. Total rotation is 100.000% 1:1 exact (-80 px * TOUCH_LOOK_SENSITIVITY)
    expect(totalYaw).toBeCloseTo(-80 * TOUCH_LOOK_SENSITIVITY, 6);
  });

  it("keeps joystick base fixed, clamps knob at the rim, and preserves full speed when dragging far past rim", () => {
    const baseX = 140;
    const baseY = 260;

    // Halfway drag inside rim
    const half = computeFixedBaseJoystickVector(baseX, baseY, baseX + KNOB_MAX_TRAVEL_PX / 2, baseY);
    expect(half.normX).toBeCloseTo(0.5, 6);
    expect(half.normY).toBeCloseTo(0, 6);
    expect(Math.hypot(half.knobTx, half.knobTy)).toBeCloseTo(KNOB_MAX_TRAVEL_PX / 2, 6);

    // Dragging far beyond rim (+240, -180 px): knob stays strictly on 36px rim and speed stays 1.0
    const far = computeFixedBaseJoystickVector(baseX, baseY, baseX + 240, baseY - 180);
    expect(Math.hypot(far.normX, far.normY)).toBeCloseTo(1.0, 6);
    expect(far.normX).toBeCloseTo(0.8, 6);
    expect(far.normY).toBeCloseTo(0.6, 6);
    expect(Math.hypot(far.knobTx, far.knobTy)).toBeCloseTo(KNOB_MAX_TRAVEL_PX, 6);
  });
});
