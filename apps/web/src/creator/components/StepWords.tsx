import {
  Suspense,
  lazy,
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ArrowLeft, ChevronDown, List, Plus } from "lucide-react";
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
import {
  Button,
  Card,
  Checkbox,
  IconButton,
  InlineAlert,
  MatFrame,
  Placard,
  RadioCards,
  SegmentedControl,
  Select,
  Sheet,
  Switch,
  Tabs,
  TextArea,
  TextField,
  formatNumber,
  t,
  useToast,
  type MessageKey,
  type RadioCardOption,
  type SegmentedOption,
  type SelectOption,
  type TabItem,
} from "@our-museum/ui";
import type { CreatorDraft } from "../creatorDraft.js";
import {
  useLazyWallThumbnails,
  type LazyWallThumbSpec,
} from "../hooks/useLazyWallStyleThumbnails.js";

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

function labelForTextSlot(slot: MuseumSlot, layout: MuseumLayout, locale: Locale): string {
  if (slot.special === "welcome") return t(locale, "walls.slotWelcome");
  if (slot.special === "message") return t(locale, "walls.slotFinal");
  if (slot.special === "guestbook") return t(locale, "walls.slotGuestbook");
  const room = layout.rooms.find((r) => r.id === slot.roomId);
  const roomName =
    (locale === "ar" ? room?.name.ar ?? room?.name.en : room?.name.en ?? room?.name.ar) ??
    slot.roomId;
  return t(locale, "walls.slotCustom", { room: roomName });
}

function stripLeadingEmojiForPreview(input: string): string {
  return input
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]|\uFE0F|\u200D/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface StepWordsProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSelectOccasionTemplate: (templateId: OccasionTemplateId, applyStarters: boolean) => void;
  onChangeRecipientName: (name: string) => void;
  onUpsertWallText: (wallText: MuseumWallText) => void;
  onDeleteWallText: (slotId: string) => void;
  onToggleAllowGuestbook: (allow: boolean) => void;
}

export type StepWallsProps = StepWordsProps;

/**
 * Step 6: Words on the Walls (Sections 7.8, 2A.6, 2A.7, R-066, R-074, R-151, R-213, R-241).
 * Desktop 2-pane (320px placard list + editor); mobile horizontal hairline strip + wall sheet.
 * Progressive disclosure: Text Tabs -> 11 Canvas2D Style RadioCards (1/frame lazy) -> More options.
 */
export function StepWords({
  locale,
  draft,
  layout,
  onSelectOccasionTemplate,
  onChangeRecipientName,
  onUpsertWallText,
  onDeleteWallText,
  onToggleAllowGuestbook,
}: StepWordsProps) {
  const { showToast } = useToast();

  const textSlots = useMemo(() => {
    const all = layout.slots.filter((s) => s.kind === "text" || s.kind === "any");
    const priority = (s: MuseumSlot) =>
      s.special === "welcome" ? 0 : s.special === "message" ? 1 : s.special === "guestbook" ? 2 : 3;
    return [...all].sort((a, b) => priority(a) - priority(b));
  }, [layout.slots]);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    () => textSlots[0]?.id ?? "slot_welcome",
  );
  const [editLang, setEditLang] = useState<Locale>(locale);
  const [moreOpen, setMoreOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [pendingTemplateId, setPendingTemplateId] = useState<OccasionTemplateId | null>(null);
  const [wallSheetOpen, setWallSheetOpen] = useState(false);
  const [reducedMotionPreview, setReducedMotionPreview] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [noFreeSlotsNotice, setNoFreeSlotsNotice] = useState(false);

  useEffect(() => {
    if (!textSlots.some((s) => s.id === selectedSlotId) && textSlots[0]) {
      setSelectedSlotId(textSlots[0].id);
    }
  }, [textSlots, selectedSlotId]);

  const selectedSlot = textSlots.find((s) => s.id === selectedSlotId) ?? textSlots[0] ?? null;

  const wallTextBySlot = useMemo(
    () => new Map(draft.wallTexts.map((wt) => [wt.slotId, wt])),
    [draft.wallTexts],
  );

  const savedForSelected = selectedSlot ? wallTextBySlot.get(selectedSlot.id) : undefined;
  const activeTemplate = getOccasionTemplate(draft.occasionTemplateId);

  const [textEn, setTextEn] = useState("");
  const [textAr, setTextAr] = useState("");
  const [styleId, setStyleId] = useState<WallTextStyleId>(activeTemplate.recommendedStyleId);
  const [fontId, setFontId] = useState<WallTextFontId>(
    locale === "ar" ? activeTemplate.recommendedFontAr : activeTemplate.recommendedFontEn,
  );
  const [color, setColor] = useState<string>(activeTemplate.primaryColor);
  const [scale, setScale] = useState<number>(1);
  const [direction, setDirection] = useState<WallTextDirection>("auto");
  const [animation, setAnimation] = useState<WallTextAnimation>(activeTemplate.suggestedAnimation);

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
        selectedSlot.special === "message" ? tpl.recommendedFinalStyleId : tpl.recommendedStyleId;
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

  // Deferred text values keep typing at 60fps while 3D preview & style thumbnails update (R-066)
  const deferredTextEn = useDeferredValue(textEn);
  const deferredTextAr = useDeferredValue(textAr);

  const previewWallTexts = useMemo(() => {
    if (!selectedSlot) return draft.wallTexts;
    const trimmedEn = deferredTextEn.trim();
    const trimmedAr = deferredTextAr.trim();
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
    deferredTextEn,
    deferredTextAr,
    styleId,
    fontId,
    color,
    scale,
    direction,
    animation,
  ]);

  // Real canvas-rendered style thumbnails (lazily rendered 1 per frame, R-066, R-241)
  const styleThumbSampleText = useMemo(() => {
    const raw = (editLang === "ar" ? deferredTextAr : deferredTextEn).trim();
    if (raw) return raw.slice(0, 32);
    return editLang === "ar" ? t(locale, "walls.sampleWordAr") : t(locale, "walls.sampleWordEn");
  }, [deferredTextAr, deferredTextEn, editLang, locale]);

  const styleThumbSpecs = useMemo<LazyWallThumbSpec[]>(
    () =>
      WALL_TEXT_STYLES.map((st) => ({
        id: st.id,
        styleId: st.id,
        text: styleThumbSampleText,
        direction: editLang === "ar" ? "rtl" : "ltr",
        fontId: editLang === "ar" ? st.defaultFontAr : st.defaultFontEn,
        color: st.primaryColor,
      })),
    [editLang, styleThumbSampleText],
  );

  const { containerRef: styleGridRef, thumbs: styleThumbs } = useLazyWallThumbnails(
    styleThumbSpecs,
    true,
    locale,
  );

  // Real canvas-rendered 9 occasion template preview tiles inside the Template Sheet (R-213)
  const templateThumbSpecs = useMemo<LazyWallThumbSpec[]>(
    () =>
      OCCASION_TEMPLATES.map((tpl) => {
        const sample = stripLeadingEmojiForPreview(
          locale === "ar" ? tpl.exampleWelcome.ar : tpl.exampleWelcome.en,
        );
        return {
          id: tpl.id,
          styleId: tpl.recommendedStyleId,
          text: sample || (locale === "ar" ? tpl.displayName.ar : tpl.displayName.en),
          direction: locale === "ar" ? "rtl" : "ltr",
          fontId: locale === "ar" ? tpl.recommendedFontAr : tpl.recommendedFontEn,
          color: tpl.primaryColor,
        };
      }),
    [locale],
  );

  const { containerRef: templateGridRef, thumbs: templateThumbs } = useLazyWallThumbnails(
    templateThumbSpecs,
    templatesOpen,
    locale,
  );

  const handleStyleChange = (nextStyleId: WallTextStyleId) => {
    const nextStyle = getWallTextStyle(nextStyleId);
    startTransition(() => {
      setStyleId(nextStyle.id);
      setColor(nextStyle.primaryColor);
      setAnimation(nextStyle.defaultAnimation);
      setFontId(editLang === "ar" ? nextStyle.defaultFontAr : nextStyle.defaultFontEn);
    });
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
    showToast({ message: t(locale, "walls.savedToast") });
  };

  const handlePickFreeCustomWall = () => {
    const freeSlot = textSlots.find((s) => !s.special && !wallTextBySlot.has(s.id));
    if (!freeSlot) {
      setNoFreeSlotsNotice(true);
      return;
    }
    setNoFreeSlotsNotice(false);
    setSelectedSlotId(freeSlot.id);
    setWallSheetOpen(false);
  };

  const hasExistingWallContent =
    draft.wallTexts.length > 0 || textEn.trim().length > 0 || textAr.trim().length > 0;

  const commitOccasionTemplate = (tplId: OccasionTemplateId) => {
    const tpl = getOccasionTemplate(tplId);
    onSelectOccasionTemplate(tplId, true);
    const notice = t(locale, "walls.templateApplied", {
      occasion: locale === "ar" ? tpl.displayName.ar : tpl.displayName.en,
    });
    setTemplateNotice(notice);
    setPendingTemplateId(null);
    setTemplatesOpen(false);
    showToast({ message: notice });
  };

  const handleRequestTemplate = (tplId: OccasionTemplateId) => {
    if (hasExistingWallContent) {
      setPendingTemplateId(tplId);
    } else {
      commitOccasionTemplate(tplId);
    }
  };

  const langTabs: TabItem<Locale>[] = [
    { value: "en", label: t(locale, "walls.tabEn"), testId: "walls-lang-tab-en" },
    { value: "ar", label: t(locale, "walls.tabAr"), testId: "walls-lang-tab-ar" },
  ];

  const styleOptions: RadioCardOption<WallTextStyleId>[] = WALL_TEXT_STYLES.map((st) => {
    const label = locale === "ar" ? st.displayName.ar : st.displayName.en;
    const thumb = styleThumbs[st.id];
    return {
      value: st.id,
      label,
      testId: `wall-style-btn-${st.id}`,
      content: (
        <span className="om-wall-style-card-inner">
          <span className="om-wall-style-thumb">
            {thumb ? (
              <img
                src={thumb}
                alt=""
                aria-hidden="true"
                decoding="async"
                className="om-wall-style-thumb-img"
              />
            ) : null}
          </span>
          <span className="om-small om-wall-style-name">{label}</span>
        </span>
      ),
    };
  });

  const fontSelectOptions: SelectOption[] = WALL_TEXT_FONTS.map((f) => ({
    value: f.id,
    label: locale === "ar" ? f.displayName.ar : f.displayName.en,
  }));

  const animSelectOptions: SelectOption[] = ANIMATION_OPTIONS.map((anim) => ({
    value: anim,
    label: t(locale, `walls.anim.${anim}` as MessageKey),
  }));

  const directionOptions: SegmentedOption<WallTextDirection>[] = [
    { value: "auto", label: t(locale, "walls.dirAuto"), testId: "wall-dir-auto" },
    { value: "ltr", label: t(locale, "walls.dirLtr"), testId: "wall-dir-ltr" },
    { value: "rtl", label: t(locale, "walls.dirRtl"), testId: "wall-dir-rtl" },
  ];

  const pendingTemplate = pendingTemplateId ? getOccasionTemplate(pendingTemplateId) : null;

  const renderWallList = (inSheet: boolean) => (
    <div className="om-wall-list" role="listbox" aria-label={t(locale, "walls.specialSpotsHeading")}>
      {textSlots.map((slot, idx) => {
        const existing = wallTextBySlot.get(slot.id);
        const isSelected = selectedSlot?.id === slot.id;
        const previewLine =
          (locale === "ar"
            ? existing?.text.ar ?? existing?.text.en
            : existing?.text.en ?? existing?.text.ar) ?? t(locale, "walls.emptyPreview");
        const num = String(idx + 1).padStart(2, "0");
        return (
          <button
            key={slot.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            data-testid={inSheet ? undefined : `wall-slot-btn-${slot.id}`}
            data-selected={isSelected ? "true" : undefined}
            className="om-wall-row"
            onClick={() => {
              setSelectedSlotId(slot.id);
              setNoFreeSlotsNotice(false);
              if (inSheet) setWallSheetOpen(false);
            }}
          >
            <Placard
              label={t(locale, "walls.placardWall", { num })}
              title={labelForTextSlot(slot, layout, locale)}
              subtitle={previewLine}
            />
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="om-words-step" data-testid="step-walls">
      {templateNotice && (
        <InlineAlert tone="success" testId="occasion-template-notice">
          {templateNotice}
        </InlineAlert>
      )}

      {noFreeSlotsNotice && (
        <InlineAlert tone="warning" testId="walls-no-free-slots">
          {t(locale, "walls.noFreeTextSlots")}
        </InlineAlert>
      )}

      {/* Mobile horizontal hairline-separated chip strip + All walls Sheet button (Section 2A.7 & 7.8) */}
      <div className="om-wall-mobile-bar">
        <div className="om-wall-chip-strip" role="tablist" aria-label={t(locale, "walls.specialSpotsHeading")}>
          {textSlots.map((slot) => {
            const isSelected = selectedSlot?.id === slot.id;
            return (
              <button
                key={slot.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-selected={isSelected ? "true" : undefined}
                className="om-wall-chip"
                onClick={() => {
                  setSelectedSlotId(slot.id);
                  setNoFreeSlotsNotice(false);
                }}
              >
                {labelForTextSlot(slot, layout, locale)}
              </button>
            );
          })}
        </div>
        <Button
          variant="ghost"
          size="md"
          leadingIcon={<List size={16} strokeWidth={1.5} aria-hidden="true" />}
          onClick={() => setWallSheetOpen(true)}
        >
          {t(locale, "walls.selectWallBtn")}
        </Button>
      </div>

      {/* Desktop 2-pane: 320px placard list + Editor | Mobile single column */}
      <div className="om-words-grid">
        <aside className="om-words-sidebar" aria-label={t(locale, "walls.specialSpotsHeading")}>
          <div className="om-words-sidebar-head">
            <span className="om-small om-tabular om-words-count" data-testid="walls-count-badge">
              {t(locale, "walls.wallCountBadge", {
                count: formatNumber(locale, draft.wallTexts.length),
              })}
            </span>
            <Button
              variant="ghost"
              size="md"
              leadingIcon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
              data-testid="walls-add-custom-btn"
              onClick={handlePickFreeCustomWall}
            >
              {t(locale, "walls.addCustomWallBtn")}
            </Button>
          </div>
          <Card className="om-wall-list-card">{renderWallList(false)}</Card>
        </aside>

        {selectedSlot && (
          <div className="om-words-editor" data-testid="wall-text-editor-panel">
            {/* Top row: Selected wall placard + Start from a template */}
            <div className="om-words-editor-head">
              <Placard
                label={t(locale, "walls.placardWall", {
                  num: String(textSlots.findIndex((s) => s.id === selectedSlot.id) + 1).padStart(
                    2,
                    "0",
                  ),
                })}
                title={labelForTextSlot(selectedSlot, layout, locale)}
              />
              <Button
                variant="secondary"
                size="md"
                data-testid="walls-open-templates-btn"
                onClick={() => {
                  setPendingTemplateId(null);
                  setTemplatesOpen(true);
                }}
              >
                {t(locale, "walls.openTemplatesBtn")}
              </Button>
            </div>

            {/* 16:9 Framed on-demand 3D wall preview */}
            <MatFrame className="om-wall-preview-mat" innerClassName="om-wall-preview-mat-inner">
              <Suspense
                fallback={
                  <div className="om-wall-preview-stage om-wall-preview-paused">
                    <span className="om-small">{t(locale, "walls.previewLoading")}</span>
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
            </MatFrame>

            {/* Section 1: Bilingual text tabs & TextArea */}
            <section className="om-words-section">
              <Tabs<Locale>
                ariaLabel={t(locale, "walls.editorHeading")}
                value={editLang}
                onChange={setEditLang}
                items={langTabs}
              />

              <TextArea
                label={
                  editLang === "ar" ? t(locale, "walls.textLabelAr") : t(locale, "walls.textLabelEn")
                }
                placeholder={
                  editLang === "ar"
                    ? t(locale, "walls.textPlaceholderAr")
                    : t(locale, "walls.textPlaceholderEn")
                }
                dir={editLang === "ar" ? "rtl" : "ltr"}
                value={editLang === "ar" ? textAr : textEn}
                onChange={(e) =>
                  editLang === "ar" ? setTextAr(e.target.value) : setTextEn(e.target.value)
                }
                maxChars={400}
                showCounter
                rows={3}
                data-testid={editLang === "ar" ? "wall-text-input-ar" : "wall-text-input-en"}
              />
            </section>

            {/* Section 2: 11 Real Canvas-rendered Style RadioCards */}
            <section className="om-words-section">
              <h2 className="om-h3">{t(locale, "walls.styleLabel")}</h2>
              <div ref={styleGridRef} data-testid="wall-style-picker">
                <RadioCards<WallTextStyleId>
                  ariaLabel={t(locale, "walls.styleLabel")}
                  value={styleId}
                  onChange={handleStyleChange}
                  options={styleOptions}
                  className="om-wall-style-grid"
                  cardClassName="om-wall-style-card"
                />
              </div>
            </section>

            {/* Section 3: Collapsed More options disclosure (Section 7.8 & 2A.7) */}
            <section className="om-words-section om-words-disclosure">
              <button
                type="button"
                className="om-disclosure-trigger"
                aria-expanded={moreOpen}
                data-testid="walls-more-options-btn"
                onClick={() => setMoreOpen((v) => !v)}
              >
                <span className="om-h3">{t(locale, "walls.moreOptions")}</span>
                <ChevronDown
                  size={20}
                  strokeWidth={1.5}
                  className={moreOpen ? "om-disclosure-chevron om-disclosure-chevron--open" : "om-disclosure-chevron"}
                  aria-hidden="true"
                />
              </button>

              {moreOpen && (
                <div className="om-disclosure-body">
                  <div className="om-words-two-col">
                    <Select
                      label={t(locale, "walls.fontLabel")}
                      value={fontId}
                      onChange={(e) => setFontId(e.target.value as WallTextFontId)}
                      options={fontSelectOptions}
                      data-testid="wall-font-select"
                    />
                    <Select
                      label={t(locale, "walls.animationLabel")}
                      value={animation}
                      onChange={(e) => setAnimation(e.target.value as WallTextAnimation)}
                      options={animSelectOptions}
                      data-testid="wall-anim-select"
                    />
                  </div>

                  <div className="om-words-swatches-field">
                    <span className="om-field-label">{t(locale, "walls.colorLabel")}</span>
                    <div className="om-swatch-row">
                      {COLOR_SWATCHES.map((swatch, idx) => {
                        const selected = color.toLowerCase() === swatch.toLowerCase();
                        return (
                          <button
                            key={swatch}
                            type="button"
                            aria-label={swatch}
                            aria-pressed={selected}
                            data-selected={selected ? "true" : undefined}
                            className="om-swatch-btn"
                            onClick={() => setColor(swatch)}
                          >
                            <span
                              className={`om-swatch-dot om-swatch-dot--${idx}`}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                      <input
                        type="color"
                        aria-label={t(locale, "walls.colorLabel")}
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="om-color-input"
                      />
                    </div>
                  </div>

                  <div className="om-words-two-col">
                    <label className="om-field">
                      <span className="om-field-label om-tabular">
                        {t(locale, "walls.scaleLabel")} ({formatNumber(locale, Math.round(scale * 100))}%)
                      </span>
                      <input
                        type="range"
                        data-testid="wall-scale-slider"
                        min={0.6}
                        max={1.8}
                        step={0.05}
                        value={scale}
                        onChange={(e) => setScale(Number(e.target.value))}
                        className="om-range-input"
                      />
                    </label>

                    <div className="om-field">
                      <span className="om-field-label">{t(locale, "walls.directionLabel")}</span>
                      <SegmentedControl<WallTextDirection>
                        ariaLabel={t(locale, "walls.directionLabel")}
                        value={direction}
                        onChange={setDirection}
                        options={directionOptions}
                      />
                    </div>
                  </div>

                  <TextField
                    label={t(locale, "walls.recipientLabel")}
                    placeholder={t(locale, "walls.recipientPlaceholder")}
                    dir="auto"
                    maxLength={60}
                    value={draft.recipientName}
                    onChange={(e) => onChangeRecipientName(e.target.value)}
                    data-testid="walls-recipient-input"
                  />

                  <Checkbox
                    checked={reducedMotionPreview}
                    onChange={setReducedMotionPreview}
                    label={t(locale, "walls.previewReducedMotion")}
                  />
                </div>
              )}
            </section>

            {/* Guestbook Switch */}
            <section className="om-words-section om-words-divider">
              <Switch
                checked={draft.allowGuestbook}
                onChange={onToggleAllowGuestbook}
                label={t(locale, "walls.allowGuestbookLabel")}
                hint={t(locale, "walls.allowGuestbookHint")}
                testId="walls-allow-guestbook-toggle"
              />
            </section>

            {/* Save & Remove actions (secondary so sticky Continue remains the sole primary button) */}
            <div className="om-words-actions om-words-divider">
              <Button
                variant="secondary"
                size="md"
                data-testid="wall-save-btn"
                onClick={handleSaveCurrentWall}
              >
                {t(locale, "walls.saveWallBtn")}
              </Button>
              {savedForSelected && (
                <Button
                  variant="danger-secondary"
                  size="md"
                  data-testid="wall-delete-btn"
                  onClick={() => {
                    onDeleteWallText(selectedSlot.id);
                    setTextEn("");
                    setTextAr("");
                  }}
                >
                  {t(locale, "walls.deleteWallBtn")}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Wall Selector Sheet */}
      <Sheet
        open={wallSheetOpen}
        onClose={() => setWallSheetOpen(false)}
        title={t(locale, "walls.wallSelectorTitle")}
        closeLabel={t(locale, "artwork.close")}
        footer={
          <Button
            variant="secondary"
            size="md"
            leadingIcon={<Plus size={16} strokeWidth={1.5} aria-hidden="true" />}
            onClick={handlePickFreeCustomWall}
          >
            {t(locale, "walls.addCustomWallBtn")}
          </Button>
        }
      >
        {renderWallList(true)}
      </Sheet>

      {/* Template Sheet (9 Canvas2D tiles + in-sheet confirm view — zero modal-on-modal!) */}
      <Sheet
        open={templatesOpen}
        onClose={() => {
          setPendingTemplateId(null);
          setTemplatesOpen(false);
        }}
        title={
          pendingTemplate
            ? t(locale, "walls.templateConfirmTitle")
            : t(locale, "walls.templatesSheetTitle")
        }
        closeLabel={t(locale, "artwork.close")}
        headerLeading={
          pendingTemplate ? (
            <IconButton
              icon={<ArrowLeft size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />}
              label={t(locale, "creator.back")}
              onClick={() => setPendingTemplateId(null)}
            />
          ) : undefined
        }
        testId="occasion-template-sheet"
      >
        {pendingTemplate ? (
          <div className="om-template-confirm" data-testid="occasion-template-confirm">
            <p className="om-body">
              {t(locale, "walls.templateConfirmBody", {
                occasion:
                  locale === "ar"
                    ? pendingTemplate.displayName.ar
                    : pendingTemplate.displayName.en,
              })}
            </p>
            <div className="om-template-confirm-actions">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setPendingTemplateId(null)}
              >
                {t(locale, "walls.templateConfirmCancel")}
              </Button>
              <Button
                variant="primary"
                size="md"
                data-testid="occasion-template-confirm-apply"
                onClick={() => commitOccasionTemplate(pendingTemplate.id)}
              >
                {t(locale, "walls.templateConfirmApply")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="om-template-sheet-body" ref={templateGridRef}>
            <p className="om-small om-words-muted">{t(locale, "walls.templatesSheetHint")}</p>
            <div className="om-template-grid" data-testid="occasion-template-grid">
              {OCCASION_TEMPLATES.map((tpl) => {
                const selected = draft.occasionTemplateId === tpl.id;
                const thumb = templateThumbs[tpl.id];
                const title = locale === "ar" ? tpl.displayName.ar : tpl.displayName.en;
                const mood = locale === "ar" ? tpl.mood.ar : tpl.mood.en;
                return (
                  <div
                    key={tpl.id}
                    data-testid={`occasion-card-${tpl.id}`}
                    className="om-template-tile"
                    data-selected={selected ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className="om-template-tile-btn"
                      onClick={() => handleRequestTemplate(tpl.id)}
                    >
                      <span className="om-template-preview">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            aria-hidden="true"
                            decoding="async"
                            className="om-template-preview-img"
                          />
                        ) : null}
                      </span>
                      <span className="om-template-tile-meta">
                        <span className="om-small om-template-tile-title">{title}</span>
                        <span className="om-caption om-words-muted">{mood}</span>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
