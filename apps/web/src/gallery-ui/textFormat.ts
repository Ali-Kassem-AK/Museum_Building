import type { Locale } from "@our-museum/shared";

/**
 * Truncates long email addresses in the middle (Phone Addendum: "Emails truncate in the middle")
 * while callers attach `title={email}` so the full value remains available.
 */
export function truncateEmailMiddle(email: string, maxLength = 28): string {
  const trimmed = email.trim();
  if (trimmed.length <= maxLength) return trimmed;
  const atIdx = trimmed.indexOf("@");
  if (atIdx > 2 && atIdx < trimmed.length - 3) {
    const local = trimmed.slice(0, atIdx);
    const domain = trimmed.slice(atIdx); // includes "@"
    const keepStart = Math.max(3, Math.floor((maxLength - 1) * 0.45));
    const keepEnd = Math.max(6, maxLength - 1 - keepStart);
    if (domain.length <= keepEnd) {
      const localBudget = Math.max(3, maxLength - 1 - domain.length);
      return `${local.slice(0, localBudget)}…${domain}`;
    }
    return `${trimmed.slice(0, keepStart)}…${trimmed.slice(trimmed.length - keepEnd)}`;
  }
  const start = Math.ceil((maxLength - 1) / 2);
  const end = Math.floor((maxLength - 1) / 2);
  return `${trimmed.slice(0, start)}…${trimmed.slice(trimmed.length - end)}`;
}

/**
 * Formats an ISO timestamp in the user's locale with Western digits (e.g. "31 Dec 2026" / "31 ديسمبر 2026").
 */
export function formatGalleryDate(iso: string, locale: Locale): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  try {
    const fmt = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return fmt.format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
