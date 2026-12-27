import type { Locale } from "@our-museum/shared";
import { GuideSheet, t, useToast, type GuideSheetItem } from "@our-museum/ui";
import { CREATOR_HINT_SPECS, getGuideImageSrc } from "../lib/guideCatalog.js";
import { resetGuideState } from "../lib/guideState.js";
import { FeedbackPreferencesSection } from "./FeedbackPreferencesSection.js";

export interface CreatorGuideModalProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
}

export function CreatorGuideModal({ open, onClose, locale }: CreatorGuideModalProps) {
  const { showToast } = useToast();

  const items: GuideSheetItem[] = CREATOR_HINT_SPECS.map((spec) => ({
    id: spec.id,
    placardLabel: t(locale, "guide.placard", { num: spec.numeral }),
    text: t(locale, spec.textKey),
    imageSrc: getGuideImageSrc(spec.imageStem, locale),
    imageAlt: t(locale, spec.textKey),
  }));

  return (
    <GuideSheet
      open={open}
      onClose={onClose}
      placardLabel={t(locale, "guide.sheetPlacard")}
      title={t(locale, "guide.title")}
      closeLabel={t(locale, "artwork.close")}
      items={items}
      resetLabel={t(locale, "guide.showAgain")}
      onResetHints={() => {
        resetGuideState("host");
        showToast({ message: t(locale, "guide.shownAgainToast") });
        onClose();
      }}
      feedbackSection={<FeedbackPreferencesSection locale={locale} testIdPrefix="creator-feedback" />}
      testId="creator-guide-sheet"
    />
  );
}
