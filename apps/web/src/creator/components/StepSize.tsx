import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { SizeValidationFailure, SizeValidationResult } from "../creatorDraft.js";

export interface StepSizeProps {
  locale: Locale;
  photoCountInput: string;
  videosEnabled: boolean;
  videoCountInput: string;
  validation: SizeValidationResult | SizeValidationFailure;
  onChangePhotoCount: (val: string) => void;
  onToggleVideos: (enabled: boolean) => void;
  onChangeVideoCount: (val: string) => void;
}

/**
 * Step 2 — Free-typed collection size (NO preset count buckets per AGENTS.md).
 */
export function StepSize({
  locale,
  photoCountInput,
  videosEnabled,
  videoCountInput,
  validation,
  onChangePhotoCount,
  onToggleVideos,
  onChangeVideoCount,
}: StepSizeProps) {
  return (
    <div className="flex flex-col gap-5" data-testid="step-size">
      <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
        {t(locale, "creator.sizeHeading")}
      </h2>

      {/* Free-typed exact photo count */}
      <label className="flex flex-col gap-2">
        <span className="text-sm font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.photoCountLabel")}
        </span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={500}
          data-testid="creator-photo-count"
          value={photoCountInput}
          onChange={(e) => onChangePhotoCount(e.target.value)}
          className="w-full min-h-[52px] rounded-2xl px-4 text-lg font-bold border outline-none focus:ring-2"
          style={{
            background: "#ffffff",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        />
      </label>

      {/* Friendly Yes / No video choice */}
      <div className="flex flex-col gap-2.5">
        <span className="text-sm font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.videosToggleQuestion")}
        </span>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="creator-videos-no"
            aria-pressed={!videosEnabled}
            onClick={() => onToggleVideos(false)}
            className="min-h-[52px] rounded-2xl px-4 text-sm font-bold border transition-all"
            style={{
              background: !videosEnabled ? "var(--om-secondary)" : "#ffffff",
              borderColor: !videosEnabled ? "var(--om-primary-deep)" : "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            🖼️ {t(locale, "creator.videosNo")}
          </button>
          <button
            type="button"
            data-testid="creator-videos-yes"
            aria-pressed={videosEnabled}
            onClick={() => onToggleVideos(true)}
            className="min-h-[52px] rounded-2xl px-4 text-sm font-bold border transition-all"
            style={{
              background: videosEnabled ? "var(--om-secondary)" : "#ffffff",
              borderColor: videosEnabled ? "var(--om-primary-deep)" : "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            🎬 {t(locale, "creator.videosYes")}
          </button>
        </div>
      </div>

      {/* Free-typed exact video count when enabled */}
      {videosEnabled && (
        <label className="flex flex-col gap-2">
          <span className="text-sm font-bold" style={{ color: "var(--om-ink)" }}>
            {t(locale, "creator.videoCountLabel")}
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            data-testid="creator-video-count"
            value={videoCountInput}
            onChange={(e) => onChangeVideoCount(e.target.value)}
            className="w-full min-h-[52px] rounded-2xl px-4 text-lg font-bold border outline-none focus:ring-2"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          />
        </label>
      )}

      {/* Friendly summary OR friendly validation message (zero raw technical codes) */}
      {validation.ok ? (
        <div
          data-testid="creator-size-summary"
          className="rounded-2xl p-4 text-sm font-semibold"
          style={{
            background: "var(--om-mint-soft)",
            color: "var(--om-mint-text)",
          }}
        >
          🏛️{" "}
          {t(locale, "creator.sizeSummary", {
            rooms: validation.stats.roomCount,
            imageSlots: validation.stats.slotsByKind.image,
            videoPart:
              validation.videosEnabled && validation.stats.slotsByKind.video > 0
                ? t(locale, "creator.sizeSummaryVideos", {
                    videoSlots: Math.max(0, validation.stats.slotsByKind.video - 1),
                  })
                : "",
          })}
        </div>
      ) : (
        <div
          role="alert"
          data-testid="creator-size-error"
          className="rounded-2xl p-4 text-sm font-semibold"
          style={{
            background: "#fff1f2",
            border: "1px solid #fda4af",
            color: "#9f1239",
          }}
        >
          {t(locale, `creator.err.${validation.errorKey}` as Parameters<typeof t>[1])}
        </div>
      )}
    </div>
  );
}
