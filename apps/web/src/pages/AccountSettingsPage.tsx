import { useCallback, useEffect, useState, type FormEvent } from "react";
import { t } from "@our-museum/ui";
import { useAuthStore } from "../auth/authStore.js";
import {
  GalButton,
  GalDialog,
  GalInput,
  GalNotice,
  useGalToast,
} from "../gallery-ui/primitives.js";
import { GitHubLogo, GoogleLogo } from "../gallery-ui/ProviderLogos.js";
import { formatGalleryDate, truncateEmailMiddle } from "../gallery-ui/textFormat.js";
import { getApiBaseUrl } from "../lib/endpoints.js";
import {
  deleteUserAccount,
  listAccountSessions,
  revokeAccountSession,
  revokeOtherAccountSessions,
  updateAccountProfile,
  type AccountSessionItem,
} from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";

/**
 * Section 8.7 Account settings (`/settings`):
 * Single column 640px, left-aligned with the page. 4 sections separated by hairline (32px above/below), no cards.
 */
export function AccountSettingsPage({ hasLinkError }: { hasLinkError: boolean }) {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const user = useAuthStore((s) => s.user);
  const providers = useAuthStore((s) => s.providers);
  const enabledProviders = useAuthStore((s) => s.authProvidersEnabled);
  const isFreshForDelete = useAuthStore((s) => s.isFreshForDelete);
  const updateLocalUserName = useAuthStore((s) => s.updateLocalUserName);
  const startLinkSocial = useAuthStore((s) => s.startLinkSocial);
  const unlinkSocial = useAuthStore((s) => s.unlinkSocial);
  const clearLocalSession = useAuthStore((s) => s.clearLocalSession);
  const { showSuccess, showError } = useGalToast();

  // 1. Profile
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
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

  useEffect(() => {
    if (user?.name !== undefined) setDisplayName(user.name);
  }, [user?.name]);

  // 2. Sign-in methods
  const [providerBusy, setProviderBusy] = useState<"google" | "github" | null>(null);

  // 3. Sessions
  const [sessions, setSessions] = useState<AccountSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [signingOutSessionId, setSigningOutSessionId] = useState<string | null>(null);
  const [signingOutOthers, setSigningOutOthers] = useState(false);

  // 4. Delete account
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [needsReauth, setNeedsReauth] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadSessions = useCallback(async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase) return;
    setSessionsLoading(true);
    const res = await listAccountSessions(apiBase);
    setSessionsLoading(false);
    if (res.ok) setSessions(res.sessions);
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setNameError(t(locale, "settings.displayNameError"));
      return;
    }
    const apiBase = getApiBaseUrl();
    if (!apiBase) return;
    setNameError(null);
    setSavingName(true);
    const res = await updateAccountProfile(apiBase, trimmed);
    setSavingName(false);
    if (res.ok) {
      updateLocalUserName(res.name);
      showSuccess(t(locale, "settings.savedToast"));
    } else if (res.code === "INVALID_NAME") {
      setNameError(t(locale, "settings.displayNameError"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleConnect = async (provider: "google" | "github") => {
    setProviderBusy(provider);
    const res = await startLinkSocial(provider);
    if (!res.ok) {
      setProviderBusy(null);
      showError(t(locale, "auth.signInError"));
    }
  };

  const handleDisconnect = async (provider: "google" | "github") => {
    if (!providers.canDisconnect) return;
    setProviderBusy(provider);
    const res = await unlinkSocial(provider);
    setProviderBusy(null);
    if (res.ok) {
      showSuccess(t(locale, "settings.savedToast"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleSignOutSession = async (sessionId: string) => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || signingOutSessionId) return;
    setSigningOutSessionId(sessionId);
    const res = await revokeAccountSession(apiBase, sessionId);
    setSigningOutSessionId(null);
    if (res.ok) {
      if (res.revokedCurrent) {
        clearLocalSession();
        navigate("/sign-in");
      } else {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      }
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleSignOutAllOthers = async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || signingOutOthers) return;
    setSigningOutOthers(true);
    const res = await revokeOtherAccountSessions(apiBase);
    setSigningOutOthers(false);
    if (res.ok) {
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      showSuccess(t(locale, "settings.savedToast"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const openDeleteDialog = () => {
    setDeleteConfirmText("");
    setNeedsReauth(!isFreshForDelete);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDeleteAccount = async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || deletingAccount || deleteConfirmText !== "DELETE") return;
    setDeletingAccount(true);
    const res = await deleteUserAccount(apiBase, "DELETE");
    setDeletingAccount(false);
    if (res.ok) {
      setDeleteDialogOpen(false);
      clearLocalSession();
      navigate("/");
    } else if (res.code === "REAUTH_REQUIRED") {
      setNeedsReauth(true);
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="gal-page" data-testid="account-settings-page">
      <div className="gal-container">
        <div className="gal-page-head">
          <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
            {t(locale, "settings.title")}
          </h1>
        </div>

        <div className="gal-settings-col">
          {/* 1. Profile */}
          <section className="gal-settings-section" aria-labelledby="settings-profile-h2">
            <h2 id="settings-profile-h2" className="gal-title-section">
              {t(locale, "settings.profileHeading")}
            </h2>
            <form className="gal-stack-16" onSubmit={(e) => void handleSaveProfile(e)}>
              <GalInput
                label={t(locale, "settings.displayName")}
                value={displayName}
                maxLength={50}
                required
                error={nameError}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                data-testid="settings-display-name-input"
              />
              <GalInput
                label={t(locale, "settings.emailLabel")}
                value={user?.email ? truncateEmailMiddle(user.email, isMobile ? 28 : 42) : ""}
                title={user?.email ?? ""}
                readOnly
                data-testid="settings-email-readonly"
              />
              <div>
                <GalButton
                  type="submit"
                  variant="primary"
                  loading={savingName}
                  loadingLabel={t(locale, "settings.saving")}
                  data-testid="settings-save-profile-btn"
                >
                  {t(locale, "settings.save")}
                </GalButton>
              </div>
            </form>
          </section>

          {/* 2. Sign-in methods */}
          <section className="gal-settings-section" aria-labelledby="settings-methods-h2">
            <h2 id="settings-methods-h2" className="gal-title-section">
              {t(locale, "settings.signInMethodsHeading")}
            </h2>

            {hasLinkError && (
              <GalNotice tone="error">{t(locale, "auth.signInError")}</GalNotice>
            )}

            <div>
              {/* Google Row */}
              <div className="gal-settings-row" data-testid="settings-method-google">
                <div className="gal-stack-4">
                  <span className="gal-provider-label">
                    <GoogleLogo />
                    <span>{t(locale, "settings.providerGoogle")}</span>
                  </span>
                  {providers.google && (
                    <span className="gal-status-tag">{t(locale, "settings.connected")}</span>
                  )}
                </div>
                <div>
                  {providers.google ? (
                    <GalButton
                      variant="secondary"
                      disabled={!providers.canDisconnect || providerBusy !== null}
                      loading={providerBusy === "google"}
                      loadingLabel={t(locale, "settings.disconnecting")}
                      onClick={() => void handleDisconnect("google")}
                      data-testid="settings-disconnect-google-btn"
                    >
                      {t(locale, "settings.disconnect")}
                    </GalButton>
                  ) : (
                    <GalButton
                      variant="secondary"
                      disabled={!enabledProviders.google || providerBusy !== null}
                      loading={providerBusy === "google"}
                      onClick={() => void handleConnect("google")}
                      data-testid="settings-connect-google-btn"
                    >
                      {t(locale, "settings.connect")}
                    </GalButton>
                  )}
                </div>
              </div>

              {/* GitHub Row */}
              <div className="gal-settings-row" data-testid="settings-method-github">
                <div className="gal-stack-4">
                  <span className="gal-provider-label">
                    <GitHubLogo />
                    <span>{t(locale, "settings.providerGithub")}</span>
                  </span>
                  {providers.github && (
                    <span className="gal-status-tag">{t(locale, "settings.connected")}</span>
                  )}
                </div>
                <div>
                  {providers.github ? (
                    <GalButton
                      variant="secondary"
                      disabled={!providers.canDisconnect || providerBusy !== null}
                      loading={providerBusy === "github"}
                      loadingLabel={t(locale, "settings.disconnecting")}
                      onClick={() => void handleDisconnect("github")}
                      data-testid="settings-disconnect-github-btn"
                    >
                      {t(locale, "settings.disconnect")}
                    </GalButton>
                  ) : (
                    <GalButton
                      variant="secondary"
                      disabled={!enabledProviders.github || providerBusy !== null}
                      loading={providerBusy === "github"}
                      onClick={() => void handleConnect("github")}
                      data-testid="settings-connect-github-btn"
                    >
                      {t(locale, "settings.connect")}
                    </GalButton>
                  )}
                </div>
              </div>
            </div>

            {!providers.canDisconnect && (
              <p className="gal-small-muted">{t(locale, "settings.onlyMethodHint")}</p>
            )}
          </section>

          {/* 3. Sessions */}
          <section className="gal-settings-section" aria-labelledby="settings-sessions-h2">
            <h2 id="settings-sessions-h2" className="gal-title-section">
              {t(locale, "settings.sessionsHeading")}
            </h2>

            {!sessionsLoading && sessions.length === 0 ? (
              <p className="gal-body-muted">{t(locale, "settings.sessionsEmpty")}</p>
            ) : (
              <div data-testid="settings-sessions-list">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="gal-settings-row"
                    data-testid={`settings-session-row-${s.id}`}
                  >
                    <div className="gal-list-row-info">
                      <span className="gal-body">
                        {s.browser} · {s.os}
                      </span>
                      <span className="gal-small-muted">
                        {t(locale, "settings.lastActive", {
                          date: formatGalleryDate(s.lastActiveAt, locale),
                        })}
                      </span>
                      {s.isCurrent && (
                        <span className="gal-status-tag gal-status-tag--current">
                          {t(locale, "settings.thisDevice")}
                        </span>
                      )}
                    </div>
                    <div>
                      <GalButton
                        variant="text"
                        loading={signingOutSessionId === s.id}
                        loadingLabel={t(locale, "settings.signingOut")}
                        disabled={signingOutSessionId !== null}
                        onClick={() => void handleSignOutSession(s.id)}
                        data-testid={`settings-session-signout-${s.id}`}
                      >
                        {t(locale, "settings.signOutRow")}
                      </GalButton>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {otherSessionsCount > 0 && (
              <div>
                <GalButton
                  variant="secondary"
                  loading={signingOutOthers}
                  loadingLabel={t(locale, "settings.signingOut")}
                  onClick={() => void handleSignOutAllOthers()}
                  data-testid="settings-signout-others-btn"
                >
                  {t(locale, "settings.signOutAllOthers")}
                </GalButton>
              </div>
            )}
          </section>

          {/* 4. Delete account */}
          <section className="gal-settings-section" aria-labelledby="settings-delete-h2">
            <h2 id="settings-delete-h2" className="gal-title-section">
              {t(locale, "settings.deleteHeading")}
            </h2>
            <p className="gal-body-muted">{t(locale, "settings.deleteBody")}</p>
            <div>
              <GalButton
                variant="danger-secondary"
                onClick={openDeleteDialog}
                data-testid="settings-delete-account-btn"
              >
                {t(locale, "settings.deleteBtn")}
              </GalButton>
            </div>
          </section>
        </div>
      </div>

      {/* Delete Account Confirmation / Reauth Dialog */}
      <GalDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        title={t(locale, "settings.deleteDialogTitle")}
        closeLabel={t(locale, "shareDlg.close")}
        hasTypedText={deleteConfirmText.length > 0}
        testId="delete-account-dialog"
        footer={
          needsReauth ? (
            <>
              <GalButton variant="secondary" onClick={() => setDeleteDialogOpen(false)}>
                {t(locale, "museums.cancel")}
              </GalButton>
              <GalButton
                variant="primary"
                onClick={() => {
                  setDeleteDialogOpen(false);
                  navigate("/sign-in?next=%2Fsettings");
                }}
                data-testid="delete-account-reauth-btn"
              >
                {t(locale, "settings.reauthBtn")}
              </GalButton>
            </>
          ) : (
            <>
              <GalButton
                variant="secondary"
                disabled={deletingAccount}
                onClick={() => setDeleteDialogOpen(false)}
              >
                {t(locale, "museums.cancel")}
              </GalButton>
              <GalButton
                variant="danger"
                disabled={deleteConfirmText !== "DELETE" || deletingAccount}
                loading={deletingAccount}
                loadingLabel={t(locale, "settings.deleting")}
                onClick={() => void handleConfirmDeleteAccount()}
                data-testid="delete-account-confirm-btn"
              >
                {t(locale, "settings.deleteBtn")}
              </GalButton>
            </>
          )
        }
      >
        {needsReauth ? (
          <GalNotice tone="info" testId="delete-account-reauth-notice">
            <span>{t(locale, "settings.reauthNotice")}</span>
          </GalNotice>
        ) : (
          <>
            <p className="gal-body">{t(locale, "settings.deleteBody")}</p>
            <GalInput
              label={t(locale, "settings.deleteConfirmLabel")}
              value={deleteConfirmText}
              autoComplete="off"
              autoCapitalize="characters"
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              data-testid="delete-account-confirm-input"
            />
          </>
        )}
      </GalDialog>
    </div>
  );
}
