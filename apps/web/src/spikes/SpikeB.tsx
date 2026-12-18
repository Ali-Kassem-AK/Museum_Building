import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Client, type Room } from "colyseus.js";
import { t } from "@our-museum/ui";
import { useAppStore } from "../store.js";
import { copyText } from "../lib/clipboard.js";
import { average, getRealtimeEndpoints, percentile } from "../lib/endpoints.js";

interface PlayerSnapshot {
  id: string;
  x: number;
  z: number;
  rotY: number;
  role: string;
  color: string;
}

type ConnStatus = "idle" | "waking" | "connecting" | "connected" | "reconnecting" | "error";

interface SpikeRoomStateLike {
  players?: {
    forEach: (cb: (p: { x: number; z: number; rotY: number; role: string; color: string }, key: string) => void) => void;
  };
}

function AvatarMesh({
  target,
  isSelf,
}: {
  target: PlayerSnapshot;
  isSelf: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const posRef = useRef(new THREE.Vector3(target.x, 0, target.z));

  useFrame((_state, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const alpha = isSelf ? 1 : Math.min(1, delta * 12);
    posRef.current.x = THREE.MathUtils.lerp(posRef.current.x, target.x, alpha);
    posRef.current.z = THREE.MathUtils.lerp(posRef.current.z, target.z, alpha);
    g.position.set(posRef.current.x, 0, posRef.current.z);
  });

  return (
    <group ref={groupRef} position={[target.x, 0, target.z]}>
      {/* Body */}
      <mesh position={[0, 0.7, 0]}>
        <capsuleGeometry args={[0.28, 0.7, 8, 16]} />
        <meshStandardMaterial color={target.color} roughness={0.45} />
      </mesh>
      {/* Head */}
      <mesh position={[0, 1.48, 0]}>
        <sphereGeometry args={[0.24, 16, 16]} />
        <meshStandardMaterial color="#FFE0CC" roughness={0.5} />
      </mesh>
      {/* Ring on floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.35, 0.48, 24]} />
        <meshBasicMaterial color={isSelf ? "#E86A8A" : "#6C9BD2"} />
      </mesh>
    </group>
  );
}

function SharedRoomScene({
  players,
  selfId,
}: {
  players: PlayerSnapshot[];
  selfId: string | null;
}) {
  return (
    <>
      <color attach="background" args={["#FFEFF4"]} />
      <ambientLight intensity={0.9} color="#FFF4F7" />
      <directionalLight position={[5, 9, 6]} intensity={0.9} color="#FFF6E8" />

      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[14, 10]} />
        <meshStandardMaterial color="#E9D5C0" roughness={0.85} />
      </mesh>
      <gridHelper args={[14, 14, "#E6B8C4", "#F2D5DD"]} position={[0, 0.01, 0]} />

      {/* Low perimeter walls */}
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

      {players.map((p) => (
        <AvatarMesh key={p.id} target={p} isSelf={p.id === selfId} />
      ))}
    </>
  );
}

export function SpikeB() {
  const locale = useAppStore((s) => s.locale);
  const [roomCode, setRoomCode] = useState("love-1");
  const [status, setStatus] = useState<ConnStatus>("idle");
  const [wakeElapsedSec, setWakeElapsedSec] = useState(0);
  const [friendlyError, setFriendlyError] = useState<string | null>(null);
  const [players, setPlayers] = useState<PlayerSnapshot[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [rttLast, setRttLast] = useState<number>(0);
  const [rttAvg, setRttAvg] = useState<number>(0);
  const [rttP95, setRttP95] = useState<number>(0);
  const [reconnects, setReconnects] = useState<number>(0);
  const [copied, setCopied] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const intentionalLeaveRef = useRef(false);
  const mountedRef = useRef(true);
  const selfPosRef = useRef({ x: 0, z: 0, rotY: 0 });
  const keysRef = useRef({ up: false, down: false, left: false, right: false });
  const rttSamplesRef = useRef<number[]>([]);
  const connectedAtRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const endpoints = getRealtimeEndpoints();
  const wsUrl = endpoints?.wsUrl ?? null;
  const healthUrl = endpoints?.healthUrl ?? null;

  const cleanupRoom = useCallback(async () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const existing = roomRef.current;
    roomRef.current = null;
    if (existing) {
      try {
        await existing.leave(true);
      } catch {
        // Ignore already-closed room
      }
    }
    setSelfId(null);
    setPlayers([]);
  }, []);

  const wakeServer = useCallback(async (): Promise<boolean> => {
    if (!healthUrl) return false;
    setStatus("waking");
    setWakeElapsedSec(0);

    const maxWaitMs = 90_000;
    const startedAt = Date.now();
    const tick = window.setInterval(() => {
      if (mountedRef.current) {
        setWakeElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
      }
    }, 1000);

    try {
      let attempt = 0;
      while (mountedRef.current && !intentionalLeaveRef.current && Date.now() - startedAt < maxWaitMs) {
        const controller = new AbortController();
        const perAttemptTimeout = window.setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(healthUrl, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (res.ok) return true;
        } catch {
          // Server is still booting (Render Free cold start can take ~60s)
        } finally {
          window.clearTimeout(perAttemptTimeout);
        }

        const remaining = maxWaitMs - (Date.now() - startedAt);
        if (remaining <= 0) break;
        const backoffMs = Math.min(6000, Math.round(1500 * Math.pow(1.35, attempt)), remaining);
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
        const awake = await wakeServer();
        if (!mountedRef.current || intentionalLeaveRef.current) return;
        if (!awake) {
          setStatus("error");
          setFriendlyError(t(locale, "spikeB.errorFriendly"));
          return;
        }
      }

      setStatus(isReconnect ? "reconnecting" : "connecting");
      try {
        const client = new Client(wsUrl);
        const room = await client.joinOrCreate("spike", { roomCode: safeCode });
        roomRef.current = room;
        setSelfId(room.sessionId);
        setStatus("connected");
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        if (isReconnect) setReconnects((c) => c + 1);

        const syncState = (state: unknown) => {
          const s = state as SpikeRoomStateLike;
          if (!s?.players) return;
          const list: PlayerSnapshot[] = [];
          s.players.forEach((p, key) => {
            if (key === room.sessionId && selfPosRef.current.x === 0 && selfPosRef.current.z === 0) {
              selfPosRef.current = { x: p.x, z: p.z, rotY: p.rotY };
            }
            list.push({
              id: key,
              x: p.x,
              z: p.z,
              rotY: p.rotY,
              role: p.role,
              color: p.color,
            });
          });
          setPlayers(list);
        };

        room.onStateChange(syncState);
        room.onMessage("rtt_pong", (payload: { t: number }) => {
          const rtt = Math.max(1, Math.round(performance.now() - payload.t));
          rttSamplesRef.current.push(rtt);
          if (rttSamplesRef.current.length > 60) rttSamplesRef.current.shift();
          setRttLast(rtt);
          setRttAvg(Math.round(average(rttSamplesRef.current)));
          setRttP95(Math.round(percentile(rttSamplesRef.current, 95)));
        });

        room.onLeave((leaveCode) => {
          if (intentionalLeaveRef.current || leaveCode === 1000) {
            setStatus("idle");
            return;
          }
          setStatus("reconnecting");
          reconnectTimerRef.current = window.setTimeout(() => {
            void connectToRoom(safeCode, true);
          }, 1500);
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        setStatus("error");
        if (msg.includes("locked") || msg.includes("full") || msg.includes("maxclients")) {
          setFriendlyError(t(locale, "spikeB.roomFull"));
        } else {
          setFriendlyError(t(locale, "spikeB.errorFriendly"));
        }
      }
    },
    [locale, wakeServer, wsUrl],
  );

  // Movement loop (15 Hz send) + 1 Hz ping loop
  useEffect(() => {
    const moveTimer = window.setInterval(() => {
      const room = roomRef.current;
      if (!room) return;
      const k = keysRef.current;
      const dx = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      const dz = (k.down ? 1 : 0) - (k.up ? 1 : 0);
      if (dx === 0 && dz === 0) return;

      const step = 0.22;
      const nextX = Math.max(-6.2, Math.min(6.2, selfPosRef.current.x + dx * step));
      const nextZ = Math.max(-4.2, Math.min(4.2, selfPosRef.current.z + dz * step));
      const rotY = Math.atan2(dx, dz) * (180 / Math.PI);
      selfPosRef.current = { x: nextX, z: nextZ, rotY };
      room.send("move", { x: nextX, z: nextZ, rotY });

      setPlayers((prev) =>
        prev.map((p) => (p.id === room.sessionId ? { ...p, x: nextX, z: nextZ, rotY } : p)),
      );
    }, 66);

    const pingTimer = window.setInterval(() => {
      const room = roomRef.current;
      if (room) {
        room.send("rtt_ping", { t: performance.now() });
      }
    }, 1000);

    return () => {
      window.clearInterval(moveTimer);
      window.clearInterval(pingTimer);
    };
  }, []);

  // Keyboard support
  useEffect(() => {
    const setKey = (key: string, down: boolean) => {
      const k = key.toLowerCase();
      if (k === "w" || k === "arrowup") keysRef.current.up = down;
      if (k === "s" || k === "arrowdown") keysRef.current.down = down;
      if (k === "a" || k === "arrowleft") keysRef.current.left = down;
      if (k === "d" || k === "arrowright") keysRef.current.right = down;
    };
    const onDown = (e: KeyboardEvent) => setKey(e.key, true);
    const onUp = (e: KeyboardEvent) => setKey(e.key, false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      intentionalLeaveRef.current = true;
      void cleanupRoom();
    };
  }, [cleanupRoom]);

  const handleLeave = async () => {
    intentionalLeaveRef.current = true;
    await cleanupRoom();
    setStatus("idle");
  };

  const handleCopy = async () => {
    const durationSec = connectedAtRef.current
      ? Math.round((Date.now() - connectedAtRef.current) / 1000)
      : 0;
    const report = [
      "Our Museum — Spike B (Colyseus 2-Phone Realtime) Results",
      `Server: ${wsUrl ?? "not configured"}`,
      `Room code: ${roomCode} | Visitors seen: ${players.length}/2`,
      `Status: ${status} | Connected for: ${durationSec}s`,
      `RTT: last=${rttLast} ms, avg=${rttAvg} ms, p95=${rttP95} ms (${rttSamplesRef.current.length} pings)`,
      `Reconnects: ${reconnects}`,
      `UserAgent: ${navigator.userAgent}`,
    ].join("\n");
    const ok = await copyText(report);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const holdButton = (dir: "up" | "down" | "left" | "right") => ({
    onPointerDown: () => {
      keysRef.current[dir] = true;
    },
    onPointerUp: () => {
      keysRef.current[dir] = false;
    },
    onPointerLeave: () => {
      keysRef.current[dir] = false;
    },
    onPointerCancel: () => {
      keysRef.current[dir] = false;
    },
  });

  return (
    <div className="relative h-[calc(100vh-64px)] w-full overflow-hidden">
      <Canvas dpr={[1, 2]} camera={{ position: [0, 8.5, 9.5], fov: 50 }}>
        <SharedRoomScene players={players} selfId={selfId} />
      </Canvas>

      {/* Top latency + room card */}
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
          <span>{t(locale, "spikeB.playersOnline", { count: players.length })}</span>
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

      {/* Mobile-friendly touch D-pad */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 select-none">
        <button
          type="button"
          aria-label="Move forward"
          {...holdButton("up")}
          className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95"
          style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
        >
          ↑
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Move left"
            {...holdButton("left")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95"
            style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Move back"
            {...holdButton("down")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95"
            style={{ background: "rgba(255,255,255,0.92)", border: "1px solid var(--om-border-soft)" }}
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="Move right"
            {...holdButton("right")}
            className="w-14 h-12 rounded-2xl font-bold text-lg shadow-md active:scale-95"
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
