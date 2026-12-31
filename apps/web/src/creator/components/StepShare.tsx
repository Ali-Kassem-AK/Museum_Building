import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronUp, CircleAlert, Share2 } from "lucide-react";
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
  PublishUploadProgress,
  RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import type { CreatorDraft } from "../creatorDraft.js";
import { getThemePackById } from "../themeCatalog.js";
import { PhotoAiPrivacySection } from "./PhotoAiPrivacySection.js";

export type PublishPhaseState =
  | { status: "idle" }
  | { status: "waking" }
  | { status: "publishing"; progress: PublishUploadProgress | null }
  | { status: "done"; progress: PublishUploadProgress }
  | { status: "partial_failure"; progress: PublishUploadProgress }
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
  onRetryFailed?: () => void;
  onCancelPublish?: () => void;
  onOpenShareDialog?: () => void;
  onOpenViewer?: (museumId: string) => void;
  onOpenDeleteDialog?: () => void;
  photoAiConsent?: boolean;
  onChangePhotoAiConsent?: (enabled: boolean) => void;
}

export type StepPreviewProps = StepShareProps;

function failedFileErrorKey(errorCode?: string): MessageKey {
  if (errorCode === "PROJECT_STORAGE_EXHAUSTED" || errorCode === "MUSEUM_QUOTA_EXCEEDED") {
    return "share.errQuotaExceeded";
  }
  if (errorCode === "FILE_TOO_LARGE") {
    return "share.errFileTooLarge";
  }
  return "share.errFileFailed";
}

export function formatAllUploadedText(locale: Locale, count: number): string {
  return formatPlural(locale, count, {
    one: t(locale, "share.uploadAllDoneOne"),
    two: locale === "ar" ? t(locale, "share.uploadAllDoneTwo") : undefined,
    few: locale === "ar" ? t(locale, "share.uploadAllDoneFew") : undefined,
    many: locale === "ar" ? t(locale, "share.uploadAllDoneMany") : undefined,
    other: t(locale, "share.uploadAllDoneOther"),
  });
}

export function formatNotSavedText(locale: Locale, failedCount: number): string {
  return formatPlural(locale, failedCount, {
    one: t(locale, "share.uploadNotSavedOne"),
    two: locale === "ar" ? t(locale, "share.uploadNotSavedTwo") : undefined,
    few: locale === "ar" ? t(locale, "share.uploadNotSavedFew") : undefined,
    many: locale === "ar" ? t(locale, "share.uploadNotSavedMany") : undefined,
    other: t(locale, "share.uploadNotSavedOther"),
  });
}

export function formatToggleFailedFilesText(
  locale: Locale,
  failedCount: number,
  expanded: boolean,
): string {
  if (expanded) {
    return formatPlural(locale, failedCount, {
      one: t(locale, "share.hideFailedFilesOne"),
      two: locale === "ar" ? t(locale, "share.hideFailedFilesTwo") : undefined,
      other: t(locale, "share.hideFailedFilesOther"),
    });
  }
  return formatPlural(locale, failedCount, {
    one: t(locale, "share.showFailedFilesOne"),
    two: locale === "ar" ? t(locale, "share.showFailedFilesTwo") : undefined,
    other: t(locale, "share.showFailedFilesOther"),
  });
}

/**
 * Single compact upload panel for 1 file or 900 files.
 * - Never renders file names or per-file bars while uploading.
 * - Keeps screen-reader announcements throttled to meaningful milestones (start, 25/50/75%, processing, done, failure).
 * - Shows collapsed "Show failed files" disclosure and "Retry failed" when failures occur.
 */
export function CompactUploadPanel({
  locale,
  progress,
  slow = false,
  onCancel,
  onRetryFailed,
}: {
  locale: Locale;
  progress: PublishUploadProgress;
  slow?: boolean;
  onCancel?: () => void;
  onRetryFailed?: () => void;
}) {
  const [showFailedFiles, setShowFailedFiles] = useState(false);

  // Reset disclosure to collapsed whenever a new upload starts or failure count drops to 0
  useEffect(() => {
    if (progress.phase !== "partial_failure" || progress.failedCount === 0) {
      setShowFailedFiles(false);
    }
  }, [progress.phase, progress.failedCount]);

  // Coarse screen-reader announcements: ONLY on phase transitions or 25/50/75% milestones (never on every 1%)
  const [srAnnouncement, setSrAnnouncement] = useState("");
  const lastAnnouncedPhaseRef = useRef<string | null>(null);
  const lastAnnouncedBucketRef = useRef<number>(0);

  useEffect(() => {
    if (progress.phase === "uploading") {
      if (lastAnnouncedPhaseRef.current !== "uploading") {
        lastAnnouncedPhaseRef.current = "uploading";
        lastAnnouncedBucketRef.current = Math.floor(progress.percent / 25) * 25;
        setSrAnnouncement(t(locale, "share.uploadPanelTitle"));
        return;
      }
      const bucket = Math.floor(progress.percent / 25) * 25;
      if (bucket >= 25 && bucket <= 75 && bucket > lastAnnouncedBucketRef.current) {
        lastAnnouncedBucketRef.current = bucket;
        setSrAnnouncement(
          t(locale, "share.uploadSrMilestone", {
            percent: formatNumber(locale, bucket),
            done: formatNumber(locale, progress.uploadedFiles),
            total: formatNumber(locale, progress.totalFiles),
          }),
        );
      }
      return;
    }

    if (progress.phase === "processing" && lastAnnouncedPhaseRef.current !== "processing") {
      lastAnnouncedPhaseRef.current = "processing";
      setSrAnnouncement(t(locale, "share.uploadProcessingTitle"));
      return;
    }

    if (progress.phase === "done" && lastAnnouncedPhaseRef.current !== "done") {
      lastAnnouncedPhaseRef.current = "done";
      setSrAnnouncement(formatAllUploadedText(locale, progress.totalFiles));
      return;
    }

    if (
      progress.phase === "partial_failure" &&
      lastAnnouncedPhaseRef.current !== "partial_failure"
    ) {
      lastAnnouncedPhaseRef.current = "partial_failure";
      setSrAnnouncement(
        t(locale, "share.uploadPartialSummary", {
          uploaded: formatNumber(locale, progress.uploadedFiles),
          failed: formatNumber(locale, progress.failedCount),
        }),
      );
    }
  }, [
    locale,
    progress.failedCount,
    progress.percent,
    progress.phase,
    progress.totalFiles,
    progress.uploadedFiles,
  ]);

  const sentLabel = formatUploadMb(progress.bytesSent, progress.totalBytes);
  const totalLabel = formatUploadMb(progress.totalBytes, progress.totalBytes);
  const ofLabel = t(locale, "share.uploadOf");

  const countText = t(locale, "share.uploadCountProgress", {
    done: formatNumber(locale, progress.uploadedFiles),
    total: formatNumber(locale, progress.totalFiles),
  });
  const pctText = `${progress.percent}%`;

  const isUploading = progress.phase === "uploading";
  const isProcessing = progress.phase === "processing";
  const isDone = progress.phase === "done";
  const isPartialFailure = progress.phase === "partial_failure";

  const panelTitle = isProcessing
    ? t(locale, "share.uploadProcessingTitle")
    : isDone
      ? formatAllUploadedText(locale, progress.totalFiles)
      : isPartialFailure
        ? t(locale, "share.uploadPartialSummary", {
            uploaded: formatNumber(locale, progress.uploadedFiles),
            failed: formatNumber(locale, progress.failedCount),
          })
        : t(locale, "share.uploadPanelTitle");

  const toggleLabel = formatToggleFailedFilesText(
    locale,
    progress.failedCount,
    showFailedFiles,
  );

  return (
    <div
      className="om-upload-panel"
      data-phase={progress.phase}
      data-testid="compact-upload-panel"
    >
      {/* Dedicated screen-reader status region throttled to meaningful milestones */}
      <div
        className="om-sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="upload-sr-status"
      >
        {srAnnouncement}
      </div>

      <div className="om-upload-panel-head">
        {isDone && (
          <Check
            size={18}
            strokeWidth={1.75}
            className="om-upload-panel-icon om-upload-panel-icon--done"
            aria-hidden="true"
          />
        )}
        {isPartialFailure && (
          <CircleAlert
            size={18}
            strokeWidth={1.75}
            className="om-upload-panel-icon om-upload-panel-icon--danger"
            aria-hidden="true"
          />
        )}
        <p className="om-upload-panel-title" data-testid="upload-panel-title">
          {panelTitle}
        </p>
      </div>

      {(isUploading || isProcessing || isDone) && (
        <ProgressBar
          value={isProcessing ? undefined : progress.percent}
          label={panelTitle}
        />
      )}

      {(isUploading || isProcessing) && (
        <>
          <div className="om-upload-panel-row om-small om-tabular">
            <span data-testid="upload-panel-count">{countText}</span>
            <span dir="ltr" data-testid="upload-panel-percent">
              {pctText}
            </span>
          </div>

          <p className="om-upload-panel-bytes om-small om-tabular" data-testid="upload-panel-bytes">
            <bdi dir="ltr">{sentLabel}</bdi> {ofLabel} <bdi dir="ltr">{totalLabel}</bdi>
          </p>

          {slow && (
            <p className="om-small om-share-muted" data-testid="share-slow-notice">
              {t(locale, "status.takingLonger")}
            </p>
          )}

          {onCancel && (
            <div className="om-upload-panel-actions">
              <Button
                variant="secondary"
                size="md"
                data-testid="share-cancel-btn"
                onClick={onCancel}
              >
                {t(locale, "share.cancelUploadBtn")}
              </Button>
            </div>
          )}
        </>
      )}

      {isDone && progress.totalBytes > 0 && (
        <p className="om-upload-panel-bytes om-small om-tabular" data-testid="upload-panel-bytes">
          <bdi dir="ltr">{totalLabel}</bdi> {ofLabel} <bdi dir="ltr">{totalLabel}</bdi>
        </p>
      )}

      {isPartialFailure && (
        <>
          <p className="om-small om-upload-panel-warning" data-testid="upload-not-saved-notice">
            {formatNotSavedText(locale, progress.failedCount)}
          </p>

          <div className="om-upload-panel-actions">
            {onRetryFailed && (
              <Button
                variant="primary"
                size="md"
                data-testid="share-retry-failed-btn"
                onClick={onRetryFailed}
              >
                {t(locale, "share.retryFailedBtn")}
              </Button>
            )}

            {progress.failedFiles.length > 0 && (
              <Button
                variant="secondary"
                size="md"
                aria-expanded={showFailedFiles}
                aria-controls="om-failed-files-list"
                data-testid="toggle-failed-files-btn"
                trailingIcon={
                  showFailedFiles ? (
                    <ChevronUp size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
                  )
                }
                onClick={() => setShowFailedFiles((v) => !v)}
              >
                {toggleLabel}
              </Button>
            )}
          </div>

          {showFailedFiles && progress.failedFiles.length > 0 && (
            <ul
              id="om-failed-files-list"
              className="om-failed-files-list"
              data-testid="failed-files-list"
            >
              {progress.failedFiles.map((file) => (
                <li key={file.mediaId} className="om-failed-file-row">
                  <span className="om-failed-file-name" dir="auto" title={file.fileName}>
                    {file.fileName}
                  </span>
                  <span className="om-failed-file-reason om-small">
                    {t(locale, failedFileErrorKey(file.errorCode))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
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
  onRetryFailed,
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

  const activeProgress: PublishUploadProgress | null =
    publishState.status === "publishing"
      ? publishState.progress
      : publishState.status === "done" || publishState.status === "partial_failure"
        ? publishState.progress
        : null;

  const wakingText =
    publishState.status === "waking" ||
    (publishState.status === "publishing" && !activeProgress)
      ? t(locale, "share.waking")
      : null;

  const showActiveSharePanel =
    isSavedRemotely &&
    remotePublish &&
    !isBusy &&
    publishState.status !== "error" &&
    publishState.status !== "partial_failure";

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
                disabled={isBusy}
                data-testid="creator-walk-3d-btn"
                onClick={onWalkIn3D}
              >
                {t(locale, "creator.walkIn3d")}
              </Button>
              {onOpenCharacterCustomizer && (
                <Button
                  variant="ghost"
                  size="md"
                  disabled={isBusy}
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
                    variant={
                      isSavedRemotely || publishState.status === "partial_failure"
                        ? "secondary"
                        : "primary"
                    }
                    size="lg"
                    loading={isBusy}
                    disabled={isBusy}
                    data-testid="share-publish-btn"
                    onClick={onPublishSave}
                  >
                    {isBusy
                      ? t(locale, "share.savingBtn")
                      : isSavedRemotely
                        ? t(locale, "creator.updateMuseumBtn")
                        : t(locale, "creator.saveMuseumBtn")}
                  </Button>

                  {wakingText && onCancelPublish && (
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

                {activeProgress && activeProgress.totalFiles > 0 && (
                  <CompactUploadPanel
                    locale={locale}
                    progress={activeProgress}
                    slow={isBusy && publishSlow}
                    onCancel={isBusy ? onCancelPublish : undefined}
                    onRetryFailed={onRetryFailed ?? onPublishSave}
                  />
                )}
              </div>

              {publishState.status === "error" && (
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

              {showActiveSharePanel && (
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
