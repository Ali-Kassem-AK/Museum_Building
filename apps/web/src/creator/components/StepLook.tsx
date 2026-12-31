import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, Search, X } from "lucide-react";
import type { Locale, ThemeCategory, ThemeManifestEntry } from "@our-museum/shared";
import {
  Button,
  EmptyState,
  MatFrame,
  Placard,
  SegmentedControl,
  Skeleton,
  t,
  type MessageKey,
} from "@our-museum/ui";
import { resolvePublicAssetUrl } from "../../lib/publicAssetUrl.js";
import {
  defaultThemeRegistry,
  filterManifestEntries,
} from "../../themes/runtime/registry.js";
import { suggestThemesFromPurpose } from "../themeCatalog.js";

export type LookCategoryFilter = "all" | "classic" | "modern" | "cultural" | "dreamy";

export interface StepLookProps {
  locale: Locale;
  purposeText: string;
  selectedThemeId: string;
  onSelectTheme: (themeId: string) => void;
  /** Optional handler to open full-screen 3D preview when tapping an active preview frame (B12). */
  onOpenPreview3D?: (themeId: string) => void;
  /** Optional override list (used in zero-code fixture discovery tests). */
  manifestEntries?: readonly ThemeManifestEntry[];
}

function getCategoryLabelKey(category: ThemeCategory): MessageKey {
  switch (category) {
    case "classic":
      return "creator.themeCategoryClassic";
    case "modern":
      return "creator.themeCategoryModern";
    case "cultural":
      return "creator.themeCategoryCultural";
    default:
      return "creator.themeCategoryDreamy";
  }
}

/**
 * Step 3: Look (Phase 9, Section 5.1 — phone-first).
 *
 * - Search input + scrollable SegmentedControl (`All | Classic | Modern | Cultural | Dreamy`).
 * - Responsive grid: 2 columns phone, 3 columns tablet, 4 columns desktop.
 * - Never loads full packs for the grid; reads tiny build-time metadata manifest only.
 * - Each card: MatFrame 4:3 real-engine preview (<= 40 KB, lazy below fold, skeleton + retry),
 *   h3 name, one-line mood, four 12 px palette squares, Placard category, selected accent-soft
 *   + 1px accent border + Check icon, and plain "Suggested" caption for AI/story matches.
 * - Full keyboard radio-group semantics, RTL mirrored, 44 px touch targets.
 */
export function StepLook({
  locale,
  purposeText,
  selectedThemeId,
  onSelectTheme,
  onOpenPreview3D,
  manifestEntries,
}: StepLookProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<LookCategoryFilter>("all");
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [loadedImgIds, setLoadedImgIds] = useState<Record<string, boolean>>({});
  const [erroredImgIds, setErroredImgIds] = useState<Record<string, number>>({});
  const settleTimerRef = useRef<number | null>(null);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const allEntries = useMemo(
    () => manifestEntries ?? defaultThemeRegistry.getManifestEntries(),
    [manifestEntries],
  );

  const suggestions = useMemo(
    () => suggestThemesFromPurpose(purposeText, allEntries),
    [purposeText, allEntries],
  );
  const suggestedIds = useMemo(() => new Set(suggestions.map((s) => s.themeId)), [suggestions]);

  const visibleThemes = useMemo(() => {
    const filtered = filterManifestEntries(allEntries, {
      category,
      query: searchQuery,
      locale,
    });
    return [...filtered].sort((a, b) => {
      const aSug = suggestedIds.has(a.themeId) ? 0 : 1;
      const bSug = suggestedIds.has(b.themeId) ? 0 : 1;
      return aSug - bSug;
    });
  }, [allEntries, category, searchQuery, locale, suggestedIds]);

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

  const handleRadioKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (visibleThemes.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (index + 1) % visibleThemes.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (index - 1 + visibleThemes.length) % visibleThemes.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = visibleThemes.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const target = visibleThemes[nextIdx]!;
      handleSelect(target.themeId);
      radioRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="om-look-wrap" data-testid="step-theme">
      {/* Search + scrollable Category SegmentedControl */}
      <div className="om-look-controls">
        <div className="om-look-search-wrap">
          <Search size={18} strokeWidth={1.5} className="om-look-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(locale, "creator.themeSearchPlaceholder")}
            aria-label={t(locale, "creator.themeSearchPlaceholder")}
            data-testid="theme-search-input"
            className="om-look-search-input"
          />
          {searchQuery.trim().length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={t(locale, "creator.themeSearchClear")}
              data-testid="theme-search-clear"
              className="om-look-search-clear"
            >
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="om-look-cat-scroll">
          <SegmentedControl<LookCategoryFilter>
            ariaLabel={t(locale, "creator.themeHeading")}
            value={category}
            onChange={setCategory}
            options={[
              { value: "all", label: t(locale, "creator.themeCategoryAll"), testId: "theme-cat-all" },
              { value: "classic", label: t(locale, "creator.themeCategoryClassic"), testId: "theme-cat-classic" },
              { value: "modern", label: t(locale, "creator.themeCategoryModern"), testId: "theme-cat-modern" },
              { value: "cultural", label: t(locale, "creator.themeCategoryCultural"), testId: "theme-cat-cultural" },
              { value: "dreamy", label: t(locale, "creator.themeCategoryDreamy"), testId: "theme-cat-dreamy" },
            ]}
          />
        </div>
      </div>

      {/* Empty Search State */}
      {visibleThemes.length === 0 ? (
        <div className="om-look-empty" data-testid="theme-search-empty">
          <EmptyState
            title={t(locale, "creator.themeSearchEmpty")}
            description={t(locale, "creator.hint.theme")}
            action={
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setSearchQuery("");
                  setCategory("all");
                }}
              >
                {t(locale, "creator.themeSearchClear")}
              </Button>
            }
          />
        </div>
      ) : (
        <div
          role="radiogroup"
          aria-label={t(locale, "creator.themeHeading")}
          className="om-look-grid"
          data-testid="theme-picker-grid"
        >
          {visibleThemes.map((entry, idx) => {
            const isSelected = entry.themeId === selectedThemeId;
            const isSuggested = suggestedIds.has(entry.themeId);
            const title = locale === "ar" ? entry.name.ar : entry.name.en;
            const desc = locale === "ar" ? entry.description.ar : entry.description.en;
            const retryNonce = erroredImgIds[entry.themeId] ?? 0;
            const hasError = retryNonce > 0 && !loadedImgIds[entry.themeId];
            const isLoaded = Boolean(loadedImgIds[entry.themeId]);
            const previewSrc = `${resolvePublicAssetUrl(entry.preview)}${retryNonce > 1 ? `?r=${retryNonce}` : ""}`;
            const swatches = [
              entry.palette.wall,
              entry.palette.floor,
              entry.palette.ceiling,
              entry.palette.accent,
            ];

            return (
              <button
                key={entry.themeId}
                ref={(el) => {
                  radioRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected || (idx === 0 && !visibleThemes.some((v) => v.themeId === selectedThemeId)) ? 0 : -1}
                data-testid={`theme-card-${entry.themeId}`}
                data-selected={isSelected ? "true" : "false"}
                className={`om-look-tile ${isSelected ? "om-look-tile--selected" : ""}`.trim()}
                onClick={() => {
                  if (isSelected && onOpenPreview3D) {
                    onOpenPreview3D(entry.themeId);
                  } else {
                    handleSelect(entry.themeId);
                  }
                }}
                onKeyDown={(e) => handleRadioKeyDown(e, idx)}
              >
                <div className="om-look-frame-wrap">
                  <MatFrame
                    innerClassName="om-look-frame-inner"
                    settling={settlingId === entry.themeId}
                  >
                    {!isLoaded && !hasError && (
                      <Skeleton className="om-look-img-skeleton" />
                    )}
                    {hasError ? (
                      <div className="om-look-img-error">
                        <span className="om-caption">{t(locale, "creator.themePreviewError")}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setErroredImgIds((prev) => ({
                              ...prev,
                              [entry.themeId]: (prev[entry.themeId] ?? 1) + 1,
                            }));
                          }}
                        >
                          {t(locale, "creator.saveRetry")}
                        </Button>
                      </div>
                    ) : (
                      <img
                        src={previewSrc}
                        width={800}
                        height={600}
                        loading={idx < 4 ? "eager" : "lazy"}
                        decoding="async"
                        alt={title}
                        className={`om-look-img ${isLoaded ? "om-look-img--loaded" : ""}`.trim()}
                        onLoad={() =>
                          setLoadedImgIds((prev) =>
                            prev[entry.themeId] ? prev : { ...prev, [entry.themeId]: true },
                          )
                        }
                        onError={() =>
                          setErroredImgIds((prev) => ({
                            ...prev,
                            [entry.themeId]: Math.max(1, prev[entry.themeId] ?? 0),
                          }))
                        }
                      />
                    )}
                  </MatFrame>
                  {isSelected && (
                    <span className="om-look-check" aria-hidden="true">
                      <Check size={14} strokeWidth={2.2} />
                    </span>
                  )}
                </div>

                <div className="om-look-meta">
                  <div className="om-look-meta-top">
                    <Placard label={t(locale, getCategoryLabelKey(entry.category))} />
                    {isSuggested && (
                      <span
                        className="om-caption om-look-suggested"
                        data-testid={`theme-suggested-${entry.themeId}`}
                      >
                        {t(locale, "creator.themeSuggestedBadge")}
                      </span>
                    )}
                  </div>

                  <h3 className="om-h3 om-look-title">{title}</h3>
                  <p className="om-small om-look-desc">{desc}</p>

                  <div
                    className="om-look-swatches"
                    aria-label={t(locale, "creator.themePaletteLabel")}
                  >
                    {swatches.map((hex, sIdx) => (
                      <span
                        key={`${entry.themeId}_s_${sIdx}`}
                        className="om-look-swatch"
                        style={{ "--om-swatch": hex } as CSSProperties}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
