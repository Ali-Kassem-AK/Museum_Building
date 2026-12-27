import type { Locale } from "@our-museum/shared";
import type { MessageKey } from "@our-museum/ui";
import type { CreatorStepId } from "../creator/creatorDraft.js";
import type { GuestHintId, HostHintId } from "./guideState.js";

export interface CreatorHintSpec {
  id: HostHintId;
  stepId: CreatorStepId;
  numeral: string;
  textKey: MessageKey;
  imageStem: string;
}

export const CREATOR_HINT_SPECS: readonly CreatorHintSpec[] = [
  { id: "story", stepId: "purpose", numeral: "01", textKey: "guide.creator.story", imageStem: "step-story" },
  { id: "size", stepId: "size", numeral: "02", textKey: "guide.creator.size", imageStem: "step-size" },
  { id: "look", stepId: "theme", numeral: "03", textKey: "guide.creator.look", imageStem: "step-look" },
  { id: "photos", stepId: "upload", numeral: "04", textKey: "guide.creator.photos", imageStem: "step-photos" },
  { id: "arrange", stepId: "arrange", numeral: "05", textKey: "guide.creator.arrange", imageStem: "step-arrange" },
  { id: "words", stepId: "walls", numeral: "06", textKey: "guide.creator.words", imageStem: "step-words" },
  { id: "share", stepId: "preview", numeral: "07", textKey: "guide.creator.share", imageStem: "step-share" },
] as const;

export function getCreatorHintSpec(stepId: CreatorStepId): CreatorHintSpec {
  return CREATOR_HINT_SPECS.find((s) => s.stepId === stepId) ?? CREATOR_HINT_SPECS[0]!;
}

export function getGuideImageSrc(imageStem: string, locale: Locale): string {
  return `./guide/${imageStem}-${locale === "ar" ? "ar" : "en"}.webp`;
}

export interface GuestHintSpec {
  id: GuestHintId;
  numeral: string;
  mobileKey: MessageKey;
  desktopKey: MessageKey;
}

export const GUEST_HINT_SPECS: readonly GuestHintSpec[] = [
  {
    id: "first_frame",
    numeral: "01",
    mobileKey: "guide.walk.firstFrameMobile",
    desktopKey: "guide.walk.firstFrameDesktop",
  },
  {
    id: "walked_5s",
    numeral: "02",
    mobileKey: "guide.walk.walked5sMobile",
    desktopKey: "guide.walk.walked5sDesktop",
  },
  {
    id: "near_artwork",
    numeral: "03",
    mobileKey: "guide.walk.nearArtworkMobile",
    desktopKey: "guide.walk.nearArtworkDesktop",
  },
  {
    id: "partner_joins",
    numeral: "04",
    mobileKey: "guide.walk.partnerJoins",
    desktopKey: "guide.walk.partnerJoins",
  },
  {
    id: "partner_close",
    numeral: "05",
    mobileKey: "guide.walk.partnerClose",
    desktopKey: "guide.walk.partnerClose",
  },
  {
    id: "partner_speaks",
    numeral: "06",
    mobileKey: "guide.walk.partnerSpeaks",
    desktopKey: "guide.walk.partnerSpeaks",
  },
] as const;

export function getGuestHintSpec(id: GuestHintId): GuestHintSpec {
  return GUEST_HINT_SPECS.find((s) => s.id === id) ?? GUEST_HINT_SPECS[0]!;
}
