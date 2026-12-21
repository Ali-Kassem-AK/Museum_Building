import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { t } from "@our-museum/ui";
import { useAppStore } from "../store.js";
import { copyText } from "../lib/clipboard.js";
import { average } from "../lib/endpoints.js";

interface FrameSpec {
  id: number;
  position: [number, number, number];
  rotationY: number;
  width: number;
  height: number;
  palette: [string, string, string];
}

interface PerfSnapshot {
  fps: number;
  avgFps: number;
  rollingMinFps: number;
  allTimeMinFps: number;
  durationSec: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  geometries: number;
  memoryMB: number | null;
}

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

const PALETTES: Array<[string, string, string]> = [
  ["#FFE5EC", "#F4A6B7", "#E86A8A"],
  ["#FFF3E0", "#FFCC80", "#F7B267"],
  ["#E8F5E9", "#A5D6A7", "#66BB6A"],
  ["#E3F2FD", "#90CAF9", "#42A5F5"],
  ["#F3E5F5", "#CE93D8", "#AB47BC"],
  ["#FFF8E1", "#FFE082", "#FFB300"],
];

function build20Frames(): FrameSpec[] {
  const frames: FrameSpec[] = [];
  const sizes: Array<[number, number]> = [
    [1.3, 1.0],
    [0.95, 1.25],
    [1.1, 1.1],
    [1.35, 0.95],
  ];

  // North wall (z = -4.9): 6 frames
  for (let i = 0; i < 6; i++) {
    const [w, h] = sizes[i % sizes.length]!;
    frames.push({
      id: frames.length + 1,
      position: [-5.5 + i * 2.2, 1.65, -4.88],
      rotationY: 0,
      width: w,
      height: h,
      palette: PALETTES[i % PALETTES.length]!,
    });
  }
  // South wall (z = 4.9): 6 frames
  for (let i = 0; i < 6; i++) {
    const [w, h] = sizes[(i + 1) % sizes.length]!;
    frames.push({
      id: frames.length + 1,
      position: [5.5 - i * 2.2, 1.65, 4.88],
      rotationY: Math.PI,
      width: w,
      height: h,
      palette: PALETTES[(i + 2) % PALETTES.length]!,
    });
  }
  // East wall (x = 6.9): 4 frames
  for (let i = 0; i < 4; i++) {
    const [w, h] = sizes[(i + 2) % sizes.length]!;
    frames.push({
      id: frames.length + 1,
      position: [6.88, 1.65, -3.3 + i * 2.2],
      rotationY: -Math.PI / 2,
      width: w,
      height: h,
      palette: PALETTES[(i + 3) % PALETTES.length]!,
    });
  }
  // West wall (x = -6.9): 4 frames
  for (let i = 0; i < 4; i++) {
    const [w, h] = sizes[(i + 3) % sizes.length]!;
    frames.push({
      id: frames.length + 1,
      position: [-6.88, 1.65, 3.3 - i * 2.2],
      rotationY: Math.PI / 2,
      width: w,
      height: h,
      palette: PALETTES[(i + 4) % PALETTES.length]!,
    });
  }
  return frames;
}

function createProceduralTexture(spec: FrameSpec): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const [c0, c1, c2] = spec.palette;
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, c0);
    grad.addColorStop(1, c1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Soft pastel shapes simulating a memory painting
    ctx.fillStyle = c2;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(160 + (spec.id * 17) % 180, 170 + (spec.id * 13) % 140, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(340 - (spec.id * 11) % 120, 320, 95, 0, Math.PI * 2);
    ctx.fill();

    // Horizon wave
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = c2;
    ctx.beginPath();
    ctx.moveTo(0, 360);
    ctx.quadraticCurveTo(256, 300 + ((spec.id * 19) % 80), 512, 370);
    ctx.lineTo(512, 512);
    ctx.lineTo(0, 512);
    ctx.closePath();
    ctx.fill();

    // Subtle mat + artwork number
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 18;
    ctx.strokeRect(20, 20, 472, 472);

    ctx.fillStyle = "#4A2E3A";
    ctx.font = "bold 46px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`#${spec.id}`, 256, 272);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function ArtworkFrame({ spec }: { spec: FrameSpec }) {
  const texture = useMemo(() => createProceduralTexture(spec), [spec]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  const border = 0.08;
  return (
    <group position={spec.position} rotation={[0, spec.rotationY, 0]}>
      {/* Wooden frame backing */}
      <mesh position={[0, 0, 0.02]}>
        <boxGeometry args={[spec.width + border * 2, spec.height + border * 2, 0.04]} />
        <meshStandardMaterial color="#C89F7B" roughness={0.65} />
      </mesh>
      {/* Cream mat */}
      <mesh position={[0, 0, 0.042]}>
        <planeGeometry args={[spec.width + 0.04, spec.height + 0.04]} />
        <meshStandardMaterial color="#FFFDF9" roughness={0.9} />
      </mesh>
      {/* Textured canvas */}
      <mesh position={[0, 0, 0.046]}>
        <planeGeometry args={[spec.width, spec.height]} />
        <meshStandardMaterial map={texture} roughness={0.45} />
      </mesh>
    </group>
  );
}

function StatsProbe({ onSample }: { onSample: (s: PerfSnapshot) => void }) {
  const { gl } = useThree();
  const samplesRef = useRef<number[]>([]);
  const frameCountRef = useRef(0);
  const startedAtRef = useRef(performance.now());
  const lastReportRef = useRef(performance.now());
  const allTimeMinFpsRef = useRef(Number.POSITIVE_INFINITY);

  useFrame((_state, delta) => {
    frameCountRef.current += 1;
    const now = performance.now();
    const elapsed = now - lastReportRef.current;

    if (elapsed >= 250) {
      const fps = Math.round((frameCountRef.current * 1000) / elapsed);
      const frameMs = Math.round((delta * 1000 + Number.EPSILON) * 10) / 10;
      samplesRef.current.push(fps);
      if (samplesRef.current.length > 40) samplesRef.current.shift();
      if (fps > 0 && fps < allTimeMinFpsRef.current) allTimeMinFpsRef.current = fps;
      const rollingMin =
        samplesRef.current.length > 0 ? Math.min(...samplesRef.current) : fps;

      const perfMem = (performance as PerformanceWithMemory).memory;
      const memoryMB = perfMem
        ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
        : null;

      onSample({
        fps,
        avgFps: Math.round(average(samplesRef.current)),
        rollingMinFps: rollingMin,
        allTimeMinFps: Number.isFinite(allTimeMinFpsRef.current)
          ? allTimeMinFpsRef.current
          : fps,
        durationSec: Math.round((now - startedAtRef.current) / 1000),
        frameMs,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        textures: gl.info.memory.textures,
        geometries: gl.info.memory.geometries,
        memoryMB,
      });

      frameCountRef.current = 0;
      lastReportRef.current = now;
    }
  });

  return null;
}

function GalleryScene({
  autoRotate,
  onSample,
}: {
  autoRotate: boolean;
  onSample: (s: PerfSnapshot) => void;
}) {
  const frames = useMemo(() => build20Frames(), []);

  return (
    <>
      <color attach="background" args={["#FFEFF4"]} />
      <ambientLight intensity={0.85} color="#FFF3F6" />
      <directionalLight position={[4, 7, 5]} intensity={1.0} color="#FFF5E4" />
      <directionalLight position={[-4, 5, -4]} intensity={0.45} color="#FFD9E2" />

      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[14, 10]} />
        <meshStandardMaterial color="#E9D5C0" roughness={0.8} />
      </mesh>
      {/* Ceiling */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 3.8, 0]}>
        <planeGeometry args={[14, 10]} />
        <meshStandardMaterial color="#FFFBFC" roughness={0.95} />
      </mesh>
      {/* North, South, East, West walls */}
      <mesh position={[0, 1.9, -5]}>
        <boxGeometry args={[14.2, 3.8, 0.2]} />
        <meshStandardMaterial color="#FFF4F7" roughness={0.9} />
      </mesh>
      <mesh position={[0, 1.9, 5]}>
        <boxGeometry args={[14.2, 3.8, 0.2]} />
        <meshStandardMaterial color="#FFF4F7" roughness={0.9} />
      </mesh>
      <mesh position={[7, 1.9, 0]}>
        <boxGeometry args={[0.2, 3.8, 10]} />
        <meshStandardMaterial color="#FFF4F7" roughness={0.9} />
      </mesh>
      <mesh position={[-7, 1.9, 0]}>
        <boxGeometry args={[0.2, 3.8, 10]} />
        <meshStandardMaterial color="#FFF4F7" roughness={0.9} />
      </mesh>

      {/* Center cozy bench */}
      <group position={[0, 0, 0]}>
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[2.2, 0.14, 0.7]} />
          <meshStandardMaterial color="#D9B38C" roughness={0.7} />
        </mesh>
        <mesh position={[-0.9, 0.22, 0]}>
          <boxGeometry args={[0.14, 0.44, 0.56]} />
          <meshStandardMaterial color="#B98E66" roughness={0.7} />
        </mesh>
        <mesh position={[0.9, 0.22, 0]}>
          <boxGeometry args={[0.14, 0.44, 0.56]} />
          <meshStandardMaterial color="#B98E66" roughness={0.7} />
        </mesh>
      </group>

      {frames.map((spec) => (
        <ArtworkFrame key={spec.id} spec={spec} />
      ))}

      <OrbitControls
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        autoRotate={autoRotate}
        autoRotateSpeed={0.8}
        minDistance={1.5}
        maxDistance={5.8}
        maxPolarAngle={Math.PI * 0.58}
        minPolarAngle={Math.PI * 0.3}
        target={[0, 1.6, 0]}
      />
      <StatsProbe onSample={onSample} />
    </>
  );
}

export function SpikeA() {
  const locale = useAppStore((s) => s.locale);
  const [autoRotate, setAutoRotate] = useState(true);
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState<PerfSnapshot>({
    fps: 0,
    avgFps: 0,
    rollingMinFps: 0,
    allTimeMinFps: 0,
    durationSec: 0,
    frameMs: 0,
    drawCalls: 0,
    triangles: 0,
    textures: 0,
    geometries: 0,
    memoryMB: null,
  });

  const handleCopy = async () => {
    const dpr = window.devicePixelRatio || 1;
    const physW = Math.round(window.screen.width * dpr);
    const physH = Math.round(window.screen.height * dpr);
    const orientation =
      window.screen.orientation?.type ??
      (window.innerWidth > window.innerHeight ? "landscape" : "portrait");
    const vv = window.visualViewport;
    const visualViewportText = vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}` : "N/A";
    const inIframe = window.self !== window.top;

    const report = [
      "Our Museum — Spike A (20 Textured Frames) Results",
      `Duration: ${stats.durationSec}s`,
      `FPS: current=${stats.fps}, avg(10s)=${stats.avgFps}, rollingMin(10s)=${stats.rollingMinFps}, allTimeMin=${stats.allTimeMinFps}`,
      `Frame time: ${stats.frameMs} ms`,
      `Draw calls: ${stats.drawCalls} | Triangles: ${stats.triangles}`,
      `GPU objects: textures=${stats.textures}, geometries=${stats.geometries}`,
      `JS Heap: ${stats.memoryMB !== null ? `${stats.memoryMB} MB` : "N/A on this browser"}`,
      `Viewport: ${window.innerWidth}x${window.innerHeight} (visualViewport=${visualViewportText})`,
      `Physical screen: ${physW}x${physH} (screen=${window.screen.width}x${window.screen.height} @ DPR ${dpr})`,
      `Orientation: ${orientation} | Embedded in iframe: ${inIframe}`,
      `UserAgent: ${navigator.userAgent}`,
    ].join("\n");
    const ok = await copyText(report);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="relative h-[calc(100dvh-64px)] w-full overflow-hidden">
      <Canvas dpr={[1, 2]} camera={{ position: [0, 1.65, 3.8], fov: 62 }}>
        <GalleryScene autoRotate={autoRotate} onSample={setStats} />
      </Canvas>

      {/* Top stats overlay */}
      <div
        className="absolute top-3 start-3 end-3 sm:end-auto sm:w-80 rounded-2xl p-3.5 backdrop-blur-md"
        style={{
          background: "rgba(255, 249, 245, 0.88)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-bold">{t(locale, "spikeA.title")}</h2>
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="rounded-full px-3 py-1 text-xs font-semibold"
            style={{
              minHeight: "34px",
              background: autoRotate ? "var(--om-primary)" : "var(--om-secondary)",
              color: "var(--om-ink)",
            }}
          >
            {autoRotate ? "Orbit: ON" : "Orbit: OFF"}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-xs mb-3">
          <div className="col-span-2 rounded-xl p-2 bg-white/80">
            <span className="opacity-70">{t(locale, "spikeA.fps")}: </span>
            <strong>{stats.fps}</strong>{" "}
            <span className="opacity-70">
              (avg {stats.avgFps} / 10s min {stats.rollingMinFps} / all-time min{" "}
              {stats.allTimeMinFps} · {stats.durationSec}s)
            </span>
          </div>
          <div className="rounded-xl p-2 bg-white/80">
            <span className="opacity-70">{t(locale, "spikeA.frameMs")}: </span>
            <strong>{stats.frameMs} ms</strong>
          </div>
          <div className="rounded-xl p-2 bg-white/80">
            <span className="opacity-70">{t(locale, "spikeA.drawCalls")}: </span>
            <strong>{stats.drawCalls}</strong>
          </div>
          <div className="rounded-xl p-2 bg-white/80">
            <span className="opacity-70">{t(locale, "spikeA.textures")}: </span>
            <strong>{stats.textures}</strong>
          </div>
          <div className="rounded-xl p-2 bg-white/80">
            <span className="opacity-70">{t(locale, "spikeA.memory")}: </span>
            <strong>
              {stats.memoryMB !== null
                ? `${stats.memoryMB} MB`
                : t(locale, "spikeA.memoryUnavailable")}
            </strong>
          </div>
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

      {/* Bottom gentle hint */}
      <div
        className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-semibold"
        style={{
          background: "rgba(255, 249, 245, 0.85)",
          border: "1px solid var(--om-border-soft)",
        }}
      >
        {t(locale, "spikeA.hint")}
      </div>
    </div>
  );
}
