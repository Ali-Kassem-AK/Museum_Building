import type { Locale, MuseumLayout } from "@our-museum/shared";
import {
  InlineAlert,
  MatFrame,
  Switch,
  TextField,
  formatNumber,
  t,
  type MessageKey,
} from "@our-museum/ui";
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
 * Architectural 1px ink-line floor-plan thumbnail (Section 7.4, R-238).
 * Drawn strictly with 1px --om-ink strokes on --om-surface inside a MatFrame.
 */
function FloorPlanThumbnail({
  layout,
  label,
}: {
  layout: MuseumLayout;
  label: string;
}) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const room of layout.rooms) {
    for (const [fx, fz] of room.footprint) {
      if (fx < minX) minX = fx;
      if (fx > maxX) maxX = fx;
      if (fz < minZ) minZ = fz;
      if (fz > maxZ) maxZ = fz;
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 10;
    minZ = 0;
    maxZ = 10;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const pad = Math.max(spanX, spanZ) * 0.12;
  const vbX = minX - pad;
  const vbZ = minZ - pad;
  const vbW = spanX + pad * 2;
  const vbH = spanZ + pad * 2;

  return (
    <svg
      viewBox={`${vbX} ${vbZ} ${vbW} ${vbH}`}
      role="img"
      aria-label={label}
      className="om-size-plan-svg"
      data-testid="size-floorplan-preview"
    >
      {layout.rooms.map((room) => (
        <polygon
          key={room.id}
          points={room.footprint.map(([fx, fz]) => `${fx},${fz}`).join(" ")}
          fill="var(--om-surface)"
          stroke="var(--om-ink)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {layout.walls.map((wall) => (
        <line
          key={wall.id}
          x1={wall.start[0]}
          y1={wall.start[1]}
          x2={wall.end[0]}
          y2={wall.end[1]}
          stroke="var(--om-ink)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/**
 * Step 2: Size (Section 7.4, R-145, R-238, DL-03).
 * Free-typed numeric photo & video counts (never preset buckets), Include videos Switch,
 * live room summary, calm inline validation, and 1px ink-line floor-plan thumbnail in MatFrame.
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
  const photoError =
    !validation.ok &&
    (validation.errorKey === "invalidPhotoCount" || validation.errorKey === "photoCountRange")
      ? t(locale, `creator.err.${validation.errorKey}` as MessageKey)
      : undefined;

  const videoError =
    !validation.ok &&
    (validation.errorKey === "invalidVideoCount" || validation.errorKey === "videoCountRange")
      ? t(locale, `creator.err.${validation.errorKey}` as MessageKey)
      : undefined;

  const generalError =
    !validation.ok && !photoError && !videoError
      ? t(locale, `creator.err.${validation.errorKey}` as MessageKey)
      : undefined;

  return (
    <div className="om-size-layout" data-testid="step-size">
      <div className="om-size-fields">
        <TextField
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          label={t(locale, "creator.photoCountLabel")}
          value={photoCountInput}
          error={photoError}
          onChange={(e) => onChangePhotoCount(e.target.value)}
          enterKeyHint={videosEnabled ? "next" : "done"}
          autoComplete="off"
          data-testid="creator-photo-count"
        />

        <div className="om-size-video-group">
          <Switch
            checked={videosEnabled}
            onChange={onToggleVideos}
            label={t(locale, "creator.videosSwitchLabel")}
            hint={t(locale, "creator.videosSwitchHint")}
            testId="creator-videos-switch"
          />

          {videosEnabled && (
            <TextField
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              label={t(locale, "creator.videoCountLabel")}
              value={videoCountInput}
              error={videoError}
              onChange={(e) => onChangeVideoCount(e.target.value)}
              enterKeyHint="done"
              autoComplete="off"
              data-testid="creator-video-count"
            />
          )}
        </div>

        {validation.ok ? (
          <p
            className="om-small om-tabular om-size-summary"
            data-testid="creator-size-summary"
          >
            {validation.videosEnabled && validation.stats.slotsByKind.video > 0
              ? t(locale, "creator.sizeSummaryWithCinema", {
                  rooms: formatNumber(locale, validation.stats.roomCount),
                })
              : t(locale, "creator.sizeSummarySimple", {
                  rooms: formatNumber(locale, validation.stats.roomCount),
                })}
          </p>
        ) : generalError ? (
          <InlineAlert tone="danger" testId="creator-size-error">
            {generalError}
          </InlineAlert>
        ) : (
          <span className="om-sr-only" data-testid="creator-size-error" role="alert">
            {photoError ?? videoError}
          </span>
        )}
      </div>

      {validation.ok && (
        <figure className="om-size-preview">
          <MatFrame innerClassName="om-size-plan-inner">
            <FloorPlanThumbnail
              layout={validation.layout}
              label={t(locale, "creator.floorPlanTitle")}
            />
          </MatFrame>
          <figcaption className="om-caption om-tabular om-size-plan-caption">
            {t(locale, "creator.sizePlanCaption", {
              rooms: formatNumber(locale, validation.stats.roomCount),
              slots: formatNumber(locale, validation.stats.slotsByKind.image),
            })}
          </figcaption>
        </figure>
      )}
    </div>
  );
}
