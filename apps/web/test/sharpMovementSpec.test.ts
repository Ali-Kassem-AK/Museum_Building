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
import { resolveCapsuleMovementInPlace } from "../src/walk/collision.js";
import { formatPerfOverlayReport, parsePerfAblationParams } from "../src/walk/PerfOverlay.js";
import {
  DynamicDprController,
  MAX_RENDER_DPR_CAP,
  MIN_RENDER_DPR_FLOOR,
  isWeakMobileGpuRenderer,
  resolveDynamicDprBounds,
} from "../src/walk/qualityTier.js";
import {
  JOYSTICK_ACCEL_SEC,
  JOYSTICK_MAX_SPEED_MPS,
  MOVE_STOP_SEC,
  TOUCH_LOOK_DEG_PER_PX,
  TOUCH_LOOK_SENSITIVITY,
  WalkController,
  WalkInputController,
  WALK_SPEED_MPS,
} from "../src/walk/walkController.js";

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
});
