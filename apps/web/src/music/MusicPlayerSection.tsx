import { useEffect, useRef, useState } from "react";
import {
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatMusicTime, type Locale, type MusicRepeatMode } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { MusicArtworkTile } from "./MusicArtworkTile.js";
import type { MusicPlayerSnapshot, PlayableMusicTrack } from "./musicPlayerController.js";

export interface MusicPlayerSectionProps {
  locale: Locale;
  compact: boolean;
  canControl: boolean;
  currentSong: PlayableMusicTrack | null;
  snapshot: MusicPlayerSnapshot;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (positionSec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSetVolume: (percent: number) => void;
  onToggleMute: () => void;
  onPauseForMe: () => void;
  onRejoin: () => void;
}

function getVolumeIcon(muted: boolean, volume: number) {
  if (muted || volume <= 0) return VolumeX;
  if (volume < 50) return Volume1;
  return Volume2;
}

function getRepeatAriaKey(repeat: MusicRepeatMode): "music.ariaRepeatOff" | "music.ariaRepeatAll" | "music.ariaRepeatOne" {
  if (repeat === "all") return "music.ariaRepeatAll";
  if (repeat === "one") return "music.ariaRepeatOne";
  return "music.ariaRepeatOff";
}

/**
 * Exact Section 5 Player Mode Layout (regular + compact < 500px height):
 * - Regular: Now playing (72px), Progress bar (44px, LTR, drag time bubble, seek on release),
 *   Controls row (64px, LTR: Shuffle 44, Prev 48/24, Play 64 circle/28, Next 48/24, Repeat 44),
 *   Volume row (44px) or iOS/iPadOS note.
 * - Visitor without control: read-only progress bar, "The owner is choosing the music." + 44px "Pause for me"
 *   (changing to "Paused for you" + "Rejoin"), volume row.
 * - Compact (< 500px): 48px art, title/artist, Prev, Play (48px), Next + ellipsis menu (Shuffle, Repeat, Volume),
 *   progress below.
 */
export function MusicPlayerSection({
  locale,
  compact,
  canControl,
  currentSong,
  snapshot,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onSetVolume,
  onToggleMute,
  onPauseForMe,
  onRejoin,
}: MusicPlayerSectionProps) {
  const { roomState, isLoading, currentTimeSec, durationSec, joined, declinedJoin, pausedForMe, volume, muted, iosVolumeLocked, playbackError } =
    snapshot;

  const progressRef = useRef<HTMLDivElement | null>(null);
  const volumeRef = useRef<HTMLDivElement | null>(null);
  const compactMenuRef = useRef<HTMLDivElement | null>(null);

  const [draggingSeekSec, setDraggingSeekSec] = useState<number | null>(null);
  const [draggingVol, setDraggingVol] = useState(false);
  const [compactMenuOpen, setCompactMenuOpen] = useState(false);

  useEffect(() => {
    if (!compactMenuOpen) return;
    const onDocDown = (e: PointerEvent) => {
      if (compactMenuRef.current && !compactMenuRef.current.contains(e.target as Node)) {
        setCompactMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setCompactMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [compactMenuOpen]);

  const effectiveDuration = Math.max(0, durationSec || currentSong?.durationSec || 0);
  const shownSec = draggingSeekSec !== null ? draggingSeekSec : Math.min(effectiveDuration || currentTimeSec, currentTimeSec);
  const progressPct =
    effectiveDuration > 0 ? Math.max(0, Math.min(100, (shownSec / effectiveDuration) * 100)) : 0;

  const computeSeekFromPointer = (clientX: number): number => {
    const el = progressRef.current;
    if (!el || effectiveDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * effectiveDuration;
  };

  const computeVolFromPointer = (clientX: number): number => {
    const el = volumeRef.current;
    if (!el) return volume;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return volume;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * 100);
  };

  const VolumeIcon = getVolumeIcon(muted, volume);
  const RepeatIcon = roomState.repeat === "one" ? Repeat1 : Repeat;
  const displayedVol = muted ? 0 : volume;

  const songTitle = currentSong ? currentSong.title : t(locale, "music.title");
  const songArtist = currentSong
    ? currentSong.artist || t(locale, "music.unknownArtist")
    : "";

  const isPlayingVisual = roomState.playing && !pausedForMe && joined;
  const needsRejoin = declinedJoin || pausedForMe;

  const renderProgressBar = () => (
    <div className="mu-progress-block">
      <div
        ref={progressRef}
        role={canControl ? "slider" : "progressbar"}
        tabIndex={canControl ? 0 : -1}
        aria-label={t(locale, "music.ariaProgress")}
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(shownSec)}
        aria-valuetext={`${formatMusicTime(shownSec)} / ${formatMusicTime(effectiveDuration)}`}
        data-testid="music-progress-bar"
        className={
          !canControl
            ? "mu-slider-hit mu-slider-hit--readonly"
            : draggingSeekSec !== null
              ? "mu-slider-hit mu-slider-hit--dragging"
              : "mu-slider-hit"
        }
        onPointerDown={(e) => {
          if (!canControl || !currentSong || effectiveDuration <= 0) return;
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Ignore
          }
          setDraggingSeekSec(computeSeekFromPointer(e.clientX));
        }}
        onPointerMove={(e) => {
          if (draggingSeekSec === null) return;
          setDraggingSeekSec(computeSeekFromPointer(e.clientX));
        }}
        onPointerUp={(e) => {
          if (draggingSeekSec === null) return;
          const target = computeSeekFromPointer(e.clientX);
          setDraggingSeekSec(null);
          // Section 5: send the seek ONLY on release
          onSeek(target);
        }}
        onPointerCancel={() => setDraggingSeekSec(null)}
        onKeyDown={(e) => {
          if (!canControl || !currentSong || effectiveDuration <= 0) return;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onSeek(Math.min(effectiveDuration, shownSec + 5));
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onSeek(Math.max(0, shownSec - 5));
          }
        }}
      >
        {draggingSeekSec !== null && (
          <span
            className="mu-seek-bubble"
            style={{ left: `${progressPct}%` }}
            data-testid="music-seek-preview"
          >
            {formatMusicTime(draggingSeekSec)}
          </span>
        )}
        <div className="mu-slider-track">
          <div className="mu-slider-fill" style={{ width: `${progressPct}%` }} />
          {canControl && <div className="mu-slider-thumb" style={{ left: `${progressPct}%` }} />}
        </div>
      </div>
      <div className="mu-progress-times">
        <span data-testid="music-time-current">{formatMusicTime(shownSec)}</span>
        <span data-testid="music-time-total">{formatMusicTime(effectiveDuration)}</span>
      </div>
    </div>
  );

  const renderVolumeControl = () => {
    if (iosVolumeLocked) {
      return (
        <p className="mu-ios-volume-note" data-testid="music-ios-volume-note">
          {t(locale, "music.iosVolumeHint")}
        </p>
      );
    }
    return (
      <div className="mu-volume-row">
        <button
          type="button"
          className="mu-icon-btn"
          aria-label={muted ? t(locale, "music.ariaUnmute") : t(locale, "music.ariaMute")}
          data-testid="music-mute-btn"
          onClick={onToggleMute}
        >
          <VolumeIcon size={20} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <div className="mu-volume-slider-wrap">
          <div
            ref={volumeRef}
            role="slider"
            tabIndex={0}
            aria-label={t(locale, "music.ariaVolume")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayedVol}
            data-testid="music-volume-slider"
            className={draggingVol ? "mu-slider-hit mu-slider-hit--dragging" : "mu-slider-hit"}
            onPointerDown={(e) => {
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore
              }
              setDraggingVol(true);
              onSetVolume(computeVolFromPointer(e.clientX));
            }}
            onPointerMove={(e) => {
              if (!draggingVol) return;
              onSetVolume(computeVolFromPointer(e.clientX));
            }}
            onPointerUp={(e) => {
              if (!draggingVol) return;
              onSetVolume(computeVolFromPointer(e.clientX));
              setDraggingVol(false);
            }}
            onPointerCancel={() => setDraggingVol(false)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                onSetVolume(Math.min(100, displayedVol + 5));
              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                onSetVolume(Math.max(0, displayedVol - 5));
              }
            }}
          >
            <div className="mu-slider-track">
              <div className="mu-slider-fill" style={{ width: `${displayedVol}%` }} />
              <div className="mu-slider-thumb" style={{ left: `${displayedVol}%` }} />
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (compact) {
    return (
      <section className="mu-player mu-player--compact" data-testid="music-player-compact">
        <div className="mu-compact-row">
          <MusicArtworkTile coverUrl={currentSong?.coverUrl} size={48} />
          <div className="mu-compact-meta">
            <p className="mu-compact-title" data-testid="music-now-title">
              {songTitle}
            </p>
            {songArtist && (
              <p className="mu-compact-artist" data-testid="music-now-artist">
                {songArtist}
              </p>
            )}
          </div>
          {canControl ? (
            <div className="mu-compact-transport">
              <button
                type="button"
                className="mu-icon-btn"
                aria-label={t(locale, "music.ariaPrevious")}
                data-testid="music-prev-btn"
                disabled={!currentSong}
                onClick={onPrevious}
              >
                <SkipBack size={20} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="mu-play-btn mu-play-btn--48"
                aria-label={
                  isLoading
                    ? t(locale, "music.ariaLoading")
                    : isPlayingVisual
                      ? t(locale, "music.ariaPause")
                      : t(locale, "music.ariaPlay")
                }
                data-testid="music-play-btn"
                onClick={needsRejoin ? onRejoin : onTogglePlayPause}
              >
                {isLoading ? (
                  <span className="mu-spinner" aria-hidden="true" />
                ) : isPlayingVisual ? (
                  <Pause size={24} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Play size={24} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="mu-icon-btn"
                aria-label={t(locale, "music.ariaNext")}
                data-testid="music-next-btn"
                disabled={!currentSong}
                onClick={onNext}
              >
                <SkipForward size={20} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="mu-text-btn"
              data-testid={needsRejoin ? "music-rejoin-btn" : "music-pause-for-me-btn"}
              onClick={needsRejoin ? onRejoin : onPauseForMe}
            >
              {needsRejoin ? t(locale, "music.rejoin") : t(locale, "music.pauseForMe")}
            </button>
          )}
          <div className="mu-compact-menu-wrap" ref={compactMenuRef}>
            <button
              type="button"
              className="mu-icon-btn"
              aria-label={t(locale, "music.ariaMoreOptions")}
              aria-expanded={compactMenuOpen}
              data-testid="music-compact-more-btn"
              onClick={() => setCompactMenuOpen((v) => !v)}
            >
              <MoreHorizontal size={20} strokeWidth={1.5} aria-hidden="true" />
            </button>
            {compactMenuOpen && (
              <div className="mu-menu mu-menu--compact-player" role="menu" data-testid="music-compact-menu">
                {canControl && (
                  <>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={roomState.shuffle}
                      className="mu-menu-item"
                      data-testid="music-shuffle-btn"
                      onClick={onToggleShuffle}
                    >
                      <span>{t(locale, "music.ariaShuffle")}</span>
                      <Shuffle
                        size={20}
                        strokeWidth={1.5}
                        className={roomState.shuffle ? "mu-icon-btn--active" : "mu-icon-btn--muted"}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mu-menu-item"
                      data-testid="music-repeat-btn"
                      onClick={onCycleRepeat}
                    >
                      <span>{t(locale, getRepeatAriaKey(roomState.repeat))}</span>
                      <RepeatIcon
                        size={20}
                        strokeWidth={1.5}
                        className={roomState.repeat !== "off" ? "mu-icon-btn--active" : "mu-icon-btn--muted"}
                        aria-hidden="true"
                      />
                    </button>
                  </>
                )}
                {renderVolumeControl()}
              </div>
            )}
          </div>
        </div>
        {renderProgressBar()}
        {!canControl && (
          <p className="mu-visitor-status-text" data-testid="music-visitor-notice">
            {pausedForMe ? t(locale, "music.pausedForYou") : t(locale, "music.ownerChoosing")}
          </p>
        )}
        {playbackError && (
          <p className="mu-playback-error" role="alert" data-testid="music-playback-error">
            {t(locale, "music.cannotPlay")}
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="mu-player" data-testid="music-player-regular">
      {/* Now Playing (72px) */}
      <div className="mu-now-playing">
        <MusicArtworkTile coverUrl={currentSong?.coverUrl} size={72} />
        <div className="mu-now-playing-meta">
          <p className="mu-now-playing-title" data-testid="music-now-title">
            {songTitle}
          </p>
          {songArtist && (
            <p className="mu-now-playing-artist" data-testid="music-now-artist">
              {songArtist}
            </p>
          )}
        </div>
      </div>

      {/* Progress Bar (44px) */}
      {renderProgressBar()}

      {playbackError && (
        <p className="mu-playback-error" role="alert" data-testid="music-playback-error">
          {t(locale, "music.cannotPlay")}
        </p>
      )}

      {canControl ? (
        <>
          {needsRejoin && (
            <div className="mu-visitor-status-row" data-testid="music-rejoin-banner">
              <p className="mu-visitor-status-text">
                {pausedForMe ? t(locale, "music.pausedForYou") : t(locale, "music.hasMusic")}
              </p>
              <button
                type="button"
                className="mu-text-btn"
                data-testid="music-rejoin-btn"
                onClick={onRejoin}
              >
                {t(locale, "music.rejoin")}
              </button>
            </div>
          )}

          {/* Transport Controls Row (64px, LTR, evenly spaced) */}
          <div className="mu-controls-row" data-testid="music-transport-controls">
            <button
              type="button"
              className={roomState.shuffle ? "mu-icon-btn mu-icon-btn--active" : "mu-icon-btn"}
              aria-label={t(locale, "music.ariaShuffle")}
              aria-pressed={roomState.shuffle}
              data-testid="music-shuffle-btn"
              onClick={onToggleShuffle}
            >
              <Shuffle size={20} strokeWidth={1.5} aria-hidden="true" />
              {roomState.shuffle && <span className="mu-control-dot" aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="mu-icon-btn mu-icon-btn--48"
              aria-label={t(locale, "music.ariaPrevious")}
              data-testid="music-prev-btn"
              disabled={!currentSong}
              onClick={onPrevious}
            >
              <SkipBack size={24} strokeWidth={1.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="mu-play-btn"
              aria-label={
                isLoading
                  ? t(locale, "music.ariaLoading")
                  : isPlayingVisual
                    ? t(locale, "music.ariaPause")
                    : t(locale, "music.ariaPlay")
              }
              data-testid="music-play-btn"
              onClick={needsRejoin ? onRejoin : onTogglePlayPause}
            >
              {isLoading ? (
                <span className="mu-spinner" aria-hidden="true" />
              ) : isPlayingVisual ? (
                <Pause size={28} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Play size={28} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="mu-icon-btn mu-icon-btn--48"
              aria-label={t(locale, "music.ariaNext")}
              data-testid="music-next-btn"
              disabled={!currentSong}
              onClick={onNext}
            >
              <SkipForward size={24} strokeWidth={1.5} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={roomState.repeat !== "off" ? "mu-icon-btn mu-icon-btn--active" : "mu-icon-btn"}
              aria-label={t(locale, getRepeatAriaKey(roomState.repeat))}
              aria-pressed={roomState.repeat !== "off"}
              data-testid="music-repeat-btn"
              onClick={onCycleRepeat}
            >
              <RepeatIcon size={20} strokeWidth={1.5} aria-hidden="true" />
              {roomState.repeat !== "off" && <span className="mu-control-dot" aria-hidden="true" />}
            </button>
          </div>
        </>
      ) : (
        /* Visitor without control: exact Section 5 + Supervisor Q2 */
        <div className="mu-visitor-status-row" data-testid="music-visitor-readonly-row">
          <p className="mu-visitor-status-text" data-testid="music-visitor-notice">
            {pausedForMe ? t(locale, "music.pausedForYou") : t(locale, "music.ownerChoosing")}
          </p>
          <button
            type="button"
            className="mu-text-btn"
            data-testid={needsRejoin ? "music-rejoin-btn" : "music-pause-for-me-btn"}
            onClick={needsRejoin ? onRejoin : onPauseForMe}
          >
            {needsRejoin ? t(locale, "music.rejoin") : t(locale, "music.pauseForMe")}
          </button>
        </div>
      )}

      {/* Volume Row (44px) */}
      {renderVolumeControl()}
    </section>
  );
}
