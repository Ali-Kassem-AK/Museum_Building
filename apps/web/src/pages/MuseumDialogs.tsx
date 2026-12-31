import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import {
  GalButton,
  GalDialog,
  GalInput,
  GalNotice,
  GalSelect,
  useGalToast,
} from "../gallery-ui/primitives.js";
import { formatGalleryDate, truncateEmailMiddle } from "../gallery-ui/textFormat.js";
import { copyText } from "../lib/clipboard.js";
import { getApiBaseUrl } from "../lib/endpoints.js";
import {
  createMuseumInvitation,
  createShareLink,
  deleteMuseum,
  listMuseumPeople,
  listShareLinks,
  removeMuseumViewer,
  renameMuseum,
  revokeMuseumInvitation,
  revokeShareLink,
  type ActiveShareLinkItem,
  type MuseumPersonItem,
  type ShareExpiryChoice,
} from "../lib/museumApiClient.js";

/* ── Section 8.3 Rename Dialog ────────────────────────────────────────────── */

export function RenameMuseumDialog({
  open,
  locale,
  museumId,
  currentName,
  onClose,
  onRenamed,
}: {
  open: boolean;
  locale: Locale;
  museumId: string | null;
  currentName: string;
  onClose: () => void;
  onRenamed: (museumId: string, nextTitle: string, updatedAt: string) => void;
}) {
  const { showSuccess, showError } = useGalToast();
  const [name, setName] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(currentName);
      setError(null);
      setSaving(false);
    }
  }, [open, currentName]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!museumId || saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t(locale, "museums.renameError"));
      return;
    }
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      showError(t(locale, "errors.serverErrorTitle"));
      return;
    }
    setError(null);
    setSaving(true);
    const res = await renameMuseum(apiBase, museumId, trimmed);
    setSaving(false);
    if (res.ok) {
      showSuccess(t(locale, "museums.renamedToast"));
      onRenamed(museumId, res.title, res.updatedAt);
      onClose();
    } else if (res.code === "INVALID_NAME") {
      setError(t(locale, "museums.renameError"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  return (
    <GalDialog
      open={open}
      onClose={onClose}
      title={t(locale, "museums.renameTitle")}
      closeLabel={t(locale, "shareDlg.close")}
      hasTypedText={name.trim() !== currentName.trim()}
      testId="rename-museum-dialog"
      footer={
        <>
          <GalButton variant="secondary" onClick={onClose} disabled={saving}>
            {t(locale, "museums.cancel")}
          </GalButton>
          <GalButton
            variant="primary"
            loading={saving}
            loadingLabel={t(locale, "museums.saving")}
            onClick={() => void handleSubmit()}
            data-testid="rename-museum-save-btn"
          >
            {t(locale, "museums.save")}
          </GalButton>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <GalInput
          label={t(locale, "museums.renameLabel")}
          value={name}
          maxLength={80}
          required
          error={error}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          data-testid="rename-museum-input"
        />
      </form>
    </GalDialog>
  );
}

/* ── Section 8.3 Delete Museum Dialog ─────────────────────────────────────── */

export function DeleteMuseumDialog({
  open,
  locale,
  museumId,
  museumName,
  onClose,
  onDeleted,
}: {
  open: boolean;
  locale: Locale;
  museumId: string | null;
  museumName: string;
  onClose: () => void;
  onDeleted: (museumId: string) => void;
}) {
  const { showSuccess, showError } = useGalToast();
  const [confirmInput, setConfirmInput] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setConfirmInput("");
      setDeleting(false);
    }
  }, [open, museumId]);

  const matches = confirmInput.trim() === museumName.trim() && museumName.trim().length > 0;

  const handleDelete = async () => {
    if (!museumId || !matches || deleting) return;
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      showError(t(locale, "errors.serverErrorTitle"));
      return;
    }
    setDeleting(true);
    const res = await deleteMuseum(apiBase, museumId);
    setDeleting(false);
    if (res.ok) {
      showSuccess(t(locale, "museums.deletedToast"));
      onDeleted(museumId);
      onClose();
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  return (
    <GalDialog
      open={open}
      onClose={onClose}
      title={t(locale, "museums.deleteTitle")}
      closeLabel={t(locale, "shareDlg.close")}
      hasTypedText={confirmInput.length > 0}
      testId="delete-museum-dialog"
      footer={
        <>
          <GalButton variant="secondary" onClick={onClose} disabled={deleting}>
            {t(locale, "museums.cancel")}
          </GalButton>
          <GalButton
            variant="danger"
            disabled={!matches || deleting}
            loading={deleting}
            loadingLabel={t(locale, "museums.deleting")}
            onClick={() => void handleDelete()}
            data-testid="delete-museum-confirm-btn"
          >
            {t(locale, "museums.deleteAction")}
          </GalButton>
        </>
      }
    >
      <p className="gal-body">{t(locale, "museums.deleteBody")}</p>
      <GalInput
        label={t(locale, "museums.deleteConfirmLabel")}
        helpText={museumName}
        value={confirmInput}
        autoComplete="off"
        onChange={(e) => setConfirmInput(e.target.value)}
        data-testid="delete-museum-confirm-input"
      />
    </GalDialog>
  );
}

/* ── Section 8.4 Share Museum Dialog (People + Links tabs) ────────────────── */

export function ShareMuseumDialog({
  open,
  locale,
  museumId,
  onClose,
}: {
  open: boolean;
  locale: Locale;
  museumId: string | null;
  onClose: () => void;
}) {
  const { showSuccess, showError } = useGalToast();
  const [tab, setTab] = useState<"people" | "links">("people");

  // People tab state
  const [people, setPeople] = useState<MuseumPersonItem[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);

  // Links tab state
  const [links, setLinks] = useState<ActiveShareLinkItem[]>([]);
  const [maxActiveLinks, setMaxActiveLinks] = useState(5);
  const [linksLoading, setLinksLoading] = useState(false);
  const [expiryChoice, setExpiryChoice] = useState<ShareExpiryChoice>("7d");
  const [creatingLink, setCreatingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);

  // Inline row revoke confirmation
  const [confirmRowId, setConfirmRowId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadPeople = useCallback(async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !museumId) return;
    setPeopleLoading(true);
    const res = await listMuseumPeople(apiBase, museumId);
    setPeopleLoading(false);
    if (res.ok) setPeople(res.items);
  }, [museumId]);

  const loadLinks = useCallback(async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !museumId) return;
    setLinksLoading(true);
    const res = await listShareLinks(apiBase, museumId);
    setLinksLoading(false);
    if (res.ok) {
      setLinks(res.links);
      setMaxActiveLinks(res.maxActive);
    }
  }, [museumId]);

  useEffect(() => {
    if (!open || !museumId) return;
    setTab("people");
    setInviteLabel("");
    setInviteError(null);
    setCreatedInviteUrl(null);
    setExpiryChoice("7d");
    setLinkError(null);
    setCreatedShareUrl(null);
    setConfirmRowId(null);
    setRevokingId(null);
    void loadPeople();
    void loadLinks();
  }, [open, museumId, loadPeople, loadLinks]);

  const handleCopy = async (url: string) => {
    const ok = await copyText(url);
    if (ok) {
      showSuccess(t(locale, "shareDlg.toastCopied"));
    } else {
      showError(t(locale, "shareDlg.copyManualError"));
    }
  };

  const handleCreateInvitation = async (e: FormEvent) => {
    e.preventDefault();
    if (!museumId || creatingInvite) return;
    const trimmed = inviteLabel.trim();
    if (!trimmed) {
      setInviteError(t(locale, "shareDlg.nameOrNoteError"));
      return;
    }
    const apiBase = getApiBaseUrl();
    if (!apiBase) return;
    setInviteError(null);
    setCreatingInvite(true);
    const res = await createMuseumInvitation(apiBase, museumId, trimmed);
    setCreatingInvite(false);
    if (res.ok) {
      setInviteLabel("");
      setCreatedInviteUrl(res.inviteUrl);
      void loadPeople();
    } else if (res.code === "INVALID_LABEL") {
      setInviteError(t(locale, "shareDlg.nameOrNoteError"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleRevokePerson = async (item: MuseumPersonItem) => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !museumId || revokingId) return;
    setRevokingId(item.id);
    const res =
      item.kind === "member" && item.userId
        ? await removeMuseumViewer(apiBase, museumId, item.userId)
        : await revokeMuseumInvitation(apiBase, museumId, item.id);
    setRevokingId(null);
    setConfirmRowId(null);
    if (res.ok) {
      showSuccess(t(locale, "shareDlg.toastRevoked"));
      void loadPeople();
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleCreateLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!museumId || creatingLink) return;
    const apiBase = getApiBaseUrl();
    if (!apiBase) return;
    setLinkError(null);
    setCreatingLink(true);
    const res = await createShareLink(apiBase, museumId, expiryChoice);
    setCreatingLink(false);
    if (res.ok) {
      setCreatedShareUrl(res.shareUrl);
      void loadLinks();
    } else if (res.code === "MAX_SHARE_LINKS_REACHED") {
      setLinkError(t(locale, "shareDlg.maxLinksError"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  const handleRevokeLink = async (linkId: string) => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !museumId || revokingId) return;
    setRevokingId(linkId);
    const res = await revokeShareLink(apiBase, museumId, linkId);
    setRevokingId(null);
    setConfirmRowId(null);
    if (res.ok) {
      setLinkError(null);
      showSuccess(t(locale, "shareDlg.toastRevoked"));
      void loadLinks();
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  return (
    <GalDialog
      open={open}
      onClose={onClose}
      title={t(locale, "shareDlg.title")}
      closeLabel={t(locale, "shareDlg.close")}
      hasTypedText={inviteLabel.trim().length > 0 || Boolean(createdInviteUrl) || Boolean(createdShareUrl)}
      testId="share-museum-dialog"
    >
      {/* Tabs: People & Links */}
      <div className="gal-tabs" role="tablist" aria-label={t(locale, "shareDlg.title")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "people"}
          className={tab === "people" ? "gal-tab gal-tab--active" : "gal-tab"}
          onClick={() => {
            setTab("people");
            setConfirmRowId(null);
          }}
          data-testid="share-tab-people"
        >
          {t(locale, "shareDlg.tabPeople")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "links"}
          className={tab === "links" ? "gal-tab gal-tab--active" : "gal-tab"}
          onClick={() => {
            setTab("links");
            setConfirmRowId(null);
          }}
          data-testid="share-tab-links"
        >
          {t(locale, "shareDlg.tabLinks")}
        </button>
      </div>

      {/* People Tab */}
      {tab === "people" && (
        <div className="gal-stack-16" role="tabpanel" data-testid="share-panel-people">
          <form className="gal-share-create-row" onSubmit={(e) => void handleCreateInvitation(e)}>
            <GalInput
              label={t(locale, "shareDlg.nameOrNote")}
              value={inviteLabel}
              maxLength={80}
              error={inviteError}
              onChange={(e) => {
                setInviteLabel(e.target.value);
                if (inviteError) setInviteError(null);
              }}
              data-testid="share-invite-label-input"
            />
            <GalButton
              type="submit"
              variant="primary"
              loading={creatingInvite}
              loadingLabel={t(locale, "shareDlg.creating")}
              data-testid="share-create-invite-btn"
            >
              {t(locale, "shareDlg.createInvitation")}
            </GalButton>
          </form>

          {createdInviteUrl && (
            <div className="gal-share-onetime" data-testid="share-created-invite-box">
              <div className="gal-share-copy-row">
                <input
                  type="text"
                  dir="ltr"
                  readOnly
                  aria-label={t(locale, "shareDlg.invitationLinkLabel")}
                  value={createdInviteUrl}
                  className="gal-input"
                  onFocus={(e) => e.currentTarget.select()}
                  data-testid="share-created-invite-input"
                />
                <GalButton
                  variant="secondary"
                  onClick={() => void handleCopy(createdInviteUrl)}
                  data-testid="share-copy-invite-btn"
                >
                  {t(locale, "shareDlg.copy")}
                </GalButton>
              </div>
              <p className="gal-small">{t(locale, "shareDlg.inviteCopyNotice")}</p>
            </div>
          )}

          {!peopleLoading && people.length === 0 ? (
            <p className="gal-body-muted" data-testid="share-people-empty">
              {t(locale, "shareDlg.peopleEmpty")}
            </p>
          ) : (
            <div className="gal-list" data-testid="share-people-list">
              {people.map((item) => {
                const isConfirming = confirmRowId === item.id;
                const statusLabel =
                  item.status === "accepted"
                    ? t(locale, "shareDlg.statusAccepted")
                    : item.status === "expired"
                      ? t(locale, "shareDlg.statusExpired")
                      : t(locale, "shareDlg.statusPending");
                const actionLabel =
                  item.status === "accepted"
                    ? t(locale, "shareDlg.remove")
                    : t(locale, "shareDlg.revoke");

                return (
                  <div key={item.id} className="gal-list-row" data-testid={`share-person-row-${item.id}`}>
                    {isConfirming ? (
                      <div className="gal-inline-confirm">
                        <span className="gal-body">{t(locale, "shareDlg.revokeConfirm")}</span>
                        <div className="gal-inline-confirm-btns">
                          <GalButton
                            variant="secondary"
                            disabled={revokingId === item.id}
                            onClick={() => setConfirmRowId(null)}
                          >
                            {t(locale, "museums.cancel")}
                          </GalButton>
                          <GalButton
                            variant="danger"
                            loading={revokingId === item.id}
                            loadingLabel={t(locale, "shareDlg.revoking")}
                            onClick={() => void handleRevokePerson(item)}
                            data-testid="share-confirm-revoke-btn"
                          >
                            {t(locale, "shareDlg.revoke")}
                          </GalButton>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="gal-list-row-info">
                          <span className="gal-body gal-clamp-2" title={item.name ?? item.label}>
                            {item.status === "accepted" && item.name ? item.name : item.label}
                          </span>
                          {item.status === "accepted" && item.email && (
                            <span className="gal-small-muted" title={item.email}>
                              {truncateEmailMiddle(item.email, 28)}
                            </span>
                          )}
                          <span className="gal-status-tag">{statusLabel}</span>
                        </div>
                        <div className="gal-list-row-actions">
                          <GalButton
                            variant="text"
                            onClick={() => setConfirmRowId(item.id)}
                            data-testid={`share-revoke-person-${item.id}`}
                          >
                            {actionLabel}
                          </GalButton>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Links Tab */}
      {tab === "links" && (
        <div className="gal-stack-16" role="tabpanel" data-testid="share-panel-links">
          <form className="gal-share-create-row" onSubmit={(e) => void handleCreateLink(e)}>
            <GalSelect
              label={t(locale, "shareDlg.expires")}
              value={expiryChoice}
              onChange={(e) => setExpiryChoice(e.target.value as ShareExpiryChoice)}
              options={[
                { value: "1d", label: t(locale, "shareDlg.exp1d") },
                { value: "7d", label: t(locale, "shareDlg.exp7d") },
                { value: "30d", label: t(locale, "shareDlg.exp30d") },
                { value: "never", label: t(locale, "shareDlg.expNever") },
              ]}
              data-testid="share-expiry-select"
            />
            <GalButton
              type="submit"
              variant="primary"
              loading={creatingLink}
              loadingLabel={t(locale, "shareDlg.creating")}
              disabled={links.length >= maxActiveLinks}
              data-testid="share-create-link-btn"
            >
              {t(locale, "shareDlg.createLink")}
            </GalButton>
          </form>

          {linkError && <GalNotice tone="error">{linkError}</GalNotice>}

          {createdShareUrl && (
            <div className="gal-share-onetime" data-testid="share-created-link-box">
              <div className="gal-share-copy-row">
                <input
                  type="text"
                  dir="ltr"
                  readOnly
                  aria-label={t(locale, "shareDlg.shareLinkLabel")}
                  value={createdShareUrl}
                  className="gal-input"
                  onFocus={(e) => e.currentTarget.select()}
                  data-testid="share-created-link-input"
                />
                <GalButton
                  variant="secondary"
                  onClick={() => void handleCopy(createdShareUrl)}
                  data-testid="share-copy-link-btn"
                >
                  {t(locale, "shareDlg.copy")}
                </GalButton>
              </div>
              <p className="gal-small">{t(locale, "shareDlg.linkCopyNotice")}</p>
            </div>
          )}

          {!linksLoading && links.length === 0 ? (
            <p className="gal-body-muted" data-testid="share-links-empty">
              {t(locale, "shareDlg.linksEmpty")}
            </p>
          ) : (
            <div className="gal-list" data-testid="share-links-list">
              {links.map((link) => {
                const isConfirming = confirmRowId === link.id;
                return (
                  <div key={link.id} className="gal-list-row" data-testid={`share-link-row-${link.id}`}>
                    {isConfirming ? (
                      <div className="gal-inline-confirm">
                        <span className="gal-body">{t(locale, "shareDlg.revokeConfirm")}</span>
                        <div className="gal-inline-confirm-btns">
                          <GalButton
                            variant="secondary"
                            disabled={revokingId === link.id}
                            onClick={() => setConfirmRowId(null)}
                          >
                            {t(locale, "museums.cancel")}
                          </GalButton>
                          <GalButton
                            variant="danger"
                            loading={revokingId === link.id}
                            loadingLabel={t(locale, "shareDlg.revoking")}
                            onClick={() => void handleRevokeLink(link.id)}
                            data-testid="share-confirm-revoke-btn"
                          >
                            {t(locale, "shareDlg.revoke")}
                          </GalButton>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="gal-list-row-info">
                          <span className="gal-body">
                            {t(locale, "shareDlg.createdDate", {
                              date: formatGalleryDate(link.createdAt, locale),
                            })}
                          </span>
                          <span className="gal-small-muted">
                            {link.expiresAt
                              ? t(locale, "shareDlg.expiresDate", {
                                  date: formatGalleryDate(link.expiresAt, locale),
                                })
                              : t(locale, "shareDlg.noExpiry")}
                          </span>
                        </div>
                        <div className="gal-list-row-actions">
                          <GalButton
                            variant="text"
                            onClick={() => setConfirmRowId(link.id)}
                            data-testid={`share-revoke-link-${link.id}`}
                          >
                            {t(locale, "shareDlg.revoke")}
                          </GalButton>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </GalDialog>
  );
}
