import { describe, expect, it } from "vitest";
import { REALTIME_ROOM_BOUNDS, type RealtimePlayerSnapshot } from "@our-museum/shared";
import {
  LOCAL_MOVE_SPEED,
  LocalMovementController,
  MovementDiagnostics,
  MovementInputController,
  RemotePlayerInterpolator,
  formatSpikeBReport,
  lerpAngleDeg,
} from "../src/spikes/movementEngine.js";

/** Deterministic PRNG (Mulberry32) so stress tests are 100% reproducible in CI */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Spike B smooth movement, reconciliation, interpolation & touch controls", () => {
  it("keeps local movement continuous and speed-consistent at 30, 60, and 120 FPS", () => {
    const fpsRates = [30, 60, 120] as const;
    const durationSec = 1.5;
    const expectedDistance = LOCAL_MOVE_SPEED * durationSec;

    for (const fps of fpsRates) {
      const controller = new LocalMovementController();
      controller.initializeFromWelcome({ x: -3, z: 0, rotY: 0, lastAckSeq: 0 });
      const dt = 1 / fps;
      const totalFrames = Math.round(durationSec * fps);
      let nowMs = 0;
      let prevX = controller.getRenderPose().x;
      let framesWithAdvance = 0;

      for (let i = 0; i < totalFrames; i += 1) {
        nowMs += dt * 1000;
        const step = controller.step(dt, { up: false, down: false, left: false, right: true }, nowMs);
        expect(step.moved).toBe(true);
        const pose = controller.getRenderPose();
        // Every single rendered frame must smoothly advance forward (zero 15 Hz stepping)
        expect(pose.x).toBeGreaterThan(prevX);
        prevX = pose.x;
        framesWithAdvance += 1;
      }

      const traveled = controller.getRenderPose().x - -3;
      expect(framesWithAdvance).toBe(totalFrames);
      expect(traveled).toBeCloseTo(expectedDistance, 2);
      expect(controller.getRenderPose().rotY).toBeCloseTo(90, 2);
    }
  });

  it("normalizes diagonal movement speed so it matches cardinal speed", () => {
    const cardinal = new LocalMovementController();
    const diagonal = new LocalMovementController();
    cardinal.initializeFromWelcome({ x: 0, z: 0, rotY: 0, lastAckSeq: 0 });
    diagonal.initializeFromWelcome({ x: 0, z: 0, rotY: 0, lastAckSeq: 0 });

    const dt = 1 / 60;
    for (let i = 1; i <= 60; i += 1) {
      const nowMs = i * dt * 1000;
      cardinal.step(dt, { up: false, down: false, left: false, right: true }, nowMs);
      diagonal.step(dt, { up: true, down: false, left: false, right: true }, nowMs);
    }

    const cPose = cardinal.getRenderPose();
    const dPose = diagonal.getRenderPose();
    const cardinalDist = Math.hypot(cPose.x, cPose.z);
    const diagonalDist = Math.hypot(dPose.x, dPose.z);

    expect(cardinalDist).toBeCloseTo(LOCAL_MOVE_SPEED, 2);
    expect(diagonalDist).toBeCloseTo(LOCAL_MOVE_SPEED, 2);
    expect(Math.abs(diagonalDist - cardinalDist)).toBeLessThan(0.01);
    expect(dPose.rotY).toBeCloseTo(135, 1);
  });

  it("preserves exact room movement boundaries under cardinal and diagonal movement", () => {
    const controller = new LocalMovementController();
    controller.initializeFromWelcome({ x: 0, z: 0, rotY: 0, lastAckSeq: 0 });

    // Push hard toward (+X, +Z) corner for 10 seconds
    for (let i = 1; i <= 600; i += 1) {
      controller.step(1 / 60, { up: false, down: true, left: false, right: true }, i * 16.67);
    }
    expect(controller.getRenderPose().x).toBe(REALTIME_ROOM_BOUNDS.maxX);
    expect(controller.getRenderPose().z).toBe(REALTIME_ROOM_BOUNDS.maxZ);

    // Push hard toward (-X, -Z) corner for 10 seconds
    for (let i = 601; i <= 1200; i += 1) {
      controller.step(1 / 60, { up: true, down: false, left: true, right: false }, i * 16.67);
    }
    expect(controller.getRenderPose().x).toBe(REALTIME_ROOM_BOUNDS.minX);
    expect(controller.getRenderPose().z).toBe(REALTIME_ROOM_BOUNDS.minZ);
  });

  it("prevents stale server echoes from snapping the local character backward and processes acks in sequence", () => {
    const controller = new LocalMovementController();
    controller.initializeFromWelcome({ x: -2, z: 0, rotY: 90, lastAckSeq: 0 });

    const sentPackets: Array<{ seq: number; x: number; z: number; rotY: number }> = [];
    let nowMs = 0;

    // Move right continuously for 500ms at 60 FPS (~7-8 packets sent)
    for (let i = 0; i < 30; i += 1) {
      nowMs += 16.67;
      controller.step(1 / 60, { up: false, down: false, left: false, right: true }, nowMs);
      const pkt = controller.maybeCreateMovePacket(nowMs);
      if (pkt && pkt.seq !== undefined) {
        sentPackets.push({ seq: pkt.seq, x: pkt.x, z: pkt.z, rotY: pkt.rotY ?? 90 });
      }
    }

    expect(sentPackets.length).toBeGreaterThanOrEqual(7);
    const currentPoseBeforeEcho = controller.getRenderPose();

    // 1. Deliver old ack seq=2 while local client is already at seq>=7
    const ack2 = sentPackets[1]!;
    const res1 = controller.reconcileServerState(
      { x: ack2.x, z: ack2.z, rotY: ack2.rotY, lastAckSeq: ack2.seq },
      nowMs,
    );
    expect(res1.action).toBe("acknowledged");
    expect(res1.isBackward).toBe(false);
    // Local character MUST NOT be pulled back to ack2.x!
    expect(controller.getRenderPose().x).toBeCloseTo(currentPoseBeforeEcho.x, 5);
    expect(controller.getSequenceState().lastAckSeq).toBe(2);

    // 2. Deliver strictly stale out-of-order seq=1 -> must be ignored_stale
    const ack1 = sentPackets[0]!;
    const resStale = controller.reconcileServerState(
      { x: ack1.x, z: ack1.z, rotY: ack1.rotY, lastAckSeq: ack1.seq },
      nowMs + 5,
    );
    expect(resStale.action).toBe("ignored_stale");
    expect(resStale.isBackward).toBe(false);
    expect(controller.getSequenceState().lastAckSeq).toBe(2);
    expect(controller.getRenderPose().x).toBeCloseTo(currentPoseBeforeEcho.x, 5);

    // 3. Deliver duplicate echo (e.g. remote peer moved) still showing lastAckSeq=2
    const resDup = controller.reconcileServerState(
      { x: ack2.x, z: ack2.z, rotY: ack2.rotY, lastAckSeq: 2 },
      nowMs + 10,
    );
    expect(resDup.action).toBe("ignored_stale");
    expect(resDup.isBackward).toBe(false);
    expect(controller.getRenderPose().x).toBeCloseTo(currentPoseBeforeEcho.x, 5);

    // 4. Genuine server correction at seq=4 (server clamped player back by 0.5 units)
    // Must glide smoothly via correction offset instead of instant visual teleport!
    const ack4 = sentPackets[3]!;
    const visualBeforeCorrection = controller.getRenderPose().x;
    const resCorrect = controller.reconcileServerState(
      { x: ack4.x - 0.5, z: ack4.z, rotY: ack4.rotY, lastAckSeq: ack4.seq },
      nowMs + 15,
    );
    expect(resCorrect.action).toBe("corrected");
    expect(resCorrect.isBackward).toBe(true);
    // Immediately after correction, rendered visual pose has NOT teleported abruptly
    expect(controller.getRenderPose().x).toBeCloseTo(visualBeforeCorrection, 3);
    // Over subsequent frames, rendered pose smoothly converges to the corrected target
    for (let j = 0; j < 40; j += 1) {
      controller.step(1 / 60, { up: false, down: false, left: false, right: false }, nowMs + 20 + j * 16.67);
    }
    expect(controller.getRenderPose().x).toBeCloseTo(visualBeforeCorrection - 0.5, 2);
  });

  it("emits ~15 Hz network updates only while moving and zero packets while stationary", () => {
    const controller = new LocalMovementController();
    controller.initializeFromWelcome({ x: 0, z: 0, rotY: 0, lastAckSeq: 0 });

    let sentWhileMoving = 0;
    let nowMs = 0;
    // Move for 2 seconds at 60 FPS
    for (let i = 0; i < 120; i += 1) {
      nowMs += 1000 / 60;
      controller.step(1 / 60, { up: false, down: false, left: false, right: true }, nowMs);
      if (controller.maybeCreateMovePacket(nowMs)) sentWhileMoving += 1;
    }

    // ~15 Hz over 2 seconds => 29-31 packets
    expect(sentWhileMoving).toBeGreaterThanOrEqual(28);
    expect(sentWhileMoving).toBeLessThanOrEqual(32);

    // Stop moving for 3 seconds: at most 1 final resting flush, then strictly 0 packets
    let sentWhileIdle = 0;
    for (let i = 0; i < 180; i += 1) {
      nowMs += 1000 / 60;
      controller.step(1 / 60, { up: false, down: false, left: false, right: false }, nowMs);
      if (controller.maybeCreateMovePacket(nowMs)) sentWhileIdle += 1;
    }
    expect(sentWhileIdle).toBeLessThanOrEqual(1);
  });

  it("interpolates remote players smoothly across irregular jittered intervals without backward jumps", () => {
    const interp = new RemotePlayerInterpolator({ x: -4, z: 0, rotY: 90, lastAckSeq: 0 }, 0);

    // Simulate 15 Hz remote snapshots arriving with heavy irregular jitter (30ms to 115ms gaps)
    const arrivalOffsets = [60, 145, 185, 295, 340, 415, 520, 560, 645, 730, 800];
    const snapshotX = arrivalOffsets.map((t) => -4 + (t / 1000) * LOCAL_MOVE_SPEED);
    let nextSnapIdx = 0;

    let prevX = interp.getRenderPose().x;
    let backwardJumps = 0;
    let maxFrameStep = 0;

    // Render at 60 FPS from t=0 to t=1100ms
    for (let nowMs = 16.67; nowMs <= 1100; nowMs += 16.67) {
      while (nextSnapIdx < arrivalOffsets.length && arrivalOffsets[nextSnapIdx]! <= nowMs) {
        const seq = nextSnapIdx + 1;
        const accepted = interp.pushSnapshot(
          { x: snapshotX[nextSnapIdx]!, z: 0, rotY: 90, lastAckSeq: seq },
          arrivalOffsets[nextSnapIdx]!,
        );
        expect(accepted).toBe(true);
        // Inject a duplicate peer-echo right after (must be ignored)
        expect(
          interp.pushSnapshot(
            { x: snapshotX[nextSnapIdx]!, z: 0, rotY: 90, lastAckSeq: seq },
            arrivalOffsets[nextSnapIdx]! + 10,
          ),
        ).toBe(false);
        nextSnapIdx += 1;
      }

      // Inject an out-of-order stale snapshot midway (must be rejected)
      if (nextSnapIdx >= 4) {
        expect(
          interp.pushSnapshot({ x: snapshotX[0]!, z: 0, rotY: 90, lastAckSeq: 1 }, nowMs),
        ).toBe(false);
      }

      const pose = interp.sample(1 / 60, nowMs);
      if (pose.x < prevX - 1e-4) {
        backwardJumps += 1;
      }
      maxFrameStep = Math.max(maxFrameStep, Math.abs(pose.x - prevX));
      prevX = pose.x;
    }

    expect(backwardJumps).toBe(0);
    // Max single-frame visual jump must stay smooth (no coarse ~0.22u teleport steps)
    expect(maxFrameStep).toBeLessThan(0.14);
    // Final rendered position converges accurately to the last snapshot
    const finalTargetX = snapshotX[snapshotX.length - 1]!;
    expect(Math.abs(interp.getRenderPose().x - finalTargetX)).toBeLessThan(0.05);

    // Shortest-path angle wrap check (-170° -> +170° should go through ±180°, not 0°)
    const midAngle = lerpAngleDeg(-170, 170, 0.5);
    expect(Math.abs(midAngle)).toBeCloseTo(180, 1);
  });

  it("handles touch pointer capture input cleanly on pointer up, pointer cancel, multi-touch, and blur/disconnect reset", () => {
    const input = new MovementInputController();

    // Pointer 1 presses UP; finger drifting outside button never calls pointerUp so UP stays active
    input.pointerDown(1, "up");
    expect(input.getState()).toEqual({ up: true, down: false, left: false, right: false });

    // Multi-touch: second finger presses RIGHT for diagonal movement
    input.pointerDown(2, "right");
    expect(input.getState()).toEqual({ up: true, down: false, left: false, right: true });

    // Releasing pointer 1 stops UP while keeping RIGHT held
    input.pointerUp(1);
    expect(input.getState()).toEqual({ up: false, down: false, left: false, right: true });

    // Cancelling pointer 2 stops RIGHT
    input.pointerCancel(2);
    expect(input.getState()).toEqual({ up: false, down: false, left: false, right: false });

    // Keyboard + touch combined; clearAll (blur / visibility hidden / disconnect) releases everything
    input.setKey("w", true);
    input.pointerDown(7, "left");
    expect(input.hasActiveInput()).toBe(true);
    input.clearAll();
    expect(input.hasActiveInput()).toBe(false);
    expect(input.getState()).toEqual({ up: false, down: false, left: false, right: false });
  });

  it("formats Spike B diagnostics report with all required metrics", () => {
    const diag = new MovementDiagnostics();
    for (let i = 0; i < 60; i += 1) {
      const t = i * (1000 / 60);
      diag.recordFrame(t);
      diag.recordLocalStep({ moved: true, movingInput: true, dt: 1 / 60 });
      if (i % 4 === 0) diag.recordNetworkMoveSent();
      if (i % 4 === 0) diag.recordRemoteStateReceived(t);
    }
    diag.recordReconcile({ action: "ignored_stale", errorDistance: 0, isBackward: false });

    const summary = diag.getSummary();
    expect(summary.localFps).toBeGreaterThanOrEqual(55);
    expect(summary.localMoveUpdateRateHz).toBeGreaterThanOrEqual(55);
    expect(summary.networkMoveSendRateHz).toBeCloseTo(15, 0);
    expect(summary.remoteStateReceiveRateHz).toBeCloseTo(15, 0);
    expect(summary.staleLocalEchoesIgnored).toBe(1);
    expect(summary.backwardLocalCorrections).toBe(0);

    const report = formatSpikeBReport({
      wsUrl: "wss://our-museum-realtime.our-museum-realtime-edge.workers.dev/ws",
      roomCode: "test-room",
      visitorsCount: 2,
      status: "connected",
      durationSec: 30,
      rttLast: 55,
      rttAvg: 62,
      rttP95: 94,
      rttSampleCount: 15,
      reconnects: 0,
      diagnostics: summary,
      userAgent: "TestAgent",
    });

    expect(report).toContain("Local FPS:");
    expect(report).toContain("Local move update rate:");
    expect(report).toContain("Network move send rate:");
    expect(report).toContain("Remote state receive rate:");
    expect(report).toContain("RTT: last=55 ms, avg=62 ms, p95=94 ms");
    expect(report).toContain("Reconnects: 0");
    expect(report).toContain("Stale/ignored local server echoes: 1");
    expect(report).toContain("Backward local corrections: 0");
    expect(report).toContain("Connected for: 30s");
  });

  it("30-second dual-client simultaneous movement stress test under 50-100ms delay + variable jitter", () => {
    const rand = mulberry32(20261218);

    // Client A runs at 60 FPS, Client B runs at 120 FPS (heterogeneous devices like Android + PC)
    const clientA = {
      id: "alice",
      fps: 60,
      dt: 1 / 60,
      local: new LocalMovementController(),
      remote: new RemotePlayerInterpolator({ x: 1.5, z: 0, rotY: 0, lastAckSeq: 0 }, 0),
      diag: new MovementDiagnostics(),
      nextFrameMs: 0,
      localBackwardSnaps: 0,
      prevRenderX: -1.5,
      prevRenderZ: 0,
      prevDirX: 0,
      prevDirZ: 0,
      remoteDiscrepancies: [] as number[],
    };

    const clientB = {
      id: "bob",
      fps: 120,
      dt: 1 / 120,
      local: new LocalMovementController(),
      remote: new RemotePlayerInterpolator({ x: -1.5, z: 0, rotY: 0, lastAckSeq: 0 }, 0),
      diag: new MovementDiagnostics(),
      nextFrameMs: 0,
      localBackwardSnaps: 0,
      prevRenderX: 1.5,
      prevRenderZ: 0,
      prevDirX: 0,
      prevDirZ: 0,
      remoteDiscrepancies: [] as number[],
    };

    clientA.local.initializeFromWelcome({ x: -1.5, z: 0, rotY: 0, lastAckSeq: 0 });
    clientB.local.initializeFromWelcome({ x: 1.5, z: 0, rotY: 0, lastAckSeq: 0 });

    // Authoritative server state + ordered TCP-like delayed channels with 50-100ms RTT & jitter
    const serverState: Record<string, RealtimePlayerSnapshot> = {
      alice: { id: "alice", role: "host", color: "#6C9BD2", x: -1.5, z: 0, rotY: 0, lastAckSeq: 0 },
      bob: { id: "bob", role: "guest", color: "#E86A8A", x: 1.5, z: 0, rotY: 0, lastAckSeq: 0 },
    };

    interface QueuedPacket {
      deliverAtMs: number;
      run: () => void;
    }
    const networkQueue: QueuedPacket[] = [];
    let lastClientToServerDeliverA = 0;
    let lastClientToServerDeliverB = 0;
    let lastServerToClientDeliverA = 0;
    let lastServerToClientDeliverB = 0;
    let serverAcceptedMoves = 0;

    // 50-100ms total network delay (25-50ms one-way) + ±15ms variable jitter, preserving TCP FIFO ordering
    const sampleOneWayMs = () => 25 + rand() * 25 + (rand() - 0.5) * 15;

    const schedulePacket = (deliverAtMs: number, run: () => void) => {
      networkQueue.push({ deliverAtMs, run });
    };

    const broadcastFromServer = (serverNowMs: number) => {
      const snapshot: RealtimePlayerSnapshot[] = [
        { ...serverState.alice! },
        { ...serverState.bob! },
      ];

      const deliverA = Math.max(
        lastServerToClientDeliverA + 1,
        serverNowMs + Math.max(15, sampleOneWayMs()),
      );
      lastServerToClientDeliverA = deliverA;
      schedulePacket(deliverA, () => {
        const selfSnap = snapshot.find((p) => p.id === "alice")!;
        const peerSnap = snapshot.find((p) => p.id === "bob")!;
        clientA.diag.recordReconcile(clientA.local.reconcileServerState(selfSnap, deliverA));
        if (clientA.remote.pushSnapshot(peerSnap, deliverA)) {
          clientA.diag.recordRemoteStateReceived(deliverA);
        }
      });

      const deliverB = Math.max(
        lastServerToClientDeliverB + 1,
        serverNowMs + Math.max(15, sampleOneWayMs()),
      );
      lastServerToClientDeliverB = deliverB;
      schedulePacket(deliverB, () => {
        const selfSnap = snapshot.find((p) => p.id === "bob")!;
        const peerSnap = snapshot.find((p) => p.id === "alice")!;
        clientB.diag.recordReconcile(clientB.local.reconcileServerState(selfSnap, deliverB));
        if (clientB.remote.pushSnapshot(peerSnap, deliverB)) {
          clientB.diag.recordRemoteStateReceived(deliverB);
        }
      });
    };

    // Continuous 30-second movement pattern: patrol back and forth + diagonals across the room
    const inputForA = (tSec: number) => {
      const phase = Math.floor(tSec / 3) % 4;
      return {
        up: phase === 1 || phase === 2,
        down: phase === 3,
        left: phase === 2 || phase === 3,
        right: phase === 0 || phase === 1,
      };
    };

    const inputForB = (tSec: number) => {
      const phase = Math.floor((tSec + 1.5) / 3) % 4;
      return {
        up: phase === 0 || phase === 3,
        down: phase === 1 || phase === 2,
        left: phase === 0 || phase === 1,
        right: phase === 2 || phase === 3,
      };
    };

    const durationMs = 30_000;
    const settleMs = 500; // 0.5s stop at end to verify convergence

    for (let tMs = 0; tMs <= durationMs + settleMs; tMs += 1) {
      // Deliver any network packets due at tMs
      for (let i = networkQueue.length - 1; i >= 0; i -= 1) {
        if (networkQueue[i]!.deliverAtMs <= tMs) {
          const pkt = networkQueue.splice(i, 1)[0]!;
          pkt.run();
        }
      }

      const tSec = tMs / 1000;
      const isSettling = tMs > durationMs;

      // Tick Client A (60 FPS)
      if (tMs >= clientA.nextFrameMs) {
        clientA.nextFrameMs += 1000 / clientA.fps;
        clientA.diag.recordFrame(tMs);
        const inp = isSettling ? { up: false, down: false, left: false, right: false } : inputForA(tSec);
        const step = clientA.local.step(clientA.dt, inp, tMs);
        clientA.diag.recordLocalStep(step);

        const pose = clientA.local.getRenderPose();
        const dirX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const dirZ = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        if (dirX === clientA.prevDirX && dirZ === clientA.prevDirZ && (dirX !== 0 || dirZ !== 0)) {
          const moveDot = (pose.x - clientA.prevRenderX) * dirX + (pose.z - clientA.prevRenderZ) * dirZ;
          if (moveDot < -1e-4) clientA.localBackwardSnaps += 1;
        }
        clientA.prevRenderX = pose.x;
        clientA.prevRenderZ = pose.z;
        clientA.prevDirX = dirX;
        clientA.prevDirZ = dirZ;

        const pkt = clientA.local.maybeCreateMovePacket(tMs);
        if (pkt) {
          clientA.diag.recordNetworkMoveSent();
          const deliverAt = Math.max(
            lastClientToServerDeliverA + 1,
            tMs + Math.max(15, sampleOneWayMs()),
          );
          lastClientToServerDeliverA = deliverAt;
          schedulePacket(deliverAt, () => {
            if ((pkt.seq ?? 0) > (serverState.alice!.lastAckSeq ?? 0)) {
              serverState.alice = {
                ...serverState.alice!,
                x: pkt.x,
                z: pkt.z,
                rotY: pkt.rotY ?? 0,
                lastAckSeq: pkt.seq ?? 0,
              };
              serverAcceptedMoves += 1;
              broadcastFromServer(deliverAt);
            }
          });
        }

        const remoteBOnA = clientA.remote.sample(clientA.dt, tMs);
        if (!isSettling && tMs > 500) {
          const trueB = clientB.local.getRenderPose();
          clientA.remoteDiscrepancies.push(Math.hypot(remoteBOnA.x - trueB.x, remoteBOnA.z - trueB.z));
        }
      }

      // Tick Client B (120 FPS)
      if (tMs >= clientB.nextFrameMs) {
        clientB.nextFrameMs += 1000 / clientB.fps;
        clientB.diag.recordFrame(tMs);
        const inp = isSettling ? { up: false, down: false, left: false, right: false } : inputForB(tSec);
        const step = clientB.local.step(clientB.dt, inp, tMs);
        clientB.diag.recordLocalStep(step);

        const pose = clientB.local.getRenderPose();
        const dirX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const dirZ = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        if (dirX === clientB.prevDirX && dirZ === clientB.prevDirZ && (dirX !== 0 || dirZ !== 0)) {
          const moveDot = (pose.x - clientB.prevRenderX) * dirX + (pose.z - clientB.prevRenderZ) * dirZ;
          if (moveDot < -1e-4) clientB.localBackwardSnaps += 1;
        }
        clientB.prevRenderX = pose.x;
        clientB.prevRenderZ = pose.z;
        clientB.prevDirX = dirX;
        clientB.prevDirZ = dirZ;

        const pkt = clientB.local.maybeCreateMovePacket(tMs);
        if (pkt) {
          clientB.diag.recordNetworkMoveSent();
          const deliverAt = Math.max(
            lastClientToServerDeliverB + 1,
            tMs + Math.max(15, sampleOneWayMs()),
          );
          lastClientToServerDeliverB = deliverAt;
          schedulePacket(deliverAt, () => {
            if ((pkt.seq ?? 0) > (serverState.bob!.lastAckSeq ?? 0)) {
              serverState.bob = {
                ...serverState.bob!,
                x: pkt.x,
                z: pkt.z,
                rotY: pkt.rotY ?? 0,
                lastAckSeq: pkt.seq ?? 0,
              };
              serverAcceptedMoves += 1;
              broadcastFromServer(deliverAt);
            }
          });
        }

        const remoteAOnB = clientB.remote.sample(clientB.dt, tMs);
        if (!isSettling && tMs > 500) {
          const trueA = clientA.local.getRenderPose();
          clientB.remoteDiscrepancies.push(Math.hypot(remoteAOnB.x - trueA.x, remoteAOnB.z - trueA.z));
        }
      }
    }

    const summaryA = clientA.diag.getSummary();
    const summaryB = clientB.diag.getSummary();

    // 1. ZERO backward snaps / corrections on BOTH clients during the entire 30s session
    expect(clientA.localBackwardSnaps).toBe(0);
    expect(clientB.localBackwardSnaps).toBe(0);
    expect(summaryA.backwardLocalCorrections).toBe(0);
    expect(summaryB.backwardLocalCorrections).toBe(0);

    // 2. Stale/peer echoes were actively filtered instead of snapping backward
    expect(summaryA.staleLocalEchoesIgnored).toBeGreaterThan(200);
    expect(summaryB.staleLocalEchoesIgnored).toBeGreaterThan(200);

    // 3. Continuous display-rate local movement (60 Hz on A, 120 Hz on B) while network stays ~15 Hz
    expect(summaryA.localMoveUpdateRateHz).toBeGreaterThanOrEqual(55);
    expect(summaryB.localMoveUpdateRateHz).toBeGreaterThanOrEqual(110);
    expect(summaryA.networkMoveSendRateHz).toBeGreaterThanOrEqual(13.5);
    expect(summaryA.networkMoveSendRateHz).toBeLessThanOrEqual(16.0);
    expect(summaryB.networkMoveSendRateHz).toBeGreaterThanOrEqual(13.5);
    expect(summaryB.networkMoveSendRateHz).toBeLessThanOrEqual(16.0);

    // 4. All sent movement packets delivered and acknowledged cleanly
    expect(serverAcceptedMoves).toBe(summaryA.networkMovePacketsSent + summaryB.networkMovePacketsSent);
    expect(summaryA.remoteStateUpdatesReceived).toBeGreaterThanOrEqual(summaryB.networkMovePacketsSent - 5);
    expect(summaryB.remoteStateUpdatesReceived).toBeGreaterThanOrEqual(summaryA.networkMovePacketsSent - 5);

    // 5. Bounded in-motion discrepancy (delay + interp buffer <= ~0.95 units at 3.4 u/s) & tight final convergence
    const avgDiscA =
      clientA.remoteDiscrepancies.reduce((s, v) => s + v, 0) / clientA.remoteDiscrepancies.length;
    const avgDiscB =
      clientB.remoteDiscrepancies.reduce((s, v) => s + v, 0) / clientB.remoteDiscrepancies.length;
    expect(avgDiscA).toBeLessThan(0.85);
    expect(avgDiscB).toBeLessThan(0.85);

    // After settling 500ms at rest, both clients converge within 0.05 units of each other's true pose
    const finalAOnB = clientB.remote.getRenderPose();
    const finalTrueA = clientA.local.getRenderPose();
    const finalBOnA = clientA.remote.getRenderPose();
    const finalTrueB = clientB.local.getRenderPose();
    expect(Math.hypot(finalAOnB.x - finalTrueA.x, finalAOnB.z - finalTrueA.z)).toBeLessThan(0.05);
    expect(Math.hypot(finalBOnA.x - finalTrueB.x, finalBOnA.z - finalTrueB.z)).toBeLessThan(0.05);
  });
});
