import { type MutableRefObject, type PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { t } from "@our-museum/ui";
import { useAppStore } from "../store.js";
import { copyText } from "../lib/clipboard.js";
import { average } from "../lib/endpoints.js";
import { CharacterAnimator, type CharacterAnimState, type CharacterPose } from "./characterAnimation.js";
import { CharacterRig } from "./CharacterRig.js";
import { PHASE1_TEST_ROOM } from "./testRoomFixture.js";
import { TouchJoystick } from "./TouchControls.js";
import { WalkAudioEngine } from "./walkAudio.js";
import {
  MOUSE_LOOK_SENSITIVITY,
  TOUCH_LOOK_SENSITIVITY,
  WalkController,
  WalkInputController,
  type CameraMode,
  type CharacterBase,
  type WalkStepSnapshot,
} from "./walkController.js";

export interface WalkPerfSnapshot {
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
  animState: CharacterAnimState;
}

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

export interface WalkReportInput {
  perf: WalkPerfSnapshot;
  cameraMode: CameraMode;
  characterBase: CharacterBase;
  audioMuted: boolean;
  footstepsPlayed: number;
  viewportWidth: number;
  viewportHeight: number;
  visualViewportText: string;
  screenWidth: number;
  screenHeight: number;
  dpr: number;
  orientation: string;
  inIframe: boolean;
  userAgent: string;
}

export function formatWalkReport(input: WalkReportInput): string {
  const { perf } = input;
  const physW = Math.round(input.screenWidth * input.dpr);
  const physH = Math.round(input.screenHeight * input.dpr);
  return [
    "Our Museum — Phase 1 (Walk Around Single Player) Results",
    `Duration: ${perf.durationSec}s | Camera: ${input.cameraMode} | Character: ${input.characterBase}`,
    `FPS: current=${perf.fps}, avg(10s)=${perf.avgFps}, rollingMin(10s)=${perf.rollingMinFps}, allTimeMin=${perf.allTimeMinFps}`,
    `Frame time: ${perf.frameMs} ms`,
    `Draw calls: ${perf.drawCalls} | Triangles: ${perf.triangles}`,
    `GPU objects: textures=${perf.textures}, geometries=${perf.geometries}`,
    `JS Heap: ${perf.memoryMB !== null ? `${perf.memoryMB} MB` : "N/A on this browser"}`,
    `Audio: ${input.audioMuted ? "muted" : "on"} (footsteps=${input.footstepsPlayed})`,
    `Viewport: ${input.viewportWidth}x${input.viewportHeight} (visualViewport=${input.visualViewportText})`,
    `Physical screen: ${physW}x${physH} (screen=${input.screenWidth}x${input.screenHeight} @ DPR ${input.dpr})`,
    `Orientation: ${input.orientation} | Embedded in iframe: ${input.inIframe}`,
    `UserAgent: ${input.userAgent}`,
  ].join("\n");
}

declare global {
  interface Window {
    __WALK_DIAGNOSTICS__?: () => {
      snapshot: WalkStepSnapshot;
      animState: CharacterAnimState;
      characterBase: CharacterBase;
      audio: { muted: boolean; unlocked: boolean; footstepsPlayed: number };
      perf: WalkPerfSnapshot;
      pointerLocked: boolean;
      report: string;
    };
  }
}

const DEG_TO_RAD = Math.PI / 180;

function TestRoomGeometry() {
  const room = PHASE1_TEST_ROOM;
  return (
    <>
      <color attach="background" args={["#FFEFF4"]} />
      <ambientLight intensity={0.85} color="#FFF4F7" />
      <directionalLight position={[4, 8, 5]} intensity={0.95} color="#FFF5E4" />
      <directionalLight position={[-5, 6, -4]} intensity={0.45} color="#FFDCE5" />

      {/* Main Hall Floor: x in [-6, 6], z in [-4.5, 4.5] */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[12, 9]} />
        <meshStandardMaterial color="#E9D5C0" roughness={0.85} />
      </mesh>
      {/* Side Alcove Floor: x in [6, 12], z in [-3.5, 3.5] */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[9, 0, 0]}>
        <planeGeometry args={[6, 7]} />
        <meshStandardMaterial color="#E2CCB6" roughness={0.85} />
      </mesh>
      {/* Subtle welcoming floor rug in the alcove */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[9.2, 0.006, 0]}>
        <planeGeometry args={[3.4, 3.8]} />
        <meshStandardMaterial color="#F7D6DF" roughness={0.95} />
      </mesh>

      {/* Main Hall & Alcove Ceilings */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, room.ceilingHeight, 0]}>
        <planeGeometry args={[12.2, 9.2]} />
        <meshStandardMaterial color="#FFFBFC" roughness={0.95} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[9, room.ceilingHeight, 0]}>
        <planeGeometry args={[6.2, 7.2]} />
        <meshStandardMaterial color="#FFFBFC" roughness={0.95} />
      </mesh>

      {/* Walls derived 1:1 from wallColliders so visuals match collision boxes exactly */}
      {room.wallColliders.map((w) => (
        <mesh
          key={w.id}
          position={w.center}
          rotation={[0, w.rotationY * DEG_TO_RAD, 0]}
        >
          <boxGeometry args={w.size} />
          <meshStandardMaterial
            color={w.id === "c_angled_partition" ? "#FCE4EC" : "#FFF4F7"}
            roughness={0.9}
          />
        </mesh>
      ))}

      {/* Cozy wooden doorway arch trim framing the 2.2m opening at x = 6 */}
      <mesh position={[6, 1.3, -1.12]}>
        <boxGeometry args={[0.3, 2.6, 0.08]} />
        <meshStandardMaterial color="#CFA682" roughness={0.7} />
      </mesh>
      <mesh position={[6, 1.3, 1.12]}>
        <boxGeometry args={[0.3, 2.6, 0.08]} />
        <meshStandardMaterial color="#CFA682" roughness={0.7} />
      </mesh>
      <mesh position={[6, 2.62, 0]}>
        <boxGeometry args={[0.3, 0.09, 2.32]} />
        <meshStandardMaterial color="#CFA682" roughness={0.7} />
      </mesh>

      {/* Cozy Bench matching c_bench_main ([1.8, 0.28, 2.3], size [2.0, 0.56, 0.72]) */}
      <group position={[1.8, 0, 2.3]}>
        <mesh position={[0, 0.48, 0]}>
          <boxGeometry args={[2.0, 0.14, 0.72]} />
          <meshStandardMaterial color="#D9B38C" roughness={0.7} />
        </mesh>
        <mesh position={[-0.82, 0.22, 0]}>
          <boxGeometry args={[0.14, 0.44, 0.58]} />
          <meshStandardMaterial color="#B98E66" roughness={0.7} />
        </mesh>
        <mesh position={[0.82, 0.22, 0]}>
          <boxGeometry args={[0.14, 0.44, 0.58]} />
          <meshStandardMaterial color="#B98E66" roughness={0.7} />
        </mesh>
      </group>

      {/* Rotated Sculpture Plinth matching c_alcove_plinth ([9.2, 0.65, 0], size [0.9, 1.3, 0.9], rot 45°) */}
      <group position={[9.2, 0, 0]} rotation={[0, 45 * DEG_TO_RAD, 0]}>
        <mesh position={[0, 0.65, 0]}>
          <boxGeometry args={[0.9, 1.3, 0.9]} />
          <meshStandardMaterial color="#FFF7F2" roughness={0.65} />
        </mesh>
        <mesh position={[0, 1.56, 0]}>
          <dodecahedronGeometry args={[0.24, 0]} />
          <meshStandardMaterial color="#E86A8A" roughness={0.35} metalness={0.15} />
        </mesh>
      </group>

      {/* Lightweight decorative framed placeholder panels */}
      {room.frames.map((f) => (
        <group key={f.id} position={f.position} rotation={[0, f.rotationYDeg * DEG_TO_RAD, 0]}>
          <mesh position={[0, 0, 0.015]}>
            <boxGeometry args={[f.width + 0.14, f.height + 0.14, 0.04]} />
            <meshStandardMaterial color="#C89F7B" roughness={0.65} />
          </mesh>
          <mesh position={[0, 0, 0.04]}>
            <planeGeometry args={[f.width, f.height]} />
            <meshStandardMaterial color={f.backingColor} roughness={0.7} />
          </mesh>
          <mesh position={[0, 0, 0.044]}>
            <circleGeometry args={[Math.min(f.width, f.height) * 0.28, 20]} />
            <meshBasicMaterial color={f.accentColor} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function WalkRigLoop({
  characterBase,
  controllerRef,
  inputRef,
  animatorRef,
  audioRef,
  walkStateRef,
  animPoseRef,
  onPerfSample,
}: {
  characterBase: CharacterBase;
  controllerRef: MutableRefObject<WalkController>;
  inputRef: MutableRefObject<WalkInputController>;
  animatorRef: MutableRefObject<CharacterAnimator>;
  audioRef: MutableRefObject<WalkAudioEngine>;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  animPoseRef: MutableRefObject<CharacterPose>;
  onPerfSample: (sample: WalkPerfSnapshot) => void;
}) {
  const { camera, gl } = useThree();
  const samplesRef = useRef<number[]>([]);
  const frameCountRef = useRef(0);
  const startedAtRef = useRef(performance.now());
  const lastReportRef = useRef(performance.now());
  const allTimeMinRef = useRef(Number.POSITIVE_INFINITY);

  useFrame((_state, delta) => {
    // 1. Step movement, collision & dual camera controller (zero React state updates)
    const snap = controllerRef.current.step(
      delta,
      inputRef.current,
      PHASE1_TEST_ROOM.colliders,
    );
    walkStateRef.current = snap;

    // 2. Step character animation state machine & trigger procedural footsteps
    const pose = animatorRef.current.update(delta, snap.actualSpeed, characterBase);
    animPoseRef.current = pose;
    if (pose.footstepTriggered && pose.footstepKind) {
      audioRef.current.playFootstep(pose.footstepKind);
    }

    // 3. Apply resolved camera position & orientation directly to Three.js camera
    camera.position.set(snap.cameraPos.x, snap.cameraPos.y, snap.cameraPos.z);
    camera.lookAt(snap.cameraLookAt.x, snap.cameraLookAt.y, snap.cameraLookAt.z);

    // 4. Throttled 250ms performance telemetry update
    frameCountRef.current += 1;
    const now = performance.now();
    const elapsed = now - lastReportRef.current;
    if (elapsed >= 250) {
      const fps = Math.round((frameCountRef.current * 1000) / elapsed);
      const frameMs = Math.round((delta * 1000 + Number.EPSILON) * 10) / 10;
      samplesRef.current.push(fps);
      if (samplesRef.current.length > 40) samplesRef.current.shift();
      if (fps > 0 && fps < allTimeMinRef.current) allTimeMinRef.current = fps;
      const rollingMin =
        samplesRef.current.length > 0 ? Math.min(...samplesRef.current) : fps;

      const perfMem = (performance as PerformanceWithMemory).memory;
      const memoryMB = perfMem
        ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
        : null;

      onPerfSample({
        fps,
        avgFps: Math.round(average(samplesRef.current)),
        rollingMinFps: rollingMin,
        allTimeMinFps: Number.isFinite(allTimeMinRef.current) ? allTimeMinRef.current : fps,
        durationSec: Math.round((now - startedAtRef.current) / 1000),
        frameMs,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        textures: gl.info.memory.textures,
        geometries: gl.info.memory.geometries,
        memoryMB,
        animState: pose.state,
      });

      frameCountRef.current = 0;
      lastReportRef.current = now;
    }
  });

  return (
    <CharacterRig
      base={characterBase}
      walkStateRef={walkStateRef}
      animPoseRef={animPoseRef}
    />
  );
}

export function WalkDemo() {
  const locale = useAppStore((s) => s.locale);
  const [cameraMode, setCameraMode] = useState<CameraMode>("first");
  const [characterBase, setCharacterBase] = useState<CharacterBase>("female");
  const [muted, setMuted] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [perf, setPerf] = useState<WalkPerfSnapshot>({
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
    animState: "idle",
  });

  const canvasSurfaceRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<WalkInputController>(new WalkInputController());
  const controllerRef = useRef<WalkController>(
    new WalkController({
      x: PHASE1_TEST_ROOM.spawn.x,
      z: PHASE1_TEST_ROOM.spawn.z,
      yawRad: PHASE1_TEST_ROOM.spawn.yawRad,
      mode: "first",
    }),
  );
  const animatorRef = useRef<CharacterAnimator>(new CharacterAnimator());
  const audioRef = useRef<WalkAudioEngine>(new WalkAudioEngine({ initialMuted: false }));
  const walkStateRef = useRef<WalkStepSnapshot>(controllerRef.current.getSnapshot());
  const animPoseRef = useRef<CharacterPose>({
    state: "idle",
    leftLegRotX: 0,
    rightLegRotX: 0,
    leftArmRotX: 0,
    rightArmRotX: 0,
    torsoBobY: 0,
    torsoLeanX: 0,
    headTiltZ: 0,
    footstepTriggered: false,
    footstepKind: null,
  });

  const perfRef = useRef(perf);
  const characterBaseRef = useRef(characterBase);
  const pointerLockedRef = useRef(pointerLocked);
  perfRef.current = perf;
  characterBaseRef.current = characterBase;
  pointerLockedRef.current = pointerLocked;

  const ensureAudioUnlocked = useCallback(() => {
    audioRef.current.unlock();
  }, []);

  const handleToggleCamera = useCallback(() => {
    ensureAudioUnlocked();
    const next = controllerRef.current.toggleCameraMode();
    setCameraMode(next);
  }, [ensureAudioUnlocked]);

  const handleToggleCharacter = useCallback(() => {
    ensureAudioUnlocked();
    setCharacterBase((prev) => (prev === "female" ? "male" : "female"));
  }, [ensureAudioUnlocked]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleRequestPointerLock = useCallback(() => {
    ensureAudioUnlocked();
    const el = canvasSurfaceRef.current;
    if (!el || typeof el.requestPointerLock !== "function") return;
    try {
      const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === "function") {
        res.catch(() => {
          // Pointer lock rejected (e.g. mobile or user declined); drag-look remains active
        });
      }
    } catch {
      // Ignore unsupported pointer lock
    }
  }, [ensureAudioUnlocked]);

  // Keyboard shortcuts + pointer-lock mousemove + blur/visibility safety guards
  useEffect(() => {
    const isTyping = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      ensureAudioUnlocked();
      const k = e.key.toLowerCase();
      if (k === "v" && !e.repeat) {
        handleToggleCamera();
        return;
      }
      if (k === "m" && !e.repeat) {
        handleToggleMute();
        return;
      }
      if (k === "c" && !e.repeat) {
        handleToggleCharacter();
        return;
      }
      inputRef.current.setKey(e.key, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      inputRef.current.setKey(e.key, false);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvasSurfaceRef.current) {
        inputRef.current.addLookPixels(e.movementX, e.movementY, MOUSE_LOOK_SENSITIVITY);
      }
    };

    const onPointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === canvasSurfaceRef.current);
    };

    const onBlur = () => {
      inputRef.current.clearAll();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        inputRef.current.clearAll();
      }
    };

    const onPageHide = () => {
      inputRef.current.clearAll();
    };

    const onPageShow = () => {
      // Clear any stale inputs when returning from the browser back-forward cache (bfcache)
      inputRef.current.clearAll();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mousemove", onMouseMove);
    document.addEventListener("pointerlockchange", onPointerLockChange);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [ensureAudioUnlocked, handleToggleCamera, handleToggleCharacter, handleToggleMute]);

  // Dispose Web Audio cleanly on unmount
  useEffect(() => {
    const engine = audioRef.current;
    return () => {
      engine.dispose();
    };
  }, []);

  const buildReport = useCallback(() => {
    const dpr = window.devicePixelRatio || 1;
    const orientation =
      window.screen.orientation?.type ??
      (window.innerWidth > window.innerHeight ? "landscape" : "portrait");
    const vv = window.visualViewport;
    const visualViewportText = vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}` : "N/A";
    const inIframe = window.self !== window.top;

    return formatWalkReport({
      perf: perfRef.current,
      cameraMode: walkStateRef.current.cameraMode,
      characterBase: characterBaseRef.current,
      audioMuted: audioRef.current.isMuted(),
      footstepsPlayed: audioRef.current.getFootstepCount(),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      visualViewportText,
      screenWidth: window.screen.width,
      screenHeight: window.screen.height,
      dpr,
      orientation,
      inIframe,
      userAgent: navigator.userAgent,
    });
  }, []);

  useEffect(() => {
    window.__WALK_DIAGNOSTICS__ = () => ({
      snapshot: walkStateRef.current,
      animState: animPoseRef.current.state,
      characterBase: characterBaseRef.current,
      audio: {
        muted: audioRef.current.isMuted(),
        unlocked: audioRef.current.isUnlocked(),
        footstepsPlayed: audioRef.current.getFootstepCount(),
      },
      perf: perfRef.current,
      pointerLocked: pointerLockedRef.current,
      report: buildReport(),
    });
    return () => {
      delete window.__WALK_DIAGNOSTICS__;
    };
  }, [buildReport]);

  const handleCopy = async () => {
    const ok = await copyText(buildReport());
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Drag-to-look handlers on the 3D surface (isolated by pointerId from virtual joystick)
  const onSurfacePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    ensureAudioUnlocked();
    if (document.pointerLockElement === canvasSurfaceRef.current) return;
    if (inputRef.current.startLookDrag(e.pointerId, e.clientX, e.clientY)) {
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture error
      }
    }
  };

  const onSurfacePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (document.pointerLockElement === canvasSurfaceRef.current) return;
    const sens =
      e.pointerType === "mouse" ? MOUSE_LOOK_SENSITIVITY * 1.45 : TOUCH_LOOK_SENSITIVITY;
    inputRef.current.moveLookDrag(e.pointerId, e.clientX, e.clientY, sens);
  };

  const onSurfacePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    inputRef.current.endLookDrag(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already-released pointer
    }
  };

  return (
    <div className="relative h-[calc(100vh-64px)] w-full overflow-hidden select-none">
      {/* Interactive 3D look surface */}
      <div
        ref={canvasSurfaceRef}
        onPointerDown={onSurfacePointerDown}
        onPointerMove={onSurfacePointerMove}
        onPointerUp={onSurfacePointerEnd}
        onPointerCancel={onSurfacePointerEnd}
        onLostPointerCapture={onSurfacePointerEnd}
        onDoubleClick={handleRequestPointerLock}
        onContextMenu={(e) => e.preventDefault()}
        className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
      >
        <Canvas dpr={[1, 2]} camera={{ fov: 62, near: 0.1, far: 60 }}>
          <TestRoomGeometry />
          <WalkRigLoop
            characterBase={characterBase}
            controllerRef={controllerRef}
            inputRef={inputRef}
            animatorRef={animatorRef}
            audioRef={audioRef}
            walkStateRef={walkStateRef}
            animPoseRef={animPoseRef}
            onPerfSample={setPerf}
          />
        </Canvas>
      </div>

      {/* Top-start cozy control HUD */}
      <div
        className="absolute top-3 start-3 end-3 sm:end-auto sm:w-88 z-10 rounded-2xl p-3 backdrop-blur-md"
        style={{
          background: "rgba(255, 249, 245, 0.9)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-bold">{t(locale, "walk.title")}</h2>
          <span
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{
              background: "var(--om-mint-soft)",
              color: "var(--om-mint-text)",
            }}
          >
            {perf.fps} {t(locale, "spikeA.fps")} · {perf.drawCalls} {t(locale, "spikeA.drawCalls")}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 mb-2">
          <button
            type="button"
            onClick={handleToggleCamera}
            className="rounded-xl px-2 text-xs font-bold transition-transform active:scale-95"
            style={{
              minHeight: "44px",
              background: cameraMode === "third" ? "var(--om-primary)" : "var(--om-surface-soft)",
              color: "var(--om-ink)",
            }}
          >
            {cameraMode === "first" ? t(locale, "walk.viewFirst") : t(locale, "walk.viewThird")}
          </button>

          <button
            type="button"
            onClick={handleToggleCharacter}
            className="rounded-xl px-2 text-xs font-bold transition-transform active:scale-95"
            style={{
              minHeight: "44px",
              background: "var(--om-surface-soft)",
              color: "var(--om-ink)",
            }}
          >
            {characterBase === "female"
              ? t(locale, "walk.charFemale")
              : t(locale, "walk.charMale")}
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-pressed={muted}
            className="rounded-xl px-2 text-xs font-bold transition-transform active:scale-95"
            style={{
              minHeight: "44px",
              background: muted ? "var(--om-secondary)" : "var(--om-mint-soft)",
              color: muted ? "var(--om-ink)" : "var(--om-mint-text)",
            }}
          >
            {muted ? t(locale, "walk.soundMuted") : t(locale, "walk.soundOn")}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] opacity-80 mb-2">
          <span>
            {t(locale, "walk.avgMin", {
              avg: perf.avgFps,
              min: perf.rollingMinFps,
            })}
          </span>
          <button
            type="button"
            onClick={handleRequestPointerLock}
            className="hidden sm:inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold bg-white border"
            style={{ borderColor: "var(--om-border-soft)", minHeight: "28px" }}
          >
            {pointerLocked ? t(locale, "walk.mouseLocked") : t(locale, "walk.lockMouse")}
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="w-full rounded-full font-bold text-xs text-white transition-transform active:scale-95"
          style={{
            minHeight: "40px",
            background: "var(--om-primary-deep)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          {copied ? t(locale, "action.copied") : t(locale, "action.copyResults")}
        </button>
      </div>

      {/* Pointer-captured Mobile Virtual Joystick (bottom-left) */}
      <TouchJoystick
        inputRef={inputRef}
        onUserGesture={ensureAudioUnlocked}
        ariaLabel={t(locale, "walk.joystickLabel")}
      />

      {/* Bottom-right gentle controls hint (always opposite the physical-left joystick in LTR & RTL) */}
      <div
        className="pointer-events-none absolute bottom-4 right-4 z-10 max-w-52 sm:max-w-none rounded-full px-3.5 py-1.5 text-[11px] font-semibold text-center"
        style={{
          background: "rgba(255, 249, 245, 0.86)",
          border: "1px solid var(--om-border-soft)",
        }}
      >
        {t(locale, "walk.controlsHint")}
      </div>
    </div>
  );
}
