import { useEffect, useState } from "react";
import { t } from "@our-museum/ui";
import {
  clearPendingInviteToken,
  readPendingInviteToken,
  savePendingInviteToken,
  useAuthStore,
} from "../auth/authStore.js";
import { isRestrictedInAppBrowser } from "../auth/inAppBrowser.js";
import { GalButton, GalNotice, useGalToast } from "../gallery-ui/primitives.js";
import { GitHubLogo, GoogleLogo } from "../gallery-ui/ProviderLogos.js";
import { truncateEmailMiddle } from "../gallery-ui/textFormat.js";
import { copyText } from "../lib/clipboard.js";
import { getApiBaseUrl } from "../lib/endpoints.js";
import {
  acceptInvitation,
  buildInviteUrl,
  inspectInvitation,
} from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";

type InviteStage =
  | { kind: "loading" }
  | { kind: "valid"; museumTitle: string; ownerName: string }
  | { kind: "unavailable" }
  | { kind: "error" };

/**
 * Section 8.6 Accept invitation (`/invite#{token}`) + Ruling #5 (`sessionStorage` across sign-in).
 * Never accepts automatically on page load.
 */
export function AcceptInvitePage({ tokenFromUrl }: { tokenFromUrl: string | null }) {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const user = useAuthStore((s) => s.user);
  const authInitialized = useAuthStore((s) => s.initialized);
  const enabledProviders = useAuthStore((s) => s.authProvidersEnabled);
  const startSocialSignIn = useAuthStore((s) => s.startSocialSignIn);
  const signOut = useAuthStore((s) => s.signOut);
  const { showSuccess, showError } = useGalToast();

  // Persist token in sessionStorage during sign-in; normalize URL cleanly to /invite#<token>
  const [activeToken, setActiveToken] = useState<string | null>(() => {
    const resolved = tokenFromUrl || readPendingInviteToken();
    if (resolved) savePendingInviteToken(resolved);
    return resolved;
  });

  useEffect(() => {
    if (tokenFromUrl) {
      savePendingInviteToken(tokenFromUrl);
      setActiveToken(tokenFromUrl);
      // If user arrived at /invite/<token> path form, scrub token from path into fragment
      if (typeof window !== "undefined" && window.location.pathname !== "/invite") {
        window.history.replaceState(null, "", `/invite#${encodeURIComponent(tokenFromUrl)}`);
      }
    }
  }, [tokenFromUrl]);

  const [stage, setStage] = useState<InviteStage>({ kind: "loading" });
  const [busyProvider, setBusyProvider] = useState<"google" | "github" | null>(null);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!activeToken) {
      setStage({ kind: "unavailable" });
      return;
    }
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStage({ kind: "error" });
      return;
    }
    setStage({ kind: "loading" });
    void inspectInvitation(apiBase, activeToken).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setStage({ kind: "valid", museumTitle: res.museumTitle, ownerName: res.ownerName });
      } else if (res.status === "offline") {
        setStage({ kind: "error" });
      } else {
        clearPendingInviteToken();
        setStage({ kind: "unavailable" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeToken]);

  const handleProvider = async (provider: "google" | "github") => {
    if (activeToken) savePendingInviteToken(activeToken);
    setSignInError(null);
    setBusyProvider(provider);
    const res = await startSocialSignIn(provider, "/invite");
    if (!res.ok) {
      setBusyProvider(null);
      setSignInError(t(locale, "auth.signInError"));
    }
  };

  const handleCopyInviteLink = async () => {
    const url = activeToken ? buildInviteUrl(activeToken) : window.location.href;
    const ok = await copyText(url);
    if (ok) showSuccess(t(locale, "auth.linkCopied"));
    else showError(t(locale, "shareDlg.copyManualError"));
  };

  const handleAccept = async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !activeToken || accepting) return;
    setAccepting(true);
    const res = await acceptInvitation(apiBase, activeToken);
    setAccepting(false);
    if (res.ok) {
      clearPendingInviteToken();
      navigate(`/museums/${encodeURIComponent(res.museumId)}`);
    } else if (res.code === "INVITATION_UNAVAILABLE") {
      clearPendingInviteToken();
      setStage({ kind: "unavailable" });
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleUseAnotherAccount = async () => {
    if (activeToken) savePendingInviteToken(activeToken);
    await signOut();
  };

  const inAppBrowser = isRestrictedInAppBrowser();

  return (
    <div className="gal-page" data-testid="accept-invite-page">
      <div className="gal-narrow-wrap">
        {(stage.kind === "loading" || !authInitialized) && (
          <p className="gal-body-muted" data-testid="invite-loading">
            {t(locale, "invite.loading")}
          </p>
        )}

        {authInitialized && stage.kind === "unavailable" && (
          <div className="gal-stack-12" data-testid="invite-unavailable">
            <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
              {t(locale, "invite.unavailableTitle")}
            </h1>
            <p className="gal-body-muted">{t(locale, "invite.unavailableBody")}</p>
          </div>
        )}

        {authInitialized && stage.kind === "error" && (
          <div className="gal-stack-16" data-testid="invite-error">
            <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
              {t(locale, "errors.serverErrorTitle")}
            </h1>
            <div>
              <GalButton variant="secondary" onClick={() => window.location.reload()}>
                {t(locale, "errors.tryAgain")}
              </GalButton>
            </div>
          </div>
        )}

        {authInitialized && stage.kind === "valid" && !user && (
          <div className="gal-stack-8" data-testid="invite-signed-out">
            <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
              {t(locale, "invite.signedOutTitle")}
            </h1>
            <p className="gal-body-muted">{t(locale, "invite.signedOutBody")}</p>

            {inAppBrowser && (
              <div className="gal-mt-16">
                <GalNotice tone="info" testId="in-app-browser-notice">
                  <span>{t(locale, "auth.inAppBrowserNotice")}</span>
                  <div>
                    <GalButton
                      variant="secondary"
                      onClick={() => void handleCopyInviteLink()}
                      data-testid="in-app-copy-link-btn"
                    >
                      {t(locale, "auth.copyLink")}
                    </GalButton>
                  </div>
                </GalNotice>
              </div>
            )}

            {signInError && (
              <div className="gal-mt-16">
                <GalNotice tone="error">{signInError}</GalNotice>
              </div>
            )}

            <div className="gal-mt-24 gal-stack-12">
              <GalButton
                variant="secondary"
                fullWidth
                leadingIcon={<GoogleLogo />}
                loading={busyProvider === "google"}
                loadingLabel={t(locale, "auth.signingIn")}
                disabled={busyProvider !== null || !enabledProviders.google}
                onClick={() => void handleProvider("google")}
                data-testid="invite-google-btn"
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
                data-testid="invite-github-btn"
              >
                {t(locale, "auth.continueGithub")}
              </GalButton>
            </div>
          </div>
        )}

        {authInitialized && stage.kind === "valid" && user && (
          <div className="gal-stack-12" data-testid="invite-signed-in">
            <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
              {stage.museumTitle}
            </h1>
            <p className="gal-body">{t(locale, "invite.invitedBy", { owner: stage.ownerName })}</p>
            <p className="gal-small-muted" title={user.email}>
              {t(locale, "invite.signedInAs", { email: truncateEmailMiddle(user.email, 32) })}
            </p>
            <div className="gal-mt-16 gal-stack-12">
              <GalButton
                variant="primary"
                fullWidth
                loading={accepting}
                loadingLabel={t(locale, "invite.accepting")}
                onClick={() => void handleAccept()}
                data-testid="invite-accept-btn"
              >
                {t(locale, "invite.acceptBtn")}
              </GalButton>
              <div>
                <GalButton
                  variant="text"
                  className="gal-text-btn-flush"
                  onClick={() => void handleUseAnotherAccount()}
                  data-testid="invite-switch-account-btn"
                >
                  {t(locale, "invite.useAnotherAccount")}
                </GalButton>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
