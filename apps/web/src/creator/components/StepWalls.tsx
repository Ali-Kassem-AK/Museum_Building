import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  OCCASION_TEMPLATES,
  WALL_TEXT_FONTS,
  WALL_TEXT_STYLES,
  getOccasionTemplate,
  getWallTextStyle,
  type Locale,
  type MuseumLayout,
  type MuseumSlot,
  type MuseumWallText,
  type OccasionTemplateId,
  type WallTextAnimation,
  type WallTextDirection,
  type WallTextFontId,
  type WallTextStyleId,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";
import type { CreatorDraft } from "../creatorDraft.js";

const WallTextPreview3D = lazy(() =>
  import("./WallTextPreview3D.js").then((m) => ({ default: m.WallTextPreview3D })),
);

const COLOR_SWATCHES = [
  "#D4A338",
  "#FF5DA2",
  "#F8F6EE",
  "#3D2632",
  "#6B2742",
  "#9E2A52",
  "#5C2C42",
  "#FFF5DC",
  "#C83E6B",
  "#46423D",
  "#6B2D8C",
  "#1E6B52",
] as const;

const ANIMATION_OPTIONS: readonly WallTextAnimation[] = [
  "none",
  "writeOn",
  "glow",
  "float",
  "sparkle",
];

function roleForSlot(slot: MuseumSlot): MuseumWallText["role"] {
  if (slot.special === "welcome") return "welcome";
  if (slot.special === "message") return "loveLetter";
  if (slot.special === "guestbook") return "guestbookTitle";
  return "message";
}

function labelForTextSlot(
  slot: MuseumSlot,
  layout: MuseumLayout,
  locale: Locale,
): string {
  if (slot.special === "welcome") return t(locale, "walls.slotWelcome");
  if (slot.special === "message") return t(locale, "walls.slotFinal");
  if (slot.special === "guestbook") return t(locale, "walls.slotGuestbook");
  const room = layout.rooms.find((r) => r.id === slot.roomId);
  const roomName =
    (locale === "ar" ? room?.name.ar ?? room?.name.en : room?.name.en ?? room?.name.ar) ??
    slot.roomId;
  return t(locale, "walls.slotCustom", { room: roomName });
}

export interface StepWallsProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectOccasionTemplate: (templateId: OccasionTemplateId, applyStarters: boolean) => void;
  onChangeRecipientName: (name: string) => void;
  onUpsertWallText: (wallText: MuseumWallText) => void;
  onDeleteWallText: (slotId: string) => void;
  onToggleAllowGuestbook: (allow: boolean) => void;
}

/**
 * Phase 7 — Creator Wizard "Words on the Walls" Step (`StepWalls.tsx`).
 *
 * Lets the creator pick an occasion vibe (all 9 templates with EN/AR previews),
 * edit Lobby Welcome Wall, Final Message Wall, Guestbook Wall, and custom wall notes,
 * tap walls in the live 3D museum preview, edit bilingual EN + AR text without
 * overwriting the other language, choose from all 11 visual styles & 8 curated fonts,
 * adjust color, scale, direction, and animation, and enable/disable guestbook writing.
 */
export function StepWalls({
  locale,
  draft,
  layout,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectOccasionTemplate,
  onChangeRecipientName,
  onUpsertWallText,
  onDeleteWallText,
  onToggleAllowGuestbook,
}: StepWallsProps) {
  const textSlots = useMemo(() => {
    const all = layout.slots.filter((s) => s.kind === "text" || s.kind === "any");
    // Sort special spots first: welcome -> message -> guestbook -> regular walls
    const priority = (s: MuseumSlot) =>
      s.special === "welcome" ? 0 : s.special === "message" ? 1 : s.special === "guestbook" ? 2 : 3;
    return [...all].sort((a, b) => priority(a) - priority(b));
  }, [layout.slots]);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    () => textSlots[0]?.id ?? "slot_welcome",
  );
  const [editLang, setEditLang] = useState<Locale>(locale);
  const [reducedMotionPreview, setReducedMotionPreview] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [noFreeSlotsNotice, setNoFreeSlotsNotice] = useState(false);

  // Keep selectedSlotId valid if layout changes
  useEffect(() => {
    if (!textSlots.some((s) => s.id === selectedSlotId) && textSlots[0]) {
      setSelectedSlotId(textSlots[0].id);
    }
  }, [textSlots, selectedSlotId]);

  const selectedSlot =
    textSlots.find((s) => s.id === selectedSlotId) ?? textSlots[0] ?? null;

  const wallTextBySlot = useMemo(
    () => new Map(draft.wallTexts.map((wt) => [wt.slotId, wt])),
    [draft.wallTexts],
  );

  const savedForSelected = selectedSlot ? wallTextBySlot.get(selectedSlot.id) : undefined;
  const activeTemplate = getOccasionTemplate(draft.occasionTemplateId);

  // Local live-editing form state synced when switching slots or undo/redo
  const [textEn, setTextEn] = useState("");
  const [textAr, setTextAr] = useState("");
  const [styleId, setStyleId] = useState<WallTextStyleId>(activeTemplate.recommendedStyleId);
  const [fontId, setFontId] = useState<WallTextFontId>(
    locale === "ar" ? activeTemplate.recommendedFontAr : activeTemplate.recommendedFontEn,
  );
  const [color, setColor] = useState<string>(activeTemplate.primaryColor);
  const [scale, setScale] = useState<number>(1);
  const [direction, setDirection] = useState<WallTextDirection>("auto");
  const [animation, setAnimation] = useState<WallTextAnimation>(
    activeTemplate.suggestedAnimation,
  );

  useEffect(() => {
    if (!selectedSlot) return;
    const existing = wallTextBySlot.get(selectedSlot.id);
    if (existing) {
      const style = getWallTextStyle(existing.styleId);
      setTextEn(existing.text.en ?? "");
      setTextAr(existing.text.ar ?? "");
      setStyleId(style.id);
      setFontId(
        (existing.fontId as WallTextFontId | undefined) ??
          (locale === "ar" ? style.defaultFontAr : style.defaultFontEn),
      );
      setColor(existing.color ?? style.primaryColor);
      setScale(existing.scale ?? style.defaultScale);
      setDirection(existing.direction ?? "auto");
      setAnimation(existing.animation ?? style.defaultAnimation);
    } else {
      const tpl = getOccasionTemplate(draft.occasionTemplateId);
      const defaultStyleId =
        selectedSlot.special === "message"
          ? tpl.recommendedFinalStyleId
          : tpl.recommendedStyleId;
      const style = getWallTextStyle(defaultStyleId);
      setTextEn("");
      setTextAr("");
      setStyleId(style.id);
      setFontId(locale === "ar" ? style.defaultFontAr : style.defaultFontEn);
      setColor(style.primaryColor);
      setScale(style.defaultScale);
      setDirection("auto");
      setAnimation(style.defaultAnimation);
    }
  }, [selectedSlot, savedForSelected, draft.occasionTemplateId, locale, wallTextBySlot]);

  // Build live-preview list combining saved wall texts + the creator's unsaved edits for selectedSlot
  const previewWallTexts = useMemo(() => {
    if (!selectedSlot) return draft.wallTexts;
    const trimmedEn = textEn.trim();
    const trimmedAr = textAr.trim();
    const others = draft.wallTexts.filter((wt) => wt.slotId !== selectedSlot.id);
    if (!trimmedEn && !trimmedAr) return others;
    const liveItem: MuseumWallText = {
      id: savedForSelected?.id ?? `wt_${selectedSlot.id}`,
      slotId: selectedSlot.id,
      role: roleForSlot(selectedSlot),
      text: {
        ...(trimmedEn ? { en: trimmedEn } : {}),
        ...(trimmedAr ? { ar: trimmedAr } : {}),
      },
      styleId,
      occasionTemplateId: draft.occasionTemplateId,
      fontId,
      color,
      scale,
      direction,
      animation,
    };
    return [...others, liveItem];
  }, [
    selectedSlot,
    draft.wallTexts,
    draft.occasionTemplateId,
    savedForSelected?.id,
    textEn,
    textAr,
    styleId,
    fontId,
    color,
    scale,
    direction,
    animation,
  ]);

  const handleStyleChange = (nextStyleId: WallTextStyleId) => {
    const nextStyle = getWallTextStyle(nextStyleId);
    setStyleId(nextStyle.id);
    setColor(nextStyle.primaryColor);
    setAnimation(nextStyle.defaultAnimation);
    setFontId(editLang === "ar" ? nextStyle.defaultFontAr : nextStyle.defaultFontEn);
  };

  const handleSaveCurrentWall = () => {
    if (!selectedSlot) return;
    const trimmedEn = textEn.trim();
    const trimmedAr = textAr.trim();
    if (!trimmedEn && !trimmedAr) {
      onDeleteWallText(selectedSlot.id);
      return;
    }
    const item: MuseumWallText = {
      id: savedForSelected?.id ?? `wt_${selectedSlot.id}`,
      slotId: selectedSlot.id,
      role: roleForSlot(selectedSlot),
      text: {
        ...(trimmedEn ? { en: trimmedEn } : {}),
        ...(trimmedAr ? { ar: trimmedAr } : {}),
      },
      styleId,
      occasionTemplateId: draft.occasionTemplateId,
      fontId,
      color,
      scale,
      direction,
      animation,
    };
    onUpsertWallText(item);
    setNoFreeSlotsNotice(false);
  };

  const handlePickFreeCustomWall = () => {
    const freeSlot = textSlots.find((s) => !s.special && !wallTextBySlot.has(s.id));
    if (!freeSlot) {
      setNoFreeSlotsNotice(true);
      return;
    }
    setNoFreeSlotsNotice(false);
    setSelectedSlotId(freeSlot.id);
  };

  const handleApplyOccasion = (tplId: OccasionTemplateId, applyStarters: boolean) => {
    const tpl = getOccasionTemplate(tplId);
    onSelectOccasionTemplate(tplId, applyStarters);
    if (applyStarters) {
      setTemplateNotice(
        t(locale, "walls.templateApplied", {
          occasion: locale === "ar" ? tpl.displayName.ar : tpl.displayName.en,
        }),
      );
    } else {
      setTemplateNotice(null);
    }
  };

  return (
    <div data-testid="step-walls" className="flex flex-col gap-5">
      {/* Header + Undo/Redo */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 text-lg sm:text-xl font-bold" style={{ color: "var(--om-ink)" }}>
            ✍️ {t(locale, "walls.title")}
          </h2>
          <p className="m-0 mt-1 text-xs sm:text-sm" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "walls.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            data-testid="walls-count-badge"
            className="rounded-full px-3 py-1 text-xs font-bold"
            style={{ background: "var(--om-secondary)", color: "var(--om-ink)" }}
          >
            {t(locale, "walls.wallCountBadge", { count: draft.wallTexts.length })}
          </span>
          <button
            type="button"
            data-testid="walls-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
            className="min-h-[44px] rounded-full px-3.5 text-xs font-bold border disabled:opacity-35"
            style={{ background: "#ffffff", borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
          >
            ↩ {t(locale, "creator.undo")}
          </button>
          <button
            type="button"
            data-testid="walls-redo-btn"
            disabled={!canRedo}
            onClick={onRedo}
            className="min-h-[44px] rounded-full px-3.5 text-xs font-bold border disabled:opacity-35"
            style={{ background: "#ffffff", borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
          >
            ↪ {t(locale, "creator.redo")}
          </button>
        </div>
      </div>

      {/* 1. Visual Occasion Template Picker (all 9 templates, EN + AR visual cards) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-sm font-bold" style={{ color: "var(--om-ink)" }}>
            {t(locale, "walls.occasionHeading")}
          </h3>
          <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
            {t(locale, "walls.occasionHint")}
          </span>
        </div>

        <div
          data-testid="occasion-template-grid"
          className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
        >
          {OCCASION_TEMPLATES.map((tpl) => {
            const tplStyle = getWallTextStyle(tpl.recommendedStyleId);
            const selected = draft.occasionTemplateId === tpl.id;
            return (
              <div
                key={tpl.id}
                data-testid={`occasion-card-${tpl.id}`}
                className="rounded-2xl p-2.5 flex flex-col gap-2 border-2 transition-all"
                style={{
                  borderColor: selected ? "var(--om-primary-deep)" : "var(--om-border-soft)",
                  background: selected ? "var(--om-surface-soft)" : "#ffffff",
                }}
              >
                {/* Visual Style Preview Banner */}
                <button
                  type="button"
                  onClick={() => handleApplyOccasion(tpl.id, true)}
                  className="w-full text-start rounded-xl p-2.5 min-h-[72px] flex flex-col justify-between transition-transform active:scale-[0.98]"
                  style={{
                    background: tplStyle.previewGradient,
                    color: tplStyle.previewTextColor,
                  }}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span className="text-xs font-extrabold">
                      {tpl.emoji} {locale === "ar" ? tpl.displayName.ar : tpl.displayName.en}
                    </span>
                    <span className="text-[10px] opacity-85">
                      {locale === "ar" ? tpl.mood.ar : tpl.mood.en}
                    </span>
                  </div>
                  <span
                    dir={locale === "ar" ? "rtl" : "ltr"}
                    className="text-[11px] font-semibold line-clamp-2 opacity-95 mt-1"
                  >
                    {locale === "ar" ? tpl.exampleWelcome.ar : tpl.exampleWelcome.en}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {templateNotice && (
          <div
            role="status"
            data-testid="occasion-template-notice"
            className="rounded-2xl px-3.5 py-2 text-xs font-bold"
            style={{ background: "var(--om-mint-soft)", color: "var(--om-mint-text)" }}
          >
            ✨ {templateNotice}
          </div>
        )}
      </div>

      {/* Recipient Name + Guestbook Toggle Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div
          className="rounded-2xl p-3.5 border flex flex-col gap-1.5"
          style={{ background: "var(--om-surface-soft)", borderColor: "var(--om-border-soft)" }}
        >
          <label
            htmlFor="walls-recipient-input"
            className="text-xs font-bold"
            style={{ color: "var(--om-ink)" }}
          >
            {t(locale, "walls.recipientLabel")}
          </label>
          <input
            id="walls-recipient-input"
            data-testid="walls-recipient-input"
            type="text"
            dir="auto"
            maxLength={60}
            value={draft.recipientName}
            onChange={(e) => onChangeRecipientName(e.target.value)}
            placeholder={t(locale, "walls.recipientPlaceholder")}
            className="min-h-[44px] rounded-xl px-3 text-sm border bg-white"
            style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
          />
        </div>

        <label
          className="rounded-2xl p-3.5 border flex items-center justify-between gap-3 cursor-pointer"
          style={{ background: "var(--om-surface-soft)", borderColor: "var(--om-border-soft)" }}
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-ink)" }}>
              ✍️ {t(locale, "walls.allowGuestbookLabel")}
            </span>
            <span className="text-[11px]" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "walls.allowGuestbookHint")}
            </span>
          </div>
          <input
            type="checkbox"
            data-testid="walls-allow-guestbook-toggle"
            checked={draft.allowGuestbook}
            onChange={(e) => onToggleAllowGuestbook(e.target.checked)}
            className="w-6 h-6 accent-pink-600 shrink-0"
          />
        </label>
      </div>

      {/* 2. Museum Wall Spots Picker (Welcome, Final, Guestbook + Custom text slots) */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-sm font-bold" style={{ color: "var(--om-ink)" }}>
            🏛️ {t(locale, "walls.specialSpotsHeading")}
          </h3>
          <button
            type="button"
            data-testid="walls-add-custom-btn"
            onClick={handlePickFreeCustomWall}
            className="min-h-[44px] rounded-full px-3.5 text-xs font-bold border"
            style={{
              background: "#ffffff",
              borderColor: "var(--om-primary)",
              color: "var(--om-primary-deep)",
            }}
          >
            {t(locale, "walls.addCustomWallBtn")}
          </button>
        </div>

        {noFreeSlotsNotice && (
          <div
            role="status"
            data-testid="walls-no-free-slots"
            className="rounded-2xl px-3.5 py-2.5 text-xs font-semibold"
            style={{ background: "#fffbeb", border: "1px solid #fcd34d", color: "#92400e" }}
          >
            {t(locale, "walls.noFreeTextSlots")}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {textSlots.map((slot) => {
            const placed = wallTextBySlot.has(slot.id);
            const isSelected = selectedSlot?.id === slot.id;
            const icon =
              slot.special === "welcome"
                ? "🌸"
                : slot.special === "message"
                  ? "💌"
                  : slot.special === "guestbook"
                    ? "✍️"
                    : "🖼️";
            return (
              <button
                key={slot.id}
                type="button"
                data-testid={`wall-slot-btn-${slot.id}`}
                onClick={() => {
                  setSelectedSlotId(slot.id);
                  setNoFreeSlotsNotice(false);
                }}
                className="min-h-[44px] rounded-2xl px-3.5 py-2 text-xs font-bold border flex items-center gap-2 transition-all"
                style={{
                  background: isSelected ? "var(--om-primary-deep)" : "#ffffff",
                  borderColor: isSelected
                    ? "var(--om-primary-deep)"
                    : placed
                      ? "var(--om-primary)"
                      : "var(--om-border-soft)",
                  color: isSelected ? "#ffffff" : "var(--om-ink)",
                }}
              >
                <span>{icon}</span>
                <span>{labelForTextSlot(slot, layout, locale)}</span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px]"
                  style={{
                    background: isSelected
                      ? "rgba(255,255,255,0.22)"
                      : placed
                        ? "var(--om-mint-soft)"
                        : "var(--om-surface-soft)",
                    color: isSelected
                      ? "#ffffff"
                      : placed
                        ? "var(--om-mint-text)"
                        : "var(--om-ink-muted)",
                  }}
                >
                  {placed ? t(locale, "walls.slotPlaced") : t(locale, "walls.slotFree")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Live 3D Wall Preview + Editor Panel */}
      {selectedSlot && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Live 3D Preview Column */}
          <div className="lg:col-span-6 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                ✨ {t(locale, "walls.preview3dTitle")} — {labelForTextSlot(selectedSlot, layout, locale)}
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer" style={{ color: "var(--om-ink-muted)" }}>
                <input
                  type="checkbox"
                  checked={reducedMotionPreview}
                  onChange={(e) => setReducedMotionPreview(e.target.checked)}
                />
                {t(locale, "walls.previewReducedMotion")}
              </label>
            </div>

            <Suspense
              fallback={
                <div
                  className="w-full h-[250px] sm:h-[310px] rounded-2xl flex items-center justify-center text-xs font-bold"
                  style={{ background: "var(--om-surface-soft)", color: "var(--om-ink-muted)" }}
                >
                  ✨ Loading 3D preview…
                </div>
              }
            >
              <WallTextPreview3D
                layout={layout}
                wallTexts={previewWallTexts}
                selectedSlot={selectedSlot}
                allowGuestbook={draft.allowGuestbook}
                locale={locale}
                reducedMotion={reducedMotionPreview}
                onSelectSlot={(slotId) => setSelectedSlotId(slotId)}
              />
            </Suspense>

            <p className="m-0 text-[11px]" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "walls.tapWallHint")}
            </p>
          </div>

          {/* Wall Text Editor Controls Column */}
          <div
            data-testid="wall-text-editor-panel"
            className="lg:col-span-6 rounded-2xl p-4 border flex flex-col gap-3.5"
            style={{
              background: "var(--om-surface-soft)",
              borderColor: "var(--om-border-soft)",
            }}
          >
            {/* Bilingual Language Switcher (never overwrites the other language) */}
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
                {t(locale, "walls.editorHeading")}
              </strong>
              <div className="flex items-center gap-1 rounded-full p-1 bg-white border" style={{ borderColor: "var(--om-border-soft)" }}>
                <button
                  type="button"
                  data-testid="walls-lang-tab-en"
                  onClick={() => setEditLang("en")}
                  className="min-h-[36px] rounded-full px-3 text-xs font-bold"
                  style={{
                    background: editLang === "en" ? "var(--om-primary-deep)" : "transparent",
                    color: editLang === "en" ? "#ffffff" : "var(--om-ink)",
                  }}
                >
                  {t(locale, "walls.tabEn")} {textEn.trim() ? "✓" : ""}
                </button>
                <button
                  type="button"
                  data-testid="walls-lang-tab-ar"
                  onClick={() => setEditLang("ar")}
                  className="min-h-[36px] rounded-full px-3 text-xs font-bold"
                  style={{
                    background: editLang === "ar" ? "var(--om-primary-deep)" : "transparent",
                    color: editLang === "ar" ? "#ffffff" : "var(--om-ink)",
                  }}
                >
                  {t(locale, "walls.tabAr")} {textAr.trim() ? "✓" : ""}
                </button>
              </div>
            </div>

            {/* Text Input */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor="wall-text-message-input"
                className="text-xs font-bold"
                style={{ color: "var(--om-ink)" }}
              >
                {editLang === "ar"
                  ? t(locale, "walls.textLabelAr")
                  : t(locale, "walls.textLabelEn")}
              </label>
              <textarea
                id="wall-text-message-input"
                data-testid={editLang === "ar" ? "wall-text-input-ar" : "wall-text-input-en"}
                rows={3}
                dir={editLang === "ar" ? "rtl" : "ltr"}
                value={editLang === "ar" ? textAr : textEn}
                onChange={(e) =>
                  editLang === "ar" ? setTextAr(e.target.value) : setTextEn(e.target.value)
                }
                placeholder={
                  editLang === "ar"
                    ? t(locale, "walls.textPlaceholderAr")
                    : t(locale, "walls.textPlaceholderEn")
                }
                maxLength={400}
                className="w-full rounded-xl p-3 text-sm border bg-white resize-none"
                style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
              />
            </div>

            {/* 11 Visual Styles Picker */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                {t(locale, "walls.styleLabel")}
              </span>
              <div
                data-testid="wall-style-picker"
                className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[180px] overflow-y-auto pe-1"
              >
                {WALL_TEXT_STYLES.map((st) => {
                  const active = styleId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      data-testid={`wall-style-btn-${st.id}`}
                      onClick={() => handleStyleChange(st.id)}
                      className="min-h-[46px] rounded-xl px-2.5 py-1.5 text-start border-2 transition-transform active:scale-95 flex items-center gap-1.5"
                      style={{
                        background: st.previewGradient,
                        color: st.previewTextColor,
                        borderColor: active ? "#1f1220" : "transparent",
                        boxShadow: active ? "0 0 0 2px var(--om-primary)" : "none",
                      }}
                    >
                      <span className="text-sm shrink-0">{st.previewBadge}</span>
                      <span className="text-[11px] font-bold leading-tight">
                        {locale === "ar" ? st.displayName.ar : st.displayName.en}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Font + Direction + Animation Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="wall-font-select"
                  className="text-xs font-bold"
                  style={{ color: "var(--om-ink)" }}
                >
                  {t(locale, "walls.fontLabel")}
                </label>
                <select
                  id="wall-font-select"
                  data-testid="wall-font-select"
                  value={fontId}
                  onChange={(e) => setFontId(e.target.value as WallTextFontId)}
                  className="min-h-[44px] rounded-xl px-2.5 text-xs font-semibold border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                >
                  {WALL_TEXT_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {locale === "ar" ? f.displayName.ar : f.displayName.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="wall-anim-select"
                  className="text-xs font-bold"
                  style={{ color: "var(--om-ink)" }}
                >
                  {t(locale, "walls.animationLabel")}
                </label>
                <select
                  id="wall-anim-select"
                  data-testid="wall-anim-select"
                  value={animation}
                  onChange={(e) => setAnimation(e.target.value as WallTextAnimation)}
                  className="min-h-[44px] rounded-xl px-2.5 text-xs font-semibold border bg-white"
                  style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                >
                  {ANIMATION_OPTIONS.map((anim) => (
                    <option key={anim} value={anim}>
                      {t(locale, `walls.anim.${anim}` as Parameters<typeof t>[1])}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Color Swatches + Scale + Direction */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold me-1" style={{ color: "var(--om-ink)" }}>
                  {t(locale, "walls.colorLabel")}:
                </span>
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={swatch}
                    onClick={() => setColor(swatch)}
                    className="w-7 h-7 rounded-full border-2"
                    style={{
                      background: swatch,
                      borderColor: color.toLowerCase() === swatch.toLowerCase() ? "#1f1220" : "#ffffff",
                    }}
                  />
                ))}
                <input
                  type="color"
                  aria-label={t(locale, "walls.colorLabel")}
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="w-8 h-8 rounded-full border cursor-pointer bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                <label className="flex flex-col gap-1 text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                  <span>
                    {t(locale, "walls.scaleLabel")}: {Math.round(scale * 100)}%
                  </span>
                  <input
                    type="range"
                    data-testid="wall-scale-slider"
                    min={0.6}
                    max={1.8}
                    step={0.05}
                    value={scale}
                    onChange={(e) => setScale(Number(e.target.value))}
                    className="accent-pink-600"
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                    {t(locale, "walls.directionLabel")}
                  </span>
                  <div className="flex items-center gap-1">
                    {(["auto", "ltr", "rtl"] as const).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        data-testid={`wall-dir-${dir}`}
                        onClick={() => setDirection(dir)}
                        className="min-h-[38px] flex-1 rounded-xl text-[11px] font-bold border"
                        style={{
                          background: direction === dir ? "var(--om-primary-deep)" : "#ffffff",
                          borderColor: "var(--om-border-soft)",
                          color: direction === dir ? "#ffffff" : "var(--om-ink)",
                        }}
                      >
                        {dir === "auto"
                          ? t(locale, "walls.dirAuto")
                          : dir === "ltr"
                            ? t(locale, "walls.dirLtr")
                            : t(locale, "walls.dirRtl")}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Save / Reset / Delete Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="wall-save-btn"
                onClick={handleSaveCurrentWall}
                className="min-h-[44px] flex-1 rounded-full px-5 text-xs sm:text-sm font-bold text-white"
                style={{ background: "var(--om-primary-deep)" }}
              >
                ✓ {t(locale, "walls.saveWallBtn")}
              </button>
              {savedForSelected && (
                <button
                  type="button"
                  data-testid="wall-delete-btn"
                  onClick={() => {
                    onDeleteWallText(selectedSlot.id);
                    setTextEn("");
                    setTextAr("");
                  }}
                  className="min-h-[44px] rounded-full px-4 text-xs font-bold border"
                  style={{ background: "#fff1f2", borderColor: "#fda4af", color: "#9f1239" }}
                >
                  {t(locale, "walls.deleteWallBtn")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
