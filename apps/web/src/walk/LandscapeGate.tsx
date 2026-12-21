import { ArrowLeft } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import { Button, t } from "@our-museum/ui";

/**
 * Fallback orientation prompt (not mounted in WalkDemo since DL-02 allows both portrait and
 * landscape walk on phones, kept clean and token-driven for module compatibility).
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
      className="om-landscape-gate"
    >
      <div className="om-landscape-gate-top">
        <Button
          variant="secondary"
          size="md"
          leadingIcon={<ArrowLeft size={16} strokeWidth={1.5} className="om-icon-mirror" />}
          onClick={onExit}
        >
          {t(locale, "walk.exit")}
        </Button>

        <Button variant="secondary" size="md" onClick={onToggleLocale}>
          {locale === "en" ? t(locale, "lang.switchToAr") : t(locale, "lang.switchToEn")}
        </Button>
      </div>

      <div className="om-landscape-gate-body">
        <span className="om-wordmark">Our Museum</span>
        <h1 id="om-landscape-title" className="om-h1">
          {t(locale, "walk.rotateTitle")}
        </h1>
        <p className="om-small">{t(locale, "walk.rotateDesc")}</p>
        <p className="om-caption">{t(locale, "walk.rotateAutoHint")}</p>
      </div>
    </div>
  );
}
