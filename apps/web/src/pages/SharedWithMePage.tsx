import { useCallback, useEffect, useState } from "react";
import { Ellipsis, Image as ImageIcon } from "lucide-react";
import { t } from "@our-museum/ui";
import {
  GalButton,
  GalDialog,
  GalIconButton,
  GalMenu,
  useGalToast,
} from "../gallery-ui/primitives.js";
import { getApiBaseUrl } from "../lib/endpoints.js";
import {
  leaveSharedMuseum,
  listSharedMuseums,
  type SharedMuseumListItem,
} from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";

function SharedCover({ coverUrl, alt }: { coverUrl: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  return (
    <div className="gal-card-media">
      {coverUrl && !failed ? (
        <img
          src={coverUrl}
          alt={alt}
          className="gal-card-img"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <ImageIcon size={20} strokeWidth={1.5} aria-hidden="true" />
      )}
    </div>
  );
}

/**
 * Section 8.5 Shared with me (`/shared`).
 */
export function SharedWithMePage() {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const setPendingMuseumTitle = useAppStore((s) => s.setPendingMuseumTitle);
  const { showSuccess, showError } = useGalToast();

  const [museums, setMuseums] = useState<SharedMuseumListItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [leaveTarget, setLeaveTarget] = useState<SharedMuseumListItem | null>(null);
  const [leaving, setLeaving] = useState(false);

  const fetchList = useCallback(async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    const res = await listSharedMuseums(apiBase);
    if (res.ok) {
      setMuseums(res.museums);
      setStatus("ready");
    } else if (res.status !== 401) {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleConfirmLeave = async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase || !leaveTarget || leaving) return;
    setLeaving(true);
    const res = await leaveSharedMuseum(apiBase, leaveTarget.id);
    setLeaving(false);
    if (res.ok) {
      setMuseums((prev) => prev.filter((item) => item.id !== leaveTarget.id));
      setLeaveTarget(null);
      showSuccess(t(locale, "shared.leftToast"));
    } else {
      showError(t(locale, "errors.serverErrorTitle"));
    }
  };

  return (
    <div className="gal-page" data-testid="shared-with-me-page">
      <div className="gal-container">
        <div className="gal-page-head">
          <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
            {t(locale, "shared.title")}
          </h1>
        </div>

        {status === "loading" && (
          <div className="gal-museum-grid" aria-label={t(locale, "museums.loading")}>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="gal-museum-card" aria-hidden="true">
                <div className="gal-skeleton-frame" />
                <div className="gal-skeleton-title" />
                <div className="gal-skeleton-meta" />
              </div>
            ))}
          </div>
        )}

        {status === "error" && (
          <div className="gal-empty-block" data-testid="shared-error-state">
            <p className="gal-body">{t(locale, "shared.loadError")}</p>
            <GalButton variant="secondary" onClick={() => void fetchList()}>
              {t(locale, "museums.tryAgain")}
            </GalButton>
          </div>
        )}

        {status === "ready" && museums.length === 0 && (
          <div className="gal-empty-block" data-testid="shared-empty-state">
            <p className="gal-body-muted">{t(locale, "shared.empty")}</p>
          </div>
        )}

        {status === "ready" && museums.length > 0 && (
          <div className="gal-museum-grid" data-testid="shared-grid">
            {museums.map((m) => {
              const museumHref = `/museums/${encodeURIComponent(m.id)}`;
              return (
                <article
                  key={m.id}
                  className="gal-museum-card"
                  data-testid={`shared-card-${m.id}`}
                >
                  <a
                    href={museumHref}
                    className="gal-card-frame-link"
                    aria-label={m.title}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      setPendingMuseumTitle(m.title);
                      navigate(museumHref);
                    }}
                  >
                    <div className="gal-card-frame">
                      <SharedCover coverUrl={m.coverUrl} alt={m.title} />
                    </div>
                  </a>

                  <div className="gal-card-label">
                    <div className="gal-card-label-text">
                      <a
                        href={museumHref}
                        className="gal-card-title-link"
                        title={m.title}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          navigate(museumHref);
                        }}
                      >
                        <h2 className="gal-title-card">{m.title}</h2>
                      </a>
                      <p className="gal-small-muted gal-clamp-2" title={m.ownerName}>
                        {t(locale, "shared.sharedBy", { name: m.ownerName })}
                      </p>
                    </div>

                    <GalMenu
                      menuLabel={t(locale, "museums.menuLabel")}
                      testId={`shared-menu-${m.id}`}
                      trigger={({ onClick, buttonRef, ariaProps }) => (
                        <GalIconButton
                          buttonRef={buttonRef}
                          label={t(locale, "museums.menuLabel")}
                          icon={<Ellipsis size={20} strokeWidth={1.5} aria-hidden="true" />}
                          onClick={onClick}
                          data-testid={`shared-menu-btn-${m.id}`}
                          {...ariaProps}
                        />
                      )}
                      items={[
                        {
                          id: "open",
                          label: t(locale, "shared.menuOpen"),
                          onSelect: () => {
                            setPendingMuseumTitle(m.title);
                            navigate(museumHref);
                          },
                        },
                        {
                          id: "leave",
                          label: t(locale, "shared.menuLeave"),
                          danger: true,
                          onSelect: () => setLeaveTarget(m),
                        },
                      ]}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <GalDialog
        open={leaveTarget !== null}
        onClose={() => setLeaveTarget(null)}
        title={t(locale, "shared.leaveTitle")}
        closeLabel={t(locale, "shareDlg.close")}
        testId="leave-shared-dialog"
        footer={
          <>
            <GalButton
              variant="secondary"
              disabled={leaving}
              onClick={() => setLeaveTarget(null)}
            >
              {t(locale, "museums.cancel")}
            </GalButton>
            <GalButton
              variant="danger"
              loading={leaving}
              loadingLabel={t(locale, "shared.leaving")}
              onClick={() => void handleConfirmLeave()}
              data-testid="leave-shared-confirm-btn"
            >
              {t(locale, "shared.menuLeave")}
            </GalButton>
          </>
        }
      >
        <p className="gal-body">{t(locale, "shared.leaveBody")}</p>
      </GalDialog>
    </div>
  );
}
