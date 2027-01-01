import type { Locale } from "@our-museum/shared";

/**
 * Exact Section 10 & verified iOS Safari copy embedded in the tiny welcome/loading layer
 * so it paints immediately (< 1 s) without waiting for the full locale JSON chunk or Three.js.
 * Kept 1:1 aligned with packages/ui/src/i18n/{en,ar}.json.
 */
export interface WelcomeCopy {
  appName: string;
  langSwitch: string;
  rotateTitle: string;
  rotateHint: string;
  rotateForMe: string;
  continueUpright: string;
  fullscreenTitle: string;
  enterFullscreen: string;
  exitFullscreen: string;
  notNow: string;
  iphoneTitle: string;
  iphoneStep1: string;
  iphoneStep2: string;
  continueLabel: string;
  fullscreenUnavailable: string;
  loadingOpening: string;
  loadingHanging: string;
  loadingAlmostReady: string;
  loadingTakingLonger: string;
  loadingFailed: string;
  loadingTryAgain: string;
}

const COPY: Readonly<Record<Locale, WelcomeCopy>> = {
  en: {
    appName: "Our Museum",
    langSwitch: "العربية",
    rotateTitle: "Turn your phone sideways",
    rotateHint: "If it doesn’t turn, switch off rotation lock.",
    rotateForMe: "Rotate for me",
    continueUpright: "Continue upright",
    fullscreenTitle: "Best in full screen",
    enterFullscreen: "Enter full screen",
    exitFullscreen: "Exit full screen",
    notNow: "Not now",
    iphoneTitle: "Get more screen space",
    iphoneStep1: "Tap the Page Menu button in the search field.",
    iphoneStep2: "Tap Hide Toolbar.",
    continueLabel: "Continue",
    fullscreenUnavailable: "Full screen isn’t available in this browser.",
    loadingOpening: "Opening the museum…",
    loadingHanging: "Hanging the artwork…",
    loadingAlmostReady: "Almost ready…",
    loadingTakingLonger: "This is taking longer than usual.",
    loadingFailed: "The museum couldn’t load.",
    loadingTryAgain: "Try again",
  },
  ar: {
    appName: "متحفنا",
    langSwitch: "EN",
    rotateTitle: "أدر هاتفك إلى الوضع الأفقي",
    rotateHint: "إذا لم تدر الشاشة، أوقف قفل التدوير.",
    rotateForMe: "أدر الشاشة لي",
    continueUpright: "المتابعة بالوضع الرأسي",
    fullscreenTitle: "أفضل تجربة بملء الشاشة",
    enterFullscreen: "ملء الشاشة",
    exitFullscreen: "الخروج من ملء الشاشة",
    notNow: "ليس الآن",
    iphoneTitle: "مساحة أكبر على الشاشة",
    iphoneStep1: "اضغط على زر قائمة الصفحة في حقل البحث.",
    iphoneStep2: "اضغط على إخفاء شريط الأدوات.",
    continueLabel: "متابعة",
    fullscreenUnavailable: "ملء الشاشة غير متاح في هذا المتصفح.",
    loadingOpening: "جارٍ فتح المتحف…",
    loadingHanging: "جارٍ تعليق الأعمال…",
    loadingAlmostReady: "أوشكنا على الانتهاء…",
    loadingTakingLonger: "يستغرق الأمر وقتًا أطول من المعتاد.",
    loadingFailed: "تعذّر تحميل المتحف.",
    loadingTryAgain: "إعادة المحاولة",
  },
};

export function getWelcomeCopy(locale: Locale): WelcomeCopy {
  return COPY[locale] ?? COPY.en;
}
