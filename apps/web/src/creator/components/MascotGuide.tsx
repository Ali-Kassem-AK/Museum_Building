import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { CreatorStepId } from "../creatorDraft.js";

/**
 * Small warm blossom mascot guide ("Blossom" / "زهرة") accompanying each wizard screen.
 */
export function MascotGuide({
  step,
  locale,
}: {
  step: CreatorStepId;
  locale: Locale;
}) {
  const message = t(locale, `creator.mascot.${step}` as Parameters<typeof t>[1]);

  return (
    <div
      data-testid="creator-mascot"
      className="flex items-start gap-3 rounded-2xl p-3.5 sm:p-4"
      style={{
        background: "var(--om-surface-soft)",
        border: "1px solid var(--om-border-soft)",
      }}
    >
      <div
        className="w-11 h-11 rounded-full shrink-0 flex items-center justify-center"
        style={{
          background: "linear-gradient(135deg, #ffd9e2, #f4a6b7)",
          boxShadow: "0 3px 10px rgba(232, 106, 138, 0.2)",
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 36 36" className="w-7 h-7" fill="none">
          <circle cx="18" cy="11" r="5" fill="#fff8fa" />
          <circle cx="24.5" cy="16" r="5" fill="#fff8fa" />
          <circle cx="22" cy="23.5" r="5" fill="#fff8fa" />
          <circle cx="14" cy="23.5" r="5" fill="#fff8fa" />
          <circle cx="11.5" cy="16" r="5" fill="#fff8fa" />
          <circle cx="18" cy="18" r="6.2" fill="#ffe6b8" />
          <circle cx="16" cy="17.2" r="1.1" fill="#4a2e3a" />
          <circle cx="20" cy="17.2" r="1.1" fill="#4a2e3a" />
          <path
            d="M16.2 19.8c.7.9 2.9.9 3.6 0"
            stroke="#4a2e3a"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <p
        className="m-0 text-xs sm:text-sm leading-relaxed font-medium"
        style={{ color: "var(--om-ink)" }}
      >
        {message}
      </p>
    </div>
  );
}
