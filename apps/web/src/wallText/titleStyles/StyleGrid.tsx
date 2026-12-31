import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { WALL_TEXT_STYLES, type Locale, type WallTextStyleId } from "@our-museum/shared";
import { preloadAllTitleStyleFonts } from "./fonts.js";
import { TitleStyleStage } from "./TitleStyleStage.js";
import "./titleStyles.css";

export interface StyleGridProps {
  locale: Locale;
  ariaLabel: string;
  value: WallTextStyleId;
  /** Sample or user-typed title text rendered in every card using the unified renderer */
  sampleText?: string;
  /** Text direction for previewed title ("ltr" | "rtl") */
  textDirection: "ltr" | "rtl";
  onChange: (styleId: WallTextStyleId) => void;
}

/**
 * Section 3 — Style Grid:
 * - 3 columns on desktop, 2 under 700px, gap 20px.
 * - Thumbnails 16:10, corner 8px. Name below in the app's current font, 14px.
 * - Thumbnails show the finished still frame.
 * - Play the intro ONLY when a card is hovered, focused, or newly selected, and ONLY ONE card at a time.
 * - Hover: rise 4px over 250ms with enter (cubic-bezier(.16,1,.3,1)). No scale-up.
 * - Selected: 2px outline in the app's maroon with a 3px gap, and a filled maroon check badge
 *   at the top corner (top right in English, top left in Arabic).
 * - Keyboard: arrow keys move, Space or Enter selects, visible focus ring, radio-group roles.
 */
export function StyleGrid({
  locale,
  ariaLabel,
  value,
  sampleText,
  textDirection,
  onChange,
}: StyleGridProps) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activePlayId, setActivePlayId] = useState<WallTextStyleId | null>(null);
  const [playToken, setPlayToken] = useState(0);

  // Preload Google Fonts for active script once Style Grid mounts so zero layout shift occurs
  useEffect(() => {
    void preloadAllTitleStyleFonts(textDirection === "rtl");
  }, [textDirection]);

  const triggerPlay = (id: WallTextStyleId) => {
    setActivePlayId(id);
    setPlayToken((n) => n + 1);
  };

  const stopPlay = (id: WallTextStyleId) => {
    setActivePlayId((cur) => (cur === id ? null : cur));
  };

  const selectStyle = (id: WallTextStyleId) => {
    onChange(id);
    triggerPlay(id);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const isRtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const cols = typeof window !== "undefined" && window.innerWidth < 700 ? 2 : 3;
    const len = WALL_TEXT_STYLES.length;

    let nextIdx = -1;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + (isRtl ? -1 : 1) + len) % len;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx + (isRtl ? 1 : -1) + len) % len;
    } else if (e.key === "ArrowDown") {
      nextIdx = (idx + cols) % len;
    } else if (e.key === "ArrowUp") {
      nextIdx = (idx - cols + len) % len;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = len - 1;
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      selectStyle(WALL_TEXT_STYLES[idx]!.id);
      return;
    } else {
      return;
    }

    e.preventDefault();
    if (nextIdx >= 0 && nextIdx < len) {
      btnRefs.current[nextIdx]?.focus();
      triggerPlay(WALL_TEXT_STYLES[nextIdx]!.id);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="om-title-style-grid"
      data-testid="wall-style-picker"
    >
      {WALL_TEXT_STYLES.map((st, idx) => {
        const selected = st.id === value;
        const isPlaying = activePlayId === st.id;
        const label = locale === "ar" ? st.displayName.ar : st.displayName.en;
        const tabIndex = selected || (!WALL_TEXT_STYLES.some((o) => o.id === value) && idx === 0) ? 0 : -1;

        return (
          <button
            key={st.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            data-testid={`wall-style-btn-${st.id}`}
            data-selected={selected ? "true" : undefined}
            tabIndex={tabIndex}
            className="om-title-style-card"
            onClick={() => selectStyle(st.id)}
            onMouseEnter={() => triggerPlay(st.id)}
            onMouseLeave={() => stopPlay(st.id)}
            onFocus={() => triggerPlay(st.id)}
            onBlur={() => stopPlay(st.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            <span className="om-title-style-thumb-wrap">
              <TitleStyleStage
                styleId={st.id}
                text={sampleText}
                direction={textDirection}
                mode={isPlaying ? "play" : "still"}
                playToken={isPlaying ? playToken : 0}
                compact
                interactive={isPlaying || selected}
              />
              {selected && (
                <span className="om-title-style-check-badge" aria-hidden="true">
                  <Check size={13} strokeWidth={2.6} />
                </span>
              )}
            </span>
            <span className="om-title-style-label">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
