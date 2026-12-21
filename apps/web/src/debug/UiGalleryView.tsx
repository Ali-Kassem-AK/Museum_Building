import { useState } from "react";
import { ArrowLeft, Copy, Eye, Info, Menu, Mic, Redo2, Trash2, Undo2 } from "lucide-react";
import {
  Avatar,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  IconButton,
  InlineAlert,
  MatFrame,
  Placard,
  ProgressBar,
  RadioCards,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  Stepper,
  Switch,
  Tabs,
  TextArea,
  TextField,
  Tooltip,
  useToast,
} from "@our-museum/ui";
import { useAppStore } from "../store.js";
import "./uiGallery.css";

/**
 * Debug-only Primitive & Token Gallery (`#ui-gallery?debug=1`, Section 5).
 * Renders every `@our-museum/ui` primitive in every state across English (LTR) and Arabic (RTL).
 */
export function UiGalleryView() {
  const locale = useAppStore((s) => s.locale);
  const setLocale = useAppStore((s) => s.setLocale);
  const { showToast } = useToast();

  const isAr = locale === "ar";

  const [textValEn, setTextValEn] = useState("Summer in Alexandria");
  const [textValAr, setTextValAr] = useState("صيف الإسكندرية");
  const [storyValEn, setStoryValEn] = useState(
    "A quiet museum gathering our seaside photographs and favorite afternoons together.",
  );
  const [storyValAr, setStoryValAr] = useState(
    "متحف هادئ يجمع صور رحلتنا على البحر وأجمل اللحظات التي مررنا بها معًا.",
  );
  const textVal = isAr ? textValAr : textValEn;
  const setTextVal = isAr ? setTextValAr : setTextValEn;
  const storyVal = isAr ? storyValAr : storyValEn;
  const setStoryVal = isAr ? setStoryValAr : setStoryValEn;
  const [expiry, setExpiry] = useState("7d");
  const [videosOn, setVideosOn] = useState(true);
  const [featured, setFeatured] = useState(true);
  const [lookVal, setLookVal] = useState<"classic" | "modern">("classic");
  const [arrangeMode, setArrangeMode] = useState<"date" | "color" | "story">("date");
  const [wallTab, setWallTab] = useState<"en" | "ar">("en");
  const [stepId, setStepId] = useState<"purpose" | "size" | "theme" | "upload">("theme");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dangerDialogOpen, setDangerDialogOpen] = useState(false);

  return (
    <div className="om-gallery" data-testid="ui-gallery-root">
      <header className="om-gallery-header">
        <div>
          <Placard
            label={isAr ? "معرض المكونات · تصحيح" : "COMPONENT GALLERY · DEBUG"}
            title={<h1 className="om-h1">{isAr ? "نظام التصميم والمكونات" : "Quiet private gallery"}</h1>}
            subtitle={
              isAr
                ? "عرض كامل لكل مكون وحالة باللغتين العربية والإنجليزية."
                : "Every primitive in every state across English and Arabic."
            }
          />
        </div>
        <SegmentedControl
          ariaLabel={isAr ? "اللغة" : "Language"}
          value={locale}
          onChange={setLocale}
          options={[
            { value: "en", label: "EN", testId: "gallery-lang-en" },
            { value: "ar", label: "العربية", testId: "gallery-lang-ar" },
          ]}
        />
      </header>

      {/* 1. Palette & Typography */}
      <section className="om-gallery-section" aria-label={isAr ? "الألوان والخطوط" : "Palette and typography"}>
        <Placard label={isAr ? "01 · الألوان والخطوط" : "01 · PALETTE & TYPE"} />
        <div className="om-gallery-swatch-grid">
          <div className="om-gallery-swatch">
            <div className="om-gallery-swatch-fill om-gallery-swatch-fill--paper" />
            <div className="om-gallery-swatch-meta">
              <span className="om-caption">paper</span>
              <span className="om-caption om-tabular">#F7F4EE</span>
            </div>
          </div>
          <div className="om-gallery-swatch">
            <div className="om-gallery-swatch-fill om-gallery-swatch-fill--surface" />
            <div className="om-gallery-swatch-meta">
              <span className="om-caption">surface</span>
              <span className="om-caption om-tabular">#FFFFFF</span>
            </div>
          </div>
          <div className="om-gallery-swatch">
            <div className="om-gallery-swatch-fill om-gallery-swatch-fill--surface2" />
            <div className="om-gallery-swatch-meta">
              <span className="om-caption">surface-2</span>
              <span className="om-caption om-tabular">#EFEAE2</span>
            </div>
          </div>
          <div className="om-gallery-swatch">
            <div className="om-gallery-swatch-fill om-gallery-swatch-fill--accent" />
            <div className="om-gallery-swatch-meta">
              <span className="om-caption">accent</span>
              <span className="om-caption om-tabular">#8E2F2F</span>
            </div>
          </div>
        </div>

        <Card>
          <div className="om-gallery-stack">
            <p className="om-display">
              {isAr ? "حوّل صورك إلى متحف يمكنكما التجوّل فيه معًا." : "Turn your photos into a museum you can walk through together."}
            </p>
            <h2 className="om-h2">{isAr ? "اختر الإحساس العام للقاعات." : "Choose how it feels."}</h2>
            <h3 className="om-h3">{isAr ? "القاعة الكلاسيكية الهادئة" : "Grand Classic Gallery"}</h3>
            <p className="om-body">
              {isAr
                ? "ارفع صورك ورتّبها على الجدران ثم شارك رابطًا خاصًا لا يمكن تخمينه. تجوّلا معًا خطوة بخطوة."
                : "Upload your photos, arrange them on the walls, and share a private link. Walk through it side by side."}
            </p>
            <div className="om-gallery-row">
              <span className="om-numeral">01</span>
              <span className="om-numeral">02</span>
              <span className="om-numeral">03</span>
              <span className="om-small om-tabular">
                {isAr ? "42 صورة · 3 فيديوهات · 6 قاعات" : "42 photos · 3 videos · 6 rooms"}
              </span>
            </div>
          </div>
        </Card>
      </section>

      {/* 2. Buttons & IconButtons */}
      <section className="om-gallery-section" aria-label={isAr ? "الأزرار" : "Buttons"}>
        <Placard label={isAr ? "02 · الأزرار" : "02 · BUTTONS & ICON BUTTONS"} />
        <Card>
          <div className="om-gallery-stack">
            <div className="om-gallery-row">
              <Button variant="primary" size="lg" data-testid="gallery-btn-primary">
                {isAr ? "أنشئ متحفًا" : "Create a museum"}
              </Button>
              <Button variant="secondary">{isAr ? "اقتراح أفكار" : "Suggest ideas"}</Button>
              <Button variant="ghost">{isAr ? "رجوع" : "Back"}</Button>
              <Button variant="danger-secondary">{isAr ? "إيقاف المشاركة" : "Stop sharing"}</Button>
              <Button variant="secondary" loading>
                {isAr ? "جارٍ الحفظ…" : "Saving…"}
              </Button>
            </div>
            <div className="om-gallery-disabled-group">
              <Button variant="secondary" disabled>
                {isAr ? "متابعة" : "Continue"}
              </Button>
              <span className="om-small om-placard-subtitle">
                {isAr ? "أضف صورة واحدة على الأقل للمتابعة." : "Add at least one photo to continue."}
              </span>
            </div>
            <div className="om-gallery-row">
              <IconButton label={isAr ? "رجوع" : "Back"} icon={<ArrowLeft size={20} strokeWidth={1.5} />} mirrorInRtl bordered />
              <IconButton label={isAr ? "تراجع" : "Undo"} tooltip={isAr ? "تراجع (Ctrl+Z)" : "Undo (Ctrl+Z)"} icon={<Undo2 size={20} strokeWidth={1.5} />} mirrorInRtl bordered />
              <IconButton label={isAr ? "إعادة" : "Redo"} tooltip={isAr ? "إعادة (Shift+Ctrl+Z)" : "Redo (Shift+Ctrl+Z)"} icon={<Redo2 size={20} strokeWidth={1.5} />} mirrorInRtl bordered />
              <IconButton label={isAr ? "الميكروفون" : "Microphone"} icon={<Mic size={20} strokeWidth={1.5} />} bordered />
              <IconButton label={isAr ? "المنظور" : "View"} icon={<Eye size={20} strokeWidth={1.5} />} bordered />
              <IconButton label={isAr ? "القائمة" : "Menu"} icon={<Menu size={20} strokeWidth={1.5} />} bordered />
              <IconButton label={isAr ? "نسخ الرابط" : "Copy link"} icon={<Copy size={20} strokeWidth={1.5} />} bordered />
              <IconButton label={isAr ? "حذف" : "Remove"} icon={<Trash2 size={20} strokeWidth={1.5} />} bordered />
              <Tooltip content={isAr ? "توضيح سريع حول المصدر" : "Built from your text on this device."}>
                <IconButton label={isAr ? "معلومات" : "Information"} icon={<Info size={20} strokeWidth={1.5} />} />
              </Tooltip>
            </div>
          </div>
        </Card>
      </section>

      {/* 3. Form Controls */}
      <section className="om-gallery-section" aria-label={isAr ? "حقول الإدخال" : "Form controls"}>
        <Placard label={isAr ? "03 · الإدخال والتبديل" : "03 · INPUTS, SWITCHES & SELECTS"} />
        <div className="om-gallery-grid">
          <Card>
            <div className="om-gallery-stack">
              <TextField
                label={isAr ? "اسم المتحف (اختياري)" : "Museum name (optional)"}
                value={textVal}
                onChange={(e) => setTextVal(e.target.value)}
                hint={isAr ? "يمكنك تعديله في أي وقت." : "You can change this later."}
              />
              <TextField
                label={isAr ? "رمز المرور" : "Passcode"}
                defaultValue="12"
                autoComplete="off"
                error={isAr ? "أدخل 4 أحرف على الأقل." : "Enter at least 4 characters."}
              />
              <Select
                label={isAr ? "صلاحية الرابط" : "Link expiry"}
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                options={[
                  { value: "never", label: isAr ? "حتى أوقف المشاركة" : "Until I stop sharing" },
                  { value: "7d", label: isAr ? "7 أيام" : "7 days" },
                  { value: "30d", label: isAr ? "30 يومًا" : "30 days" },
                ]}
              />
            </div>
          </Card>

          <Card>
            <div className="om-gallery-stack">
              <TextArea
                label={isAr ? "قصتك" : "Your story"}
                value={storyVal}
                onChange={(e) => setStoryVal(e.target.value)}
                maxChars={400}
                showCounter
                hint={isAr ? "صف الشخص والمناسبة باختصار." : "Describe them, and what you remember together."}
              />
              <Switch
                checked={videosOn}
                onChange={setVideosOn}
                label={isAr ? "تضمين مقاطع فيديو" : "Include videos"}
                hint={isAr ? "تضيف قاعة سينما صغيرة للمتحف." : "Adds a dedicated cinema room."}
              />
              <Checkbox
                checked={featured}
                onChange={setFeatured}
                label={isAr ? "تمييز في القاعة الرئيسية" : "Feature in the main hall"}
              />
            </div>
          </Card>
        </div>
      </section>

      {/* 4. Selection, Navigation, Stepper & Mat Frame */}
      <section className="om-gallery-section" aria-label={isAr ? "التنقل والاختيار" : "Selection and navigation"}>
        <Placard label={isAr ? "04 · التبويب والخطوات والبطاقات" : "04 · STEPPER, TABS, RADIOCARDS & MAT"} />
        <Stepper
          navLabel={isAr ? "خطوات المتحف" : "Museum steps"}
          currentStepId={stepId}
          onSelectStep={(id) => setStepId(id)}
          mobileSummary={isAr ? "3 من 7 · المظهر" : "3 of 7 · Look"}
          sheetTitle={isAr ? "خطوات بناء المتحف" : "Museum steps"}
          closeLabel={isAr ? "إغلاق" : "Close"}
          steps={[
            { id: "purpose", numeral: "01", label: isAr ? "القصة" : "Story", done: true, accessible: true },
            { id: "size", numeral: "02", label: isAr ? "الحجم" : "Size", done: true, accessible: true },
            { id: "theme", numeral: "03", label: isAr ? "المظهر" : "Look", done: false, accessible: true },
            { id: "upload", numeral: "04", label: isAr ? "الصور" : "Photos", done: false, accessible: false },
          ]}
        />

        <div className="om-gallery-grid">
          <Card>
            <div className="om-gallery-stack">
              <SegmentedControl
                ariaLabel={isAr ? "الترتيب التلقائي" : "Auto-arrange"}
                value={arrangeMode}
                onChange={setArrangeMode}
                options={[
                  { value: "date", label: isAr ? "التاريخ" : "Date" },
                  { value: "color", label: isAr ? "اللون" : "Color" },
                  { value: "story", label: isAr ? "القصة" : "Story" },
                ]}
              />
              <Tabs
                ariaLabel={isAr ? "لغة النص الجداري" : "Wall text language"}
                value={wallTab}
                onChange={setWallTab}
                items={[
                  { value: "en", label: "English" },
                  { value: "ar", label: "العربية" },
                ]}
              />
              <RadioCards
                ariaLabel={isAr ? "اختر المظهر" : "Choose a look"}
                value={lookVal}
                onChange={setLookVal}
                className="om-gallery-radio-2col"
                options={[
                  {
                    value: "classic",
                    label: isAr ? "القاعة الكلاسيكية" : "Grand Gallery",
                    content: (
                      <Placard
                        label={isAr ? "مقترح" : "SUGGESTED"}
                        title={<span className="om-h3">{isAr ? "القاعة الكلاسيكية" : "Grand Gallery"}</span>}
                        subtitle={isAr ? "جدران عاجية دافئة." : "Warm ivory plaster."}
                      />
                    ),
                  },
                  {
                    value: "modern",
                    label: isAr ? "المعرض الأبيض" : "White Cube",
                    content: (
                      <Placard
                        label={isAr ? "عصري" : "MODERN"}
                        title={<span className="om-h3">{isAr ? "المعرض الأبيض" : "White Cube"}</span>}
                        subtitle={isAr ? "قاعات مشرقة وبسيطة." : "Quiet sunlit rooms."}
                      />
                    ),
                  },
                ]}
              />
            </div>
          </Card>

          <div className="om-gallery-stack">
            <MatFrame>
              <img
                src="./hero/hero-desktop-1200.webp"
                width={1200}
                height={750}
                alt={isAr ? "غرفة عرض هادئة بإضاءة نهارية دافئة" : "A quiet gallery room in late afternoon light"}
              />
            </MatFrame>
            <Placard
              label={isAr ? "الغرفة 03" : "ROOM 03"}
              title={<span className="om-h3">{isAr ? "صيف الإسكندرية" : "Summer in Alexandria"}</span>}
              subtitle={isAr ? "42 صورة" : "42 photographs"}
            />
          </div>
        </div>
      </section>

      {/* 5. Feedback, Overlays, Progress, Skeleton, EmptyState, Avatar */}
      <section className="om-gallery-section" aria-label={isAr ? "التنبيهات والنوافذ" : "Feedback and overlays"}>
        <Placard label={isAr ? "05 · الحالات والنوافذ" : "05 · FEEDBACK, OVERLAYS & STATES"} />
        <div className="om-gallery-grid">
          <div className="om-gallery-stack">
            <InlineAlert tone="info">
              {isAr ? "التعديلات محفوظة على هذا الجهاز فقط." : "Your changes are saved on this device only."}
            </InlineAlert>
            <InlineAlert tone="success">
              {isAr ? "تم نسخ الرابط الخاص بنجاح." : "Your private link is ready to share."}
            </InlineAlert>
            <InlineAlert tone="warning" actionLabel={isAr ? "حاول مرة أخرى" : "Try again"} onAction={() => {}}>
              {isAr ? "أنت غير متصل بالإنترنت. تغييراتك محفوظة هنا." : "You are offline. Your changes are saved on this device."}
            </InlineAlert>
            <InlineAlert tone="danger" actionLabel={isAr ? "حاول مرة أخرى" : "Try again"} onAction={() => {}}>
              {isAr ? "لم تنجح العملية. حاول مرة أخرى." : "That didn't work. Try again."}
            </InlineAlert>
          </div>

          <Card>
            <div className="om-gallery-stack">
              <div className="om-gallery-row">
                <Button variant="secondary" data-testid="gallery-open-sheet" onClick={() => setSheetOpen(true)}>
                  {isAr ? "فتح اللوحة الجانبية" : "Open sheet"}
                </Button>
                <Button variant="secondary" data-testid="gallery-open-dialog" onClick={() => setDialogOpen(true)}>
                  {isAr ? "فتح الحوار" : "Open dialog"}
                </Button>
                <Button variant="danger-secondary" data-testid="gallery-open-danger" onClick={() => setDangerDialogOpen(true)}>
                  {isAr ? "حوار الحذف" : "Destructive dialog"}
                </Button>
                <Button
                  variant="ghost"
                  data-testid="gallery-trigger-toast"
                  onClick={() =>
                    showToast({
                      message: isAr ? "تم نسخ الرابط." : "Link copied.",
                      actionLabel: isAr ? "تراجع" : "Undo",
                      onAction: () => {},
                    })
                  }
                >
                  {isAr ? "إشعار" : "Show toast"}
                </Button>
              </div>
              <ProgressBar value={62} label={isAr ? "تقدم الرفع" : "Upload progress"} />
              <div className="om-gallery-row">
                <Avatar name="Sara" size="md" />
                <Avatar name="Ali" size="sm" />
              </div>
              <Skeleton className="om-gallery-skeleton-line" />
              <Skeleton className="om-gallery-skeleton-block" />
              <EmptyState
                title={isAr ? "لا توجد رسائل بعد" : "No messages yet"}
                description={isAr ? "كن أول من يكتب في سجل الزوار." : "Be the first to write one."}
                action={<Button variant="secondary">{isAr ? "أضف إلى سجل الزوار" : "Add to the guestbook"}</Button>}
              />
            </div>
          </Card>
        </div>
      </section>

      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={isAr ? "أفكار لمتحفك" : "Ideas for your museum"}
        closeLabel={isAr ? "إغلاق" : "Close"}
        testId="gallery-sheet"
      >
        <div className="om-hairline-list">
          <div className="om-gallery-list-row">
            <span className="om-label">{isAr ? "الطابع" : "THEME"}</span>
            <p className="om-body">{isAr ? "القاعة الكلاسيكية الهادئة" : "Grand Classic Gallery"}</p>
            <p className="om-small om-placard-subtitle">
              {isAr ? "جدران دافئة تناسب الصور العائلية." : "Warm walls that suit quiet coastal photographs."}
            </p>
          </div>
          <div className="om-gallery-list-row">
            <span className="om-label">{isAr ? "رسالة الترحيب" : "WELCOME TEXT"}</span>
            <p className="om-body">{isAr ? "أهلًا بك في صيف الإسكندرية" : "Welcome to Summer in Alexandria"}</p>
          </div>
        </div>
      </Sheet>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={isAr ? "استبدال الترتيب الحالي؟" : "Replace your current arrangement?"}
        confirmLabel={isAr ? "تطبيق الترتيب" : "Apply arrangement"}
        cancelLabel={isAr ? "إلغاء" : "Cancel"}
        onConfirm={() => setDialogOpen(false)}
        testId="gallery-dialog"
      >
        {isAr
          ? "سيُعاد توزيع الصور على الجدران وفق الترتيب المختار. يمكنك التراجع في أي وقت."
          : "Your photos will be placed across the walls in the new order. You can undo at any time."}
      </Dialog>

      <Dialog
        open={dangerDialogOpen}
        onClose={() => setDangerDialogOpen(false)}
        title={isAr ? "حذف المتحف بالكامل؟" : "Delete everything?"}
        confirmLabel={isAr ? "حذف كل شيء" : "Delete everything"}
        cancelLabel={isAr ? "إلغاء" : "Cancel"}
        onConfirm={() => setDangerDialogOpen(false)}
        destructive
        testId="gallery-danger-dialog"
      >
        {isAr
          ? "سيؤدي هذا إلى حذف المتحف المنشور وجميع الصور والفيديوهات نهائيًا."
          : "This permanently removes your published museum and every uploaded photo and video."}
      </Dialog>
    </div>
  );
}
