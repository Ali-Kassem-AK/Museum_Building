import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { InstallBanner } from "../components/InstallBanner.js";

/**
 * Full-screen orientation welcome screen shown ONLY on mobile phones in portrait mode
 * before mounting the 3D museum Canvas. Supports English and Arabic (RTL) and
 * auto-dismisses as soon as the phone rotates horizontally.
 */
export function LandscapeGate({
  locale,
  onToggleLocale,
  onExit,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  onExit: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="om-landscape-title"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden overscroll-none px-6"
      style={{
        height: "100dvh",
        background: "linear-gradient(165deg, var(--om-bg-cream) 0%, var(--om-bg-blush) 100%)",
        paddingTop: "max(16px, env(safe-area-inset-top))",
        paddingBottom: "max(24px, env(safe-area-inset-bottom))",
        paddingLeft: "max(20px, env(safe-area-inset-left))",
        paddingRight: "max(20px, env(safe-area-inset-right))",
      }}
    >
      {/* Top minimal utility row: Exit + Language toggle */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 rounded-full px-4 text-sm font-bold border"
          style={{
            minHeight: "44px",
            background: "rgba(255, 255, 255, 0.88)",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          <span aria-hidden="true">{locale === "ar" ? "→" : "←"}</span>
          <span>{t(locale, "walk.exit")}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLocale}
          className="rounded-full px-4 text-sm font-bold border"
          style={{
            minHeight: "44px",
            background: "rgba(255, 255, 255, 0.88)",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-primary-deep)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          {locale === "en" ? t(locale, "lang.switchToAr") : t(locale, "lang.switchToEn")}
        </button>
      </div>

      {/* Center welcome message + animated SVG phone rotation */}
      <div className="flex flex-col items-center text-center max-w-xs mx-auto my-auto">
        <div className="relative mb-7 flex items-center justify-center w-36 h-36">
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: "rgba(255, 255, 255, 0.72)",
              border: "1px solid var(--om-border-soft)",
              boxShadow: "var(--om-shadow-soft)",
            }}
          />
          <svg
            viewBox="0 0 120 120"
            className="relative w-28 h-28"
            aria-hidden="true"
            fill="none"
          >
            {/* Curved rotation guide arc */}
            <path
              d="M 82 26 A 36 36 0 0 1 94 58"
              stroke="#E86A8A"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="4 5"
            />
            <path
              d="M 88 53 L 94 60 L 100 52"
              stroke="#E86A8A"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Animated phone silhouette rotating smoothly from portrait to landscape */}
            <g className="om-rotate-phone">
              <rect
                x="41"
                y="24"
                width="38"
                height="72"
                rx="9"
                fill="#FFFFFF"
                stroke="#4A2E3A"
                strokeWidth="3"
              />
              {/* Inner museum screen preview */}
              <rect x="46" y="34" width="28" height="48" rx="4" fill="#FFEFF4" />
              {/* Tiny framed artwork silhouette inside phone screen */}
              <rect
                x="53"
                y="45"
                width="14"
                height="16"
                rx="2"
                fill="#F4A6B7"
                stroke="#C89F7B"
                strokeWidth="1.5"
              />
              <circle cx="60" cy="53" r="3.2" fill="#FFF9F5" />
              {/* Speaker notch & home indicator */}
              <rect x="55" y="28.5" width="10" height="2" rx="1" fill="#C9A8B4" />
              <rect x="54" y="87" width="12" height="2.5" rx="1.25" fill="#C9A8B4" />
            </g>
          </svg>
        </div>

        <p
          className="text-xs font-bold uppercase tracking-wider mb-2"
          style={{ color: "var(--om-primary-deep)" }}
        >
          🌸 {t(locale, "app.name")}
        </p>

        <h1
          id="om-landscape-title"
          className="text-2xl font-bold leading-snug mb-2.5"
          style={{ color: "var(--om-ink)" }}
        >
          {t(locale, "walk.rotateTitle")}
        </h1>

        <p className="text-sm leading-relaxed m-0" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "walk.rotateDesc")}
        </p>
      </div>

      {/* Bottom optional install prompt + gentle reassurance pill */}
      <div className="flex flex-col items-center gap-2.5">
        <InstallBanner locale={locale} compact />
        <div
          className="rounded-full px-4 py-2 text-xs font-semibold text-center"
          style={{
            background: "rgba(255, 255, 255, 0.78)",
            border: "1px solid var(--om-border-soft)",
            color: "var(--om-ink-muted)",
          }}
        >
          {t(locale, "walk.rotateAutoHint")}
        </div>
      </div>
    </div>
  );
}
