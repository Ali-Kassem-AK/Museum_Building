import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MUSEUM_RT_SEND_INTERVAL_MS,
  type MuseumRtPlayerSnapshot,
} from "@our-museum/shared";
import { RotatePhoneSvg } from "../src/mobile/MobileWelcomeFlow.js";
import {
  INTERP_MAX_DELAY_MS,
  INTERP_MIN_DELAY_MS,
  RemotePartnerInterpolator,
} from "../src/multiplayer/remotePlayerInterpolator.js";
import { WalkController, WalkInputController, WALK_SPEED_MPS } from "../src/walk/walkController.js";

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
    // Max single-frame displacement must obey 50ms cap: 0.05 * 2.8 m/s = 0.14 m
    expect(maxStepDist).toBeLessThanOrEqual(WALK_SPEED_MPS * 0.05 + 1e-4);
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
});
