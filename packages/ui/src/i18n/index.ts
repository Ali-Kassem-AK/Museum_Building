import type { Locale } from "@our-museum/shared";
import type enDict from "./en.json";

export type MessageKey = keyof typeof enDict;
export type MessageDict = Partial<Record<MessageKey, string>>;
export type Direction = "ltr" | "rtl";

const registry: Record<Locale, MessageDict | null> = {
  en: null,
  ar: null,
};

const inFlight: Partial<Record<Locale, Promise<MessageDict>>> = {};

export function getDirection(locale: Locale): Direction {
  return locale === "ar" ? "rtl" : "ltr";
}

export function registerLocaleMessages(locale: Locale, dict: MessageDict): void {
  registry[locale] = dict;
}

export function isLocaleLoaded(locale: Locale): boolean {
  return registry[locale] !== null;
}

/**
 * Dynamically loads ONLY the requested locale dictionary so Landing never
 * bundles or downloads the inactive language JSON (Section 2A.5, R-049, R-233).
 */
export async function ensureLocaleLoaded(locale: Locale): Promise<MessageDict> {
  const existing = registry[locale];
  if (existing) return existing;
  const pending = inFlight[locale];
  if (pending) return pending;

  const promise = (
    locale === "ar"
      ? import("./ar.json", { with: { type: "json" } })
      : import("./en.json", { with: { type: "json" } })
  ).then((mod) => {
    const dict = (mod.default ?? mod) as MessageDict;
    registry[locale] = dict;
    delete inFlight[locale];
    return dict;
  });

  inFlight[locale] = promise;
  return promise;
}

export function t(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const dict = registry[locale];
  const fallback = registry.en;
  let value: string = dict?.[key] ?? fallback?.[key] ?? key;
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
