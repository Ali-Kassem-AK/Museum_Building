import type { Locale } from "@our-museum/shared";
import en from "./en.json" with { type: "json" };
import ar from "./ar.json" with { type: "json" };

export type MessageKey = keyof typeof en;
export type Direction = "ltr" | "rtl";

const dictionaries: Record<Locale, Record<MessageKey, string>> = {
  en,
  ar,
};

export function getDirection(locale: Locale): Direction {
  return locale === "ar" ? "rtl" : "ltr";
}

export function t(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const dict = dictionaries[locale] ?? dictionaries.en;
  let value = dict[key] ?? dictionaries.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      value = value.replaceAll(`{{${k}}}`, String(v));
    }
  }
  return value;
}

export function applyLocaleToDocument(locale: Locale): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
  document.documentElement.dir = getDirection(locale);
}

export { en, ar };
