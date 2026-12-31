import { useState } from "react";
import { t } from "@our-museum/ui";
import { readPendingInviteToken, sanitizeReturnPath, useAuthStore } from "../auth/authStore.js";
import { isRestrictedInAppBrowser } from "../auth/inAppBrowser.js";
import { GalButton, GalNotice, useGalToast } from "../gallery-ui/primitives.js";
import { GitHubLogo, GoogleLogo } from "../gallery-ui/ProviderLogos.js";
import { copyText } from "../lib/clipboard.js";
import { buildInviteUrl } from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";

export interface SignInPageProps {
  nextPath: string | null;
  expired: boolean;
  hasAuthError: boolean;
}

/**
 * Section 8.1 Sign in and register (`/sign-in`) + Phone Addendum in-app browser guard.
 */
export function SignInPage({ nextPath, expired, hasAuthError }: SignInPageProps) {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const startSocialSignIn = useAuthStore((s) => s.startSocialSignIn);
  const sessionExpiredFlag = useAuthStore((s) => s.sessionExpired);
  const enabledProviders = useAuthStore((s) => s.authProvidersEnabled);
  const { showSuccess, showError } = useGalToast();

  const [busyProvider, setBusyProvider] = useState<"google" | "github" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    hasAuthError ? t(locale, "auth.signInError") : null,
  );

  const inAppBrowser = isRestrictedInAppBrowser();
  const showExpiredNotice = expired || sessionExpiredFlag;
  const targetReturn = sanitizeReturnPath(nextPath, "/museums");

  const handleProvider = async (provider: "google" | "github") => {
    setErrorMsg(null);
    setBusyProvider(provider);
    const res = await startSocialSignIn(provider, targetReturn);
    if (!res.ok) {
      setBusyProvider(null);
      setErrorMsg(t(locale, "auth.signInError"));
    }
  };

  const handleCopyExternalLink = async () => {
    const inviteToken = readPendingInviteToken();
    const urlToCopy = inviteToken
      ? buildInviteUrl(inviteToken)
      : typeof window !== "undefined"
        ? window.location.href
        : "/";
    const ok = await copyText(urlToCopy);
    if (ok) {
      showSuccess(t(locale, "auth.linkCopied"));
    } else {
      showError(t(locale, "shareDlg.copyManualError"));
    }
  };

  return (
    <div className="gal-page" data-testid="sign-in-page">
      <div className="gal-narrow-wrap">
        <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
          {t(locale, "auth.signInTitle")}
        </h1>

        <p className="gal-body-muted gal-mt-8">{t(locale, "auth.signInSubtitle")}</p>

        {inAppBrowser && (
          <div className="gal-mt-24 gal-stack-12">
            <GalNotice tone="info" testId="in-app-browser-notice">
              <span>{t(locale, "auth.inAppBrowserNotice")}</span>
              <div>
                <GalButton
                  variant="secondary"
                  onClick={() => void handleCopyExternalLink()}
                  data-testid="in-app-copy-link-btn"
                >
                  {t(locale, "auth.copyLink")}
                </GalButton>
              </div>
            </GalNotice>
          </div>
        )}

        {showExpiredNotice && (
          <div className="gal-mt-24 gal-stack-12">
            <GalNotice tone="info" testId="session-expired-notice">
              <span>{t(locale, "auth.sessionExpiredNotice")}</span>
            </GalNotice>
          </div>
        )}

        {errorMsg && (
          <div className="gal-mt-24 gal-stack-12">
            <GalNotice tone="error" testId="sign-in-error-notice">
              <span>{errorMsg}</span>
            </GalNotice>
          </div>
        )}

        <div className="gal-mt-32 gal-stack-12">
          <GalButton
            variant="secondary"
            fullWidth
            leadingIcon={<GoogleLogo />}
            loading={busyProvider === "google"}
            loadingLabel={t(locale, "auth.signingIn")}
            disabled={busyProvider !== null || !enabledProviders.google}
            onClick={() => void handleProvider("google")}
            data-testid="signin-google-btn"
          >
            {t(locale, "auth.continueGoogle")}
          </GalButton>

          <GalButton
            variant="secondary"
            fullWidth
            leadingIcon={<GitHubLogo />}
            loading={busyProvider === "github"}
            loadingLabel={t(locale, "auth.signingIn")}
            disabled={busyProvider !== null || !enabledProviders.github}
            onClick={() => void handleProvider("github")}
            data-testid="signin-github-btn"
          >
            {t(locale, "auth.continueGithub")}
          </GalButton>
        </div>

        <p className="gal-small-muted gal-mt-24">{t(locale, "auth.privacyFootnote")}</p>
        <p className="gal-small-muted gal-mt-8">
          <a
            href="/privacy"
            className="gal-standalone-link"
            data-testid="signin-privacy-link"
            onClick={(e) => {
              e.preventDefault();
              navigate("/privacy");
            }}
          >
            {t(locale, "auth.privacyLink")}
          </a>
        </p>
      </div>
    </div>
  );
}
