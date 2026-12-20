import { z } from "zod";
import { ColorSchema, IdSchema, type LocalizedText, type Locale, type Occasion } from "./primitives.js";

export type WallTextAnimation = "none" | "writeOn" | "glow" | "float" | "sparkle";
export type WallTextDirection = "auto" | "ltr" | "rtl";

/**
 * Phase 7 — Data-Driven Words on the Walls Registries (`@our-museum/shared`).
 *
 * All 11 visual styles, 8 curated EN/AR font families, and 9 occasion templates
 * are defined as pure validated data so adding a new style, font, or occasion never
 * requires rewriting the 3D wall-text renderer.
 */

export const WALL_TEXT_STYLE_IDS = [
  "golden-engraved",
  "neon",
  "chalkboard",
  "handwritten-ink",
  "calligraphy",
  "animated-brush",
  "flower-wreath",
  "string-lights",
  "balloons",
  "carved-stone",
  "confetti",
] as const;

export type WallTextStyleId = (typeof WALL_TEXT_STYLE_IDS)[number];
export const WallTextStyleIdSchema = z.enum(WALL_TEXT_STYLE_IDS);

export const WALL_TEXT_FONT_IDS = [
  "playfair",
  "caveat",
  "nunito",
  "jakarta",
  "cairo",
  "amiri",
  "aref-ruqaa",
  "marhey",
] as const;

export type WallTextFontId = (typeof WALL_TEXT_FONT_IDS)[number];
export const WallTextFontIdSchema = z.enum(WALL_TEXT_FONT_IDS);

export const OCCASION_TEMPLATE_IDS = [
  "birthday",
  "valentine",
  "christmas",
  "newyear",
  "anniversary",
  "missYou",
  "eid",
  "graduation",
  "custom",
] as const;

export type OccasionTemplateId = (typeof OCCASION_TEMPLATE_IDS)[number];
export const OccasionTemplateIdSchema = z.enum(OCCASION_TEMPLATE_IDS);

export type WallTextDecorationKind =
  | "gold-filigree"
  | "neon-halo"
  | "chalk-frame"
  | "parchment-seal"
  | "arabesque-flourish"
  | "brush-stroke"
  | "flower-wreath"
  | "string-lights"
  | "balloons"
  | "carved-slab"
  | "confetti";

export interface WallTextFontSpec {
  id: WallTextFontId;
  displayName: { en: string; ar: string };
  category: "elegant" | "handwritten" | "traditional" | "modern" | "arabic-readable" | "arabic-calligraphy" | "arabic-handwritten";
  scripts: readonly ("en" | "ar")[];
  /** Primary web-font family name passed to `document.fonts.load` and Canvas 2D. */
  familyName: string;
  /** Deterministic fallback stack (includes Arabic-capable system fonts + color emoji). */
  fallbackStack: string;
  /** Google Fonts CSS2 family query fragment (OFL open-source fonts). */
  googleFontsSpec: string;
  defaultWeight: number;
  lineHeightMultiplier: number;
  license: "OFL-1.1";
}

export const WALL_TEXT_FONTS: readonly WallTextFontSpec[] = [
  {
    id: "playfair",
    displayName: { en: "Playfair Serif (Elegant)", ar: "بلاي فير (أنيق)" },
    category: "elegant",
    scripts: ["en"],
    familyName: "Playfair Display",
    fallbackStack: '"Amiri", Georgia, "Times New Roman", serif',
    googleFontsSpec: "Playfair+Display:ital,wght@0,600;0,700;1,600",
    defaultWeight: 700,
    lineHeightMultiplier: 1.24,
    license: "OFL-1.1",
  },
  {
    id: "caveat",
    displayName: { en: "Caveat (Handwritten)", ar: "كافيات (خط يدوي)" },
    category: "handwritten",
    scripts: ["en"],
    familyName: "Caveat",
    fallbackStack: '"Aref Ruqaa", "Segoe Script", cursive',
    googleFontsSpec: "Caveat:wght@600;700",
    defaultWeight: 700,
    lineHeightMultiplier: 1.22,
    license: "OFL-1.1",
  },
  {
    id: "nunito",
    displayName: { en: "Nunito (Warm Rounded)", ar: "نونيتو (ناعم وعصري)" },
    category: "traditional",
    scripts: ["en"],
    familyName: "Nunito",
    fallbackStack: '"Cairo", system-ui, -apple-system, sans-serif',
    googleFontsSpec: "Nunito:wght@600;700;800",
    defaultWeight: 800,
    lineHeightMultiplier: 1.28,
    license: "OFL-1.1",
  },
  {
    id: "jakarta",
    displayName: { en: "Plus Jakarta (Modern)", ar: "جاكارتا (حديث)" },
    category: "modern",
    scripts: ["en"],
    familyName: "Plus Jakarta Sans",
    fallbackStack: '"Cairo", system-ui, -apple-system, sans-serif',
    googleFontsSpec: "Plus+Jakarta+Sans:wght@600;700;800",
    defaultWeight: 700,
    lineHeightMultiplier: 1.26,
    license: "OFL-1.1",
  },
  {
    id: "cairo",
    displayName: { en: "Cairo (Arabic Clean)", ar: "القاهرة (عربي واضح)" },
    category: "arabic-readable",
    scripts: ["ar", "en"],
    familyName: "Cairo",
    fallbackStack: '"Amiri", "Segoe UI", Tahoma, sans-serif',
    googleFontsSpec: "Cairo:wght@600;700;800",
    defaultWeight: 700,
    lineHeightMultiplier: 1.38,
    license: "OFL-1.1",
  },
  {
    id: "amiri",
    displayName: { en: "Amiri (Arabic Classical)", ar: "أميري (نسخ كلاسيكي)" },
    category: "arabic-calligraphy",
    scripts: ["ar", "en"],
    familyName: "Amiri",
    fallbackStack: '"Cairo", "Traditional Arabic", Georgia, serif',
    googleFontsSpec: "Amiri:ital,wght@0,700;1,700",
    defaultWeight: 700,
    lineHeightMultiplier: 1.46,
    license: "OFL-1.1",
  },
  {
    id: "aref-ruqaa",
    displayName: { en: "Aref Ruqaa (Arabic Calligraphy)", ar: "عارف رقعة (خط رقعة)" },
    category: "arabic-calligraphy",
    scripts: ["ar", "en"],
    familyName: "Aref Ruqaa",
    fallbackStack: '"Amiri", "Cairo", serif',
    googleFontsSpec: "Aref+Ruqaa:wght@400;700",
    defaultWeight: 700,
    lineHeightMultiplier: 1.5,
    license: "OFL-1.1",
  },
  {
    id: "marhey",
    displayName: { en: "Marhey (Arabic Handwritten)", ar: "مرحي (خط يدوي عربي)" },
    category: "arabic-handwritten",
    scripts: ["ar", "en"],
    familyName: "Marhey",
    fallbackStack: '"Cairo", "Amiri", cursive',
    googleFontsSpec: "Marhey:wght@500;700",
    defaultWeight: 700,
    lineHeightMultiplier: 1.42,
    license: "OFL-1.1",
  },
];

export interface WallTextStyleMaterialSpec {
  roughness: number;
  metalness: number;
  emissiveIntensity: number;
  emissiveColor?: string;
  transparentSurface: boolean;
  /** Physical slab thickness in meters (0 = flat mounted plaque/canvas). */
  backingDepth: number;
  backingColor?: string;
  backingBorderColor?: string;
}

export interface WallTextStyleSpec {
  id: WallTextStyleId;
  displayName: { en: string; ar: string };
  description: { en: string; ar: string };
  defaultFontEn: WallTextFontId;
  defaultFontAr: WallTextFontId;
  recommendedFonts: readonly WallTextFontId[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  surfaceBg: string | null;
  decoration: WallTextDecorationKind;
  defaultAnimation: WallTextAnimation;
  defaultScale: number;
  material: WallTextStyleMaterialSpec;
  previewBadge: string;
  previewGradient: string;
  previewTextColor: string;
}

export const WALL_TEXT_STYLES: readonly WallTextStyleSpec[] = [
  {
    id: "golden-engraved",
    displayName: { en: "Golden Engraved", ar: "ذهبي محفور" },
    description: {
      en: "Warm embossed gold lettering with luxurious metallic sheen",
      ar: "حروف ذهبية بارزة بلمعة فاخرة وإطار كلاسيكي",
    },
    defaultFontEn: "playfair",
    defaultFontAr: "amiri",
    recommendedFonts: ["playfair", "amiri", "aref-ruqaa", "cairo"],
    primaryColor: "#D4A338",
    secondaryColor: "#FFF2B2",
    accentColor: "#9A6B16",
    surfaceBg: "#2C2119",
    decoration: "gold-filigree",
    defaultAnimation: "sparkle",
    defaultScale: 1,
    material: {
      roughness: 0.28,
      metalness: 0.62,
      emissiveIntensity: 0.14,
      emissiveColor: "#A67C22",
      transparentSurface: false,
      backingDepth: 0.026,
      backingColor: "#2C2119",
      backingBorderColor: "#D4A338",
    },
    previewBadge: "✨",
    previewGradient: "linear-gradient(135deg, #2c2119 0%, #4b3823 55%, #2a1e15 100%)",
    previewTextColor: "#F6D77B",
  },
  {
    id: "neon",
    displayName: { en: "Neon Glow", ar: "نيون متوهج" },
    description: {
      en: "Luminous modern neon tubes with a dreamy atmospheric aura",
      ar: "حروف نيون مضيئة بهالة ناعمة وأجواء عصرية",
    },
    defaultFontEn: "jakarta",
    defaultFontAr: "cairo",
    recommendedFonts: ["jakarta", "nunito", "cairo", "marhey"],
    primaryColor: "#FF5DA2",
    secondaryColor: "#7CE8FF",
    accentColor: "#FF99C8",
    surfaceBg: "#151226",
    decoration: "neon-halo",
    defaultAnimation: "glow",
    defaultScale: 1.05,
    material: {
      roughness: 0.22,
      metalness: 0.1,
      emissiveIntensity: 0.85,
      emissiveColor: "#FF5DA2",
      transparentSurface: false,
      backingDepth: 0.022,
      backingColor: "#141024",
      backingBorderColor: "#FF5DA2",
    },
    previewBadge: "💡",
    previewGradient: "linear-gradient(135deg, #131026 0%, #24163b 60%, #17142d 100%)",
    previewTextColor: "#FF85BC",
  },
  {
    id: "chalkboard",
    displayName: { en: "Chalkboard", ar: "سبورة طباشير" },
    description: {
      en: "Cozy cafe slate board with hand-drawn chalk strokes and doodles",
      ar: "لوح طباشير دافئ بخط يدوي ورسومات ناعمة",
    },
    defaultFontEn: "caveat",
    defaultFontAr: "marhey",
    recommendedFonts: ["caveat", "marhey", "nunito", "cairo"],
    primaryColor: "#F8F6EE",
    secondaryColor: "#FBD38D",
    accentColor: "#A7F3D0",
    surfaceBg: "#25302B",
    decoration: "chalk-frame",
    defaultAnimation: "none",
    defaultScale: 1,
    material: {
      roughness: 0.94,
      metalness: 0.0,
      emissiveIntensity: 0.04,
      transparentSurface: false,
      backingDepth: 0.032,
      backingColor: "#25302B",
      backingBorderColor: "#8C6239",
    },
    previewBadge: "🖍️",
    previewGradient: "linear-gradient(135deg, #222d28 0%, #2e3d36 100%)",
    previewTextColor: "#F8F6EE",
  },
  {
    id: "handwritten-ink",
    displayName: { en: "Handwritten Ink", ar: "حبر خط اليد" },
    description: {
      en: "Intimate handwritten ink on warm cream stationery with a wax seal",
      ar: "رسالة مكتوبة بالحبر على ورق دافئ مع ختم شمعي رقيق",
    },
    defaultFontEn: "caveat",
    defaultFontAr: "aref-ruqaa",
    recommendedFonts: ["caveat", "aref-ruqaa", "amiri", "marhey"],
    primaryColor: "#3D2632",
    secondaryColor: "#C85A77",
    accentColor: "#D99B78",
    surfaceBg: "#FFF8EE",
    decoration: "parchment-seal",
    defaultAnimation: "none",
    defaultScale: 1,
    material: {
      roughness: 0.86,
      metalness: 0.02,
      emissiveIntensity: 0.05,
      transparentSurface: false,
      backingDepth: 0.014,
      backingColor: "#FFF6E9",
      backingBorderColor: "#DEC7AE",
    },
    previewBadge: "✒️",
    previewGradient: "linear-gradient(135deg, #fffaf2 0%, #f9ebd8 100%)",
    previewTextColor: "#3D2632",
  },
  {
    id: "calligraphy",
    displayName: { en: "Calligraphy", ar: "خط عربي وفن الخط" },
    description: {
      en: "Ornate classical calligraphy framed by delicate geometric flourishes",
      ar: "خط فني أصيل محاط بزخارف راقية تناسب العربية والإنجليزية",
    },
    defaultFontEn: "playfair",
    defaultFontAr: "aref-ruqaa",
    recommendedFonts: ["aref-ruqaa", "amiri", "playfair", "cairo"],
    primaryColor: "#6B2742",
    secondaryColor: "#C7923E",
    accentColor: "#E8A2B8",
    surfaceBg: "#FFF9F4",
    decoration: "arabesque-flourish",
    defaultAnimation: "none",
    defaultScale: 1.05,
    material: {
      roughness: 0.72,
      metalness: 0.14,
      emissiveIntensity: 0.06,
      transparentSurface: false,
      backingDepth: 0.018,
      backingColor: "#FFF8F2",
      backingBorderColor: "#C7923E",
    },
    previewBadge: "🖋️",
    previewGradient: "linear-gradient(135deg, #fff9f4 0%, #f9e6ec 100%)",
    previewTextColor: "#6B2742",
  },
  {
    id: "animated-brush",
    displayName: { en: "Animated Brush", ar: "فرشاة متحركة" },
    description: {
      en: "Expressive painted ink strokes that gently reveal your message",
      ar: "ضربات فرشاة فنية تكشف رسالتك تدريجياً بنعومة",
    },
    defaultFontEn: "caveat",
    defaultFontAr: "marhey",
    recommendedFonts: ["caveat", "marhey", "aref-ruqaa", "playfair"],
    primaryColor: "#9E2A52",
    secondaryColor: "#F29BB2",
    accentColor: "#E86A8A",
    surfaceBg: "#FFFDF9",
    decoration: "brush-stroke",
    defaultAnimation: "writeOn",
    defaultScale: 1.05,
    material: {
      roughness: 0.78,
      metalness: 0.04,
      emissiveIntensity: 0.06,
      transparentSurface: false,
      backingDepth: 0.012,
      backingColor: "#FFFDF9",
      backingBorderColor: "#F2C6D4",
    },
    previewBadge: "🎨",
    previewGradient: "linear-gradient(135deg, #fffdf9 0%, #ffe6ee 100%)",
    previewTextColor: "#9E2A52",
  },
  {
    id: "flower-wreath",
    displayName: { en: "Flower Wreath", ar: "إكليل الزهور" },
    description: {
      en: "Romantic botanical blossoms and leaves embracing your words",
      ar: "باقة زهور وأوراق رومانسية تحيط بكلماتك",
    },
    defaultFontEn: "playfair",
    defaultFontAr: "amiri",
    recommendedFonts: ["playfair", "amiri", "caveat", "aref-ruqaa"],
    primaryColor: "#5C2C42",
    secondaryColor: "#E86A8A",
    accentColor: "#6DA67B",
    surfaceBg: "#FFF9FB",
    decoration: "flower-wreath",
    defaultAnimation: "float",
    defaultScale: 1,
    material: {
      roughness: 0.8,
      metalness: 0.02,
      emissiveIntensity: 0.06,
      transparentSurface: false,
      backingDepth: 0.016,
      backingColor: "#FFF8FA",
      backingBorderColor: "#E89BB1",
    },
    previewBadge: "🌸",
    previewGradient: "linear-gradient(135deg, #fff8fb 0%, #fce1eb 60%, #e5f3e8 100%)",
    previewTextColor: "#5C2C42",
  },
  {
    id: "string-lights",
    displayName: { en: "String Lights", ar: "أضواء خيطية دافئة" },
    description: {
      en: "Twinkling warm fairy lights draped softly over an evening backdrop",
      ar: "مصابيح صغيرة دافئة تتلألأ بنعومة فوق خلفية مسائية",
    },
    defaultFontEn: "nunito",
    defaultFontAr: "cairo",
    recommendedFonts: ["nunito", "caveat", "cairo", "amiri"],
    primaryColor: "#FFF5DC",
    secondaryColor: "#FFD166",
    accentColor: "#FFB347",
    surfaceBg: "#251E35",
    decoration: "string-lights",
    defaultAnimation: "glow",
    defaultScale: 1,
    material: {
      roughness: 0.65,
      metalness: 0.08,
      emissiveIntensity: 0.34,
      emissiveColor: "#FFD166",
      transparentSurface: false,
      backingDepth: 0.02,
      backingColor: "#251E35",
      backingBorderColor: "#8C6D46",
    },
    previewBadge: "✨",
    previewGradient: "linear-gradient(135deg, #211a30 0%, #3a2a4d 100%)",
    previewTextColor: "#FFE6A7",
  },
  {
    id: "balloons",
    displayName: { en: "Festive Balloons", ar: "بالونات احتفالية" },
    description: {
      en: "Cheerful glossy balloons framing birthday and celebration wishes",
      ar: "بالونات مبهجة تحيط برسائل أعياد الميلاد والاحتفالات",
    },
    defaultFontEn: "nunito",
    defaultFontAr: "marhey",
    recommendedFonts: ["nunito", "marhey", "jakarta", "cairo"],
    primaryColor: "#C83E6B",
    secondaryColor: "#FF8FAB",
    accentColor: "#FFD166",
    surfaceBg: "#FFF8F2",
    decoration: "balloons",
    defaultAnimation: "float",
    defaultScale: 1,
    material: {
      roughness: 0.58,
      metalness: 0.06,
      emissiveIntensity: 0.08,
      transparentSurface: false,
      backingDepth: 0.016,
      backingColor: "#FFF7F0",
      backingBorderColor: "#F4A6B7",
    },
    previewBadge: "🎈",
    previewGradient: "linear-gradient(135deg, #fff6f0 0%, #ffe0ec 55%, #fff3c4 100%)",
    previewTextColor: "#B83260",
  },
  {
    id: "carved-stone",
    displayName: { en: "Carved Stone", ar: "حجر منحوت" },
    description: {
      en: "Timeless chiseled relief lettering set into textured gallery marble",
      ar: "حروف منحوتة بعمق وظل داخل لوح حجري كلاسيكي",
    },
    defaultFontEn: "playfair",
    defaultFontAr: "amiri",
    recommendedFonts: ["playfair", "amiri", "jakarta", "cairo"],
    primaryColor: "#46423D",
    secondaryColor: "#EFEBE3",
    accentColor: "#8F877D",
    surfaceBg: "#D8D2C7",
    decoration: "carved-slab",
    defaultAnimation: "none",
    defaultScale: 1,
    material: {
      roughness: 0.92,
      metalness: 0.03,
      emissiveIntensity: 0.02,
      transparentSurface: false,
      backingDepth: 0.04,
      backingColor: "#CFC8BC",
      backingBorderColor: "#ABA294",
    },
    previewBadge: "🏛️",
    previewGradient: "linear-gradient(135deg, #e0dad0 0%, #c6bfb3 100%)",
    previewTextColor: "#46423D",
  },
  {
    id: "confetti",
    displayName: { en: "Confetti Party", ar: "قصاصات احتفال" },
    description: {
      en: "Joyful celebration banner sprinkled with sparkling colorful confetti",
      ar: "لافتة مبهجة مزينة بقصاصات احتفالية ملونة ومتلألئة",
    },
    defaultFontEn: "jakarta",
    defaultFontAr: "marhey",
    recommendedFonts: ["jakarta", "nunito", "marhey", "cairo"],
    primaryColor: "#6B2D8C",
    secondaryColor: "#FF6B9D",
    accentColor: "#38BDF8",
    surfaceBg: "#FFFDF7",
    decoration: "confetti",
    defaultAnimation: "sparkle",
    defaultScale: 1.05,
    material: {
      roughness: 0.62,
      metalness: 0.1,
      emissiveIntensity: 0.1,
      transparentSurface: false,
      backingDepth: 0.016,
      backingColor: "#FFFDF7",
      backingBorderColor: "#F3B6C8",
    },
    previewBadge: "🎉",
    previewGradient: "linear-gradient(135deg, #fffdf5 0%, #fde6f2 50%, #e0f2fe 100%)",
    previewTextColor: "#6B2D8C",
  },
];

export interface OccasionTemplateSpec {
  id: OccasionTemplateId;
  museumOccasion: Occasion;
  displayName: { en: string; ar: string };
  mood: { en: string; ar: string };
  emoji: string;
  recommendedStyleId: WallTextStyleId;
  recommendedFinalStyleId: WallTextStyleId;
  recommendedFontEn: WallTextFontId;
  recommendedFontAr: WallTextFontId;
  primaryColor: string;
  secondaryColor: string;
  suggestedAnimation: WallTextAnimation;
  suggestedDecoration: WallTextDecorationKind;
  exampleWelcome: { en: string; ar: string };
  exampleFinal: { en: string; ar: string };
  exampleGuestbookTitle: { en: string; ar: string };
}

export const OCCASION_TEMPLATES: readonly OccasionTemplateSpec[] = [
  {
    id: "birthday",
    museumOccasion: "birthday",
    displayName: { en: "Birthday", ar: "عيد ميلاد" },
    mood: { en: "Joyful & festive", ar: "مبهج واحتفالي" },
    emoji: "🎂",
    recommendedStyleId: "balloons",
    recommendedFinalStyleId: "confetti",
    recommendedFontEn: "nunito",
    recommendedFontAr: "marhey",
    primaryColor: "#C83E6B",
    secondaryColor: "#FFD166",
    suggestedAnimation: "float",
    suggestedDecoration: "balloons",
    exampleWelcome: {
      en: "Happy Birthday! Every room here celebrates you 🎂❤️",
      ar: "عيد ميلاد سعيد! كل زاوية هنا تحتفل بك 🎂❤️",
    },
    exampleFinal: {
      en: "Here is to another bright year of laughter and memories together 🎉",
      ar: "أتمنى لك عاماً جديداً مليئاً بالفرح والذكريات الجميلة معاً 🎉",
    },
    exampleGuestbookTitle: {
      en: "Birthday Wishes Wall ✨",
      ar: "جدار أمنيات عيد الميلاد ✨",
    },
  },
  {
    id: "valentine",
    museumOccasion: "valentine",
    displayName: { en: "Valentine", ar: "عيد الحب" },
    mood: { en: "Romantic & soft", ar: "رومانسي ودافئ" },
    emoji: "💘",
    recommendedStyleId: "flower-wreath",
    recommendedFinalStyleId: "handwritten-ink",
    recommendedFontEn: "playfair",
    recommendedFontAr: "aref-ruqaa",
    primaryColor: "#8E244B",
    secondaryColor: "#E86A8A",
    suggestedAnimation: "float",
    suggestedDecoration: "flower-wreath",
    exampleWelcome: {
      en: "Welcome to our little museum of love ❤️",
      ar: "أهلاً وسهلاً بك في متحفنا الصغير للحب ❤️",
    },
    exampleFinal: {
      en: "I love you forever — every memory here belongs to us ❤️",
      ar: "أحبك إلى الأبد — كل ذكرى هنا لها حكاية جميلة ❤️",
    },
    exampleGuestbookTitle: {
      en: "Leave a Love Note 💌",
      ar: "اترك رسالة حب هنا 💌",
    },
  },
  {
    id: "christmas",
    museumOccasion: "christmas",
    displayName: { en: "Christmas", ar: "الكريسماس" },
    mood: { en: "Cozy & glowing", ar: "دافئ ومتلألئ" },
    emoji: "🎄",
    recommendedStyleId: "string-lights",
    recommendedFinalStyleId: "golden-engraved",
    recommendedFontEn: "playfair",
    recommendedFontAr: "amiri",
    primaryColor: "#FFF5DC",
    secondaryColor: "#FFD166",
    suggestedAnimation: "glow",
    suggestedDecoration: "string-lights",
    exampleWelcome: {
      en: "Merry Christmas! Step inside our warm winter memories 🎄✨",
      ar: "كريسماس سعيد! أهلاً بك بين ذكرياتنا الدافئة 🎄✨",
    },
    exampleFinal: {
      en: "My favorite gift this year and every year is you 🎁❤️",
      ar: "أجمل هدية في هذا العام وكل عام هي وجودك معي 🎁❤️",
    },
    exampleGuestbookTitle: {
      en: "Winter Notes & Wishes ❄️",
      ar: "رسائل وأمنيات الشتاء ❄️",
    },
  },
  {
    id: "newyear",
    museumOccasion: "newyear",
    displayName: { en: "New Year", ar: "رأس السنة" },
    mood: { en: "Sparkling & hopeful", ar: "متألق ومليء بالأمل" },
    emoji: "🎆",
    recommendedStyleId: "confetti",
    recommendedFinalStyleId: "neon",
    recommendedFontEn: "jakarta",
    recommendedFontAr: "cairo",
    primaryColor: "#6B2D8C",
    secondaryColor: "#FFD166",
    suggestedAnimation: "sparkle",
    suggestedDecoration: "confetti",
    exampleWelcome: {
      en: "Happy New Year! Let's walk through our favorite moments ✨",
      ar: "عام جديد سعيد! لنمشِ معاً بين أجمل لحظاتنا ✨",
    },
    exampleFinal: {
      en: "Ready for a brand-new chapter of adventures together 🎆",
      ar: "مستعدون لفصل جديد مليء بالمغامرات الجميلة معاً 🎆",
    },
    exampleGuestbookTitle: {
      en: "New Year Promises 🌟",
      ar: "أمنيات العام الجديد 🌟",
    },
  },
  {
    id: "anniversary",
    museumOccasion: "anniversary",
    displayName: { en: "Anniversary", ar: "ذكرى سنوية" },
    mood: { en: "Timeless & golden", ar: "خالدة وذهبية" },
    emoji: "💍",
    recommendedStyleId: "golden-engraved",
    recommendedFinalStyleId: "animated-brush",
    recommendedFontEn: "playfair",
    recommendedFontAr: "amiri",
    primaryColor: "#D4A338",
    secondaryColor: "#FFF2B2",
    suggestedAnimation: "sparkle",
    suggestedDecoration: "gold-filigree",
    exampleWelcome: {
      en: "Happy Anniversary! Every frame holds a piece of our story ✨",
      ar: "ذكرى سنوية سعيدة! كل صورة هنا تحفظ جزءاً من حكايتنا ✨",
    },
    exampleFinal: {
      en: "Thank you for every laugh, every journey, and every quiet moment ❤️",
      ar: "شكراً على كل ضحكة وكل رحلة وكل لحظة جميلة جمعتنا ❤️",
    },
    exampleGuestbookTitle: {
      en: "Our Memory Book 📖",
      ar: "دفتر ذكرياتنا 📖",
    },
  },
  {
    id: "missYou",
    museumOccasion: "missYou",
    displayName: { en: "I Miss You", ar: "أشتاق إليك" },
    mood: { en: "Tender & close", ar: "حنين وقرب" },
    emoji: "🌙",
    recommendedStyleId: "handwritten-ink",
    recommendedFinalStyleId: "string-lights",
    recommendedFontEn: "caveat",
    recommendedFontAr: "aref-ruqaa",
    primaryColor: "#3D2632",
    secondaryColor: "#C85A77",
    suggestedAnimation: "writeOn",
    suggestedDecoration: "parchment-seal",
    exampleWelcome: {
      en: "Miles apart, yet right here together in our museum 🌙❤️",
      ar: "مهما باعدت بيننا المسافات، نلتقي هنا في متحفنا 🌙❤️",
    },
    exampleFinal: {
      en: "Counting the days until I can hold your hand again 💌",
      ar: "أعدّ الأيام حتى ألتقي بك من جديد 💌",
    },
    exampleGuestbookTitle: {
      en: "Notes Across the Miles ✉️",
      ar: "رسائل عبر المسافات ✉️",
    },
  },
  {
    id: "eid",
    museumOccasion: "eid",
    displayName: { en: "Eid", ar: "عيد مبارك" },
    mood: { en: "Warm & celebratory", ar: "مبارك ودافئ" },
    emoji: "🌙",
    recommendedStyleId: "calligraphy",
    recommendedFinalStyleId: "golden-engraved",
    recommendedFontEn: "playfair",
    recommendedFontAr: "aref-ruqaa",
    primaryColor: "#6B2742",
    secondaryColor: "#C7923E",
    suggestedAnimation: "sparkle",
    suggestedDecoration: "arabesque-flourish",
    exampleWelcome: {
      en: "Eid Mubarak! Wishing you joy, peace, and warm memories 🌙✨",
      ar: "عيد مبارك! أهلاً وسهلاً بكم في متحفنا المليء بالفرح 🌙✨",
    },
    exampleFinal: {
      en: "May every Eid bring us closer and fill our days with light ✨",
      ar: "كل عام وأنت بخير، وعساكم من عواده دائماً بالحب والنور ✨",
    },
    exampleGuestbookTitle: {
      en: "Eid Greetings Wall 🌙",
      ar: "جدار معايدات العيد 🌙",
    },
  },
  {
    id: "graduation",
    museumOccasion: "graduation",
    displayName: { en: "Graduation", ar: "التخرج" },
    mood: { en: "Proud & bright", ar: "فخور ومشرق" },
    emoji: "🎓",
    recommendedStyleId: "carved-stone",
    recommendedFinalStyleId: "confetti",
    recommendedFontEn: "playfair",
    recommendedFontAr: "cairo",
    primaryColor: "#46423D",
    secondaryColor: "#D4A338",
    suggestedAnimation: "sparkle",
    suggestedDecoration: "carved-slab",
    exampleWelcome: {
      en: "Congratulations Graduate! So proud of how far you've come 🎓✨",
      ar: "مبارك التخرج! فخورون جداً بكل ما حققته 🎓✨",
    },
    exampleFinal: {
      en: "The future is yours — keep shining brightly 🌟",
      ar: "المستقبل أمامك مشرق — واصل التألق دائماً 🌟",
    },
    exampleGuestbookTitle: {
      en: "Proud Wishes Wall 🎓",
      ar: "جدار التهاني والفخر 🎓",
    },
  },
  {
    id: "custom",
    museumOccasion: "custom",
    displayName: { en: "Custom Story", ar: "قصة خاصة" },
    mood: { en: "Your own style", ar: "أسلوبك الخاص" },
    emoji: "✨",
    recommendedStyleId: "chalkboard",
    recommendedFinalStyleId: "flower-wreath",
    recommendedFontEn: "nunito",
    recommendedFontAr: "cairo",
    primaryColor: "#F8F6EE",
    secondaryColor: "#FBD38D",
    suggestedAnimation: "none",
    suggestedDecoration: "chalk-frame",
    exampleWelcome: {
      en: "Welcome to Our Museum — every wall tells a memory ❤️",
      ar: "أهلاً وسهلاً بكم في متحفنا — كل جدار يحكي ذكرى ❤️",
    },
    exampleFinal: {
      en: "Thank you for walking through these memories with me ❤️",
      ar: "شكراً لمشاركتك هذه الذكريات الجميلة معي ❤️",
    },
    exampleGuestbookTitle: {
      en: "Guestbook Wall ✍️",
      ar: "جدار دفتر الزوار ✍️",
    },
  },
];

const STYLE_MAP = new Map<string, WallTextStyleSpec>(
  WALL_TEXT_STYLES.map((s) => [s.id, s]),
);
const FONT_MAP = new Map<string, WallTextFontSpec>(
  WALL_TEXT_FONTS.map((f) => [f.id, f]),
);
const OCCASION_MAP = new Map<string, OccasionTemplateSpec>(
  OCCASION_TEMPLATES.map((o) => [o.id, o]),
);

export function getWallTextStyle(styleId: string | undefined): WallTextStyleSpec {
  if (styleId) {
    const exact = STYLE_MAP.get(styleId);
    if (exact) return exact;
    // Map legacy example IDs gracefully so older museums never break
    if (styleId === "golden_engraved" || styleId === "gold_foil") {
      return STYLE_MAP.get("golden-engraved")!;
    }
    if (styleId === "handwritten_ink") return STYLE_MAP.get("handwritten-ink")!;
    if (styleId === "animated_brush") return STYLE_MAP.get("animated-brush")!;
    if (styleId === "flower_wreath") return STYLE_MAP.get("flower-wreath")!;
    if (styleId === "string_lights") return STYLE_MAP.get("string-lights")!;
    if (styleId === "carved_stone") return STYLE_MAP.get("carved-stone")!;
  }
  return WALL_TEXT_STYLES[0]!;
}

export function isKnownWallTextStyleId(styleId: string): styleId is WallTextStyleId {
  return STYLE_MAP.has(styleId);
}

export function getWallTextFont(
  fontId: string | undefined,
  fallbackDirection: "ltr" | "rtl" = "ltr",
): WallTextFontSpec {
  if (fontId) {
    const exact = FONT_MAP.get(fontId);
    if (exact) return exact;
  }
  return fallbackDirection === "rtl" ? FONT_MAP.get("cairo")! : FONT_MAP.get("playfair")!;
}

export function isKnownWallTextFontId(fontId: string): fontId is WallTextFontId {
  return FONT_MAP.has(fontId);
}

export function getOccasionTemplate(id: string | undefined): OccasionTemplateSpec {
  if (id) {
    const exact = OCCASION_MAP.get(id);
    if (exact) return exact;
  }
  return OCCASION_MAP.get("custom")!;
}

/**
 * Detects whether a text string is predominantly RTL (Arabic, Syriac, Thaana, Hebrew).
 * Checks the first strong directional letter (standard Unicode UAX #9 P2/P3 first-strong rule).
 */
export function detectTextDirection(text: string): "ltr" | "rtl" {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    // Arabic (0600-06FF), Arabic Supplement (0750-077F), Arabic Extended-A (08A0-08FF),
    // Arabic Presentation Forms A/B (FB50-FDFF, FE70-FEFF), Hebrew (0590-05FF)
    if (
      (code >= 0x0590 && code <= 0x06ff) ||
      (code >= 0x0750 && code <= 0x077f) ||
      (code >= 0x08a0 && code <= 0x08ff) ||
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      return "rtl";
    }
    // Strong LTR Latin/Greek/Cyrillic letters
    if (
      (code >= 0x0041 && code <= 0x005a) ||
      (code >= 0x0061 && code <= 0x007a) ||
      (code >= 0x00c0 && code <= 0x024f) ||
      (code >= 0x0370 && code <= 0x052f)
    ) {
      return "ltr";
    }
  }
  return "ltr";
}

export function containsArabicCharacters(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x0600 && code <= 0x06ff) ||
      (code >= 0x0750 && code <= 0x077f) ||
      (code >= 0x08a0 && code <= 0x08ff) ||
      (code >= 0xfb50 && code <= 0xfdff) ||
      (code >= 0xfe70 && code <= 0xfeff)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves a bilingual `LocalizedText` for display in `locale` without ever returning
 * empty text when the other translation exists, and computes effective direction.
 */
export function resolveWallTextContent(
  localized: LocalizedText,
  locale: Locale,
  directionPref: WallTextDirection = "auto",
): { text: string; languageUsed: Locale; direction: "ltr" | "rtl" } {
  const preferred = (locale === "ar" ? localized.ar : localized.en)?.trim() ?? "";
  const fallback = (locale === "ar" ? localized.en : localized.ar)?.trim() ?? "";
  const text = preferred || fallback;
  const languageUsed: Locale = preferred ? locale : locale === "ar" ? "en" : "ar";

  let direction: "ltr" | "rtl";
  if (directionPref === "rtl" || directionPref === "ltr") {
    direction = directionPref;
  } else {
    direction = text ? detectTextDirection(text) : languageUsed === "ar" ? "rtl" : "ltr";
  }

  return { text, languageUsed, direction };
}

/**
 * Removes forbidden C0/DEL control characters while preserving newlines, spaces,
 * Arabic diacritics, punctuation, and emoji.
 */
export function sanitizeWallOrGuestbookText(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      out += input[i]!;
    }
  }
  return out.replace(/\r\n/g, "\n").trim();
}

export const GUESTBOOK_MAX_ENTRIES = 1000;
export const GUESTBOOK_MAX_TEXT_LENGTH = 500;

export const GuestbookSubmitBodySchema = z
  .object({
    slotId: IdSchema,
    text: z.string().min(1).max(GUESTBOOK_MAX_TEXT_LENGTH * 2),
    color: ColorSchema.optional(),
    clientRequestId: z.string().min(4).max(80).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .strict();

export const GuestShareGuestbookSubmitSchema = z
  .object({
    shareToken: z.string().min(16).max(160),
    passcode: z.string().max(64).optional(),
    slotId: IdSchema,
    text: z.string().min(1).max(GUESTBOOK_MAX_TEXT_LENGTH * 2),
    color: ColorSchema.optional(),
    clientRequestId: z.string().min(4).max(80).regex(/^[A-Za-z0-9_-]+$/).optional(),
  })
  .strict();

export const GuestShareGuestbookListSchema = z
  .object({
    shareToken: z.string().min(16).max(160),
    passcode: z.string().max(64).optional(),
  })
  .strict();

export const OwnerMuseumSettingsPatchSchema = z
  .object({
    allowGuestbook: z.boolean(),
  })
  .strict();
