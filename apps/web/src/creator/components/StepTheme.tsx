import type { Locale, ThemePack } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import {
  CREATOR_THEME_CATALOG,
  suggestThemesFromPurpose,
} from "../themeCatalog.js";

export interface StepThemeProps {
  locale: Locale;
  purposeText: string;
  selectedThemeId: string;
  onSelectTheme: (themeId: string) => void;
}

export function StepTheme({
  locale,
  purposeText,
  selectedThemeId,
  onSelectTheme,
}: StepThemeProps) {
  const suggestions = suggestThemesFromPurpose(purposeText, CREATOR_THEME_CATALOG);
  const suggestedIds = new Set(suggestions.map((s) => s.themeId));

  // Put gentle keyword-matched suggestions first when present, while keeping all themes selectable
  const orderedThemes: ThemePack[] = [...CREATOR_THEME_CATALOG].sort((a, b) => {
    const aSug = suggestedIds.has(a.themeId) ? 0 : 1;
    const bSug = suggestedIds.has(b.themeId) ? 0 : 1;
    return aSug - bSug;
  });

  return (
    <div className="flex flex-col gap-4" data-testid="step-theme">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.themeHeading")}
        </h2>
        {suggestions.length > 0 && (
          <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
            ✨ {t(locale, "creator.themeSuggestedNote")}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {orderedThemes.map((pack) => {
          const isSelected = pack.themeId === selectedThemeId;
          const isSuggested = suggestedIds.has(pack.themeId);
          const title = locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en;
          const desc =
            locale === "ar"
              ? pack.description?.ar ?? pack.description?.en
              : pack.description?.en;

          return (
            <button
              key={pack.themeId}
              type="button"
              data-testid={`theme-card-${pack.themeId}`}
              aria-pressed={isSelected}
              onClick={() => onSelectTheme(pack.themeId)}
              className="text-start rounded-3xl p-4 transition-all active:scale-[0.99] flex flex-col gap-3"
              style={{
                background: isSelected ? "var(--om-surface-soft)" : "#ffffff",
                border: isSelected
                  ? "2px solid var(--om-primary-deep)"
                  : "1px solid var(--om-border-soft)",
                boxShadow: isSelected ? "var(--om-shadow-soft)" : "var(--om-shadow-card)",
              }}
            >
              {/* Visual palette swatch strip from real ThemePack.palette */}
              <div
                className="w-full h-14 rounded-2xl p-2 flex items-end justify-between"
                style={{
                  background: `linear-gradient(135deg, ${pack.palette.secondary}, ${pack.palette.wall} 60%, ${pack.palette.floor})`,
                  border: `1px solid ${pack.palette.primary}55`,
                }}
              >
                <div className="flex items-center gap-1.5">
                  {[pack.palette.primary, pack.palette.accent, pack.palette.wall, pack.palette.floor].map(
                    (swatch, idx) => (
                      <span
                        key={idx}
                        className="w-5 h-5 rounded-full border border-white shadow-xs"
                        style={{ background: swatch }}
                      />
                    ),
                  )}
                </div>
                {isSuggested && (
                  <span
                    data-testid={`theme-suggested-${pack.themeId}`}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    style={{ background: "rgba(255,255,255,0.92)", color: "var(--om-primary-deep)" }}
                  >
                    ✨ {t(locale, "creator.themeSuggestedBadge")}
                  </span>
                )}
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-sm sm:text-base" style={{ color: "var(--om-ink)" }}>
                    {title}
                  </span>
                  {desc && (
                    <span className="text-xs leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
                      {desc}
                    </span>
                  )}
                </div>
                {isSelected && (
                  <span
                    className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold text-white"
                    style={{ background: "var(--om-primary-deep)" }}
                  >
                    ✓ {t(locale, "creator.themeSelected")}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
