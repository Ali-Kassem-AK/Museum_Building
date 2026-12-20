import type {
  AiRecommendationCard,
  AiRecommendResponse,
  Locale,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { AiRecommendationsPanel } from "./AiRecommendationsPanel.js";

export interface StepPurposeProps {
  locale: Locale;
  purposeText: string;
  title: string;
  aiLoading?: boolean;
  aiResponse?: AiRecommendResponse | null;
  aiOfflineFallback?: boolean;
  aiErrorKey?: "tooShort" | "rateLimited" | null;
  acceptedCardIds?: ReadonlySet<string>;
  dismissedCardIds?: ReadonlySet<string>;
  canUndo?: boolean;
  canRedo?: boolean;
  photoAiConsent?: boolean;
  onChangePurpose: (val: string) => void;
  onChangeTitle: (val: string) => void;
  onRequestIdeas?: (forceFallback?: boolean) => void;
  onAcceptCard?: (card: AiRecommendationCard, explicitTitleOverride?: boolean) => void;
  onIgnoreCard?: (cardId: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onChangePhotoAiConsent?: (enabled: boolean) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const NOOP = () => {};

export function StepPurpose({
  locale,
  purposeText,
  title,
  aiLoading = false,
  aiResponse = null,
  aiOfflineFallback = false,
  aiErrorKey = null,
  acceptedCardIds = EMPTY_SET,
  dismissedCardIds = EMPTY_SET,
  canUndo = false,
  canRedo = false,
  photoAiConsent = false,
  onChangePurpose,
  onChangeTitle,
  onRequestIdeas = NOOP,
  onAcceptCard = NOOP,
  onIgnoreCard = NOOP,
  onUndo = NOOP,
  onRedo = NOOP,
  onChangePhotoAiConsent = NOOP,
}: StepPurposeProps) {
  return (
    <div className="flex flex-col gap-5" data-testid="step-purpose">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.purposeHeading")}
        </h2>
        <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "creator.purposeHint")}
        </p>
      </div>

      <textarea
        data-testid="creator-purpose-input"
        rows={4}
        maxLength={1000}
        value={purposeText}
        onChange={(e) => onChangePurpose(e.target.value)}
        placeholder={t(locale, "creator.purposePlaceholder")}
        className="w-full rounded-2xl p-4 text-sm sm:text-base border outline-none transition-shadow focus:ring-2"
        style={{
          background: "#ffffff",
          borderColor: "var(--om-border-soft)",
          color: "var(--om-ink)",
        }}
      />

      <label className="flex flex-col gap-1.5">
        <span className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.purposeTitleLabel")}
        </span>
        <input
          type="text"
          data-testid="creator-title-input"
          maxLength={80}
          value={title}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder={t(locale, "creator.purposeTitlePlaceholder")}
          className="w-full min-h-[48px] rounded-2xl px-4 text-sm sm:text-base border outline-none focus:ring-2"
          style={{
            background: "#ffffff",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        />
      </label>

      <AiRecommendationsPanel
        locale={locale}
        purposeText={purposeText}
        loading={aiLoading}
        response={aiResponse}
        offlineFallback={aiOfflineFallback}
        errorKey={aiErrorKey}
        acceptedCardIds={acceptedCardIds}
        dismissedCardIds={dismissedCardIds}
        canUndo={canUndo}
        canRedo={canRedo}
        photoAiConsent={photoAiConsent}
        onRequestIdeas={onRequestIdeas}
        onAcceptCard={onAcceptCard}
        onIgnoreCard={onIgnoreCard}
        onUndo={onUndo}
        onRedo={onRedo}
        onChangePhotoAiConsent={onChangePhotoAiConsent}
      />
    </div>
  );
}
