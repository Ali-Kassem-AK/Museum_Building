import { isDebugModeEnabled, parseHashRoute, parseVisitTokenFromHash } from "./lib/viewport.js";

export type AppRoute =
  | { kind: "home" }
  | { kind: "sign-in"; next: string | null; expired: boolean; error: boolean }
  | { kind: "museums" }
  | { kind: "shared" }
  | { kind: "settings"; linkError: boolean }
  | { kind: "privacy" }
  | { kind: "create" }
  | { kind: "museum-edit"; museumId: string }
  | { kind: "museum-view"; museumId: string }
  | { kind: "invite"; token: string | null }
  | { kind: "visit"; token: string | null }
  | { kind: "walk" }
  | { kind: "spike-a" }
  | { kind: "ui-gallery" }
  | { kind: "layout-debug" }
  | { kind: "not-found" };

export function extractFragmentToken(hash: string): string | null {
  const clean = hash.replace(/^#/, "").trim();
  if (!clean) return null;
  // Support both `/visit#<token>` and legacy `/#visit/<token>`
  if (clean.startsWith("visit/")) {
    const legacy = decodeURIComponent(clean.slice("visit/".length)).trim();
    return legacy.length >= 16 ? legacy : null;
  }
  if (clean.startsWith("invite/")) {
    const legacy = decodeURIComponent(clean.slice("invite/".length)).trim();
    return legacy.length >= 16 ? legacy : null;
  }
  const qIdx = clean.indexOf("?");
  const raw = (qIdx >= 0 ? clean.slice(0, qIdx) : clean).replace(/^\//, "");
  try {
    const decoded = decodeURIComponent(raw).trim();
    return decoded.length >= 16 && /^[A-Za-z0-9_-]{16,160}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function parseAppRoute(
  pathname: string,
  search = "",
  hash = "",
  isDev = Boolean(import.meta.env.DEV),
): AppRoute {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname || "/";
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  // Explicit path routes (primary History API routes)
  if (normalizedPath === "/sign-in") {
    return {
      kind: "sign-in",
      next: params.get("next"),
      expired: params.get("expired") === "1",
      error: Boolean(params.get("error")),
    };
  }
  if (normalizedPath === "/museums") {
    return { kind: "museums" };
  }
  if (normalizedPath === "/shared") {
    return { kind: "shared" };
  }
  if (normalizedPath === "/settings") {
    return { kind: "settings", linkError: Boolean(params.get("linkError")) };
  }
  if (normalizedPath === "/privacy") {
    return { kind: "privacy" };
  }
  if (normalizedPath === "/create") {
    return { kind: "create" };
  }
  if (normalizedPath === "/invite") {
    return { kind: "invite", token: extractFragmentToken(hash) };
  }
  // Support /invite/{token} fallback if user typed/pasted path form, redirecting cleanly to /invite#{token}
  const invitePathMatch = /^\/invite\/([^/]+)$/.exec(normalizedPath);
  if (invitePathMatch) {
    const raw = decodeURIComponent(invitePathMatch[1]!);
    return {
      kind: "invite",
      token: /^[A-Za-z0-9_-]{16,160}$/.test(raw) ? raw : null,
    };
  }
  if (normalizedPath === "/visit") {
    return { kind: "visit", token: extractFragmentToken(hash) };
  }

  const editMatch = /^\/museums\/([^/]+)\/edit$/.exec(normalizedPath);
  if (editMatch) {
    return { kind: "museum-edit", museumId: decodeURIComponent(editMatch[1]!) };
  }

  const viewMatch = /^\/museums\/([^/]+)$/.exec(normalizedPath);
  if (viewMatch) {
    return { kind: "museum-view", museumId: decodeURIComponent(viewMatch[1]!) };
  }

  if (normalizedPath === "/" || normalizedPath === "/index.html") {
    const hashRoute = parseHashRoute(hash);
    if (hashRoute.startsWith("visit/")) {
      return { kind: "visit", token: parseVisitTokenFromHash(hash) };
    }
    if (hashRoute === "create") {
      return { kind: "create" };
    }
    if (hashRoute === "walk") {
      return { kind: "walk" };
    }
    // Keep debug routes strictly dev-only (out of production per Ruling: "Keep debug routes out of production")
    if (import.meta.env.DEV && isDev) {
      const debugEnabled = isDebugModeEnabled(search, hash);
      if ((hashRoute === "spike-a" || hashRoute === "ui-gallery") && (debugEnabled || isDev)) {
        return { kind: hashRoute };
      }
      if (hashRoute === "layout-debug") {
        return { kind: "layout-debug" };
      }
    }
    return { kind: "home" };
  }

  return { kind: "not-found" };
}
