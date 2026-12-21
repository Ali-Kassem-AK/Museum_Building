import { type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  type RealtimePlayerSnapshot,
  type RealtimeServerMessage,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { useAppStore } from "../store.js";
import { copyText } from "../lib/clipboard.js";
import { average, getRealtimeEndpoints, percentile } from "../lib/endpoints.js";
import {
  LocalMovementController,
  MovementDiagnostics,
  MovementInputController,
  RemotePlayerInterpolator,
  formatSpikeBReport,
  type MoveDirection,
} from "./movementEngine.js";

interface PlayerRosterEntry {
  id: string;
  role: string;
  color: string;
}

type ConnStatus = "idle" | "waking" | "connecting" | "connected" | "reconnecting" | "error";

declare global {
  interface Window {
    __SPIKE_B_DIAGNOSTICS__?: () => {
      status: ConnStatus;
      roomCode: string;
      selfId: string | null;
      visitorsCount: number;
      localPose: { x: number; z: number; rotY: number };
      localSeq: { seq: number; lastAckSeq: number; pendingCount: number };
      remotePoses: Record<string, { x: number; z: number; rotY: number; interpDelayMs: number }>;
      rtt: { last: number; avg: number; p95: number; samples: number };
      reconnects: number;
      serverErrorCount: number;
      diagnostics: ReturnType<MovementDiagnostics["getSummary"]>;
      report: string;
    };
  }
}

function getStablePlayerId(): string {
  try {
    const existing = window.sessionStorage.getItem("om_spike_player_id");
    if (existing && /^[A-Za-z0-9_-]{1,64}$/.test(existing)) return existing;
    const created = `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    window.sessionStorage.setItem("om_spike_player_id", created);
    return created;
  } catch {
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function hasRosterChanged(
  prev: readonly PlayerRosterEntry[],
  next: readonly RealtimePlayerSnapshot[],
): boolean {
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (!a || !b || a.id !== b.id || a.role !== b.role || a.color !== b.color) {
      return true;
    }
  }
  return false;
}

function AvatarVisual({ color, isSelf }: { color: string; isSelf: boolean }) {
  return (
    <>
      <mesh position={[0, 0.7, 0]}>
        <capsuleGeometry args={[0.28, 0.7, 8, 16]} />
        <meshStandardMaterial color={color} roughness={0.45} />
      </mesh>
      <mesh position={[0, 1.48, 0]}>
        <sphereGeometry args={[0.24, 16, 16]} />
        <meshStandardMaterial color="#FFE0CC" roughness={0.5} />
      </mesh>
      {/* Subtle eyes on +Z front so character facing direction is clearly visible */}
      <mesh position={[-0.08, 1.5, 0.21]}>
        <sphereGeometry args={[0.032, 8, 8]} />
        <meshBasicMaterial color="#3A2A2D" />
      </mesh>
      <mesh position={[0.08, 1.5, 0.21]}>
        <sphereGeometry args={[0.032, 8, 8]} />
        <meshBasicMaterial color="#3A2A2D" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.35, 0.48, 24]} />
        <meshBasicMaterial color={isSelf ? "#E86A8A" : "#6C9BD2"} />
      </mesh>
    </>
  );
}

function SelfAvatarMesh({
  color,
  localControllerRef,
  inputRef,
  socketRef,
  diagnosticsRef,
}: {
  color: string;
  localControllerRef: MutableRefObject<LocalMovementController>;
  inputRef: MutableRefObject<MovementInputController>;
  socketRef: MutableRefObject<WebSocket | null>;
  diagnosticsRef: MutableRefObject<MovementDiagnostics>;
}) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((_state, delta) => {
    const nowMs = performance.now();
    const controller = localControllerRef.current;

    // 1. Continuous per-frame local prediction (frame-rate independent, zero React state updates)
    const stepResult = controller.step(delta, inputRef.current.getState(), nowMs);
    diagnosticsRef.current.recordLocalStep(stepResult);

    // 2. Throttled ~15 Hz network snapshot (only while moving, using latest predicted position)
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const movePacket = controller.maybeCreateMovePacket(nowMs);
      if (movePacket) {
        ws.send(JSON.stringify(movePacket));
        diagnosticsRef.current.recordNetworkMoveSent();
      }
    }

    // 3. Apply rendered local pose directly to Three.js mesh in the same frame
    const g = groupRef.current;
    if (g) {
      const pose = controller.getRenderPose();
      g.position.set(pose.x, 0, pose.z);
      g.rotation.y = THREE.MathUtils.degToRad(pose.rotY);
    }
  });

  const initial = localControllerRef.current.getRenderPose();
  return (
    <group
      ref={groupRef}
      position={[initial.x, 0, initial.z]}
      rotation={[0, THREE.MathUtils.degToRad(initial.rotY), 0]}
    >
      <AvatarVisual color={color} isSelf={true} />
    </group>
  );
}

function RemoteAvatarMesh({
  playerId,
  color,
  remoteInterpolatorsRef,
}: {
  playerId: string;
  color: string;
  remoteInterpolatorsRef: MutableRefObject<Map<string, RemotePlayerInterpolator>>;
}) {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((_state, delta) => {
    const g = groupRef.current;
    const interp = remoteInterpolatorsRef.current.get(playerId);
    if (!g || !interp) return;
    const pose = interp.sample(delta, performance.now());
    g.position.set(pose.x, 0, pose.z);
    g.rotation.y = THREE.MathUtils.degToRad(pose.rotY);
  });

  const initial = remoteInterpolatorsRef.current.get(playerId)?.getRenderPose() ?? {
    x: 0,
    z: 0,
    rotY: 0,
  };
  return (
    <group
      ref={groupRef}
      position={[initial.x, 0, initial.z]}
      rotation={[0, THREE.MathUtils.degToRad(initial.rotY), 0]}
    >
      <AvatarVisual color={color} isSelf={false} />
    </group>
  );
}

function FrameTelemetryTracker({
  diagnosticsRef,
}: {
  diagnosticsRef: MutableRefObject<MovementDiagnostics>;
}) {
  useFrame(() => {
    diagnosticsRef.current.recordFrame(performance.now());
  });
  return null;
}

function SharedRoomScene({
  roster,
  selfId,
  localControllerRef,
  remoteInterpolatorsRef,
  inputRef,
  socketRef,
  diagnosticsRef,
}: {
  roster: PlayerRosterEntry[];
  selfId: string | null;
  localControllerRef: MutableRefObject<LocalMovementController>;
  remoteInterpolatorsRef: MutableRefObject<Map<string, RemotePlayerInterpolator>>;
  inputRef: MutableRefObject<MovementInputController>;
  socketRef: MutableRefObject<WebSocket | null>;
  diagnosticsRef: MutableRefObject<MovementDiagnostics>;
}) {
  return (
    <>
      <color attach="background" args={["#FFEFF4"]} />
      <ambientLight intensity={0.9} color="#FFF4F7" />
      <directionalLight position={[5, 9, 6]} intensity={0.9} color="#FFF6E8" />

      <FrameTelemetryTracker diagnosticsRef={diagnosticsRef} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[14, 10]} />
        <meshStandardMaterial color="#E9D5C0" roughness={0.85} />
      </mesh>
      <gridHelper args={[14, 14, "#E6B8C4", "#F2D5DD"]} position={[0, 0.01, 0]} />

      <mesh position={[0, 0.6, -5]}>
        <boxGeometry args={[14.2, 1.2, 0.2]} />
        <meshStandardMaterial color="#FFF4F7" />
      </mesh>
      <mesh position={[0, 0.6, 5]}>
        <boxGeometry args={[14.2, 1.2, 0.2]} />
        <meshStandardMaterial color="#FFF4F7" />
      </mesh>
      <mesh position={[7, 0.6, 0]}>
        <boxGeometry args={[0.2, 1.2, 10]} />
        <meshStandardMaterial color="#FFF4F7" />
      </mesh>
      <mesh position={[-7, 0.6, 0]}>
        <boxGeometry args={[0.2, 1.2, 10]} />
        <meshStandardMaterial color="#FFF4F7" />
      </mesh>

      {roster.map((p) =>
        p.id === selfId ? (
          <SelfAvatarMesh
            key={p.id}
            color={p.color}
            localControllerRef={localControllerRef}
            inputRef={inputRef}
            socketRef={socketRef}
            diagnosticsRef={diagnosticsRef}
          />
        ) : (
          <RemoteAvatarMesh
            key={p.id}
            playerId={p.id}
            color={p.color}
            remoteInterpolatorsRef={remoteInterpolatorsRef}
          />
        ),
      )}
    </>
  );
}

export function SpikeB() {
  const locale = useAppStore((s) => s.locale);
  const [roomCode, setRoomCode] = useState("love-1");
  const [status, setStatus] = useState<ConnStatus>("idle");
  const [wakeElapsedSec, setWakeElapsedSec] = useState(0);
  const [friendlyError, setFriendlyError] = useState<string | null>(null);
  const [roster, setRoster] = useState<PlayerRosterEntry[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [rttLast, setRttLast] = useState<number>(0);
  const [rttAvg, setRttAvg] = useState<number>(0);
  const [rttP95, setRttP95] = useState<number>(0);
  const [reconnects, setReconnects] = useState<number>(0);
  const [copied, setCopied] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const playerIdRef = useRef<string>(getStablePlayerId());
  const intentionalLeaveRef = useRef(false);
  const mountedRef = useRef(true);
  const localControllerRef = useRef<LocalMovementController>(new LocalMovementController());
  const remoteInterpolatorsRef = useRef<Map<string, RemotePlayerInterpolator>>(new Map());
  const inputRef = useRef<MovementInputController>(new MovementInputController());
  const diagnosticsRef = useRef<MovementDiagnostics>(new MovementDiagnostics());
  const rttSamplesRef = useRef<number[]>([]);
  const connectedAtRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const serverErrorCountRef = useRef(0);

  // Refs mirroring latest values for zero-stale diagnostics / report generation
  const statusRef = useRef<ConnStatus>(status);
  const roomCodeRef = useRef<string>(roomCode);
  const selfIdRef = useRef<string | null>(selfId);
  const rosterCountRef = useRef<number>(roster.length);
  const rttLastRef = useRef<number>(rttLast);
  const rttAvgRef = useRef<number>(rttAvg);
  const rttP95Ref = useRef<number>(rttP95);
  const reconnectsRef = useRef<number>(reconnects);

  statusRef.current = status;
  roomCodeRef.current = roomCode;
  selfIdRef.current = selfId;
  rosterCountRef.current = roster.length;
  rttLastRef.current = rttLast;
  rttAvgRef.current = rttAvg;
  rttP95Ref.current = rttP95;
  reconnectsRef.current = reconnects;

  const endpoints = getRealtimeEndpoints();
  const wsUrl = endpoints?.wsUrl ?? null;
  const healthUrl = endpoints?.healthUrl ?? null;

  const syncRemoteInterpolators = useCallback(
    (
      players: readonly RealtimePlayerSnapshot[],
      myId: string,
      nowMs: number,
      isWelcome: boolean,
    ) => {
      const activeRemoteIds = new Set<string>();
      for (const p of players) {
        if (p.id === myId) continue;
        activeRemoteIds.add(p.id);
        const existing = remoteInterpolatorsRef.current.get(p.id);
        if (!existing || isWelcome) {
          remoteInterpolatorsRef.current.set(p.id, new RemotePlayerInterpolator(p, nowMs));
        } else {
          const accepted = existing.pushSnapshot(p, nowMs);
          if (accepted) {
            diagnosticsRef.current.recordRemoteStateReceived(nowMs);
          }
        }
      }
      for (const id of remoteInterpolatorsRef.current.keys()) {
        if (!activeRemoteIds.has(id)) {
          remoteInterpolatorsRef.current.delete(id);
        }
      }
    },
    [],
  );

  const cleanupSocket = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    inputRef.current.clearAll();
    const existing = socketRef.current;
    socketRef.current = null;
    if (existing) {
      try {
        existing.close(1000, "client_leave");
      } catch {
        // Ignore already-closed socket
      }
    }
    remoteInterpolatorsRef.current.clear();
    setSelfId(null);
    setRoster([]);
  }, []);

  const checkServerHealth = useCallback(async (): Promise<boolean> => {
    if (!healthUrl) return false;
    setStatus("waking");
    setWakeElapsedSec(0);

    const maxWaitMs = 30_000;
    const startedAt = Date.now();
    const tick = window.setInterval(() => {
      if (mountedRef.current) {
        setWakeElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
      }
    }, 1000);

    try {
      let attempt = 0;
      while (
        mountedRef.current &&
        !intentionalLeaveRef.current &&
        Date.now() - startedAt < maxWaitMs
      ) {
        const controller = new AbortController();
        const perAttemptTimeout = window.setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(healthUrl, { cache: "no-store", signal: controller.signal });
          if (res.ok) return true;
        } catch {
          // Retry with backoff
        } finally {
          window.clearTimeout(perAttemptTimeout);
        }

        const remaining = maxWaitMs - (Date.now() - startedAt);
        if (remaining <= 0) break;
        const backoffMs = Math.min(4000, Math.round(1000 * Math.pow(1.4, attempt)), remaining);
        attempt += 1;
        await new Promise((r) => setTimeout(r, backoffMs));
      }
      return false;
    } finally {
      window.clearInterval(tick);
    }
  }, [healthUrl]);

  const connectToRoom = useCallback(
    async (code: string, isReconnect = false) => {
      if (!wsUrl) {
        setStatus("error");
        setFriendlyError(t(locale, "spikeB.notConfigured"));
        return;
      }

      const safeCode = code.trim().replace(/[^A-Za-z0-9_-]/g, "") || "love-1";
      intentionalLeaveRef.current = false;
      setFriendlyError(null);

      if (!isReconnect) {
        reconnectAttemptRef.current = 0;
        connectedAtRef.current = null;
        rttSamplesRef.current = [];
        serverErrorCountRef.current = 0;
        diagnosticsRef.current.reset();
        setRttLast(0);
        setRttAvg(0);
        setRttP95(0);
        setReconnects(0);

        const healthy = await checkServerHealth();
        if (!mountedRef.current || intentionalLeaveRef.current) return;
        if (!healthy) {
          setStatus("error");
          setFriendlyError(t(locale, "spikeB.errorFriendly"));
          return;
        }
      }

      setStatus(isReconnect ? "reconnecting" : "connecting");

      const fullUrl = `${wsUrl}?room=${encodeURIComponent(safeCode)}&playerId=${encodeURIComponent(playerIdRef.current)}`;
      const ws = new WebSocket(fullUrl);
      socketRef.current = ws;

      let rejectedAsFull = false;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        reconnectAttemptRef.current = 0;
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        if (isReconnect) setReconnects((c) => c + 1);
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current || typeof event.data !== "string") return;
        let msg: RealtimeServerMessage;
        try {
          msg = JSON.parse(event.data) as RealtimeServerMessage;
        } catch {
          return;
        }

        const nowMs = performance.now();

        if (msg.type === "welcome") {
          setStatus("connected");
          setSelfId(msg.selfId);
          selfIdRef.current = msg.selfId;

          const me = msg.players.find((p) => p.id === msg.selfId);
          if (me) {
            // Welcome (initial join or reconnect) initializes/restores authoritative local position
            localControllerRef.current.initializeFromWelcome(me);
          }

          syncRemoteInterpolators(msg.players, msg.selfId, nowMs, true);
          setRoster(msg.players.map((p) => ({ id: p.id, role: p.role, color: p.color })));

          // Fire an initial RTT ping immediately
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "rtt_ping", t: performance.now() }));
          }
        } else if (msg.type === "state") {
          const myId = selfIdRef.current ?? playerIdRef.current;

          // 1. Reconcile local player strictly via sequence acks (never overwrite with stale echo)
          const serverSelf = msg.players.find((p) => p.id === myId);
          if (serverSelf) {
            const reconcile = localControllerRef.current.reconcileServerState(serverSelf, nowMs);
            diagnosticsRef.current.recordReconcile(reconcile);
          }

          // 2. Push remote player snapshots into their smooth interpolators
          syncRemoteInterpolators(msg.players, myId, nowMs, false);

          // 3. Only trigger React state update when room membership (join/leave) actually changes
          setRoster((prev) =>
            hasRosterChanged(prev, msg.players)
              ? msg.players.map((p) => ({ id: p.id, role: p.role, color: p.color }))
              : prev,
          );
        } else if (msg.type === "rtt_pong") {
          const rtt = Math.max(1, Math.round(performance.now() - msg.t));
          rttSamplesRef.current.push(rtt);
          if (rttSamplesRef.current.length > 60) rttSamplesRef.current.shift();
          setRttLast(rtt);
          setRttAvg(Math.round(average(rttSamplesRef.current)));
          setRttP95(Math.round(percentile(rttSamplesRef.current, 95)));
        } else if (msg.type === "error") {
          serverErrorCountRef.current += 1;
          if (msg.code === "room_full") {
            rejectedAsFull = true;
            setStatus("error");
            setFriendlyError(t(locale, "spikeB.roomFull"));
          }
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect/error state cleanly
      };

      ws.onclose = (ev) => {
        if (socketRef.current === ws) socketRef.current = null;
        inputRef.current.clearAll();
        if (!mountedRef.current) return;

        if (rejectedAsFull || ev.code === 4001) {
          setStatus("error");
          setFriendlyError(t(locale, "spikeB.roomFull"));
          return;
        }

        if (intentionalLeaveRef.current || ev.code === 1000) {
          setStatus("idle");
          return;
        }

        // Auto-reconnect with bounded exponential backoff
        if (reconnectAttemptRef.current < 6) {
          const delay = Math.min(8000, 1000 * Math.pow(1.5, reconnectAttemptRef.current));
          reconnectAttemptRef.current += 1;
          setStatus("reconnecting");
          reconnectTimerRef.current = window.setTimeout(() => {
            void connectToRoom(safeCode, true);
          }, delay);
        } else {
          setStatus("error");
          setFriendlyError(t(locale, "spikeB.errorFriendly"));
        }
      };
    },
    [checkServerHealth, locale, syncRemoteInterpolators, wsUrl],
  );

  // Periodic 2s RTT ping (preserves Cloudflare Free quota)
  useEffect(() => {
    const pingTimer = window.setInterval(() => {
      const ws = socketRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "rtt_ping", t: performance.now() }));
      }
    }, 2000);

    return () => {
      window.clearInterval(pingTimer);
    };
  }, []);

  // Keyboard listeners + blur/visibility safety guards to prevent stuck movement
  useEffect(() => {
    const isTypingInField = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
    };

    const onDown = (e: KeyboardEvent) => {
      if (isTypingInField(e.target)) return;
      inputRef.current.setKey(e.key, true);
    };
    const onUp = (e: KeyboardEvent) => {
      inputRef.current.setKey(e.key, false);
    };
    const onBlur = () => {
      inputRef.current.clearAll();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        inputRef.current.clearAll();
      }
    };

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const buildReport = useCallback(() => {
    const durationSec = connectedAtRef.current
      ? Math.round((Date.now() - connectedAtRef.current) / 1000)
      : 0;
    return formatSpikeBReport({
      wsUrl,
      roomCode: roomCodeRef.current,
      visitorsCount: rosterCountRef.current,
      status: statusRef.current,
      durationSec,
      rttLast: rttLastRef.current,
      rttAvg: rttAvgRef.current,
      rttP95: rttP95Ref.current,
      rttSampleCount: rttSamplesRef.current.length,
      reconnects: reconnectsRef.current,
      diagnostics: diagnosticsRef.current.getSummary(),
      userAgent: navigator.userAgent,
    });
  }, [wsUrl]);

  // Expose read-only telemetry snapshot for automated verification
  useEffect(() => {
    window.__SPIKE_B_DIAGNOSTICS__ = () => {
      const remotePoses: Record<
        string,
        { x: number; z: number; rotY: number; interpDelayMs: number }
      > = {};
      for (const [id, interp] of remoteInterpolatorsRef.current.entries()) {
        const pose = interp.getRenderPose();
        remotePoses[id] = {
          ...pose,
          interpDelayMs: Math.round(interp.getInterpDelayMs()),
        };
      }
      return {
        status: statusRef.current,
        roomCode: roomCodeRef.current,
        selfId: selfIdRef.current,
        visitorsCount: rosterCountRef.current,
        localPose: localControllerRef.current.getRenderPose(),
        localSeq: localControllerRef.current.getSequenceState(),
        remotePoses,
        rtt: {
          last: rttLastRef.current,
          avg: rttAvgRef.current,
          p95: rttP95Ref.current,
          samples: rttSamplesRef.current.length,
        },
        reconnects: reconnectsRef.current,
        serverErrorCount: serverErrorCountRef.current,
        diagnostics: diagnosticsRef.current.getSummary(),
        report: buildReport(),
      };
    };
    return () => {
      delete window.__SPIKE_B_DIAGNOSTICS__;
    };
  }, [buildReport]);

  useEffect(() => {
    mountedRef.current = true;
    const onPageHide = () => {
      intentionalLeaveRef.current = true;
      const existing = socketRef.current;
      socketRef.current = null;
      if (existing && existing.readyState === WebSocket.OPEN) {
        try {
          existing.close(1000, "client_leave");
        } catch {
          // Ignore already-closed socket
        }
      }
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      mountedRef.current = false;
      intentionalLeaveRef.current = true;
      cleanupSocket();
    };
  }, [cleanupSocket]);

  const handleLeave = () => {
    intentionalLeaveRef.current = true;
    cleanupSocket();
    setStatus("idle");
  };

  const handleCopy = async () => {
    const ok = await copyText(buildReport());
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Pointer-capture touch/mouse hold handlers: finger drifting outside button never interrupts movement
  const holdButton = (dir: MoveDirection) => {
    const releasePointer = (e: PointerEvent<HTMLButtonElement>) => {
      inputRef.current.pointerUp(e.pointerId);
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if pointer was already released by browser
      }
    };

    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Graceful fallback if synthetic pointer event cannot be captured
        }
        inputRef.current.pointerDown(e.pointerId, dir);
      },
      onPointerUp: releasePointer,
      onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => {
        inputRef.current.pointerCancel(e.pointerId);
        try {
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore already-released pointer
        }
      },
      onLostPointerCapture: (e: PointerEvent<HTMLButtonElement>) => {
        inputRef.current.pointerCancel(e.pointerId);
      },
      onContextMenu: (e: { preventDefault: () => void }) => {
        e.preventDefault();
      },
    };
  };

  return (
    <div className="relative h-[calc(100dvh-64px)] w-full overflow-hidden">
      <Canvas dpr={[1, 2]} camera={{ position: [0, 8.5, 9.5], fov: 50 }}>
        <SharedRoomScene
          roster={roster}
          selfId={selfId}
          localControllerRef={localControllerRef}
          remoteInterpolatorsRef={remoteInterpolatorsRef}
          inputRef={inputRef}
          socketRef={socketRef}
          diagnosticsRef={diagnosticsRef}
        />
      </Canvas>

      <div
        className="absolute top-3 start-3 end-3 sm:end-auto sm:w-88 rounded-2xl p-3.5 backdrop-blur-md"
        style={{
          background: "rgba(255, 249, 245, 0.9)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-bold">{t(locale, "spikeB.title")}</h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{
              background: status === "connected" ? "var(--om-mint-soft)" : "var(--om-secondary)",
              color: status === "connected" ? "var(--om-mint-text)" : "var(--om-ink)",
            }}
          >
            {status === "connected"
              ? t(locale, "status.online")
              : status === "waking"
                ? t(locale, "status.waking")
                : status === "reconnecting"
                  ? t(locale, "status.reconnecting")
                  : status === "connecting"
                    ? t(locale, "status.connecting")
                    : t(locale, "spikeB.roomCode")}
          </span>
        </div>

        <div className="flex gap-2 mb-2.5">
          <input
            type="text"
            value={roomCode}
            disabled={status === "connected" || status === "connecting" || status === "waking"}
            onChange={(e) => setRoomCode(e.target.value)}
            aria-label={t(locale, "spikeB.roomCode")}
            className="flex-1 rounded-xl px-3 text-sm bg-white border"
            style={{ borderColor: "var(--om-border-soft)", minHeight: "44px" }}
          />
          {status === "connected" ? (
            <button
              type="button"
              onClick={handleLeave}
              className="rounded-xl px-4 text-sm font-bold"
              style={{ background: "var(--om-secondary)", color: "var(--om-ink)" }}
            >
              {t(locale, "spikeB.leave")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void connectToRoom(roomCode)}
              disabled={status === "waking" || status === "connecting"}
              className="rounded-xl px-4 text-sm font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "spikeB.join")}
            </button>
          )}
        </div>

        {status === "waking" && (
          <p className="text-xs mb-2 opacity-80">
            {t(locale, "status.wakingHint", { sec: wakeElapsedSec })}
          </p>
        )}
        {friendlyError && (
          <div className="rounded-xl p-2 mb-2 text-xs bg-rose-50 text-rose-800">{friendlyError}</div>
        )}

        <div className="grid grid-cols-3 gap-1.5 text-xs mb-3">
          <div className="rounded-xl p-2 bg-white/85 text-center">
            <div className="opacity-70">{t(locale, "spikeB.rtt")}</div>
            <strong>{rttLast} ms</strong>
          </div>
          <div className="rounded-xl p-2 bg-white/85 text-center">
            <div className="opacity-70">{t(locale, "spikeB.rttP95")}</div>
            <strong>{rttP95} ms</strong>
          </div>
          <div className="rounded-xl p-2 bg-white/85 text-center">
            <div className="opacity-70">{t(locale, "spikeB.reconnects")}</div>
            <strong>{reconnects}</strong>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs mb-2.5">
          <span>{t(locale, "spikeB.playersOnline", { count: roster.length })}</span>
          <span className="opacity-70">avg {rttAvg} ms</span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="w-full rounded-full font-bold text-sm text-white transition-transform active:scale-95"
          style={{
            background: "var(--om-primary-deep)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          {copied ? t(locale, "action.copied") : t(locale, "action.copyResults")}
        </button>
      </div>

      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 select-none touch-none">
        <button
          type="button"
          aria-label="Move forward"
          {...holdButton("up")}
          className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95 touch-none select-none"
          style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
        >
          ↑
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Move left"
            {...holdButton("left")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95 touch-none select-none"
            style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Move back"
            {...holdButton("down")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95 touch-none select-none"
            style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="Move right"
            {...holdButton("right")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95 touch-none select-none"
            style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
          >
            →
          </button>
        </div>
        <div className="text-[11px] font-semibold px-3 py-1 rounded-full bg-white/80">
          {t(locale, "spikeB.moveHint")}
        </div>
      </div>
    </div>
  );
}
