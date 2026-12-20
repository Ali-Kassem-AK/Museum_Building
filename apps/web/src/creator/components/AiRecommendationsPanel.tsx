import { useMemo, useState } from "react";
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
import { t } from "@our-museum/ui";
import { getThemePackById } from "../themeCatalog.js";

export interface AiRecommendationsPanelProps {
  locale: Locale;
  purposeText: string;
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
  onUndo: () => void;
  onRedo: () => void;
  onChangePhotoAiConsent: (enabled: boolean) => void;
}

const CATEGORY_ICONS: Record<AiRecommendationCard["category"], string> = {
  theme: "🎨",
  welcome_wall: "✨",
  final_wall: "💌",
  wall_quote: "🖋️",
  room_concept: "🏛️",
  guestbook_prompt: "📖",
};

function pickText(text: { en: string; ar: string }, locale: Locale): string {
  return locale === "ar" ? text.ar : text.en;
}

function CardPreview({
  card,
  locale,
}: {
  card: AiRecommendationCard;
  locale: Locale;
}) {
  if (card.category === "theme") {
    const pack = getThemePackById(card.payload.themeId);
    const title = card.payload.suggestedTitle ? pickText(card.payload.suggestedTitle, locale) : null;
    return (
      <div
        className="rounded-xl p-2.5 flex items-center gap-3 border"
        style={{ background: "var(--om-surface-soft)", borderColor: "var(--om-border-soft)" }}
      >
        <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
          <span
            className="w-5 h-5 rounded-full border"
            style={{ background: pack.palette.wall, borderColor: "var(--om-border-soft)" }}
          />
          <span
            className="w-5 h-5 rounded-full border"
            style={{ background: pack.palette.accent, borderColor: "var(--om-border-soft)" }}
          />
          <span
            className="w-5 h-5 rounded-full border"
            style={{ background: pack.palette.floor, borderColor: "var(--om-border-soft)" }}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold m-0 truncate" style={{ color: "var(--om-ink)" }}>
            {locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en ?? pack.name.ar}
          </p>
          {title && (
            <p className="text-[11px] m-0 truncate" style={{ color: "var(--om-ink-muted)" }}>
              “{title}”
            </p>
          )}
        </div>
      </div>
    );
  }

  if (card.category === "room_concept") {
    return (
      <div
        className="rounded-xl p-2.5 flex flex-col gap-1.5 border"
        style={{ background: "var(--om-surface-soft)", borderColor: "var(--om-border-soft)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-[11px] font-bold" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "ai.roomConceptsTitle")}
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold"
            style={{ background: "var(--om-surface)", color: "var(--om-primary-deep)" }}
          >
            {t(locale, "ai.arrangeHint", { mode: card.payload.suggestedArrangeMode })}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {card.payload.roomConcepts.map((room, idx) => (
            <span
              key={`${room.kind}_${idx}`}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold border"
              style={{
                background: "#ffffff",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              {idx + 1}. {pickText(room.name, locale)}
            </span>
          ))}
        </div>
      </div>
    );
  }

  // Wall text preview (`welcome_wall`, `final_wall`, `wall_quote`, `guestbook_prompt`)
  const styleDef = WALL_TEXT_STYLES.find((s) => s.id === card.payload.styleId);
  const fontDef = WALL_TEXT_FONTS.find((f) => f.id === card.payload.fontId);
  const isDarkBg =
    card.payload.styleId === "neon" || card.payload.styleId === "chalkboard";
  return (
    <div
      className="rounded-xl p-3 flex flex-col gap-1.5 border"
      style={{
        background: isDarkBg ? "#1E293B" : "#FFFDF9",
        borderColor: isDarkBg ? "#334155" : "var(--om-border-soft)",
      }}
    >
      <p
        className="text-sm font-bold m-0 leading-relaxed"
        dir={locale === "ar" ? "rtl" : "ltr"}
        style={{
          color: isDarkBg ? "#F8FAFC" : card.payload.color,
          fontFamily: fontDef ? `"${fontDef.familyName}", ${fontDef.fallbackStack}` : "inherit",
        }}
      >
        “{pickText(card.payload.text, locale)}”
      </p>
      <div className="flex flex-wrap gap-1.5">
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
          style={{
            background: isDarkBg ? "rgba(255,255,255,0.12)" : "var(--om-surface-soft)",
            color: isDarkBg ? "#E2E8F0" : "var(--om-ink-muted)",
          }}
        >
          {styleDef
            ? locale === "ar"
              ? styleDef.displayName.ar
              : styleDef.displayName.en
            : card.payload.styleId}
        </span>
        <span
          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
          style={{
            background: isDarkBg ? "rgba(255,255,255,0.12)" : "var(--om-surface-soft)",
            color: isDarkBg ? "#E2E8F0" : "var(--om-ink-muted)",
          }}
        >
          {fontDef
            ? locale === "ar"
              ? fontDef.displayName.ar
              : fontDef.displayName.en
            : card.payload.fontId}
        </span>
      </div>
    </div>
  );
}

function RecommendationCardView({
  card,
  locale,
  accepted,
  onAccept,
  onIgnore,
}: {
  card: AiRecommendationCard;
  locale: Locale;
  accepted: boolean;
  onAccept: (card: AiRecommendationCard, explicitTitleOverride?: boolean) => void;
  onIgnore: (cardId: string) => void;
}) {
  const [tweaking, setTweaking] = useState(false);

  // Editable tweak fields (only initialized when needed)
  const [tweakThemeId, setTweakThemeId] = useState<AvailableThemeId>(
    card.category === "theme" ? card.payload.themeId : "cherry-blossom-garden",
  );
  const [tweakTitle, setTweakTitle] = useState<string>(
    card.category === "theme" && card.payload.suggestedTitle
      ? pickText(card.payload.suggestedTitle, locale)
      : "",
  );
  const [tweakTextEn, setTweakTextEn] = useState<string>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.text.en
      : "",
  );
  const [tweakTextAr, setTweakTextAr] = useState<string>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.text.ar
      : "",
  );
  const [tweakStyleId, setTweakStyleId] = useState<WallTextStyleId>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.styleId
      : "golden-engraved",
  );
  const [tweakFontId, setTweakFontId] = useState<WallTextFontId>(
    card.category === "welcome_wall" ||
      card.category === "final_wall" ||
      card.category === "wall_quote" ||
      card.category === "guestbook_prompt"
      ? card.payload.fontId
      : "playfair",
  );
  const [tweakArrangeMode, setTweakArrangeMode] = useState<
    "date" | "color" | "story" | "shuffle"
  >(card.category === "room_concept" ? card.payload.suggestedArrangeMode : "story");

  const handleApplyTweak = () => {
    if (card.category === "theme") {
      const cleanTitle = tweakTitle.trim();
      const updated: AiRecommendationCard = {
        ...card,
        payload: {
          ...card.payload,
          themeId: tweakThemeId,
          ...(cleanTitle
            ? {
                suggestedTitle: {
                  en: locale === "en" ? cleanTitle : card.payload.suggestedTitle?.en ?? cleanTitle,
                  ar: locale === "ar" ? cleanTitle : card.payload.suggestedTitle?.ar ?? cleanTitle,
                },
              }
            : {}),
        },
      };
      onAccept(updated, cleanTitle.length > 0);
      setTweaking(false);
      return;
    }

    if (card.category === "room_concept") {
      const updated: AiRecommendationCard = {
        ...card,
        payload: {
          ...card.payload,
          suggestedArrangeMode: tweakArrangeMode,
        },
      };
      onAccept(updated, false);
      setTweaking(false);
      return;
    }

    const updatedWall: AiRecommendationCard = {
      ...card,
      payload: {
        ...card.payload,
        text: {
          en: tweakTextEn.trim() || card.payload.text.en,
          ar: tweakTextAr.trim() || card.payload.text.ar,
        },
        styleId: tweakStyleId,
        fontId: tweakFontId,
      },
    } as AiRecommendationCard;
    onAccept(updatedWall, false);
    setTweaking(false);
  };

  return (
    <article
      data-testid={`ai-card-${card.id}`}
      data-card-category={card.category}
      className="rounded-2xl p-4 flex flex-col gap-3 border transition-colors"
      style={{
        background: "#ffffff",
        borderColor: accepted ? "var(--om-primary)" : "var(--om-border-soft)",
        boxShadow: "0 4px 14px rgba(107, 63, 74, 0.05)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={{ background: "var(--om-surface-soft)", color: "var(--om-primary-deep)" }}
        >
          <span aria-hidden="true">{CATEGORY_ICONS[card.category]}</span>
          {t(locale, `ai.cat.${card.category}` as Parameters<typeof t>[1])}
        </span>
        {accepted && (
          <span
            data-testid={`ai-card-accepted-${card.id}`}
            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
            style={{ background: "#E6F4EA", color: "#1B5E20" }}
          >
            {t(locale, "ai.acceptedBadge")}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <h4 className="text-sm sm:text-base font-bold m-0" style={{ color: "var(--om-ink)" }}>
          {pickText(card.title, locale)}
        </h4>
        <p className="text-xs sm:text-sm m-0 leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
          {pickText(card.description, locale)}
        </p>
      </div>

      <CardPreview card={card} locale={locale} />

      <p className="text-xs m-0 leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
        <strong style={{ color: "var(--om-ink)" }}>{t(locale, "ai.whyFits")}:</strong>{" "}
        {pickText(card.reason, locale)}
      </p>

      {/* Inline Tweak Form */}
      {tweaking && (
        <div
          data-testid={`ai-tweak-panel-${card.id}`}
          className="rounded-xl p-3 flex flex-col gap-2.5 border"
          style={{ background: "var(--om-surface-soft)", borderColor: "var(--om-border-soft)" }}
        >
          {card.category === "theme" && (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  {t(locale, "ai.tweakThemeLabel")}
                </span>
                <select
                  data-testid={`ai-tweak-theme-${card.id}`}
                  value={tweakThemeId}
                  onChange={(e) => setTweakThemeId(e.target.value as AvailableThemeId)}
                  className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                >
                  {AVAILABLE_THEME_IDS.map((tid) => {
                    const pack = getThemePackById(tid);
                    return (
                      <option key={tid} value={tid}>
                        {locale === "ar" ? pack.name.ar ?? pack.name.en : pack.name.en ?? pack.name.ar}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  {t(locale, "ai.tweakTitleLabel")}
                </span>
                <input
                  type="text"
                  data-testid={`ai-tweak-title-${card.id}`}
                  maxLength={80}
                  value={tweakTitle}
                  onChange={(e) => setTweakTitle(e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                />
              </label>
            </>
          )}

          {card.category === "room_concept" && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                {t(locale, "ai.roomConceptsTitle")}
              </span>
              <select
                data-testid={`ai-tweak-arrange-${card.id}`}
                value={tweakArrangeMode}
                onChange={(e) =>
                  setTweakArrangeMode(e.target.value as "date" | "color" | "story" | "shuffle")
                }
                className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
              >
                <option value="story">story</option>
                <option value="date">date</option>
                <option value="color">color</option>
                <option value="shuffle">shuffle</option>
              </select>
            </label>
          )}

          {(card.category === "welcome_wall" ||
            card.category === "final_wall" ||
            card.category === "wall_quote" ||
            card.category === "guestbook_prompt") && (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  {t(locale, "ai.tweakTextEnLabel")}
                </span>
                <input
                  type="text"
                  dir="ltr"
                  data-testid={`ai-tweak-en-${card.id}`}
                  maxLength={240}
                  value={tweakTextEn}
                  onChange={(e) => setTweakTextEn(e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  {t(locale, "ai.tweakTextArLabel")}
                </span>
                <input
                  type="text"
                  dir="rtl"
                  data-testid={`ai-tweak-ar-${card.id}`}
                  maxLength={240}
                  value={tweakTextAr}
                  onChange={(e) => setTweakTextAr(e.target.value)}
                  className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                    {t(locale, "ai.tweakStyleLabel")}
                  </span>
                  <select
                    data-testid={`ai-tweak-style-${card.id}`}
                    value={tweakStyleId}
                    onChange={(e) => setTweakStyleId(e.target.value as WallTextStyleId)}
                    className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                    style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                  >
                    {WALL_TEXT_STYLES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {locale === "ar" ? st.displayName.ar : st.displayName.en}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                    {t(locale, "ai.tweakFontLabel")}
                  </span>
                  <select
                    data-testid={`ai-tweak-font-${card.id}`}
                    value={tweakFontId}
                    onChange={(e) => setTweakFontId(e.target.value as WallTextFontId)}
                    className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm border bg-white"
                    style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                  >
                    {WALL_TEXT_FONTS.map((fn) => (
                      <option key={fn.id} value={fn.id}>
                        {locale === "ar" ? fn.displayName.ar : fn.displayName.en}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              data-testid={`ai-tweak-apply-${card.id}`}
              onClick={handleApplyTweak}
              className="min-h-[44px] rounded-xl px-4 text-xs sm:text-sm font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "ai.applyTweakedBtn")}
            </button>
            <button
              type="button"
              data-testid={`ai-tweak-cancel-${card.id}`}
              onClick={() => setTweaking(false)}
              className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm font-semibold border bg-white"
              style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink-muted)" }}
            >
              {t(locale, "ai.cancelTweakBtn")}
            </button>
          </div>
        </div>
      )}

      {/* Primary Action Bar (Accept / Tweak / Ignore — all >= 44px touch targets) */}
      {!tweaking && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            data-testid={`ai-accept-${card.id}`}
            onClick={() => onAccept(card, false)}
            className="min-h-[44px] flex-1 sm:flex-none rounded-xl px-4 text-xs sm:text-sm font-bold text-white"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {accepted ? t(locale, "ai.acceptedBadge") : t(locale, "ai.acceptBtn")}
          </button>
          <button
            type="button"
            data-testid={`ai-tweak-${card.id}`}
            onClick={() => setTweaking(true)}
            className="min-h-[44px] rounded-xl px-4 text-xs sm:text-sm font-bold border"
            style={{
              background: "var(--om-surface-soft)",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, "ai.tweakBtn")}
          </button>
          <button
            type="button"
            data-testid={`ai-ignore-${card.id}`}
            onClick={() => onIgnore(card.id)}
            className="min-h-[44px] rounded-xl px-3 text-xs sm:text-sm font-semibold border bg-white"
            style={{
              borderColor: "var(--om-border-soft)",
              color: "var(--om-ink-muted)",
            }}
          >
            {t(locale, "ai.ignoreBtn")}
          </button>
        </div>
      )}
    </article>
  );
}

export function AiRecommendationsPanel({
  locale,
  purposeText,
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
  onUndo,
  onRedo,
  onChangePhotoAiConsent,
}: AiRecommendationsPanelProps) {
  const [confirmingPhotoConsent, setConfirmingPhotoConsent] = useState(false);

  const visibleCards = useMemo(() => {
    if (!response) return [];
    return response.cards.filter((c) => !dismissedCardIds.has(c.id));
  }, [response, dismissedCardIds]);

  const canSubmit = purposeText.trim().length >= 4 && !loading;

  return (
    <div className="flex flex-col gap-4 pt-2" data-testid="ai-recommendations-panel">
      {/* Assistant Header & Action Bar */}
      <div
        className="rounded-2xl p-4 flex flex-col gap-3 border"
        style={{
          background: "linear-gradient(135deg, #FFF7FA 0%, #FFFDF8 100%)",
          borderColor: "var(--om-border-soft)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold m-0" style={{ color: "var(--om-ink)" }}>
                ✨ {t(locale, "ai.sectionTitle")}
              </h3>
              <span
                data-testid="ai-text-only-badge"
                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                style={{ background: "#E6F4EA", color: "#1B5E20" }}
              >
                🔒 {t(locale, "ai.textOnlyBadge")}
              </span>
            </div>
            <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "ai.sectionSubtitle")}
            </p>
          </div>

          {(canUndo || canRedo) && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="ai-undo-btn"
                disabled={!canUndo}
                onClick={onUndo}
                className="min-h-[44px] rounded-xl px-3 text-xs font-bold border bg-white disabled:opacity-40"
                style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
              >
                ↶ {t(locale, "ai.undoBtn")}
              </button>
              <button
                type="button"
                data-testid="ai-redo-btn"
                disabled={!canRedo}
                onClick={onRedo}
                className="min-h-[44px] rounded-xl px-3 text-xs font-bold border bg-white disabled:opacity-40"
                style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
              >
                ↷ {t(locale, "ai.redoBtn")}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="ai-get-ideas-btn"
            disabled={!canSubmit}
            onClick={() => onRequestIdeas(false)}
            className="min-h-[48px] rounded-2xl px-5 text-sm font-bold text-white transition-opacity disabled:opacity-45"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {response ? t(locale, "ai.refreshIdeasBtn") : t(locale, "ai.getIdeasBtn")}
          </button>

          {response && (
            <span
              data-testid="ai-source-badge"
              data-ai-source={response.source}
              data-ai-model={response.model}
              className="rounded-full px-3 py-1.5 text-xs font-bold border"
              style={{
                background: response.source === "ai" ? "#EEF2FF" : "#FEF3C7",
                borderColor: response.source === "ai" ? "#C7D2FE" : "#FDE68A",
                color: response.source === "ai" ? "#3730A3" : "#92400E",
              }}
            >
              {response.source === "ai"
                ? `✨ ${t(locale, "ai.sourceAi", { model: response.model })}`
                : `🧭 ${t(locale, "ai.sourceFallback")}`}
            </span>
          )}
        </div>

        {/* Friendly Error Messages */}
        {errorKey && (
          <div
            role="status"
            data-testid="ai-error-banner"
            className="rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
            style={{ background: "#FEF2F2", color: "#991B1B" }}
          >
            <span>
              {errorKey === "rateLimited"
                ? t(locale, "ai.errorRateLimited")
                : t(locale, "ai.errorTooShort")}
            </span>
            {errorKey === "rateLimited" && (
              <button
                type="button"
                data-testid="ai-retry-btn"
                onClick={() => onRequestIdeas(false)}
                className="min-h-[44px] rounded-xl px-3 text-xs font-bold bg-white border"
                style={{ borderColor: "#FCA5A5", color: "#991B1B" }}
              >
                {t(locale, "ai.retryBtn")}
              </button>
            )}
          </div>
        )}

        {/* Non-blocking Loading Shimmer */}
        {loading && (
          <div
            role="status"
            aria-live="polite"
            data-testid="ai-loading-state"
            className="rounded-xl p-4 flex flex-col gap-2 border"
            style={{ background: "#ffffff", borderColor: "var(--om-border-soft)" }}
          >
            <p className="text-sm font-bold m-0" style={{ color: "var(--om-primary-deep)" }}>
              ✨ {t(locale, "ai.loading")}
            </p>
            <p className="text-xs m-0" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "ai.loadingSub")}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1" aria-hidden="true">
              <div className="h-20 rounded-xl motion-safe:animate-pulse" style={{ background: "var(--om-surface-soft)" }} />
              <div className="h-20 rounded-xl motion-safe:animate-pulse" style={{ background: "var(--om-surface-soft)" }} />
            </div>
          </div>
        )}

        {/* Empty Guidance State */}
        {!loading && !response && !errorKey && (
          <p
            data-testid="ai-empty-state"
            className="text-xs m-0 leading-relaxed"
            style={{ color: "var(--om-ink-muted)" }}
          >
            {t(locale, "ai.emptyPrompt")}
          </p>
        )}

        {/* Transparent Fallback Notice (never misleads users!) */}
        {!loading && response && response.source === "fallback" && (
          <div
            role="status"
            data-testid="ai-fallback-banner"
            className="rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A" }}
          >
            <span>
              {offlineFallback
                ? t(locale, "ai.errorOffline")
                : response.fallbackReason === "disabled"
                  ? t(locale, "ai.fallbackDisabled")
                  : t(locale, "ai.fallbackBanner")}
            </span>
            <button
              type="button"
              data-testid="ai-retry-btn"
              onClick={() => onRequestIdeas(false)}
              className="min-h-[44px] rounded-xl px-3 text-xs font-bold bg-white border shrink-0"
              style={{ borderColor: "#FCD34D", color: "#92400E" }}
            >
              {t(locale, "ai.retryBtn")}
            </button>
          </div>
        )}

        {/* Interpreted Museum Concept Summary */}
        {!loading && response && (
          <div className="flex flex-col gap-3">
            <p
              data-testid="ai-summary-text"
              className="text-xs sm:text-sm font-semibold m-0 leading-relaxed"
              style={{ color: "var(--om-ink)" }}
            >
              {pickText(response.summary, locale)}
            </p>

            {acceptedCardIds.size > 0 && (
              <p
                data-testid="ai-applied-hint"
                className="text-xs font-semibold m-0"
                style={{ color: "#1B5E20" }}
              >
                ✓ {t(locale, "ai.appliedHint")}
              </p>
            )}

            {visibleCards.length === 0 ? (
              <p
                data-testid="ai-all-dismissed"
                className="text-xs m-0 p-3 rounded-xl border bg-white"
                style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink-muted)" }}
              >
                {t(locale, "ai.allDismissed")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3" data-testid="ai-cards-grid">
                {visibleCards.map((card) => (
                  <RecommendationCardView
                    key={card.id}
                    card={card}
                    locale={locale}
                    accepted={acceptedCardIds.has(card.id)}
                    onAccept={onAcceptCard}
                    onIgnore={onIgnoreCard}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Explicit Photo-Based AI Consent Boundary (Strictly OFF by default) */}
      <section
        data-testid="photo-ai-consent-card"
        data-photo-ai-consent={photoAiConsent ? "on" : "off"}
        className="rounded-2xl p-4 flex flex-col gap-2.5 border"
        style={{
          background: "#ffffff",
          borderColor: "var(--om-border-soft)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-bold m-0" style={{ color: "var(--om-ink)" }}>
            🛡️ {t(locale, "ai.photoPrivacyTitle")}
          </h4>
          <span
            data-testid="photo-ai-consent-badge"
            className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
            style={{
              background: photoAiConsent ? "#FEF3C7" : "#E6F4EA",
              color: photoAiConsent ? "#92400E" : "#1B5E20",
            }}
          >
            {photoAiConsent
              ? t(locale, "ai.photoPrivacyBadgeOn")
              : t(locale, "ai.photoPrivacyBadgeOff")}
          </span>
        </div>

        <p className="text-xs m-0 leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "ai.photoPrivacySummary")}
        </p>
        <p className="text-xs m-0 leading-relaxed" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "ai.photoPrivacyDetails")}
        </p>

        {!photoAiConsent && !confirmingPhotoConsent && (
          <div>
            <button
              type="button"
              data-testid="photo-ai-consent-open-btn"
              onClick={() => setConfirmingPhotoConsent(true)}
              className="min-h-[44px] rounded-xl px-4 text-xs font-bold border"
              style={{
                background: "var(--om-surface-soft)",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              {t(locale, "ai.photoConsentEnableBtn")}
            </button>
          </div>
        )}

        {!photoAiConsent && confirmingPhotoConsent && (
          <div
            data-testid="photo-ai-consent-confirm-box"
            className="rounded-xl p-3 flex flex-col gap-2.5 border"
            style={{ background: "#FFFBEB", borderColor: "#FDE68A" }}
          >
            <p className="text-xs font-bold m-0" style={{ color: "#92400E" }}>
              {t(locale, "ai.photoConsentConfirmTitle")}
            </p>
            <p className="text-xs m-0 leading-relaxed" style={{ color: "#78350F" }}>
              {t(locale, "ai.photoConsentConfirmBody")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="photo-ai-consent-confirm-btn"
                onClick={() => {
                  onChangePhotoAiConsent(true);
                  setConfirmingPhotoConsent(false);
                }}
                className="min-h-[44px] rounded-xl px-4 text-xs font-bold text-white"
                style={{ background: "#B45309" }}
              >
                {t(locale, "ai.photoConsentConfirmBtn")}
              </button>
              <button
                type="button"
                data-testid="photo-ai-consent-cancel-btn"
                onClick={() => setConfirmingPhotoConsent(false)}
                className="min-h-[44px] rounded-xl px-4 text-xs font-bold bg-white border"
                style={{ borderColor: "#FDE68A", color: "#92400E" }}
              >
                {t(locale, "ai.photoConsentCancelBtn")}
              </button>
            </div>
          </div>
        )}

        {photoAiConsent && (
          <div>
            <button
              type="button"
              data-testid="photo-ai-consent-withdraw-btn"
              onClick={() => onChangePhotoAiConsent(false)}
              className="min-h-[44px] rounded-xl px-4 text-xs font-bold border"
              style={{
                background: "#FEF2F2",
                borderColor: "#FECACA",
                color: "#991B1B",
              }}
            >
              {t(locale, "ai.photoConsentWithdrawBtn")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
