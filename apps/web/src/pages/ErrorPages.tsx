import { t } from "@our-museum/ui";
import { useAuthStore } from "../auth/authStore.js";
import { GalButton } from "../gallery-ui/primitives.js";
import { useAppStore } from "../store.js";

/**
 * Section 8.8 Not found (404) screen.
 */
export function NotFoundPage() {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const user = useAuthStore((s) => s.user);

  return (
    <div className="gal-page" data-testid="not-found-page">
      <div className="gal-narrow-wrap">
        <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
          {t(locale, "errors.notFoundTitle")}
        </h1>
        <p className="gal-body-muted gal-mt-12">{t(locale, "errors.notFoundBody")}</p>
        <div className="gal-mt-24">
          <GalButton
            variant="primary"
            onClick={() => navigate(user ? "/museums" : "/sign-in")}
            data-testid="not-found-cta-btn"
          >
            {user ? t(locale, "errors.goToMuseums") : t(locale, "errors.signIn")}
          </GalButton>
        </div>
      </div>
    </div>
  );
}

/**
 * Section 8.8 Server error screen.
 */
export function ServerErrorPage({ onRetry }: { onRetry?: () => void }) {
  const locale = useAppStore((s) => s.locale);

  return (
    <div className="gal-page" data-testid="server-error-page">
      <div className="gal-narrow-wrap">
        <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
          {t(locale, "errors.serverErrorTitle")}
        </h1>
        <div className="gal-mt-24">
          <GalButton
            variant="secondary"
            onClick={() => {
              if (onRetry) onRetry();
              else window.location.reload();
            }}
            data-testid="server-error-retry-btn"
          >
            {t(locale, "errors.tryAgain")}
          </GalButton>
        </div>
      </div>
    </div>
  );
}
