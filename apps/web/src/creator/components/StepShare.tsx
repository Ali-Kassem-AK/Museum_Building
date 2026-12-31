import { useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Share2 } from "lucide-react";
import { formatUploadMb, type Locale, type MuseumLayout } from "@our-museum/shared";
import {
  Button,
  Card,
  InlineAlert,
  InvitationSeal,
  MatFrame,
  Placard,
  ProgressBar,
  formatNumber,
  formatPlural,
  t,
  type MessageKey,
} from "@our-museum/ui";
import type {
  PublishUploadItemState,
  RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import type { CreatorDraft } from "../creatorDraft.js";
import { getThemePackById } from "../themeCatalog.js";
import { PhotoAiPrivacySection } from "./PhotoAiPrivacySection.js";

export type PublishPhaseState =
  | { status: "idle" }
  | { status: "waking" }
  | {
      status: "publishing";
      done: number;
      total: number;
      items?: readonly PublishUploadItemState[];
    }
  | {
      status: "error";
      messageKey:
        | "share.errGeneric"
        | "share.errMissingMedia"
        | "share.errRecoveryFailed"
        | "share.errStorageRequired"
        | "share.errFileTooLarge"
        | "share.errQuotaExceeded"
        | "share.errCancelled"
        | "share.errNoApi";
      items?: readonly PublishUploadItemState[];
    }
  | { status: "deleted" };

export interface StepShareProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  thumbUrls?: Readonly<Record<string, string>>;
  usingMemoryFallback?: boolean;
  onWalkIn3D: () => void;
  onOpenCharacterCustomizer?: () => void;
  apiAvailable?: boolean;
  remotePublish?: RemotePublishRecord | null;
  publishState?: PublishPhaseState;
  publishCount?: number;
  onPublishSave?: () => void;
  onCancelPublish?: () => void;
  onOpenShareDialog?: () => void;
  onOpenViewer?: (museumId: string) => void;
  onOpenDeleteDialog?: () => void;
  photoAiConsent?: boolean;
  onChangePhotoAiConsent?: (enabled: boolean) => void;
}

export type StepPreviewProps = StepShareProps;

function uploadItemErrorKey(errorCode?: string): MessageKey {
  if (errorCode === "PROJECT_STORAGE_EXHAUSTED" || errorCode === "MUSEUM_QUOTA_EXCEEDED") {
    return "share.errQuotaExceeded";
  }
  if (errorCode === "FILE_TOO_LARGE") {
    return "share.errFileTooLarge";
  }
  if (errorCode === "CANCELLED") {
    return "share.errCancelled";
  }
  return "share.errGeneric";
}

export function PublishUploadProgressList({
  locale,
  items,
  onRetry,
}: {
  locale: Locale;
  items: readonly PublishUploadItemState[];
  onRetry?: () => void;
}) {
  if (items.length === 0) return null;

  return (
    <div
      className="om-upload-list"
      data-testid="publish-upload-list"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => {
        const sentLabel = formatUploadMb(item.bytesSent, item.totalBytes);
        const totalLabel = formatUploadMb(item.totalBytes, item.totalBytes);
        const ofLabel = t(locale, "share.uploadOf");
        const pctText = `${item.percent}%`;

        const statusLabel =
          item.status === "done"
            ? t(locale, "share.uploadStatusDone")
            : item.status === "processing"
              ? t(locale, "share.uploadStatusProcessing")
              : item.status === "failed"
                ? t(locale, "share.uploadStatusFailed")
                : t(locale, "share.uploadStatusUploading");

        return (
          <div
            key={item.mediaId}
            className="om-upload-item"
            data-status={item.status}
            data-testid={`upload-item-${item.mediaId}`}
          >
            <div className="om-upload-item-head">
              <span className="om-upload-item-name" dir="auto" title={item.fileName}>
                {item.fileName}
              </span>
              <span
                className={`om-upload-item-status om-upload-item-status--${item.status}`}
                data-testid={`upload-item-status-${item.mediaId}`}
              >
                {item.status === "done" && (
                  <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
                {item.status === "failed" && (
                  <CircleAlert size={16} strokeWidth={1.5} aria-hidden="true" />
                )}
                <span>{statusLabel}</span>
              </span>
            </div>

            <ProgressBar
              value={item.status === "processing" ? undefined : item.percent}
              label={`${item.fileName}: ${statusLabel} ${pctText}`}
            />

            <div className="om-upload-item-meta om-small om-tabular">
              <span className="om-upload-item-bytes" data-testid={`upload-item-bytes-${item.mediaId}`}>
                <bdi dir="ltr">{sentLabel}</bdi> {ofLabel} <bdi dir="ltr">{totalLabel}</bdi>
              </span>
              <span dir="ltr" data-testid={`upload-item-pct-${item.mediaId}`}>{pctText}</span>
            </div>

            {item.status === "failed" && (
              <div className="om-upload-item-error-row" role="alert">
                <p
                  className="om-small om-upload-item-error-text"
                  data-testid={`upload-item-error-${item.mediaId}`}
                >
                  {t(locale, uploadItemErrorKey(item.errorCode))}
                </p>
                {onRetry && (
                  <Button
                    variant="secondary"
                    size="md"
                    data-testid={`retry-upload-item-${item.mediaId}`}
                    onClick={onRetry}
                  >
                    {t(locale, "share.uploadRetryItem")}
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Step 7: Save & Share (No passcodes; uses account-owned museum persistence + Section 8.4 Share dialog).
 * Zero storage capacity, budget, available space, or backend details are exposed anywhere.
 */
export function StepShare({
  locale,
  draft,
  layout,
  thumbUrls,
  usingMemoryFallback = false,
  onWalkIn3D,
  onOpenCharacterCustomizer,
  apiAvailable = false,
  remotePublish = null,
  publishState = { status: "idle" },
  publishCount = 0,
  onPublishSave,
  onCancelPublish,
  onOpenShareDialog,
  onOpenViewer,
  onOpenDeleteDialog,
  photoAiConsent = false,
  onChangePhotoAiConsent,
}: StepShareProps) {
  const theme = getThemePackById(draft.themeId);
  const themeName = locale === "ar" ? theme.name.ar ?? theme.name.en : theme.name.en;

  const photoCount = draft.artworks.filter((a) => a.kind === "image").length;
  const videoCount = draft.artworks.filter((a) => a.kind === "video").length;
  const roomCount = layout.rooms.length;

  const firstPlaced = draft.artworks.find((a) => a.slotId !== null) ?? draft.artworks[0] ?? null;
  const coverThumb = firstPlaced && thumbUrls ? thumbUrls[firstPlaced.mediaId] : undefined;
  const coverSrc = coverThumb ?? `/themes/${draft.themeId}/preview.webp`;

  const [publishSlow, setPublishSlow] = useState(false);
  const animatedPublishRef = useRef<number>(0);

  const isBusy = publishState.status === "waking" || publishState.status === "publishing";
  const isSavedRemotely = Boolean(remotePublish?.museumId);
  const shouldAnimateSeal = publishCount > 0 && publishCount !== animatedPublishRef.current;

  useEffect(() => {
    if (publishCount > 0 && isSavedRemotely) {
      const id = window.setTimeout(() => {
        animatedPublishRef.current = publishCount;
      }, 720);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [publishCount, isSavedRemotely]);

  useEffect(() => {
    if (!isBusy) {
      setPublishSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setPublishSlow(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [isBusy]);

  const summaryCounts = [
    formatPlural(locale, photoCount, {
      one: t(locale, "creator.countPhotoOne", { count: formatNumber(locale, photoCount) }),
      other: t(locale, "creator.countPhotoOther", { count: formatNumber(locale, photoCount) }),
    }),
    formatPlural(locale, videoCount, {
      one: t(locale, "creator.countVideoOne", { count: formatNumber(locale, videoCount) }),
      other: t(locale, "creator.countVideoOther", { count: formatNumber(locale, videoCount) }),
    }),
    formatPlural(locale, roomCount, {
      one: t(locale, "share.summaryRoomsOne", { count: formatNumber(locale, roomCount) }),
      other: t(locale, "share.summaryRoomsOther", { count: formatNumber(locale, roomCount) }),
    }),
  ].join(" · ");

  const uploadItems: readonly PublishUploadItemState[] =
    publishState.status === "publishing" || publishState.status === "error"
      ? (publishState.items ?? [])
      : [];
  const hasFailedUploadItem = uploadItems.some((item) => item.status === "failed");

  const wakingText = publishState.status === "waking" ? t(locale, "share.waking") : null;

  return (
    <div className="om-share-step" data-testid="step-preview">
      {/* 1. Summary Card */}
      <Card className="om-share-summary-card">
        <div className="om-share-summary-grid">
          <MatFrame className="om-share-cover-mat" innerClassName="om-share-cover-inner">
            <img
              src={coverSrc}
              alt={draft.title.trim() || themeName}
              decoding="async"
              className="om-share-cover-img"
            />
          </MatFrame>

          <div className="om-share-summary-copy">
            <Placard label={t(locale, "share.summaryPlacard")} />
            <h2 className="om-h2">
              {draft.title.trim() || t(locale, "landing.draftUntitled")}
            </h2>
            <p className="om-small om-tabular om-share-muted">{summaryCounts}</p>
            <p className="om-small om-share-muted">
              {themeName} ·{" "}
              {usingMemoryFallback
                ? t(locale, "creator.savedMemoryOnly")
                : t(locale, "creator.previewLocalOnly")}
            </p>
            <div className="om-share-summary-actions">
              <Button
                variant="secondary"
                size="md"
                data-testid="creator-walk-3d-btn"
                onClick={onWalkIn3D}
              >
                {t(locale, "creator.walkIn3d")}
              </Button>
              {onOpenCharacterCustomizer && (
                <Button
                  variant="ghost"
                  size="md"
                  data-testid="creator-character-btn"
                  onClick={onOpenCharacterCustomizer}
                >
                  {t(locale, "avatar.yourCharacter")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* 2. Save & Share Card */}
      {onPublishSave && (
        <Card className="om-share-card" testId="share-publish-card">
          <div className="om-share-card-head">
            <h3 className="om-h3">{t(locale, "share.cardTitle")}</h3>
            <p className="om-small om-share-muted">{t(locale, "share.cardSubtitle")}</p>
          </div>

          {!apiAvailable && (
            <InlineAlert tone="warning" testId="share-no-api-notice">
              {t(locale, "share.errNoApi")}
            </InlineAlert>
          )}

          {apiAvailable && (
            <div className="om-share-controls">
              <div className="om-share-publish-row">
                <div className="om-share-publish-actions">
                  <Button
                    variant={isSavedRemotely ? "secondary" : "primary"}
                    size="lg"
                    loading={isBusy}
                    disabled={isBusy}
                    data-testid="share-publish-btn"
                    onClick={onPublishSave}
                  >
                    {isSavedRemotely
                      ? t(locale, "creator.updateMuseumBtn")
                      : t(locale, "creator.saveMuseumBtn")}
                  </Button>

                  {isBusy && onCancelPublish && (
                    <Button
                      variant="ghost"
                      size="md"
                      data-testid="share-cancel-btn"
                      onClick={onCancelPublish}
                    >
                      {t(locale, "share.cancelUploadBtn")}
                    </Button>
                  )}
                </div>

                {wakingText && (
                  <div className="om-share-progress-block" role="status" aria-live="polite">
                    <ProgressBar label={wakingText} />
                    <p className="om-small om-share-muted">{wakingText}</p>
                  </div>
                )}

                {uploadItems.length > 0 && (
                  <PublishUploadProgressList
                    locale={locale}
                    items={uploadItems}
                    onRetry={onPublishSave}
                  />
                )}

                {isBusy && publishSlow && (
                  <p className="om-small om-share-muted" data-testid="share-slow-notice">
                    {t(locale, "status.takingLonger")}
                  </p>
                )}
              </div>

              {publishState.status === "error" && !hasFailedUploadItem && (
                <InlineAlert
                  tone="danger"
                  testId="share-error-banner"
                  actionLabel={t(locale, "share.retryBtn")}
                  actionTestId="share-retry-btn"
                  onAction={onPublishSave}
                >
                  {t(locale, publishState.messageKey)}
                </InlineAlert>
              )}

              {publishState.status === "deleted" && (
                <InlineAlert tone="success" testId="share-deleted-banner">
                  {t(locale, "share.deletedMsg")}
                </InlineAlert>
              )}

              {isSavedRemotely && remotePublish && !isBusy && publishState.status !== "error" && (
                <div
                  className="om-share-active om-share-divider om-share-reveal"
                  data-testid="share-active-panel"
                >
                  <div className="om-share-invitation-header">
                    <InvitationSeal animate={shouldAnimateSeal} testId="share-invitation-seal" />
                    <Placard label={t(locale, "guest.invitationPlacard")} />
                    <h3 className="om-h2">
                      {draft.title.trim() || remotePublish.title || t(locale, "landing.draftUntitled")}
                    </h3>
                    <p className="om-small om-share-muted">{t(locale, "creator.savedToAccountMsg")}</p>
                  </div>

                  <div className="om-share-active-actions">
                    {onOpenShareDialog && (
                      <Button
                        variant="primary"
                        size="lg"
                        leadingIcon={<Share2 size={16} strokeWidth={1.5} aria-hidden="true" />}
                        data-testid="share-open-dialog-btn"
                        onClick={onOpenShareDialog}
                      >
                        {t(locale, "creator.openShareDialog")}
                      </Button>
                    )}

                    {onOpenViewer && (
                      <Button
                        variant="secondary"
                        size="md"
                        data-testid="share-open-viewer-btn"
                        onClick={() => onOpenViewer(remotePublish.museumId)}
                      >
                        {t(locale, "creator.openViewerBtn")}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* 3. Privacy Section */}
      <section className="om-share-privacy" aria-labelledby="share-privacy-heading">
        <Placard label={t(locale, "share.privacyPlacard")} />
        <h3 id="share-privacy-heading" className="om-h3">
          {t(locale, "share.privacyHeading")}
        </h3>
        <p className="om-small om-share-muted">{t(locale, "share.privacyBody")}</p>

        {onChangePhotoAiConsent && (
          <div className="om-share-privacy-consent">
            <PhotoAiPrivacySection
              locale={locale}
              photoAiConsent={photoAiConsent}
              onChangePhotoAiConsent={onChangePhotoAiConsent}
            />
          </div>
        )}
      </section>

      {/* 4. Danger Zone */}
      {isSavedRemotely && onOpenDeleteDialog && (
        <section className="om-share-danger" aria-labelledby="share-danger-heading">
          <Placard label={t(locale, "share.dangerPlacard")} />
          <h3 id="share-danger-heading" className="om-h3">
            {t(locale, "share.dangerHeading")}
          </h3>
          <p className="om-small om-share-muted">{t(locale, "share.dangerBody")}</p>

          <div className="om-share-danger-actions">
            <Button
              variant="danger-secondary"
              size="md"
              disabled={isBusy}
              data-testid="share-delete-btn"
              onClick={onOpenDeleteDialog}
            >
              {t(locale, "museums.deleteAction")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
