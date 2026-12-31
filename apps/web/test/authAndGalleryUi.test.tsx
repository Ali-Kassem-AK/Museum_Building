import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sanitizeReturnPath } from "../src/auth/authStore.js";
import { isRestrictedInAppBrowser } from "../src/auth/inAppBrowser.js";
import {
  createInitialCreatorDraft,
  museumToCreatorDraft,
  validateAndGenerateDraftLayout,
} from "../src/creator/creatorDraft.js";
import { AppHeader } from "../src/gallery-ui/AppHeader.js";
import { formatGalleryDate, truncateEmailMiddle } from "../src/gallery-ui/textFormat.js";
import { buildMuseumDocumentFromDraft } from "../src/lib/museumApiClient.js";
import { NotFoundPage, ServerErrorPage } from "../src/pages/ErrorPages.js";
import { SignInPage } from "../src/pages/SignInPage.js";
import { parseAppRoute } from "../src/router.js";

describe("Accounts, Routing, Security & Gallery UI Unit Verification", () => {
  it("parses all application routes cleanly and excludes debug routes in production", () => {
    expect(parseAppRoute("/", "", "", false)).toEqual({ kind: "home" });
    expect(parseAppRoute("/sign-in", "?next=%2Fcreate&expired=1", "", false)).toEqual({
      kind: "sign-in",
      next: "/create",
      expired: true,
      error: false,
    });
    expect(parseAppRoute("/museums", "", "", false)).toEqual({ kind: "museums" });
    expect(parseAppRoute("/shared", "", "", false)).toEqual({ kind: "shared" });
    expect(parseAppRoute("/settings", "", "", false)).toEqual({ kind: "settings", linkError: false });
    expect(parseAppRoute("/create", "", "", false)).toEqual({ kind: "create" });
    expect(parseAppRoute("/museums/mus_123", "", "", false)).toEqual({
      kind: "museum-view",
      museumId: "mus_123",
    });
    expect(parseAppRoute("/museums/mus_123/edit", "", "", false)).toEqual({
      kind: "museum-edit",
      museumId: "mus_123",
    });
    expect(parseAppRoute("/unknown-route", "", "", false)).toEqual({ kind: "not-found" });

    // Debug routes are strictly disabled in production (`isDev = false`)
    expect(parseAppRoute("/", "?debug=1", "#spike-a", false)).toEqual({ kind: "home" });
    expect(parseAppRoute("/", "?debug=1", "#ui-gallery", false)).toEqual({ kind: "home" });
    expect(parseAppRoute("/", "", "#layout-debug", false)).toEqual({ kind: "home" });
    // Spike B is disabled even in dev
    expect(parseAppRoute("/", "?debug=1", "#spike-b", true)).toEqual({ kind: "home" });
  });

  it("blocks open redirects in sanitizeReturnPath", () => {
    expect(sanitizeReturnPath("/museums")).toBe("/museums");
    expect(sanitizeReturnPath("/museums/mus_123/edit")).toBe("/museums/mus_123/edit");
    expect(sanitizeReturnPath("/invite")).toBe("/invite");
    expect(sanitizeReturnPath("https://evil.example/phish")).toBe("/museums");
    expect(sanitizeReturnPath("//evil.example/phish")).toBe("/museums");
    expect(sanitizeReturnPath("/\\evil.example")).toBe("/museums");
    expect(sanitizeReturnPath("/sign-in?next=/museums")).toBe("/museums");
    expect(sanitizeReturnPath("/api/auth/sign-out")).toBe("/museums");
  });

  it("detects restricted in-app browsers while permitting Safari and Chrome", () => {
    expect(isRestrictedInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Instagram 301.0")).toBe(true);
    expect(isRestrictedInAppBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36")).toBe(true);
    expect(isRestrictedInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) FBAN/FBIOS")).toBe(true);
    expect(isRestrictedInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isRestrictedInAppBrowser("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")).toBe(false);
  });

  it("truncates long emails in the middle and formats gallery dates cleanly", () => {
    const truncated = truncateEmailMiddle("very.long.personal.account@museum-gallery.example.com", 26);
    expect(truncated.length).toBeLessThanOrEqual(26);
    expect(truncated).toContain("…");
    expect(truncateEmailMiddle("a@b.co", 26)).toBe("a@b.co");

    const enDate = formatGalleryDate("2026-12-31T12:00:00Z", "en");
    expect(enDate).toContain("2026");
    const arDate = formatGalleryDate("2026-12-31T12:00:00Z", "ar");
    expect(arDate).toContain("2026");
    expect(/[\u0660-\u0669]/.test(arDate)).toBe(false);
  });

  it("round-trips a saved Museum document cleanly into an editable CreatorDraft", () => {
    const draft = createInitialCreatorDraft(202677);
    const layoutRes = validateAndGenerateDraftLayout("3", false, "0", "grand-gallery", draft.seed);
    expect(layoutRes.ok).toBe(true);
    if (!layoutRes.ok) return;
    const ready = {
      ...draft,
      title: "Alexandria Summer",
      purposeText: "Family trip",
      themeId: "grand-gallery",
      layout: layoutRes.layout,
    };
    const museum = buildMuseumDocumentFromDraft(ready, "en", "mus_roundtrip");
    const editable = museumToCreatorDraft(museum, "en");
    expect(editable.title).toBe("Alexandria Summer");
    expect(editable.purposeText).toBe("Family trip");
    expect(editable.themeId).toBe("grand-gallery");
    expect(editable.photoCountInput).toBe("3");
    expect(editable.layout?.rooms.length).toBe(layoutRes.layout.rooms.length);
  });

  it("renders exact spec copy on SignInPage, AppHeader, NotFoundPage, and ServerErrorPage", () => {
    const signInHtml = renderToStaticMarkup(
      createElement(SignInPage, { nextPath: "/museums", expired: true, hasAuthError: true }),
    );
    expect(signInHtml).toContain("Sign in");
    expect(signInHtml).toContain("New here? Signing in creates your account.");
    expect(signInHtml).toContain("Continue with Google");
    expect(signInHtml).toContain("Continue with GitHub");
    expect(signInHtml).toContain("We store your name, email address and profile picture.");
    expect(signInHtml).toContain("Your session ended. Sign in again.");
    expect(signInHtml).toContain("Sign-in didn’t finish. Try again.");

    const signedOutHeader = renderToStaticMarkup(
      createElement(AppHeader, {
        locale: "en",
        onToggleLocale: () => {},
        user: null,
        activePath: "/",
        onNavigate: () => {},
        onSignOut: () => {},
      }),
    );
    expect(signedOutHeader).toContain("Our Museum");
    expect(signedOutHeader).toContain("العربية");
    expect(signedOutHeader).toContain("Sign in");

    const signedInHeader = renderToStaticMarkup(
      createElement(AppHeader, {
        locale: "en",
        onToggleLocale: () => {},
        user: { id: "u1", name: "Sara Ali", email: "sara@example.com", image: null },
        activePath: "/museums",
        onNavigate: () => {},
        onSignOut: () => {},
      }),
    );
    expect(signedInHeader).toContain("My museums");
    expect(signedInHeader).toContain("Shared with me");
    expect(signedInHeader).toContain("gal-nav-link--active");

    const notFoundHtml = renderToStaticMarkup(createElement(NotFoundPage));
    expect(notFoundHtml).toContain("Page not found");
    expect(notFoundHtml).toContain("This page doesn’t exist or you don’t have access.");

    const errHtml = renderToStaticMarkup(createElement(ServerErrorPage));
    expect(errHtml).toContain("Something went wrong");
    expect(errHtml).toContain("Try again");
  });
});
