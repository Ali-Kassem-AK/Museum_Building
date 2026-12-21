import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { t } from "@our-museum/ui";
import { useAppStore } from "../../store.js";
import { getApiBaseUrl, getRealtimeEndpoints } from "../../lib/endpoints.js";
import {
  requestOwnerRealtimeTicket,
  requestOwnerVoiceTicket,
} from "../../lib/museumApiClient.js";
import { resolveHostSpawn } from "../../walk/generatedLayoutMeshData.js";
import { reconcileArtworksWithLayout } from "../arrangeEngine.js";
import {
  ACTIVE_CREATOR_DRAFT_ID,
  CREATOR_STEP_ORDER,
  buildMuseumArtworksFromDraft,
  buildMuseumWallTextsFromDraft,
  reconcileWallTextsWithLayout,
  type CreatorDraft,
} from "../creatorDraft.js";
import { saveDraftBeforePreview } from "../creatorPersistence.js";
import { createLocalDraftMediaResolver } from "../localMediaResolver.js";
import { getThemePackById } from "../themeCatalog.js";
import { useAiSuggestions } from "../hooks/useAiSuggestions.js";
import { useCreatorDraft } from "../hooks/useCreatorDraft.js";
import { useOwnerGuestbook } from "../hooks/useOwnerGuestbook.js";
import { usePublish } from "../hooks/usePublish.js";
import { MascotGuide } from "./MascotGuide.js";

// Step-level code splitting (Section 2A.6 / R-053)
const StepStory = lazy(() => import("./StepStory.js").then((m) => ({ default: m.StepStory })));
const StepSize = lazy(() => import("./StepSize.js").then((m) => ({ default: m.StepSize })));
const StepLook = lazy(() => import("./StepLook.js").then((m) => ({ default: m.StepLook })));
const StepPhotos = lazy(() => import("./StepPhotos.js").then((m) => ({ default: m.StepPhotos })));
const StepArrange = lazy(() => import("./StepArrange.js").then((m) => ({ default: m.StepArrange })));
const StepWords = lazy(() => import("./StepWords.js").then((m) => ({ default: m.StepWords })));
const StepShare = lazy(() => import("./StepShare.js").then((m) => ({ default: m.StepShare })));

export function CreatorWizard() {
  const locale = useAppStore((s) => s.locale);
  const enterCreatorPreview = useAppStore((s) => s.enterCreatorPreview);
  const consumeCreatorDraftFallback = useAppStore((s) => s.consumeCreatorDraftFallback);
  const apiBaseUrl = useMemo(() => getApiBaseUrl(), []);
  const [confirmStartFreshRemote, setConfirmStartFreshRemote] = useState(false);

  const creator = useCreatorDraft({
    locale,
    consumeCreatorDraftFallback,
  });

  const { draft, editorState, activeLayout, sizeValidation } = creator;

  const getLatestDraft = useCallback(() => creator.getController().draft, [creator]);

  const publish = usePublish({
    apiBaseUrl,
    locale,
    storage: creator.storage,
    getLatestDraft,
    activeLayout,
    hydratedRemotePublish: creator.hydratedRemotePublish,
  });

  const ai = useAiSuggestions({
    apiBaseUrl,
    locale,
    purposeText: draft.purposeText,
    occasionTemplateId: draft.occasionTemplateId,
    activeLayout,
    commitUndoableDraft: creator.commitUndoableDraft,
  });

  const { loadOwnerGuestbook } = useOwnerGuestbook({
    apiBaseUrl,
    remotePublish: publish.remotePublish,
    applyNonUndoableDraft: creator.applyNonUndoableDraft,
  });

  const handleStartFresh = useCallback(
    async (confirmedRemoteClear = false) => {
      if (publish.remotePublish && !confirmedRemoteClear) {
        setConfirmStartFreshRemote(true);
        return;
      }
      setConfirmStartFreshRemote(false);
      publish.resetPublishState();
      ai.resetAi();
      await creator.resetLocalDraft();
    },
    [ai, creator, publish],
  );

  const handleWalkIn3D = useCallback(
    async (allowUnsaved = false) => {
      const latestDraft = getLatestDraft();
      const layout = activeLayout ?? latestDraft.layout;
      if (!layout) return;

      let saveFailed = false;
      if (!allowUnsaved) {
        const saveOutcome = await saveDraftBeforePreview(
          creator.storage,
          ACTIVE_CREATOR_DRAFT_ID,
          latestDraft,
        );
        if (saveOutcome.ok) {
          creator.setPreviewSaveWarning(false);
          creator.syncPersistenceIndicator(true);
        } else {
          saveFailed = true;
          creator.reportStorageError(saveOutcome.errorCode);
          creator.setPreviewSaveWarning(true);
          return;
        }
      } else {
        saveFailed = true;
      }

      const reconciledDraft: CreatorDraft = {
        ...latestDraft,
        layout,
        artworks: reconcileArtworksWithLayout(latestDraft.artworks, layout),
        wallTexts: reconcileWallTextsWithLayout(latestDraft.wallTexts, layout),
      };
      const museumArtworks = buildMuseumArtworksFromDraft(reconciledDraft);
      const museumWallTexts = buildMuseumWallTextsFromDraft(reconciledDraft);
      const spawn = resolveHostSpawn(layout);
      const theme = getThemePackById(latestDraft.themeId);
      const voiceMediaByNoteId: Record<string, string> = {};
      for (const [noteId, rec] of Object.entries(latestDraft.voiceNotes)) {
        voiceMediaByNoteId[noteId] = rec.mediaId;
      }
      const mediaResolver = createLocalDraftMediaResolver(creator.storage, voiceMediaByNoteId);
      const rtEndpoints = getRealtimeEndpoints();
      const hostDisplayName =
        latestDraft.title.trim().slice(0, 24) || t(locale, "guest.characterHim");
      const remotePub = publish.remotePublish;
      const multiplayer =
        apiBaseUrl && rtEndpoints && remotePub && remotePub.active
          ? {
              museumId: remotePub.museumId,
              realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
              selfRole: "host" as const,
              displayName: hostDisplayName,
              characterBase: "male" as const,
              fetchTicket: (prefs?: { characterBase?: "female" | "male"; displayName?: string }) =>
                requestOwnerRealtimeTicket(apiBaseUrl, remotePub.museumId, remotePub.ownerToken, prefs),
              fetchVoiceTicket: (displayName?: string) =>
                requestOwnerVoiceTicket(apiBaseUrl, remotePub.museumId, remotePub.ownerToken, displayName),
            }
          : undefined;

      const { initialGuestbookEntries, initialAllowGuestbook, guestbookActions } =
        await loadOwnerGuestbook(reconciledDraft.allowGuestbook);

      enterCreatorPreview(
        layout,
        { x: spawn.x, z: spawn.z, yawRad: spawn.yawRad },
        {
          artworks: museumArtworks,
          wallTexts: museumWallTexts,
          guestbookEntries: initialGuestbookEntries,
          allowGuestbook: initialAllowGuestbook,
          guestbookActions,
          themeId: latestDraft.themeId,
          themeFrames: theme.frames,
          spotlightColor: theme.lighting.artworkSpot.color,
          mediaResolver,
          initialCharacter: "male",
          museumTitle: latestDraft.title.trim() || t(locale, "app.name"),
          ...(multiplayer ? { multiplayer } : {}),
          ...(saveFailed ? { draftFallback: reconciledDraft } : {}),
        },
      );
    },
    [activeLayout, apiBaseUrl, creator, enterCreatorPreview, getLatestDraft, loadOwnerGuestbook, locale, publish.remotePublish],
  );

  const stepIndex = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
  const canGoNext =
    draft.currentStep === "size"
      ? sizeValidation.ok
      : draft.currentStep === "upload"
        ? creator.uploadQueue.every((q) => q.status !== "processing")
        : true;

  const saveStatusText =
    creator.saveStatus === "saving"
      ? t(locale, "creator.saving")
      : creator.saveStatus === "quota-error"
        ? t(locale, "creator.saveQuotaError")
        : creator.saveStatus === "error"
          ? t(locale, "creator.saveError")
          : creator.saveStatus === "memory-only"
            ? t(locale, "creator.savedMemoryOnly")
            : `✓ ${t(locale, "creator.savedLocal")}`;

  const saveStatusBg =
    creator.saveStatus === "error" || creator.saveStatus === "quota-error"
      ? "#fff1f2"
      : creator.saveStatus === "saving" || creator.saveStatus === "memory-only"
        ? "#fef3c7"
        : "var(--om-mint-soft)";

  const saveStatusColor =
    creator.saveStatus === "error" || creator.saveStatus === "quota-error"
      ? "#9f1239"
      : creator.saveStatus === "saving" || creator.saveStatus === "memory-only"
        ? "#92400e"
        : "var(--om-mint-text)";

  return (
    <div
      data-testid="creator-wizard"
      data-undo-count={editorState.undoCount}
      data-redo-count={editorState.redoCount}
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4"
    >
      {creator.usingMemoryFallback && (
        <div
          role="status"
          data-testid="storage-fallback-banner"
          className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold"
          style={{ background: "#fffbeb", border: "1px solid #fcd34d", color: "#92400e" }}
        >
          ⚠️ {t(locale, "creator.storageFallbackNotice")}
        </div>
      )}

      {creator.previewSaveWarning && (
        <div
          role="alert"
          data-testid="preview-save-warning"
          className="rounded-2xl px-4 py-3 text-xs sm:text-sm font-semibold flex flex-wrap items-center justify-between gap-2"
          style={{ background: "#fff1f2", border: "1px solid #fda4af", color: "#9f1239" }}
        >
          <span>{t(locale, "creator.previewSaveWarning")}</span>
          {activeLayout && (
            <button
              type="button"
              data-testid="preview-continue-anyway-btn"
              onClick={() => void handleWalkIn3D(true)}
              className="min-h-[38px] rounded-full px-3.5 text-xs font-bold border"
              style={{ background: "#ffffff", borderColor: "#fda4af", color: "#9f1239" }}
            >
              {t(locale, "creator.previewContinueAnyway")}
            </button>
          )}
        </div>
      )}

      {confirmStartFreshRemote && (
        <div
          role="alertdialog"
          data-testid="start-fresh-remote-confirm"
          className="rounded-3xl p-4 flex flex-col gap-2.5"
          style={{ background: "#fff1f2", border: "1px solid #fda4af", color: "#9f1239" }}
        >
          <strong className="text-sm">{t(locale, "creator.startFreshRemoteTitle")}</strong>
          <p className="text-xs sm:text-sm m-0">{t(locale, "creator.startFreshRemoteBody")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="start-fresh-remote-confirm-yes"
              onClick={() => void handleStartFresh(true)}
              className="min-h-[42px] rounded-full px-4 text-xs sm:text-sm font-bold text-white"
              style={{ background: "#be123c" }}
            >
              {t(locale, "creator.startFreshRemoteConfirm")}
            </button>
            <button
              type="button"
              data-testid="start-fresh-remote-confirm-cancel"
              onClick={() => setConfirmStartFreshRemote(false)}
              className="min-h-[42px] rounded-full px-4 text-xs sm:text-sm font-bold border bg-white"
              style={{ borderColor: "#fda4af", color: "#9f1239" }}
            >
              {t(locale, "creator.startFreshRemoteCancel")}
            </button>
          </div>
        </div>
      )}

      {creator.resumableDraft && (
        <div
          data-testid="creator-resume-banner"
          className="rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            background: "var(--om-secondary)",
            border: "1px solid var(--om-primary)",
            boxShadow: "var(--om-shadow-card)",
          }}
        >
          <div className="flex flex-col gap-0.5">
            <strong className="text-sm" style={{ color: "var(--om-ink)" }}>
              💌 {t(locale, "creator.resumeTitle")}
            </strong>
            <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "creator.resumeSubtitle")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="creator-resume-continue"
              onClick={() => creator.setResumableDraft(null)}
              className="min-h-[44px] rounded-full px-4 text-xs sm:text-sm font-bold text-white"
              style={{ background: "var(--om-primary-deep)" }}
            >
              {t(locale, "creator.resumeContinue")}
            </button>
            <button
              type="button"
              data-testid="creator-resume-fresh"
              onClick={() => void handleStartFresh()}
              className="min-h-[44px] rounded-full px-3.5 text-xs sm:text-sm font-bold border"
              style={{ background: "#ffffff", borderColor: "var(--om-border-soft)", color: "var(--om-ink)" }}
            >
              {t(locale, "creator.resumeFresh")}
            </button>
          </div>
        </div>
      )}

      <div
        className="rounded-3xl p-4 flex flex-col gap-3"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-card)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold m-0" style={{ color: "var(--om-ink)" }}>
              {t(locale, "creator.wizardTitle")}
            </h1>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
              style={{ background: "var(--om-surface-soft)", color: "var(--om-primary-deep)" }}
            >
              {t(locale, "creator.stepOf", {
                current: stepIndex + 1,
                total: CREATOR_STEP_ORDER.length,
              })}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid="creator-save-status"
              data-save-state={creator.saveStatus}
              className="rounded-full px-3 py-1 text-[11px] font-bold"
              style={{ background: saveStatusBg, color: saveStatusColor }}
            >
              {saveStatusText}
            </span>

            {activeLayout && draft.currentStep === "arrange" && (
              <button
                type="button"
                data-testid="arrange-walk-3d-btn"
                onClick={() => void handleWalkIn3D()}
                className="min-h-[40px] rounded-full px-4 text-xs font-bold text-white"
                style={{ background: "var(--om-primary-deep)" }}
              >
                {t(locale, "creator.walkIn3d")}
              </button>
            )}
          </div>
        </div>

        <nav aria-label="Wizard steps" className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
          {CREATOR_STEP_ORDER.map((stepId, idx) => {
            const isCurrent = stepId === draft.currentStep;
            const isDone = idx < stepIndex;
            const blocked = idx > 1 && !sizeValidation.ok;
            return (
              <button
                key={stepId}
                type="button"
                data-testid={`wizard-step-tab-${stepId}`}
                disabled={blocked}
                onClick={() => creator.goToStep(stepId)}
                className="min-h-[40px] rounded-2xl px-2 text-xs font-bold transition-colors disabled:opacity-40 truncate"
                style={{
                  background: isCurrent
                    ? "var(--om-primary-deep)"
                    : isDone
                      ? "var(--om-secondary)"
                      : "var(--om-surface-soft)",
                  color: isCurrent ? "#ffffff" : "var(--om-ink)",
                }}
              >
                {idx + 1}. {t(locale, `creator.step.${stepId}` as Parameters<typeof t>[1])}
              </button>
            );
          })}
        </nav>
      </div>

      <MascotGuide step={draft.currentStep} locale={locale} />

      <section
        className="rounded-3xl p-4 sm:p-6"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "var(--om-shadow-soft)",
        }}
      >
        <Suspense fallback={<div className="py-8 text-sm">{t(locale, "creator.saving")}</div>}>
          {draft.currentStep === "purpose" && (
            <StepStory
              locale={locale}
              purposeText={draft.purposeText}
              title={draft.title}
              aiLoading={ai.aiLoading}
              aiResponse={ai.aiResponse}
              aiOfflineFallback={ai.aiOfflineFallback}
              aiErrorKey={ai.aiErrorKey}
              acceptedCardIds={ai.acceptedAiCardIds}
              dismissedCardIds={ai.dismissedAiCardIds}
              canUndo={editorState.canUndo}
              canRedo={editorState.canRedo}
              photoAiConsent={draft.photoAiConsent}
              onChangePurpose={(val) => {
                ai.clearTooShortErrorIfValid(val);
                creator.applyNonUndoableDraft((prev) => ({
                  ...prev,
                  purposeText: val,
                  updatedAt: new Date().toISOString(),
                }));
              }}
              onChangeTitle={(val) =>
                creator.applyNonUndoableDraft((prev) => ({
                  ...prev,
                  title: val,
                  updatedAt: new Date().toISOString(),
                }))
              }
              onRequestIdeas={ai.requestIdeas}
              onAcceptCard={ai.acceptCard}
              onIgnoreCard={ai.ignoreCard}
              onUndo={creator.handleUndo}
              onRedo={creator.handleRedo}
              onChangePhotoAiConsent={(enabled: boolean) => {
                creator.commitUndoableDraft("photo-ai-consent", (prev) => ({
                  ...prev,
                  photoAiConsent: enabled,
                  updatedAt: new Date().toISOString(),
                }));
              }}
            />
          )}

          {draft.currentStep === "size" && (
            <StepSize
              locale={locale}
              photoCountInput={draft.photoCountInput}
              videosEnabled={draft.videosEnabled}
              videoCountInput={draft.videoCountInput}
              validation={sizeValidation}
              onChangePhotoCount={(val) =>
                creator.applyNonUndoableDraft((prev) => ({
                  ...prev,
                  photoCountInput: val,
                  updatedAt: new Date().toISOString(),
                }))
              }
              onToggleVideos={(enabled) =>
                creator.applyNonUndoableDraft((prev) => {
                  const cur = Number(prev.videoCountInput);
                  const nextVideoCount = enabled
                    ? Number.isFinite(cur) && cur >= 1
                      ? prev.videoCountInput
                      : "1"
                    : "0";
                  return {
                    ...prev,
                    videosEnabled: enabled,
                    videoCountInput: nextVideoCount,
                    updatedAt: new Date().toISOString(),
                  };
                })
              }
              onChangeVideoCount={(val) =>
                creator.applyNonUndoableDraft((prev) => ({
                  ...prev,
                  videoCountInput: val,
                  updatedAt: new Date().toISOString(),
                }))
              }
            />
          )}

          {draft.currentStep === "theme" && (
            <StepLook
              locale={locale}
              purposeText={draft.purposeText}
              selectedThemeId={draft.themeId}
              onSelectTheme={(themeId) =>
                creator.commitUndoableDraft("select-theme", (prev) =>
                  prev.themeId === themeId
                    ? prev
                    : { ...prev, themeId, updatedAt: new Date().toISOString() },
                )
              }
            />
          )}

          {draft.currentStep === "upload" && (
            <StepPhotos
              locale={locale}
              artworks={draft.artworks}
              queue={creator.uploadQueue}
              duplicateSkippedCount={creator.duplicateSkippedCount}
              thumbUrls={creator.thumbUrls}
              onAddFiles={creator.handleAddFiles}
              onCancelQueueItem={creator.handleCancelQueueItem}
              onRetryQueueItem={creator.handleRetryQueueItem}
              onRemoveQueueItem={creator.handleRemoveQueueItem}
              onRemoveArtwork={creator.handleDeleteArtwork}
            />
          )}

          {draft.currentStep === "arrange" && activeLayout && (
            <StepArrange
              locale={locale}
              draft={draft}
              layout={activeLayout}
              thumbUrls={creator.thumbUrls}
              voiceUrls={creator.voiceUrls}
              selectedArtworkId={creator.selectedArtworkId}
              canUndo={editorState.canUndo}
              canRedo={editorState.canRedo}
              onSelectArtwork={creator.setSelectedArtworkId}
              onAssignToSlot={creator.handleAssignToSlot}
              onMoveToTray={creator.handleMoveToTray}
              onDeleteArtwork={creator.handleDeleteArtwork}
              onApplyAutoArrange={creator.handleApplyAutoArrange}
              onChangeFrameStyle={creator.handleChangeFrameStyle}
              onChangeCaption={creator.handleChangeCaption}
              onToggleFavorite={creator.handleToggleFavorite}
              onSaveVoiceNote={creator.handleSaveVoiceNote}
              onDeleteVoiceNote={creator.handleDeleteVoiceNote}
              onUndo={creator.handleUndo}
              onRedo={creator.handleRedo}
            />
          )}

          {draft.currentStep === "walls" && activeLayout && (
            <StepWords
              locale={locale}
              draft={draft}
              layout={activeLayout}
              canUndo={editorState.canUndo}
              canRedo={editorState.canRedo}
              onUndo={creator.handleUndo}
              onRedo={creator.handleRedo}
              onSelectOccasionTemplate={creator.handleSelectOccasionTemplate}
              onChangeRecipientName={creator.handleChangeRecipientName}
              onUpsertWallText={creator.handleUpsertWallText}
              onDeleteWallText={creator.handleDeleteWallText}
              onToggleAllowGuestbook={creator.handleToggleAllowGuestbook}
            />
          )}

          {draft.currentStep === "preview" && activeLayout && (
            <StepShare
              locale={locale}
              draft={draft}
              layout={activeLayout}
              usingMemoryFallback={creator.usingMemoryFallback}
              onWalkIn3D={() => void handleWalkIn3D()}
              apiAvailable={Boolean(apiBaseUrl)}
              remotePublish={publish.remotePublish}
              publishState={publish.publishState}
              onPublishShare={(opts) => void publish.handlePublishShare(opts)}
              onStopSharing={() => void publish.handleStopSharing()}
              onDeleteEverything={() => void publish.handleDeleteEverything()}
            />
          )}
        </Suspense>
      </section>

      <div className="flex items-center justify-between gap-3 pt-1">
        <button
          type="button"
          data-testid="creator-back-btn"
          disabled={stepIndex <= 0}
          onClick={() => {
            const prevStep = CREATOR_STEP_ORDER[stepIndex - 1];
            if (prevStep) creator.goToStep(prevStep);
          }}
          className="min-h-[48px] rounded-full px-6 text-sm font-bold border disabled:opacity-35 transition-transform active:scale-95"
          style={{
            background: "var(--om-surface)",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        >
          {locale === "ar" ? "→" : "←"} {t(locale, "creator.back")}
        </button>

        {stepIndex < CREATOR_STEP_ORDER.length - 1 ? (
          <button
            type="button"
            data-testid="creator-next-btn"
            disabled={!canGoNext}
            onClick={() => {
              const nextStep = CREATOR_STEP_ORDER[stepIndex + 1];
              if (nextStep) creator.goToStep(nextStep);
            }}
            className="min-h-[48px] rounded-full px-7 text-sm sm:text-base font-bold text-white disabled:opacity-40 transition-transform active:scale-95"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {t(locale, "creator.next")} {locale === "ar" ? "←" : "→"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleWalkIn3D()}
            disabled={!activeLayout}
            className="min-h-[48px] rounded-full px-7 text-sm sm:text-base font-bold text-white disabled:opacity-40 transition-transform active:scale-95"
            style={{ background: "var(--om-primary-deep)" }}
          >
            {t(locale, "creator.walkIn3d")}
          </button>
        )}
      </div>
    </div>
  );
}
