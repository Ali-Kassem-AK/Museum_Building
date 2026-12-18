import type { Locale, MuseumLayout } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { CreatorDraft } from "../creatorDraft.js";
import { getThemePackById } from "../themeCatalog.js";

export interface StepPreviewProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  usingMemoryFallback?: boolean;
  onWalkIn3D: () => void;
}

export function StepPreview({
  locale,
  draft,
  layout,
  usingMemoryFallback = false,
  onWalkIn3D,
}: StepPreviewProps) {
  const theme = getThemePackById(draft.themeId);
  const themeName = locale === "ar" ? theme.name.ar ?? theme.name.en : theme.name.en;
  const placedCount = draft.artworks.filter((a) => a.slotId !== null).length;

  return (
    <div className="flex flex-col gap-5" data-testid="step-preview">
      <div
        className="rounded-3xl p-6 text-center flex flex-col items-center gap-4"
        style={{
          background: `linear-gradient(160deg, ${theme.palette.secondary}, ${theme.palette.wall})`,
          border: `2px solid ${theme.palette.primary}`,
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div className="text-4xl" aria-hidden="true">
          🏛️✨
        </div>
        <h2 className="text-xl sm:text-2xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
          {draft.title.trim() || t(locale, "creator.previewHeading")}
        </h2>
        <p
          className="text-xs sm:text-sm max-w-lg m-0 leading-relaxed"
          style={{ color: "var(--om-ink-muted)" }}
        >
          {t(locale, "creator.previewCardDesc")}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-xl">
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatRooms")}
            </div>
            <div className="text-lg font-bold" style={{ color: "var(--om-ink)" }}>
              {layout.rooms.length}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatPlaced")}
            </div>
            <div className="text-lg font-bold" style={{ color: "var(--om-ink)" }}>
              {placedCount}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatTheme")}
            </div>
            <div className="text-xs font-bold mt-1 truncate" style={{ color: "var(--om-ink)" }}>
              {themeName}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatDraft")}
            </div>
            <div
              className="text-xs font-bold mt-1"
              style={{ color: usingMemoryFallback ? "#92400e" : "var(--om-mint-text)" }}
            >
              {usingMemoryFallback
                ? `⚠️ ${t(locale, "creator.savedMemoryOnly")}`
                : `🔒 ${t(locale, "creator.previewLocalOnly")}`}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="creator-walk-3d-btn"
          onClick={onWalkIn3D}
          className="min-h-[54px] rounded-full px-8 text-base font-bold text-white shadow-md transition-transform active:scale-95"
          style={{ background: "var(--om-primary-deep)" }}
        >
          {t(locale, "creator.walkIn3d")}
        </button>
      </div>
    </div>
  );
}
