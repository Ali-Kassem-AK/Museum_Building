import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale, MuseumArtwork } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { resolveArtworkFrameStyle, type ThemeFrameEntry } from "./frameStyles.js";
import { renderProceduralArtworkCanvas } from "./demoArtworks.js";
import type { VideoItemSnapshot } from "./videoManager.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";

export interface LookCloserArtworkContext {
  artwork: MuseumArtwork;
  isCinemaScreen: boolean;
  /** Exact managed surface id (`artwork.id` or `cinema:<artwork.id>`). */
  surfaceId?: string;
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
 * Formats an optional ISO date string (`YYYY-MM-DD`) cleanly for EN/AR without inventing missing dates.
 */
export function formatArtworkDate(
  takenAt: string | undefined,
  locale: Locale,
): string | null {
  if (!takenAt || !/^\d{4}-\d{2}-\d{2}$/.test(takenAt)) return null;
  try {
    const [y, m, d] = takenAt.split("-").map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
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
}: LookCloserModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);
  const [voiceNoteUrl, setVoiceNoteUrl] = useState<string | null>(null);
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState<string | null>(null);
  const [modalVideoLoading, setModalVideoLoading] = useState(false);
  const [modalVideoError, setModalVideoError] = useState<"autoplay_blocked" | "codec_unsupported" | "load_failed" | null>(null);
  const [modalVideoPlaying, setModalVideoPlaying] = useState(false);
  const [modalVideoReloadNonce, setModalVideoReloadNonce] = useState(0);

  // Close cleanly on Escape without leaking keystrokes into WalkInputController
  useEffect(() => {
    if (!context) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    closeBtnRef.current?.focus();
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [context, onClose]);

  // Render high-res preview (preferring real local/remote mediaResolver, falling back to procedural demo)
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
      if (ownedObjectUrl) {
        URL.revokeObjectURL(ownedObjectUrl);
      }
    };
  }, [context, mediaResolver]);

  // Load optional attached voice note audio for Look Closer playback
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

  // If 3D surface hasn't prepared a Blob URL yet (e.g. opened from far away), load the video
  // directly via `mediaResolver.loadVideoUrl()` so Look Closer ALWAYS plays real video!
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
      if (ownedUrl) {
        URL.revokeObjectURL(ownedUrl);
      }
    };
  }, [context, sharedVideoSrc, mediaResolver, modalVideoReloadNonce]);

  const videoSrc = sharedVideoSrc ?? fallbackVideoUrl;

  // Sync modal video preview element play/mute state safely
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
  const aspectRatio = artwork.media.width / Math.max(1, artwork.media.height);

  // Synchronous user-gesture Play/Pause so mobile & desktop browsers ALWAYS honor Play clicks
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
    if (el) {
      el.muted = !isMuted;
    }
    onToggleVideoMute?.(activeSurfaceId);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={caption ?? (isCinemaScreen ? t(locale, "artwork.cinemaTitle") : t(locale, "artwork.lookCloser"))}
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-testid="look-closer-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      style={{
        background: "rgba(35, 22, 32, 0.72)",
        backdropFilter: "blur(8px)",
        paddingTop: "max(12px, env(safe-area-inset-top))",
        paddingBottom: "max(12px, env(safe-area-inset-bottom))",
        paddingLeft: "max(12px, env(safe-area-inset-left))",
        paddingRight: "max(12px, env(safe-area-inset-right))",
      }}
      onPointerDown={(e) => {
        // Prevent pointer events from passing through to the 3D drag-look surface
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="relative w-full max-w-3xl max-h-[90dvh] rounded-3xl overflow-hidden flex flex-col sm:flex-row"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "0 20px 55px rgba(30, 15, 25, 0.35)",
          color: "var(--om-ink)",
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Artwork visual stage (preserves exact original aspect ratio) */}
        <div
          className="relative flex-1 min-h-[180px] sm:min-h-[300px] max-h-[55dvh] sm:max-h-[82dvh] flex items-center justify-center p-3 sm:p-5"
          style={{ background: isVideo ? "#1E1828" : "#F8EEF2" }}
        >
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
              className="max-w-full max-h-full rounded-xl object-contain"
              style={{ aspectRatio: String(aspectRatio) }}
            />
          ) : generatedPreviewUrl ? (
            <img
              src={generatedPreviewUrl}
              alt={caption ?? ""}
              data-testid="look-closer-image"
              className="max-w-full max-h-full rounded-xl object-contain shadow-md"
              style={{
                aspectRatio: String(aspectRatio),
                border:
                  frameStyle.hasOuterBars
                    ? `6px solid ${frameStyle.frameColor}`
                    : "none",
              }}
            />
          ) : (
            <div
              className="w-full h-44 rounded-xl flex items-center justify-center text-sm font-semibold"
              style={{ background: "#EEDCE3", color: "var(--om-ink-muted)" }}
            >
              {isVideo ? t(locale, "artwork.videoUnavailable") : t(locale, "artwork.lookCloser")}
            </div>
          )}

          {artwork.isFavorite && (
            <span
              data-testid="look-closer-favorite"
              className="absolute top-3 start-3 rounded-full px-3 py-1 text-xs font-bold"
              style={{
                background: "rgba(232, 106, 138, 0.92)",
                color: "#ffffff",
              }}
            >
              ♥ {t(locale, "artwork.favorite")}
            </span>
          )}
        </div>

        {/* Metadata & Controls column */}
        <div className="w-full sm:w-72 shrink-0 p-4 sm:p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--om-primary-deep)" }}>
                {isCinemaScreen ? t(locale, "artwork.cinemaTitle") : t(locale, "artwork.lookCloser")}
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                data-testid="look-closer-close"
                onClick={onClose}
                aria-label={t(locale, "artwork.close")}
                className="inline-flex items-center justify-center rounded-full min-w-[44px] min-h-[44px] px-3 text-sm font-bold border transition-transform active:scale-95"
                style={{
                  background: "var(--om-surface-soft)",
                  borderColor: "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              >
                ✕
              </button>
            </div>

            {/* Caption — rendered strictly when artwork.caption is present (never invented) */}
            {caption && (
              <p
                data-testid="look-closer-caption"
                className="text-base sm:text-lg font-bold leading-snug m-0"
                style={{ color: "var(--om-ink)" }}
              >
                {caption}
              </p>
            )}

            {/* Available metadata rows — omitted cleanly when absent */}
            <dl className="flex flex-col gap-1.5 text-xs m-0" style={{ color: "var(--om-ink-muted)" }}>
              {formattedDate && (
                <div className="flex items-center justify-between gap-2" data-testid="look-closer-date">
                  <dt className="font-semibold">{t(locale, "artwork.dateLabel")}</dt>
                  <dd className="m-0 font-medium" style={{ color: "var(--om-ink)" }}>
                    {formattedDate}
                  </dd>
                </div>
              )}
              {!isCinemaScreen && frameLabel && (
                <div className="flex items-center justify-between gap-2" data-testid="look-closer-frame">
                  <dt className="font-semibold">{t(locale, "artwork.frameLabel")}</dt>
                  <dd className="m-0 font-medium" style={{ color: "var(--om-ink)" }}>
                    {frameLabel}
                  </dd>
                </div>
              )}
            </dl>

            {/* Optional attached voice note player */}
            {voiceNoteUrl && (
              <div
                data-testid="look-closer-voice-note"
                className="rounded-2xl p-2.5 flex flex-col gap-1.5"
                style={{ background: "var(--om-surface-soft)", border: "1px solid var(--om-border-soft)" }}
              >
                <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  🎙️ {t(locale, "creator.voiceNoteTitle")}
                </span>
                <audio controls src={voiceNoteUrl} className="w-full h-9" />
              </div>
            )}

            {/* Video playback controls & honest status inside Look Closer */}
            {isVideo && (
              <div className="flex flex-col gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="look-closer-video-play"
                    onClick={handleModalPlayClick}
                    className="flex-1 min-h-[44px] rounded-full px-3 text-xs sm:text-sm font-bold transition-transform active:scale-95"
                    style={{
                      background: "var(--om-primary-deep)",
                      color: "#ffffff",
                    }}
                  >
                    {isPlaying
                      ? t(locale, "artwork.videoPause")
                      : effectiveErrorReason === "load_failed" || effectiveErrorReason === "load_timeout"
                        ? t(locale, "artwork.videoRetry")
                        : t(locale, "artwork.videoPlay")}
                  </button>
                  <button
                    type="button"
                    data-testid="look-closer-video-mute"
                    onClick={handleModalMuteClick}
                    aria-pressed={!isMuted}
                    className="flex-1 min-h-[44px] rounded-full px-3 text-xs sm:text-sm font-bold border transition-transform active:scale-95"
                    style={{
                      background: isMuted ? "var(--om-surface-soft)" : "#d6f5e3",
                      borderColor: "var(--om-border-soft)",
                      color: isMuted ? "var(--om-ink)" : "var(--om-mint-text)",
                    }}
                  >
                    {isMuted ? t(locale, "artwork.videoUnmute") : t(locale, "artwork.videoMute")}
                  </button>
                </div>
                {isVideoPreparing && (
                  <p data-testid="look-closer-video-status" className="text-[11px] m-0 font-semibold" style={{ color: "var(--om-ink-muted)" }}>
                    {t(locale, "artwork.videoPreparing")}
                  </p>
                )}
                {!isVideoPreparing && effectiveErrorReason === "autoplay_blocked" && (
                  <p data-testid="look-closer-video-status" className="text-[11px] m-0 font-semibold" style={{ color: "var(--om-primary-deep)" }}>
                    {t(locale, "artwork.videoAutoplayBlocked")}
                  </p>
                )}
                {!isVideoPreparing && effectiveErrorReason === "codec_unsupported" && (
                  <p data-testid="look-closer-video-status" className="text-[11px] m-0 font-semibold" style={{ color: "#9f1239" }}>
                    {t(locale, "artwork.videoUnsupportedCodec")}
                  </p>
                )}
                {!isVideoPreparing &&
                  (effectiveErrorReason === "load_failed" || effectiveErrorReason === "load_timeout") && (
                    <p data-testid="look-closer-video-status" className="text-[11px] m-0 font-semibold" style={{ color: "#9f1239" }}>
                      {t(locale, "artwork.videoLoadFailed")}
                    </p>
                  )}
                {isPlaying && isMuted && !effectiveErrorReason && (
                  <p className="text-[11px] m-0" style={{ color: "var(--om-ink-muted)" }}>
                    {t(locale, "artwork.videoMutedHint")}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            {onPointAtArtwork && (
              <button
                type="button"
                data-testid="look-closer-point-btn"
                onClick={() => onPointAtArtwork(artwork.id)}
                className="w-full min-h-[44px] rounded-full px-4 text-sm font-bold text-white transition-transform active:scale-95"
                style={{
                  background: isPointed ? "#059669" : "var(--om-primary-deep)",
                }}
              >
                {isPointed ? t(locale, "mp.pointArtworkClear") : t(locale, "mp.pointArtworkBtn")}
              </button>
            )}
            <button
              type="button"
              data-testid="look-closer-close"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-full px-4 text-sm font-bold border transition-transform active:scale-95"
              style={{
                background: "var(--om-surface-soft)",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              {t(locale, "artwork.close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
