import { formatStorageSize, type Locale, type ProjectStorageSummary } from "@our-museum/shared";
import { Button, Card, InlineAlert, Placard, ProgressBar, t } from "@our-museum/ui";

export interface PrivateStoragePanelProps {
  locale: Locale;
  summary: ProjectStorageSummary | null;
  loading?: boolean;
  exhausted?: boolean;
  onRefresh?: () => void;
}

/**
 * Quiet Private Gallery (D32) live storage balance panel.
 * Always renders authoritative backend usage, remaining available capacity,
 * shared project budget, and current museum footprint (never hardcoded numbers).
 */
export function PrivateStoragePanel({
  locale,
  summary,
  loading = false,
  exhausted = false,
  onRefresh,
}: PrivateStoragePanelProps) {
  const usedPct =
    summary && summary.effectiveBudgetBytes > 0
      ? Math.min(100, Math.round((summary.projectUsedBytes / summary.effectiveBudgetBytes) * 100))
      : 0;

  const isFull =
    exhausted ||
    (summary !== null &&
      summary.effectiveBudgetBytes > 0 &&
      summary.projectRemainingBytes <= 0);

  return (
    <Card className="om-storage-card" testId="private-storage-panel">
      <div className="om-storage-head">
        <div className="om-storage-head-copy">
          <Placard label={t(locale, "share.storagePlacard")} />
          <h3 className="om-h3">{t(locale, "share.storageTitle")}</h3>
          <p className="om-small om-share-muted">{t(locale, "share.storageSubtitle")}</p>
        </div>
        {onRefresh && (
          <Button
            variant="ghost"
            size="sm"
            disabled={loading}
            data-testid="storage-refresh-btn"
            onClick={onRefresh}
          >
            {t(locale, "share.storageRefreshBtn")}
          </Button>
        )}
      </div>

      {loading && !summary && (
        <p className="om-small om-share-muted" role="status" data-testid="storage-loading-text">
          {t(locale, "share.storageLoading")}
        </p>
      )}

      {!loading && !summary && (
        <p className="om-small om-share-muted" data-testid="storage-unavailable-text">
          {t(locale, "share.storageUnavailable")}
        </p>
      )}

      {summary && (
        <div className="om-storage-body">
          <div className="om-storage-metrics om-tabular">
            <span className="om-storage-metric-used" data-testid="storage-used-value">
              {t(locale, "share.storageUsed", {
                used: formatStorageSize(summary.projectUsedBytes),
              })}
            </span>
            <span className="om-storage-metric-avail" data-testid="storage-available-value">
              {t(locale, "share.storageAvailable", {
                available: formatStorageSize(summary.projectRemainingBytes),
              })}
            </span>
          </div>

          <ProgressBar
            value={usedPct}
            label={t(locale, "share.storageTitle")}
          />

          <div className="om-storage-meta om-small om-tabular om-share-muted">
            <span data-testid="storage-budget-value">
              {t(locale, "share.storageBudget", {
                budget: formatStorageSize(summary.effectiveBudgetBytes),
              })}
            </span>
            {typeof summary.museumUsedBytes === "number" && (
              <span data-testid="storage-museum-value">
                {t(locale, "share.storageThisMuseum", {
                  size: formatStorageSize(summary.museumUsedBytes),
                })}
              </span>
            )}
          </div>

          {summary.projectPendingDeletionBytes > 0 && (
            <p className="om-small om-share-muted" data-testid="storage-pending-delete-note">
              {t(locale, "share.storagePendingDeleteNote", {
                pending: formatStorageSize(summary.projectPendingDeletionBytes),
              })}
            </p>
          )}

          {summary.clampedByFreeTier && (
            <p className="om-small om-share-muted" data-testid="storage-clamped-note">
              {t(locale, "share.storageClampedNote", {
                effective: formatStorageSize(summary.effectiveBudgetBytes),
                target: formatStorageSize(summary.requestedTargetBytes),
              })}
            </p>
          )}

          {isFull && (
            <InlineAlert tone="danger" testId="storage-exhausted-alert">
              {t(locale, "share.storageFullBody", {
                used: formatStorageSize(summary.projectUsedBytes),
                budget: formatStorageSize(summary.effectiveBudgetBytes),
                available: formatStorageSize(summary.projectRemainingBytes),
              })}
            </InlineAlert>
          )}
        </div>
      )}
    </Card>
  );
}
