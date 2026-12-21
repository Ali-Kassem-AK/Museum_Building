import { useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight, MapPin, Mic, Pause, Play, Volume2, VolumeX, X } from "lucide-react";
import type { Locale, MuseumArtwork } from "@our-museum/shared";
import { Placard, t, useFocusTrap } from "@our-museum/ui";
import { resolveArtworkFrameStyle, type ThemeFrameEntry } from "./frameStyles.js";
import { renderProceduralArtworkCanvas } from "./demoArtworks.js";
import type { VideoItemSnapshot } from "./videoManager.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";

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
}: LookCloserModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const swipeStartYRef = useRef<number | null>(null);

  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);
  const [voiceNoteUrl, setVoiceNoteUrl] = useState<string | null>(null);
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState<string | null>(null);
  const [modalVideoLoading, setModalVideoLoading] = useState(false);
  const [modalVideoError, setModalVideoError] = useState<
    "autoplay_blocked" | "codec_unsupported" | "load_failed" | null
  >(null);
  const [modalVideoPlaying, setModalVideoPlaying] = useState(false);
  const [modalVideoReloadNonce, setModalVideoReloadNonce] = useState(0);

  useFocusTrap({
    open: Boolean(context),
    containerRef,
    initialFocusRef: closeBtnRef,
    onClose,
    lockScroll: false,
  });

  // Escape closes, ArrowLeft/ArrowRight navigates neighbor artworks without leaking into walk controls
  useEffect(() => {
    if (!context) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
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
  }, [context, onClose, onNavigateArtwork, locale]);

  // Render high-res preview
  useEffect(() => {
    if (!context) {
      setGeneratedPreviewUrl(null);
      return;
    }
    if (context.previewUrl) {
      setGeneratedPreviewUrl(context.previewUrl);
      return;
    }
    if (typeof document === "undefined") {
      setGeneratedPreviewUrl(null);
      return;
    }

    let cancelled = false;
    let ownedObjectUrl: string | null = null;
    const ac = new AbortController();

    if (mediaResolver) {
      void mediaResolver.loadPreviewUrl(context.artwork, ac.signal).then((url) => {
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        if (url) {
          ownedObjectUrl = url;
          setGeneratedPreviewUrl(url);
        } else {
          try {
            const canvas = renderProceduralArtworkCanvas(
              context.artwork,
              context.artwork.media.kind === "video" ? "poster" : "full1k",
            );
            setGeneratedPreviewUrl(canvas.toDataURL("image/jpeg", 0.9));
          } catch {
            setGeneratedPreviewUrl(null);
          }
        }
      });
    } else {
      try {
        const canvas = renderProceduralArtworkCanvas(
          context.artwork,
          context.artwork.media.kind === "video" ? "poster" : "full1k",
        );
        setGeneratedPreviewUrl(canvas.toDataURL("image/jpeg", 0.9));
      } catch {
        setGeneratedPreviewUrl(null);
      }
    }

    return () => {
      cancelled = true;
      ac.abort();
      if (ownedObjectUrl) URL.revokeObjectURL(ownedObjectUrl);
    };
  }, [context, mediaResolver]);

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

  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1) {
      swipeStartYRef.current = e.touches[0]!.clientY;
    }
  };

  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (swipeStartYRef.current === null || e.changedTouches.length !== 1) return;
    const dy = e.changedTouches[0]!.clientY - swipeStartYRef.current;
    swipeStartYRef.current = null;
    if (dy > 72 && (containerRef.current?.scrollTop ?? 0) <= 0) {
      onClose();
    }
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={caption ?? (isCinemaScreen ? t(locale, "artwork.cinemaTitle") : t(locale, "artwork.lookCloser"))}
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-testid="look-closer-modal"
      className="om-closer-backdrop"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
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
            poster={generatedPreviewUrl ?? undefined}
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
        ) : generatedPreviewUrl ? (
          <img
            src={generatedPreviewUrl}
            alt={caption ?? ""}
            data-testid="look-closer-image"
            className="om-closer-media"
          />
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

        {(formattedDate || (!isCinemaScreen && frameLabel) || artwork.isFavorite) && (
          <div className="om-closer-meta">
            {formattedDate && <span data-testid="look-closer-date">{formattedDate}</span>}
            {!isCinemaScreen && frameLabel && (
              <span data-testid="look-closer-frame">{frameLabel}</span>
            )}
            {artwork.isFavorite && (
              <span data-testid="look-closer-favorite">{t(locale, "artwork.favorite")}</span>
            )}
          </div>
        )}

        {voiceNoteUrl && (
          <div data-testid="look-closer-voice-note" className="om-closer-audio">
            <span className="om-caption om-closer-audio-label">
              <Mic size={14} strokeWidth={1.5} aria-hidden="true" />
              {t(locale, "creator.voiceNoteTitle")}
            </span>
            <audio controls src={voiceNoteUrl} className="om-closer-audio-el" />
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
