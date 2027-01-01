import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { Locale, MuseumArtwork } from "@our-museum/shared";
import { Placard, formatNumber, t, useFocusTrap } from "@our-museum/ui";
import { resolveArtworkFrameStyle, type ThemeFrameEntry } from "./frameStyles.js";
import { renderProceduralArtworkCanvas } from "./demoArtworks.js";
import type { VideoItemSnapshot } from "./videoManager.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";

export const LOOK_CLOSER_MIN_ZOOM = 1;
export const LOOK_CLOSER_MAX_ZOOM = 4;
export const LOOK_CLOSER_DOUBLE_TAP_ZOOM = 2.5;

export interface LookCloserZoomState {
  scale: number;
  tx: number;
  ty: number;
}

/**
 * Pure pan-clamping helper so zoomed photographs stay smoothly within inspectable bounds
 * across desktop, portrait phones, landscape phones, and screen rotation.
 */
export function clampLookCloserPan(
  tx: number,
  ty: number,
  scale: number,
  viewportW: number,
  viewportH: number,
): { tx: number; ty: number } {
  if (scale <= 1.001) return { tx: 0, ty: 0 };
  const maxX = Math.max(0, ((scale - 1) * Math.max(200, viewportW)) * 0.5);
  const maxY = Math.max(0, ((scale - 1) * Math.max(160, viewportH)) * 0.5);
  return {
    tx: Math.max(-maxX, Math.min(maxX, tx)),
    ty: Math.max(-maxY, Math.min(maxY, ty)),
  };
}

export function clampLookCloserZoom(scale: number): number {
  if (!Number.isFinite(scale)) return LOOK_CLOSER_MIN_ZOOM;
  return Math.max(
    LOOK_CLOSER_MIN_ZOOM,
    Math.min(LOOK_CLOSER_MAX_ZOOM, Math.round(scale * 100) / 100),
  );
}

export interface LookCloserArtworkContext {
  artwork: MuseumArtwork;
  isCinemaScreen: boolean;
  /** Exact managed surface id (`artwork.id` or `cinema:<artwork.id>`). */
  surfaceId?: string;
  /** Optional 1-based artwork number for the museum placard (`ARTWORK NN`). */
  artworkIndex?: number;
  /** Optional live video snapshot when inspecting a video artwork or cinema screen. */
  videoState?: VideoItemSnapshot | null;
  /** Optional already-resolved high-res preview data URL or blob URL (for tests / Phase 5 media). */
  previewUrl?: string | null;
}

export interface LookCloserModalProps {
  context: LookCloserArtworkContext | null;
  locale: Locale;
  themeFrames?: readonly ThemeFrameEntry[];
  mediaResolver?: ArtworkMediaResolver;
  onClose: () => void;
  onToggleVideoPlay?: (artworkId: string) => void;
  onToggleVideoMute?: (artworkId: string) => void;
  /** Optional getter for the active video blob/src URL managed by VideoPlaybackManager. */
  getVideoSrc?: (artworkId: string) => string | null;
  /** Optional Phase 6 multiplayer callback to point partner's attention to this artwork. */
  onPointAtArtwork?: (artworkId: string) => void;
  /** Whether this artwork is currently highlighted for the partner. */
  isPointed?: boolean;
  /** Optional prev/next artwork navigation (Section 8.3, R-214). */
  onNavigateArtwork?: (direction: "prev" | "next") => void;
  /** Shared Music interruption signals: playing voice notes or unmuted modal videos pause music for this visitor only. */
  onVoiceNotePlayingChange?: (playing: boolean) => void;
  onModalVideoUnmutedPlayingChange?: (playing: boolean) => void;
}

/**
 * Resolves a localized caption strictly from actual artwork data.
 * Never invents placeholder captions when the artwork has no caption.
 */
export function resolveArtworkCaption(
  artwork: MuseumArtwork,
  locale: Locale,
): string | null {
  const cap = artwork.caption;
  if (!cap) return null;
  const preferred = locale === "ar" ? cap.ar : cap.en;
  if (preferred && preferred.trim().length > 0) return preferred.trim();
  const fallback = locale === "ar" ? cap.en : cap.ar;
  if (fallback && fallback.trim().length > 0) return fallback.trim();
  return null;
}

/**
 * Formats an optional ISO date string (`YYYY-MM-DD`) cleanly for EN/AR (Western digits 0-9).
 */
export function formatArtworkDate(
  takenAt: string | undefined,
  locale: Locale,
): string | null {
  if (!takenAt || !/^\d{4}-\d{2}-\d{2}$/.test(takenAt)) return null;
  try {
    const [y, m, d] = takenAt.split("-").map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return takenAt;
  }
}

function preDecodeImageUrl(url: string, signal: AbortSignal): Promise<{ width: number; height: number } | null> {
  if (typeof Image === "undefined" || signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const onAbort = () => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    img.onload = () => {
      signal.removeEventListener("abort", onAbort);
      const dims = { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
      if (typeof img.decode === "function") {
        void img.decode().then(
          () => resolve(dims),
          () => resolve(dims),
        );
      } else {
        resolve(dims);
      }
    };
    img.onerror = () => {
      signal.removeEventListener("abort", onAbort);
      resolve(null);
    };
    img.src = url;
  });
}

export function LookCloserModal({
  context,
  locale,
  themeFrames,
  mediaResolver,
  onClose,
  onToggleVideoPlay,
  onToggleVideoMute,
  getVideoSrc,
  onPointAtArtwork,
  isPointed = false,
  onNavigateArtwork,
  onVoiceNotePlayingChange,
  onModalVideoUnmutedPlayingChange,
}: LookCloserModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);

  // Progressive image rendition state:
  // Always open immediately on the sharp `large` (2048px) HTML image (never WebGL texture).
  // Offer the original `master` when zoomed in (without auto-downloading multi-MB masters before zoom).
  const [displayedImageUrl, setDisplayedImageUrl] = useState<string | null>(null);
  const [displayedVariant, setDisplayedVariant] = useState<"master" | "large" | "thumb" | "poster" | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ width: number; height: number } | null>(null);
  const [upgradingMaster, setUpgradingMaster] = useState(false);
  const [masterRequested, setMasterRequested] = useState(false);
  const [imageUpgradeFailed, setImageUpgradeFailed] = useState(false);
  const [imageReloadNonce, setImageReloadNonce] = useState(0);
  const swipeStartXRef = useRef<number | null>(null);
  const pointerSwipeRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const lastSwipeNavAtRef = useRef(0);

  // Zoom & Pan state (pinch, double-tap, wheel, drag-pan, keyboard, rotation clamp)
  const [zoomState, setZoomState] = useState<LookCloserZoomState>({ scale: 1, tx: 0, ty: 0 });
  const zoomStateRef = useRef<LookCloserZoomState>(zoomState);
  zoomStateRef.current = zoomState;
  const [isInteractingZoom, setIsInteractingZoom] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panStartRef = useRef<{ pointerId: number; x: number; y: number; tx: number; ty: number } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    scale: number;
    tx: number;
    ty: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const [voiceNoteUrl, setVoiceNoteUrl] = useState<string | null>(null);
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState<string | null>(null);
  const [modalVideoLoading, setModalVideoLoading] = useState(false);
  const [modalVideoError, setModalVideoError] = useState<
    "autoplay_blocked" | "codec_unsupported" | "load_failed" | null
  >(null);
  const [modalVideoPlaying, setModalVideoPlaying] = useState(false);
  const [modalVideoReloadNonce, setModalVideoReloadNonce] = useState(0);

  // Report unmuted playing modal video to Shared Music controller (resumes cleanly on mute/pause/close)
  const modalIsVideo = context?.artwork.media.kind === "video";
  const modalIsMuted = context?.videoState?.muted ?? true;
  useEffect(() => {
    const active = Boolean(context && modalIsVideo && modalVideoPlaying && !modalIsMuted);
    onModalVideoUnmutedPlayingChange?.(active);
    return () => {
      onModalVideoUnmutedPlayingChange?.(false);
    };
  }, [context, modalIsMuted, modalIsVideo, modalVideoPlaying, onModalVideoUnmutedPlayingChange]);

  // Clear voice-note playback flag whenever context changes or modal closes
  useEffect(() => {
    return () => {
      onVoiceNotePlayingChange?.(false);
    };
  }, [context?.artwork.id, onVoiceNotePlayingChange]);

  const getStageSize = useCallback(() => {
    const rect = stageViewportRef.current?.getBoundingClientRect();
    return {
      width: rect && rect.width > 0 ? rect.width : typeof window !== "undefined" ? window.innerWidth * 0.9 : 800,
      height: rect && rect.height > 0 ? rect.height : typeof window !== "undefined" ? window.innerHeight * 0.64 : 520,
    };
  }, []);

  const applyZoom = useCallback(
    (nextScaleRaw: number, nextTx?: number, nextTy?: number) => {
      const nextScale = clampLookCloserZoom(nextScaleRaw);
      const { width, height } = getStageSize();
      const cur = zoomStateRef.current;
      const targetTx = nextTx !== undefined ? nextTx : cur.tx * (nextScale / Math.max(1, cur.scale));
      const targetTy = nextTy !== undefined ? nextTy : cur.ty * (nextScale / Math.max(1, cur.scale));
      const clamped = clampLookCloserPan(targetTx, targetTy, nextScale, width, height);
      setZoomState({ scale: nextScale, tx: clamped.tx, ty: clamped.ty });
    },
    [getStageSize],
  );

  const handleResetZoom = useCallback(() => {
    setZoomState({ scale: 1, tx: 0, ty: 0 });
  }, []);

  const handleStepZoom = useCallback(
    (delta: number) => {
      const cur = zoomStateRef.current;
      applyZoom(cur.scale + delta);
    },
    [applyZoom],
  );

  // Reset zoom & on-demand master request cleanly whenever inspected artwork changes
  useEffect(() => {
    setZoomState({ scale: 1, tx: 0, ty: 0 });
    setNaturalDims(null);
    setMasterRequested(false);
    setUpgradingMaster(false);
    setImageUpgradeFailed(false);
    activePointersRef.current.clear();
    panStartRef.current = null;
    pinchStartRef.current = null;
    pointerSwipeRef.current = null;
  }, [context?.artwork.id]);

  // Clamp pan cleanly on window resize or phone orientation change
  useEffect(() => {
    if (!context || typeof window === "undefined") return;
    const onResize = () => {
      const cur = zoomStateRef.current;
      if (cur.scale <= 1.001) {
        if (cur.tx !== 0 || cur.ty !== 0) setZoomState({ scale: 1, tx: 0, ty: 0 });
        return;
      }
      const { width, height } = getStageSize();
      const clamped = clampLookCloserPan(cur.tx, cur.ty, cur.scale, width, height);
      setZoomState({ scale: cur.scale, tx: clamped.tx, ty: clamped.ty });
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, [context, getStageSize]);

  useFocusTrap({
    open: Boolean(context),
    containerRef,
    initialFocusRef: closeBtnRef,
    onClose,
    lockScroll: true,
  });

  // Keyboard controls: Escape closes, ArrowLeft/Right navigates, +/- zooms, 0 resets zoom
  useEffect(() => {
    if (!context) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (context.artwork.media.kind === "image" && (e.key === "+" || e.key === "=")) {
        e.preventDefault();
        e.stopPropagation();
        handleStepZoom(0.5);
      } else if (context.artwork.media.kind === "image" && (e.key === "-" || e.key === "_")) {
        e.preventDefault();
        e.stopPropagation();
        handleStepZoom(-0.5);
      } else if (context.artwork.media.kind === "image" && e.key === "0") {
        e.preventDefault();
        e.stopPropagation();
        handleResetZoom();
      } else if (onNavigateArtwork && e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        onNavigateArtwork(locale === "ar" ? "next" : "prev");
      } else if (onNavigateArtwork && e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        onNavigateArtwork(locale === "ar" ? "prev" : "next");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [context, onClose, onNavigateArtwork, locale, handleStepZoom, handleResetZoom]);

  // Close-up image loader:
  // 1) Immediately show sharp `large` (2048px) as a normal HTML <img> without blank flash.
  // 2) Only fetch the original `master` when the user taps "Load original" while zoomed in
  //    (or if no `large` preview is available), swapping seamlessly without resetting zoom/pan.
  useEffect(() => {
    if (!context) {
      setDisplayedImageUrl(null);
      setDisplayedVariant(null);
      setUpgradingMaster(false);
      setImageUpgradeFailed(false);
      return;
    }
    if (context.previewUrl) {
      setDisplayedImageUrl(context.previewUrl);
      setDisplayedVariant(context.artwork.media.kind === "video" ? "poster" : "large");
      setUpgradingMaster(false);
      setImageUpgradeFailed(false);
      return;
    }
    if (typeof document === "undefined") {
      setDisplayedImageUrl(null);
      setDisplayedVariant(null);
      return;
    }

    let cancelled = false;
    const ownedUrls = new Set<string>();
    const ac = new AbortController();
    const artwork = context.artwork;
    const isVideoArt = artwork.media.kind === "video";

    const trackUrl = (url: string) => {
      if (url.startsWith("blob:")) ownedUrls.add(url);
    };

    const run = async () => {
      setImageUpgradeFailed(false);
      setUpgradingMaster(false);

      if (!mediaResolver) {
        try {
          const canvas = renderProceduralArtworkCanvas(
            artwork,
            isVideoArt ? "poster" : "full1k",
            2048,
          );
          if (!cancelled) {
            setDisplayedImageUrl(canvas.toDataURL("image/jpeg", 0.92));
            setDisplayedVariant(isVideoArt ? "poster" : "large");
          }
        } catch {
          if (!cancelled) {
            setDisplayedImageUrl(null);
          }
        }
        return;
      }

      const previewRes = await mediaResolver.loadPreviewUrl(artwork, ac.signal);
      if (cancelled) {
        if (previewRes) URL.revokeObjectURL(previewRes);
        return;
      }
      if (previewRes) {
        trackUrl(previewRes);
        setDisplayedImageUrl(previewRes);
        setDisplayedVariant(isVideoArt ? "poster" : "large");
        return;
      }

      // Fallback to loadMasterUrl only if sharp `large` preview could not be resolved
      if (!isVideoArt && mediaResolver.loadMasterUrl) {
        setUpgradingMaster(true);
        const masterAsset = await mediaResolver.loadMasterUrl(artwork, ac.signal);
        if (cancelled) {
          if (masterAsset?.url) URL.revokeObjectURL(masterAsset.url);
          return;
        }
        setUpgradingMaster(false);
        if (masterAsset?.url) {
          trackUrl(masterAsset.url);
          setDisplayedImageUrl(masterAsset.url);
          setDisplayedVariant(masterAsset.variant);
          return;
        }
      }
      setImageUpgradeFailed(true);
    };

    void run();

    return () => {
      cancelled = true;
      ac.abort();
      for (const u of ownedUrls) {
        URL.revokeObjectURL(u);
      }
      ownedUrls.clear();
    };
  }, [context, mediaResolver, imageReloadNonce]);

  // On-demand original (`master`) loader triggered when zoomed in and user taps "Load original"
  useEffect(() => {
    if (!context || !masterRequested || context.artwork.media.kind === "video" || !mediaResolver?.loadMasterUrl) {
      return;
    }
    let cancelled = false;
    let ownedMasterUrl: string | null = null;
    const ac = new AbortController();

    const runMaster = async () => {
      setUpgradingMaster(true);
      setImageUpgradeFailed(false);
      const masterAsset = await mediaResolver.loadMasterUrl!(context.artwork, ac.signal);
      if (cancelled) {
        if (masterAsset?.url) URL.revokeObjectURL(masterAsset.url);
        return;
      }
      if (masterAsset?.url) {
        ownedMasterUrl = masterAsset.url.startsWith("blob:") ? masterAsset.url : null;
        const decodedDims = await preDecodeImageUrl(masterAsset.url, ac.signal);
        if (cancelled) return;
        setDisplayedImageUrl(masterAsset.url);
        setDisplayedVariant(masterAsset.variant);
        if (decodedDims && decodedDims.width > 0 && decodedDims.height > 0) {
          setNaturalDims(decodedDims);
        } else if (masterAsset.width && masterAsset.height) {
          setNaturalDims({ width: masterAsset.width, height: masterAsset.height });
        }
        setUpgradingMaster(false);
        return;
      }
      setUpgradingMaster(false);
      setMasterRequested(false);
      setImageUpgradeFailed(true);
    };

    void runMaster();
    return () => {
      cancelled = true;
      ac.abort();
      if (ownedMasterUrl) URL.revokeObjectURL(ownedMasterUrl);
    };
  }, [context, masterRequested, mediaResolver]);

  // Load optional attached voice note audio
  useEffect(() => {
    if (!context || !mediaResolver?.loadVoiceNoteUrl || !context.artwork.audioNoteId) {
      setVoiceNoteUrl(null);
      return;
    }
    let cancelled = false;
    let ownedVoiceUrl: string | null = null;
    void mediaResolver.loadVoiceNoteUrl(context.artwork).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      ownedVoiceUrl = url;
      setVoiceNoteUrl(url);
    });
    return () => {
      cancelled = true;
      if (ownedVoiceUrl) URL.revokeObjectURL(ownedVoiceUrl);
    };
  }, [context, mediaResolver]);

  const activeSurfaceId = context?.surfaceId ?? context?.artwork.id ?? "";

  const sharedVideoSrc = useMemo(() => {
    if (!context || context.artwork.media.kind !== "video") return null;
    return getVideoSrc?.(activeSurfaceId) ?? getVideoSrc?.(context.artwork.id) ?? null;
  }, [context, getVideoSrc, activeSurfaceId]);

  useEffect(() => {
    if (!context || context.artwork.media.kind !== "video" || sharedVideoSrc) {
      setFallbackVideoUrl(null);
      setModalVideoLoading(false);
      return;
    }
    if (!mediaResolver) {
      setFallbackVideoUrl(null);
      setModalVideoLoading(false);
      return;
    }

    let cancelled = false;
    let ownedUrl: string | null = null;
    const ac = new AbortController();
    setModalVideoLoading(true);
    setModalVideoError(null);

    void mediaResolver.loadVideoUrl(context.artwork, ac.signal).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      setModalVideoLoading(false);
      if (url) {
        ownedUrl = url;
        setFallbackVideoUrl(url);
      } else {
        setModalVideoError("load_failed");
      }
    });

    return () => {
      cancelled = true;
      ac.abort();
      if (ownedUrl) URL.revokeObjectURL(ownedUrl);
    };
  }, [context, sharedVideoSrc, mediaResolver, modalVideoReloadNonce]);

  const videoSrc = sharedVideoSrc ?? fallbackVideoUrl;

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !context || context.artwork.media.kind !== "video" || !videoSrc) return;
    el.muted = context.videoState?.muted ?? true;
    el.playsInline = true;
    if (context.videoState?.state === "playing") {
      const p = el.play();
      if (p && typeof p.catch === "function") {
        p.catch((err: unknown) => {
          const name =
            err && typeof err === "object" && "name" in err
              ? String((err as { name?: unknown }).name ?? "")
              : "";
          if (name === "NotAllowedError") {
            setModalVideoError("autoplay_blocked");
          } else if (name === "NotSupportedError") {
            setModalVideoError("codec_unsupported");
          }
        });
      }
    } else if (context.videoState?.userPaused) {
      el.pause();
    }
  }, [context, videoSrc]);

  if (!context) return null;

  const { artwork, isCinemaScreen, videoState } = context;
  const caption = resolveArtworkCaption(artwork, locale);
  const formattedDate = formatArtworkDate(artwork.takenAt, locale);
  const frameStyle = resolveArtworkFrameStyle({
    artworkFrameStyleId: artwork.frameStyleId,
    artworkMatColor: artwork.matColor,
    themeFrames,
  });
  const frameLabel = locale === "ar" ? frameStyle.label.ar ?? frameStyle.label.en : frameStyle.label.en;
  const isVideo = artwork.media.kind === "video";
  const isPlaying = videoState?.state === "playing" || modalVideoPlaying;
  const isMuted = videoState?.muted ?? true;
  const effectiveErrorReason = modalVideoError ?? videoState?.errorReason ?? null;
  const isVideoPreparing =
    isVideo && (modalVideoLoading || (!videoSrc && videoState?.state === "preparing"));
  const placardNum = String(context.artworkIndex ?? 1).padStart(2, "0");
  const isZoomed = zoomState.scale > 1.01;
  const hasOriginalMaster =
    !isVideo &&
    Boolean(
      mediaResolver?.loadMasterUrl &&
        (mediaResolver.hasVariant?.(artwork, "master") ??
          artwork.media.variants?.some((v) => v.key === "master")),
    );
  const canOfferOriginal =
    hasOriginalMaster && zoomState.scale > 1.25 && displayedVariant !== "master" && !upgradingMaster;

  const triggerHorizontalSwipeNav = (dx: number, dy: number) => {
    if (!onNavigateArtwork || isZoomed) return false;
    if (Math.abs(dx) < 52 || Math.abs(dx) < Math.abs(dy) * 1.25) return false;
    const now = Date.now();
    if (now - lastSwipeNavAtRef.current < 220) return true;
    lastSwipeNavAtRef.current = now;
    const forwardSwipe = locale === "ar" ? dx > 0 : dx < 0;
    onNavigateArtwork(forwardSwipe ? "next" : "prev");
    return true;
  };

  // Interactive gesture handlers for image zoom & pan (mobile pinch + double-tap + drag, desktop wheel + drag)
  const toggleDoubleTapZoom = (clientX: number, clientY: number) => {
    const cur = zoomStateRef.current;
    if (cur.scale > 1.05) {
      handleResetZoom();
      return;
    }
    const rect = stageViewportRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      applyZoom(LOOK_CLOSER_DOUBLE_TAP_ZOOM, 0, 0);
      return;
    }
    const offsetX = clientX - (rect.left + rect.width * 0.5);
    const offsetY = clientY - (rect.top + rect.height * 0.5);
    const targetScale = LOOK_CLOSER_DOUBLE_TAP_ZOOM;
    applyZoom(targetScale, -offsetX * (targetScale - 1), -offsetY * (targetScale - 1));
  };

  const handleImageWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (isVideo) return;
    e.preventDefault();
    e.stopPropagation();
    const cur = zoomStateRef.current;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextScale = clampLookCloserZoom(cur.scale * factor);
    if (nextScale === cur.scale) return;

    const rect = stageViewportRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const cx = e.clientX - (rect.left + rect.width * 0.5);
      const cy = e.clientY - (rect.top + rect.height * 0.5);
      const ratio = nextScale / cur.scale;
      const nextTx = cur.tx * ratio + cx * (1 - ratio);
      const nextTy = cur.ty * ratio + cy * (1 - ratio);
      applyZoom(nextScale, nextTx, nextTy);
    } else {
      applyZoom(nextScale);
    }
  };

  const handleImagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isVideo) return;
    e.stopPropagation();
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture error
    }

    if (activePointersRef.current.size === 2) {
      panStartRef.current = null;
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (p1 && p2) {
        const cur = zoomStateRef.current;
        pinchStartRef.current = {
          dist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          midX: (p1.x + p2.x) * 0.5,
          midY: (p1.y + p2.y) * 0.5,
          scale: cur.scale,
          tx: cur.tx,
          ty: cur.ty,
        };
        setIsInteractingZoom(true);
      }
      return;
    }

    if (activePointersRef.current.size === 1) {
      const cur = zoomStateRef.current;
      // Detect mobile touch double-tap cleanly (desktop uses onDoubleClick)
      if (e.pointerType === "touch") {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time < 320 &&
          Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36
        ) {
          lastTapRef.current = null;
          toggleDoubleTapZoom(e.clientX, e.clientY);
          return;
        }
        lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
      }

      if (cur.scale > 1.01) {
        panStartRef.current = {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          tx: cur.tx,
          ty: cur.ty,
        };
        setIsInteractingZoom(true);
      } else if (onNavigateArtwork) {
        pointerSwipeRef.current = {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
        };
      }
    }
  };

  const handleImagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isVideo || !activePointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (!p1 || !p2) return;
      const start = pinchStartRef.current;
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const nextScale = clampLookCloserZoom(start.scale * (dist / start.dist));
      const midX = (p1.x + p2.x) * 0.5;
      const midY = (p1.y + p2.y) * 0.5;
      const dx = midX - start.midX;
      const dy = midY - start.midY;
      applyZoom(nextScale, start.tx + dx, start.ty + dy);
      return;
    }

    const pan = panStartRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      const dx = e.clientX - pan.x;
      const dy = e.clientY - pan.y;
      if (Math.hypot(dx, dy) > 8) {
        lastTapRef.current = null;
      }
      applyZoom(zoomStateRef.current.scale, pan.tx + dx, pan.ty + dy);
    }
  };

  const handleImagePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerSwipeRef.current?.pointerId === e.pointerId) {
      const start = pointerSwipeRef.current;
      pointerSwipeRef.current = null;
      if (zoomStateRef.current.scale <= 1.01 && activePointersRef.current.size <= 1) {
        triggerHorizontalSwipeNav(e.clientX - start.x, e.clientY - start.y);
      }
    }
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (panStartRef.current?.pointerId === e.pointerId) {
      panStartRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      setIsInteractingZoom(false);
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already released capture
    }
  };

  const handleModalPlayClick = () => {
    setModalVideoError(null);
    const el = videoRef.current;
    if (el) {
      if (isPlaying) {
        el.pause();
        setModalVideoPlaying(false);
      } else {
        el.playsInline = true;
        el.muted = isMuted;
        const p = el.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            setModalVideoPlaying(true);
            setModalVideoError(null);
          }).catch((err: unknown) => {
            const name =
              err && typeof err === "object" && "name" in err
                ? String((err as { name?: unknown }).name ?? "")
                : "";
            setModalVideoPlaying(false);
            if (name === "NotAllowedError") {
              setModalVideoError("autoplay_blocked");
            } else if (name === "NotSupportedError") {
              setModalVideoError("codec_unsupported");
            } else {
              setModalVideoError("load_failed");
            }
          });
        }
      }
    } else if (effectiveErrorReason === "load_failed" || effectiveErrorReason === "load_timeout") {
      setModalVideoReloadNonce((n) => n + 1);
    }
    onToggleVideoPlay?.(activeSurfaceId);
  };

  const handleModalMuteClick = () => {
    const el = videoRef.current;
    if (el) el.muted = !isMuted;
    onToggleVideoMute?.(activeSurfaceId);
  };

  const onTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    // Horizontal photo swipe and swipe-down-to-close are strictly disabled while zoomed in or pinching
    if (e.touches.length === 1 && !isZoomed) {
      swipeStartXRef.current = e.touches[0]!.clientX;
      swipeStartYRef.current = e.touches[0]!.clientY;
    } else {
      swipeStartXRef.current = null;
      swipeStartYRef.current = null;
    }
  };

  const onTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (isZoomed || swipeStartYRef.current === null || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0]!.clientX - (swipeStartXRef.current ?? e.changedTouches[0]!.clientX);
    const dy = e.changedTouches[0]!.clientY - swipeStartYRef.current;
    swipeStartXRef.current = null;
    swipeStartYRef.current = null;
    if (triggerHorizontalSwipeNav(dx, dy)) return;
    if (dy > 72 && Math.abs(dy) > Math.abs(dx) * 1.25 && (containerRef.current?.scrollTop ?? 0) <= 0) {
      onClose();
    }
  };

  const mediaTransformStyle: CSSProperties | undefined =
    !isVideo && (zoomState.scale !== 1 || zoomState.tx !== 0 || zoomState.ty !== 0)
      ? {
          transform: `translate3d(${zoomState.tx}px, ${zoomState.ty}px, 0) scale(${zoomState.scale})`,
        }
      : undefined;

  const honestResolutionText =
    !isVideo && naturalDims && naturalDims.width > 0 && naturalDims.height > 0
      ? t(locale, "artwork.dimensionsLabel", {
          w: formatNumber(locale, naturalDims.width),
          h: formatNumber(locale, naturalDims.height),
        })
      : null;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={caption ?? (isCinemaScreen ? t(locale, "artwork.cinemaTitle") : t(locale, "artwork.lookCloser"))}
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-testid="look-closer-modal"
      data-zoom-scale={zoomState.scale.toFixed(2)}
      data-displayed-variant={displayedVariant ?? ""}
      className="om-closer-backdrop"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !isZoomed) onClose();
      }}
    >
      <div className="om-closer-topbar" onPointerDown={(e) => e.stopPropagation()}>
        {!isVideo && displayedImageUrl && (
          <div className="om-closer-zoom-controls" role="group" aria-label={t(locale, "artwork.zoomIn")}>
            <button
              type="button"
              data-testid="look-closer-zoom-out"
              aria-label={t(locale, "artwork.zoomOut")}
              disabled={zoomState.scale <= LOOK_CLOSER_MIN_ZOOM}
              onClick={() => handleStepZoom(-0.5)}
              className="om-closer-tool-btn"
            >
              <ZoomOut size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="look-closer-zoom-in"
              aria-label={t(locale, "artwork.zoomIn")}
              disabled={zoomState.scale >= LOOK_CLOSER_MAX_ZOOM}
              onClick={() => handleStepZoom(0.5)}
              className="om-closer-tool-btn"
            >
              <ZoomIn size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
            {isZoomed && (
              <button
                type="button"
                data-testid="look-closer-zoom-reset"
                aria-label={t(locale, "artwork.zoomReset")}
                onClick={handleResetZoom}
                className="om-closer-tool-btn om-closer-tool-btn--label"
              >
                <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="om-tabular">{Math.round(zoomState.scale * 100)}%</span>
              </button>
            )}
            {canOfferOriginal && (
              <button
                type="button"
                data-testid="look-closer-load-original"
                onClick={() => setMasterRequested(true)}
                className="om-closer-tool-btn om-closer-tool-btn--label"
              >
                <span>{t(locale, "artwork.loadOriginal")}</span>
              </button>
            )}
            {!isVideo && displayedVariant === "master" && isZoomed && (
              <span
                data-testid="look-closer-showing-original"
                className="om-closer-tool-btn om-closer-tool-btn--label"
              >
                {t(locale, "artwork.showingOriginal")}
              </span>
            )}
          </div>
        )}

        <button
          ref={closeBtnRef}
          type="button"
          data-testid="look-closer-close"
          onClick={onClose}
          aria-label={t(locale, "artwork.close")}
          className="om-closer-close"
        >
          <X size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>

      <div className="om-closer-stage" onPointerDown={(e) => e.stopPropagation()}>
        {onNavigateArtwork && (
          <button
            type="button"
            data-testid="look-closer-prev"
            aria-label={t(locale, "artwork.prevArtwork")}
            onClick={() => onNavigateArtwork("prev")}
            className="om-closer-nav-btn"
          >
            <ChevronLeft size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
          </button>
        )}

        {isVideo && videoSrc ? (
          <video
            ref={videoRef}
            src={videoSrc}
            poster={displayedImageUrl ?? undefined}
            muted={isMuted}
            playsInline
            loop
            onPlay={() => {
              setModalVideoPlaying(true);
              setModalVideoError(null);
            }}
            onPause={() => setModalVideoPlaying(false)}
            onError={(e) => {
              const code = e.currentTarget.error?.code;
              setModalVideoPlaying(false);
              setModalVideoError(code === 4 || code === 3 ? "codec_unsupported" : "load_failed");
            }}
            data-testid="look-closer-video"
            className="om-closer-media"
          />
        ) : displayedImageUrl ? (
          <div
            ref={stageViewportRef}
            data-testid="look-closer-zoom-viewport"
            data-zoomed={isZoomed ? "true" : undefined}
            className={`om-closer-zoom-viewport ${isZoomed ? "om-closer-zoom-viewport--zoomed" : ""}`.trim()}
            onWheel={handleImageWheel}
            onPointerDown={handleImagePointerDown}
            onPointerMove={handleImagePointerMove}
            onPointerUp={handleImagePointerEnd}
            onPointerCancel={handleImagePointerEnd}
            onDoubleClick={(e) => {
              e.stopPropagation();
              toggleDoubleTapZoom(e.clientX, e.clientY);
            }}
          >
            <img
              src={displayedImageUrl}
              alt={caption ?? ""}
              draggable={false}
              data-testid="look-closer-image"
              style={mediaTransformStyle}
              className={`om-closer-media om-closer-media--zoomable ${
                isInteractingZoom ? "om-closer-media--interacting" : ""
              }`.trim()}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNaturalDims({ width: el.naturalWidth, height: el.naturalHeight });
                }
              }}
            />
            {upgradingMaster && (
              <div
                className="om-closer-status-badge"
                data-testid="look-closer-upgrading"
                role="status"
                aria-live="polite"
              >
                {masterRequested
                  ? t(locale, "artwork.loadingOriginal")
                  : t(locale, "artwork.loadingFullDetail")}
              </div>
            )}
          </div>
        ) : (
          <div className="om-closer-media-fallback om-small">
            {isVideo ? t(locale, "artwork.videoUnavailable") : t(locale, "artwork.lookCloser")}
          </div>
        )}

        {onNavigateArtwork && (
          <button
            type="button"
            data-testid="look-closer-next"
            aria-label={t(locale, "artwork.nextArtwork")}
            onClick={() => onNavigateArtwork("next")}
            className="om-closer-nav-btn"
          >
            <ChevronRight size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Museum Placard below artwork (Section 8.3, R-167, R-211) */}
      <div className="om-closer-placard" onPointerDown={(e) => e.stopPropagation()}>
        <Placard
          label={
            isCinemaScreen
              ? t(locale, "artwork.cinemaTitle")
              : t(locale, "artwork.placardNumber", { num: placardNum })
          }
        />

        {caption && (
          <p data-testid="look-closer-caption" className="om-closer-caption">
            {caption}
          </p>
        )}

        {(formattedDate || (!isCinemaScreen && frameLabel) || artwork.isFavorite || honestResolutionText) && (
          <div className="om-closer-meta">
            {formattedDate && <span data-testid="look-closer-date">{formattedDate}</span>}
            {!isCinemaScreen && frameLabel && (
              <span data-testid="look-closer-frame">{frameLabel}</span>
            )}
            {honestResolutionText && (
              <span data-testid="look-closer-dimensions" className="om-tabular">
                {honestResolutionText}
              </span>
            )}
            {artwork.isFavorite && (
              <span data-testid="look-closer-favorite">{t(locale, "artwork.favorite")}</span>
            )}
          </div>
        )}

        {!isVideo && displayedImageUrl && !imageUpgradeFailed && (
          <p className="om-closer-meta om-closer-zoom-hint">{t(locale, "artwork.zoomHint")}</p>
        )}

        {!isVideo && imageUpgradeFailed && (
          <div className="om-closer-actions" data-testid="look-closer-image-error" role="status">
            <span className="om-closer-meta">{t(locale, "artwork.imageLoadFailed")}</span>
            <button
              type="button"
              data-testid="look-closer-image-retry"
              onClick={() => setImageReloadNonce((n) => n + 1)}
              className="om-hud-btn om-hud-surface"
            >
              {t(locale, "artwork.imageRetry")}
            </button>
          </div>
        )}

        {voiceNoteUrl && (
          <div data-testid="look-closer-voice-note" className="om-closer-audio">
            <span className="om-caption om-closer-audio-label">
              <Mic size={14} strokeWidth={1.5} aria-hidden="true" />
              {t(locale, "creator.voiceNoteTitle")}
            </span>
            <audio
              controls
              src={voiceNoteUrl}
              className="om-closer-audio-el"
              onPlay={() => onVoiceNotePlayingChange?.(true)}
              onPause={() => onVoiceNotePlayingChange?.(false)}
              onEnded={() => onVoiceNotePlayingChange?.(false)}
            />
          </div>
        )}

        {isVideo && (
          <div className="om-closer-actions">
            <button
              type="button"
              data-testid="look-closer-video-play"
              onClick={handleModalPlayClick}
              className="om-hud-btn om-hud-surface"
            >
              {isPlaying ? (
                <Pause size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>
                {isPlaying
                  ? t(locale, "artwork.videoPause")
                  : effectiveErrorReason === "load_failed" || effectiveErrorReason === "load_timeout"
                    ? t(locale, "artwork.videoRetry")
                    : t(locale, "artwork.videoPlay")}
              </span>
            </button>
            <button
              type="button"
              data-testid="look-closer-video-mute"
              onClick={handleModalMuteClick}
              aria-pressed={!isMuted}
              className="om-hud-btn om-hud-surface"
            >
              {isMuted ? (
                <VolumeX size={16} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Volume2 size={16} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span>{isMuted ? t(locale, "artwork.videoUnmute") : t(locale, "artwork.videoMute")}</span>
            </button>
          </div>
        )}

        {isVideo && (
          <>
            {isVideoPreparing && (
              <p data-testid="look-closer-video-status" className="om-closer-meta">
                {t(locale, "artwork.videoPreparing")}
              </p>
            )}
            {!isVideoPreparing && effectiveErrorReason === "autoplay_blocked" && (
              <p data-testid="look-closer-video-status" className="om-closer-meta">
                {t(locale, "artwork.videoAutoplayBlocked")}
              </p>
            )}
            {!isVideoPreparing && effectiveErrorReason === "codec_unsupported" && (
              <p data-testid="look-closer-video-status" className="om-closer-meta">
                {t(locale, "artwork.videoUnsupportedCodec")}
              </p>
            )}
            {!isVideoPreparing &&
              (effectiveErrorReason === "load_failed" || effectiveErrorReason === "load_timeout") && (
                <p data-testid="look-closer-video-status" className="om-closer-meta">
                  {t(locale, "artwork.videoLoadFailed")}
                </p>
              )}
            {isPlaying && isMuted && !effectiveErrorReason && (
              <p className="om-closer-meta">{t(locale, "artwork.videoMutedHint")}</p>
            )}
          </>
        )}

        {(onPointAtArtwork || onNavigateArtwork) && (
          <div className="om-closer-actions">
            {onNavigateArtwork && (
              <div className="om-closer-nav-mobile">
                <button
                  type="button"
                  aria-label={t(locale, "artwork.prevArtwork")}
                  onClick={() => onNavigateArtwork("prev")}
                  className="om-hud-btn om-hud-surface"
                >
                  <ChevronLeft size={18} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t(locale, "artwork.nextArtwork")}
                  onClick={() => onNavigateArtwork("next")}
                  className="om-hud-btn om-hud-surface"
                >
                  <ChevronRight size={18} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
                </button>
              </div>
            )}
            {onPointAtArtwork && (
              <button
                type="button"
                data-testid="look-closer-point-btn"
                onClick={() => onPointAtArtwork(artwork.id)}
                className={`om-hud-btn om-hud-surface ${isPointed ? "om-hud-btn--active" : ""}`.trim()}
              >
                <MapPin size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {isPointed ? t(locale, "mp.pointArtworkClear") : t(locale, "mp.pointArtworkBtn")}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
