import { useState } from "react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { usePwaInstall } from "../lib/pwa.js";

/**
 * Tasteful, non-intrusive bilingual PWA installation prompt.
 * - Uses native beforeinstallprompt when available.
 * - Offers concise manual instructions on Android browsers without prompt & honest home-screen steps on iOS.
 * - Never shown when already running as an installed PWA or after dismissal.
 */
export function InstallBanner({
  locale,
  compact = false,
}: {
  locale: Locale;
  compact?: boolean;
}) {
  const pwa = usePwaInstall();
  const [showSteps, setShowSteps] = useState(false);

  if (!pwa.visible) return null;

  const isIos = pwa.platform === "ios";
  const headline = isIos ? t(locale, "pwa.iosTitle") : t(locale, "pwa.installTitle");
  const manualSteps = isIos ? t(locale, "pwa.iosSteps") : t(locale, "pwa.androidSteps");

  return (
    <div
      data-pwa-banner="true"
      className={compact ? "w-full max-w-xs rounded-2xl p-3 text-start" : "rounded-2xl p-4 mb-5 text-start"}
      style={{
        background: "rgba(255, 255, 255, 0.88)",
        border: "1px solid var(--om-border-soft)",
        boxShadow: "var(--om-shadow-card)",
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-bold leading-snug" style={{ color: "var(--om-ink)" }}>
            {headline}
          </div>
          {!compact && (
            <p className="text-xs mt-0.5 mb-0" style={{ color: "var(--om-ink-muted)" }}>
              {isIos ? t(locale, "pwa.iosSubtitle") : t(locale, "pwa.installSubtitle")}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={pwa.dismiss}
          aria-label={t(locale, "pwa.dismiss")}
          className="inline-flex items-center justify-center rounded-full w-9 h-9 text-base font-bold shrink-0"
          style={{
            minHeight: "36px",
            color: "var(--om-ink-muted)",
            background: "transparent",
          }}
        >
          ×
        </button>
      </div>

      {showSteps && !pwa.canPromptInstall && (
        <p
          className="text-xs rounded-xl px-3 py-2 mt-2 mb-0 leading-relaxed"
          style={{
            background: "var(--om-surface-soft)",
            color: "var(--om-ink)",
          }}
        >
          {manualSteps}
        </p>
      )}

      <div className="flex items-center gap-2 mt-2.5">
        {pwa.canPromptInstall ? (
          <button
            type="button"
            onClick={() => void pwa.triggerInstall()}
            className="rounded-full px-4 text-xs font-bold text-white transition-transform active:scale-95"
            style={{
              minHeight: "40px",
              background: "var(--om-primary-deep)",
              boxShadow: "var(--om-shadow-card)",
            }}
          >
            {t(locale, "pwa.installAction")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowSteps((v) => !v)}
            className="rounded-full px-4 text-xs font-bold transition-transform active:scale-95"
            style={{
              minHeight: "40px",
              background: "var(--om-primary)",
              color: "var(--om-ink)",
            }}
          >
            {showSteps ? t(locale, "pwa.hideSteps") : t(locale, "pwa.howToInstall")}
          </button>
        )}

        <button
          type="button"
          onClick={pwa.dismiss}
          className="rounded-full px-3 text-xs font-semibold"
          style={{
            minHeight: "40px",
            background: "transparent",
            color: "var(--om-ink-muted)",
          }}
        >
          {t(locale, "pwa.later")}
        </button>
      </div>
    </div>
  );
}
