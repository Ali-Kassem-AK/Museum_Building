import { useEffect, useState } from "react";
import { Music2, Volume2 } from "lucide-react";

export interface MusicArtworkTileProps {
  coverUrl: string | null | undefined;
  size: 48 | 64 | 72;
  isPlayingOverlay?: boolean;
  playingSrLabel?: string;
}

/**
 * Exact Section 7 Artwork Tile:
 * - Shows resized 256×256 JPEG cover when available.
 * - Otherwise draws ONLY a flat #24282D square, 1px --mu-line border, and a centered
 *   Lucide `music-2` icon in --mu-muted at 40% of the square's width.
 * - When `isPlayingOverlay` is true, renders a static `volume-2` icon on a 60% black square.
 */
export function MusicArtworkTile({
  coverUrl,
  size,
  isPlayingOverlay = false,
  playingSrLabel,
}: MusicArtworkTileProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  const iconSize = Math.round(size * 0.4);
  const showImage = Boolean(coverUrl) && !imgFailed;

  return (
    <span className={`mu-art-tile mu-art-tile--${size}`} aria-hidden={!isPlayingOverlay}>
      {showImage ? (
        <img
          src={coverUrl!}
          alt=""
          className="mu-art-img"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <Music2 size={iconSize} strokeWidth={1.5} aria-hidden="true" />
      )}
      {isPlayingOverlay && (
        <span className="mu-art-playing-scrim">
          <Volume2 size={20} strokeWidth={1.5} aria-hidden="true" />
          {playingSrLabel && <span className="mu-sr-only">{playingSrLabel}</span>}
        </span>
      )}
    </span>
  );
}
