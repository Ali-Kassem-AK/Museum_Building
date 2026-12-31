import { useEffect, useState } from "react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { GalAvatar, GalMenu, type GalMenuItem } from "./primitives.js";
import { truncateEmailMiddle } from "./textFormat.js";

export interface AppHeaderUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export interface AppHeaderProps {
  locale: Locale;
  onToggleLocale: () => void;
  user: AppHeaderUser | null;
  activePath: string;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
}

/**
 * Global Header (Spec Section 7 + User Ruling #4 + Phone Addendum):
 * - 64px high desktop (56px mobile), --surface background, 1px solid --line bottom border, NOT sticky.
 * - Left: existing product name as text link in Source Serif 4 20px (Amiri in AR). Truncates if narrow.
 * - Right signed in: "My museums" link, "Shared with me" link, language toggle ("العربية"/"EN"), 32px avatar menu.
 * - Mobile (< 640px) signed in: product name and avatar only; "My museums", "Shared with me", language move into menu.
 * - Right signed out: language toggle before "Sign in" secondary button.
 * - Active page link shows 2px --blue underline.
 */
export function AppHeader({
  locale,
  onToggleLocale,
  user,
  activePath,
  onNavigate,
  onSignOut,
}: AppHeaderProps) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 640 : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const langToggleLabel = locale === "en" ? "العربية" : "EN";
  const isMuseumsActive = activePath === "/museums";
  const isSharedActive = activePath === "/shared";

  const brandHref = user ? "/museums" : "/";

  const avatarMenuItems: GalMenuItem[] = [];
  if (isMobile) {
    avatarMenuItems.push(
      {
        id: "my-museums",
        label: t(locale, "nav.myMuseums"),
        active: isMuseumsActive,
        testId: "header-menu-museums",
        onSelect: () => onNavigate("/museums"),
      },
      {
        id: "shared-with-me",
        label: t(locale, "nav.sharedWithMe"),
        active: isSharedActive,
        testId: "header-menu-shared",
        onSelect: () => onNavigate("/shared"),
      },
      {
        id: "language",
        label: langToggleLabel,
        testId: "header-menu-lang",
        onSelect: onToggleLocale,
      },
    );
  }
  avatarMenuItems.push(
    {
      id: "settings",
      label: t(locale, "nav.accountSettings"),
      active: activePath === "/settings",
      dividerBefore: isMobile,
      testId: "header-menu-settings",
      onSelect: () => onNavigate("/settings"),
    },
    {
      id: "sign-out",
      label: t(locale, "nav.signOut"),
      dividerBefore: !isMobile,
      testId: "header-menu-signout",
      onSelect: onSignOut,
    },
  );

  return (
    <header className="gal-header" data-testid="app-header">
      <div className="gal-header-inner">
        <a
          href={brandHref}
          className="gal-brand-link"
          data-testid="topbar-wordmark"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onNavigate(brandHref);
          }}
        >
          <span className="gal-brand-link-text">{t(locale, "app.name")}</span>
        </a>

        <div className="gal-header-end">
          {user ? (
            <>
              <nav className="gal-header-nav" aria-label={t(locale, "nav.primaryLabel")}>
                <a
                  href="/museums"
                  className={isMuseumsActive ? "gal-nav-link gal-nav-link--active" : "gal-nav-link"}
                  aria-current={isMuseumsActive ? "page" : undefined}
                  data-testid="header-link-museums"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onNavigate("/museums");
                  }}
                >
                  {t(locale, "nav.myMuseums")}
                </a>
                <a
                  href="/shared"
                  className={isSharedActive ? "gal-nav-link gal-nav-link--active" : "gal-nav-link"}
                  aria-current={isSharedActive ? "page" : undefined}
                  data-testid="header-link-shared"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onNavigate("/shared");
                  }}
                >
                  {t(locale, "nav.sharedWithMe")}
                </a>
              </nav>

              <button
                type="button"
                className="gal-lang-btn gal-lang-btn--desktop-only"
                lang={locale === "en" ? "ar" : "en"}
                title={t(locale, "shell.language")}
                data-testid="header-lang-toggle"
                onClick={onToggleLocale}
              >
                {langToggleLabel}
              </button>

              <GalMenu
                menuLabel={t(locale, "nav.accountMenuLabel")}
                testId="header-avatar-menu"
                header={
                  <div className="gal-menu-header">
                    <span className="gal-menu-header-name" title={user.name}>
                      {user.name}
                    </span>
                    <span className="gal-menu-header-email" title={user.email}>
                      {truncateEmailMiddle(user.email, 26)}
                    </span>
                  </div>
                }
                items={avatarMenuItems}
                trigger={({ onClick, buttonRef, ariaProps }) => (
                  <button
                    ref={buttonRef}
                    type="button"
                    className="gal-avatar-btn"
                    aria-label={t(locale, "nav.accountMenuLabel")}
                    data-testid="header-avatar-btn"
                    onClick={onClick}
                    {...ariaProps}
                  >
                    <GalAvatar name={user.name} imageUrl={user.image} />
                  </button>
                )}
              />
            </>
          ) : (
            <>
              <button
                type="button"
                className="gal-lang-btn"
                lang={locale === "en" ? "ar" : "en"}
                title={t(locale, "shell.language")}
                data-testid="header-lang-toggle"
                onClick={onToggleLocale}
              >
                {langToggleLabel}
              </button>
              <a
                href="/sign-in"
                className="gal-btn gal-btn--secondary"
                data-testid="header-signin-btn"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onNavigate("/sign-in");
                }}
              >
                {t(locale, "nav.signIn")}
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
