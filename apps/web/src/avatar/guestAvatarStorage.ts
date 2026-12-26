import {
  AvatarAppearanceSchema,
  resolveAvatarAppearance,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";

const KEY_PREFIX = "om_guest_avatar_v1:";

/**
 * Per-visit guest avatar persistence (Section 7.5):
 * Stored strictly in sessionStorage keyed by museumId (never in URLs, share tokens,
 * or the remote museum document). Survives page reload & realtime reconnects.
 */
export function loadGuestVisitAvatar(
  museumId: string,
  fallback?: Partial<ResolvedAvatarAppearance> | null,
): ResolvedAvatarAppearance {
  const defaultResolved = resolveAvatarAppearance(fallback ?? { base: "female" }, "female");
  if (typeof window === "undefined" || !museumId) return defaultResolved;
  try {
    const raw = window.sessionStorage.getItem(`${KEY_PREFIX}${museumId}`);
    if (!raw) return defaultResolved;
    const parsedJson = JSON.parse(raw) as unknown;
    const parsed = AvatarAppearanceSchema.safeParse(parsedJson);
    if (!parsed.success) return defaultResolved;
    return resolveAvatarAppearance(parsed.data, parsed.data.base);
  } catch {
    return defaultResolved;
  }
}

export function saveGuestVisitAvatar(
  museumId: string,
  appearance: ResolvedAvatarAppearance,
): void {
  if (typeof window === "undefined" || !museumId) return;
  try {
    const validated = AvatarAppearanceSchema.safeParse(appearance);
    if (!validated.success) return;
    window.sessionStorage.setItem(`${KEY_PREFIX}${museumId}`, JSON.stringify(validated.data));
  } catch {
    // Ignore storage quota or private-browsing exceptions
  }
}
