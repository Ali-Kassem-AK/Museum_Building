import {
  type MutableRefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MuseumArtwork, MuseumLayout } from "@our-museum/shared";
import type { BoxInstanceSpec } from "../walk/generatedLayoutMeshData.js";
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
  type TextureQualityTier,
  type TextureStreamStats,
} from "./textureStreamer.js";
import {
  VideoPlaybackManager,
  type ManagedVideoEntry,
  type ManagedVideoSurface,
  type VideoItemSnapshot,
  type VideoManagerStats,
} from "./videoManager.js";

const POOLED_SPOTLIGHT_COUNT = 3;
const STREAM_TICK_INTERVAL_SEC = 0.14;
const MAX_PICK_DISTANCE_M = 18.0;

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
  /** Map of artworkId -> current texture quality tier for verification. */
  sampleTiers: Record<string, TextureQualityTier>;
}

interface InstancedBoxLayerProps {
  items: readonly BoxInstanceSpec[];
  roughness: number;
  metalness: number;
}

function ArtworkInstancedBoxes({ items, roughness, metalness }: InstancedBoxLayerProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        roughness,
        metalness,
      }),
    [roughness, metalness],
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
  }, [items]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      key={items.length}
      ref={meshRef}
      args={[geometry, material, items.length]}
      frustumCulled={false}
    />
  );
}

/**
 * Single-draw-call instanced soft translucent spotlight cones aimed from each artwork's
 * overhead lamp head down onto its canvas.
 */
function InstancedSpotlightCones({ placed }: { placed: readonly PlacedArtworkSpec[] }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const coneItems = useMemo(
    () => placed.filter((p) => p.hasOverheadLamp),
    [placed],
  );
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
    const up = new THREE.Vector3(0, -1, 0); // Cone tip is +Y, base is -Y -> align -Y along beam dir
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
  }, [coneItems]);

  if (coneItems.length === 0) return null;

  return (
    <instancedMesh
      key={coneItems.length}
      ref={meshRef}
      args={[geometry, material, coneItems.length]}
      frustumCulled={false}
    />
  );
}

function createBlurHashThreeTexture(artwork: MuseumArtwork): THREE.DataTexture {
  const w = 24;
  const h = 24;
  const pixels = decodeBlurHash(artwork.media.blurhash, w, h);
  const tex = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createCanvasThreeTexture(
  canvas: HTMLCanvasElement,
  generateMipmaps: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = generateMipmaps;
  tex.minFilter = generateMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createCinemaEmptyFallbackTexture(): THREE.CanvasTexture | null {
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

  return createCanvasThreeTexture(canvas, false);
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

export interface ArtworkLayerProps {
  layout: MuseumLayout;
  artworks: readonly MuseumArtwork[];
  themeFrames?: readonly ThemeFrameEntry[];
  themeDefaultFrameId?: string;
  spotlightColor?: string;
  /** Optional Phase 4/5 media resolver (loads real local/remote media Blobs instead of procedural demo art). */
  mediaResolver?: ArtworkMediaResolver;
  walkStateRef: MutableRefObject<WalkStepSnapshot>;
  bridgeRef: MutableRefObject<ArtworkSystemBridge | null>;
  onSelectArtwork: (artwork: MuseumArtwork, isCinemaScreen: boolean) => void;
  onNearbyVideoChange: (nearest: VideoItemSnapshot | null, artwork: MuseumArtwork | null) => void;
}

export function ArtworkLayer({
  layout,
  artworks,
  themeFrames,
  themeDefaultFrameId,
  spotlightColor = "#FFF6E8",
  mediaResolver,
  walkStateRef,
  bridgeRef,
  onSelectArtwork,
  onNearbyVideoChange,
}: ArtworkLayerProps) {
  const { camera, gl } = useThree();

  const sceneData = useMemo(
    () =>
      buildArtworkSceneData({
        layout,
        artworks,
        themeFrames,
        themeDefaultFrameId,
        spotlightColor,
      }),
    [layout, artworks, themeFrames, themeDefaultFrameId, spotlightColor],
  );

  // Shared unit PlaneGeometry reused across EVERY artwork & cinema screen (zero geometry duplication)
  const sharedPlaneGeometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const sharedCinemaBezelGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const sharedCinemaBezelMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#1B1624",
        roughness: 0.55,
        metalness: 0.25,
      }),
    [],
  );

  useEffect(() => {
    return () => {
      sharedPlaneGeometry.dispose();
      sharedCinemaBezelGeometry.dispose();
      sharedCinemaBezelMaterial.dispose();
    };
  }, [sharedPlaneGeometry, sharedCinemaBezelGeometry, sharedCinemaBezelMaterial]);

  // Lookup maps for O(1) imperative access without React re-renders
  const artworkById = useMemo(() => {
    const map = new Map<string, MuseumArtwork>();
    for (const p of sceneData.placedArtworks) {
      map.set(p.artwork.id, p.artwork);
    }
    if (sceneData.cinemaScreen?.artwork) {
      map.set(sceneData.cinemaScreen.artwork.id, sceneData.cinemaScreen.artwork);
    }
    return map;
  }, [sceneData]);

  // Imperative refs to per-artwork surface meshes & materials
  const surfaceMeshMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const surfaceMatMapRef = useRef<Map<string, THREE.MeshStandardMaterial>>(new Map());
  const videoPosterTexMapRef = useRef<Map<string, THREE.CanvasTexture>>(new Map());
  const videoBlobUrlMapRef = useRef<Map<string, string>>(new Map());
  const cinemaEmptyTexRef = useRef<THREE.CanvasTexture | null>(null);

  // Pooled real Three.js SpotLights (3 shadow-less lights dynamically aimed at nearest artworks)
  const spotLightRefs = useRef<Array<THREE.SpotLight | null>>([]);
  const spotTargetRefs = useRef<Array<THREE.Object3D | null>>([]);
  const activeSpotCountRef = useRef(0);

  // Streaming & Video managers
  const streamManagerRef = useRef<TextureStreamManager<THREE.Texture> | null>(null);
  const videoManagerRef = useRef<VideoPlaybackManager<THREE.VideoTexture> | null>(null);
  const lastNearbyVideoKeyRef = useRef<string>("");
  const tickAccumRef = useRef(STREAM_TICK_INTERVAL_SEC);
  const onSelectRef = useRef(onSelectArtwork);
  const onNearbyVideoRef = useRef(onNearbyVideoChange);
  onSelectRef.current = onSelectArtwork;
  onNearbyVideoRef.current = onNearbyVideoChange;

  // Allocate one lightweight MeshStandardMaterial per artwork surface and dispose cleanly on layout swap/unmount
  const artworkMaterials = useMemo(() => {
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    for (const p of sceneData.placedArtworks) {
      mats.set(
        p.artwork.id,
        new THREE.MeshStandardMaterial({
          color: p.blurhashHex,
          roughness: p.artwork.media.kind === "video" ? 0.45 : 0.72,
          metalness: 0.02,
          emissive: p.artwork.media.kind === "video" ? new THREE.Color("#181224") : new THREE.Color("#000000"),
          emissiveIntensity: p.artwork.media.kind === "video" ? 0.35 : 0,
        }),
      );
    }
    if (sceneData.cinemaScreen) {
      const cId = sceneData.cinemaScreen.artwork?.id ?? "__cinema_empty__";
      mats.set(
        cId,
        new THREE.MeshStandardMaterial({
          color: "#ffffff",
          roughness: 0.35,
          metalness: 0.02,
          emissive: new THREE.Color("#221C30"),
          emissiveIntensity: 0.42,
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

  // Empty cinema screen fallback texture (if layout has cinema room but no video assigned)
  useEffect(() => {
    const cs = sceneData.cinemaScreen;
    if (cs && !cs.artwork) {
      const tex = createCinemaEmptyFallbackTexture();
      cinemaEmptyTexRef.current = tex;
      const mat = artworkMaterials.get("__cinema_empty__");
      if (mat && tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      return () => {
        if (mat) {
          mat.map = null;
          mat.needsUpdate = true;
        }
        tex?.dispose();
        cinemaEmptyTexRef.current = null;
      };
    }
    return undefined;
  }, [sceneData.cinemaScreen, artworkMaterials]);

  // Initialize TextureStreamManager (images) and VideoPlaybackManager (wall videos + cinema screen)
  useEffect(() => {
    const posterMap = videoPosterTexMapRef.current;
    const blobUrlMap = videoBlobUrlMapRef.current;

    const getOrCreateVideoPoster = (artId: string): THREE.CanvasTexture | null => {
      const existing = posterMap.get(artId);
      if (existing) return existing;
      const art = artworkById.get(artId);
      if (!art || typeof document === "undefined") return null;
      const canvas = renderProceduralArtworkCanvas(art, "poster");
      const tex = createCanvasThreeTexture(canvas, false);
      posterMap.set(artId, tex);
      return tex;
    };

    // 1. Image progressive texture streamer: BlurHash -> Thumb -> 1K -> Unload
    const imageEntries = sceneData.placedArtworks
      .filter((p) => p.artwork.media.kind === "image")
      .map((p) => ({
        id: p.artwork.id,
        position: p.surfaceCenter,
        hasThumb: true,
        hasFull1k: true,
      }));

    const streamer = new TextureStreamManager<THREE.Texture>({
      entries: imageEntries,
      loader: {
        createBlurHashTexture: (artId) => {
          const art = artworkById.get(artId);
          if (!art) return null;
          return createBlurHashThreeTexture(art);
        },
        downloadSource: async (artId, tier, signal) => {
          const art = artworkById.get(artId);
          if (!art) throw new Error(`Artwork not found: ${artId}`);
          // Short abortable async step so BlurHash -> Thumb -> 1K transitions stay smooth & cancellable
          await sleepAbortable(tier === "thumb" ? 18 : 36, signal);
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          return art;
        },
        decodeTexture: async (_artId, tier, source, signal) => {
          if (signal.aborted) throw new DOMException("Aborted", "AbortError");
          const art = source as MuseumArtwork;
          if (mediaResolver) {
            const customCanvas = await mediaResolver.loadImageCanvas(art, tier, signal);
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            if (customCanvas) {
              return createCanvasThreeTexture(customCanvas, tier === "full1k");
            }
          }
          const canvas = renderProceduralArtworkCanvas(art, tier);
          return createCanvasThreeTexture(canvas, tier === "full1k");
        },
      },
      callbacks: {
        onApplyTexture: (artId, _tier, texture, withinBlurhashRadius) => {
          const mat = surfaceMatMapRef.current.get(artId);
          const mesh = surfaceMeshMapRef.current.get(artId);
          if (mat) {
            mat.map = texture;
            mat.color.set(texture ? "#ffffff" : "#E8D2DA");
            mat.needsUpdate = true;
          }
          if (mesh) {
            // Distant artworks outside blurhashActiveRadiusM hide individual plane and show instanced mat/color
            mesh.visible = withinBlurhashRadius && texture !== null;
          }
        },
      },
    });
    streamManagerRef.current = streamer;

    // 2. Centralized global video manager (wall video artworks + cinema room screen, hard max 2 concurrent)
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
        id: sceneData.cinemaScreen.artwork.id,
        position: sceneData.cinemaScreen.screenCenter,
        isCinemaScreen: true,
        hasVideoSource: true,
      });
    }

    // Apply initial posters to video surfaces (upgrading asynchronously if mediaResolver has stored posters)
    let postersDisposed = false;
    for (const ve of videoEntries) {
      const mat = surfaceMatMapRef.current.get(ve.id);
      const art = artworkById.get(ve.id);
      const fallbackPoster = getOrCreateVideoPoster(ve.id);
      if (mat && fallbackPoster) {
        mat.map = fallbackPoster;
        mat.color.set("#ffffff");
        mat.needsUpdate = true;
      }
      if (mediaResolver && art) {
        void mediaResolver.loadImageCanvas(art, "poster").then((customCanvas) => {
          if (postersDisposed || !customCanvas) return;
          const prev = posterMap.get(ve.id);
          const customTex = createCanvasThreeTexture(customCanvas, false);
          posterMap.set(ve.id, customTex);
          const liveMat = surfaceMatMapRef.current.get(ve.id);
          if (liveMat && liveMat.map === prev) {
            liveMat.map = customTex;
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
        ? `${nearest.id}:${nearest.state}:${nearest.muted}:${nearest.userPaused}`
        : "none";
      if (key !== lastNearbyVideoKeyRef.current) {
        lastNearbyVideoKeyRef.current = key;
        const art = nearest ? artworkById.get(nearest.id) ?? null : null;
        onNearbyVideoRef.current(nearest, art);
      }
    };

    const videoManager = new VideoPlaybackManager<THREE.VideoTexture>({
      entries: videoEntries,
      factory: {
        createSurface: async (
          entryId: string,
          signal: AbortSignal,
        ): Promise<ManagedVideoSurface<THREE.VideoTexture> | null> => {
          const art = artworkById.get(entryId);
          if (!art || typeof document === "undefined") return null;
          const blobUrl = mediaResolver
            ? await mediaResolver.loadVideoUrl(art, signal)
            : await createProceduralVideoBlobUrl(art, signal);
          if (!blobUrl || signal.aborted) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            return null;
          }

          const video = document.createElement("video");
          video.muted = true;
          video.playsInline = true;
          video.setAttribute("playsinline", "");
          video.setAttribute("webkit-playsinline", "");
          video.loop = true;
          video.preload = "auto";
          video.crossOrigin = "anonymous";
          video.src = blobUrl;

          // Wait briefly for metadata/frame readiness (with abort & error safety)
          const loaded = await new Promise<boolean>((resolve) => {
            if (signal.aborted) {
              resolve(false);
              return;
            }
            const done = (ok: boolean) => {
              video.removeEventListener("loadeddata", onOk);
              video.removeEventListener("canplay", onOk);
              video.removeEventListener("error", onErr);
              signal.removeEventListener("abort", onAbort);
              window.clearTimeout(timeout);
              resolve(ok);
            };
            const onOk = () => done(true);
            const onErr = () => done(false);
            const onAbort = () => done(false);
            const timeout = window.setTimeout(() => done(video.readyState >= 2), 2500);
            video.addEventListener("loadeddata", onOk, { once: true });
            video.addEventListener("canplay", onOk, { once: true });
            video.addEventListener("error", onErr, { once: true });
            signal.addEventListener("abort", onAbort, { once: true });
            video.load();
          });

          if (!loaded || signal.aborted) {
            video.pause();
            video.removeAttribute("src");
            video.load();
            URL.revokeObjectURL(blobUrl);
            return null;
          }

          blobUrlMap.set(entryId, blobUrl);
          const videoTex = new THREE.VideoTexture(video);
          videoTex.colorSpace = THREE.SRGBColorSpace;
          videoTex.minFilter = THREE.LinearFilter;
          videoTex.magFilter = THREE.LinearFilter;
          videoTex.generateMipmaps = false;

          return {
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
        },
      },
      callbacks: {
        onSurfaceChange: (entryId, state, videoTex) => {
          const mat = surfaceMatMapRef.current.get(entryId);
          if (!mat) return;
          if (videoTex && (state === "playing" || state === "paused")) {
            mat.map = videoTex;
            mat.color.set("#ffffff");
            mat.emissiveIntensity = state === "playing" ? 0.52 : 0.3;
          } else {
            // Fall back cleanly to poster texture when far, preparing, or on error
            const poster = getOrCreateVideoPoster(entryId);
            mat.map = poster;
            mat.color.set("#ffffff");
            mat.emissiveIntensity = 0.25;
          }
          mat.needsUpdate = true;
        },
        onStateSummaryChange: notifyNearbyVideo,
      },
    });
    videoManagerRef.current = videoManager;

    // Run an immediate initial update at spawn pose
    const snap = walkStateRef.current;
    streamer.update(snap.playerPos.x, 1.5, snap.playerPos.z);
    videoManager.update(snap.playerPos.x, 1.5, snap.playerPos.z);
    notifyNearbyVideo();

    return () => {
      postersDisposed = true;
      streamer.disposeAll();
      videoManager.disposeAll();
      streamManagerRef.current = null;
      videoManagerRef.current = null;

      for (const tex of posterMap.values()) {
        tex.dispose();
      }
      posterMap.clear();

      for (const url of blobUrlMap.values()) {
        URL.revokeObjectURL(url);
      }
      blobUrlMap.clear();
      lastNearbyVideoKeyRef.current = "";
      onNearbyVideoRef.current(null, null);
    };
  }, [sceneData, artworkById, walkStateRef, mediaResolver]);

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

        const artId = firstHit.object.userData.artworkId as string | undefined;
        const isCinema = Boolean(firstHit.object.userData.isCinemaScreen);
        if (!artId) return false;
        const art = artworkById.get(artId);
        if (!art) return false;

        onSelectRef.current(art, isCinema);
        return true;
      },
      openArtworkById: (artworkId: string) => {
        const art = artworkById.get(artworkId);
        if (!art) return false;
        const isCinema = sceneData.cinemaScreen?.artwork?.id === artworkId;
        onSelectRef.current(art, isCinema);
        return true;
      },
      toggleVideoPlay: (artworkId: string) => {
        return videoManagerRef.current?.togglePlay(artworkId) ?? false;
      },
      toggleVideoMute: (artworkId: string) => {
        return videoManagerRef.current?.toggleMute(artworkId) ?? true;
      },
      clearManualVideoPlay: (artworkId: string) => {
        videoManagerRef.current?.clearManualPlay(artworkId);
      },
      getVideoSrc: (artworkId: string) => {
        return videoBlobUrlMapRef.current.get(artworkId) ?? null;
      },
      getVideoItem: (artworkId: string) => {
        return videoManagerRef.current?.getItem(artworkId) ?? null;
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
            inFlightDownloads: 0,
            inFlightDecodes: 0,
            transitions: 0,
            failedLoads: 0,
            cancelledRequests: 0,
            disposedTextures: 0,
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
  }, [camera, gl, sceneData, artworkById, bridgeRef]);

  // Single centralized throttled useFrame loop (ZERO React re-renders per frame!)
  useFrame((_state, delta) => {
    tickAccumRef.current += delta;
    if (tickAccumRef.current < STREAM_TICK_INTERVAL_SEC) return;
    tickAccumRef.current = 0;

    const snap = walkStateRef.current;
    const px = snap.playerPos.x;
    const pz = snap.playerPos.z;

    streamManagerRef.current?.update(px, 1.5, pz);
    videoManagerRef.current?.update(px, 1.5, pz);

    // Re-aim the 3 pooled real shadow-less SpotLights at the closest artworks to the visitor
    const placed = sceneData.placedArtworks;
    if (placed.length > 0) {
      // Find top-3 nearest without allocating full sorted copy on 500 artworks
      const bestIdx: number[] = [];
      const bestDist: number[] = [];
      for (let i = 0; i < placed.length; i += 1) {
        const fc = placed[i]!.frameCenter;
        const d2 = (fc[0] - px) * (fc[0] - px) + (fc[2] - pz) * (fc[2] - pz);
        if (d2 > 144) continue; // Only illuminate within 12 m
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
      <ArtworkInstancedBoxes items={sceneData.frameBarsStandard} roughness={0.62} metalness={0.08} />
      <ArtworkInstancedBoxes items={sceneData.frameBarsMetallic} roughness={0.32} metalness={0.68} />
      <ArtworkInstancedBoxes items={sceneData.matBoards} roughness={0.82} metalness={0.02} />
      <ArtworkInstancedBoxes items={sceneData.cornerAccents} roughness={0.44} metalness={0.32} />
      <ArtworkInstancedBoxes items={sceneData.spotlightFixtures} roughness={0.45} metalness={0.35} />
      <InstancedSpotlightCones placed={sceneData.placedArtworks} />

      {/* Pooled real shadow-less gallery SpotLights dynamically aimed at nearest 3 artworks */}
      {Array.from({ length: POOLED_SPOTLIGHT_COUNT }).map((_, i) => (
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
              const cId = cinemaScreen.artwork?.id ?? "__cinema_empty__";
              if (el) {
                el.userData.artworkId = cinemaScreen.artwork?.id;
                el.userData.isCinemaScreen = true;
                surfaceMeshMapRef.current.set(cId, el);
              } else {
                surfaceMeshMapRef.current.delete(cId);
              }
            }}
            position={cinemaScreen.screenCenter}
            rotation={[0, cinemaScreen.rotationYRad, 0]}
            scale={[cinemaScreen.screenWidth, cinemaScreen.screenHeight, 1]}
            geometry={sharedPlaneGeometry}
            material={artworkMaterials.get(cinemaScreen.artwork?.id ?? "__cinema_empty__")}
            frustumCulled={true}
          />
        </group>
      )}
    </group>
  );
}
