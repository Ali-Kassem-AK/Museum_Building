import { useState } from "react";
import type {
  AiRecommendationCard,
  AiRecommendResponse,
  Locale,
} from "@our-museum/shared";
import { Button, InlineAlert, TextArea, TextField, t } from "@our-museum/ui";
import { AiSuggestionsSheet } from "./AiSuggestionsSheet.js";

export interface StepStoryProps {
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
  onRequestIdeas?: (forceFallback?: boolean) => boolean | void;
  onAcceptCard?: (card: AiRecommendationCard, explicitTitleOverride?: boolean) => void;
  onIgnoreCard?: (cardId: string) => void;
  onRestoreCard?: (cardId: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onChangePhotoAiConsent?: (enabled: boolean) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const NOOP = () => {};

/**
 * Step 1: Story (Section 7.3, R-142).
 * Clean single-column form: TextArea ("Your story" + counter), TextField ("Museum name (optional)"),
 * and one secondary button "Suggest ideas" opening the hairline AI Suggestions Sheet.
 * Zero cards, zero badges, zero photo-AI consent clutter on this screen.
 */
export function StepStory({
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
  onRestoreCard,
  onUndo = NOOP,
  onRedo = NOOP,
  onChangePhotoAiConsent = NOOP,
}: StepStoryProps) {
  const [sheetOpen, setSheetOpen] = useState(false);

  const handleSuggestClick = () => {
    const started = onRequestIdeas(false);
    if (started !== false || purposeText.trim().length >= 4) {
      setSheetOpen(true);
    }
  };

  return (
    <div className="om-story-form" data-testid="step-purpose">
      <TextArea
        label={t(locale, "creator.purposeStoryLabel")}
        placeholder={t(locale, "creator.purposePlaceholder")}
        value={purposeText}
        maxChars={1000}
        showCounter
        error={aiErrorKey === "tooShort" ? t(locale, "ai.errorTooShort") : undefined}
        onChange={(e) => onChangePurpose(e.target.value)}
        autoCapitalize="sentences"
        spellCheck
        data-testid="creator-purpose-input"
      />

      <TextField
        label={t(locale, "creator.purposeTitleLabel")}
        placeholder={t(locale, "creator.purposeTitlePlaceholder")}
        value={title}
        maxLength={80}
        onChange={(e) => onChangeTitle(e.target.value)}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="next"
        data-testid="creator-title-input"
      />

      {aiErrorKey === "rateLimited" && !sheetOpen && (
        <InlineAlert
          tone="warning"
          testId="ai-error-banner"
          actionLabel={t(locale, "ai.retryBtn")}
          onAction={handleSuggestClick}
        >
          {t(locale, "ai.errorRateLimited")}
        </InlineAlert>
      )}

      <div className="om-story-suggest-row">
        <Button
          variant="secondary"
          size="md"
          loading={aiLoading && !sheetOpen}
          data-testid="ai-get-ideas-btn"
          onClick={handleSuggestClick}
        >
          {t(locale, "ai.getIdeasBtn")}
        </Button>

        {aiResponse && !sheetOpen && (
          <Button
            variant="ghost"
            size="md"
            data-testid="ai-open-sheet-btn"
            onClick={() => setSheetOpen(true)}
          >
            {t(locale, "ai.sectionTitle")}
          </Button>
        )}
      </div>

      <AiSuggestionsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        locale={locale}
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
        onRestoreCard={onRestoreCard}
        onUndo={onUndo}
        onRedo={onRedo}
        onChangePhotoAiConsent={onChangePhotoAiConsent}
      />
    </div>
  );
}
