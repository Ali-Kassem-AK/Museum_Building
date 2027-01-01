import { useCallback, useEffect, useState } from "react";
import { Ellipsis, Image as ImageIcon, Plus } from "lucide-react";
import { t } from "@our-museum/ui";
import { GalButton, GalIconButton, GalMenu } from "../gallery-ui/primitives.js";
import { formatGalleryDate } from "../gallery-ui/textFormat.js";
import { getApiBaseUrl } from "../lib/endpoints.js";
import { listOwnedMuseums, type OwnedMuseumListItem } from "../lib/museumApiClient.js";
import { useAppStore } from "../store.js";
import { DeleteMuseumDialog, RenameMuseumDialog, ShareMuseumDialog } from "./MuseumDialogs.js";

function MuseumCover({
  coverUrl,
  alt,
}: {
  coverUrl: string | null;
  alt: string;
}) {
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
 * Section 8.2 Dashboard (`/museums`) + Ruling #6 (`Edit` right after `Open`).
 */
export function MuseumsDashboardPage() {
  const locale = useAppStore((s) => s.locale);
  const navigate = useAppStore((s) => s.navigate);
  const setPendingMuseumTitle = useAppStore((s) => s.setPendingMuseumTitle);

  const [museums, setMuseums] = useState<OwnedMuseumListItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  const [shareTargetId, setShareTargetId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<OwnedMuseumListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OwnedMuseumListItem | null>(null);

  const fetchList = useCallback(async () => {
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    const res = await listOwnedMuseums(apiBase);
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

  const handleOpenMuseum = (id: string, title?: string) => {
    setPendingMuseumTitle(title ?? null);
    navigate(`/museums/${encodeURIComponent(id)}`);
  };
  const handleEditMuseum = (id: string) => navigate(`/museums/${encodeURIComponent(id)}/edit`);

  return (
    <div className="gal-page" data-testid="museums-dashboard-page">
      <div className="gal-container">
        <div className="gal-page-head">
          <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
            {t(locale, "museums.title")}
          </h1>
          {!(status === "ready" && museums.length === 0) && (
            <GalButton
              variant="primary"
              className="gal-page-head-cta"
              leadingIcon={<Plus size={20} strokeWidth={1.5} aria-hidden="true" />}
              onClick={() => navigate("/create")}
              data-testid="dashboard-new-museum-btn"
            >
              {t(locale, "museums.newMuseum")}
            </GalButton>
          )}
        </div>

        {/* Loading state: 6 static --line blocks in card shape, no shimmer */}
        {status === "loading" && (
          <div
            className="gal-museum-grid"
            aria-label={t(locale, "museums.loading")}
            data-testid="museums-loading-grid"
          >
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="gal-museum-card" aria-hidden="true">
                <div className="gal-skeleton-frame" />
                <div className="gal-skeleton-title" />
                <div className="gal-skeleton-meta" />
              </div>
            ))}
          </div>
        )}

        {/* Error state */}
        {status === "error" && (
          <div className="gal-empty-block" data-testid="museums-error-state">
            <p className="gal-body">{t(locale, "museums.loadError")}</p>
            <GalButton
              variant="secondary"
              onClick={() => void fetchList()}
              data-testid="museums-retry-btn"
            >
              {t(locale, "museums.tryAgain")}
            </GalButton>
          </div>
        )}

        {/* Empty state */}
        {status === "ready" && museums.length === 0 && (
          <div className="gal-empty-block" data-testid="museums-empty-state">
            <h2 className="gal-title-section">{t(locale, "museums.emptyTitle")}</h2>
            <p className="gal-body-muted">{t(locale, "museums.emptyBody")}</p>
            <div className="gal-mt-12">
              <GalButton
                variant="primary"
                leadingIcon={<Plus size={20} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => navigate("/create")}
                data-testid="empty-new-museum-btn"
              >
                {t(locale, "museums.newMuseum")}
              </GalButton>
            </div>
          </div>
        )}

        {/* Grid of framed gallery works */}
        {status === "ready" && museums.length > 0 && (
          <div className="gal-museum-grid" data-testid="museums-grid">
            {museums.map((m) => {
              const museumHref = `/museums/${encodeURIComponent(m.id)}`;
              return (
                <article
                  key={m.id}
                  className="gal-museum-card"
                  data-testid={`museum-card-${m.id}`}
                >
                  <a
                    href={museumHref}
                    className="gal-card-frame-link"
                    aria-label={m.title}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      handleOpenMuseum(m.id, m.title);
                    }}
                  >
                    <div className="gal-card-frame">
                      <MuseumCover coverUrl={m.coverUrl} alt={m.title} />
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
                          handleOpenMuseum(m.id, m.title);
                        }}
                      >
                        <h2 className="gal-title-card">{m.title}</h2>
                      </a>
                      <p className="gal-small-muted">
                        {t(locale, "museums.updated", {
                          date: formatGalleryDate(m.updatedAt, locale),
                        })}
                      </p>
                    </div>

                    <GalMenu
                      menuLabel={t(locale, "museums.menuLabel")}
                      testId={`museum-menu-${m.id}`}
                      trigger={({ onClick, buttonRef, ariaProps }) => (
                        <GalIconButton
                          buttonRef={buttonRef}
                          label={t(locale, "museums.menuLabel")}
                          icon={<Ellipsis size={20} strokeWidth={1.5} aria-hidden="true" />}
                          onClick={onClick}
                          data-testid={`museum-menu-btn-${m.id}`}
                          {...ariaProps}
                        />
                      )}
                      items={[
                        {
                          id: "open",
                          label: t(locale, "museums.menuOpen"),
                          testId: `museum-action-open-${m.id}`,
                          onSelect: () => handleOpenMuseum(m.id, m.title),
                        },
                        {
                          id: "edit",
                          label: t(locale, "museums.menuEdit"),
                          testId: `museum-action-edit-${m.id}`,
                          onSelect: () => handleEditMuseum(m.id),
                        },
                        {
                          id: "share",
                          label: t(locale, "museums.menuShare"),
                          testId: `museum-action-share-${m.id}`,
                          onSelect: () => setShareTargetId(m.id),
                        },
                        {
                          id: "rename",
                          label: t(locale, "museums.menuRename"),
                          testId: `museum-action-rename-${m.id}`,
                          onSelect: () => setRenameTarget(m),
                        },
                        {
                          id: "delete",
                          label: t(locale, "museums.menuDelete"),
                          danger: true,
                          testId: `museum-action-delete-${m.id}`,
                          onSelect: () => setDeleteTarget(m),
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

      <ShareMuseumDialog
        open={shareTargetId !== null}
        locale={locale}
        museumId={shareTargetId}
        onClose={() => setShareTargetId(null)}
      />

      <RenameMuseumDialog
        open={renameTarget !== null}
        locale={locale}
        museumId={renameTarget?.id ?? null}
        currentName={renameTarget?.title ?? ""}
        onClose={() => setRenameTarget(null)}
        onRenamed={(id, nextTitle, nextUpdatedAt) => {
          setMuseums((prev) =>
            prev
              .map((item) =>
                item.id === id ? { ...item, title: nextTitle, updatedAt: nextUpdatedAt } : item,
              )
              .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
          );
        }}
      />

      <DeleteMuseumDialog
        open={deleteTarget !== null}
        locale={locale}
        museumId={deleteTarget?.id ?? null}
        museumName={deleteTarget?.title ?? ""}
        onClose={() => setDeleteTarget(null)}
        onDeleted={(id) => {
          setMuseums((prev) => prev.filter((item) => item.id !== id));
        }}
      />
    </div>
  );
}
