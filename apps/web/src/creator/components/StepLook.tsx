import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale, ThemePack } from "@our-museum/shared";
import { MatFrame, RadioCards, t, type RadioCardOption } from "@our-museum/ui";
import {
  CREATOR_THEME_CATALOG,
  suggestThemesFromPurpose,
} from "../themeCatalog.js";

export interface StepLookProps {
  locale: Locale;
  purposeText: string;
  selectedThemeId: string;
  onSelectTheme: (themeId: string) => void;
}

/**
 * Step 3: Look (Section 7.5, 2B.4, R-086, R-146, R-240).
 * RadioCards (1-col phone, 2-col tablet/desktop, 3+2 at 1200px) with real 16:10 WebP renders
 * inside MatFrame + 180ms mat settle on selection, h3 name, 1 mood line, plain accent caption "Suggested".
 */
export function StepLook({
  locale,
  purposeText,
  selectedThemeId,
  onSelectTheme,
}: StepLookProps) {
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const suggestions = useMemo(
    () => suggestThemesFromPurpose(purposeText, CREATOR_THEME_CATALOG),
    [purposeText],
  );
  const suggestedIds = useMemo(() => new Set(suggestions.map((s) => s.themeId)), [suggestions]);

  const orderedThemes: ThemePack[] = useMemo(
    () =>
      [...CREATOR_THEME_CATALOG].sort((a, b) => {
        const aSug = suggestedIds.has(a.themeId) ? 0 : 1;
        const bSug = suggestedIds.has(b.themeId) ? 0 : 1;
        return aSug - bSug;
      }),
    [suggestedIds],
  );

  const handleSelect = (nextId: string) => {
    onSelectTheme(nextId);
    setSettlingId(nextId);
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      setSettlingId(null);
    }, 200);
  };

  const items: RadioCardOption<string>[] = orderedThemes.map((pack) => {
    const isSuggested = suggestedIds.has(pack.themeId);
    const title = (locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en) ?? pack.themeId;
    const desc = locale === "ar" ? pack.description?.ar ?? pack.description?.en : pack.description?.en;

    return {
      value: pack.themeId,
      label: title,
      testId: `theme-card-${pack.themeId}`,
      content: (
        <div className="om-look-card">
          <MatFrame innerClassName="om-look-frame-inner" settling={settlingId === pack.themeId}>
            <img
              src={`./themes/${pack.themeId}.webp`}
              width={800}
              height={500}
              loading="lazy"
              decoding="async"
              alt={title}
              className="om-look-img"
            />
          </MatFrame>
          <div className="om-look-meta">
            <h3 className="om-h3">{title}</h3>
            {isSuggested && (
              <span
                className="om-caption om-look-suggested"
                data-testid={`theme-suggested-${pack.themeId}`}
              >
                {t(locale, "creator.themeSuggestedBadge")}
              </span>
            )}
            {desc && <p className="om-small om-look-desc">{desc}</p>}
          </div>
        </div>
      ),
    };
  });

  return (
    <div className="om-look-wrap" data-testid="step-theme">
      <RadioCards
        ariaLabel={t(locale, "creator.themeHeading")}
        value={selectedThemeId}
        onChange={handleSelect}
        options={items}
        className="om-look-grid"
      />
    </div>
  );
}
