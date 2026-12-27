import { useEffect, useState } from "react";
import type { Locale } from "@our-museum/shared";
import { Switch, t } from "@our-museum/ui";
import {
  isHapticsSupported,
  loadFeedbackPreferences,
  playFeedbackSound,
  saveFeedbackPreferences,
  subscribeFeedbackPreferences,
  unlockFeedbackAudioFromGesture,
  type FeedbackPreferences,
} from "../lib/feedback.js";

export interface FeedbackPreferencesSectionProps {
  locale: Locale;
  testIdPrefix?: string;
}

/**
 * Shared hairline-separated Feedback preferences block (Phase 10, Section 3.3).
 * Rendered inside Walk Menu Sheet and GuideSheet footer; separate from museum music,
 * footsteps, and voice chat. Stored locally under `om.feedback.v1`.
 */
export function FeedbackPreferencesSection({
  locale,
  testIdPrefix = "feedback",
}: FeedbackPreferencesSectionProps) {
  const [prefs, setPrefs] = useState<FeedbackPreferences>(() => loadFeedbackPreferences());
  const hapticsSupported = isHapticsSupported();

  useEffect(() => {
    return subscribeFeedbackPreferences(() => {
      setPrefs(loadFeedbackPreferences());
    });
  }, []);

  return (
    <section
      className="om-feedback-prefs"
      aria-label={t(locale, "feedback.sectionTitle")}
      data-testid={`${testIdPrefix}-prefs-section`}
    >
      <p className="om-caption om-feedback-prefs-heading">{t(locale, "feedback.sectionTitle")}</p>

      <div className="om-feedback-prefs-row">
        <Switch
          checked={prefs.sounds}
          onChange={(nextSounds) => {
            const updated = saveFeedbackPreferences({ sounds: nextSounds });
            setPrefs(updated);
            if (nextSounds) {
              unlockFeedbackAudioFromGesture();
              playFeedbackSound("photos_chosen", { fromGesture: true });
            }
          }}
          label={t(locale, "feedback.soundsLabel")}
          testId={`${testIdPrefix}-sounds-switch`}
        />
      </div>

      {prefs.sounds && (
        <label className="om-feedback-prefs-row om-feedback-volume-row">
          <span className="om-small">{t(locale, "feedback.volumeLabel")}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(prefs.volume * 100)}
            aria-label={t(locale, "feedback.volumeLabel")}
            data-testid={`${testIdPrefix}-volume-slider`}
            className="om-feedback-volume-slider"
            onChange={(e) => {
              const nextVol = Math.max(0, Math.min(1, Number(e.target.value) / 100));
              setPrefs(saveFeedbackPreferences({ volume: nextVol }));
            }}
          />
        </label>
      )}

      <div className="om-feedback-prefs-row">
        <Switch
          checked={hapticsSupported && prefs.haptics}
          disabled={!hapticsSupported}
          onChange={(nextHaptics) => {
            setPrefs(saveFeedbackPreferences({ haptics: nextHaptics }));
          }}
          label={t(locale, "feedback.hapticsLabel")}
          hint={!hapticsSupported ? t(locale, "feedback.hapticsUnavailable") : undefined}
          testId={`${testIdPrefix}-haptics-switch`}
        />
      </div>
    </section>
  );
}
