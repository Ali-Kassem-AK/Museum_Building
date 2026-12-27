import { Compass, Eye, Hand, Image as ImageIcon, MessageSquare, Volume2 } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import { GuideSheet, t, useToast, type GuideSheetItem } from "@our-museum/ui";
import { GUEST_HINT_SPECS } from "../lib/guideCatalog.js";
import { resetGuideState, type GuestHintId } from "../lib/guideState.js";
import { FeedbackPreferencesSection } from "./FeedbackPreferencesSection.js";

export interface WalkGuideModalProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  isTouch: boolean;
}

export function getWalkHintIcon(id: GuestHintId) {
  switch (id) {
    case "first_frame":
      return <Compass size={20} strokeWidth={1.5} aria-hidden="true" />;
    case "walked_5s":
      return <Eye size={20} strokeWidth={1.5} aria-hidden="true" />;
    case "near_artwork":
      return <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />;
    case "partner_joins":
      return <MessageSquare size={20} strokeWidth={1.5} aria-hidden="true" />;
    case "partner_close":
      return <Hand size={20} strokeWidth={1.5} aria-hidden="true" />;
    case "partner_speaks":
      return <Volume2 size={20} strokeWidth={1.5} aria-hidden="true" />;
  }
}

export function WalkGuideModal({ open, onClose, locale, isTouch }: WalkGuideModalProps) {
  const { showToast } = useToast();

  const items: GuideSheetItem[] = GUEST_HINT_SPECS.map((spec) => ({
    id: spec.id,
    placardLabel: t(locale, "guide.placard", { num: spec.numeral }),
    text: t(locale, isTouch ? spec.mobileKey : spec.desktopKey),
    icon: getWalkHintIcon(spec.id),
  }));

  return (
    <GuideSheet
      open={open}
      onClose={onClose}
      placardLabel={t(locale, "guide.sheetPlacard")}
      title={t(locale, "guide.title")}
      closeLabel={t(locale, "guestbook.close")}
      items={items}
      resetLabel={t(locale, "guide.showAgain")}
      onResetHints={() => {
        resetGuideState("guest");
        showToast({ message: t(locale, "guide.shownAgainToast") });
        onClose();
      }}
      feedbackSection={<FeedbackPreferencesSection locale={locale} testIdPrefix="walk-guide-feedback" />}
      testId="walk-guide-sheet"
    />
  );
}
