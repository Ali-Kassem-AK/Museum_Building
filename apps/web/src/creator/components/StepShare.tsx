import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import type { Locale, MuseumLayout } from "@our-museum/shared";
import {
  Button,
  Card,
  Dialog,
  InlineAlert,
  MatFrame,
  Placard,
  ProgressBar,
  Select,
  Switch,
  TextField,
  formatNumber,
  formatPlural,
  t,
  useToast,
  type SelectOption,
} from "@our-museum/ui";
import { copyText } from "../../lib/clipboard.js";
import type { RemotePublishRecord } from "../../lib/museumApiClient.js";
import type { CreatorDraft } from "../creatorDraft.js";
import { getThemePackById } from "../themeCatalog.js";
import { PhotoAiPrivacySection } from "./PhotoAiPrivacySection.js";

export type PublishPhaseState =
  | { status: "idle" }
  | { status: "waking" }
  | { status: "publishing"; done: number; total: number }
  | {
      status: "error";
      messageKey:
        | "share.errGeneric"
        | "share.errMissingMedia"
        | "share.errRecoveryFailed"
        | "share.errStorageRequired"
        | "share.errFileTooLarge"
        | "share.errQuotaExceeded"
        | "share.errNoApi"
        | "share.errPasscodeShort";
    }
  | { status: "stopped" }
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
  onPublishShare?: (options: { passcode: string | null; expiresInHours: number | null }) => void;
  onStopSharing?: () => void;
  onDeleteEverything?: () => void;
  photoAiConsent?: boolean;
  onChangePhotoAiConsent?: (enabled: boolean) => void;
}

export type StepPreviewProps = StepShareProps;

/**
 * Step 7: Share (Sections 7.9, 2B.4, R-086, R-144, R-152, R-153, R-217).
 * Summary Card (mat cover + placard counts) -> Publish / Share Card (240ms cross-fade) ->
 * Privacy section (with Photo-AI opt-in) -> Danger Zone (64px separation + danger hairline).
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
  onPublishShare,
  onStopSharing,
  onDeleteEverything,
  photoAiConsent = false,
  onChangePhotoAiConsent,
}: StepShareProps) {
  const { showToast } = useToast();
  const theme = getThemePackById(draft.themeId);
  const themeName = locale === "ar" ? theme.name.ar ?? theme.name.en : theme.name.en;

  const photoCount = draft.artworks.filter((a) => a.kind === "image").length;
  const videoCount = draft.artworks.filter((a) => a.kind === "video").length;
  const roomCount = layout.rooms.length;

  const firstPlaced = draft.artworks.find((a) => a.slotId !== null) ?? draft.artworks[0] ?? null;
  const coverThumb = firstPlaced && thumbUrls ? thumbUrls[firstPlaced.mediaId] : undefined;
  const coverSrc = coverThumb ?? `./themes/${draft.themeId}/preview.webp`;

  const [requirePasscode, setRequirePasscode] = useState(Boolean(remotePublish?.passcodeRequired));
  const [passcodeInput, setPasscodeInput] = useState("");
  const [enableExpiry, setEnableExpiry] = useState(Boolean(remotePublish?.expiresAt));
  const [expiryChoice, setExpiryChoice] = useState<"24" | "168" | "720">("168");
  const [copied, setCopied] = useState(false);
  const [confirmStopOpen, setConfirmStopOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const isBusy = publishState.status === "waking" || publishState.status === "publishing";
  const hasActiveShare = Boolean(remotePublish?.active);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handlePublishClick = () => {
    if (!onPublishShare || isBusy) return;
    const trimmed = requirePasscode ? passcodeInput.trim() : "";
    const expiresInHours = enableExpiry ? Number(expiryChoice) : null;
    onPublishShare({
      passcode: trimmed.length > 0 ? trimmed : null,
      expiresInHours,
    });
  };

  const handleCopyLink = async () => {
    if (!remotePublish?.shareUrl) return;
    await copyText(remotePublish.shareUrl);
    setCopied(true);
    showToast({ message: t(locale, "share.copiedToast") });
  };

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

  const expiryOptions: SelectOption[] = [
    { value: "24", label: t(locale, "share.expiry24h") },
    { value: "168", label: t(locale, "share.expiry7d") },
    { value: "720", label: t(locale, "share.expiry30d") },
  ];

  const progressPct =
    publishState.status === "publishing" && publishState.total > 0
      ? Math.round((publishState.done / publishState.total) * 100)
      : undefined;

  const progressStageText =
    publishState.status === "waking"
      ? t(locale, "share.waking")
      : publishState.status === "publishing"
        ? t(locale, "share.publishing", {
            done: formatNumber(locale, publishState.done),
            total: formatNumber(locale, publishState.total),
          })
        : null;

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

      {/* 2. Publish & Active Share Card */}
      {onPublishShare && (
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
              {/* Passcode disclosure Switch */}
              <div className="om-share-toggle-group">
                <Switch
                  checked={requirePasscode}
                  disabled={isBusy}
                  onChange={(next) => {
                    setRequirePasscode(next);
                    if (!next) setPasscodeInput("");
                  }}
                  label={t(locale, "share.requirePasscodeLabel")}
                  hint={t(locale, "share.requirePasscodeHint")}
                  testId="share-passcode-switch"
                />
                {requirePasscode && (
                  <TextField
                    label={t(locale, "share.passcodeLabel")}
                    placeholder={t(locale, "share.passcodePlaceholder")}
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    disabled={isBusy}
                    maxLength={64}
                    autoComplete="off"
                    inputMode="text"
                    enterKeyHint="done"
                    data-testid="share-passcode-input"
                  />
                )}
              </div>

              {/* Expiry disclosure Switch */}
              <div className="om-share-toggle-group om-share-divider">
                <Switch
                  checked={enableExpiry}
                  disabled={isBusy}
                  onChange={setEnableExpiry}
                  label={t(locale, "share.setExpiryLabel")}
                  hint={t(locale, "share.setExpiryHint")}
                  testId="share-expiry-switch"
                />
                {enableExpiry && (
                  <Select
                    label={t(locale, "share.expiryLabel")}
                    value={expiryChoice}
                    onChange={(e) => setExpiryChoice(e.target.value as "24" | "168" | "720")}
                    disabled={isBusy}
                    options={expiryOptions}
                    data-testid="share-expiry-select"
                  />
                )}
              </div>

              {/* Publish action + progress stage */}
              <div className="om-share-publish-row om-share-divider">
                <Button
                  variant={hasActiveShare ? "secondary" : "primary"}
                  size="lg"
                  loading={isBusy}
                  disabled={isBusy}
                  data-testid="share-publish-btn"
                  onClick={handlePublishClick}
                >
                  {hasActiveShare ? t(locale, "share.updateBtn") : t(locale, "share.publishBtn")}
                </Button>

                {isBusy && progressStageText && (
                  <div className="om-share-progress-block" role="status" aria-live="polite">
                    <ProgressBar value={progressPct} label={progressStageText} />
                    <p className="om-small om-tabular om-share-muted">{progressStageText}</p>
                  </div>
                )}
              </div>

              {publishState.status === "error" && (
                <InlineAlert
                  tone="danger"
                  testId="share-error-banner"
                  actionLabel={t(locale, "share.retryBtn")}
                  actionTestId="share-retry-btn"
                  onAction={handlePublishClick}
                >
                  {t(locale, publishState.messageKey)}
                </InlineAlert>
              )}

              {publishState.status === "stopped" && (
                <InlineAlert tone="warning" testId="share-stopped-banner">
                  {t(locale, "share.stoppedMsg")}
                </InlineAlert>
              )}

              {publishState.status === "deleted" && (
                <InlineAlert tone="success" testId="share-deleted-banner">
                  {t(locale, "share.deletedMsg")}
                </InlineAlert>
              )}

              {/* Active Private Link Panel (240ms quiet cross-fade signature moment, R-086) */}
              {remotePublish && remotePublish.active && (
                <div
                  className="om-share-active om-share-divider om-share-reveal"
                  data-testid="share-active-panel"
                >
                  <TextField
                    label={t(locale, "share.readyTitle")}
                    hint={t(locale, "share.readyHint")}
                    readOnly
                    value={remotePublish.shareUrl}
                    data-testid="share-link-url"
                    onFocus={(e) => e.currentTarget.select()}
                  />

                  <div className="om-share-active-actions">
                    <Button
                      variant="primary"
                      size="md"
                      leadingIcon={
                        copied ? (
                          <Check size={16} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
                        )
                      }
                      data-testid="share-copy-btn"
                      onClick={() => void handleCopyLink()}
                    >
                      {copied ? t(locale, "share.copiedBtn") : t(locale, "share.copyBtn")}
                    </Button>

                    <Button
                      variant="secondary"
                      size="md"
                      data-testid="share-walk-together-btn"
                      onClick={onWalkIn3D}
                    >
                      {t(locale, "mp.walkTogetherBtn")}
                    </Button>

                    <a
                      href={remotePublish.shareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="share-open-guest-link"
                      className="om-share-guest-link"
                    >
                      <span>{t(locale, "share.openGuestBtn")}</span>
                      <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {/* 3. Privacy Section (hairline above, hosts Photo-AI opt-in moved from Step 1 — R-144, R-153) */}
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

      {/* 4. Danger Zone (64px top margin + danger-colored hairline — R-153) */}
      {remotePublish && (onStopSharing || onDeleteEverything) && (
        <section className="om-share-danger" aria-labelledby="share-danger-heading">
          <Placard label={t(locale, "share.dangerPlacard")} />
          <h3 id="share-danger-heading" className="om-h3">
            {t(locale, "share.dangerHeading")}
          </h3>
          <p className="om-small om-share-muted">{t(locale, "share.dangerBody")}</p>

          <div className="om-share-danger-actions">
            {remotePublish.active && onStopSharing && (
              <Button
                variant="danger-secondary"
                size="md"
                disabled={isBusy}
                data-testid="share-stop-btn"
                onClick={() => setConfirmStopOpen(true)}
              >
                {t(locale, "share.stopBtn")}
              </Button>
            )}
            {onDeleteEverything && (
              <Button
                variant="danger-secondary"
                size="md"
                disabled={isBusy}
                data-testid="share-delete-btn"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                {t(locale, "share.deleteBtn")}
              </Button>
            )}
          </div>
        </section>
      )}

      {/* Stop sharing confirmation Dialog (destructive: focuses Cancel by default) */}
      <Dialog
        open={confirmStopOpen}
        onClose={() => setConfirmStopOpen(false)}
        title={t(locale, "share.stopConfirmTitle")}
        confirmLabel={t(locale, "share.stopConfirmYes")}
        cancelLabel={t(locale, "share.stopConfirmCancel")}
        confirmTestId="share-stop-confirm-yes"
        cancelTestId="share-stop-confirm-cancel"
        testId="share-stop-confirm"
        destructive
        onConfirm={() => {
          setConfirmStopOpen(false);
          onStopSharing?.();
        }}
      >
        {t(locale, "share.stopConfirmBody")}
      </Dialog>

      {/* Delete everything confirmation Dialog (destructive: focuses Cancel by default) */}
      <Dialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title={t(locale, "share.deleteConfirmTitle")}
        confirmLabel={t(locale, "share.deleteConfirmYes")}
        cancelLabel={t(locale, "share.deleteConfirmCancel")}
        confirmTestId="share-delete-confirm-yes"
        cancelTestId="share-delete-confirm-cancel"
        testId="share-delete-confirm"
        destructive
        onConfirm={() => {
          setConfirmDeleteOpen(false);
          onDeleteEverything?.();
        }}
      >
        {t(locale, "share.deleteConfirmBody")}
      </Dialog>
    </div>
  );
}
