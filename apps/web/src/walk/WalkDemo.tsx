import {
  memo,
  Profiler,
  Suspense,
  type MutableRefObject,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowLeft, Compass, Eye, Hand, Image as ImageIcon, Menu, MessageSquare, Mic, MicOff, Share2, Volume2 } from "lucide-react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  HOLD_HANDS_REQUEST_MAX_DIST_M,
  MUSEUM_EMOTE_DURATIONS_MS,
  MUSEUM_RT_EMOTE_COOLDOWN_MS,
  resolveAvatarAppearance,
  switchAvatarBase,
  type GuestbookEntry,
  type MuseumArtwork,
  type MuseumCollider,
  type MuseumEmoteId,
  type MuseumRtHoldState,
  type MuseumWallText,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import { Button, Hint, InlineAlert, t, useLowEndMode } from "@our-museum/ui";
import { disposeFeedbackAudio } from "../lib/feedback.js";
import { lazyWithRetry } from "../lib/lazyWithRetry.js";
import { MuseumLoadingScreen } from "../mobile/MuseumLoadingScreen.js";
import { useScreenWakeLock } from "../mobile/wakeLock.js";
import { getGuestHintSpec } from "../lib/guideCatalog.js";
import {
  loadGuideState,
  markHintSeen,
  shouldShowHint,
  subscribeGuideState,
  type GuestHintId,
  type GuideState,
} from "../lib/guideState.js";
import { generateLayout } from "@our-museum/layout";
import { useAppStore, type GeneratedWalkSession } from "../store.js";
import "./hud.css";
import { generateDemoArtworksForLayout } from "../artwork/demoArtworks.js";
import { resolveHostSpawn } from "./generatedLayoutMeshData.js";
import { buildThemePropsAndColliders, type BenchSeatSpec } from "../themes/kit/props.js";
import { resolveThemeAnchorPlacements } from "../themes/kit/anchorPlacement.js";
import type { GlbModelPlacement } from "../themes/kit/ThemeGlbLayer.js";
import {
  computeInspectCameraPosition,
  SculptureCloserModal,
  type InspectOrbitState,
} from "./SculptureCloserModal.js";
import { hasClearLineOfSight, SIT_STANDUP_SEC } from "../avatar/emoteAnimations.js";
import { ThemeAudioEngine } from "../themes/runtime/audioEngine.js";
import { useThemePack } from "../themes/runtime/loader.js";
import { disposeThemeGlbCache, getThemeGlbDiagnostics } from "../themes/runtime/glbAssetLoader.js";
import type {
  ArtworkDiagnosticsSnapshot,
  ArtworkSystemBridge,
} from "../artwork/ArtworkLayer.js";
import type { LookCloserArtworkContext } from "../artwork/LookCloserModal.js";
import type { VideoItemSnapshot } from "../artwork/videoManager.js";
import type { WallTextDiagnosticsSnapshot } from "../wallText/WallTextLayer.js";
import { getCreatorStorage, type CreatorStorageAdapter } from "../creator/storageAdapter.js";
import {
  MuseumMultiplayerClient,
  type MultiplayerClientState,
} from "../multiplayer/realtimeClient.js";
import type { RemotePartnerFrameSyncFn } from "../multiplayer/RemotePartnerRig.js";
import { RemotePlayersRegistry } from "../multiplayer/remotePlayerInterpolator.js";
import {
  captureTogetherSelfie,
  downloadSelfieKeepsake,
  listLocalSelfieKeepsakes,
  loadSelfieKeepsakeBlob,
  saveSelfieKeepsakeLocally,
  shareOrDownloadSelfieKeepsake,
  type SavedSelfieKeepsake,
} from "../multiplayer/selfieCapture.js";
import {
  MuseumVoiceClient,
  type VoiceAudioDiagnostics,
  type VoiceClientSnapshot,
} from "../multiplayer/voiceClient.js";

// Lazy-loaded chunks with automatic stale-chunk reload recovery
const GeneratedLayoutGeometry = lazyWithRetry(() =>
  import("./GeneratedLayoutGeometry.js").then((m) => ({
    default: m.GeneratedLayoutGeometry,
  })),
);

const ArtworkLayer = lazyWithRetry(() =>
  import("../artwork/ArtworkLayer.js").then((m) => ({
    default: m.ArtworkLayer,
  })),
);

const LookCloserModal = lazyWithRetry(() =>
  import("../artwork/LookCloserModal.js").then((m) => ({
    default: m.LookCloserModal,
  })),
);

const RemotePartnerRig = lazyWithRetry(() =>
  import("../multiplayer/RemotePartnerRig.js").then((m) => ({
    default: m.RemotePartnerRig,
  })),
);

const ArtworkPointerMarker = lazyWithRetry(() =>
  import("../multiplayer/ArtworkPointerMarker.js").then((m) => ({
    default: m.ArtworkPointerMarker,
  })),
);

const MultiplayerHud = lazyWithRetry(() =>
  import("../multiplayer/MultiplayerHud.js").then((m) => ({
    default: m.MultiplayerHud,
  })),
);

const WallTextLayer = lazyWithRetry(() =>
  import("../wallText/WallTextLayer.js").then((m) => ({
    default: m.WallTextLayer,
  })),
);

const GuestbookModal = lazyWithRetry(() =>
  import("../wallText/GuestbookModal.js").then((m) => ({
    default: m.GuestbookModal,
  })),
);

const WalkGuideModal = lazyWithRetry(() =>
  import("../components/WalkGuideModal.js").then((m) => ({
    default: m.WalkGuideModal,
  })),
);

const CharacterCustomizer = lazyWithRetry(() =>
  import("../avatar/CharacterCustomizer.js").then((m) => ({
    default: m.CharacterCustomizer,
  })),
);

const ShareMuseumDialog = lazyWithRetry(() =>
  import("../pages/MuseumDialogs.js").then((m) => ({
    default: m.ShareMuseumDialog,
  })),
);

const MusicPanel = lazyWithRetry(() =>
  import("../music/MusicPanel.js").then((m) => ({
    default: m.MusicPanel,
  })),
);

const MusicJoinCard = lazyWithRetry(() =>
  import("../music/MusicOverlays.js").then((m) => ({
    default: m.MusicJoinCard,
  })),
);

const MusicTopNotices = lazyWithRetry(() =>
  import("../music/MusicOverlays.js").then((m) => ({
    default: m.MusicTopNotices,
  })),
);
import { copyText } from "../lib/clipboard.js";
import { average, getApiBaseUrl } from "../lib/endpoints.js";
import { useViewerMusic } from "../music/useViewerMusic.js";
import {
  getResponsiveCameraFraming,
  isDebugModeEnabled,
  useMobileViewport,
} from "../lib/viewport.js";
import {
  CharacterAnimator,
  type CharacterAnimState,
  type CharacterPose,
} from "./characterAnimation.js";
import {
  CharacterRig,
  type HoldHandsPoseContext,
  type LocalEmotePlaybackState,
} from "./CharacterRig.js";
import { HudMenuSheet } from "./HudMenuSheet.js";
import { ReactionsSheet, type HoldHandsDisableReason } from "./ReactionsSheet.js";
import { PHASE1_TEST_ROOM } from "./testRoomFixture.js";
import {
  AdaptiveQualityMonitor,
  DynamicDprController,
  ShortFrameTest,
  clearLearnedQualityTier,
  detectDeviceQualityTier,
  detectWeakMobileGpuSync,
  getQualityTierConfig,
  loadGraphicsPreference,
  loadLearnedQualityTier,
  probeWebGlCapabilities,
  refineTierWithCapabilities,
  resolveAdaptiveRenderBudget,
  resolveDynamicDprBounds,
  resolveEffectiveQualityTier,
  saveGraphicsPreference,
  saveLearnedQualityTier,
  type AdaptiveDegradeLevel,
  type GraphicsPreference,
  type QualityTier,
  type WebGlRendererCapabilities,
} from "./qualityTier.js";
import {
  LOADING_CROSSFADE_MS,
  LOADING_SLOW_THRESHOLD_MS,
  computeGalleryLoadingState,
  createInitialLoadingMetrics,
  type GalleryLoadingMetrics,
  type GalleryLoadingViewState,
} from "./loadingTelemetry.js";
import { TouchJoystick } from "./TouchControls.js";
import {
  PerfOverlay,
  parsePerfAblationParams,
  type PerfOverlayReadout,
} from "./PerfOverlay.js";
import {
  FramePacingStabilizer,
  MOUSE_LOOK_SENSITIVITY,
  TOUCH_LOOK_SENSITIVITY,
  WalkController,
  WalkInputController,
  loadLookSensitivity,
  loadPreferredCameraMode,
  saveLookSensitivity,
  savePreferredCameraMode,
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
  p95FrameMs?: number;
  rollingWorstFrameMs?: number;
  worstFrameMs?: number;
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
      localAvatar?: ResolvedAvatarAppearance;
      localEmote?: MuseumEmoteId | null;
      holdState?: MuseumRtHoldState | null;
      triggerEmote?: (emoteId: MuseumEmoteId) => void;
      requestHoldHands?: () => void;
      respondHoldHands?: (requestId: string, accept: boolean) => void;
      cancelHoldHands?: () => void;
      endHoldHands?: () => void;
      audio: { muted: boolean; unlocked: boolean; footstepsPlayed: number };
      perf: WalkPerfSnapshot;
      pointerLocked: boolean;
      debugMode: boolean;
      landscapeGateActive: boolean;
      sceneSource: "test-room" | "generated";
      colliderCount: number;
      layoutMeta: {
        tier: string;
        shape: string;
        mediaItemCount: number;
        roomCount: number;
        doorCount: number;
        slotCount: number;
        propCount: number;
        seed: number | string;
      } | null;
      artwork: ArtworkDiagnosticsSnapshot | null;
      theme?: {
        requestedId: string;
        activeId: string;
        status: string;
        isFallback: boolean;
        propCount: number;
        skippedPropCount: number;
        propColliderCount: number;
        heroPlaced?: boolean;
        heroPosition?: [number, number, number] | null;
        heroInFrustum?: boolean;
        glb?: ReturnType<typeof getThemeGlbDiagnostics>;
      } | null;
      setCaptureTheme?: (themeId: string) => void;
      quality?: {
        preference: GraphicsPreference;
        detectedTier: QualityTier;
        learnedTier: QualityTier | null;
        effectiveTier: QualityTier;
        isWeakGpu?: boolean;
        dpr: [number, number];
        maxArtworkTexturePx: number;
        useLambertMaterials: boolean;
        adaptiveDrops: number;
        capabilities: WebGlRendererCapabilities | null;
      };
      correctionLog?: ReturnType<WalkController["getCorrectionLog"]>;
      perfOverlay?: PerfOverlayReadout;
      resetPerfOverlay?: () => void;
      loadingMetrics?: GalleryLoadingMetrics;
      contextLost?: boolean;
      simulateContextLoss?: () => void;
      simulateContextRestored?: () => void;
      lookCloserOpen: boolean;
      wallTexts?: WallTextDiagnosticsSnapshot | null;
      guestbook?: {
        open: boolean;
        allowGuestbook: boolean;
        count: number;
        entries: GuestbookEntry[];
      };
      openGuestbook?: () => void;
      layoutSlots?: Array<{
        id: string;
        roomId?: string;
        kind: string;
        special?: string;
        position: [number, number, number];
        rotationY: number;
      }>;
      layoutRooms?: Array<{
        id: string;
        kind: string;
        minX: number;
        maxX: number;
        minZ: number;
        maxZ: number;
        height: number;
      }>;
      layoutDoors?: Array<{
        position: [number, number, number];
        width: number;
        roomIds: string[];
      }>;
      setPlayerPose?: (pose: { x: number; z: number; yawRad?: number; pitchRad?: number }) => void;
      setGraphicsPreference?: (pref: GraphicsPreference) => void;
      inspectScene?: () => {
        cameraPos: [number, number, number];
        totalMeshes: number;
        visibleMeshes: Array<{
          name: string;
          type: string;
          count: number;
          inFrustum: boolean;
          frustumCulled: boolean;
          hasBoundingSphere: boolean;
          sphereRadius: number;
          triangles: number;
        }>;
        glbGroups: Array<{
          name: string;
          visible: boolean;
          scale: number;
          meshCount: number;
          inFrustum: boolean;
          worldDist: number;
        }>;
      } | null;
      openArtworkById?: (artworkId: string) => boolean;
      toggleVideoPlay?: (surfaceId: string) => boolean;
      toggleVideoMute?: (surfaceId: string) => boolean;
      multiplayer?: {
        status: string;
        selfRole: string;
        selfParticipantId?: string;
        maxPlayers?: number;
        partner: MultiplayerClientState["partner"];
        remotePlayers?: MultiplayerClientState["remotePlayers"];
        followState: MultiplayerClientState["followState"];
        pointedArtwork: MultiplayerClientState["pointedArtwork"];
        chatCount: number;
        rttMs: number | null;
        avgRttMs: number | null;
        movesSentCount: number;
        posesReceivedCount?: number;
        stateEmitsCount?: number;
        invalidMessageCount?: number;
        reconnectCount: number;
        voiceStatus: VoiceClientSnapshot["status"];
        voiceMuted: boolean;
        voiceDetails: VoiceClientSnapshot;
        getVoiceAudioDiagnostics: () => Promise<VoiceAudioDiagnostics | null>;
        savedKeepsakesCount: number;
        simulateNetworkDrop: () => void;
        reconnectNow: () => void;
      } | null;
      report: string;
    };
  }
}

const DEG_TO_RAD = Math.PI / 180;
const EMPTY_ARTWORKS: MuseumArtwork[] = [];
const EMPTY_WALL_TEXTS: MuseumWallText[] = [];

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
        <mesh key={w.id} position={w.center} rotation={[0, w.rotationY * DEG_TO_RAD, 0]}>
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

const WalkRigLoop = memo(function WalkRigLoop({
  characterBase,
  localAvatar,
  useLambertMaterials,
  targetFov,
  targetFar,
  colliders,
  controllerRef,
  inputRef,
  animatorRef,
  audioRef,
  walkStateRef,
  animPoseRef,
  localEmoteRef,
  holdPoseRef,
  benchesRef,
  onEmoteAutoEnded,
  onHoldWallBlocked,
  holdStatusRef,
  remoteRegistryRef,
  layoutWallsRef,
  layoutDoorsRef,
  perfRef,
  debugOpen,
  onPerfSample,
  mpClientRef,
  forceLocalVisibleRef,
  sceneBridgeRef,
  inspectOrbitRef,
  captureEyeHeightM,
  onFirstFrame,
  loadingDone,
  shortFrameTestRef,
  onShortFrameTestComplete,
  adaptiveMonitorRef,
  onAdaptiveStepDown,
  dynamicDprRef,
  dprLocked = false,
  hideLocalAvatar = false,
  perfResetTokenRef,
  remoteFrameSyncRef,
}: {
  characterBase: CharacterBase;
  localAvatar: ResolvedAvatarAppearance;
  useLambertMaterials: boolean;
  targetFov: number;
  targetFar: number;
  colliders: readonly MuseumCollider[];
  controllerRef: MutableRefObject<WalkController>;
  inputRef: MutableRefObject<WalkInputController>;
  animatorRef: MutableRefObject<CharacterAnimator>;
  audioRef: MutableRefObject<ThemeAudioEngine>;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  animPoseRef: MutableRefObject<CharacterPose>;
  localEmoteRef: MutableRefObject<LocalEmotePlaybackState>;
  holdPoseRef: MutableRefObject<HoldHandsPoseContext>;
  benchesRef: MutableRefObject<readonly BenchSeatSpec[]>;
  onEmoteAutoEnded: () => void;
  onHoldWallBlocked: () => void;
  holdStatusRef: MutableRefObject<MuseumRtHoldState["status"]>;
  remoteRegistryRef: MutableRefObject<RemotePlayersRegistry>;
  layoutWallsRef: MutableRefObject<readonly import("@our-museum/shared").MuseumLayout["walls"][number][]>;
  layoutDoorsRef: MutableRefObject<readonly import("@our-museum/shared").MuseumLayout["doors"][number][]>;
  perfRef: MutableRefObject<WalkPerfSnapshot>;
  debugOpen: boolean;
  onPerfSample: (sample: WalkPerfSnapshot) => void;
  mpClientRef: MutableRefObject<MuseumMultiplayerClient | null>;
  forceLocalVisibleRef: MutableRefObject<boolean>;
  sceneBridgeRef: MutableRefObject<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera?: THREE.Camera } | null>;
  inspectOrbitRef: MutableRefObject<InspectOrbitState>;
  captureEyeHeightM?: number | null;
  onFirstFrame?: () => void;
  loadingDone?: boolean;
  shortFrameTestRef?: MutableRefObject<ShortFrameTest>;
  onShortFrameTestComplete?: (recommendedTier: QualityTier) => void;
  adaptiveMonitorRef?: MutableRefObject<AdaptiveQualityMonitor>;
  onAdaptiveStepDown?: (nextTier: QualityTier) => void;
  dynamicDprRef?: MutableRefObject<DynamicDprController>;
  dprLocked?: boolean;
  hideLocalAvatar?: boolean;
  perfResetTokenRef?: MutableRefObject<number>;
  remoteFrameSyncRef?: MutableRefObject<Set<RemotePartnerFrameSyncFn>>;
}) {
  const { camera, gl, scene, setDpr } = useThree();
  const syncCharacterRef = useRef<(() => void) | null>(null);
  const samplesRef = useRef<number[]>([]);
  const frameMsRingRef = useRef<number[]>([]);
  const lastFrameNowRef = useRef<number>(performance.now());
  const sessionWorstMsRef = useRef<number>(0);
  const lastResetTokenRef = useRef<number>(0);
  const framePacerRef = useRef<FramePacingStabilizer>(new FramePacingStabilizer());
  const frameCountRef = useRef(0);
  const startedAtRef = useRef(performance.now());
  const lastReportRef = useRef(performance.now());
  const lastHoldWallCheckRef = useRef(0);
  const allTimeMinRef = useRef(Number.POSITIVE_INFINITY);
  const firstFrameFiredRef = useRef(false);
  const standUpInputGateRef = useRef({
    getMovementIntent: () => ({ right: 0, forward: 0, run: false }),
    getMovementIntentInPlace: () => ({ right: 0, forward: 0, run: false }),
    consumeLookDelta: () => inputRef.current.consumeLookDelta(),
    consumeLookDeltaInPlace: () => inputRef.current.consumeLookDeltaInPlace(),
    isJoystickDriving: () => false,
  });

  useEffect(() => {
    sceneBridgeRef.current = { gl, scene, camera };
    return () => {
      sceneBridgeRef.current = null;
    };
  }, [gl, scene, camera, sceneBridgeRef]);

  // Apply responsive FOV and far-clip cleanly when viewport or scene scale changes
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    if (
      persp.isPerspectiveCamera &&
      (Math.abs(persp.fov - targetFov) > 0.1 || Math.abs(persp.far - targetFar) > 0.1)
    ) {
      persp.fov = targetFov;
      persp.far = targetFar;
      persp.updateProjectionMatrix();
    }
  }, [camera, targetFov, targetFar]);

  useFrame((_state, delta) => {
    if (!firstFrameFiredRef.current) {
      firstFrameFiredRef.current = true;
      onFirstFrame?.();
    }
    if (typeof document !== "undefined" && document.hidden) return;
    // 0a. Short startup frame test once room is visible (Section 9)
    if (loadingDone && shortFrameTestRef && !shortFrameTestRef.current.isDone() && adaptiveMonitorRef) {
      const tested = shortFrameTestRef.current.recordFrame(delta, adaptiveMonitorRef.current.getTier());
      if (tested && onShortFrameTestComplete) {
        onShortFrameTestComplete(tested);
      }
    }
    // 0b. Adaptive quality monitor (3 s rolling window < 30 FPS lowers resolution -> shadows -> effects; delayed step-up)
    const steppedTier = loadingDone ? adaptiveMonitorRef?.current.recordFrame(delta) ?? null : null;
    if (steppedTier && onAdaptiveStepDown) {
      onAdaptiveStepDown(steppedTier);
    }
    // 0b. Emote lifecycle: walking cancels one-shots/loops; from sit, stand up cleanly over 350 ms first
    const intent = inputRef.current.getMovementIntentInPlace();
    const wantsMove = Math.abs(intent.right) > 0.05 || Math.abs(intent.forward) > 0.05;
    const em = localEmoteRef.current;
    let gateLocomotionForStandUp = false;
    if (em.emoteId !== null) {
      const durMs = MUSEUM_EMOTE_DURATIONS_MS[em.emoteId];
      if (durMs > 0 && Date.now() - em.startedAtMs >= durMs) {
        em.emoteId = null;
        em.standUpProgress = 0;
        onEmoteAutoEnded();
      } else if (em.emoteId === "sit") {
        if (wantsMove || em.standUpProgress > 0) {
          em.standUpProgress += Math.min(0.05, delta) / SIT_STANDUP_SEC;
          if (em.standUpProgress >= 1) {
            em.emoteId = null;
            em.standUpProgress = 0;
            mpClientRef.current?.cancelEmote();
            onEmoteAutoEnded();
          } else {
            gateLocomotionForStandUp = true;
          }
        }
      } else if (wantsMove) {
        em.emoteId = null;
        em.standUpProgress = 0;
        mpClientRef.current?.cancelEmote();
        onEmoteAutoEnded();
      }
    }

    // 1. Pace jittery mobile rAF intervals onto the display's real vsync period, then advance
    //    local movement, wall-sliding collision, and 3P spring-arm camera
    const stepDt = framePacerRef.current.stabilize(delta);
    const snap = controllerRef.current.stepInPlace(
      stepDt,
      gateLocomotionForStandUp
        ? (standUpInputGateRef.current as unknown as WalkInputController)
        : inputRef.current,
      colliders,
    );
    walkStateRef.current = snap;

    // 1b. Update Hold hands pose context & wall separation check (zero React state updates)
    const isHolding = holdStatusRef.current === "holding";
    const partnerState = remoteRegistryRef.current.getPrimaryState();
    if (isHolding && partnerState && partnerState.visible) {
      holdPoseRef.current.holding = true;
      holdPoseRef.current.partnerX = partnerState.x;
      holdPoseRef.current.partnerY = partnerState.y;
      holdPoseRef.current.partnerZ = partnerState.z;
      const nowWallCheck = performance.now();
      if (nowWallCheck - lastHoldWallCheckRef.current >= 220) {
        lastHoldWallCheckRef.current = nowWallCheck;
        const losClear = hasClearLineOfSight(
          snap.playerPos.x,
          snap.playerPos.z,
          partnerState.x,
          partnerState.z,
          layoutWallsRef.current,
          layoutDoorsRef.current,
        );
        if (!losClear) {
          onHoldWallBlocked();
        }
      }
    } else {
      holdPoseRef.current.holding = false;
    }

    // 2. Step character animation state machine & trigger procedural footsteps
    const pose = animatorRef.current.update(stepDt, snap.actualSpeed, characterBase);
    animPoseRef.current = pose;
    if (pose.footstepTriggered && pose.footstepKind) {
      audioRef.current.playFootstep(pose.footstepKind);
    }

    // 3. Apply resolved camera position & orientation directly to Three.js camera
    // (or B9 sculpture inspection orbit when active — reuses single WebGL context)
    if (inspectOrbitRef.current.active) {
      const orbitPos = computeInspectCameraPosition(inspectOrbitRef.current);
      const tgt = inspectOrbitRef.current.target;
      camera.position.set(orbitPos[0], orbitPos[1], orbitPos[2]);
      camera.lookAt(tgt[0], tgt[1], tgt[2]);
    } else if (captureEyeHeightM != null && snap.cameraMode === "first") {
      const dy = captureEyeHeightM - snap.cameraPos.y;
      camera.position.set(snap.cameraPos.x, captureEyeHeightM, snap.cameraPos.z);
      camera.lookAt(snap.cameraLookAt.x, snap.cameraLookAt.y + dy, snap.cameraLookAt.z);
    } else {
      camera.position.set(snap.cameraPos.x, snap.cameraPos.y, snap.cameraPos.z);
      camera.lookAt(snap.cameraLookAt.x, snap.cameraLookAt.y, snap.cameraLookAt.z);
    }

    // 3a. Synchronously apply Frame N local character position/bones & remote partner poses
    // from the EXACT SAME `stepDt` right after updating camera — zero 1-frame character/camera lag!
    syncCharacterRef.current?.();
    if (remoteFrameSyncRef && remoteFrameSyncRef.current.size > 0) {
      const wallNowMs = Date.now();
      for (const stepRemote of remoteFrameSyncRef.current) {
        stepRemote(stepDt, wallNowMs, camera);
      }
    }

    // 3b. Phase 6 multiplayer ~20 Hz active movement + velocity sync (zero React state updates)
    const now = performance.now();
    mpClientRef.current?.sendMoveIfDue(
      {
        x: snap.playerPos.x,
        y: snap.playerPos.y,
        z: snap.playerPos.z,
        rotY: (snap.characterRotYRad * 180) / Math.PI,
        vx: snap.playerVel.x,
        vz: snap.playerVel.z,
        animState: pose.state,
        cameraMode: snap.cameraMode,
      },
      now,
    );

    // 4. Lightweight 250ms telemetry sampling (only triggers React state when debug drawer is open)
    if (perfResetTokenRef && perfResetTokenRef.current !== lastResetTokenRef.current) {
      lastResetTokenRef.current = perfResetTokenRef.current;
      sessionWorstMsRef.current = 0;
      frameMsRingRef.current.length = 0;
      samplesRef.current.length = 0;
      allTimeMinRef.current = Number.POSITIVE_INFINITY;
    }
    const realFrameGapMs = Math.max(0.1, Math.min(2000, now - lastFrameNowRef.current));
    lastFrameNowRef.current = now;
    if (loadingDone) {
      frameMsRingRef.current.push(realFrameGapMs);
      if (frameMsRingRef.current.length > 360) frameMsRingRef.current.shift();
      if (realFrameGapMs > sessionWorstMsRef.current) {
        sessionWorstMsRef.current = realFrameGapMs;
      }
      // Never change render resolution while walking or dragging look/joystick!
      const playerIdle =
        snap.actualSpeed < 0.05 &&
        !inputRef.current.getJoystickState().active &&
        inputRef.current.getLookPointerId() === null;
      if (!dprLocked && dynamicDprRef && playerIdle) {
        const nextDpr = dynamicDprRef.current.recordFrameMs(realFrameGapMs);
        if (nextDpr !== null) {
          if (typeof setDpr === "function") {
            setDpr(nextDpr);
          } else {
            gl.setPixelRatio(nextDpr);
          }
        }
      }
    }
    frameCountRef.current += 1;
    const elapsed = now - lastReportRef.current;
    if (elapsed >= 250) {
      const fps = Math.round((frameCountRef.current * 1000) / elapsed);
      const avgFrameMs = Math.round((elapsed / Math.max(1, frameCountRef.current) + Number.EPSILON) * 10) / 10;
      samplesRef.current.push(fps);
      if (samplesRef.current.length > 40) samplesRef.current.shift();
      if (fps > 0 && fps < allTimeMinRef.current) allTimeMinRef.current = fps;
      const rollingMin =
        samplesRef.current.length > 0 ? Math.min(...samplesRef.current) : fps;
      let rollingWorst = avgFrameMs;
      let p95Ms = avgFrameMs;
      if (frameMsRingRef.current.length > 0) {
        const sortedMs = [...frameMsRingRef.current].sort((a, b) => a - b);
        rollingWorst = sortedMs[sortedMs.length - 1] ?? avgFrameMs;
        p95Ms = sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.95))] ?? avgFrameMs;
      }

      const perfMem = (performance as PerformanceWithMemory).memory;
      const memoryMB = perfMem
        ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
        : null;

      const nextSample: WalkPerfSnapshot = {
        fps,
        avgFps: Math.round(average(samplesRef.current)),
        rollingMinFps: rollingMin,
        allTimeMinFps: Number.isFinite(allTimeMinRef.current) ? allTimeMinRef.current : fps,
        durationSec: Math.round((now - startedAtRef.current) / 1000),
        frameMs: avgFrameMs,
        p95FrameMs: Math.round(p95Ms * 10) / 10,
        rollingWorstFrameMs: Math.round(rollingWorst * 10) / 10,
        worstFrameMs: Math.round(sessionWorstMsRef.current * 10) / 10,
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        textures: gl.info.memory.textures,
        geometries: gl.info.memory.geometries,
        memoryMB,
        animState: pose.state,
      };
      perfRef.current = nextSample;
      if (debugOpen) {
        onPerfSample(nextSample);
      }

      frameCountRef.current = 0;
      lastReportRef.current = now;
    }
  });

  if (hideLocalAvatar) return null;

  return (
    <CharacterRig
      base={characterBase}
      appearance={localAvatar}
      useLambert={useLambertMaterials}
      walkStateRef={walkStateRef}
      animPoseRef={animPoseRef}
      localEmoteRef={localEmoteRef}
      holdPoseRef={holdPoseRef}
      benchesRef={benchesRef}
      forceVisibleRef={forceLocalVisibleRef}
      syncRef={syncCharacterRef}
    />
  );
});

const INITIAL_PERF: WalkPerfSnapshot = {
  fps: 0,
  avgFps: 0,
  rollingMinFps: 0,
  allTimeMinFps: 0,
  durationSec: 0,
  frameMs: 0,
  p95FrameMs: 0,
  rollingWorstFrameMs: 0,
  worstFrameMs: 0,
  drawCalls: 0,
  triangles: 0,
  textures: 0,
  geometries: 0,
  memoryMB: null,
  animState: "idle",
};


function parseCaptureParams(): {
  themeId: string;
  seed: number;
  photoCount: number;
  hideHud: boolean;
} | null {
  if (typeof window === "undefined") return null;
  const search = window.location.search || "";
  const hashQ = window.location.hash.includes("?")
    ? window.location.hash.slice(window.location.hash.indexOf("?"))
    : "";
  const params = new URLSearchParams(search || hashQ);
  const themeId = params.get("captureTheme");
  if (!themeId) return null;
  const seed = Number.parseInt(params.get("seed") || "202640", 10);
  const photoCount = Number.parseInt(params.get("photos") || "40", 10);
  return {
    themeId,
    seed: Number.isFinite(seed) ? seed : 202640,
    photoCount: Number.isFinite(photoCount) ? Math.max(1, Math.min(200, photoCount)) : 40,
    hideHud: params.get("hideHud") === "1",
  };
}

export function WalkDemo() {
  const locale = useAppStore((s) => s.locale);
  const setLocale = useAppStore((s) => s.setLocale);
  const exitWalk = useAppStore((s) => s.exitWalk);
  const storeWalkSession = useAppStore((s) => s.walkSession);
  const welcomeOpen = useAppStore((s) => s.welcomeOpen);

  // Section 7: Keep screen awake in the museum via Wake Lock API and re-request on return
  useScreenWakeLock(true);
  const [captureOverrideTheme, setCaptureOverrideTheme] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const captureParams = useMemo(() => parseCaptureParams(), []);
  const captureSession = useMemo<GeneratedWalkSession | null>(() => {
    if (storeWalkSession || !captureParams) return null;
    const layout = generateLayout(
      { photoCount: captureParams.photoCount, videosEnabled: false, videoCount: 0 },
      undefined,
      captureParams.seed,
    );
    const spawn = resolveHostSpawn(layout);
    const artworks = generateDemoArtworksForLayout(layout, { useThemeDefaultFrames: true });
    return {
      layout,
      spawn,
      artworks,
      themeId: captureOverrideTheme ?? captureParams.themeId,
      museumTitle: "Our Museum",
    };
  }, [storeWalkSession, captureParams, captureOverrideTheme]);
  const walkSession = storeWalkSession ?? captureSession;
  const hideHudForCapture = Boolean(captureParams?.hideHud);

  const requestedThemeId = walkSession?.themeId ?? "white-cube";
  const themeState = useThemePack(walkSession ? requestedThemeId : undefined);
  const activeThemePack = walkSession ? themeState.pack : null;
  const themePropsData = useMemo(
    () => (walkSession && activeThemePack ? buildThemePropsAndColliders(walkSession.layout, activeThemePack) : null),
    [walkSession, activeThemePack],
  );
  const themeAnchorData = useMemo(
    () => (walkSession && activeThemePack ? resolveThemeAnchorPlacements(walkSession.layout, activeThemePack) : null),
    [walkSession, activeThemePack],
  );
  const activeColliders = useMemo<readonly MuseumCollider[]>(() => {
    if (!walkSession) return PHASE1_TEST_ROOM.colliders;
    // ThemedMuseumScene renders theme GLB/props rather than unthemed layout.props benches,
    // so strip layout `col_prop_*` colliders whenever a theme pack is active to prevent invisible blocks.
    const baseColliders = activeThemePack
      ? walkSession.layout.colliders.filter((c) => !c.id.startsWith("col_prop_"))
      : walkSession.layout.colliders;
    const extra: MuseumCollider[] = [];
    if (themePropsData && themePropsData.colliders.length > 0 && !(activeThemePack?.models?.length)) {
      extra.push(...themePropsData.colliders);
    }
    if (themeAnchorData && themeAnchorData.colliders.length > 0) {
      extra.push(...themeAnchorData.colliders);
    }
    return extra.length > 0 ? [...baseColliders, ...extra] : baseColliders;
  }, [walkSession, themePropsData, themeAnchorData, activeThemePack]);
  const activeSpawn = useMemo(() => {
    if (!walkSession) return PHASE1_TEST_ROOM.spawn;
    const raw = walkSession.spawn;
    const layout = walkSession.layout;
    // Find the lobby room containing spawn so we can frame a clean, centered first view
    // down the walkway toward the archway/photo rather than staring into a doorway jamb.
    const lobby = layout.rooms.find((r) => {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [fx, fz] of r.footprint) {
        if (fx < minX) minX = fx;
        if (fx > maxX) maxX = fx;
        if (fz < minZ) minZ = fz;
        if (fz > maxZ) maxZ = fz;
      }
      return raw.x >= minX && raw.x <= maxX && raw.z >= minZ && raw.z <= maxZ;
    });
    if (!lobby) return raw;

    const lobbyDoors = layout.doors.filter((d) => d.roomIds.includes(lobby.id));
    let x = raw.x;
    let z = raw.z;
    let yawRad = raw.yawRad;

    if (lobbyDoors.length > 0) {
      const door = lobbyDoors[0]!;
      const isVert = door.rotationY === 90 || door.rotationY === 270;
      // In single-player / creator preview, center neatly on the doorway axis for a symmetrical vista.
      // In multiplayer, preserve host/guest side-by-side separation and aim cleanly through the doorway.
      if (!walkSession.multiplayer) {
        if (isVert) z = door.position[2];
        else x = door.position[0];
      }
      // Aim camera through the doorway toward the next room's featured gallery vista
      const dirX = door.position[0] - x;
      const dirZ = door.position[2] - z;
      const dist = Math.hypot(dirX, dirZ);
      if (dist > 0.25) {
        yawRad = Math.atan2(-dirX, -dirZ);
      }
    } else {
      // Single-room cozy museum: aim cleanly at the main featured photo slot if present
      const featured =
        layout.slots.find((s) => s.special === "mainHall") ??
        layout.slots.find((s) => s.kind === "image");
      if (featured) {
        const dirX = featured.position[0] - x;
        const dirZ = featured.position[2] - z;
        if (Math.hypot(dirX, dirZ) > 0.25) {
          yawRad = Math.atan2(-dirX, -dirZ);
        }
      }
    }
    return { ...raw, x, z, yawRad };
  }, [walkSession]);
  const viewport = useMobileViewport();
  const { isLowEnd } = useLowEndMode();

  const [debugMode, setDebugMode] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? isDebugModeEnabled(window.location.search, window.location.hash)
      : false,
  );
  const perfFlags = useMemo(() => parsePerfAblationParams(), []);
  const reactProfilerStatsRef = useRef({ commits: 0, totalMs: 0 });
  const perfResetTokenRef = useRef(0);
  const glRendererNameRef = useRef<string>("unknown");
  const actualAntialiasRef = useRef<boolean | null>(null);
  const [debugOpen, setDebugOpen] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>(() =>
    captureParams ? "first" : loadPreferredCameraMode(),
  );
  const [localAvatar, setLocalAvatar] = useState<ResolvedAvatarAppearance>(() =>
    resolveAvatarAppearance(
      walkSession?.initialAvatar ?? { base: walkSession?.initialCharacter ?? "female" },
      walkSession?.initialCharacter ?? "female",
    ),
  );
  const characterBase: CharacterBase = localAvatar.base;
  const [characterModalOpen, setCharacterModalOpen] = useState(false);
  const audioRef = useRef<ThemeAudioEngine>(new ThemeAudioEngine());
  const [muted, setMuted] = useState<boolean>(() => audioRef.current.isMuted());
  const [audioVolume, setAudioVolume] = useState<number>(() => audioRef.current.getVolume());
  const [isWeakGpu, setIsWeakGpu] = useState<boolean>(() => detectWeakMobileGpuSync());
  const [photoHardwareTier, setPhotoHardwareTier] = useState<QualityTier>(() =>
    detectDeviceQualityTier(),
  );
  const [detectedTier, setDetectedTier] = useState<QualityTier>(() =>
    detectWeakMobileGpuSync() ? "low" : detectDeviceQualityTier(),
  );
  const [learnedTier, setLearnedTier] = useState<QualityTier | null>(() => loadLearnedQualityTier());
  const [rendererCaps, setRendererCaps] = useState<WebGlRendererCapabilities | null>(null);
  const [graphicsPreference, setGraphicsPreference] = useState<GraphicsPreference>(() =>
    loadGraphicsPreference(),
  );
  const [lookSensitivity, setLookSensitivity] = useState<number>(() => loadLookSensitivity());
  const lookSensitivityRef = useRef<number>(lookSensitivity);
  lookSensitivityRef.current = lookSensitivity;
  const handleChangeLookSensitivity = useCallback((next: number) => {
    const clamped = Math.max(0.5, Math.min(2.0, next));
    setLookSensitivity(clamped);
    saveLookSensitivity(clamped);
  }, []);
  const [adaptiveTierOverride, setAdaptiveTierOverride] = useState<QualityTier | null>(null);
  const [adaptiveDegradeLevel, setAdaptiveDegradeLevel] = useState<AdaptiveDegradeLevel>(0);
  const [adaptiveDrops, setAdaptiveDrops] = useState(0);
  const effectiveQualityTier = useMemo(() => {
    if (perfFlags.tierOverride) return perfFlags.tierOverride;
    if (graphicsPreference !== "auto") {
      return resolveEffectiveQualityTier(graphicsPreference, detectedTier, 0);
    }
    if (adaptiveTierOverride) return adaptiveTierOverride;
    return resolveEffectiveQualityTier(graphicsPreference, detectedTier, adaptiveDrops, learnedTier);
  }, [perfFlags.tierOverride, graphicsPreference, detectedTier, adaptiveDrops, learnedTier, adaptiveTierOverride]);
  const qualityConfig = useMemo(
    () => getQualityTierConfig(effectiveQualityTier),
    [effectiveQualityTier],
  );
  const adaptiveBudget = useMemo(() => {
    const base = resolveAdaptiveRenderBudget(
      effectiveQualityTier,
      graphicsPreference === "auto" && !perfFlags.tierOverride ? adaptiveDegradeLevel : 0,
      undefined,
      isWeakGpu,
    );
    return {
      ...base,
      dpr: perfFlags.dprOverride
        ? ([perfFlags.dprOverride, perfFlags.dprOverride] as [number, number])
        : base.dpr,
      shadowsEnabled:
        perfFlags.shadowsOverride !== null ? perfFlags.shadowsOverride : base.shadowsEnabled,
      effectsEnabled:
        perfFlags.effectsOverride !== null ? perfFlags.effectsOverride : base.effectsEnabled,
      useLambertMaterials:
        perfFlags.effectsOverride === false ? true : base.useLambertMaterials,
    };
  }, [effectiveQualityTier, graphicsPreference, adaptiveDegradeLevel, perfFlags, isWeakGpu]);
  const dprBounds = useMemo(() => {
    const raw = resolveDynamicDprBounds(effectiveQualityTier, isWeakGpu);
    // In Detailed on weak GPUs, start slightly crisper (1.75) and let DynamicDprController step down smoothly to 1.5 if needed
    const initialDpr =
      isWeakGpu && graphicsPreference === "detailed"
        ? Math.min(raw.ceilDpr, Math.max(raw.floorDpr, 1.75))
        : raw.initialDpr;
    return { ...raw, initialDpr };
  }, [effectiveQualityTier, isWeakGpu, graphicsPreference]);
  const dynamicDprRef = useRef<DynamicDprController>(
    new DynamicDprController(dprBounds.initialDpr, dprBounds.floorDpr, dprBounds.ceilDpr),
  );
  useEffect(() => {
    dynamicDprRef.current.configure(dprBounds.initialDpr, dprBounds.floorDpr, dprBounds.ceilDpr);
  }, [dprBounds.initialDpr, dprBounds.floorDpr, dprBounds.ceilDpr]);
  const canvasInitialDpr = useMemo<[number, number]>(
    () =>
      perfFlags.dprOverride !== null
        ? [perfFlags.dprOverride, perfFlags.dprOverride]
        : [dprBounds.initialDpr, dprBounds.initialDpr],
    [perfFlags.dprOverride, dprBounds.initialDpr],
  );
  const shortFrameTestRef = useRef<ShortFrameTest>(new ShortFrameTest());
  const adaptiveMonitorRef = useRef<AdaptiveQualityMonitor>(
    new AdaptiveQualityMonitor(effectiveQualityTier, undefined, undefined, undefined, {
      ceilingTier: detectedTier,
      allowStepUp: true,
    }),
  );
  const qualityDiagRef = useRef({
    preference: graphicsPreference,
    detectedTier,
    learnedTier,
    effectiveTier: effectiveQualityTier,
    isWeakGpu,
    dpr: adaptiveBudget.dpr,
    degradeLevel: adaptiveBudget.degradeLevel,
    shadowsEnabled: adaptiveBudget.shadowsEnabled,
    effectsEnabled: adaptiveBudget.effectsEnabled,
    maxArtworkTexturePx: qualityConfig.maxArtworkTexturePx,
    artworkGpuBudgetMB: qualityConfig.artworkGpuBudgetMB,
    maxHighResArtworks: qualityConfig.maxHighResArtworks,
    maxAnisotropy: qualityConfig.maxAnisotropy,
    useLambertMaterials: adaptiveBudget.useLambertMaterials,
    adaptiveDrops,
    capabilities: rendererCaps,
  });
  qualityDiagRef.current = {
    preference: graphicsPreference,
    detectedTier,
    learnedTier,
    effectiveTier: effectiveQualityTier,
    isWeakGpu,
    dpr: [dynamicDprRef.current.getCurrentDpr(), dprBounds.ceilDpr],
    degradeLevel: adaptiveBudget.degradeLevel,
    shadowsEnabled: adaptiveBudget.shadowsEnabled,
    effectsEnabled: adaptiveBudget.effectsEnabled,
    maxArtworkTexturePx: qualityConfig.maxArtworkTexturePx,
    artworkGpuBudgetMB: qualityConfig.artworkGpuBudgetMB,
    maxHighResArtworks: qualityConfig.maxHighResArtworks,
    maxAnisotropy: qualityConfig.maxAnisotropy,
    useLambertMaterials: adaptiveBudget.useLambertMaterials,
    adaptiveDrops,
    capabilities: rendererCaps,
  };
  const handleChangeGraphicsPreference = useCallback(
    (nextPref: GraphicsPreference) => {
      setGraphicsPreference(nextPref);
      saveGraphicsPreference(nextPref);
      clearLearnedQualityTier();
      setLearnedTier(null);
      setAdaptiveTierOverride(null);
      setAdaptiveDegradeLevel(0);
      setAdaptiveDrops(0);
      shortFrameTestRef.current.reset();
      const nextTier = resolveEffectiveQualityTier(nextPref, detectedTier, 0);
      adaptiveMonitorRef.current.resetToTier(nextTier, detectedTier);
    },
    [detectedTier],
  );
  const handleShortFrameTestComplete = useCallback(
    (recommendedTier: QualityTier) => {
      if (graphicsPreference !== "auto") return;
      const recDegrade = shortFrameTestRef.current.getRecommendedDegradeLevel();
      if (recommendedTier !== effectiveQualityTier || recDegrade > adaptiveDegradeLevel) {
        setAdaptiveTierOverride(recommendedTier);
        setAdaptiveDegradeLevel(recDegrade);
        setLearnedTier(recommendedTier);
        saveLearnedQualityTier(recommendedTier);
        adaptiveMonitorRef.current.resetToTier(recommendedTier, detectedTier, recDegrade);
      }
    },
    [graphicsPreference, effectiveQualityTier, detectedTier, adaptiveDegradeLevel],
  );
  const handleAdaptiveStepDown = useCallback(
    (nextTier: QualityTier) => {
      if (graphicsPreference !== "auto") return;
      setAdaptiveTierOverride(nextTier);
      setAdaptiveDegradeLevel(adaptiveMonitorRef.current.getDegradeLevel());
      setAdaptiveDrops(adaptiveMonitorRef.current.getDropsCount());
      setLearnedTier(nextTier);
      saveLearnedQualityTier(nextTier);
    },
    [graphicsPreference],
  );

  // WebGL context loss & restoration state + saved pose recovery (uses Museum Loading Screen, never a black page)
  const [contextLost, setContextLost] = useState(false);
  const [contextLostSlow, setContextLostSlow] = useState(false);
  const [contextLostFailed, setContextLostFailed] = useState(false);
  const [canvasResetNonce, setCanvasResetNonce] = useState(0);
  const contextLostRef = useRef(false);
  contextLostRef.current = contextLost;
  const savedContextPoseRef = useRef<{ x: number; z: number; yawRad: number; pitchRad: number } | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const contextCleanupRef = useRef<(() => void) | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!contextLost) {
      setContextLostSlow(false);
      setContextLostFailed(false);
      return;
    }
    const slowTimer = window.setTimeout(() => setContextLostSlow(true), LOADING_SLOW_THRESHOLD_MS);
    const failTimer = window.setTimeout(() => setContextLostFailed(true), 30_000);
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(failTimer);
    };
  }, [contextLost]);

  useEffect(() => {
    return () => {
      contextCleanupRef.current?.();
      contextCleanupRef.current = null;
      disposeThemeGlbCache();
    };
  }, []);

  // Section 8 Museum Loading Telemetry & Monotonic Progress State
  const loadingMountTsRef = useRef<number>(typeof performance !== "undefined" ? performance.now() : Date.now());
  const highWaterPercentRef = useRef<number>(0);
  const firstFrameReadyRef = useRef<boolean>(false);
  const loadingMetricsRef = useRef<GalleryLoadingMetrics>(createInitialLoadingMetrics());
  const [loadingView, setLoadingView] = useState<GalleryLoadingViewState>(() =>
    computeGalleryLoadingState({
      hasSession: Boolean(walkSession),
      elapsedMs: 0,
      first3dFrameReady: false,
      themeReady: false,
      glbExpected: 0,
      glbLoaded: 0,
      glbFailed: 0,
      glbProgressUnits: 0,
      artTotal: walkSession?.artworks?.length ?? 0,
      artReady: 0,
      artInFlight: 0,
      previousPercent: 0,
    }),
  );
  const [pointerLocked, setPointerLocked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [wallVideoUnmutedPlaying, setWallVideoUnmutedPlaying] = useState(false);
  const [modalVideoUnmutedPlaying, setModalVideoUnmutedPlaying] = useState(false);
  const [voiceNotePlaying, setVoiceNotePlaying] = useState(false);
  const [walkGuideOpen, setWalkGuideOpen] = useState(false);
  const [guideState, setGuideState] = useState<GuideState>(() => loadGuideState());
  const [activeWalkHint, setActiveWalkHint] = useState<GuestHintId | null>(null);
  const lastWalkHintShownAtRef = useRef<number>(0);
  const cumulativeWalkSecRef = useRef<number>(0);
  const lastWalkPosRef = useRef<{ x: number; z: number } | null>(null);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [activeLocalEmote, setActiveLocalEmote] = useState<MuseumEmoteId | null>(null);
  const [holdDisabledReason, setHoldDisabledReason] = useState<HoldHandsDisableReason>("no_partner");
  const [chatOpen, setChatOpen] = useState(false);
  const [keepsakesOpen, setKeepsakesOpen] = useState(false);
  const [tabHidden, setTabHidden] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.hidden : false,
  );
  // 3D Loading fade (400ms) + delayed HUD reveal (600ms delay -> 240ms fade; Section 2B.4, R-088, R-158)
  const [loadingPhase, setLoadingPhase] = useState<"loading" | "fading" | "done">("loading");
  const [hudRevealed, setHudRevealed] = useState<boolean>(false);
  const [hudIdle, setHudIdle] = useState<boolean>(false);
  const hudIdleRef = useRef(false);
  const [perfDisplay, setPerfDisplay] = useState<WalkPerfSnapshot>(INITIAL_PERF);
  const [lookCloser, setLookCloser] = useState<LookCloserArtworkContext | null>(null);
  const [inspectedPlacement, setInspectedPlacement] = useState<GlbModelPlacement | null>(null);
  const inspectOrbitRef = useRef<InspectOrbitState>({
    active: false,
    target: [0, 1.2, 0],
    yaw: 0,
    pitch: 0.16,
    distance: 2.6,
    minDist: 1.1,
    maxDist: 4.6,
  });
  const handleInspectPlacement = useCallback((placement: GlbModelPlacement) => {
    const ext = placement.model.colliderHalfExtents;
    const halfH = ext ? ext[1] * placement.scale : 1.0 * placement.scale;
    const tx = placement.position[0];
    const ty = placement.position[1] + halfH;
    const tz = placement.position[2];
    const camPos = walkStateRef.current.cameraPos;
    const dx = camPos.x - tx;
    const dz = camPos.z - tz;
    const rawDist = Math.hypot(dx, dz);
    const yaw = rawDist > 0.05 ? Math.atan2(dx, dz) : placement.rotationY;
    const distance = Math.max(1.8, Math.min(3.4, rawDist || 2.6));
    inspectOrbitRef.current = {
      active: true,
      target: [tx, ty, tz],
      yaw,
      pitch: 0.16,
      distance,
      minDist: 1.1,
      maxDist: 4.6,
    };
    setInspectedPlacement(placement);
  }, []);
  const handleCloseInspection = useCallback(() => {
    inspectOrbitRef.current.active = false;
    setInspectedPlacement(null);
  }, []);
  const [nearbyVideo, setNearbyVideo] = useState<{
    snapshot: VideoItemSnapshot;
    artwork: MuseumArtwork;
  } | null>(null);

  // Phase 6 Multiplayer, Voice & Selfie Together state (only active when walkSession.multiplayer exists)
  const [mpState, setMpState] = useState<MultiplayerClientState | null>(null);
  const [voiceState, setVoiceState] = useState<VoiceClientSnapshot>({
    status: "idle",
    muted: true,
    pttActive: false,
    localSpeaking: false,
    remoteSpeaking: false,
    canPlaybackAudio: true,
    roomName: null,
    localIdentity: null,
    remoteIdentities: [],
    localAudioPublished: false,
    remoteAudioSubscribedCount: 0,
    attachedAudioCount: 0,
  });
  const [selfieCapturing, setSelfieCapturing] = useState(false);
  const [selfiePreview, setSelfiePreview] = useState<{
    dataUrl: string;
    blob: Blob;
    withPartner: boolean;
  } | null>(null);
  const [selfieError, setSelfieError] = useState(false);
  const [savedKeepsakes, setSavedKeepsakes] = useState<SavedSelfieKeepsake[]>([]);
  const [heartNoncesById, setHeartNoncesById] = useState<Record<string, number>>({});
  // Phase 7 — Wall texts & live persistent Guestbook state
  const [guestbookEntries, setGuestbookEntries] = useState<GuestbookEntry[]>(
    () => walkSession?.guestbookEntries ?? [],
  );
  const [allowGuestbook, setAllowGuestbook] = useState<boolean>(
    () => walkSession?.allowGuestbook ?? true,
  );
  const [guestbookOpen, setGuestbookOpen] = useState(false);
  const [guestbookWallPage, setGuestbookWallPage] = useState(0);
  const [guestbookSubmitting, setGuestbookSubmitting] = useState(false);
  const [guestbookDeletingId, setGuestbookDeletingId] = useState<string | null>(null);
  const [guestbookError, setGuestbookError] = useState<string | null>(null);

  const wallTextDiagRef = useRef<WallTextDiagnosticsSnapshot | null>(null);
  const guestbookEntriesRef = useRef<GuestbookEntry[]>(guestbookEntries);
  const allowGuestbookRef = useRef<boolean>(allowGuestbook);
  const guestbookOpenRef = useRef<boolean>(guestbookOpen);
  const musicOpenRef = useRef<boolean>(musicOpen);
  guestbookEntriesRef.current = guestbookEntries;
  allowGuestbookRef.current = allowGuestbook;
  guestbookOpenRef.current = guestbookOpen;
  musicOpenRef.current = musicOpen;

  const mpClientRef = useRef<MuseumMultiplayerClient | null>(null);
  const voiceClientRef = useRef<MuseumVoiceClient | null>(null);
  const remoteRegistryRef = useRef<RemotePlayersRegistry>(new RemotePlayersRegistry());
  const remoteFrameSyncRef = useRef<Set<RemotePartnerFrameSyncFn>>(new Set());
  const forceLocalVisibleRef = useRef<boolean>(false);
  const sceneBridgeRef = useRef<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera?: THREE.Camera } | null>(null);
  const keepsakeStorageRef = useRef<CreatorStorageAdapter | null>(null);
  const mpStateRef = useRef<MultiplayerClientState | null>(null);
  const voiceStateRef = useRef<VoiceClientSnapshot>(voiceState);
  const savedKeepsakesCountRef = useRef<number>(0);

  mpStateRef.current = mpState;
  voiceStateRef.current = voiceState;
  savedKeepsakesCountRef.current = savedKeepsakes.length;

  const walkRootRef = useRef<HTMLDivElement>(null);
  const canvasSurfaceRef = useRef<HTMLDivElement>(null);
  const shadersCompiledRef = useRef<boolean>(false);
  const artworkBridgeRef = useRef<ArtworkSystemBridge | null>(null);
  const handleWallTextDiagnostics = useCallback((snap: WallTextDiagnosticsSnapshot) => {
    wallTextDiagRef.current = snap;
  }, []);
  const tapCandidateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    movedPx: number;
  } | null>(null);
  const lookCloserRef = useRef<LookCloserArtworkContext | null>(null);
  lookCloserRef.current = lookCloser;

  const occupiedSlotIds = useMemo(() => {
    const ids = new Set<string>();
    if (!walkSession) return ids;
    for (const art of walkSession.artworks ?? []) {
      ids.add(art.slotId);
    }
    for (const wt of walkSession.wallTexts ?? []) {
      ids.add(wt.slotId);
    }
    const cinemaSlot = walkSession.layout.slots.find((s) => s.special === "cinemaScreen");
    if (cinemaSlot) ids.add(cinemaSlot.id);
    const guestbookSlot = walkSession.layout.slots.find((s) => s.special === "guestbook");
    if (guestbookSlot) ids.add(guestbookSlot.id);
    return ids;
  }, [walkSession]);
  const inputRef = useRef<WalkInputController>(new WalkInputController());
  const controllerRef = useRef<WalkController>(
    new WalkController({
      x: activeSpawn.x,
      z: activeSpawn.z,
      yawRad: activeSpawn.yawRad,
      mode: captureParams ? "first" : loadPreferredCameraMode(),
    }),
  );
  const animatorRef = useRef<CharacterAnimator>(new CharacterAnimator());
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

  const perfRef = useRef<WalkPerfSnapshot>(INITIAL_PERF);
  const characterBaseRef = useRef(characterBase);
  const pointerLockedRef = useRef(pointerLocked);
  const canUsePointerLockRef = useRef(viewport.canUsePointerLock);
  const lastPointerTypeRef = useRef<string | null>(null);
  const debugModeRef = useRef(debugMode);
  const gateActiveRef = useRef(false);
  const walkSessionRef = useRef(walkSession);
  const activeCollidersRef = useRef(activeColliders);
  const themeStateRef = useRef(themeState);
  const themePropsRef = useRef(themePropsData);
  const themeAnchorRef = useRef(themeAnchorData);
  const interactedMoveRef = useRef(false);
  const interactedLookRef = useRef(false);

  const localEmoteRef = useRef<LocalEmotePlaybackState>({
    emoteId: null,
    startedAtMs: 0,
    standUpProgress: 0,
  });
  const lastLocalEmoteAtRef = useRef<number>(0);
  const holdPoseRef = useRef<HoldHandsPoseContext>({
    holding: false,
    partnerX: 0,
    partnerY: 0,
    partnerZ: 0,
  });
  const benchesRef = useRef<readonly BenchSeatSpec[]>([]);
  benchesRef.current = useMemo(() => {
    if (activeThemePack?.models?.length && themeAnchorData) {
      const seats: BenchSeatSpec[] = [];
      for (const p of themeAnchorData.placements) {
        if (/(bench|settee|banquette|chair|sofa|stool|cushion)/i.test(p.model.id)) {
          seats.push({ x: p.position[0], z: p.position[2], rotY: p.rotationY });
        }
      }
      return seats;
    }
    return themePropsData?.benches ?? [];
  }, [activeThemePack, themeAnchorData, themePropsData]);
  const holdStatusRef = useRef<MuseumRtHoldState["status"]>("idle");
  holdStatusRef.current = mpState?.holdState?.status ?? "idle";
  const layoutWallsRef = useRef(walkSession?.layout.walls ?? []);
  layoutWallsRef.current = walkSession?.layout.walls ?? [];
  const layoutDoorsRef = useRef(walkSession?.layout.doors ?? []);
  layoutDoorsRef.current = walkSession?.layout.doors ?? [];
  const menuLongPressTimerRef = useRef<number | null>(null);
  const menuLongPressTriggeredRef = useRef<boolean>(false);

  const localAvatarRef = useRef<ResolvedAvatarAppearance>(localAvatar);
  localAvatarRef.current = localAvatar;
  characterBaseRef.current = characterBase;
  pointerLockedRef.current = pointerLocked;
  canUsePointerLockRef.current = viewport.canUsePointerLock;
  debugModeRef.current = debugMode;
  gateActiveRef.current = false;
  walkSessionRef.current = walkSession;
  activeCollidersRef.current = activeColliders;
  themeStateRef.current = themeState;
  themePropsRef.current = themePropsData;
  themeAnchorRef.current = themeAnchorData;
  hudIdleRef.current = hudIdle;

  // Stable identity key so non-structural wrapper refreshes NEVER teleport the walking player back to spawn
  const walkSessionResetKey = walkSession
    ? `${walkSession.museumId ?? "local"}:${walkSession.layout.generation.seed}:${activeSpawn.x}:${activeSpawn.z}:${activeSpawn.yawRad}`
    : `test-room:${activeSpawn.x}:${activeSpawn.z}:${activeSpawn.yawRad}`;

  // Cleanly reset controller, animation, camera mode, Look Closer, and input ONLY when entering a different museum/session.
  useEffect(() => {
    const sess = walkSessionRef.current;
    const preferredMode: CameraMode = captureParams ? "first" : loadPreferredCameraMode();
    inputRef.current.clearAll();
    animatorRef.current = new CharacterAnimator();
    const snap = controllerRef.current.resetPose({
      x: activeSpawn.x,
      z: activeSpawn.z,
      yawRad: activeSpawn.yawRad,
      mode: preferredMode,
    });
    walkStateRef.current = snap;
    setCameraMode(preferredMode);
    if (sess?.initialAvatar) {
      setLocalAvatar(resolveAvatarAppearance(sess.initialAvatar, sess.initialAvatar.base));
    } else if (sess?.initialCharacter) {
      setLocalAvatar(resolveAvatarAppearance({ base: sess.initialCharacter }, sess.initialCharacter));
    }
    setCharacterModalOpen(false);
    setLookCloser(null);
    inspectOrbitRef.current.active = false;
    setInspectedPlacement(null);
    setNearbyVideo(null);
    setGuestbookEntries(sess?.guestbookEntries ?? []);
    setAllowGuestbook(sess?.allowGuestbook ?? true);
    setGuestbookOpen(false);
    setGuestbookWallPage(0);
    setGuestbookError(null);
  }, [walkSessionResetKey, activeSpawn.x, activeSpawn.z, activeSpawn.yawRad, captureParams]);

  // Keep debug flag synchronized if user edits hash (?debug=1)
  useEffect(() => {
    const syncDebug = () => {
      const enabled = isDebugModeEnabled(window.location.search, window.location.hash);
      setDebugMode(enabled);
      if (enabled) setDebugOpen(true);
    };
    syncDebug();
    window.addEventListener("hashchange", syncDebug);
    return () => window.removeEventListener("hashchange", syncDebug);
  }, []);

  // Lock page scrolling during immersive walk and restore exact original styles on exit
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overscrollBehavior = "none";

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  // Apply responsive third-person framing whenever viewport dimensions change
  const framing = useMemo(
    () => getResponsiveCameraFraming(viewport.width, viewport.height),
    [viewport.width, viewport.height],
  );
  const effectiveFov = captureParams ? 60 : framing.fov;
  const captureEyeHeightM = captureParams ? 1.55 : null;

  useEffect(() => {
    controllerRef.current.setThirdPersonFraming({
      distance: framing.thirdPersonDist,
      pivotY: framing.thirdPersonPivotY,
      lookOffsetY: framing.thirdPersonLookOffsetY,
    });
  }, [framing]);

  const dismissWalkHint = useCallback((id?: GuestHintId) => {
    const targetId = id ?? activeWalkHint;
    if (targetId) {
      setGuideState(markHintSeen("guest", targetId));
    }
    setActiveWalkHint(null);
  }, [activeWalkHint]);

  useEffect(() => {
    const unsub = subscribeGuideState(() => setGuideState(loadGuideState()));
    return () => {
      unsub();
      disposeFeedbackAudio();
    };
  }, []);

  // Phase 11 — Instrumented staged loading gate (180ms anti-flash, real counts, 10s slow retry, 16s escape hatch)
  const handleFirstFrame = useCallback(() => {
    firstFrameReadyRef.current = true;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (loadingMetricsRef.current.first3dFrameMs === null) {
      loadingMetricsRef.current.first3dFrameMs = Math.round(now - loadingMountTsRef.current);
    }
    if (!walkSessionRef.current || hideHudForCapture) {
      setLoadingPhase((prev) => (prev === "loading" ? "fading" : prev));
    }
  }, [hideHudForCapture]);

  useEffect(() => {
    // Restore saved player pose if we reloaded after a WebGL context loss
    try {
      const raw = window.sessionStorage.getItem("om_walk_pose_recovery_v1");
      if (raw) {
        window.sessionStorage.removeItem("om_walk_pose_recovery_v1");
        const pose = JSON.parse(raw) as { x?: number; z?: number; yawRad?: number; pitchRad?: number };
        if (typeof pose.x === "number" && typeof pose.z === "number") {
          walkStateRef.current = controllerRef.current.resetPose({
            x: pose.x,
            z: pose.z,
            yawRad: typeof pose.yawRad === "number" ? pose.yawRad : walkStateRef.current.cameraYawRad,
            pitchRad: typeof pose.pitchRad === "number" ? pose.pitchRad : walkStateRef.current.cameraPitchRad,
            mode: walkStateRef.current.cameraMode,
          });
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (loadingPhase !== "loading") return;
    const tick = () => {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const elapsedMs = Math.max(0, now - loadingMountTsRef.current);
      const sess = walkSessionRef.current;
      const tState = themeStateRef.current;
      const themeReady = !sess || tState.status === "ready";
      const glbDiag = sess ? getThemeGlbDiagnostics(tState.pack.themeId) : null;
      const artDiag = artworkBridgeRef.current?.getDiagnostics()?.streaming ?? null;
      const artTotal = sess?.artworks?.length ?? 0;
      const artReady = artDiag
        ? artDiag.thumbCount + artDiag.wallCount + artDiag.full1kCount
        : 0;
      const artInFlight = artDiag ? artDiag.inFlightDownloads + artDiag.inFlightDecodes : 0;
      const themeHasGlbPack = Boolean(sess && (tState.pack.models?.length ?? 0) > 0);

      // Prioritize entrance-room visible objects before entry; background rooms continue streaming smoothly
      const initialIds =
        glbDiag && glbDiag.initialRoomExpectedIds.length > 0
          ? glbDiag.initialRoomExpectedIds
          : glbDiag?.expectedIds ?? [];
      const loadedSet = new Set(glbDiag?.loadedIds ?? []);
      const failedSet = new Set(glbDiag?.failedIds ?? []);
      let initialLoaded = 0;
      let initialFailed = 0;
      for (const id of initialIds) {
        if (loadedSet.has(id)) initialLoaded += 1;
        else if (failedSet.has(id)) initialFailed += 1;
      }

      // If this theme ships GLBs, wait for ThemeGlbLayer to register expectedIds instead of treating 0 as ready
      const effectiveGlbExpected =
        initialIds.length > 0 ? initialIds.length : themeHasGlbPack ? 1 : 0;
      const effectiveGlbLoaded = initialIds.length > 0 ? initialLoaded : 0;
      const effectiveGlbFailed = initialIds.length > 0 ? initialFailed : 0;

      const m = loadingMetricsRef.current;
      if (themeReady && m.themeReadyMs === null) m.themeReadyMs = Math.round(elapsedMs);
      if (glbDiag) {
        m.failedAssetCount = glbDiag.failedIds.length + (artDiag?.failedLoads ?? 0);
        m.duplicateRequests = glbDiag.duplicateRequests;
        m.peakConcurrency = Math.max(m.peakConcurrency, glbDiag.peakConcurrency);
        if (
          initialIds.length > 0 &&
          initialLoaded + initialFailed >= initialIds.length &&
          m.roomReadyMs === null
        ) {
          m.roomReadyMs = Math.round(elapsedMs);
        }
      } else if (!themeHasGlbPack && themeReady && firstFrameReadyRef.current && m.roomReadyMs === null) {
        m.roomReadyMs = Math.round(elapsedMs);
      }
      if ((artTotal === 0 || artReady > 0) && m.visibleArtworkReadyMs === null) {
        m.visibleArtworkReadyMs = Math.round(elapsedMs);
      }

      const nextView = computeGalleryLoadingState({
        hasSession: Boolean(sess),
        elapsedMs,
        first3dFrameReady: firstFrameReadyRef.current,
        themeReady,
        glbExpected: effectiveGlbExpected,
        glbLoaded: effectiveGlbLoaded,
        glbFailed: effectiveGlbFailed,
        glbProgressUnits: glbDiag?.initialRoomProgress,
        artTotal,
        artReady,
        artInFlight,
        previousPercent: highWaterPercentRef.current,
      });
      if (nextView.percent > highWaterPercentRef.current) {
        highWaterPercentRef.current = nextView.percent;
      }
      setLoadingView(nextView);

      if (nextView.isReadyToEnter || hideHudForCapture) {
        // Pre-compile every scene shader (rooms, GLBs, artwork planes, 200ms fade overlays)
        // BEFORE dismissing the loading screen so walking never triggers a 100-210 ms GetProgramiv stall.
        if (!shadersCompiledRef.current && sceneBridgeRef.current?.camera) {
          shadersCompiledRef.current = true;
          const { gl: renderer, scene: threeScene, camera: threeCam } = sceneBridgeRef.current;
          try {
            const tempVisible: THREE.Object3D[] = [];
            threeScene.traverse((obj) => {
              if (
                !obj.visible &&
                (obj.name === "photo_fade_overlay_0" || Boolean(obj.userData?.artworkId))
              ) {
                obj.visible = true;
                tempVisible.push(obj);
              }
            });
            renderer.compile(threeScene, threeCam);
            for (let i = 0; i < tempVisible.length; i += 1) {
              tempVisible[i]!.visible = false;
            }
          } catch {
            // Ignore WebGL compile errors during context loss
          }
        }
        if (m.roomReadyMs === null) {
          m.roomReadyMs = Math.round(elapsedMs);
        }
        if (m.movementReadyMs === null) m.movementReadyMs = Math.round(elapsedMs);
        if (
          m.allAssetsMs === null &&
          artInFlight === 0 &&
          (!glbDiag || glbDiag.inFlightCount === 0)
        ) {
          m.allAssetsMs = Math.round(elapsedMs);
        }
        setLoadingPhase((prev) => (prev === "loading" ? "fading" : prev));
      }
    };
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [loadingPhase, hideHudForCapture, reloadNonce]);

  const handleLoadingRetry = useCallback(() => {
    loadingMountTsRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    highWaterPercentRef.current = 0;
    firstFrameReadyRef.current = false;
    shadersCompiledRef.current = false;
    setContextLost(false);
    setContextLostSlow(false);
    setContextLostFailed(false);
    setLoadingPhase("loading");
    setCanvasResetNonce((n) => n + 1);
    setReloadNonce((n) => n + 1);
  }, []);

  const handleContextLostEvent = useCallback(() => {
    const snap = walkStateRef.current;
    const saved = {
      x: snap.playerPos.x,
      z: snap.playerPos.z,
      yawRad: snap.cameraYawRad,
      pitchRad: snap.cameraPitchRad,
    };
    savedContextPoseRef.current = saved;
    try {
      window.sessionStorage.setItem("om_walk_pose_recovery_v1", JSON.stringify(saved));
    } catch {
      // Ignore storage errors
    }
    inputRef.current.clearAll();
    loadingMountTsRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    highWaterPercentRef.current = 0;
    setContextLost(true);
  }, []);

  const handleContextRestoredEvent = useCallback(() => {
    setContextLost(false);
    setContextLostSlow(false);
    setContextLostFailed(false);
    const saved = savedContextPoseRef.current;
    if (saved) {
      walkStateRef.current = controllerRef.current.resetPose({
        x: saved.x,
        z: saved.z,
        yawRad: saved.yawRad,
        pitchRad: saved.pitchRad,
        mode: walkStateRef.current.cameraMode,
      });
    }
    loadingMountTsRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    highWaterPercentRef.current = 0;
    firstFrameReadyRef.current = false;
    shadersCompiledRef.current = false;
    setLoadingPhase("loading");
  }, []);

  useEffect(() => {
    if (loadingPhase !== "fading") return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doneTimer = window.setTimeout(
      () => setLoadingPhase("done"),
      reduced ? 0 : LOADING_CROSSFADE_MS,
    );
    return () => window.clearTimeout(doneTimer);
  }, [loadingPhase]);

  useEffect(() => {
    if (loadingPhase !== "done") return;
    const reduced =
      isLowEnd ||
      (typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    // 400ms loading fade + 200ms calm pause = 600ms after first frame before HUD fades in over 240ms (R-088)
    const hudTimer = window.setTimeout(() => setHudRevealed(true), reduced ? 0 : 200);
    return () => window.clearTimeout(hudTimer);
  }, [loadingPhase, isLowEnd]);

  // Pause 3D render loop & suspend WebAudio when tab is hidden (Section 2A.4, Section 4)
  useEffect(() => {
    const onVis = () => {
      const hidden = document.hidden;
      setTabHidden(hidden);
      audioRef.current.setTabHidden(hidden);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Crossfade (1.5s) theme declarative audio soundscape whenever active theme changes
  useEffect(() => {
    if (!activeThemePack) return;
    audioRef.current.setThemeRecipe(activeThemePack.themeId, activeThemePack.audio?.recipe);
  }, [activeThemePack]);

  // Duck theme audio to 30% while voice chat is active (Section 4)
  useEffect(() => {
    const voiceActive =
      voiceState.status === "connected" && (!voiceState.muted || voiceState.remoteSpeaking);
    audioRef.current.setVoiceDucking(voiceActive);
  }, [voiceState.status, voiceState.muted, voiceState.remoteSpeaking]);

  // Shared Music in the Museum (Player Mode)
  const viewerApiBaseUrl = useMemo(() => getApiBaseUrl(), []);
  const isMusicOwner =
    walkSession?.viewerAccessRole === "owner" || walkSession?.viewerAccessRole === "preview";
  const handleMusicAudiblePlayingChange = useCallback((playing: boolean) => {
    // Pause theme ambient sound while shared music plays, keeping footsteps working
    audioRef.current.setAmbientPaused(playing);
  }, []);

  const viewerMusic = useViewerMusic({
    locale,
    apiBaseUrl: viewerApiBaseUrl,
    museumId: walkSession?.museumId,
    shareToken: walkSession?.shareToken,
    isOwner: isMusicOwner,
    initialLibrary: walkSession?.music ?? null,
    draftMusic: walkSession?.draftMusic ?? null,
    mpClientRef,
    mpConnected: mpState?.status === "connected",
    panelOpen: musicOpen,
    onAudiblePlayingChange: handleMusicAudiblePlayingChange,
  });

  const viewerMusicRef = useRef(viewerMusic);
  viewerMusicRef.current = viewerMusic;

  // Voice chat ducking (30% while anyone speaks, restore 1s after) + one-time headphones notice
  useEffect(() => {
    const connected = voiceState.status === "connected";
    const anyoneSpeaking = connected && Boolean(voiceState.localSpeaking || voiceState.remoteSpeaking);
    viewerMusic.setVoiceChatState(connected, anyoneSpeaking);
  }, [voiceState.status, voiceState.localSpeaking, voiceState.remoteSpeaking, viewerMusic]);

  // Only unmuted playing museum videos and playing voice notes pause shared music (never muted wall videos)
  useEffect(() => {
    viewerMusic.setMediaInterruption("video", wallVideoUnmutedPlaying || modalVideoUnmutedPlaying);
  }, [wallVideoUnmutedPlaying, modalVideoUnmutedPlaying, viewerMusic]);

  useEffect(() => {
    viewerMusic.setMediaInterruption("voiceNote", voiceNotePlaying);
  }, [voiceNotePlaying, viewerMusic]);

  // Clear movement/look inputs cleanly whenever the music panel opens
  useEffect(() => {
    if (musicOpen) {
      inputRef.current.clearAll();
      if (typeof document !== "undefined" && document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
  }, [musicOpen]);

  // HUD Auto-Hide after 4s idle while walking; paused when any overlay/sheet/modal is open (R-164, R-242)
  const overlayBlocksAutoHide =
    menuOpen ||
    musicOpen ||
    shareDialogOpen ||
    walkGuideOpen ||
    reactionsOpen ||
    chatOpen ||
    guestbookOpen ||
    characterModalOpen ||
    Boolean(lookCloser) ||
    Boolean(inspectedPlacement) ||
    Boolean(selfiePreview) ||
    keepsakesOpen;

  const holdBlocksHint =
    mpState?.holdState.status === "incoming" || mpState?.holdState.status === "requesting";

  // Phase 10 Section 2.4: Trigger-driven Guest walk hints (max 1 per 20 s; zero render-loop cost)
  useEffect(() => {
    if (!hudRevealed || hideHudForCapture || debugMode) return;
    const maybeTrigger = (id: GuestHintId) => {
      if (activeWalkHint !== null) return false;
      if (overlayBlocksAutoHide || holdBlocksHint || Boolean(nearbyVideo)) return false;
      const latest = loadGuideState();
      if (!shouldShowHint(latest, "guest", id)) return false;
      const now = Date.now();
      if (lastWalkHintShownAtRef.current > 0 && now - lastWalkHintShownAtRef.current < 20_000) {
        return false;
      }
      lastWalkHintShownAtRef.current = now;
      setActiveWalkHint(id);
      return true;
    };

    if (maybeTrigger("first_frame")) return;

    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const pos = walkStateRef.current.playerPos;
      if (lastWalkPosRef.current) {
        const moved = Math.hypot(pos.x - lastWalkPosRef.current.x, pos.z - lastWalkPosRef.current.z);
        if (moved > 0.15) {
          cumulativeWalkSecRef.current += 1;
        }
      }
      lastWalkPosRef.current = { x: pos.x, z: pos.z };

      const curMp = mpStateRef.current;
      const curVoice = voiceStateRef.current;
      const partner = curMp?.partner ?? null;

      if (partner && (partner.voiceSpeaking || curVoice.remoteSpeaking)) {
        if (maybeTrigger("partner_speaks")) return;
      }
      if (partner) {
        const pPose = partner.participantId
          ? remoteRegistryRef.current.get(partner.participantId)?.getState()
          : undefined;
        const px = pPose ? pPose.x : partner.x;
        const pz = pPose ? pPose.z : partner.z;
        if (Math.hypot(pos.x - px, pos.z - pz) <= 1.6) {
          if (maybeTrigger("partner_close")) return;
        }
        if (maybeTrigger("partner_joins")) return;
      }
      const sess = walkSessionRef.current;
      if (sess?.artworks && sess.artworks.length > 0) {
        const slotMap = new Map(sess.layout.slots.map((s) => [s.id, s]));
        for (const art of sess.artworks) {
          const sl = slotMap.get(art.slotId);
          if (!sl) continue;
          if (Math.hypot(pos.x - sl.position[0], pos.z - sl.position[2]) <= 2.4) {
            if (maybeTrigger("near_artwork")) return;
            break;
          }
        }
      }
      if (cumulativeWalkSecRef.current >= 5) {
        if (maybeTrigger("walked_5s")) return;
      }
      maybeTrigger("first_frame");
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    hudRevealed,
    hideHudForCapture,
    debugMode,
    activeWalkHint,
    overlayBlocksAutoHide,
    holdBlocksHint,
    nearbyVideo,
    guideState,
  ]);

  useEffect(() => {
    if (!hudRevealed || overlayBlocksAutoHide) {
      setHudIdle(false);
      return;
    }
    let idleTimer = window.setTimeout(() => setHudIdle(true), 4000);
    const wakeHud = () => {
      if (hudIdleRef.current) setHudIdle(false);
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setHudIdle(true), 4000);
    };
    window.addEventListener("pointerdown", wakeHud, { passive: true });
    window.addEventListener("pointermove", wakeHud, { passive: true });
    window.addEventListener("keydown", wakeHud, { passive: true });
    window.addEventListener("touchstart", wakeHud, { passive: true });
    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener("pointerdown", wakeHud);
      window.removeEventListener("pointermove", wakeHud);
      window.removeEventListener("keydown", wakeHud);
      window.removeEventListener("touchstart", wakeHud);
    };
  }, [hudRevealed, overlayBlocksAutoHide]);

  const markInteracted = useCallback((kind: "move" | "look") => {
    if (kind === "move") interactedMoveRef.current = true;
    else interactedLookRef.current = true;
    if (interactedMoveRef.current && interactedLookRef.current && activeWalkHint === "first_frame") {
      dismissWalkHint("first_frame");
    }
  }, [activeWalkHint, dismissWalkHint]);

  const ensureAudioUnlocked = useCallback(() => {
    audioRef.current.unlock();
  }, []);

  // Phase 6 Multiplayer + Voice lifecycle (strictly bound to walkSession.multiplayer)
  const mpConfig = walkSession?.multiplayer ?? null;
  useEffect(() => {
    const remoteRegistry = remoteRegistryRef.current;
    if (!mpConfig) {
      mpClientRef.current?.dispose();
      mpClientRef.current = null;
      voiceClientRef.current?.dispose();
      voiceClientRef.current = null;
      remoteRegistry.clear();
      setMpState(null);
      return;
    }

    const storage = keepsakeStorageRef.current ?? getCreatorStorage();
    keepsakeStorageRef.current = storage;
    void listLocalSelfieKeepsakes(storage).then((list) => setSavedKeepsakes(list)).catch(() => {});

    const voiceClient = new MuseumVoiceClient((snap) => {
      setVoiceState(snap);
      mpClientRef.current?.sendVoiceState(
        snap.status === "connected",
        snap.muted,
        snap.localSpeaking,
      );
    });
    voiceClientRef.current = voiceClient;

    // Throttle non-urgent presence UI state updates to <= 4/sec (Section 2A.6, R-063)
    let lastMpCommit = 0;
    let pendingMpTimer: number | null = null;
    let pendingMpNext: MultiplayerClientState | null = null;
    let prevUrgentKey = "";

    const commitMpState = (next: MultiplayerClientState) => {
      lastMpCommit = performance.now();
      pendingMpNext = null;
      setMpState(next);
    };

    const client = new MuseumMultiplayerClient(mpConfig, {
      onStateChange: (next) => {
        const urgentKey = `${next.status}|${next.chatMessages.length}|${next.followState.status}|${next.holdState.status}|${next.holdEventNonce}|${next.pointedArtwork?.artworkId ?? ""}|${next.lastEmote?.nonce ?? 0}|${next.lastHeart?.nonce ?? 0}`;
        const now = performance.now();
        if (urgentKey !== prevUrgentKey || now - lastMpCommit >= 250) {
          prevUrgentKey = urgentKey;
          if (pendingMpTimer !== null) {
            window.clearTimeout(pendingMpTimer);
            pendingMpTimer = null;
          }
          commitMpState(next);
        } else {
          pendingMpNext = next;
          if (pendingMpTimer === null) {
            pendingMpTimer = window.setTimeout(() => {
              pendingMpTimer = null;
              if (pendingMpNext) commitMpState(pendingMpNext);
            }, 250 - (now - lastMpCommit));
          }
        }
        if (next.lastHeart) {
          const senderKey = next.lastHeart.senderParticipantId ?? next.lastHeart.senderRole;
          if (senderKey !== next.selfParticipantId) {
            const nonce = next.lastHeart.nonce;
            setHeartNoncesById((prev) =>
              prev[senderKey] === nonce ? prev : { ...prev, [senderKey]: nonce },
            );
          }
        }
        // Immediately disconnect voice if sharing was revoked or museum deleted
        if (next.status === "revoked" || next.status === "deleted") {
          void voiceClient.disconnect();
        }
      },
      onRemotePoseUpdate: (remotePlayer) => {
        // Hot path: feeds directly into 3D interpolator ref with monotonic arrival clock & ZERO React re-renders
        remoteRegistry.applyPose(remotePlayer, performance.now());
      },
      onRemoteRosterSync: (remotePlayers) => {
        remoteRegistry.syncRoster(remotePlayers, performance.now());
      },
      onRestoredPose: () => {
        // Section 3 & 4: Reconnect WITHOUT teleporting the local player backwards!
        // Keep the player's current local pose and immediately push it to the server.
        const snap = walkStateRef.current;
        client.forceSendPose({
          x: snap.playerPos.x,
          y: snap.playerPos.y,
          z: snap.playerPos.z,
          rotY: (snap.characterRotYRad * 180) / Math.PI,
          vx: snap.playerVel.x,
          vz: snap.playerVel.z,
          animState: animPoseRef.current.state,
          cameraMode: snap.cameraMode,
        });
      },
      onGuestbookAdded: (entry) => {
        setGuestbookEntries((prev) => {
          if (prev.some((e) => e.id === entry.id)) return prev;
          return [...prev, entry];
        });
      },
      onGuestbookDeleted: (entryId) => {
        setGuestbookEntries((prev) => prev.filter((e) => e.id !== entryId));
      },
      onRoomSynced: (reconnected) => {
        if (!reconnected) return;
        void viewerMusicRef.current.refreshLibrary();
        const refresh = walkSessionRef.current?.guestbookActions?.refreshEntries;
        if (!refresh) return;
        void refresh().then((res) => {
          if (res.ok) {
            setGuestbookEntries(res.guestbookEntries);
            setAllowGuestbook(res.allowGuestbook);
          }
        });
      },
      onMusicState: (musicState) => {
        viewerMusicRef.current.handleRemoteMusicState(musicState);
      },
      onMusicLibraryChanged: () => {
        viewerMusicRef.current.handleRemoteMusicLibraryChanged();
      },
    });
    mpClientRef.current = client;
    setMpState(client.getState());
    client.connect();

    const onPageHide = () => {
      client.disconnect("client_leave");
      void voiceClient.disconnect();
    };
    window.addEventListener("pagehide", onPageHide);

    return () => {
      if (pendingMpTimer !== null) window.clearTimeout(pendingMpTimer);
      window.removeEventListener("pagehide", onPageHide);
      client.dispose();
      mpClientRef.current = null;
      voiceClient.dispose();
      voiceClientRef.current = null;
      remoteRegistry.clear();
      setMpState(null);
    };
  }, [mpConfig]);

  const handleToggleCamera = useCallback(() => {
    ensureAudioUnlocked();
    const next = controllerRef.current.toggleCameraMode();
    setCameraMode(next);
    savePreferredCameraMode(next);
    mpClientRef.current?.sendProfile({ cameraMode: next });
  }, [ensureAudioUnlocked]);

  const computeHoldHandsContext = useCallback((): {
    disabledReason: HoldHandsDisableReason;
    losClear: boolean;
  } => {
    const liveMp = mpClientRef.current?.getLiveState() ?? mpStateRef.current;
    const partnerSnap = remoteRegistryRef.current.getPrimaryState();
    const partner = partnerSnap && partnerSnap.visible ? partnerSnap : liveMp?.partner;
    if (!liveMp || liveMp.status !== "connected" || !partner) {
      return { disabledReason: "no_partner", losClear: false };
    }
    const localPos = walkStateRef.current.playerPos;
    const dist = Math.hypot(localPos.x - partner.x, localPos.z - partner.z);
    if (dist > HOLD_HANDS_REQUEST_MAX_DIST_M) {
      return { disabledReason: "move_closer", losClear: true };
    }
    const losClear = hasClearLineOfSight(
      localPos.x,
      localPos.z,
      partner.x,
      partner.z,
      layoutWallsRef.current,
      layoutDoorsRef.current,
    );
    if (!losClear) {
      return { disabledReason: "wall_blocked", losClear: false };
    }
    return { disabledReason: null, losClear: true };
  }, []);

  const handleOpenReactions = useCallback(() => {
    inputRef.current.clearAll();
    if (document.pointerLockElement) document.exitPointerLock?.();
    setHoldDisabledReason(computeHoldHandsContext().disabledReason);
    setReactionsOpen(true);
  }, [computeHoldHandsContext]);

  // Refresh Hold hands eligibility every 250 ms while ReactionsSheet is open
  useEffect(() => {
    if (!reactionsOpen) return;
    const sync = () => setHoldDisabledReason(computeHoldHandsContext().disabledReason);
    sync();
    const id = window.setInterval(sync, 250);
    return () => window.clearInterval(id);
  }, [reactionsOpen, computeHoldHandsContext]);

  const handleTriggerLocalEmote = useCallback(
    (emoteId: MuseumEmoteId) => {
      ensureAudioUnlocked();
      const now = Date.now();
      // Toggle sit off gracefully via 350 ms stand-up if already sitting
      if (emoteId === "sit" && localEmoteRef.current.emoteId === "sit") {
        if (localEmoteRef.current.standUpProgress === 0) {
          localEmoteRef.current.standUpProgress = 0.01;
        }
        return;
      }
      if (now - lastLocalEmoteAtRef.current < MUSEUM_RT_EMOTE_COOLDOWN_MS) {
        return;
      }
      lastLocalEmoteAtRef.current = now;
      localEmoteRef.current = {
        emoteId,
        startedAtMs: now,
        standUpProgress: 0,
      };
      setActiveLocalEmote(emoteId);
      mpClientRef.current?.sendEmote(emoteId);
    },
    [ensureAudioUnlocked],
  );

  const handleTriggerHoldHands = useCallback(() => {
    ensureAudioUnlocked();
    const client = mpClientRef.current;
    if (!client) return;
    const hs = client.getLiveState().holdState;
    if (hs.status === "holding") {
      client.endHoldHands("user");
      return;
    }
    if (hs.status === "requesting") {
      client.cancelHoldHands();
      return;
    }
    if (hs.status === "incoming" && hs.requestId) {
      const ctx = computeHoldHandsContext();
      client.respondHoldHands(hs.requestId, true, ctx.losClear);
      return;
    }
    const ctx = computeHoldHandsContext();
    if (ctx.disabledReason === null) {
      client.requestHoldHands(ctx.losClear);
    }
  }, [computeHoldHandsContext, ensureAudioUnlocked]);

  const handleRespondHoldHands = useCallback(
    (requestId: string, accept: boolean) => {
      ensureAudioUnlocked();
      const ctx = computeHoldHandsContext();
      mpClientRef.current?.respondHoldHands(requestId, accept, ctx.losClear);
    },
    [computeHoldHandsContext, ensureAudioUnlocked],
  );

  const handleEmoteAutoEnded = useCallback(() => {
    setActiveLocalEmote(null);
  }, []);

  const handleHoldWallBlocked = useCallback(() => {
    mpClientRef.current?.endHoldHands("wall_blocked");
  }, []);

  const handleToggleCharacter = useCallback(() => {
    ensureAudioUnlocked();
    const nextBase: CharacterBase = localAvatarRef.current.base === "female" ? "male" : "female";
    const updated = switchAvatarBase(localAvatarRef.current, nextBase);
    setLocalAvatar(updated);
    walkSessionRef.current?.onSaveLocalAvatar?.(updated);
    mpClientRef.current?.sendProfile({
      characterBase: nextBase,
      ...(updated.displayName ? { displayName: updated.displayName } : {}),
      avatar: updated,
    });
  }, [ensureAudioUnlocked]);

  const handleLookTowardWorldPoint = useCallback((tx: number, tz: number) => {
    const snap = walkStateRef.current;
    const dx = tx - snap.playerPos.x;
    const dz = tz - snap.playerPos.z;
    if (Math.hypot(dx, dz) < 0.05) return;
    // WalkController camera forward is (-sin(yaw), 0, -cos(yaw))
    const yawRad = Math.atan2(-dx, -dz);
    const updated = controllerRef.current.resetPose({
      x: snap.playerPos.x,
      z: snap.playerPos.z,
      yawRad,
      mode: snap.cameraMode,
    });
    walkStateRef.current = updated;
  }, []);

  const handleFaceLeader = useCallback(() => {
    const leaderId = mpStateRef.current?.followState.leaderParticipantId;
    const leader =
      (leaderId ? remoteRegistryRef.current.get(leaderId)?.getState() : null) ??
      remoteRegistryRef.current.getPrimaryState();
    if (!leader || !leader.visible) return;
    handleLookTowardWorldPoint(leader.x, leader.z);
  }, [handleLookTowardWorldPoint]);

  const handleLookAtPointedArtwork = useCallback(
    (artworkId: string) => {
      const sess = walkSessionRef.current;
      if (!sess) return;
      const art = (sess.artworks ?? []).find((a) => a.id === artworkId);
      if (!art) return;
      const slot = sess.layout.slots.find((s) => s.id === art.slotId);
      if (!slot) return;
      handleLookTowardWorldPoint(slot.position[0], slot.position[2]);
    },
    [handleLookTowardWorldPoint],
  );

  const handleCaptureSelfie = useCallback(async () => {
    const bridge = sceneBridgeRef.current;
    if (!bridge || selfieCapturing) return;
    setSelfieCapturing(true);
    setSelfieError(false);
    try {
      const localSnap = walkStateRef.current;
      const partner = remoteRegistryRef.current.getPrimaryState();
      const captured = await captureTogetherSelfie({
        gl: bridge.gl,
        scene: bridge.scene,
        localPos: {
          x: localSnap.playerPos.x,
          y: localSnap.playerPos.y,
          z: localSnap.playerPos.z,
          rotYRad: localSnap.characterRotYRad,
        },
        partnerPos: partner && partner.visible
          ? {
              x: partner.x,
              y: partner.y,
              z: partner.z,
              rotYRad: (partner.rotYDeg * Math.PI) / 180,
            }
          : null,
        setForceLocalVisible: (force) => {
          forceLocalVisibleRef.current = force;
        },
        museumTitle: walkSessionRef.current?.museumTitle,
      });

      setSelfiePreview({
        dataUrl: captured.dataUrl,
        blob: captured.blob,
        withPartner: captured.withPartner,
      });

      const storage = keepsakeStorageRef.current ?? getCreatorStorage();
      keepsakeStorageRef.current = storage;
      await saveSelfieKeepsakeLocally(
        storage,
        captured,
        walkSessionRef.current?.museumTitle ?? "Our Museum",
      );
      const updated = await listLocalSelfieKeepsakes(storage);
      setSavedKeepsakes(updated);
    } catch {
      setSelfieError(true);
    } finally {
      setSelfieCapturing(false);
    }
  }, [selfieCapturing]);

  const handleOpenSavedKeepsake = useCallback(async (mediaId: string) => {
    const storage = keepsakeStorageRef.current ?? getCreatorStorage();
    keepsakeStorageRef.current = storage;
    const blob = await loadSelfieKeepsakeBlob(storage, mediaId);
    if (!blob) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Read error"));
      reader.readAsDataURL(blob);
    });
    setSelfieError(false);
    setSelfiePreview({ dataUrl, blob, withPartner: true });
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleJoystickUserGesture = useCallback(() => {
    ensureAudioUnlocked();
    markInteracted("move");
  }, [ensureAudioUnlocked, markInteracted]);

  const handleJoystickTapArtwork = useCallback((cx: number, cy: number) => {
    if (!lookCloserRef.current && artworkBridgeRef.current) {
      artworkBridgeRef.current.pickArtworkAtClientPoint(cx, cy);
    }
  }, []);

  const handleExit = useCallback(() => {
    inputRef.current.clearAll();
    setLookCloser(null);
    setNearbyVideo(null);
    const surface = canvasSurfaceRef.current;
    if (surface && document.pointerLockElement === surface) {
      document.exitPointerLock?.();
    }
    exitWalk();
  }, [exitWalk]);

  const handleSelectCameraMode = useCallback(
    (next: CameraMode) => {
      if (next === cameraMode) return;
      ensureAudioUnlocked();
      controllerRef.current.setCameraMode(next);
      setCameraMode(next);
      savePreferredCameraMode(next);
      mpClientRef.current?.sendProfile({ cameraMode: next });
    },
    [cameraMode, ensureAudioUnlocked],
  );

  const handleSelectCharacter = useCallback(
    (next: CharacterBase) => {
      if (next === characterBase) return;
      ensureAudioUnlocked();
      const updated = switchAvatarBase(localAvatarRef.current, next);
      setLocalAvatar(updated);
      walkSessionRef.current?.onSaveLocalAvatar?.(updated);
      mpClientRef.current?.sendProfile({
        characterBase: next,
        ...(updated.displayName ? { displayName: updated.displayName } : {}),
        avatar: updated,
      });
    },
    [characterBase, ensureAudioUnlocked],
  );

  const handleSaveCustomAvatar = useCallback(
    (next: ResolvedAvatarAppearance) => {
      ensureAudioUnlocked();
      setLocalAvatar(next);
      setCharacterModalOpen(false);
      walkSessionRef.current?.onSaveLocalAvatar?.(next);
      mpClientRef.current?.sendProfile({
        characterBase: next.base,
        ...(next.displayName ? { displayName: next.displayName } : {}),
        avatar: next,
      });
    },
    [ensureAudioUnlocked],
  );

  const handleSetMuted = useCallback(
    (nextMuted: boolean) => {
      ensureAudioUnlocked();
      audioRef.current.setMuted(nextMuted);
      setMuted(nextMuted);
    },
    [ensureAudioUnlocked],
  );

  const handleChangeAudioVolume = useCallback(
    (nextVolume: number) => {
      ensureAudioUnlocked();
      audioRef.current.setVolume(nextVolume);
      setAudioVolume(audioRef.current.getVolume());
      setMuted(audioRef.current.isMuted());
    },
    [ensureAudioUnlocked],
  );

  const handleOpenGuestbookModal = useCallback(() => {
    inputRef.current.clearAll();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    setGuestbookError(null);
    setGuestbookOpen(true);
    const refresh = walkSessionRef.current?.guestbookActions?.refreshEntries;
    if (refresh) {
      void refresh().then((res) => {
        if (res.ok) {
          setGuestbookEntries(res.guestbookEntries);
          setAllowGuestbook(res.allowGuestbook);
        }
      });
    }
  }, []);

  const handleSelectArtwork = useCallback((artwork: MuseumArtwork, isCinemaScreen: boolean) => {
    // Pause walking input cleanly before presenting Look Closer so movement never sticks
    inputRef.current.clearAll();
    const surface = canvasSurfaceRef.current;
    if (surface && document.pointerLockElement === surface) {
      document.exitPointerLock?.();
    }
    // Matches makeCinemaSurfaceId() in ArtworkLayer.tsx without breaking lazy chunk splitting
    const surfaceId = isCinemaScreen ? `cinema:${artwork.id}` : artwork.id;
    const videoState =
      artwork.media.kind === "video"
        ? artworkBridgeRef.current?.getVideoItem(surfaceId) ??
          artworkBridgeRef.current?.getVideoItem(artwork.id) ??
          null
        : null;
    const list = walkSessionRef.current?.artworks ?? EMPTY_ARTWORKS;
    const idx = list.findIndex((a) => a.id === artwork.id);
    setLookCloser({
      artwork,
      isCinemaScreen,
      surfaceId,
      artworkIndex: idx >= 0 ? idx + 1 : 1,
      videoState,
    });
  }, []);

  const handleNavigateLookCloser = useCallback(
    (direction: "prev" | "next") => {
      const list = walkSessionRef.current?.artworks ?? EMPTY_ARTWORKS;
      const current = lookCloserRef.current;
      if (!current || list.length < 2) return;
      const idx = list.findIndex((a) => a.id === current.artwork.id);
      const safeIdx = idx >= 0 ? idx : 0;
      const nextIdx =
        direction === "next"
          ? (safeIdx + 1) % list.length
          : (safeIdx - 1 + list.length) % list.length;
      const nextArtwork = list[nextIdx];
      if (nextArtwork) {
        handleSelectArtwork(nextArtwork, false);
      }
    },
    [handleSelectArtwork],
  );

  const handleCloseLookCloser = useCallback(() => {
    const current = lookCloserRef.current;
    if (current && current.artwork.media.kind === "video") {
      const surfaceId =
        current.surfaceId ??
        (current.isCinemaScreen ? `cinema:${current.artwork.id}` : current.artwork.id);
      artworkBridgeRef.current?.clearManualVideoPlay(surfaceId);
    }
    inputRef.current.clearAll();
    setLookCloser(null);
  }, []);

  const handleNearbyVideoChange = useCallback(
    (snapshot: VideoItemSnapshot | null, artwork: MuseumArtwork | null) => {
      if (snapshot && artwork) {
        setNearbyVideo({ snapshot, artwork });
      } else {
        setNearbyVideo(null);
      }
      // Keep Look Closer video controls synchronized if modal is currently inspecting a video
      setLookCloser((prev) => {
        if (!prev || prev.artwork.media.kind !== "video") return prev;
        const surfaceId =
          prev.surfaceId ??
          (prev.isCinemaScreen ? `cinema:${prev.artwork.id}` : prev.artwork.id);
        const fresh =
          artworkBridgeRef.current?.getVideoItem(surfaceId) ??
          artworkBridgeRef.current?.getVideoItem(prev.artwork.id) ??
          null;
        return { ...prev, videoState: fresh };
      });
    },
    [],
  );

  const handleToggleVideoPlay = useCallback((surfaceId: string) => {
    ensureAudioUnlocked();
    artworkBridgeRef.current?.toggleVideoPlay(surfaceId);
    setLookCloser((prev) => {
      if (!prev) return prev;
      const prevSurfaceId =
        prev.surfaceId ??
        (prev.isCinemaScreen ? `cinema:${prev.artwork.id}` : prev.artwork.id);
      if (prevSurfaceId !== surfaceId && prev.artwork.id !== surfaceId) return prev;
      return {
        ...prev,
        videoState: artworkBridgeRef.current?.getVideoItem(surfaceId) ?? prev.videoState,
      };
    });
  }, [ensureAudioUnlocked]);

  const handleToggleVideoMute = useCallback((surfaceId: string) => {
    ensureAudioUnlocked();
    artworkBridgeRef.current?.toggleVideoMute(surfaceId);
    setLookCloser((prev) => {
      if (!prev) return prev;
      const prevSurfaceId =
        prev.surfaceId ??
        (prev.isCinemaScreen ? `cinema:${prev.artwork.id}` : prev.artwork.id);
      if (prevSurfaceId !== surfaceId && prev.artwork.id !== surfaceId) return prev;
      return {
        ...prev,
        videoState: artworkBridgeRef.current?.getVideoItem(surfaceId) ?? prev.videoState,
      };
    });
  }, [ensureAudioUnlocked]);

  const handleRequestPointerLock = useCallback(() => {
    ensureAudioUnlocked();
    // Strictly forbid Pointer Lock on all smartphones, tablets, and touch/pen input
    if (!canUsePointerLockRef.current) return;
    if (lastPointerTypeRef.current && lastPointerTypeRef.current !== "mouse") return;
    const el = canvasSurfaceRef.current;
    if (!el || typeof el.requestPointerLock !== "function") return;
    try {
      const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === "function") {
        res.catch(() => {
          // Pointer lock declined/unsupported; drag-look remains active
        });
      }
    } catch {
      // Ignore unsupported pointer lock
    }
  }, [ensureAudioUnlocked]);

  // Keyboard shortcuts + pointer-lock mousemove + complete lifecycle cleanup (blur, visibility, pagehide, bfcache pageshow)
  useEffect(() => {
    const isTyping = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        gateActiveRef.current ||
        lookCloserRef.current ||
        guestbookOpenRef.current ||
        musicOpenRef.current ||
        isTyping(e.target)
      ) {
        return;
      }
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
      // Phase 9 desktop reaction keys 1 to 6 (Section 8.3)
      if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (k === "1") {
          handleTriggerLocalEmote("wave");
          return;
        }
        if (k === "2") {
          handleTriggerLocalEmote("heart");
          return;
        }
        if (k === "3") {
          handleTriggerLocalEmote("happy");
          return;
        }
        if (k === "4") {
          handleTriggerLocalEmote("dance");
          return;
        }
        if (k === "5") {
          handleTriggerLocalEmote("sit");
          return;
        }
        if (k === "6") {
          handleTriggerHoldHands();
          return;
        }
      }
      if (
        k === "w" ||
        k === "a" ||
        k === "s" ||
        k === "d" ||
        k === "arrowup" ||
        k === "arrowdown" ||
        k === "arrowleft" ||
        k === "arrowright"
      ) {
        markInteracted("move");
      }
      inputRef.current.setKey(e.key, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      inputRef.current.setKey(e.key, false);
    };

    const onMouseMove = (e: MouseEvent) => {
      const surface = canvasSurfaceRef.current;
      if (
        !gateActiveRef.current &&
        !lookCloserRef.current &&
        !guestbookOpenRef.current &&
        !musicOpenRef.current &&
        surface &&
        document.pointerLockElement === surface
      ) {
        markInteracted("look");
        inputRef.current.addLookPixels(
          e.movementX,
          e.movementY,
          MOUSE_LOOK_SENSITIVITY * lookSensitivityRef.current,
        );
      }
    };

    const onPointerLockChange = () => {
      const surface = canvasSurfaceRef.current;
      setPointerLocked(Boolean(surface && document.pointerLockElement === surface));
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
      // Clear any stale inputs when returning from browser back-forward cache (bfcache)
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
  }, [
    ensureAudioUnlocked,
    handleToggleCamera,
    handleToggleCharacter,
    handleToggleMute,
    handleTriggerHoldHands,
    handleTriggerLocalEmote,
    markInteracted,
  ]);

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

  const readPerfOverlaySnapshot = useCallback((): PerfOverlayReadout => {
    const p = perfRef.current;
    const cv = glCanvasRef.current;
    const cssW = cv?.clientWidth || (typeof window !== "undefined" ? window.innerWidth : 0);
    const cssH = cv?.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 0);
    const renderW = cv?.width ?? 0;
    const renderH = cv?.height ?? 0;
    const effectiveDpr = cssW > 0 ? Math.round((renderW / cssW) * 100) / 100 : 0;
    const artDiag = artworkBridgeRef.current?.getDiagnostics();
    const liveMp = mpClientRef.current?.getLiveState() ?? mpStateRef.current;
    const corrLog = controllerRef.current.getCorrectionLog();
    let accepted = 0;
    for (let i = 0; i < corrLog.length; i += 1) {
      if (corrLog[i]!.accepted) accepted += 1;
    }
    const activeFlags: string[] = [];
    if (perfFlags.tierOverride) activeFlags.push(`tier=${perfFlags.tierOverride}`);
    if (perfFlags.dprOverride !== null) activeFlags.push(`dpr=${perfFlags.dprOverride}`);
    if (perfFlags.aaOverride !== null) activeFlags.push(`aa=${perfFlags.aaOverride ? 1 : 0}`);
    if (perfFlags.shadowsOverride !== null) activeFlags.push(`shadows=${perfFlags.shadowsOverride ? 1 : 0}`);
    if (perfFlags.effectsOverride !== null) activeFlags.push(`effects=${perfFlags.effectsOverride ? 1 : 0}`);
    if (perfFlags.uploadsPaused) activeFlags.push("uploads=0");
    if (perfFlags.avatarsHidden) activeFlags.push("avatars=0");
    if (perfFlags.voiceDisabled) activeFlags.push("voice=0");
    if (perfFlags.reactSuppressed) activeFlags.push("react=0");
    return {
      fps: p.fps,
      avgFps: p.avgFps,
      minFps: p.rollingMinFps,
      worstFrameMs: p.worstFrameMs ?? p.frameMs,
      rollingWorstFrameMs: p.rollingWorstFrameMs ?? p.frameMs,
      frameTimeMs: p.frameMs,
      p95FrameMs: p.p95FrameMs ?? p.frameMs,
      renderWidth: renderW,
      renderHeight: renderH,
      cssWidth: cssW,
      cssHeight: cssH,
      effectiveDpr,
      deviceDpr: typeof window !== "undefined" ? Math.round(window.devicePixelRatio * 100) / 100 : 1,
      antialias: actualAntialiasRef.current,
      drawCalls: p.drawCalls,
      triangles: p.triangles,
      textureMemoryMB:
        Math.round(((artDiag?.streaming.estimatedGpuBytes ?? 0) / (1024 * 1024)) * 10) / 10,
      textureCount: p.textures,
      pingMs: liveMp && liveMp.rttMs !== null ? liveMp.rttMs : null,
      avgPingMs: liveMp && liveMp.avgRttMs !== null ? liveMp.avgRttMs : null,
      mpStatus: liveMp ? liveMp.status : "solo",
      correctionsAccepted: accepted,
      correctionsTotal: corrLog.length,
      reactCommits: reactProfilerStatsRef.current.commits,
      reactTotalMs: Math.round(reactProfilerStatsRef.current.totalMs * 10) / 10,
      qualityTier: qualityDiagRef.current.effectiveTier,
      graphicsPref: qualityDiagRef.current.preference,
      gpuRenderer: glRendererNameRef.current,
      themeId: themeStateRef.current.pack.themeId,
      activeSharp: artDiag?.streaming.activeFull1kTextures ?? 0,
      activeWall: artDiag?.streaming.activeWallTextures ?? 0,
      activeThumb: artDiag?.streaming.activeThumbTextures ?? 0,
      avgUploadMs: artDiag?.rendererLimits.avgUploadMs ?? 0,
      ablationSummary: activeFlags.join(", "),
    };
  }, [perfFlags]);

  const handleResetPerfOverlay = useCallback(() => {
    perfResetTokenRef.current += 1;
    reactProfilerStatsRef.current = { commits: 0, totalMs: 0 };
  }, []);

  useEffect(() => {
    window.__WALK_DIAGNOSTICS__ = () => {
      const sess = walkSessionRef.current;
      return {
        snapshot: walkStateRef.current,
        animState: animPoseRef.current.state,
        characterBase: characterBaseRef.current,
        localAvatar: localAvatarRef.current,
        localEmote: localEmoteRef.current.emoteId,
        holdState: mpClientRef.current?.getLiveState().holdState ?? mpStateRef.current?.holdState ?? null,
        triggerEmote: handleTriggerLocalEmote,
        requestHoldHands: () => {
          const ctx = computeHoldHandsContext();
          mpClientRef.current?.requestHoldHands(ctx.losClear);
        },
        respondHoldHands: handleRespondHoldHands,
        cancelHoldHands: () => {
          mpClientRef.current?.cancelHoldHands();
        },
        endHoldHands: () => {
          mpClientRef.current?.endHoldHands("user");
        },
        audio: {
          muted: audioRef.current.isMuted(),
          unlocked: audioRef.current.isUnlocked(),
          footstepsPlayed: audioRef.current.getFootstepCount(),
        },
        perf: perfRef.current,
        pointerLocked: pointerLockedRef.current,
        debugMode: debugModeRef.current,
        landscapeGateActive: gateActiveRef.current,
        sceneSource: sess ? "generated" : "test-room",
        colliderCount: activeCollidersRef.current.length,
        layoutMeta: sess
          ? {
              tier: sess.layout.generation.tier,
              shape: sess.layout.generation.shape,
              mediaItemCount:
                sess.layout.generation.inputs.photoCount +
                sess.layout.generation.inputs.videoCount,
              roomCount: sess.layout.rooms.length,
              doorCount: sess.layout.doors.length,
              slotCount: sess.layout.slots.length,
              propCount: (sess.layout.props ?? []).length,
              seed: sess.layout.generation.seed,
            }
          : null,
        artwork: artworkBridgeRef.current?.getDiagnostics() ?? null,
        theme: walkSessionRef.current
          ? {
              requestedId: walkSessionRef.current.themeId ?? "white-cube",
              activeId: themeStateRef.current.pack.themeId,
              status: themeStateRef.current.status,
              isFallback: themeStateRef.current.isFallback,
              propCount: themePropsRef.current?.placedCount ?? 0,
              skippedPropCount: themePropsRef.current?.skippedCount ?? 0,
              propColliderCount:
                (themePropsRef.current?.colliders.length ?? 0) +
                (themeAnchorRef.current?.colliders.length ?? 0),
              heroPlaced: themeAnchorRef.current?.heroPlaced ?? false,
              heroPosition: themeAnchorRef.current?.heroPosition ?? null,
              heroInFrustum: (() => {
                const hp = themeAnchorRef.current?.heroPosition;
                const cam = sceneBridgeRef.current?.camera;
                if (!hp || !cam) return false;
                cam.updateMatrixWorld();
                const frustum = new THREE.Frustum();
                const projScreenMatrix = new THREE.Matrix4().multiplyMatrices(
                  cam.projectionMatrix,
                  cam.matrixWorldInverse,
                );
                frustum.setFromProjectionMatrix(projScreenMatrix);
                return frustum.containsPoint(new THREE.Vector3(hp[0], hp[1] + 1.15, hp[2]));
              })(),
              glb: getThemeGlbDiagnostics(themeStateRef.current.pack.themeId),
            }
          : null,
        setCaptureTheme: (nextThemeId: string) => setCaptureOverrideTheme(nextThemeId),
        quality: qualityDiagRef.current,
        correctionLog: controllerRef.current.getCorrectionLog(),
        perfOverlay: readPerfOverlaySnapshot(),
        resetPerfOverlay: handleResetPerfOverlay,
        loadingMetrics: { ...loadingMetricsRef.current },
        contextLost: contextLostRef.current,
        simulateContextLoss: () => {
          const canvas = glCanvasRef.current;
          if (canvas) {
            const ev = new Event("webglcontextlost", { cancelable: true });
            canvas.dispatchEvent(ev);
          } else {
            handleContextLostEvent();
          }
        },
        simulateContextRestored: () => {
          const canvas = glCanvasRef.current;
          if (canvas) {
            canvas.dispatchEvent(new Event("webglcontextrestored"));
          } else {
            handleContextRestoredEvent();
          }
        },
        lookCloserOpen: lookCloserRef.current !== null,
        wallTexts: wallTextDiagRef.current,
        guestbook: {
          open: guestbookOpenRef.current,
          allowGuestbook: allowGuestbookRef.current,
          count: guestbookEntriesRef.current.length,
          entries: guestbookEntriesRef.current,
        },
        openGuestbook: () => {
          inputRef.current.clearAll();
          setGuestbookOpen(true);
        },
        layoutSlots: sess
          ? sess.layout.slots.map((s) => ({
              id: s.id,
              roomId: s.roomId,
              kind: s.kind,
              special: s.special,
              position: [s.position[0], s.position[1], s.position[2]] as [number, number, number],
              rotationY: s.rotationY,
            }))
          : undefined,
        layoutRooms: sess
          ? sess.layout.rooms.map((r) => {
              let minX = Number.POSITIVE_INFINITY;
              let maxX = Number.NEGATIVE_INFINITY;
              let minZ = Number.POSITIVE_INFINITY;
              let maxZ = Number.NEGATIVE_INFINITY;
              for (const [fx, fz] of r.footprint) {
                if (fx < minX) minX = fx;
                if (fx > maxX) maxX = fx;
                if (fz < minZ) minZ = fz;
                if (fz > maxZ) maxZ = fz;
              }
              return { id: r.id, kind: r.kind, minX, maxX, minZ, maxZ, height: r.height };
            })
          : undefined,
        layoutDoors: sess
          ? sess.layout.doors.map((d) => ({
              position: [d.position[0], d.position[1], d.position[2]] as [number, number, number],
              width: d.width,
              roomIds: [...d.roomIds],
            }))
          : undefined,
        setPlayerPose: (pose: { x: number; z: number; yawRad?: number; pitchRad?: number }) => {
          const snap = controllerRef.current.resetPose({
            x: pose.x,
            z: pose.z,
            yawRad: pose.yawRad ?? walkStateRef.current.cameraYawRad,
            pitchRad: pose.pitchRad ?? walkStateRef.current.cameraPitchRad,
            mode: walkStateRef.current.cameraMode,
          });
          walkStateRef.current = snap;
          const cam = sceneBridgeRef.current?.camera;
          if (cam) {
            const camY =
              captureEyeHeightM != null && snap.cameraMode === "first"
                ? captureEyeHeightM
                : snap.cameraPos.y;
            const dy = camY - snap.cameraPos.y;
            cam.position.set(snap.cameraPos.x, camY, snap.cameraPos.z);
            cam.lookAt(snap.cameraLookAt.x, snap.cameraLookAt.y + dy, snap.cameraLookAt.z);
            cam.updateMatrixWorld(true);
          }
        },
        setGraphicsPreference: handleChangeGraphicsPreference,
        inspectScene: () => {
          const bridge = sceneBridgeRef.current;
          if (!bridge || !bridge.camera) return null;
          const { scene, camera } = bridge;
          scene.updateMatrixWorld(true);
          camera.updateMatrixWorld(true);
          const frustum = new THREE.Frustum();
          const projScreen = new THREE.Matrix4().multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
          );
          frustum.setFromProjectionMatrix(projScreen);
          const visibleMeshes: Array<{
            name: string;
            type: string;
            count: number;
            inFrustum: boolean;
            frustumCulled: boolean;
            hasBoundingSphere: boolean;
            sphereRadius: number;
            triangles: number;
          }> = [];
          const glbGroups: Array<{
            name: string;
            visible: boolean;
            scale: number;
            meshCount: number;
            inFrustum: boolean;
            worldDist: number;
          }> = [];
          let totalMeshes = 0;

          const isHierarchyVisible = (o: THREE.Object3D): boolean => {
            let cur: THREE.Object3D | null = o;
            while (cur) {
              if (!cur.visible) return false;
              cur = cur.parent;
            }
            return true;
          };

          scene.traverse((obj) => {
            if (obj.name.startsWith("glb_")) {
              let meshCount = 0;
              let anyInFrustum = false;
              obj.traverse((child) => {
                if (child instanceof THREE.Mesh && isHierarchyVisible(child)) {
                  meshCount += 1;
                  if (!child.frustumCulled || frustum.intersectsObject(child)) {
                    anyInFrustum = true;
                  }
                }
              });
              const wp = new THREE.Vector3();
              obj.getWorldPosition(wp);
              glbGroups.push({
                name: obj.name,
                visible: isHierarchyVisible(obj),
                scale: Math.round(obj.scale.x * 1000) / 1000,
                meshCount,
                inFrustum: anyInFrustum,
                worldDist: Math.round(wp.distanceTo(camera.position) * 100) / 100,
              });
            }
            if (!(obj instanceof THREE.Mesh)) return;
            totalMeshes += 1;
            if (!isHierarchyVisible(obj)) return;
            const isInst = obj instanceof THREE.InstancedMesh;
            const count = isInst ? obj.count : 1;
            const bs = isInst ? obj.boundingSphere : obj.geometry?.boundingSphere;
            const inFrustum = !obj.frustumCulled || frustum.intersectsObject(obj);
            const idx = obj.geometry?.index;
            const pos = obj.geometry?.attributes?.position;
            const baseTris = idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
            // Derive a readable name including nearest named ancestor
            let label = obj.name || "";
            if (!label) {
              let p = obj.parent;
              while (p && !p.name) p = p.parent;
              label = `${p?.name ?? "scene"}/${obj.type}`;
            }
            visibleMeshes.push({
              name: label,
              type: isInst ? "InstancedMesh" : "Mesh",
              count,
              inFrustum,
              frustumCulled: obj.frustumCulled,
              hasBoundingSphere: Boolean(bs),
              sphereRadius: bs ? Math.round(bs.radius * 100) / 100 : -1,
              triangles: Math.round(baseTris * count),
            });
          });
          return {
            cameraPos: [
              Math.round(camera.position.x * 100) / 100,
              Math.round(camera.position.y * 100) / 100,
              Math.round(camera.position.z * 100) / 100,
            ],
            totalMeshes,
            visibleMeshes,
            glbGroups,
          };
        },
        ...(artworkBridgeRef.current
          ? {
              openArtworkById: (id: string) =>
                artworkBridgeRef.current?.openArtworkById(id) ?? false,
              toggleVideoPlay: (id: string) =>
                artworkBridgeRef.current?.toggleVideoPlay(id) ?? false,
              toggleVideoMute: (id: string) =>
                artworkBridgeRef.current?.toggleVideoMute(id) ?? true,
            }
          : {}),
        multiplayer: (() => {
          const liveMp = mpClientRef.current?.getLiveState() ?? mpStateRef.current;
          if (!liveMp) return null;
          const telemetry = mpClientRef.current?.getTelemetry();
          return {
            status: liveMp.status,
            selfRole: liveMp.selfRole,
            selfParticipantId: liveMp.selfParticipantId,
            maxPlayers: liveMp.maxPlayers,
            partner: liveMp.partner,
            interpolatedPartner: remoteRegistryRef.current.getPrimaryState(),
            remotePlayers: liveMp.remotePlayers,
            followState: liveMp.followState,
            pointedArtwork: liveMp.pointedArtwork,
            chatCount: liveMp.chatMessages.length,
            rttMs: liveMp.rttMs,
            avgRttMs: liveMp.avgRttMs,
            movesSentCount: liveMp.movesSentCount,
            posesReceivedCount: telemetry?.posesReceivedCount ?? 0,
            stateEmitsCount: telemetry?.stateEmitsCount ?? 0,
            invalidMessageCount: telemetry?.invalidMessageCount ?? 0,
            reconnectCount: liveMp.reconnectCount,
            voiceStatus: voiceStateRef.current.status,
            voiceMuted: voiceStateRef.current.muted,
            voiceDetails: voiceStateRef.current,
            getVoiceAudioDiagnostics: async () =>
              voiceClientRef.current ? voiceClientRef.current.getAudioDiagnostics() : null,
            savedKeepsakesCount: savedKeepsakesCountRef.current,
            simulateNetworkDrop: () => mpClientRef.current?.disconnect("network_drop"),
            reconnectNow: () => mpClientRef.current?.connect(),
          };
        })(),
        report: buildReport(),
      };
    };
    return () => {
      delete window.__WALK_DIAGNOSTICS__;
    };
  }, [buildReport, captureEyeHeightM, computeHoldHandsContext, handleChangeGraphicsPreference, handleContextLostEvent, handleContextRestoredEvent, handleResetPerfOverlay, handleRespondHoldHands, handleTriggerLocalEmote, readPerfOverlaySnapshot]);

  const handleCopy = async () => {
    const ok = await copyText(buildReport());
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Non-passive native touch guard on walk root: blocks page scroll, pinch zoom, and
  // Android/iOS horizontal edge-swipe back gesture during walking while leaving HUD controls/sheets interactive.
  useEffect(() => {
    const root = walkRootRef.current;
    if (!root) return;
    const isInteractiveOverlayTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest(
          "button, a, input, textarea, select, [role='dialog'], [role='slider'], .om-sheet, .om-closer-backdrop, .om-sculpture-closer-backdrop, .om-perf-overlay, .om-chat-desktop-panel, .om-gb-panel, .om-music-panel, .om-avatar-modal-backdrop",
        ),
      );
    };
    const onTouchStart = (e: TouchEvent) => {
      if (isInteractiveOverlayTarget(e.target)) return;
      if (e.touches.length >= 2) {
        e.preventDefault();
        return;
      }
      const t0 = e.touches[0];
      if (t0 && (t0.clientX < 36 || t0.clientX > window.innerWidth - 36)) {
        e.preventDefault();
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (isInteractiveOverlayTarget(e.target)) return;
      e.preventDefault();
    };
    root.addEventListener("touchstart", onTouchStart, { passive: false });
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  // Window-level fallback listeners for active look finger so it ALWAYS keeps its job
  // even when dragging across the center line onto the left half of the screen.
  const lookWinMoveRef = useRef<((ev: globalThis.PointerEvent) => void) | null>(null);
  const lookWinUpRef = useRef<((ev: globalThis.PointerEvent) => void) | null>(null);
  const lastLookNativeEventRef = useRef<Event | null>(null);

  const detachLookWindowTracking = useCallback(() => {
    if (typeof window === "undefined") return;
    if (lookWinMoveRef.current) {
      window.removeEventListener("pointermove", lookWinMoveRef.current);
      lookWinMoveRef.current = null;
    }
    if (lookWinUpRef.current) {
      window.removeEventListener("pointerup", lookWinUpRef.current);
      window.removeEventListener("pointercancel", lookWinUpRef.current);
      lookWinUpRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => detachLookWindowTracking();
  }, [detachLookWindowTracking]);

  const processLookMove = (
    pointerId: number,
    pointerType: string,
    clientX: number,
    clientY: number,
    nativeEvent?: Event,
  ) => {
    if (nativeEvent && lastLookNativeEventRef.current === nativeEvent) return;
    if (lookCloserRef.current || musicOpenRef.current) return;
    const surface = canvasSurfaceRef.current;
    if (surface && document.pointerLockElement === surface) return;
    if (nativeEvent) lastLookNativeEventRef.current = nativeEvent;
    const tap = tapCandidateRef.current;
    if (tap && tap.pointerId === pointerId) {
      const dist = Math.hypot(clientX - tap.startX, clientY - tap.startY);
      if (dist > tap.movedPx) tap.movedPx = dist;
    }
    const baseSens =
      pointerType === "mouse" ? MOUSE_LOOK_SENSITIVITY * 1.45 : TOUCH_LOOK_SENSITIVITY;
    const sens = baseSens * lookSensitivityRef.current;
    if (inputRef.current.moveLookDrag(pointerId, clientX, clientY, sens)) {
      markInteracted("look");
    }
  };

  const processLookEnd = (
    pointerId: number,
    eventType: string,
    clientX: number,
    clientY: number,
    nativeEvent?: Event,
  ) => {
    if (nativeEvent && lastLookNativeEventRef.current === nativeEvent) return;
    if (nativeEvent) lastLookNativeEventRef.current = nativeEvent;
    const tap = tapCandidateRef.current;
    const isDeliberateTap =
      eventType === "pointerup" &&
      tap !== null &&
      tap.pointerId === pointerId &&
      tap.movedPx < 8 &&
      performance.now() - tap.startTime < 450 &&
      !lookCloserRef.current;

    if (tap && tap.pointerId === pointerId) {
      tapCandidateRef.current = null;
    }

    if (inputRef.current.endLookDrag(pointerId)) {
      detachLookWindowTracking();
    }

    if (isDeliberateTap && artworkBridgeRef.current) {
      artworkBridgeRef.current.pickArtworkAtClientPoint(clientX, clientY);
    }
  };

  // Drag-to-look + deliberate tap-to-Look-Closer handlers on the 3D surface
  // (isolated by pointerId from virtual joystick; ignores drags >= 8px so looking never opens modal)
  const onSurfacePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = e.pointerType || null;
    if (lookCloserRef.current || guestbookOpenRef.current || musicOpenRef.current) return;
    ensureAudioUnlocked();
    const surface = canvasSurfaceRef.current;
    if (e.pointerType === "touch" || e.pointerType === "pen") {
      // Section 3: Touch look drag lives on the right half while left half belongs to floating joystick
      if (viewport.isCoarsePointer && !musicOpenRef.current && e.clientX < window.innerWidth * 0.5) {
        return;
      }
      // Never let pointer lock block touch drag-look; release if somehow locked
      if (document.pointerLockElement) {
        try {
          document.exitPointerLock?.();
        } catch {
          // Ignore exit error
        }
      }
    } else if (surface && document.pointerLockElement === surface) {
      return;
    }
    const isTouchLook = e.pointerType === "touch" || e.pointerType === "pen";
    if (inputRef.current.startLookDrag(e.pointerId, e.clientX, e.clientY, isTouchLook)) {
      tapCandidateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        movedPx: 0,
      };
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture error
      }
      if (typeof window !== "undefined") {
        detachLookWindowTracking();
        const activeId = e.pointerId;
        const onWinMove = (ev: globalThis.PointerEvent) => {
          if (ev.pointerId !== activeId) return;
          processLookMove(ev.pointerId, ev.pointerType, ev.clientX, ev.clientY, ev);
        };
        const onWinUp = (ev: globalThis.PointerEvent) => {
          if (ev.pointerId !== activeId) return;
          processLookEnd(ev.pointerId, ev.type, ev.clientX, ev.clientY, ev);
        };
        lookWinMoveRef.current = onWinMove;
        lookWinUpRef.current = onWinUp;
        window.addEventListener("pointermove", onWinMove);
        window.addEventListener("pointerup", onWinUp);
        window.addEventListener("pointercancel", onWinUp);
      }
    }
  };

  const onSurfacePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    processLookMove(e.pointerId, e.pointerType, e.clientX, e.clientY, e.nativeEvent);
  };

  const onSurfacePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    processLookEnd(e.pointerId, e.type, e.clientX, e.clientY, e.nativeEvent);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already-released pointer
    }
  };

  const placedArtworksCount = walkSession?.artworks?.length ?? 0;

  // Section 9: Pause 3D rendering whenever page is hidden or any full-screen dialog covers it
  const pause3dRendering =
    tabHidden ||
    contextLost ||
    characterModalOpen ||
    Boolean(lookCloser) ||
    (welcomeOpen && loadingPhase === "done") ||
    (shareDialogOpen && viewport.width < 640) ||
    (guestbookOpen && viewport.width < 768) ||
    (walkGuideOpen && viewport.width < 768);

  const rootContent = (
    <div ref={walkRootRef} dir={locale === "ar" ? "rtl" : "ltr"} className="om-walk-root">
      {/* Interactive full-viewport 3D look surface */}
      <div
        ref={canvasSurfaceRef}
        onPointerDown={onSurfacePointerDown}
        onPointerMove={onSurfacePointerMove}
        onPointerUp={onSurfacePointerEnd}
        onPointerCancel={onSurfacePointerEnd}
        onLostPointerCapture={onSurfacePointerEnd}
        onDoubleClick={viewport.canUsePointerLock ? handleRequestPointerLock : undefined}
        onContextMenu={(e) => e.preventDefault()}
        className="om-walk-surface"
      >
        <Canvas
          key={canvasResetNonce}
          frameloop={pause3dRendering ? "never" : "always"}
          shadows={false}
          dpr={canvasInitialDpr}
          gl={{
            antialias:
              perfFlags.aaOverride !== null
                ? perfFlags.aaOverride
                : !isWeakGpu && !rendererCaps?.isSoftwareRenderer,
            powerPreference: "default",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.05,
          }}
          camera={{ fov: effectiveFov, near: 0.1, far: walkSession ? 220 : 60 }}
          onCreated={({ gl }) => {
            const ctx = gl.getContext();
            actualAntialiasRef.current = ctx?.getContextAttributes?.()?.antialias ?? null;
            try {
              const dbg = ctx?.getExtension("WEBGL_debug_renderer_info");
              if (dbg && ctx) {
                glRendererNameRef.current = String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "unknown");
              }
            } catch {
              // Ignore debug renderer read errors
            }
            const caps = probeWebGlCapabilities(ctx);
            if (caps) {
              setRendererCaps(caps);
              if (caps.isWeakMobileGpu || caps.isSoftwareRenderer) {
                setIsWeakGpu(true);
              }
              if (caps.maxTextureSize < 4096 || !caps.isWebGL2 || caps.isSoftwareRenderer) {
                setPhotoHardwareTier("low");
              }
              setDetectedTier((prev) => {
                const refined = refineTierWithCapabilities(prev, caps);
                if (refined !== prev) {
                  adaptiveMonitorRef.current.resetToTier(
                    resolveEffectiveQualityTier(graphicsPreference, refined, 0, learnedTier),
                    refined,
                  );
                }
                return refined;
              });
            }
            const dom = gl.domElement;
            glCanvasRef.current = dom;
            contextCleanupRef.current?.();
            const onLost = (ev: Event) => {
              ev.preventDefault();
              handleContextLostEvent();
            };
            const onRestored = () => {
              handleContextRestoredEvent();
            };
            dom.addEventListener("webglcontextlost", onLost, false);
            dom.addEventListener("webglcontextrestored", onRestored, false);
            contextCleanupRef.current = () => {
              dom.removeEventListener("webglcontextlost", onLost, false);
              dom.removeEventListener("webglcontextrestored", onRestored, false);
            };
          }}
        >
          {walkSession ? (
            <Suspense fallback={null}>
              <GeneratedLayoutGeometry
                layout={walkSession.layout}
                occupiedSlotIds={occupiedSlotIds}
                qualityTier={effectiveQualityTier}
                shadowsEnabled={adaptiveBudget.shadowsEnabled}
                effectsEnabled={adaptiveBudget.effectsEnabled}
                themePack={activeThemePack}
                precomputedProps={themePropsData ?? undefined}
                glbPlacements={themeAnchorData?.placements}
                inspectedModelId={inspectedPlacement?.model.id ?? null}
                onInspectModel={handleInspectPlacement}
              />
              <ArtworkLayer
                layout={walkSession.layout}
                artworks={walkSession.artworks ?? EMPTY_ARTWORKS}
                themePack={activeThemePack}
                themeFrames={activeThemePack?.frames ?? walkSession.themeFrames}
                spotlightColor={activeThemePack?.lighting.artworkSpot.color ?? walkSession.spotlightColor}
                qualityTier={effectiveQualityTier}
                photoHardwareTier={photoHardwareTier}
                useLambertFrames={adaptiveBudget.useLambertMaterials}
                shadowsEnabled={adaptiveBudget.shadowsEnabled}
                hideOverheadSpotlights={Boolean(activeThemePack)}
                pauseTextureUploads={perfFlags.uploadsPaused}
                mediaResolver={walkSession.mediaResolver}
                walkStateRef={walkStateRef}
                bridgeRef={artworkBridgeRef}
                onSelectArtwork={handleSelectArtwork}
                onNearbyVideoChange={handleNearbyVideoChange}
                onUnmutedVideoPlayingChange={setWallVideoUnmutedPlaying}
              />
              <WallTextLayer
                layout={walkSession.layout}
                wallTexts={walkSession.wallTexts ?? EMPTY_WALL_TEXTS}
                guestbookEntries={guestbookEntries}
                allowGuestbook={allowGuestbook}
                locale={locale}
                guestbookPage={guestbookWallPage}
                onOpenGuestbook={handleOpenGuestbookModal}
                onDiagnostics={handleWallTextDiagnostics}
              />
              {walkSession.multiplayer && mpState && (
                <>
                  {!perfFlags.avatarsHidden &&
                    mpState.remotePlayers.map((remote) => {
                      const pid = remote.participantId ?? remote.role;
                      return (
                        <RemotePartnerRig
                          key={pid}
                          interpolator={remoteRegistryRef.current.getOrCreate(pid)}
                          characterBase={remote.characterBase}
                          avatar={remote.avatar ?? null}
                          useLambert={adaptiveBudget.useLambertMaterials}
                          badgeLabel={`${remote.displayName} · ${remote.cameraMode === "first" ? "1P" : "3P"}`}
                          voiceSpeaking={Boolean(remote.voiceSpeaking)}
                          activeEmote={remote.emoteId ?? null}
                          heartBurstNonce={heartNoncesById[pid] ?? 0}
                          holdingHandsWithLocal={mpState.holdState.status === "holding"}
                          localWalkStateRef={walkStateRef}
                          benchesRef={benchesRef}
                          frameSyncRegistryRef={remoteFrameSyncRef}
                        />
                      );
                    })}
                  <ArtworkPointerMarker
                    layout={walkSession.layout}
                    artworks={walkSession.artworks ?? EMPTY_ARTWORKS}
                    pointedArtwork={mpState.pointedArtwork}
                  />
                </>
              )}
            </Suspense>
          ) : (
            <TestRoomGeometry />
          )}
          <WalkRigLoop
            characterBase={characterBase}
            localAvatar={localAvatar}
            useLambertMaterials={adaptiveBudget.useLambertMaterials}
            targetFov={effectiveFov}
            targetFar={walkSession ? 220 : 60}
            colliders={activeColliders}
            controllerRef={controllerRef}
            inputRef={inputRef}
            animatorRef={animatorRef}
            audioRef={audioRef}
            walkStateRef={walkStateRef}
            animPoseRef={animPoseRef}
            localEmoteRef={localEmoteRef}
            holdPoseRef={holdPoseRef}
            benchesRef={benchesRef}
            onEmoteAutoEnded={handleEmoteAutoEnded}
            onHoldWallBlocked={handleHoldWallBlocked}
            holdStatusRef={holdStatusRef}
            remoteRegistryRef={remoteRegistryRef}
            layoutWallsRef={layoutWallsRef}
            layoutDoorsRef={layoutDoorsRef}
            perfRef={perfRef}
            debugOpen={debugMode && debugOpen}
            onPerfSample={setPerfDisplay}
            mpClientRef={mpClientRef}
            forceLocalVisibleRef={forceLocalVisibleRef}
            sceneBridgeRef={sceneBridgeRef}
            inspectOrbitRef={inspectOrbitRef}
            captureEyeHeightM={captureEyeHeightM}
            onFirstFrame={handleFirstFrame}
            loadingDone={loadingPhase === "done"}
            shortFrameTestRef={graphicsPreference === "auto" && !perfFlags.tierOverride ? shortFrameTestRef : undefined}
            onShortFrameTestComplete={handleShortFrameTestComplete}
            adaptiveMonitorRef={graphicsPreference === "auto" && !perfFlags.tierOverride ? adaptiveMonitorRef : undefined}
            onAdaptiveStepDown={handleAdaptiveStepDown}
            dynamicDprRef={dynamicDprRef}
            dprLocked={perfFlags.dprOverride !== null}
            hideLocalAvatar={perfFlags.avatarsHidden}
            perfResetTokenRef={perfResetTokenRef}
            remoteFrameSyncRef={remoteFrameSyncRef}
          />
        </Canvas>
      </div>

      {/* Section 8 & 9 — Unified Museum Loading Screen (also recovers lost WebGL context instead of a black page) */}
      {(contextLost || loadingPhase !== "done") && (
        <MuseumLoadingScreen
          locale={locale}
          title={walkSession?.museumTitle || t(locale, "app.name")}
          stage={contextLost ? "opening" : loadingView.stage}
          percent={contextLost ? 0 : loadingView.percent}
          isSlow={contextLost ? contextLostSlow : loadingView.isSlow}
          failed={contextLost ? contextLostFailed : loadingView.failed}
          fading={!contextLost && loadingPhase === "fading"}
          onRetry={handleLoadingRetry}
          testId={contextLost ? "walk-context-lost-overlay" : "walk-loading-overlay"}
        />
      )}

      {/* Only permitted gradient in the app: 96px top HUD scrim (Section 8.6, R-170) */}
      <div className="om-hud-top-scrim" aria-hidden="true" />

      {/* Quiet-gallery HUD Layer (fades in 240ms after 600ms delay; auto-hides after 4s idle) */}
      {!hideHudForCapture && (
      <div
        className={[
          "om-hud-layer",
          !hudRevealed ? "om-hud-layer--hidden" : "",
          hudIdle ? "om-hud-layer--idle" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {walkSession && themeState.isFallback && (
          <div className="om-hud-alerts">
            <div className="om-hud-alert-card">
              <InlineAlert tone="warning" testId="theme-fallback-alert">
                {t(locale, "walk.themeFallbackAlert")}
              </InlineAlert>
            </div>
          </div>
        )}
        {/* Persistent Top HUD Row — Section 9 & Ruling #3 Back + Owner Share controls */}
        <div data-walk-hud="topbar" className="om-hud-top">
          <div className="om-hud-cluster">
            <button
              type="button"
              data-testid="walk-exit-btn"
              onClick={handleExit}
              aria-label={
                walkSession?.viewerAccessRole === "owner"
                  ? t(locale, "viewer.backToMyMuseums")
                  : walkSession?.viewerAccessRole === "viewer"
                    ? t(locale, "viewer.backToShared")
                    : walkSession?.viewerAccessRole === "share_link"
                      ? t(locale, "viewer.exit")
                      : t(locale, "walk.exit")
              }
              title={
                walkSession?.viewerAccessRole === "owner"
                  ? t(locale, "viewer.backToMyMuseums")
                  : walkSession?.viewerAccessRole === "viewer"
                    ? t(locale, "viewer.backToShared")
                    : walkSession?.viewerAccessRole === "share_link"
                      ? t(locale, "viewer.exit")
                      : t(locale, "walk.exit")
              }
              className="gal-viewer-btn om-hud-exit"
            >
              <ArrowLeft size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
            </button>
          </div>

          <div className="om-hud-cluster om-hud-autohide">
            {/* Owner-only Share button (left of top-right cluster, 8px gap; icon-only on phones; compact <=340px moves into Menu) */}
            {walkSession?.viewerAccessRole === "owner" && walkSession.museumId && (
              <button
                type="button"
                data-testid="viewer-share-btn"
                aria-label={t(locale, "viewer.share")}
                title={t(locale, "viewer.share")}
                onClick={() => {
                  inputRef.current.clearAll();
                  if (document.pointerLockElement) document.exitPointerLock?.();
                  setShareDialogOpen(true);
                }}
                className={[
                  "gal-viewer-btn",
                  "gal-viewer-btn--share",
                  "gal-viewer-share-desktop",
                  walkSession.multiplayer && mpState ? "gal-viewer-share-desktop--compact-fallback" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <Share2 size={20} strokeWidth={1.5} aria-hidden="true" />
                <span className="gal-viewer-share-label">{t(locale, "viewer.share")}</span>
              </button>
            )}

            {/* Voice Mic toggle (multiplayer sessions only) */}
            {walkSession?.multiplayer && mpState && (
              voiceState.status !== "connected" ? (
                <button
                  type="button"
                  data-testid="mp-voice-join-btn"
                  aria-label={t(locale, "mp.voiceJoin")}
                  aria-busy={voiceState.status === "connecting"}
                  disabled={voiceState.status === "connecting"}
                  onClick={() => {
                    ensureAudioUnlocked();
                    const cfg = walkSession.multiplayer;
                    if (cfg) {
                      // ONE tap = join voice + turn the microphone on (no second tap required)
                      void voiceClientRef.current?.joinAndUnmute(() => cfg.fetchVoiceTicket(cfg.displayName));
                    }
                  }}
                  className="om-hud-btn om-hud-surface"
                >
                  {/* Mic is OFF until connected & unmuted — icon must never imply it is already live */}
                  <MicOff size={20} strokeWidth={1.5} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="mp-voice-mute-btn"
                  aria-pressed={!voiceState.muted}
                  aria-label={voiceState.muted ? t(locale, "mp.voiceUnmuteBtn") : t(locale, "mp.voiceMuteBtn")}
                  onClick={() => {
                    ensureAudioUnlocked();
                    void voiceClientRef.current?.toggleMute();
                  }}
                  className={`om-hud-btn om-hud-surface ${voiceState.muted ? "" : "om-hud-btn--live"}`.trim()}
                >
                  {voiceState.muted ? (
                    <MicOff size={20} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Mic size={20} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </button>
              )
            )}

            {/* View toggle (desktop >= 768px persistent; mobile lives in Menu Sheet per 2A.7) */}
            <button
              type="button"
              data-testid="walk-view-toggle-btn"
              onClick={handleToggleCamera}
              aria-label={
                cameraMode === "first"
                  ? t(locale, "walk.switchToThird")
                  : t(locale, "walk.switchToFirst")
              }
              className={`om-hud-btn om-hud-surface om-hud-view-desktop ${cameraMode === "third" ? "om-hud-btn--active" : ""}`.trim()}
            >
              <Eye size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>

            {/* Menu Sheet button (long-press 450 ms shortcut opens Reactions sheet; max 4 persistent phone buttons) */}
            <button
              type="button"
              data-testid="hud-menu-btn"
              aria-label={t(locale, "walk.menuOpen")}
              aria-expanded={menuOpen}
              onPointerDown={() => {
                menuLongPressTriggeredRef.current = false;
                if (menuLongPressTimerRef.current !== null) {
                  window.clearTimeout(menuLongPressTimerRef.current);
                }
                menuLongPressTimerRef.current = window.setTimeout(() => {
                  menuLongPressTimerRef.current = null;
                  menuLongPressTriggeredRef.current = true;
                  handleOpenReactions();
                }, 450);
              }}
              onPointerUp={() => {
                if (menuLongPressTimerRef.current !== null) {
                  window.clearTimeout(menuLongPressTimerRef.current);
                  menuLongPressTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                if (menuLongPressTimerRef.current !== null) {
                  window.clearTimeout(menuLongPressTimerRef.current);
                  menuLongPressTimerRef.current = null;
                }
              }}
              onClick={() => {
                if (menuLongPressTriggeredRef.current) {
                  menuLongPressTriggeredRef.current = false;
                  return;
                }
                inputRef.current.clearAll();
                if (document.pointerLockElement) document.exitPointerLock?.();
                setMenuOpen(true);
              }}
              className="om-hud-btn om-hud-surface"
            >
              <Menu size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Floating Touch Virtual Joystick (120px base / 48px knob, appears where left thumb lands) */}
        {viewport.isCoarsePointer && !musicOpen && (
          <TouchJoystick
            inputRef={inputRef}
            onUserGesture={handleJoystickUserGesture}
            onTapArtwork={handleJoystickTapArtwork}
            ariaLabel={t(locale, "walk.joystickLabel")}
          />
        )}

        {/* Nearby Video / Cinema Screen compact dark HUD controls */}
        {walkSession && nearbyVideo && !lookCloser && (
          <div
            data-testid="nearby-video-hud"
            className="om-nearby-video-bar om-hud-surface"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="om-nearby-video-title">
              {nearbyVideo.snapshot.isCinemaScreen
                ? t(locale, "artwork.cinemaTitle")
                : (locale === "ar"
                    ? nearbyVideo.artwork.caption?.ar ?? nearbyVideo.artwork.caption?.en
                    : nearbyVideo.artwork.caption?.en ?? nearbyVideo.artwork.caption?.ar) ??
                  t(locale, "artwork.lookCloser")}
            </span>
            <button
              type="button"
              data-testid="nearby-video-play"
              onClick={() => handleToggleVideoPlay(nearbyVideo.snapshot.id)}
              className="om-hud-banner-btn om-hud-banner-btn--primary"
            >
              {nearbyVideo.snapshot.state === "playing"
                ? t(locale, "artwork.videoPause")
                : nearbyVideo.snapshot.state === "error"
                  ? t(locale, "artwork.videoRetry")
                  : t(locale, "artwork.videoPlay")}
            </button>
            <button
              type="button"
              data-testid="nearby-video-mute"
              onClick={() => handleToggleVideoMute(nearbyVideo.snapshot.id)}
              aria-pressed={!nearbyVideo.snapshot.muted}
              className="om-hud-banner-btn"
            >
              {nearbyVideo.snapshot.muted
                ? t(locale, "artwork.videoUnmute")
                : t(locale, "artwork.videoMute")}
            </button>
            <button
              type="button"
              data-testid="nearby-video-closer"
              onClick={() =>
                handleSelectArtwork(nearbyVideo.artwork, nearbyVideo.snapshot.isCinemaScreen)
              }
              className="om-hud-banner-btn"
            >
              {t(locale, "artwork.lookCloser")}
            </button>
          </div>
        )}

        {/* Phase 10 Section 2.4: Trigger-Driven Guest Walk Hint (bottom-center above controls, never blocking joystick/buttons) */}
        {hudRevealed &&
          activeWalkHint &&
          !debugMode &&
          !nearbyVideo &&
          !overlayBlocksAutoHide &&
          !holdBlocksHint &&
          !(
            viewerMusic.songs.length > 0 &&
            viewerMusic.settings.startOnEnter &&
            !viewerMusic.snapshot.joined &&
            !viewerMusic.snapshot.declinedJoin
          ) && (() => {
            const spec = getGuestHintSpec(activeWalkHint);
            const icon =
              activeWalkHint === "first_frame" ? (
                <Compass size={20} strokeWidth={1.5} />
              ) : activeWalkHint === "walked_5s" ? (
                <Eye size={20} strokeWidth={1.5} />
              ) : activeWalkHint === "near_artwork" ? (
                <ImageIcon size={20} strokeWidth={1.5} />
              ) : activeWalkHint === "partner_joins" ? (
                <MessageSquare size={20} strokeWidth={1.5} />
              ) : activeWalkHint === "partner_close" ? (
                <Hand size={20} strokeWidth={1.5} />
              ) : (
                <Volume2 size={20} strokeWidth={1.5} />
              );
            return (
              <Hint
                variant="hud"
                regionLabel={t(locale, "guide.title")}
                text={t(locale, viewport.isCoarsePointer ? spec.mobileKey : spec.desktopKey)}
                dismissLabel={t(locale, "guide.gotIt")}
                onDismiss={() => dismissWalkHint(activeWalkHint)}
                icon={icon}
                testId={`walk-hint-${activeWalkHint}`}
              />
            );
          })()}

        {/* Hidden ?perf=1 real-device performance overlay */}
        {perfFlags.enabled && (
          <PerfOverlay
            readSnapshot={readPerfOverlaySnapshot}
            onResetWorst={handleResetPerfOverlay}
          />
        )}

        {/* Developer Diagnostics ONLY when explicitly enabled via ?debug=1 */}
        {debugMode && (
          <div data-walk-hud="debug" className="om-walk-debug">
            {debugOpen && (
              <div className="om-walk-debug-card om-hud-surface">
                <div className="om-caption om-tabular">
                  {t(locale, "walk.debugTitle")} · {perfDisplay.fps} FPS (avg {perfDisplay.avgFps} / min {perfDisplay.rollingMinFps})
                </div>
                <div className="om-caption om-tabular">
                  {perfDisplay.frameMs} ms · {perfDisplay.drawCalls} calls · {perfDisplay.triangles} tris
                  {perfDisplay.memoryMB !== null ? ` · ${perfDisplay.memoryMB} MB` : ""}
                </div>
                <Button variant="primary" size="md" onClick={handleCopy}>
                  {copied ? t(locale, "action.copied") : t(locale, "action.copyResults")}
                </Button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setDebugOpen((v) => !v)}
              className="om-hud-btn om-hud-surface"
            >
              {debugOpen ? t(locale, "walk.debugHide") : t(locale, "walk.debugShow")}
            </button>
          </div>
        )}

        {/* Phase 6 Multiplayer Partner Chip, Chat, Transient Alerts & Selfie Dialogs */}
        {walkSession?.multiplayer && mpState && !lookCloser && (
          <Suspense fallback={null}>
            <MultiplayerHud
              locale={locale}
              isTouch={viewport.isCoarsePointer}
              mpState={mpState}
              voiceState={voiceState}
              selfiePreview={selfiePreview}
              selfieError={selfieError}
              savedKeepsakes={savedKeepsakes}
              keepsakesOpen={keepsakesOpen}
              onCloseKeepsakes={() => setKeepsakesOpen(false)}
              onChatOpenChange={setChatOpen}
              onReconnect={() => {
                mpClientRef.current?.connect();
              }}
              onSetPtt={(active) => {
                ensureAudioUnlocked();
                void voiceClientRef.current?.setPushToTalk(active);
              }}
              onUnlockVoiceAudio={() => {
                ensureAudioUnlocked();
                void voiceClientRef.current?.unlockAudioPlayback();
              }}
              onSendChat={(text) => {
                mpClientRef.current?.sendChat(text);
              }}
              onRespondFollow={(accept) => {
                mpClientRef.current?.respondFollow(accept);
              }}
              onStopFollow={() => {
                mpClientRef.current?.stopFollow();
              }}
              onRespondHoldHands={handleRespondHoldHands}
              onCancelHoldHands={() => {
                mpClientRef.current?.cancelHoldHands();
              }}
              onEndHoldHands={() => {
                mpClientRef.current?.endHoldHands("user");
              }}
              onFaceLeader={handleFaceLeader}
              onLookAtPointedArtwork={handleLookAtPointedArtwork}
              onOpenPointedArtwork={(artworkId) => {
                artworkBridgeRef.current?.openArtworkById(artworkId);
              }}
              onClearPointedArtwork={() => {
                mpClientRef.current?.pointArtwork(null);
              }}
              onCloseSelfiePreview={() => {
                setSelfiePreview(null);
                setSelfieError(false);
              }}
              onDownloadSelfie={() => {
                if (selfiePreview) downloadSelfieKeepsake(selfiePreview.blob);
              }}
              onShareSelfie={() => {
                if (selfiePreview) {
                  void shareOrDownloadSelfieKeepsake(
                    selfiePreview.blob,
                    walkSession.museumTitle ?? "Our Museum",
                  );
                }
              }}
              onOpenSavedKeepsake={(mediaId) => {
                void handleOpenSavedKeepsake(mediaId);
              }}
            />
          </Suspense>
        )}
      </div>
      )}

      {/* Unified Menu Sheet (Section 8.2, R-161, R-162) */}
      <HudMenuSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        locale={locale}
        onChangeLocale={setLocale}
        cameraMode={cameraMode}
        onSelectCameraMode={handleSelectCameraMode}
        lookSensitivity={lookSensitivity}
        onChangeLookSensitivity={handleChangeLookSensitivity}
        canUsePointerLock={viewport.canUsePointerLock}
        pointerLocked={pointerLocked}
        onRequestPointerLock={handleRequestPointerLock}
        muted={muted}
        onChangeMuted={handleSetMuted}
        audioVolume={audioVolume}
        onChangeAudioVolume={handleChangeAudioVolume}
        graphicsPreference={graphicsPreference}
        onChangeGraphicsPreference={handleChangeGraphicsPreference}
        characterBase={characterBase}
        onSelectCharacter={handleSelectCharacter}
        onOpenCharacterCustomizer={() => {
          inputRef.current.clearAll();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setCharacterModalOpen(true);
        }}
        hasGuestbook={Boolean(walkSession)}
        guestbookCount={guestbookEntries.length}
        onOpenGuestbook={handleOpenGuestbookModal}
        mpState={walkSession?.multiplayer ? mpState : null}
        voiceState={voiceState}
        selfieCapturing={selfieCapturing}
        savedKeepsakes={savedKeepsakes}
        onOpenKeepsakes={() => setKeepsakesOpen(true)}
        onCaptureSelfie={() => {
          void handleCaptureSelfie();
        }}
        onRequestFollow={() => {
          mpClientRef.current?.requestFollow();
        }}
        onStopFollow={() => {
          mpClientRef.current?.stopFollow();
        }}
        onOpenReactions={handleOpenReactions}
        onOpenGuide={() => {
          inputRef.current.clearAll();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setWalkGuideOpen(true);
        }}
        onSendEmote={(emoteId: MuseumEmoteId) => {
          handleTriggerLocalEmote(emoteId);
        }}
        onSendHeart={() => {
          handleTriggerLocalEmote("heart");
          mpClientRef.current?.sendHeart();
        }}
        onSetPtt={(active) => {
          ensureAudioUnlocked();
          void voiceClientRef.current?.setPushToTalk(active);
        }}
        onDisconnectVoice={() => {
          void voiceClientRef.current?.disconnect();
        }}
        onToggleVoiceMute={() => {
          ensureAudioUnlocked();
          void voiceClientRef.current?.toggleMute();
        }}
        onOpenMusic={() => {
          inputRef.current.clearAll();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setMusicOpen(true);
        }}
        onOpenShare={
          walkSession?.viewerAccessRole === "owner" && walkSession.museumId
            ? () => {
                inputRef.current.clearAll();
                if (document.pointerLockElement) document.exitPointerLock?.();
                setShareDialogOpen(true);
              }
            : undefined
        }
        shareCompactFallbackOnly={Boolean(walkSession?.multiplayer && mpState)}
      />

      {/* Shared Music — Entering Join Card (Section 10: bottom center once 3D scene is ready) */}
      {!hideHudForCapture &&
        hudRevealed &&
        !musicOpen &&
        !overlayBlocksAutoHide &&
        viewerMusic.songs.length > 0 &&
        viewerMusic.settings.startOnEnter &&
        !viewerMusic.snapshot.joined &&
        !viewerMusic.snapshot.declinedJoin && (
          <Suspense fallback={null}>
            <MusicJoinCard
              locale={locale}
              coverUrl={viewerMusic.firstTrackCoverUrl}
              onJoin={() => {
                ensureAudioUnlocked();
                viewerMusic.joinMusic();
              }}
              onNotNow={() => viewerMusic.declineJoin()}
            />
          </Suspense>
        )}

      {/* Shared Music — Top-Center Non-Blocking Notices ("Now playing: {title}" & headphones hint) */}
      {!hideHudForCapture &&
        (viewerMusic.nowPlayingNoticeTitle || viewerMusic.snapshot.showHeadphonesNotice) && (
          <Suspense fallback={null}>
            <MusicTopNotices
              locale={locale}
              nowPlayingTitle={viewerMusic.nowPlayingNoticeTitle}
              nowPlayingNonce={viewerMusic.snapshot.nowPlayingNoticeNonce}
              showHeadphonesNotice={viewerMusic.snapshot.showHeadphonesNotice}
              onClearNowPlaying={viewerMusic.clearNowPlayingNotice}
              onClearHeadphones={viewerMusic.clearHeadphonesNotice}
            />
          </Suspense>
        )}

      {/* Shared Music Panel (Player Mode — Sections 4, 5, 6, 8, 9, 12) */}
      {musicOpen && (
        <Suspense fallback={null}>
          <MusicPanel
            open={musicOpen}
            mode="player"
            locale={locale}
            isOwner={isMusicOwner}
            canControl={viewerMusic.canControl}
            reconnecting={mpState?.status === "reconnecting"}
            songs={viewerMusic.songs}
            settings={viewerMusic.settings}
            playerSnapshot={viewerMusic.snapshot}
            uploadBatch={viewerMusic.uploadBatch}
            duplicateCount={viewerMusic.duplicateCount}
            deletedUndoVisible={viewerMusic.deletedUndoVisible}
            onClose={() => setMusicOpen(false)}
            onAddFiles={(files) => void viewerMusic.addFiles(files)}
            onCancelUpload={viewerMusic.cancelUpload}
            onRetryFailedUploads={viewerMusic.retryFailedUploads}
            onTapSong={viewerMusic.tapSong}
            onPlayNext={viewerMusic.playNext}
            onRenameSong={(songId, title, artist) =>
              void viewerMusic.renameSong(songId, title, artist)
            }
            onReorderSongs={(orderedIds) => void viewerMusic.reorderSongs(orderedIds)}
            onDeleteSong={(songId) => void viewerMusic.deleteSong(songId)}
            onUndoDelete={() => void viewerMusic.undoDelete()}
            onUpdateSettings={(patch) => void viewerMusic.updateSettings(patch)}
            onTogglePlayPause={viewerMusic.togglePlayPause}
            onPrevious={viewerMusic.previous}
            onNext={viewerMusic.next}
            onSeek={viewerMusic.seek}
            onToggleShuffle={viewerMusic.toggleShuffle}
            onCycleRepeat={viewerMusic.cycleRepeat}
            onSetVolume={viewerMusic.setVolume}
            onToggleMute={viewerMusic.toggleMute}
            onPauseForMe={viewerMusic.pauseForMe}
            onRejoin={viewerMusic.rejoinMusic}
          />
        </Suspense>
      )}

      {/* Owner Share Dialog inside Museum Viewer (Section 9) */}
      {walkSession?.viewerAccessRole === "owner" && walkSession.museumId && shareDialogOpen && (
        <Suspense fallback={null}>
          <ShareMuseumDialog
            open={shareDialogOpen}
            locale={locale}
            museumId={walkSession.museumId}
            onClose={() => setShareDialogOpen(false)}
          />
        </Suspense>
      )}

      {/* Phase 10 Reopenable Walk Guide Sheet (Sections 2.5 & 3.3 — lazy loaded) */}
      {walkGuideOpen && (
        <Suspense fallback={null}>
          <WalkGuideModal
            open={walkGuideOpen}
            onClose={() => setWalkGuideOpen(false)}
            locale={locale}
            isTouch={viewport.isCoarsePointer}
          />
        </Suspense>
      )}

      {/* Phase 9 Compact Reactions Bottom Sheet (Section 8.3) */}
      <ReactionsSheet
        open={reactionsOpen}
        onClose={() => setReactionsOpen(false)}
        locale={locale}
        activeEmote={activeLocalEmote}
        holdStatus={mpState?.holdState.status ?? "idle"}
        holdDisabledReason={holdDisabledReason}
        onTriggerEmote={handleTriggerLocalEmote}
        onTriggerHoldHands={handleTriggerHoldHands}
      />

      {/* Phase 9 Walk Character Customizer Modal (Section 7.4) */}
      {characterModalOpen && (
        <div
          className="om-avatar-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t(locale, "avatar.yourCharacter")}
        >
          <div className="om-avatar-modal-frame">
            <Suspense fallback={null}>
              <CharacterCustomizer
                locale={locale}
                mode="creator"
                initialValue={localAvatar}
                onClose={() => setCharacterModalOpen(false)}
                onConfirm={handleSaveCustomAvatar}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Phase 7 Persistent Guestbook Wall companion modal */}
      {walkSession && guestbookOpen && (
        <Suspense fallback={null}>
          <GuestbookModal
            locale={locale}
            entries={guestbookEntries}
            allowGuestbook={allowGuestbook}
            viewerRole={walkSession.guestbookActions?.viewerRole ?? "preview"}
            canSubmit={Boolean(walkSession.guestbookActions?.submitEntry)}
            submitting={guestbookSubmitting}
            deletingId={guestbookDeletingId}
            errorMessage={guestbookError}
            wallPage={guestbookWallPage}
            onChangeWallPage={setGuestbookWallPage}
            onClose={() => {
              setGuestbookOpen(false);
              setGuestbookError(null);
            }}
            onSubmitEntry={async (noteText, noteColor) => {
              const submit = walkSession.guestbookActions?.submitEntry;
              const gbSlot = walkSession.layout.slots.find((s) => s.special === "guestbook");
              if (!submit || !gbSlot) return false;
              setGuestbookSubmitting(true);
              setGuestbookError(null);
              try {
                const res = await submit(gbSlot.id, noteText, noteColor);
                if (res.ok) {
                  setGuestbookEntries(res.guestbookEntries);
                  return true;
                }
                if (res.code === "GUESTBOOK_DISABLED") {
                  setAllowGuestbook(false);
                  setGuestbookError(t(locale, "guestbook.errDisabled"));
                } else if (res.code === "GUESTBOOK_FULL") {
                  setGuestbookError(t(locale, "guestbook.errFull"));
                } else if (res.code === "RATE_LIMITED") {
                  setGuestbookError(t(locale, "guestbook.errRateLimited"));
                } else if (
                  res.code === "INVALID_GUESTBOOK_TEXT" ||
                  res.code === "GUESTBOOK_TEXT_TOO_LONG"
                ) {
                  setGuestbookError(t(locale, "guestbook.errInvalid"));
                } else {
                  setGuestbookError(t(locale, "guestbook.errGeneric"));
                }
                return false;
              } finally {
                setGuestbookSubmitting(false);
              }
            }}
            onDeleteEntry={
              walkSession.guestbookActions?.deleteEntry
                ? async (entryId) => {
                    const del = walkSession.guestbookActions?.deleteEntry;
                    if (!del) return;
                    setGuestbookDeletingId(entryId);
                    setGuestbookError(null);
                    try {
                      const res = await del(entryId);
                      if (res.ok) {
                        setGuestbookEntries(res.guestbookEntries);
                      } else {
                        setGuestbookError(t(locale, "guestbook.errGeneric"));
                      }
                    } finally {
                      setGuestbookDeletingId(null);
                    }
                  }
                : undefined
            }
            onToggleAllowGuestbook={
              walkSession.guestbookActions?.toggleAllowGuestbook
                ? async (allow) => {
                    const toggle = walkSession.guestbookActions?.toggleAllowGuestbook;
                    if (!toggle) return;
                    const res = await toggle(allow);
                    if (res.ok) {
                      setAllowGuestbook(res.allowGuestbook);
                    } else {
                      setGuestbookError(t(locale, "guestbook.errGeneric"));
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* Phase 9 Part B9 close-up sculpture/architectural feature inspection placard */}
      {walkSession && inspectedPlacement && (
        <SculptureCloserModal
          model={inspectedPlacement.model}
          locale={locale}
          orbitRef={inspectOrbitRef}
          onClose={handleCloseInspection}
        />
      )}

      {/* Phase 3/4 "Look Closer" artwork detail modal (EN + AR RTL, accessible, pauses walk controls) */}
      {walkSession && lookCloser && (
        <Suspense fallback={null}>
          <LookCloserModal
            context={lookCloser}
            locale={locale}
            themeFrames={walkSession.themeFrames}
            mediaResolver={walkSession.mediaResolver}
            onClose={handleCloseLookCloser}
            onToggleVideoPlay={handleToggleVideoPlay}
            onToggleVideoMute={handleToggleVideoMute}
            getVideoSrc={(id) => artworkBridgeRef.current?.getVideoSrc(id) ?? null}
            onNavigateArtwork={placedArtworksCount > 1 ? handleNavigateLookCloser : undefined}
            onVoiceNotePlayingChange={setVoiceNotePlaying}
            onModalVideoUnmutedPlayingChange={setModalVideoUnmutedPlaying}
            onPointAtArtwork={
              walkSession.multiplayer && mpState?.status === "connected"
                ? (artworkId) => {
                    const alreadyPointed = mpState.pointedArtwork?.artworkId === artworkId;
                    mpClientRef.current?.pointArtwork(alreadyPointed ? null : artworkId);
                  }
                : undefined
            }
            isPointed={mpState?.pointedArtwork?.artworkId === lookCloser.artwork.id}
          />
        </Suspense>
      )}
    </div>
  );

  if (perfFlags.enabled) {
    return (
      <Profiler
        id="WalkDemo"
        onRender={(_id, _phase, actualDuration) => {
          reactProfilerStatsRef.current.commits += 1;
          reactProfilerStatsRef.current.totalMs += actualDuration;
        }}
      >
        {rootContent}
      </Profiler>
    );
  }
  return rootContent;
}
