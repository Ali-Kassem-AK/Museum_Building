import { useState } from "react";
import type { Locale, MuseumLayout } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import { copyText } from "../../lib/clipboard.js";
import type { RemotePublishRecord } from "../../lib/museumApiClient.js";
import type { CreatorDraft } from "../creatorDraft.js";
import { getThemePackById } from "../themeCatalog.js";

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

export interface StepPreviewProps {
  locale: Locale;
  draft: CreatorDraft;
  layout: MuseumLayout;
  usingMemoryFallback?: boolean;
  onWalkIn3D: () => void;
  apiAvailable?: boolean;
  remotePublish?: RemotePublishRecord | null;
  publishState?: PublishPhaseState;
  onPublishShare?: (options: { passcode: string | null; expiresInHours: number | null }) => void;
  onStopSharing?: () => void;
  onDeleteEverything?: () => void;
}

export function StepPreview({
  locale,
  draft,
  layout,
  usingMemoryFallback = false,
  onWalkIn3D,
  apiAvailable = false,
  remotePublish = null,
  publishState = { status: "idle" },
  onPublishShare,
  onStopSharing,
  onDeleteEverything,
}: StepPreviewProps) {
  const theme = getThemePackById(draft.themeId);
  const themeName = locale === "ar" ? theme.name.ar ?? theme.name.en : theme.name.en;
  const placedCount = draft.artworks.filter((a) => a.slotId !== null).length;

  const [passcodeInput, setPasscodeInput] = useState("");
  const [expiryChoice, setExpiryChoice] = useState<"never" | "24" | "168" | "720">("never");
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isBusy = publishState.status === "waking" || publishState.status === "publishing";

  const handlePublishClick = () => {
    if (!onPublishShare || isBusy) return;
    const trimmed = passcodeInput.trim();
    const expiresInHours = expiryChoice === "never" ? null : Number(expiryChoice);
    onPublishShare({
      passcode: trimmed.length > 0 ? trimmed : null,
      expiresInHours,
    });
  };

  const handleCopyLink = async () => {
    if (!remotePublish?.shareUrl) return;
    await copyText(remotePublish.shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="flex flex-col gap-5" data-testid="step-preview">
      {/* Card 1: Real 3D Preview */}
      <div
        className="rounded-3xl p-6 text-center flex flex-col items-center gap-4"
        style={{
          background: `linear-gradient(160deg, ${theme.palette.secondary}, ${theme.palette.wall})`,
          border: `2px solid ${theme.palette.primary}`,
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <div className="text-4xl" aria-hidden="true">
          🏛️✨
        </div>
        <h2 className="text-xl sm:text-2xl font-bold m-0" style={{ color: "var(--om-ink)" }}>
          {draft.title.trim() || t(locale, "creator.previewHeading")}
        </h2>
        <p
          className="text-xs sm:text-sm max-w-lg m-0 leading-relaxed"
          style={{ color: "var(--om-ink-muted)" }}
        >
          {t(locale, "creator.previewCardDesc")}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-xl">
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatRooms")}
            </div>
            <div className="text-lg font-bold" style={{ color: "var(--om-ink)" }}>
              {layout.rooms.length}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatPlaced")}
            </div>
            <div className="text-lg font-bold" style={{ color: "var(--om-ink)" }}>
              {placedCount}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatTheme")}
            </div>
            <div className="text-xs font-bold mt-1 truncate" style={{ color: "var(--om-ink)" }}>
              {themeName}
            </div>
          </div>
          <div className="rounded-2xl p-3 bg-white/85">
            <div className="text-[11px] font-semibold" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.previewStatDraft")}
            </div>
            <div
              className="text-xs font-bold mt-1"
              style={{ color: usingMemoryFallback ? "#92400e" : "var(--om-mint-text)" }}
            >
              {usingMemoryFallback
                ? `⚠️ ${t(locale, "creator.savedMemoryOnly")}`
                : `🔒 ${t(locale, "creator.previewLocalOnly")}`}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="creator-walk-3d-btn"
          onClick={onWalkIn3D}
          className="min-h-[54px] rounded-full px-8 text-base font-bold text-white shadow-md transition-transform active:scale-95"
          style={{ background: "var(--om-primary-deep)" }}
        >
          {t(locale, "creator.walkIn3d")}
        </button>
      </div>

      {/* Card 2: Phase 5 Private Cloud Save & Share Link */}
      {onPublishShare && (
        <div
          data-testid="share-publish-card"
          className="rounded-3xl p-5 sm:p-6 flex flex-col gap-4"
          style={{
            background: "#ffffff",
            border: "1px solid var(--om-border-soft)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          <div className="flex flex-col gap-1">
            <h3 className="text-lg font-bold m-0" style={{ color: "var(--om-ink)" }}>
              {t(locale, "share.cardTitle")}
            </h3>
            <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "share.cardSubtitle")}
            </p>
          </div>

          {!apiAvailable && (
            <div
              role="status"
              data-testid="share-no-api-notice"
              className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold"
              style={{
                background: "#fffbeb",
                border: "1px solid #fcd34d",
                color: "#92400e",
              }}
            >
              {t(locale, "share.errNoApi")}
            </div>
          )}

          {apiAvailable && (
            <>
              {/* Passcode & Expiry Controls */}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                    {t(locale, "share.passcodeLabel")}
                  </span>
                  <input
                    type="text"
                    data-testid="share-passcode-input"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    disabled={isBusy}
                    maxLength={64}
                    placeholder={t(locale, "share.passcodePlaceholder")}
                    className="min-h-[46px] rounded-2xl px-3.5 text-sm border outline-none"
                    style={{
                      background: "var(--om-surface-soft)",
                      borderColor: "var(--om-border-soft)",
                      color: "var(--om-ink)",
                    }}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold" style={{ color: "var(--om-ink)" }}>
                    {t(locale, "share.expiryLabel")}
                  </span>
                  <select
                    data-testid="share-expiry-select"
                    value={expiryChoice}
                    onChange={(e) =>
                      setExpiryChoice(e.target.value as "never" | "24" | "168" | "720")
                    }
                    disabled={isBusy}
                    className="min-h-[46px] rounded-2xl px-3.5 text-sm border outline-none"
                    style={{
                      background: "var(--om-surface-soft)",
                      borderColor: "var(--om-border-soft)",
                      color: "var(--om-ink)",
                    }}
                  >
                    <option value="never">{t(locale, "share.expiryNever")}</option>
                    <option value="24">{t(locale, "share.expiry24h")}</option>
                    <option value="168">{t(locale, "share.expiry7d")}</option>
                    <option value="720">{t(locale, "share.expiry30d")}</option>
                  </select>
                </label>
              </div>

              {/* Publish / Progress / Error */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="share-publish-btn"
                  disabled={isBusy}
                  onClick={handlePublishClick}
                  className="min-h-[48px] rounded-full px-6 text-sm font-bold text-white disabled:opacity-50 transition-transform active:scale-95"
                  style={{ background: "var(--om-primary-deep)" }}
                >
                  {isBusy
                    ? publishState.status === "waking"
                      ? t(locale, "share.waking")
                      : t(locale, "share.publishing", {
                          done: publishState.done,
                          total: publishState.total,
                        })
                    : remotePublish?.active
                      ? t(locale, "share.updateBtn")
                      : t(locale, "share.publishBtn")}
                </button>
              </div>

              {publishState.status === "error" && (
                <div
                  role="alert"
                  data-testid="share-error-banner"
                  className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
                  style={{
                    background: "#fff1f2",
                    border: "1px solid #fda4af",
                    color: "#9f1239",
                  }}
                >
                  <span>{t(locale, publishState.messageKey)}</span>
                  <button
                    type="button"
                    data-testid="share-retry-btn"
                    onClick={handlePublishClick}
                    className="min-h-[38px] rounded-full px-4 text-xs font-bold border bg-white"
                    style={{ borderColor: "#fda4af", color: "#9f1239" }}
                  >
                    {t(locale, "share.retryBtn")}
                  </button>
                </div>
              )}

              {publishState.status === "stopped" && (
                <div
                  role="status"
                  data-testid="share-stopped-banner"
                  className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold"
                  style={{
                    background: "#fffbeb",
                    border: "1px solid #fcd34d",
                    color: "#92400e",
                  }}
                >
                  🔒 {t(locale, "share.stoppedMsg")}
                </div>
              )}

              {publishState.status === "deleted" && (
                <div
                  role="status"
                  data-testid="share-deleted-banner"
                  className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold"
                  style={{
                    background: "var(--om-mint-soft)",
                    color: "var(--om-mint-text)",
                  }}
                >
                  ✓ {t(locale, "share.deletedMsg")}
                </div>
              )}

              {/* Active Private Share Link & Controls */}
              {remotePublish && (
                <div
                  data-testid="share-active-panel"
                  className="rounded-2xl p-4 flex flex-col gap-3"
                  style={{
                    background: "var(--om-surface-soft)",
                    border: "1px solid var(--om-primary)",
                  }}
                >
                  {remotePublish.active && (
                    <>
                      <div className="flex flex-col gap-0.5">
                        <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
                          ✨ {t(locale, "share.readyTitle")}
                        </strong>
                        <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
                          {t(locale, "share.readyHint")}
                        </span>
                      </div>

                      <input
                        type="text"
                        readOnly
                        data-testid="share-link-url"
                        value={remotePublish.shareUrl}
                        aria-label={t(locale, "share.readyTitle")}
                        className="w-full min-h-[44px] rounded-xl px-3 text-xs font-mono border bg-white"
                        style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="share-walk-together-btn"
                          onClick={onWalkIn3D}
                          className="min-h-[44px] rounded-full px-5 text-xs sm:text-sm font-bold text-white shadow-sm transition-transform active:scale-95"
                          style={{ background: "#059669" }}
                        >
                          {t(locale, "mp.walkTogetherBtn")}
                        </button>
                        <button
                          type="button"
                          data-testid="share-copy-btn"
                          onClick={() => void handleCopyLink()}
                          className="min-h-[44px] rounded-full px-5 text-xs sm:text-sm font-bold text-white"
                          style={{ background: "var(--om-primary-deep)" }}
                        >
                          {copied ? t(locale, "share.copiedBtn") : t(locale, "share.copyBtn")}
                        </button>
                        <a
                          href={remotePublish.shareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="share-open-guest-link"
                          className="min-h-[44px] inline-flex items-center rounded-full px-4 text-xs sm:text-sm font-bold border bg-white no-underline"
                          style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                        >
                          {t(locale, "share.openGuestBtn")}
                        </a>
                        {onStopSharing && (
                          <button
                            type="button"
                            data-testid="share-stop-btn"
                            disabled={isBusy}
                            onClick={onStopSharing}
                            className="min-h-[44px] rounded-full px-4 text-xs sm:text-sm font-bold border bg-white"
                            style={{ borderColor: "#fcd34d", color: "#92400e" }}
                          >
                            {t(locale, "share.stopBtn")}
                          </button>
                        )}
                      </div>
                    </>
                  )}

                  {/* Delete Everything with inline confirmation */}
                  {onDeleteEverything && (
                    <div className="pt-2 border-t" style={{ borderColor: "var(--om-border-soft)" }}>
                      {!confirmDelete ? (
                        <button
                          type="button"
                          data-testid="share-delete-btn"
                          disabled={isBusy}
                          onClick={() => setConfirmDelete(true)}
                          className="min-h-[40px] rounded-full px-4 text-xs font-bold border bg-white"
                          style={{ borderColor: "#fda4af", color: "#9f1239" }}
                        >
                          {t(locale, "share.deleteBtn")}
                        </button>
                      ) : (
                        <div
                          data-testid="share-delete-confirm"
                          className="rounded-xl p-3 flex flex-col gap-2"
                          style={{ background: "#fff1f2", border: "1px solid #fda4af" }}
                        >
                          <strong className="text-xs sm:text-sm" style={{ color: "#9f1239" }}>
                            {t(locale, "share.deleteConfirmTitle")}
                          </strong>
                          <p className="text-xs m-0" style={{ color: "#9f1239" }}>
                            {t(locale, "share.deleteConfirmBody")}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              data-testid="share-delete-confirm-yes"
                              onClick={() => {
                                setConfirmDelete(false);
                                onDeleteEverything();
                              }}
                              className="min-h-[40px] rounded-full px-4 text-xs font-bold text-white"
                              style={{ background: "#be123c" }}
                            >
                              {t(locale, "share.deleteConfirmYes")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(false)}
                              className="min-h-[40px] rounded-full px-4 text-xs font-bold border bg-white"
                              style={{ borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
                            >
                              {t(locale, "share.deleteConfirmCancel")}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
