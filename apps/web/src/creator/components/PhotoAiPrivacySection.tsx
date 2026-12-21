import { useState } from "react";
import type { Locale } from "@our-museum/shared";
import { Button, Switch, t } from "@our-museum/ui";

export interface PhotoAiPrivacySectionProps {
  locale: Locale;
  photoAiConsent: boolean;
  onChangePhotoAiConsent: (enabled: boolean) => void;
}

/**
 * Reusable Photo-AI privacy explanation & explicit two-step opt-in / withdrawal control
 * (Section 7.3 & 7.9, R-144, R-153, DL-05). Default strictly OFF.
 */
export function PhotoAiPrivacySection({
  locale,
  photoAiConsent,
  onChangePhotoAiConsent,
}: PhotoAiPrivacySectionProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleSwitchChange = (next: boolean) => {
    if (next && !photoAiConsent) {
      setConfirmOpen(true);
    } else if (!next && photoAiConsent) {
      setConfirmOpen(false);
      onChangePhotoAiConsent(false);
    }
  };

  return (
    <div
      className="om-privacy-consent-block"
      data-testid="photo-ai-consent-card"
      data-photo-ai-consent={photoAiConsent ? "on" : "off"}
    >
      <p className="om-small om-ai-row-meta">{t(locale, "ai.photoPrivacySummary")}</p>
      <p className="om-small om-ai-row-meta">{t(locale, "ai.photoPrivacyDetails")}</p>

      <Switch
        checked={photoAiConsent}
        onChange={handleSwitchChange}
        label={t(locale, "ai.photoPrivacySwitchLabel")}
        hint={
          photoAiConsent
            ? t(locale, "ai.photoPrivacyBadgeOn")
            : t(locale, "ai.photoPrivacyBadgeOff")
        }
        testId={photoAiConsent ? "photo-ai-consent-withdraw-btn" : "photo-ai-consent-open-btn"}
      />

      {confirmOpen && !photoAiConsent && (
        <div className="om-privacy-confirm-box" data-testid="photo-ai-consent-dialog">
          <p className="om-h3">{t(locale, "ai.photoConsentConfirmTitle")}</p>
          <p className="om-small om-ai-row-meta">{t(locale, "ai.photoConsentConfirmBody")}</p>
          <div className="om-privacy-confirm-actions">
            <Button
              variant="secondary"
              size="md"
              data-testid="photo-ai-consent-cancel-btn"
              onClick={() => setConfirmOpen(false)}
            >
              {t(locale, "ai.photoConsentCancelBtn")}
            </Button>
            <Button
              variant="primary"
              size="md"
              data-testid="photo-ai-consent-confirm-btn"
              onClick={() => {
                onChangePhotoAiConsent(true);
                setConfirmOpen(false);
              }}
            >
              {t(locale, "ai.photoConsentConfirmBtn")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
