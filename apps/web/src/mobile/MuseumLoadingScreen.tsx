import type { Locale } from "@our-museum/shared";
import { getWelcomeCopy } from "./welcomeCopy.js";
import "./mobileWelcome.css";

export type MuseumLoadingStage = "opening" | "hanging" | "almost-ready";

export interface MuseumLoadingScreenProps {
  locale: Locale;
  title: string;
  stage: MuseumLoadingStage;
  /** Real progress percentage 0..100 (never moves backward, never faked). */
  percent: number;
  /** True after 15 seconds while still loading. */
  isSlow?: boolean;
  /** True when loading fails unrecoverably. */
  failed?: boolean;
  /** True during the 300ms crossfade out once scene is ready. */
  fading?: boolean;
  onRetry?: () => void;
  testId?: string;
}

/**
 * Section 8: Unified Museum Loading Screen.
 * Shown from tapping a museum until the scene shell, nearby objects, and first textures are ready,
 * and during WebGL context loss recovery. Uses exact Section 2 tokens.
 */
export function MuseumLoadingScreen({
  locale,
  title,
  stage,
  percent,
  isSlow = false,
  failed = false,
  fading = false,
  onRetry,
  testId = "walk-loading-overlay",
}: MuseumLoadingScreenProps) {
  const copy = getWelcomeCopy(locale);
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const scaleX = clamped / 100;

  const stageText =
    stage === "hanging"
      ? copy.loadingHanging
      : stage === "almost-ready"
        ? copy.loadingAlmostReady
        : copy.loadingOpening;

  return (
    <div
      className={fading ? "om-ml om-ml--fading" : "om-ml"}
      dir={locale === "ar" ? "rtl" : "ltr"}
      role={failed ? "alertdialog" : "status"}
      aria-live={failed ? "assertive" : "polite"}
      aria-modal={failed ? "true" : undefined}
      data-testid={testId}
      data-loading-stage={stage}
      data-loading-percent={clamped}
    >
      <h1 className="om-ml-title" data-testid="museum-loading-title">
        {title || copy.appName}
      </h1>

      {!failed ? (
        <>
          <div
            className="om-ml-track"
            role="progressbar"
            aria-label={stageText}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
          >
            <div
              className="om-ml-fill"
              style={{ transform: `scaleX(${scaleX})` }}
            />
          </div>

          <p className="om-ml-status" data-testid="walk-loading-stage">
            <span>{stageText}</span>
            <span data-testid="museum-loading-percent">{clamped}%</span>
          </p>

          {isSlow && (
            <p className="om-ml-slow" data-testid="museum-loading-slow">
              {copy.loadingTakingLonger}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="om-ml-failed" data-testid="museum-loading-failed">
            {copy.loadingFailed}
          </p>
          {onRetry && (
            <button
              type="button"
              className="om-ml-retry"
              onClick={onRetry}
              data-testid="museum-loading-retry-btn"
            >
              {copy.loadingTryAgain}
            </button>
          )}
        </>
      )}
    </div>
  );
}
