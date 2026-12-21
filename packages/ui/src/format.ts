import type { Locale } from "@our-museum/shared";

/**
 * Formatting helpers using Intl APIs with Western Arabic numerals (0-9)
 * across both English and Arabic UI chrome (Section 4.4 & Section 10, DL-11).
 */

function intlLocale(locale: Locale): string {
  // Enforce Western digits (0-9) in Arabic UI chrome while preserving native Arabic grammar/plurals
  return locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
}

export function formatNumber(locale: Locale, value: number): string {
  try {
    return new Intl.NumberFormat(intlLocale(locale)).format(value);
  } catch {
    return String(value);
  }
}

export interface PluralForms {
  zero?: string;
  one: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

/**
 * Formats a count using Intl.PluralRules. Template strings receive `{{count}}`
 * formatted with Western numerals (`0-9`).
 */
export function formatPlural(locale: Locale, count: number, forms: PluralForms): string {
  let category: Intl.LDMLPluralRule = count === 1 ? "one" : "other";
  try {
    const rules = new Intl.PluralRules(intlLocale(locale));
    category = rules.select(count);
  } catch {
    category = count === 1 ? "one" : "other";
  }
  const template =
    (category === "zero" && forms.zero) ||
    (category === "one" && forms.one) ||
    (category === "two" && forms.two) ||
    (category === "few" && forms.few) ||
    (category === "many" && forms.many) ||
    forms.other;

  return template.replaceAll("{{count}}", formatNumber(locale, count));
}

/**
 * Formats relative timestamps ("Edited 2 hours ago" / "قبل ساعتين") using Intl.RelativeTimeFormat.
 */
export function formatRelativeTime(
  locale: Locale,
  dateInput: string | number | Date,
  nowMs: number = Date.now(),
): string {
  const ts = dateInput instanceof Date ? dateInput.getTime() : typeof dateInput === "number" ? dateInput : Date.parse(dateInput);
  if (!Number.isFinite(ts)) return "";

  const diffSec = Math.round((ts - nowMs) / 1000);
  const absSec = Math.abs(diffSec);

  try {
    const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: "auto" });
    if (absSec < 60) {
      return locale === "ar" ? "الآن" : "just now";
    }
    const diffMin = Math.round(diffSec / 60);
    if (Math.abs(diffMin) < 60) {
      return rtf.format(diffMin, "minute");
    }
    const diffHour = Math.round(diffSec / 3600);
    if (Math.abs(diffHour) < 24) {
      return rtf.format(diffHour, "hour");
    }
    const diffDay = Math.round(diffSec / 86400);
    if (Math.abs(diffDay) < 30) {
      return rtf.format(diffDay, "day");
    }
    const diffMonth = Math.round(diffDay / 30);
    if (Math.abs(diffMonth) < 12) {
      return rtf.format(diffMonth, "month");
    }
    return rtf.format(Math.round(diffDay / 365), "year");
  } catch {
    return "";
  }
}

export function formatShortDate(locale: Locale, dateInput: string | number | Date): string {
  const ts = dateInput instanceof Date ? dateInput.getTime() : typeof dateInput === "number" ? dateInput : Date.parse(dateInput);
  if (!Number.isFinite(ts)) return "";
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}
