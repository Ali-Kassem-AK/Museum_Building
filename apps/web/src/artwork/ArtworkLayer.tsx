import {
  memo,
  type MutableRefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MuseumArtwork, MuseumLayout, ThemePack } from "@our-museum/shared";
import type { BoxInstanceSpec } from "../walk/generatedLayoutMeshData.js";
import {
  downscaleCanvasToMaxEdge,
  getQualityTierConfig,
  type QualityTier,
} from "../walk/qualityTier.js";
import type { WalkStepSnapshot } from "../walk/walkController.js";
import {
  buildArtworkSceneData,
  getFrameStyleKeysPresent,
  type CinemaScreenSpec,
  type PlacedArtworkSpec,
} from "./artworkLayout.js";
import { decodeBlurHash } from "./blurhash.js";
import {
  createProceduralVideoBlobUrl,
  renderProceduralArtworkCanvas,
} from "./demoArtworks.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";
import type { FrameStyleKey, ThemeFrameEntry } from "./frameStyles.js";
import {
  TextureStreamManager,
  type DisposableTextureHandle,
  type FrustumPlaneLike,
  type StreamableArtworkEntry,
  type TextureQualityTier,
  type TextureStreamStats,
} from "./textureStreamer.js";
import {
  VideoPlaybackManager,
  type ManagedVideoEntry,
  type ManagedVideoSurface,
  type VideoErrorReason,
  type VideoItemSnapshot,
  type VideoManagerStats,
  type VideoSurfaceCreateResult,
} from "./videoManager.js";

const POOLED_SPOTLIGHT_COUNT = 3;
const STREAM_TICK_INTERVAL_SEC = 0.12;
const MAX_PICK_DISTANCE_M = 18.0;
const VIDEO_READINESS_TIMEOUT_MS = 20_000;
const MAX_HIGHRES_UPLOADS_PER_FRAME = 1;

export function makeCinemaSurfaceId(artworkId: string): string {
  return `cinema:${artworkId}`;
}

export interface VideoDiagnosticDetail {
  id: string;
  artworkId: string;
  isCinemaScreen: boolean;
  state: string;
  muted: boolean;
  errorReason: VideoErrorReason;
  hasSurface: boolean;
  distanceM: number;
  currentTime: number;
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  paused: boolean;
}

export interface ArtworkSystemBridge {
  /** Raycasts from viewport client coordinates to detect a deliberate tap on an artwork or cinema screen. */
  pickArtworkAtClientPoint: (clientX: number, clientY: number) => boolean;
  /** Programmatically open Look Closer for an artwork id (useful for HUD controls & diagnostics). */
  openArtworkById: (artworkId: string) => boolean;
  /** Toggle play/pause on a managed video artwork or cinema screen. */
  toggleVideoPlay: (artworkId: string) => boolean;
  /** Toggle mute/unmute on a managed video artwork or cinema screen. */
  toggleVideoMute: (artworkId: string) => boolean;
  /** Clear manual play lock when Look Closer closes. */
  clearManualVideoPlay: (artworkId: string) => void;
  /** Returns active Blob/object URL for a currently prepared video element (for Look Closer sync). */
  getVideoSrc: (artworkId: string) => string | null;
  /** Returns latest live snapshot for a specific video id. */
  getVideoItem: (artworkId: string) => VideoItemSnapshot | null;
  /** Live diagnostics for window.__WALK_DIAGNOSTICS__ and automated profiling. */
  getDiagnostics: () => ArtworkDiagnosticsSnapshot;
}

export interface ArtworkDiagnosticsSnapshot {
  placedArtworkCount: number;
  imageArtworkCount: number;
  videoArtworkCount: number;
  frameStylesUsed: FrameStyleKey[];
  cinemaPresent: boolean;
  cinemaHasVideo: boolean;
  pooledSpotlightsActive: number;
  streaming: TextureStreamStats;
  video: VideoManagerStats;
  nearestVideo: VideoItemSnapshot | null;
  videoDetails: VideoDiagnosticDetail[];
  lastVideoFetchError: string | null;
  /** Effective WebGL texture upload & capability telemetry (Phase 12). */
  rendererLimits: {
    maxTextureSize: number;
    maxAnisotropy: number;
    appliedAnisotropy: number;
    isWebGL2: boolean;
    avgUploadMs: number;
    pendingUploads: number;
    cacheHits: number;
    cacheMisses: number;
    cacheBytes: number;
  };
  /** Map of artworkId -> current texture quality tier for verification. */
  sampleTiers: Record<string, TextureQualityTier>;
}

/**
 * Managed GPU texture wrapper ensuring deterministic `THREE.Texture.dispose()` AND
 * immediate release of backing `HTMLCanvasElement` memory so long sessions stay flat.
 */
interface ManagedThreeTexture extends DisposableTextureHandle {
  texture: THREE.Texture;
  pixelWidth: number;
  pixelHeight: number;
  gpuBytes: number;
}

interface PendingTextureUpload {
  artId: string;
  tier: TextureQualityTier;
  handle: ManagedThreeTexture;
  withinBlurhashRadius: boolean;
}

function createManagedTextureHandle(
  texture: THREE.Texture,
  pixelWidth: number,
  pixelHeight: number,
  hasMipmaps: boolean,
  backingCanvas?: HTMLCanvasElement | null,
): ManagedThreeTexture {
  const gpuBytes = Math.round(pixelWidth * pixelHeight * 4 * (hasMipmaps ? 1.3333 : 1));
  let disposed = false;
  return {
    id: texture.id,
    texture,
    pixelWidth,
    pixelHeight,
    gpuBytes,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        texture.dispose();
      } catch {
        // Ignore WebGL context-lost dispose errors
      }
      if (backingCanvas) {
        // Release 2D canvas backing RAM immediately on eviction/dispose
        backingCanvas.width = 0;
        backingCanvas.height = 0;
      }
    },
  };
}

interface InstancedBoxLayerProps {
  items: readonly BoxInstanceSpec[];
  roughness: number;
  metalness: number;
  useLambert?: boolean;
}

function ArtworkInstancedBoxes({
  items,
  roughness,
  metalness,
  useLambert = false,
}: InstancedBoxLayerProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const material = useMemo(
    () =>
      useLambert
        ? new THREE.MeshLambertMaterial({ color: "#ffffff" })
        : new THREE.MeshStandardMaterial({
            color: "#ffffff",
            roughness,
            metalness,
          }),
    [roughness, metalness, useLambert],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i]!;
      dummy.position.set(it.position[0], it.position[1], it.position[2]);
      dummy.rotation.set(0, it.rotationYRad, 0);
      dummy.scale.set(it.scale[0], it.scale[1], it.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(it.color);
      mesh.setColorAt(i, color);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [items, geometry, material]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      key={items.length}
      name="artwork_instanced_boxes"
      ref={meshRef}
      args={[undefined, undefined, items.length]}
      geometry={geometry}
      material={material}
    />
  );
}

/**
 * Single-draw-call instanced soft translucent spotlight cones aimed from each artwork's
 * overhead lamp head down onto its canvas.
 */
function InstancedSpotlightCones({ placed }: { placed: readonly PlacedArtworkSpec[] }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const coneItems = useMemo(() => placed.filter((p) => p.hasOverheadLamp), [placed]);
  const geometry = useMemo(() => new THREE.ConeGeometry(1, 1, 10, 1, true), []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#FFF6E4",
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        side: THREE.FrontSide,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || coneItems.length === 0) return;

    const dummy = new THREE.Object3D();
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, -1, 0);
    const quat = new THREE.Quaternion();

    for (let i = 0; i < coneItems.length; i += 1) {
      const sp = coneItems[i]!.spotlight;
      from.set(sp.fixturePosition[0], sp.fixturePosition[1], sp.fixturePosition[2]);
      to.set(sp.targetPosition[0], sp.targetPosition[1], sp.targetPosition[2]);
      dir.subVectors(to, from);
      const len = Math.max(0.25, sp.coneLength);
      dir.normalize();
      quat.setFromUnitVectors(up, dir);

      dummy.position.set(sp.conePosition[0], sp.conePosition[1], sp.conePosition[2]);
      dummy.quaternion.copy(quat);
      dummy.scale.set(sp.coneRadius, len, sp.coneRadius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }

    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
  }, [coneItems, geometry, material]);

  if (coneItems.length === 0) return null;

  return (
    <instancedMesh
      key={coneItems.length}
      name="artwork_spotlight_cones"
      ref={meshRef}
      args={[undefined, undefined, coneItems.length]}
      geometry={geometry}
      material={material}
    />
  );
}

function createBlurHashThreeTexture(artwork: MuseumArtwork): ManagedThreeTexture {
  const w = 24;
  const h = 24;
  const pixels = decodeBlurHash(artwork.media.blurhash, w, h);
  const tex = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return createManagedTextureHandle(tex, w, h, false, null);
}

function createCanvasThreeTexture(
  canvas: HTMLCanvasElement,
  options: {
    allowMipmaps: boolean;
    anisotropy: number;
  },
): ManagedThreeTexture {
  const w = Math.max(1, canvas.width);
  const h = Math.max(1, canvas.height);
  const canMipmap =
    options.allowMipmaps || (THREE.MathUtils.isPowerOfTwo(w) && THREE.MathUtils.isPowerOfTwo(h));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = canMipmap;
  tex.minFilter = canMipmap ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, options.anisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return createManagedTextureHandle(tex, w, h, canMipmap, canvas);
}

/**
 * Decodes an image Blob using off-main-thread `createImageBitmap` (with EXIF orientation
 * applied and high-quality capping strictly <= maxEdgePx without ever upscaling), blitting
 * cleanly into a Canvas so all WebGL2/WebGL1 drivers render upright with zero `UNPACK_FLIP_Y`
 * spec warnings and `ImageBitmap` resources are closed immediately.
 */
async function decodeImageBlobToCanvas(
  blob: Blob,
  maxEdgePx: number,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (typeof document === "undefined") {
    throw new Error("Document unavailable for image decode");
  }

  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    } catch {
      try {
        bitmap = await createImageBitmap(blob);
      } catch {
        bitmap = null;
      }
    }

    if (bitmap) {
      try {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const srcW = Math.max(1, bitmap.width);
        const srcH = Math.max(1, bitmap.height);
        const maxDim = Math.max(srcW, srcH);

        if (maxDim <= maxEdgePx) {
          const canvas = document.createElement("canvas");
          canvas.width = srcW;
          canvas.height = srcH;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("2D canvas context unavailable");
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(bitmap, 0, 0, srcW, srcH);
          return canvas;
        }

        const scale = maxEdgePx / maxDim;
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        // Attempt native high-quality resize inside createImageBitmap first
        let resizedBitmap: ImageBitmap | null = null;
        try {
          resizedBitmap = await createImageBitmap(bitmap, {
            resizeWidth: targetW,
            resizeHeight: targetH,
            resizeQuality: "high",
          });
        } catch {
          resizedBitmap = null;
        }

        if (resizedBitmap) {
          try {
            if (signal?.aborted) {
              throw new DOMException("Aborted", "AbortError");
            }
            const canvas = document.createElement("canvas");
            canvas.width = resizedBitmap.width;
            canvas.height = resizedBitmap.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("2D canvas context unavailable");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(resizedBitmap, 0, 0);
            return canvas;
          } finally {
            resizedBitmap.close();
          }
        }

        // Fallback: blit to canvas and run stepped 2x high-quality downscale
        const fullCanvas = document.createElement("canvas");
        fullCanvas.width = srcW;
        fullCanvas.height = srcH;
        const fctx = fullCanvas.getContext("2d");
        if (!fctx) throw new Error("2D canvas context unavailable");
        fctx.drawImage(bitmap, 0, 0, srcW, srcH);
        const scaled = downscaleCanvasToMaxEdge(fullCanvas, maxEdgePx);
        if (scaled !== fullCanvas) {
          fullCanvas.width = 0;
          fullCanvas.height = 0;
        }
        return scaled;
      } finally {
        bitmap.close();
      }
    }
  }

  // Fallback path for environments without createImageBitmap
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const el = new Image();
      const onAbort = () => {
        el.onload = null;
        el.onerror = null;
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      el.onload = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve(el);
      };
      el.onerror = () => {
        signal?.removeEventListener("abort", onAbort);
        reject(new Error("Image decode failed"));
      };
      el.src = url;
    });
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const srcW = Math.max(1, img.naturalWidth || img.width);
    const srcH = Math.max(1, img.naturalHeight || img.height);
    const canvas = document.createElement("canvas");
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    ctx.drawImage(img, 0, 0, srcW, srcH);
    const scaled = downscaleCanvasToMaxEdge(canvas, maxEdgePx);
    if (scaled !== canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    return scaled;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createCinemaEmptyFallbackTexture(anisotropy: number): ManagedThreeTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 288;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 512, 288);
  grad.addColorStop(0, "#1E182B");
  grad.addColorStop(1, "#322645");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 288);

  ctx.strokeStyle = "rgba(255, 224, 236, 0.25)";
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 252);

  ctx.fillStyle = "#F5DCE6";
  ctx.font = "bold 24px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Cinema Room", 256, 132);

  ctx.fillStyle = "rgba(245, 220, 230, 0.72)";
  ctx.font = "16px sans-serif";
  ctx.fillText("No video assigned yet", 256, 166);

  return createCanvasThreeTexture(canvas, { allowMipmaps: false, anisotropy });
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isNetworkConstrained(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!conn) return false;
  return (
    Boolean(conn.saveData) ||
    conn.effectiveType === "slow-2g" ||
    conn.effectiveType === "2g" ||
    conn.effectiveType === "3g"
  );
}

export interface ArtworkLayerProps {
  layout: MuseumLayout;
  artworks: readonly MuseumArtwork[];
  themePack?: ThemePack | null;
  themeFrames?: readonly ThemeFrameEntry[];
  themeDefaultFrameId?: string;
  spotlightColor?: string;
  /** Unified quality tier controlling texture caps, anisotropy, GPU budgets, and Lambert materials. */
  qualityTier?: QualityTier;
  /** Adaptive shadow toggle (disables pooled dynamic spotlights when frame rate drops). */
  shadowsEnabled?: boolean;
  /** When true, suppresses legacy overhead spotlight canister fixtures (theme renders light-pool decals). */
  hideOverheadSpotlights?: boolean;
  /** Optional Phase 4/5/12 media resolver (loads real local/remote media Blobs instead of procedural demo art). */
  mediaResolver?: ArtworkMediaResolver;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  bridgeRef: MutableRefObject<ArtworkSystemBridge | null>;
  onSelectArtwork: (artwork: MuseumArtwork, isCinemaScreen: boolean) => void;
  onNearbyVideoChange: (nearest: VideoItemSnapshot | null, artwork: MuseumArtwork | null) => void;
  onUnmutedVideoPlayingChange?: (playing: boolean) => void;
}

export const ArtworkLayer = memo(function ArtworkLayer({
  layout,
  artworks,
  themePack,
  themeFrames,
  themeDefaultFrameId,
  spotlightColor = "#FFF6E8",
  qualityTier = "high",
  shadowsEnabled = true,
  hideOverheadSpotlights = false,
  mediaResolver,
  walkStateRef,
  bridgeRef,
  onSelectArtwork,
  onNearbyVideoChange,
  onUnmutedVideoPlayingChange,
}: ArtworkLayerProps) {
  const { camera, gl, size } = useThree();
  const qualityConfig = getQualityTierConfig(qualityTier);
  const useLambert = qualityConfig.useLambertMaterials;
  const enableDynamicSpotlights = qualityConfig.enableDynamicSpotlights && shadowsEnabled;

  // Keep live quality refs so adaptive tier shifts update budgets cleanly WITHOUT tearing down
  // TextureStreamManager or flashing BlurHash placeholders!
  const qualityConfigRef = useRef(qualityConfig);
  qualityConfigRef.current = qualityConfig;

  const [contextRestoreNonce, setContextRestoreNonce] = useState(0);

  // Listen for WebGL context restoration so all artwork textures reload smoothly from cache
  useEffect(() => {
    const dom = gl.domElement;
    if (!dom) return;
    const onRestored = () => {
      setContextRestoreNonce((n) => n + 1);
    };
    dom.addEventListener("webglcontextrestored", onRestored, false);
    return () => {
      dom.removeEventListener("webglcontextrestored", onRestored, false);
    };
  }, [gl]);

  // Drop volatile in-memory media Blob cache when leaving the gallery
  useEffect(() => {
    return () => {
      mediaResolver?.clearVolatileCache?.();
    };
  }, [mediaResolver]);

  const sceneData = useMemo(
    () =>
      buildArtworkSceneData({
        layout,
        artworks,
        themePack,
        themeFrames,
        themeDefaultFrameId,
        spotlightColor,
      }),
    [layout, artworks, themePack, themeFrames, themeDefaultFrameId, spotlightColor],
  );

  // Shared unit PlaneGeometry reused across EVERY artwork & cinema screen (zero geometry duplication)
  const sharedPlaneGeometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const sharedCinemaBezelGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const sharedCinemaBezelMaterial = useMemo(
    () =>
      useLambert
        ? new THREE.MeshLambertMaterial({ color: "#1B1624" })
        : new THREE.MeshStandardMaterial({
            color: "#1B1624",
            roughness: 0.55,
            metalness: 0.25,
          }),
    [useLambert],
  );

  useEffect(() => {
    return () => {
      sharedPlaneGeometry.dispose();
      sharedCinemaBezelGeometry.dispose();
      sharedCinemaBezelMaterial.dispose();
    };
  }, [sharedPlaneGeometry, sharedCinemaBezelGeometry, sharedCinemaBezelMaterial]);

  const cinemaSurfaceId = sceneData.cinemaScreen?.artwork
    ? makeCinemaSurfaceId(sceneData.cinemaScreen.artwork.id)
    : "__cinema_empty__";

  const artworkBySurfaceId = useMemo(() => {
    const map = new Map<string, MuseumArtwork>();
    for (const p of sceneData.placedArtworks) {
      map.set(p.artwork.id, p.artwork);
    }
    if (sceneData.cinemaScreen?.artwork) {
      map.set(
        makeCinemaSurfaceId(sceneData.cinemaScreen.artwork.id),
        sceneData.cinemaScreen.artwork,
      );
    }
    return map;
  }, [sceneData]);

  // Imperative refs to per-artwork surface meshes & materials
  const surfaceMeshMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const surfaceMatMapRef = useRef<Map<string, THREE.MeshBasicMaterial>>(new Map());
  const videoPosterTexMapRef = useRef<Map<string, ManagedThreeTexture>>(new Map());
  const videoBlobUrlMapRef = useRef<Map<string, string>>(new Map());
  const cinemaEmptyTexRef = useRef<ManagedThreeTexture | null>(null);

  // Paced high-res upload queue (applies at most 1 high-res texture per frame to avoid spikes)
  const pendingUploadsRef = useRef<Map<string, PendingTextureUpload>>(new Map());
  const uploadDurationTotalRef = useRef(0);
  const uploadDurationSamplesRef = useRef(0);

  // Pooled real Three.js SpotLights (3 shadow-less lights dynamically aimed at nearest artworks)
  const spotLightRefs = useRef<Array<THREE.SpotLight | null>>([]);
  const spotTargetRefs = useRef<Array<THREE.Object3D | null>>([]);
  const activeSpotCountRef = useRef(0);

  // Streaming & Video managers + zero-allocation reusable math objects for useFrame
  const streamManagerRef = useRef<TextureStreamManager<ManagedThreeTexture> | null>(null);
  const videoManagerRef = useRef<VideoPlaybackManager<THREE.VideoTexture> | null>(null);
  const lastNearbyVideoKeyRef = useRef<string>("");
  const tickAccumRef = useRef(STREAM_TICK_INTERVAL_SEC);
  const emaFrameMsRef = useRef(16.7);
  const prevPlayerPosRef = useRef<{ x: number; z: number } | null>(null);
  const scratchCamPosRef = useRef(new THREE.Vector3());
  const scratchCamForwardRef = useRef(new THREE.Vector3());
  const scratchProjScreenRef = useRef(new THREE.Matrix4());
  const scratchFrustumRef = useRef(new THREE.Frustum());
  const scratchPlanesRef = useRef<FrustumPlaneLike[]>(
    Array.from({ length: 6 }, () => ({ normal: [0, 0, 0], constant: 0 })),
  );

  const onSelectRef = useRef(onSelectArtwork);
  const onNearbyVideoRef = useRef(onNearbyVideoChange);
  const onUnmutedVideoPlayingRef = useRef(onUnmutedVideoPlayingChange);
  const lastUnmutedPlayingRef = useRef(false);
  onSelectRef.current = onSelectArtwork;
  onNearbyVideoRef.current = onNearbyVideoChange;
  onUnmutedVideoPlayingRef.current = onUnmutedVideoPlayingChange;

  // Allocate one faithful unlit, fog-immune material per artwork surface (Section 7):
  // - toneMapped: false -> preserves original sRGB photographic contrast & colors without ACES desaturation
  // - fog: false        -> prevents foggy themes (cherry-blossom-garden, starry-night) from washing out photos
  // - transparent       -> preserves alpha channel on transparent PNG/WebP artworks
  const artworkMaterials = useMemo(() => {
    const mats = new Map<string, THREE.MeshBasicMaterial>();
    for (const p of sceneData.placedArtworks) {
      const hasAlpha = Boolean(p.artwork.media.hasAlpha);
      mats.set(
        p.artwork.id,
        new THREE.MeshBasicMaterial({
          color: p.blurhashHex,
          toneMapped: false,
          fog: false,
          transparent: hasAlpha,
          alphaTest: hasAlpha ? 0.01 : 0,
        }),
      );
    }
    if (sceneData.cinemaScreen) {
      const cId = sceneData.cinemaScreen.artwork
        ? makeCinemaSurfaceId(sceneData.cinemaScreen.artwork.id)
        : "__cinema_empty__";
      mats.set(
        cId,
        new THREE.MeshBasicMaterial({
          color: "#ffffff",
          toneMapped: false,
          fog: false,
        }),
      );
    }
    return mats;
  }, [sceneData]);

  useEffect(() => {
    surfaceMatMapRef.current = artworkMaterials;
    return () => {
      for (const mat of artworkMaterials.values()) {
        mat.map = null;
        mat.dispose();
      }
    };
  }, [artworkMaterials]);

  // Empty cinema screen fallback texture
  useEffect(() => {
    const cs = sceneData.cinemaScreen;
    if (cs && !cs.artwork) {
      const aniso = Math.min(
        gl.capabilities.getMaxAnisotropy(),
        qualityConfigRef.current.maxAnisotropy,
      );
      const handle = createCinemaEmptyFallbackTexture(aniso);
      cinemaEmptyTexRef.current = handle;
      const mat = artworkMaterials.get("__cinema_empty__");
      if (mat && handle) {
        mat.map = handle.texture;
        mat.needsUpdate = true;
      }
      return () => {
        if (mat) {
          mat.map = null;
          mat.needsUpdate = true;
        }
        handle?.dispose();
        cinemaEmptyTexRef.current = null;
      };
    }
    return undefined;
  }, [sceneData.cinemaScreen, artworkMaterials, gl]);

  // Lightweight live config updater when adaptive qualityTier changes (ZERO texture teardown/flashing!)
  useEffect(() => {
    const sm = streamManagerRef.current;
    const cfg = getQualityTierConfig(qualityTier);
    const unloadScale = cfg.unloadDistanceScale;
    const appliedAniso = Math.min(gl.capabilities.getMaxAnisotropy(), cfg.maxAnisotropy);

    if (sm) {
      sm.updateConfig({
        thumbEnterDistM: 15.5 * unloadScale,
        thumbExitDistM: 19.5 * unloadScale,
        full1kEnterDistM: 7.5 * unloadScale,
        full1kExitDistM: 10.5 * unloadScale,
        maxConcurrentDownloads: cfg.maxConcurrentArtworkDownloads,
        maxConcurrentDecodes: cfg.maxConcurrentArtworkDecodes,
        maxGpuBudgetBytes: cfg.artworkGpuBudgetMB * 1024 * 1024,
        maxHighResArtworks: cfg.maxHighResArtworks,
        maxThumbArtworks: cfg.maxThumbArtworks,
        maxFullEdgePx: cfg.maxArtworkTexturePx,
      });
    }

    // Update anisotropy smoothly on already-loaded textures without re-decoding
    for (const mat of surfaceMatMapRef.current.values()) {
      const tex = mat.map;
      if (tex && tex.generateMipmaps && tex.anisotropy !== appliedAniso) {
        tex.anisotropy = appliedAniso;
        tex.needsUpdate = true;
      }
    }
  }, [qualityTier, gl]);

  // Initialize TextureStreamManager (images) and VideoPlaybackManager (wall videos + cinema screen)
  useEffect(() => {
    const posterMap = videoPosterTexMapRef.current;
    const blobUrlMap = videoBlobUrlMapRef.current;
    const pendingUploads = pendingUploadsRef.current;
    pendingUploads.clear();
    uploadDurationTotalRef.current = 0;
    uploadDurationSamplesRef.current = 0;

    const deviceMaxTex = Math.max(512, gl.capabilities.maxTextureSize || 4096);
    const isWebGL2 = Boolean(gl.capabilities.isWebGL2);
    const getAppliedAniso = () =>
      Math.min(gl.capabilities.getMaxAnisotropy(), qualityConfigRef.current.maxAnisotropy);

    const getOrCreateVideoPoster = (surfaceId: string): ManagedThreeTexture | null => {
      const existing = posterMap.get(surfaceId);
      if (existing) return existing;
      const art = artworkBySurfaceId.get(surfaceId);
      if (!art || typeof document === "undefined") return null;
      const canvas = renderProceduralArtworkCanvas(art, "poster");
      const handle = createCanvasThreeTexture(canvas, {
        allowMipmaps: isWebGL2,
        anisotropy: getAppliedAniso(),
      });
      posterMap.set(surfaceId, handle);
      return handle;
    };

    // 1. Screen-space-aware, memory-bounded image progressive texture streamer
    const imageEntries: StreamableArtworkEntry[] = sceneData.placedArtworks
      .filter((p) => p.artwork.media.kind === "image")
      .map((p) => {
        const largeVar = p.artwork.media.variants?.find((v) => v.key === "large");
        const hasMaster = Boolean(p.artwork.media.variants?.some((v) => v.key === "master"));
        return {
          id: p.artwork.id,
          position: p.surfaceCenter,
          worldWidth: p.dimensions.imageWidth,
          worldHeight: p.dimensions.imageHeight,
          wallNormal: p.normal,
          largeWidth: largeVar?.width ?? p.artwork.media.width,
          largeHeight: largeVar?.height ?? p.artwork.media.height,
          hasMaster,
          hasThumb: true,
          hasFull1k: true,
        };
      });

    const initialCfg = qualityConfigRef.current;
    const initialScale = initialCfg.unloadDistanceScale;

    const streamer = new TextureStreamManager<ManagedThreeTexture>({
      entries: imageEntries,
      config: {
        thumbEnterDistM: 15.5 * initialScale,
        thumbExitDistM: 19.5 * initialScale,
        full1kEnterDistM: 7.5 * initialScale,
        full1kExitDistM: 10.5 * initialScale,
        maxConcurrentDownloads: initialCfg.maxConcurrentArtworkDownloads,
        maxConcurrentDecodes: initialCfg.maxConcurrentArtworkDecodes,
        maxGpuBudgetBytes: initialCfg.artworkGpuBudgetMB * 1024 * 1024,
        maxHighResArtworks: initialCfg.maxHighResArtworks,
        maxThumbArtworks: initialCfg.maxThumbArtworks,
        maxFullEdgePx: initialCfg.maxArtworkTexturePx,
      },
      loader: {
        createBlurHashTexture: (artId) => {
          const art = artworkBySurfaceId.get(artId);
          if (!art) return null;
          return createBlurHashThreeTexture(art);
        },
        downloadSource: async (artId, tier, signal) => {
          const art = artworkBySurfaceId.get(artId);
          if (!art) throw new Error(`Artwork not found: ${artId}`);
          // Real network/IndexedDB fetch lives inside the download concurrency slot (never blocking decodes)
          if (mediaResolver?.fetchImageBlob) {
            const variant = tier === "full1k" ? "large" : "thumb";
            const blob = await mediaResolver.fetchImageBlob(art, variant, signal);
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            if (!blob) {
              throw new Error(`Image rendition unavailable: ${artId}/${variant}`);
            }
            return blob;
          }
          if (mediaResolver) {
            // Custom mock mediaResolver without fetchImageBlob: pass artwork to decode step
            return art;
          }
          // Procedural demo mode (no mediaResolver): tiny abortable async delay
          await sleepAbortable(tier === "thumb" ? 12 : 24, signal);
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          return art;
        },
        decodeTexture: async (artId, tier, source, signal) => {
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          const targetCap = Math.min(
            deviceMaxTex,
            tier === "full1k"
              ? qualityConfigRef.current.maxArtworkTexturePx
              : qualityConfigRef.current.maxThumbTexturePx,
          );
          const appliedAniso = getAppliedAniso();

          if (source instanceof Blob) {
            const canvas = await decodeImageBlobToCanvas(source, targetCap, signal);
            if (signal.aborted) {
              canvas.width = 0;
              canvas.height = 0;
              throw new DOMException("Aborted", "AbortError");
            }
            return createCanvasThreeTexture(canvas, {
              allowMipmaps: isWebGL2,
              anisotropy: appliedAniso,
            });
          }

          const art = source as MuseumArtwork;
          if (mediaResolver) {
            const customCanvas = await mediaResolver.loadImageCanvas(art, tier, signal);
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            if (!customCanvas) {
              // NEVER replace a user's real photo with a fake procedural cartoon sunset!
              throw new Error(`Image canvas decode returned null for ${artId}/${tier}`);
            }
            const capped = downscaleCanvasToMaxEdge(customCanvas, targetCap);
            if (capped !== customCanvas) {
              customCanvas.width = 0;
              customCanvas.height = 0;
            }
            return createCanvasThreeTexture(capped, {
              allowMipmaps: isWebGL2,
              anisotropy: appliedAniso,
            });
          }

          const canvas = renderProceduralArtworkCanvas(art, tier, targetCap);
          return createCanvasThreeTexture(canvas, {
            allowMipmaps: isWebGL2,
            anisotropy: appliedAniso,
          });
        },
      },
      callbacks: {
        onApplyTexture: (artId, tier, handle, withinBlurhashRadius) => {
          // Pace BOTH thumb and high-res GPU texture uploads to 1 per frame so weak phones
          // never suffer multi-texture upload stalls while walking.
          if ((tier === "full1k" || tier === "thumb") && handle !== null && withinBlurhashRadius) {
            pendingUploads.set(artId, { artId, tier, handle, withinBlurhashRadius });
            return;
          }
          pendingUploads.delete(artId);
          const mat = surfaceMatMapRef.current.get(artId);
          const mesh = surfaceMeshMapRef.current.get(artId);
          if (mat) {
            mat.map = handle ? handle.texture : null;
            mat.color.set(handle ? "#ffffff" : "#E8D2DA");
            mat.needsUpdate = true;
          }
          if (mesh) {
            mesh.visible = withinBlurhashRadius && handle !== null;
          }
        },
      },
    });
    streamManagerRef.current = streamer;

    // 2. Centralized global video manager (wall video artworks + unique cinema screen, hard max 2 concurrent)
    const videoEntries: ManagedVideoEntry[] = [];
    for (const p of sceneData.placedArtworks) {
      if (p.artwork.media.kind === "video") {
        videoEntries.push({
          id: p.artwork.id,
          position: p.surfaceCenter,
          isCinemaScreen: false,
          hasVideoSource: true,
        });
      }
    }
    if (sceneData.cinemaScreen?.artwork) {
      videoEntries.push({
        id: makeCinemaSurfaceId(sceneData.cinemaScreen.artwork.id),
        position: sceneData.cinemaScreen.screenCenter,
        isCinemaScreen: true,
        hasVideoSource: true,
      });
    }

    let postersDisposed = false;
    for (const ve of videoEntries) {
      const mat = surfaceMatMapRef.current.get(ve.id);
      const art = artworkBySurfaceId.get(ve.id);
      const fallbackPoster = getOrCreateVideoPoster(ve.id);
      if (mat && fallbackPoster) {
        mat.map = fallbackPoster.texture;
        mat.color.set("#ffffff");
        mat.needsUpdate = true;
      }
      if (mediaResolver && art) {
        void mediaResolver.loadImageCanvas(art, "poster").then((customCanvas) => {
          if (postersDisposed || !customCanvas) return;
          const prev = posterMap.get(ve.id);
          const customHandle = createCanvasThreeTexture(customCanvas, {
            allowMipmaps: isWebGL2,
            anisotropy: getAppliedAniso(),
          });
          posterMap.set(ve.id, customHandle);
          const liveMat = surfaceMatMapRef.current.get(ve.id);
          if (liveMat && liveMat.map === prev?.texture) {
            liveMat.map = customHandle.texture;
            liveMat.needsUpdate = true;
          }
          prev?.dispose();
        });
      }
    }

    const notifyNearbyVideo = () => {
      const vm = videoManagerRef.current;
      if (!vm) return;
      const nearest = vm.getNearestControllableVideo();
      const key = nearest
        ? `${nearest.id}:${nearest.state}:${nearest.muted}:${nearest.userPaused}:${nearest.errorReason ?? ""}`
        : "none";
      if (key !== lastNearbyVideoKeyRef.current) {
        lastNearbyVideoKeyRef.current = key;
        const art = nearest ? artworkBySurfaceId.get(nearest.id) ?? null : null;
        onNearbyVideoRef.current(nearest, art);
      }
      const hasUnmutedPlaying = vm
        .getAllVideoItems()
        .some((item) => item.state === "playing" && !item.muted);
      if (hasUnmutedPlaying !== lastUnmutedPlayingRef.current) {
        lastUnmutedPlayingRef.current = hasUnmutedPlaying;
        onUnmutedVideoPlayingRef.current?.(hasUnmutedPlaying);
      }
    };

    const configureVideoElement = (video: HTMLVideoElement) => {
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.loop = true;
      video.preload = "auto";
      video.crossOrigin = "anonymous";
    };

    const videoManager = new VideoPlaybackManager<THREE.VideoTexture>({
      entries: videoEntries,
      factory: {
        primeSurfaceInGesture: (): HTMLVideoElement | null => {
          if (typeof document === "undefined") return null;
          const video = document.createElement("video");
          configureVideoElement(video);
          return video;
        },
        createSurface: async (
          entryId: string,
          signal: AbortSignal,
          primedElement?: HTMLVideoElement | null,
        ): Promise<VideoSurfaceCreateResult<THREE.VideoTexture>> => {
          const art = artworkBySurfaceId.get(entryId);
          if (!art || typeof document === "undefined") {
            return { surface: null, reason: "load_failed" };
          }
          const blobUrl = mediaResolver
            ? await mediaResolver.loadVideoUrl(art, signal)
            : await createProceduralVideoBlobUrl(art, signal);
          if (!blobUrl || signal.aborted) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            return { surface: null, reason: "load_failed" };
          }

          const video = primedElement ?? document.createElement("video");
          configureVideoElement(video);
          video.src = blobUrl;

          const readiness = await new Promise<
            { ok: true } | { ok: false; reason: "codec_unsupported" | "load_timeout" | "load_failed" }
          >((resolve) => {
            if (signal.aborted) {
              resolve({ ok: false, reason: "load_failed" });
              return;
            }
            if (video.readyState >= 2 && video.videoWidth > 0) {
              resolve({ ok: true });
              return;
            }

            let settled = false;
            let timer = 0;

            const cleanup = () => {
              video.removeEventListener("loadedmetadata", onActivity);
              video.removeEventListener("progress", onActivity);
              video.removeEventListener("loadeddata", onReady);
              video.removeEventListener("canplay", onReady);
              video.removeEventListener("playing", onReady);
              video.removeEventListener("error", onErr);
              signal.removeEventListener("abort", onAbort);
              window.clearTimeout(timer);
            };
            const finish = (
              result:
                | { ok: true }
                | { ok: false; reason: "codec_unsupported" | "load_timeout" | "load_failed" },
            ) => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve(result);
            };
            const armTimer = () => {
              window.clearTimeout(timer);
              timer = window.setTimeout(() => {
                if (video.readyState >= 2 && video.videoWidth > 0) {
                  finish({ ok: true });
                } else {
                  finish({ ok: false, reason: "load_timeout" });
                }
              }, VIDEO_READINESS_TIMEOUT_MS);
            };
            const onActivity = () => {
              if (video.readyState >= 2 && video.videoWidth > 0) {
                finish({ ok: true });
                return;
              }
              armTimer();
            };
            const onReady = () => {
              if (video.videoWidth > 0 || video.readyState >= 2) {
                finish({ ok: true });
              }
            };
            const onErr = () => {
              const code = video.error?.code;
              if (code === 4 || code === 3) {
                finish({ ok: false, reason: "codec_unsupported" });
              } else {
                finish({ ok: false, reason: "load_failed" });
              }
            };
            const onAbort = () => finish({ ok: false, reason: "load_failed" });

            video.addEventListener("loadedmetadata", onActivity);
            video.addEventListener("progress", onActivity);
            video.addEventListener("loadeddata", onReady);
            video.addEventListener("canplay", onReady);
            video.addEventListener("playing", onReady);
            video.addEventListener("error", onErr, { once: true });
            signal.addEventListener("abort", onAbort, { once: true });
            armTimer();
            video.load();
          });

          if (!readiness.ok || signal.aborted) {
            try {
              video.pause();
              video.removeAttribute("src");
              video.load();
            } catch {
              // Ignore cleanup errors
            }
            URL.revokeObjectURL(blobUrl);
            return {
              surface: null,
              reason: readiness.ok ? "load_failed" : readiness.reason,
            };
          }

          blobUrlMap.set(entryId, blobUrl);
          const videoTex = new THREE.VideoTexture(video);
          videoTex.colorSpace = THREE.SRGBColorSpace;
          videoTex.minFilter = THREE.LinearFilter;
          videoTex.magFilter = THREE.LinearFilter;
          videoTex.generateMipmaps = false;

          const onRuntimePlaying = () => {
            videoManagerRef.current?.reportRuntimeEvent(entryId, "playing");
          };
          const onRuntimeStalled = () => {
            videoManagerRef.current?.reportRuntimeEvent(entryId, "stalled", "stalled");
          };
          const onRuntimeError = () => {
            const code = video.error?.code;
            videoManagerRef.current?.reportRuntimeEvent(
              entryId,
              "error",
              code === 4 || code === 3 ? "codec_unsupported" : "load_failed",
            );
          };
          video.addEventListener("playing", onRuntimePlaying);
          video.addEventListener("stalled", onRuntimeStalled);
          video.addEventListener("error", onRuntimeError);

          const surface: ManagedVideoSurface<THREE.VideoTexture> = {
            get muted() {
              return video.muted;
            },
            set muted(val: boolean) {
              video.muted = val;
            },
            get playsInline() {
              return video.playsInline;
            },
            set playsInline(val: boolean) {
              video.playsInline = val;
            },
            play: () => video.play(),
            pause: () => video.pause(),
            texture: videoTex,
            element: video,
            dispose: () => {
              video.removeEventListener("playing", onRuntimePlaying);
              video.removeEventListener("stalled", onRuntimeStalled);
              video.removeEventListener("error", onRuntimeError);
              try {
                video.pause();
                video.removeAttribute("src");
                video.load();
              } catch {
                // Ignore element cleanup errors
              }
              videoTex.dispose();
              const url = blobUrlMap.get(entryId);
              if (url) {
                URL.revokeObjectURL(url);
                blobUrlMap.delete(entryId);
              }
            },
          };
          return { surface };
        },
      },
      callbacks: {
        onSurfaceChange: (entryId, state, videoTex) => {
          const mat = surfaceMatMapRef.current.get(entryId);
          if (!mat) return;
          if (videoTex && (state === "playing" || state === "paused")) {
            mat.map = videoTex;
            mat.color.set("#ffffff");
          } else {
            const poster = getOrCreateVideoPoster(entryId);
            mat.map = poster ? poster.texture : null;
            mat.color.set("#ffffff");
          }
          mat.needsUpdate = true;
        },
        onStateSummaryChange: notifyNearbyVideo,
      },
    });
    videoManagerRef.current = videoManager;

    // Immediate initial stream update using camera pose
    const snap = walkStateRef.current;
    camera.updateMatrixWorld();
    camera.getWorldPosition(scratchCamPosRef.current);
    camera.getWorldDirection(scratchCamForwardRef.current);
    const fovDeg =
      camera instanceof THREE.PerspectiveCamera ? camera.fov : 60;
    streamer.updateWithCamera({
      playerPos: [snap.playerPos.x, 1.5, snap.playerPos.z],
      cameraPos: [
        scratchCamPosRef.current.x,
        scratchCamPosRef.current.y,
        scratchCamPosRef.current.z,
      ],
      cameraForward: [
        scratchCamForwardRef.current.x,
        scratchCamForwardRef.current.y,
        scratchCamForwardRef.current.z,
      ],
      viewportHeightPx: Math.max(320, size.height || window.innerHeight || 720),
      dpr: gl.getPixelRatio(),
      fovDeg,
      networkSlow: isNetworkConstrained(),
    });
    videoManager.update(snap.playerPos.x, 1.5, snap.playerPos.z);
    notifyNearbyVideo();

    return () => {
      postersDisposed = true;
      pendingUploads.clear();
      streamer.disposeAll();
      videoManager.disposeAll();
      streamManagerRef.current = null;
      videoManagerRef.current = null;

      for (const handle of posterMap.values()) {
        handle.dispose();
      }
      posterMap.clear();

      for (const url of blobUrlMap.values()) {
        URL.revokeObjectURL(url);
      }
      blobUrlMap.clear();
      lastNearbyVideoKeyRef.current = "";
      onNearbyVideoRef.current(null, null);
      if (lastUnmutedPlayingRef.current) {
        lastUnmutedPlayingRef.current = false;
        onUnmutedVideoPlayingRef.current?.(false);
      }
    };
  }, [sceneData, artworkBySurfaceId, walkStateRef, mediaResolver, gl, camera, size.height, contextRestoreNonce]);

  // Attach pooled SpotLight targets cleanly to the scene
  useEffect(() => {
    for (let i = 0; i < POOLED_SPOTLIGHT_COUNT; i += 1) {
      const light = spotLightRefs.current[i];
      const target = spotTargetRefs.current[i];
      if (light && target) {
        light.target = target;
      }
    }
  }, [sceneData]);

  // Expose interactive picking & diagnostics bridge to WalkDemo
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    const bridge: ArtworkSystemBridge = {
      pickArtworkAtClientPoint: (clientX: number, clientY: number) => {
        const rect = gl.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        raycaster.far = MAX_PICK_DISTANCE_M;

        const pickTargets: THREE.Object3D[] = [];
        for (const mesh of surfaceMeshMapRef.current.values()) {
          if (mesh.visible) pickTargets.push(mesh);
        }
        if (pickTargets.length === 0) return false;

        const hits = raycaster.intersectObjects(pickTargets, false);
        const firstHit = hits[0];
        if (!firstHit) return false;

        const surfaceId = firstHit.object.userData.surfaceId as string | undefined;
        const isCinema = Boolean(firstHit.object.userData.isCinemaScreen);
        if (!surfaceId) return false;
        const art = artworkBySurfaceId.get(surfaceId);
        if (!art) return false;

        onSelectRef.current(art, isCinema);
        return true;
      },
      openArtworkById: (artworkOrSurfaceId: string) => {
        const direct = artworkBySurfaceId.get(artworkOrSurfaceId);
        if (direct) {
          const isCinema = artworkOrSurfaceId.startsWith("cinema:");
          onSelectRef.current(direct, isCinema);
          return true;
        }
        const cinemaKey = makeCinemaSurfaceId(artworkOrSurfaceId);
        const cinemaArt = artworkBySurfaceId.get(cinemaKey);
        if (cinemaArt) {
          onSelectRef.current(cinemaArt, true);
          return true;
        }
        return false;
      },
      toggleVideoPlay: (id: string) => {
        const vm = videoManagerRef.current;
        if (!vm) return false;
        const targetId = vm.getItem(id) ? id : makeCinemaSurfaceId(id);
        return vm.togglePlay(targetId);
      },
      toggleVideoMute: (id: string) => {
        const vm = videoManagerRef.current;
        if (!vm) return true;
        const targetId = vm.getItem(id) ? id : makeCinemaSurfaceId(id);
        return vm.toggleMute(targetId);
      },
      clearManualVideoPlay: (id: string) => {
        const vm = videoManagerRef.current;
        if (!vm) return;
        const targetId = vm.getItem(id) ? id : makeCinemaSurfaceId(id);
        vm.clearManualPlay(targetId);
      },
      getVideoSrc: (id: string) => {
        return (
          videoBlobUrlMapRef.current.get(id) ??
          videoBlobUrlMapRef.current.get(makeCinemaSurfaceId(id)) ??
          null
        );
      },
      getVideoItem: (id: string) => {
        const vm = videoManagerRef.current;
        if (!vm) return null;
        return vm.getItem(id) ?? vm.getItem(makeCinemaSurfaceId(id)) ?? null;
      },
      getDiagnostics: () => {
        const sm = streamManagerRef.current;
        const vm = videoManagerRef.current;
        const sampleTiers: Record<string, TextureQualityTier> = {};
        for (const p of sceneData.placedArtworks.slice(0, 12)) {
          if (p.artwork.media.kind === "image") {
            sampleTiers[p.artwork.id] = sm?.getTier(p.artwork.id) ?? "blurhash";
          }
        }
        const videoDetails: VideoDiagnosticDetail[] = (vm?.getAllVideoItems() ?? []).map((item) => {
          const el = vm?.getVideoElement(item.id) ?? null;
          const art = artworkBySurfaceId.get(item.id);
          return {
            id: item.id,
            artworkId: art?.id ?? item.id,
            isCinemaScreen: item.isCinemaScreen,
            state: item.state,
            muted: item.muted,
            errorReason: item.errorReason,
            hasSurface: item.hasSurface,
            distanceM: Math.round(item.distanceM * 100) / 100,
            currentTime: el ? Math.round(el.currentTime * 1000) / 1000 : 0,
            readyState: el ? el.readyState : 0,
            videoWidth: el ? el.videoWidth : 0,
            videoHeight: el ? el.videoHeight : 0,
            paused: el ? el.paused : true,
          };
        });
        const maxAniso = gl.capabilities.getMaxAnisotropy();
        const cacheStats = mediaResolver?.getCacheStats?.() ?? { hits: 0, misses: 0, bytes: 0 };
        return {
          placedArtworkCount:
            sceneData.placedArtworks.length + (sceneData.cinemaScreen?.artwork ? 1 : 0),
          imageArtworkCount: sceneData.placedArtworks.filter(
            (p) => p.artwork.media.kind === "image",
          ).length,
          videoArtworkCount:
            sceneData.placedArtworks.filter((p) => p.artwork.media.kind === "video").length +
            (sceneData.cinemaScreen?.artwork ? 1 : 0),
          frameStylesUsed: getFrameStyleKeysPresent(sceneData.placedArtworks),
          cinemaPresent: sceneData.cinemaScreen !== null,
          cinemaHasVideo: Boolean(sceneData.cinemaScreen?.artwork),
          pooledSpotlightsActive: activeSpotCountRef.current,
          streaming: sm?.getStats() ?? {
            totalArtworks: 0,
            blurhashCount: 0,
            thumbCount: 0,
            full1kCount: 0,
            activeBlurhashTextures: 0,
            activeThumbTextures: 0,
            activeFull1kTextures: 0,
            activeGpuTextures: 0,
            estimatedGpuBytes: 0,
            maxGpuBudgetBytes: 0,
            inFlightDownloads: 0,
            inFlightDecodes: 0,
            transitions: 0,
            failedLoads: 0,
            cancelledRequests: 0,
            disposedTextures: 0,
            budgetEvictions: 0,
            framePressureActive: false,
            visiblePlaceholdersCount: 0,
            avgDownloadMs: 0,
            avgDecodeMs: 0,
            sampleDetails: [],
          },
          video: vm?.getStats() ?? {
            totalVideos: 0,
            allocatedVideos: 0,
            playingVideos: 0,
            peakConcurrentPlaying: 0,
            preparingVideos: 0,
            pausedVideos: 0,
            failedVideos: 0,
            disposedVideos: 0,
            maxConcurrentPlaying: 2,
            unmutedVideoId: null,
          },
          nearestVideo: vm?.getNearestControllableVideo() ?? null,
          videoDetails,
          lastVideoFetchError: mediaResolver?.getLastVideoErrorCode?.() ?? null,
          rendererLimits: {
            maxTextureSize: gl.capabilities.maxTextureSize || 4096,
            maxAnisotropy: maxAniso,
            appliedAnisotropy: Math.min(maxAniso, qualityConfigRef.current.maxAnisotropy),
            isWebGL2: Boolean(gl.capabilities.isWebGL2),
            avgUploadMs:
              uploadDurationSamplesRef.current > 0
                ? Math.round((uploadDurationTotalRef.current / uploadDurationSamplesRef.current) * 100) / 100
                : 0,
            pendingUploads: pendingUploadsRef.current.size,
            cacheHits: cacheStats.hits,
            cacheMisses: cacheStats.misses,
            cacheBytes: cacheStats.bytes,
          },
          sampleTiers,
        };
      },
    };

    bridgeRef.current = bridge;
    return () => {
      if (bridgeRef.current === bridge) {
        bridgeRef.current = null;
      }
    };
  }, [camera, gl, sceneData, artworkBySurfaceId, bridgeRef, mediaResolver]);

  // Single centralized useFrame loop (ZERO React re-renders per frame!)
  useFrame((state, delta) => {
    const dtMs = Math.min(250, Math.max(1, delta * 1000));
    emaFrameMsRef.current = emaFrameMsRef.current * 0.88 + dtMs * 0.12;

    // 1. Paced high-res GPU upload queue: upload at most 1 high-res texture per frame to prevent stutter
    const pendingUploads = pendingUploadsRef.current;
    if (pendingUploads.size > 0) {
      let applied = 0;
      for (const [artId, item] of pendingUploads) {
        if (applied >= MAX_HIGHRES_UPLOADS_PER_FRAME) break;
        pendingUploads.delete(artId);
        const mat = surfaceMatMapRef.current.get(artId);
        const mesh = surfaceMeshMapRef.current.get(artId);
        if (mat) {
          const t0 = typeof performance !== "undefined" ? performance.now() : 0;
          mat.map = item.handle.texture;
          mat.color.set("#ffffff");
          mat.needsUpdate = true;
          if (typeof gl.initTexture === "function") {
            try {
              gl.initTexture(item.handle.texture);
            } catch {
              // Ignore if context is lost
            }
          }
          if (t0 > 0) {
            uploadDurationTotalRef.current += Math.max(0, performance.now() - t0);
            uploadDurationSamplesRef.current += 1;
          }
        }
        if (mesh) {
          mesh.visible = item.withinBlurhashRadius;
        }
        applied += 1;
      }
    }

    // 2. Keep active VideoTextures fresh every rendered frame when video frames advance
    const vm = videoManagerRef.current;
    if (vm) {
      for (const mat of surfaceMatMapRef.current.values()) {
        if (mat.map && mat.map instanceof THREE.VideoTexture) {
          const vid = mat.map.image as HTMLVideoElement | undefined;
          if (vid && vid.readyState >= 2 && !vid.paused) {
            mat.map.needsUpdate = true;
          }
        }
      }
    }

    tickAccumRef.current += delta;
    if (tickAccumRef.current < STREAM_TICK_INTERVAL_SEC) return;
    const elapsedSec = Math.max(0.05, tickAccumRef.current);
    tickAccumRef.current = 0;

    const snap = walkStateRef.current;
    const px = snap.playerPos.x;
    const pz = snap.playerPos.z;

    let vx = 0;
    let vz = 0;
    if (prevPlayerPosRef.current) {
      vx = (px - prevPlayerPosRef.current.x) / elapsedSec;
      vz = (pz - prevPlayerPosRef.current.z) / elapsedSec;
    }
    prevPlayerPosRef.current = { x: px, z: pz };

    // 3. Screen-space-aware streaming tick with exact camera frustum & DPR (zero per-frame heap churn)
    const sm = streamManagerRef.current;
    if (sm) {
      const cam = state.camera;
      cam.updateMatrixWorld();
      cam.getWorldPosition(scratchCamPosRef.current);
      cam.getWorldDirection(scratchCamForwardRef.current);
      scratchProjScreenRef.current.multiplyMatrices(
        cam.projectionMatrix,
        cam.matrixWorldInverse,
      );
      scratchFrustumRef.current.setFromProjectionMatrix(scratchProjScreenRef.current);

      const planesOut = scratchPlanesRef.current;
      const srcPlanes = scratchFrustumRef.current.planes;
      for (let i = 0; i < 6; i += 1) {
        const sp = srcPlanes[i]!;
        const dst = planesOut[i]!;
        dst.normal[0] = sp.normal.x;
        dst.normal[1] = sp.normal.y;
        dst.normal[2] = sp.normal.z;
        dst.constant = sp.constant;
      }

      const fovDeg = cam instanceof THREE.PerspectiveCamera ? cam.fov : 60;
      sm.updateWithCamera({
        playerPos: [px, 1.5, pz],
        cameraPos: [
          scratchCamPosRef.current.x,
          scratchCamPosRef.current.y,
          scratchCamPosRef.current.z,
        ],
        cameraForward: [
          scratchCamForwardRef.current.x,
          scratchCamForwardRef.current.y,
          scratchCamForwardRef.current.z,
        ],
        viewportHeightPx: Math.max(320, state.size.height || 720),
        dpr: state.gl.getPixelRatio(),
        fovDeg,
        velocity: [vx, 0, vz],
        frustumPlanes: planesOut,
        recentFrameMs: emaFrameMsRef.current,
        networkSlow: isNetworkConstrained(),
      });
    }

    videoManagerRef.current?.update(px, 1.5, pz);

    // 4. Re-aim the 3 pooled real shadow-less SpotLights only on high tier
    const placed = sceneData.placedArtworks;
    if (!enableDynamicSpotlights) {
      activeSpotCountRef.current = 0;
    } else if (placed.length > 0) {
      const bestIdx: number[] = [];
      const bestDist: number[] = [];
      for (let i = 0; i < placed.length; i += 1) {
        const fc = placed[i]!.frameCenter;
        const d2 = (fc[0] - px) * (fc[0] - px) + (fc[2] - pz) * (fc[2] - pz);
        if (d2 > 144) continue;
        if (bestIdx.length < POOLED_SPOTLIGHT_COUNT) {
          bestIdx.push(i);
          bestDist.push(d2);
        } else {
          let maxPos = 0;
          for (let j = 1; j < bestDist.length; j += 1) {
            if (bestDist[j]! > bestDist[maxPos]!) maxPos = j;
          }
          if (d2 < bestDist[maxPos]!) {
            bestIdx[maxPos] = i;
            bestDist[maxPos] = d2;
          }
        }
      }

      activeSpotCountRef.current = bestIdx.length;
      for (let k = 0; k < POOLED_SPOTLIGHT_COUNT; k += 1) {
        const light = spotLightRefs.current[k];
        const target = spotTargetRefs.current[k];
        if (!light || !target) continue;
        const idx = bestIdx[k];
        if (idx === undefined) {
          light.intensity = 0;
          continue;
        }
        const sp = placed[idx]!.spotlight;
        light.position.set(sp.fixturePosition[0], sp.fixturePosition[1], sp.fixturePosition[2]);
        target.position.set(sp.targetPosition[0], sp.targetPosition[1], sp.targetPosition[2]);
        target.updateMatrixWorld();
        light.intensity = 3.2;
      }
    }
  });

  const cinemaScreen: CinemaScreenSpec | null = sceneData.cinemaScreen;

  return (
    <group name="phase3-artwork-layer">
      {/* Batched static frame architecture (low draw calls even at 500 artworks) */}
      <ArtworkInstancedBoxes items={sceneData.frameBarsStandard} roughness={0.62} metalness={0.08} useLambert={useLambert} />
      <ArtworkInstancedBoxes items={sceneData.frameBarsMetallic} roughness={0.32} metalness={0.68} useLambert={useLambert} />
      <ArtworkInstancedBoxes items={sceneData.matBoards} roughness={0.82} metalness={0.02} useLambert={useLambert} />
      <ArtworkInstancedBoxes items={sceneData.cornerAccents} roughness={0.44} metalness={0.32} useLambert={useLambert} />
      {!hideOverheadSpotlights && (
        <>
          <ArtworkInstancedBoxes items={sceneData.spotlightFixtures} roughness={0.45} metalness={0.35} useLambert={useLambert} />
          <InstancedSpotlightCones placed={sceneData.placedArtworks} />
        </>
      )}

      {/* Pooled real shadow-less gallery SpotLights dynamically aimed at nearest 3 artworks (high tier only) */}
      {enableDynamicSpotlights && Array.from({ length: POOLED_SPOTLIGHT_COUNT }).map((_, i) => (
        <group key={`pooled_spot_${i}`}>
          <spotLight
            ref={(el) => {
              spotLightRefs.current[i] = el;
            }}
            color={spotlightColor}
            intensity={0}
            distance={7.5}
            angle={0.66}
            penumbra={0.65}
            decay={1.6}
            castShadow={false}
          />
          <object3D
            ref={(el) => {
              spotTargetRefs.current[i] = el;
            }}
          />
        </group>
      ))}

      {/* Individual image & video artwork surfaces (reusing ONE shared PlaneGeometry) */}
      {sceneData.placedArtworks.map((p) => {
        const mat = artworkMaterials.get(p.artwork.id);
        if (!mat) return null;
        return (
          <mesh
            key={p.artwork.id}
            ref={(el) => {
              if (el) {
                el.userData.surfaceId = p.artwork.id;
                el.userData.artworkId = p.artwork.id;
                el.userData.isCinemaScreen = false;
                surfaceMeshMapRef.current.set(p.artwork.id, el);
              } else {
                surfaceMeshMapRef.current.delete(p.artwork.id);
              }
            }}
            position={p.surfaceCenter}
            rotation={[0, p.rotationYRad, 0]}
            scale={[p.dimensions.imageWidth, p.dimensions.imageHeight, 1]}
            geometry={sharedPlaneGeometry}
            material={mat}
            visible={p.artwork.media.kind === "video"}
            frustumCulled={true}
          />
        );
      })}

      {/* Dedicated Cinema Room Screen (dynamically positioned from layout.slots cinemaScreen) */}
      {cinemaScreen && (
        <group name="cinema-room-screen">
          <mesh
            position={cinemaScreen.bezelCenter}
            rotation={[0, cinemaScreen.rotationYRad, 0]}
            scale={[cinemaScreen.bezelWidth, cinemaScreen.bezelHeight, 0.055]}
            geometry={sharedCinemaBezelGeometry}
            material={sharedCinemaBezelMaterial}
          />
          <mesh
            ref={(el) => {
              if (el) {
                el.userData.surfaceId = cinemaSurfaceId;
                el.userData.artworkId = cinemaScreen.artwork?.id;
                el.userData.isCinemaScreen = true;
                surfaceMeshMapRef.current.set(cinemaSurfaceId, el);
              } else {
                surfaceMeshMapRef.current.delete(cinemaSurfaceId);
              }
            }}
            position={cinemaScreen.screenCenter}
            rotation={[0, cinemaScreen.rotationYRad, 0]}
            scale={[cinemaScreen.screenWidth, cinemaScreen.screenHeight, 1]}
            geometry={sharedPlaneGeometry}
            material={artworkMaterials.get(cinemaSurfaceId)}
            frustumCulled={true}
          />
        </group>
      )}
    </group>
  );
});
