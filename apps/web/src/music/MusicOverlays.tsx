import { useEffect } from "react";
import { Music } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { MusicArtworkTile } from "./MusicArtworkTile.js";
import "./music.css";

export interface MusicJoinCardProps {
  locale: Locale;
  coverUrl: string | null;
  onJoin: () => void;
  onNotNow: () => void;
}

/**
 * Exact Section 10 Entering Card:
 * Bottom center once 3D scene is ready (if museum has songs & startOnEnter is on):
 * max width 360px, 16px margin, --mu-bg, 4px radius, 48px art, "This museum has music",
 * primary button "Join the music" (44px) and text button "Not now". Never covers movement controls.
 */
export function MusicJoinCard({ locale, coverUrl, onJoin, onNotNow }: MusicJoinCardProps) {
  return (
    <div className="mu-root mu-join-card-wrap" data-testid="music-join-card">
      <div
        className="mu-join-card"
        role="region"
        aria-label={t(locale, "music.hasMusic")}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mu-join-card-top">
          <MusicArtworkTile coverUrl={coverUrl} size={48} />
          <p className="mu-join-card-heading">{t(locale, "music.hasMusic")}</p>
        </div>
        <div className="mu-join-card-actions">
          <button
            type="button"
            className="mu-primary-btn"
            data-testid="music-join-btn"
            onClick={onJoin}
          >
            {t(locale, "music.joinMusic")}
          </button>
          <button
            type="button"
            className="mu-text-btn mu-text-btn--muted"
            data-testid="music-not-now-btn"
            onClick={onNotNow}
          >
            {t(locale, "music.notNow")}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface MusicTopNoticesProps {
  locale: Locale;
  nowPlayingTitle: string | null;
  nowPlayingNonce: number;
  showHeadphonesNotice: boolean;
  onClearNowPlaying: () => void;
  onClearHeadphones: () => void;
}

/**
 * Exact Section 10 & 11 Top-Center Non-Blocking Notices:
 * - New song: music icon + "Now playing: {title}" for 3 seconds, never blocks touches.
 * - Voice chat echo hint (shown once): "Use headphones to avoid echo."
 */
export function MusicTopNotices({
  locale,
  nowPlayingTitle,
  nowPlayingNonce,
  showHeadphonesNotice,
  onClearNowPlaying,
  onClearHeadphones,
}: MusicTopNoticesProps) {
  useEffect(() => {
    if (!nowPlayingTitle) return;
    const timer = window.setTimeout(onClearNowPlaying, 3_000);
    return () => window.clearTimeout(timer);
  }, [nowPlayingTitle, nowPlayingNonce, onClearNowPlaying]);

  useEffect(() => {
    if (!showHeadphonesNotice) return;
    const timer = window.setTimeout(onClearHeadphones, 5_000);
    return () => window.clearTimeout(timer);
  }, [showHeadphonesNotice, onClearHeadphones]);

  if (!nowPlayingTitle && !showHeadphonesNotice) return null;

  return (
    <div className="mu-root mu-top-notice-wrap" aria-live="polite">
      {nowPlayingTitle && (
        <div className="mu-top-notice" data-testid="music-now-playing-toast">
          <Music size={20} strokeWidth={1.5} aria-hidden="true" />
          <span className="mu-top-notice-text">
            {t(locale, "music.nowPlayingBanner", { title: nowPlayingTitle })}
          </span>
        </div>
      )}
      {showHeadphonesNotice && (
        <div className="mu-top-notice" data-testid="music-headphones-toast">
          <span className="mu-top-notice-text">{t(locale, "music.headphonesHint")}</span>
        </div>
      )}
    </div>
  );
}
