import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Info } from "lucide-react";
import {
  AVAILABLE_THEME_IDS,
  WALL_TEXT_FONTS,
  WALL_TEXT_STYLES,
  type AiRecommendationCard,
  type AiRecommendResponse,
  type AvailableThemeId,
  type Locale,
  type WallTextFontId,
  type WallTextStyleId,
} from "@our-museum/shared";
import {
  Button,
  EmptyState,
  IconButton,
  InlineAlert,
  Placard,
  Select,
  Sheet,
  Skeleton,
  TextArea,
  TextField,
  t,
  useToast,
  type MessageKey,
} from "@our-museum/ui";
import { getThemePackById } from "../themeCatalog.js";
import { PhotoAiPrivacySection } from "./PhotoAiPrivacySection.js";

export interface AiSuggestionsSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  loading: boolean;
  response: AiRecommendResponse | null;
  offlineFallback: boolean;
  errorKey: "tooShort" | "rateLimited" | null;
  acceptedCardIds: ReadonlySet<string>;
  dismissedCardIds: ReadonlySet<string>;
  canUndo: boolean;
  canRedo: boolean;
  photoAiConsent: boolean;
  onRequestIdeas: (forceFallback?: boolean) => void;
  onAcceptCard: (card: AiRecommendationCard, explicitTitleOverride?: boolean) => void;
  onIgnoreCard: (cardId: string) => void;
  onRestoreCard?: (cardId: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onChangePhotoAiConsent: (enabled: boolean) => void;
}

function pickText(text: { en: string; ar: string }, locale: Locale): string {
  return locale === "ar" ? text.ar : text.en;
}

function formatSuggestionSummary(card: AiRecommendationCard, locale: Locale): string {
  if (card.category === "theme") {
    const pack = getThemePackById(card.payload.themeId);
    const name =
      (locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en ?? pack.name.ar) ??
      card.payload.themeId;
    const title = card.payload.suggestedTitle ? pickText(card.payload.suggestedTitle, locale) : "";
    return title ? `${name} — ${title}` : name;
  }
  if (card.category === "room_concept") {
    return card.payload.roomConcepts.map((r) => pickText(r.name, locale)).join(" · ");
  }
  return pickText(card.payload.text, locale);
}

function SuggestionRow({
  card,
  locale,
  accepted,
  onAccept,
  onIgnore,
  onAppliedToast,
}: {
  card: AiRecommendationCard;
  locale: Locale;
  accepted: boolean;
  onAccept: (card: AiRecommendationCard, explicitTitleOverride?: boolean) => void;
  onIgnore: (cardId: string) => void;
  onAppliedToast: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const [editThemeId, setEditThemeId] = useState<AvailableThemeId>(
    card.category === "theme" ? card.payload.themeId : "cherry-blossom-garden",
  );
  const [editTitle, setEditTitle] = useState<string>(
    card.category === "theme" && card.payload.suggestedTitle
      ? pickText(card.payload.suggestedTitle, locale)
      : "",
  );
  const [editTextEn, setEditTextEn] = useState<string>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.text.en
      : "",
  );
  const [editTextAr, setEditTextAr] = useState<string>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.text.ar
      : "",
  );
  const [editStyleId, setEditStyleId] = useState<WallTextStyleId>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.styleId
      : "handwritten-ink",
  );
  const [editFontId, setEditFontId] = useState<WallTextFontId>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.fontId
      : "playfair",
  );

  const categoryLabel = t(locale, `ai.cat.${card.category}` as MessageKey);
  const summaryText = formatSuggestionSummary(card, locale);
  const reasonText = pickText(card.reason, locale);

  const handleUseDirect = () => {
    onAccept(card, false);
    onAppliedToast();
  };

  const handleUseEdited = () => {
    if (card.category === "theme") {
      const trimmedTitle = editTitle.trim();
      const updated: AiRecommendationCard = {
        ...card,
        payload: {
          ...card.payload,
          themeId: editThemeId,
          ...(trimmedTitle
            ? {
                suggestedTitle: {
                  en: locale === "en" ? trimmedTitle : card.payload.suggestedTitle?.en ?? trimmedTitle,
                  ar: locale === "ar" ? trimmedTitle : card.payload.suggestedTitle?.ar ?? trimmedTitle,
                },
              }
            : {}),
        },
      };
      onAccept(updated, trimmedTitle.length > 0);
    } else if (
      card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
    ) {
      const nextPayload = {
        ...card.payload,
        text: {
          en: editTextEn.trim() || card.payload.text.en,
          ar: editTextAr.trim() || card.payload.text.ar,
        },
        styleId: editStyleId,
        fontId: editFontId,
      };
      const updated = { ...card, payload: nextPayload } as AiRecommendationCard;
      onAccept(updated, false);
    } else {
      onAccept(card, false);
    }
    setEditing(false);
    onAppliedToast();
  };

  return (
    <div
      className={dismissing ? "om-ai-row om-ai-row--dismissing" : "om-ai-row"}
      data-testid={dismissing ? `ai-card-dismissing-${card.id}` : `ai-card-${card.id}`}
      data-card-category={card.category}
    >
      <Placard label={categoryLabel} />
      <p className="om-body om-ai-row-text">{summaryText}</p>
      <p className="om-small om-ai-row-meta">{reasonText}</p>

      {editing ? (
        <div className="om-ai-tweak-form" data-testid={`ai-tweak-form-${card.id}`}>
          {card.category === "theme" && (
            <>
              <Select
                label={t(locale, "ai.tweakThemeLabel")}
                value={editThemeId}
                onChange={(e) => setEditThemeId(e.target.value as AvailableThemeId)}
                data-testid={`ai-tweak-theme-${card.id}`}
                options={AVAILABLE_THEME_IDS.map((tid) => {
                  const pack = getThemePackById(tid);
                  return {
                    value: tid,
                    label:
                      (locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en ?? pack.name.ar) ??
                      tid,
                  };
                })}
              />
              <TextField
                label={t(locale, "ai.tweakTitleLabel")}
                value={editTitle}
                maxLength={80}
                onChange={(e) => setEditTitle(e.target.value)}
                data-testid={`ai-tweak-title-${card.id}`}
              />
            </>
          )}

          {(card.category === "welcome_wall" ||
            card.category === "final_wall" ||
            card.category === "wall_quote" ||
            card.category === "guestbook_prompt") && (
            <>
              <TextArea
                label={t(locale, "ai.tweakTextEnLabel")}
                value={editTextEn}
                maxChars={400}
                onChange={(e) => setEditTextEn(e.target.value)}
                data-testid={`ai-tweak-en-${card.id}`}
              />
              <TextArea
                label={t(locale, "ai.tweakTextArLabel")}
                value={editTextAr}
                maxChars={400}
                dir="rtl"
                onChange={(e) => setEditTextAr(e.target.value)}
                data-testid={`ai-tweak-ar-${card.id}`}
              />
              <Select
                label={t(locale, "ai.tweakStyleLabel")}
                value={editStyleId}
                onChange={(e) => setEditStyleId(e.target.value as WallTextStyleId)}
                data-testid={`ai-tweak-style-${card.id}`}
                options={WALL_TEXT_STYLES.map((st) => ({
                  value: st.id,
                  label: locale === "ar" ? st.displayName.ar : st.displayName.en,
                }))}
              />
              <Select
                label={t(locale, "ai.tweakFontLabel")}
                value={editFontId}
                onChange={(e) => setEditFontId(e.target.value as WallTextFontId)}
                data-testid={`ai-tweak-font-${card.id}`}
                options={WALL_TEXT_FONTS.map((ft) => ({
                  value: ft.id,
                  label: locale === "ar" ? ft.displayName.ar : ft.displayName.en,
                }))}
              />
            </>
          )}

          <div className="om-ai-tweak-actions">
            <Button
              variant="primary"
              size="md"
              data-testid={`ai-tweak-apply-${card.id}`}
              onClick={handleUseEdited}
            >
              {t(locale, "ai.applyTweakedBtn")}
            </Button>
            <Button
              variant="ghost"
              size="md"
              data-testid={`ai-tweak-cancel-${card.id}`}
              onClick={() => setEditing(false)}
            >
              {t(locale, "ai.cancelTweakBtn")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="om-ai-row-actions">
          {accepted ? (
            <span className="om-ai-applied" data-testid={`ai-card-accepted-${card.id}`}>
              <Check size={16} strokeWidth={2} aria-hidden="true" />
              <span>{t(locale, "ai.acceptedBadge")}</span>
            </span>
          ) : (
            <button
              type="button"
              className="om-ai-text-btn om-ai-text-btn--accent"
              data-testid={`ai-accept-${card.id}`}
              onClick={handleUseDirect}
            >
              {t(locale, "ai.acceptBtn")}
            </button>
          )}

          {card.category !== "room_concept" && (
            <button
              type="button"
              className="om-ai-text-btn"
              data-testid={`ai-tweak-${card.id}`}
              onClick={() => setEditing(true)}
            >
              {t(locale, "ai.tweakBtn")}
            </button>
          )}

          <button
            type="button"
            className="om-ai-text-btn"
            data-testid={`ai-ignore-${card.id}`}
            onClick={() => {
              setDismissing(true);
              window.setTimeout(() => onIgnore(card.id), 150);
            }}
          >
            {t(locale, "ai.ignoreBtn")}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Quiet gallery AI Suggestions Sheet (Section 7.3, R-143, R-222).
 * Side panel on desktop, bottom sheet on phone; hairline-separated rows with zero cards/badges.
 */
export function AiSuggestionsSheet({
  open,
  onClose,
  locale,
  loading,
  response,
  offlineFallback,
  errorKey,
  acceptedCardIds,
  dismissedCardIds,
  canUndo,
  canRedo,
  photoAiConsent,
  onRequestIdeas,
  onAcceptCard,
  onIgnoreCard,
  onRestoreCard,
  onUndo,
  onRedo,
  onChangePhotoAiConsent,
}: AiSuggestionsSheetProps) {
  const { showToast } = useToast();
  // Section 2A.7 (R-072): Never open a modal on top of a sheet — navigate within the sheet with a back arrow
  const [sheetView, setSheetView] = useState<"ideas" | "privacy">("ideas");
  const [loadingSlow, setLoadingSlow] = useState(false);

  useEffect(() => {
    if (!loading) {
      setLoadingSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setLoadingSlow(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [loading]);

  const handleClose = () => {
    setSheetView("ideas");
    onClose();
  };

  const visibleCards = useMemo(
    () => (response ? response.cards.filter((c) => !dismissedCardIds.has(c.id)) : []),
    [dismissedCardIds, response],
  );

  const sourceCaption =
    response?.source === "ai"
      ? t(locale, "ai.sourceAi")
      : t(locale, "ai.sourceFallback");

  const handleAppliedToast = () => {
    showToast({
      message: t(locale, "ai.appliedToast"),
      actionLabel: t(locale, "ai.undoBtn"),
      onAction: onUndo,
    });
  };

  const handleIgnoreWithToast = (cardId: string) => {
    onIgnoreCard(cardId);
    showToast({
      message: t(locale, "ai.dismissedToast"),
      actionLabel: onRestoreCard ? t(locale, "ai.undoBtn") : undefined,
      onAction: onRestoreCard ? () => onRestoreCard(cardId) : undefined,
    });
  };

  return (
    <Sheet
      open={open}
      onClose={handleClose}
      title={
        sheetView === "privacy"
          ? t(locale, "ai.photoPrivacyTitle")
          : t(locale, "ai.sectionTitle")
      }
      closeLabel={t(locale, "artwork.close")}
      headerLeading={
        sheetView === "privacy" ? (
          <IconButton
            icon={<ArrowLeft size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />}
            label={t(locale, "creator.back")}
            data-testid="ai-privacy-back-btn"
            onClick={() => setSheetView("ideas")}
          />
        ) : undefined
      }
      testId="ai-recommendations-panel"
      footer={
        sheetView === "ideas" ? (
          <div className="om-ai-sheet-footer">
            <button
              type="button"
              className="om-ai-privacy-link"
              data-testid="ai-privacy-link"
              onClick={() => setSheetView("privacy")}
            >
              {t(locale, "ai.privacyLink")}
            </button>
            <div className="om-ai-sheet-controls">
              {(canUndo || canRedo) && (
                <>
                  <button
                    type="button"
                    className="om-ai-text-btn"
                    data-testid="ai-undo-btn"
                    disabled={!canUndo}
                    onClick={onUndo}
                  >
                    {t(locale, "ai.undoBtn")}
                  </button>
                  <button
                    type="button"
                    className="om-ai-text-btn"
                    data-testid="ai-redo-btn"
                    disabled={!canRedo}
                    onClick={onRedo}
                  >
                    {t(locale, "ai.redoBtn")}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {sheetView === "privacy" ? (
        <PhotoAiPrivacySection
          locale={locale}
          photoAiConsent={photoAiConsent}
          onChangePhotoAiConsent={onChangePhotoAiConsent}
        />
      ) : (
        <div className="om-ai-sheet-body">
          {response && !loading && (
            <div className="om-ai-source-bar">
              <div
                className="om-ai-source-meta"
                data-testid="ai-source-badge"
                data-ai-source={response.source}
                data-ai-model={response.model}
              >
                <span className="om-caption">{sourceCaption}</span>
                <IconButton
                  icon={<Info size={16} strokeWidth={1.5} aria-hidden="true" />}
                  label={t(locale, "ai.sourceInfoLabel")}
                  tooltip={t(locale, "ai.sourceInfoTooltip")}
                  onClick={() => setSheetView("privacy")}
                />
              </div>

              <button
                type="button"
                className="om-ai-text-btn"
                data-testid="ai-refresh-ideas-btn"
                onClick={() => onRequestIdeas(false)}
              >
                {t(locale, "ai.refreshIdeasBtn")}
              </button>
            </div>
          )}

          {errorKey === "tooShort" && (
            <InlineAlert tone="warning" testId="ai-error-banner">
              {t(locale, "ai.errorTooShort")}
            </InlineAlert>
          )}

          {errorKey === "rateLimited" && (
            <InlineAlert
              tone="warning"
              testId="ai-error-banner"
              actionLabel={t(locale, "ai.retryBtn")}
              onAction={() => onRequestIdeas(false)}
            >
              {t(locale, "ai.errorRateLimited")}
            </InlineAlert>
          )}

          {offlineFallback && !loading && !errorKey && (
            <InlineAlert
              tone="warning"
              testId="ai-offline-alert"
              actionLabel={t(locale, "ai.retryBtn")}
              onAction={() => onRequestIdeas(false)}
            >
              {t(locale, "ai.errorOffline")}
            </InlineAlert>
          )}

          {loading && (
            <div className="om-ai-skeleton-list" data-testid="ai-loading-state">
              <p className="om-small om-ai-row-meta">{t(locale, "ai.loading")}</p>
              {loadingSlow && (
                <InlineAlert
                  tone="warning"
                  testId="ai-slow-alert"
                  actionLabel={t(locale, "ai.retryBtn")}
                  onAction={() => onRequestIdeas(false)}
                >
                  {t(locale, "status.takingLonger")}
                </InlineAlert>
              )}
              {[0, 1, 2].map((i) => (
                <div key={i} className="om-ai-skeleton-row">
                  <Skeleton className="om-skel-label" />
                  <Skeleton className="om-skel-line" />
                  <Skeleton className="om-skel-sub" />
                </div>
              ))}
            </div>
          )}

          {!loading && response && visibleCards.length > 0 && (
            <div className="om-ai-rows" data-testid="ai-cards-grid">
              {visibleCards.map((card) => (
                <SuggestionRow
                  key={card.id}
                  card={card}
                  locale={locale}
                  accepted={acceptedCardIds.has(card.id)}
                  onAccept={onAcceptCard}
                  onIgnore={handleIgnoreWithToast}
                  onAppliedToast={handleAppliedToast}
                />
              ))}
            </div>
          )}

          {!loading && response && visibleCards.length === 0 && (
            <EmptyState
              title={t(locale, "ai.sectionTitle")}
              description={t(locale, "ai.allDismissed")}
              action={
                <Button variant="secondary" onClick={() => onRequestIdeas(false)}>
                  {t(locale, "ai.refreshIdeasBtn")}
                </Button>
              }
            />
          )}
        </div>
      )}
    </Sheet>
  );
}
