import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, Redo2, Undo2 } from "lucide-react";
import {
  resolveAvatarAppearance,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import {
  Button,
  Card,
  Dialog,
  Hint,
  IconButton,
  InlineAlert,
  Placard,
  ProgressBar,
  StatusLine,
  Stepper,
  formatNumber,
  t,
  useLowEndMode,
  type MessageKey,
  type StepperStep,
} from "@our-museum/ui";
import {
  disposeFeedbackAudio,
  playFeedbackSound,
  triggerHaptic,
} from "../../lib/feedback.js";
import { getCreatorHintSpec, getGuideImageSrc } from "../../lib/guideCatalog.js";
import {
  hideAllHints,
  isFirstHostHint,
  loadGuideState,
  markHintSeen,
  shouldShowHint,
  subscribeGuideState,
  type GuideState,
} from "../../lib/guideState.js";
import { useAppStore } from "../../store.js";
import { ensureOriginPreconnect, getApiBaseUrl, getRealtimeEndpoints } from "../../lib/endpoints.js";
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
  type CreatorStepId,
} from "../creatorDraft.js";
import { saveDraftBeforePreview } from "../creatorPersistence.js";
import { createLocalDraftMediaResolver } from "../localMediaResolver.js";
import { getThemePackById } from "../themeCatalog.js";
import { defaultThemeRegistry } from "../../themes/runtime/registry.js";
import { useAiSuggestions } from "../hooks/useAiSuggestions.js";
import { useCreatorDraft } from "../hooks/useCreatorDraft.js";
import { useOwnerGuestbook } from "../hooks/useOwnerGuestbook.js";
import { usePublish } from "../hooks/usePublish.js";
import "../creator.css";

// Step-level dynamic loaders (Section 2A.6, R-053, R-060, R-221)
const STEP_LOADERS: Record<CreatorStepId, () => Promise<unknown>> = {
  purpose: () => import("./StepStory.js"),
  size: () => import("./StepSize.js"),
  theme: () => import("./StepLook.js"),
  upload: () => import("./StepPhotos.js"),
  arrange: () => import("./StepArrange.js"),
  walls: () => import("./StepWords.js"),
  preview: () => import("./StepShare.js"),
};

const StepStory = lazy(() => import("./StepStory.js").then((m) => ({ default: m.StepStory })));
const StepSize = lazy(() => import("./StepSize.js").then((m) => ({ default: m.StepSize })));
const StepLook = lazy(() => import("./StepLook.js").then((m) => ({ default: m.StepLook })));
const StepPhotos = lazy(() => import("./StepPhotos.js").then((m) => ({ default: m.StepPhotos })));
const StepArrange = lazy(() => import("./StepArrange.js").then((m) => ({ default: m.StepArrange })));
const StepWords = lazy(() => import("./StepWords.js").then((m) => ({ default: m.StepWords })));
const StepShare = lazy(() => import("./StepShare.js").then((m) => ({ default: m.StepShare })));
const ThemePreviewModal = lazy(() =>
  import("./ThemePreviewModal.js").then((m) => ({ default: m.ThemePreviewModal })),
);
const CharacterCustomizer = lazy(() =>
  import("../../avatar/CharacterCustomizer.js").then((m) => ({ default: m.CharacterCustomizer })),
);
const CreatorGuideModal = lazy(() =>
  import("../../components/CreatorGuideModal.js").then((m) => ({ default: m.CreatorGuideModal })),
);

const STEP_HEADING_KEYS: Record<CreatorStepId, MessageKey> = {
  purpose: "creator.purposeHeading",
  size: "creator.sizeHeading",
  theme: "creator.themeHeading",
  upload: "creator.uploadHeading",
  arrange: "creator.arrangeHeading",
  walls: "creator.wallsHeading",
  preview: "creator.previewHeading",
};

const UNDO_VISIBLE_STEPS = new Set<CreatorStepId>(["theme", "arrange", "walls"]);
const WIDE_STEPS = new Set<CreatorStepId>(["size", "theme", "upload", "arrange", "walls"]);

function StepLoadingFallback({ label }: { label: string }) {
  return (
    <div className="om-route-fallback">
      <p className="om-small">{label}</p>
      <div className="om-route-fallback-bar">
        <ProgressBar label={label} />
      </div>
    </div>
  );
}

export function CreatorWizard() {
  const locale = useAppStore((s) => s.locale);
  const enterCreatorPreview = useAppStore((s) => s.enterCreatorPreview);
  const consumeCreatorDraftFallback = useAppStore((s) => s.consumeCreatorDraftFallback);
  const { isLowEnd } = useLowEndMode();
  const apiBaseUrl = useMemo(() => getApiBaseUrl(), []);

  const [confirmStartFreshRemote, setConfirmStartFreshRemote] = useState(false);
  const [themePreviewOpen, setThemePreviewOpen] = useState(false);
  const [characterModalOpen, setCharacterModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideState, setGuideState] = useState<GuideState>(() => loadGuideState());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const [transitionDir, setTransitionDir] = useState<"fwd" | "back">("fwd");
  const [stepAnnouncement, setStepAnnouncement] = useState("");
  const [topbarTarget, setTopbarTarget] = useState<HTMLElement | null>(null);
  const scrollByStepRef = useRef<Partial<Record<CreatorStepId, number>>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const prevStepRef = useRef<CreatorStepId>("purpose");
  const prevUploadingRef = useRef<boolean>(false);
  const prevUploadErrorCountRef = useRef<number>(0);

  useEffect(() => {
    const unsub = subscribeGuideState(() => setGuideState(loadGuideState()));
    return () => {
      unsub();
      disposeFeedbackAudio();
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
      statusTimerRef.current = null;
    }, 2000);
  }, []);

  const creator = useCreatorDraft({
    locale,
    consumeCreatorDraftFallback,
    onDidUndo: () => flashStatus(t(locale, "status.undone")),
    onDidRedo: () => flashStatus(t(locale, "status.redone")),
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

  useEffect(() => {
    setTopbarTarget(document.getElementById("om-topbar-context"));
    ensureOriginPreconnect(apiBaseUrl);
    ensureOriginPreconnect(getRealtimeEndpoints()?.healthUrl);
  }, [apiBaseUrl]);

  const stepIndex = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
  const nextStepId: CreatorStepId | null = CREATOR_STEP_ORDER[stepIndex + 1] ?? null;
  const prevStepId: CreatorStepId | null = CREATOR_STEP_ORDER[stepIndex - 1] ?? null;

  // Preload next wizard step chunk on idle (skipped on low-end / saveData — R-060, R-221)
  const preloadNextStep = useCallback(() => {
    if (isLowEnd || !nextStepId) return;
    void STEP_LOADERS[nextStepId]();
  }, [isLowEnd, nextStepId]);

  useEffect(() => {
    if (isLowEnd || !nextStepId) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => preloadNextStep(), { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preloadNextStep, 900);
    return () => window.clearTimeout(timer);
  }, [isLowEnd, nextStepId, preloadNextStep]);

  const navigateStep = useCallback(
    (targetStep: CreatorStepId) => {
      if (targetStep === draft.currentStep) return;
      const curIdx = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
      const nextIdx = CREATOR_STEP_ORDER.indexOf(targetStep);
      const goingBack = nextIdx < curIdx;
      scrollByStepRef.current[draft.currentStep] = window.scrollY;
      setTransitionDir(goingBack ? "back" : "fwd");

      const applyNav = () => creator.goToStep(targetStep);
      const docWithVt = document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready?: Promise<unknown>;
          finished?: Promise<unknown>;
        };
      };
      if (!isLowEnd && typeof docWithVt.startViewTransition === "function") {
        const vt = docWithVt.startViewTransition(applyNav);
        vt?.ready?.catch(() => {});
        vt?.finished?.catch(() => {});
      } else {
        applyNav();
      }
    },
    [creator, draft.currentStep, isLowEnd],
  );

  // Dynamic page title, H1 focus, polite live announcement, and scroll restoration (R-131, R-132)
  useEffect(() => {
    const stepName = t(locale, `creator.step.${draft.currentStep}` as MessageKey);
    const title = `${stepName} · ${t(locale, "app.name")}`;
    document.title = title;

    if (prevStepRef.current !== draft.currentStep) {
      const prevIdx = CREATOR_STEP_ORDER.indexOf(prevStepRef.current);
      const curIdx = CREATOR_STEP_ORDER.indexOf(draft.currentStep);
      const wentBack = curIdx < prevIdx;
      prevStepRef.current = draft.currentStep;

      setStepAnnouncement(t(locale, "shell.routeAnnounced", { title }));
      const restoreY = wentBack ? scrollByStepRef.current[draft.currentStep] ?? 0 : 0;
      window.scrollTo({ top: restoreY, behavior: "instant" as ScrollBehavior });

      window.requestAnimationFrame(() => {
        headingRef.current?.focus({ preventScroll: true });
      });
    }
  }, [draft.currentStep, locale]);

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
      const hostAvatar = resolveAvatarAppearance(
        latestDraft.hostCharacter ?? { base: "male" },
        "male",
      );
      const hostDisplayName =
        hostAvatar.displayName ||
        latestDraft.title.trim().slice(0, 24) ||
        t(locale, "guest.characterHim");
      const remotePub = publish.remotePublish;
      const multiplayer =
        apiBaseUrl && rtEndpoints && remotePub && remotePub.active
          ? {
              museumId: remotePub.museumId,
              realtimeWsBaseUrl: rtEndpoints.wsUrl.replace(/\/ws$/, ""),
              selfRole: "host" as const,
              displayName: hostDisplayName,
              characterBase: hostAvatar.base,
              avatar: hostAvatar,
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
          initialCharacter: hostAvatar.base,
          initialAvatar: hostAvatar,
          onSaveLocalAvatar: (next: ResolvedAvatarAppearance) => {
            creator.commitUndoableDraft("update-character", (prev) => ({
              ...prev,
              hostCharacter: next,
              updatedAt: new Date().toISOString(),
            }));
          },
          museumTitle: latestDraft.title.trim() || t(locale, "app.name"),
          ...(multiplayer ? { multiplayer } : {}),
          ...(saveFailed ? { draftFallback: reconciledDraft } : {}),
        },
      );
    },
    [activeLayout, apiBaseUrl, creator, enterCreatorPreview, getLatestDraft, loadOwnerGuestbook, locale, publish.remotePublish],
  );

  const isUploading = creator.uploadQueue.some((q) => q.status === "processing");
  const uploadErrorCount = creator.uploadQueue.filter((q) => q.status === "error").length;

  // Quiet feedback sounds & haptics on batch upload complete or upload failure (Section 3.1/3.2)
  useEffect(() => {
    if (prevUploadingRef.current && !isUploading && uploadErrorCount === 0 && draft.artworks.length > 0) {
      playFeedbackSound("uploads_complete");
      triggerHaptic("success");
    }
    prevUploadingRef.current = isUploading;
  }, [isUploading, uploadErrorCount, draft.artworks.length]);

  useEffect(() => {
    if (uploadErrorCount > prevUploadErrorCountRef.current) {
      playFeedbackSound("action_failed");
      triggerHaptic("error");
    }
    prevUploadErrorCountRef.current = uploadErrorCount;
  }, [uploadErrorCount]);

  const handleUndoWithStatus = useCallback(() => {
    if (!editorState.canUndo) return;
    creator.handleUndo();
  }, [creator, editorState.canUndo]);

  const handleRedoWithStatus = useCallback(() => {
    if (!editorState.canRedo) return;
    creator.handleRedo();
  }, [creator, editorState.canRedo]);

  const handleAddFilesWithFeedback = useCallback(
    (files: FileList | File[]) => {
      if (files.length > 0) {
        playFeedbackSound("photos_chosen", { fromGesture: true });
        triggerHaptic("select");
      }
      creator.handleAddFiles(files);
    },
    [creator],
  );

  const handleAssignToSlotWithFeedback = useCallback(
    (artworkId: string, slotId: string): boolean => {
      const ok = creator.handleAssignToSlot(artworkId, slotId);
      if (ok) {
        playFeedbackSound("artwork_placed", { fromGesture: true });
        triggerHaptic("place");
      } else {
        playFeedbackSound("action_failed", { fromGesture: true });
        triggerHaptic("error");
      }
      return ok;
    },
    [creator],
  );

  const canGoNext =
    draft.currentStep === "size"
      ? sizeValidation.ok
      : draft.currentStep === "upload"
        ? !isUploading
        : true;

  const disabledReason =
    !canGoNext
      ? draft.currentStep === "size"
        ? t(locale, "creator.disabledSize")
        : t(locale, "creator.disabledUploading")
      : null;

  const isSaveError = creator.saveStatus === "error" || creator.saveStatus === "quota-error";
  const saveStatusText =
    creator.saveStatus === "saving"
      ? t(locale, "creator.saving")
      : creator.saveStatus === "quota-error"
        ? t(locale, "creator.saveQuotaError")
        : creator.saveStatus === "error"
          ? t(locale, "creator.saveError")
          : creator.saveStatus === "memory-only"
            ? t(locale, "creator.savedMemoryOnly")
            : t(locale, "creator.savedLocal");

  const stepperSteps: StepperStep<CreatorStepId>[] = CREATOR_STEP_ORDER.map((stepId, idx) => ({
    id: stepId,
    numeral: String(idx + 1).padStart(2, "0"),
    label: t(locale, `creator.step.${stepId}` as MessageKey),
    done: idx < stepIndex,
    accessible: !(idx > 1 && !sizeValidation.ok),
    testId: `wizard-step-tab-${stepId}`,
  }));

  const currentStepName = t(locale, `creator.step.${draft.currentStep}` as MessageKey);
  const currentNumeral = String(stepIndex + 1).padStart(2, "0");
  const isNarrow = !WIDE_STEPS.has(draft.currentStep);
  const showUndoRedo = UNDO_VISIBLE_STEPS.has(draft.currentStep);

  const undoRedoButtons = (
    <>
      <IconButton
        icon={<Undo2 size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />}
        label={t(locale, "creator.undo")}
        tooltip={t(locale, "creator.undoTooltip")}
        disabled={!editorState.canUndo}
        data-testid="topbar-undo-btn"
        onClick={handleUndoWithStatus}
      />
      <IconButton
        icon={<Redo2 size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />}
        label={t(locale, "creator.redo")}
        tooltip={t(locale, "creator.redoTooltip")}
        disabled={!editorState.canRedo}
        data-testid="topbar-redo-btn"
        onClick={handleRedoWithStatus}
      />
    </>
  );

  const guideButton = (
    <IconButton
      icon={<CircleHelp size={20} strokeWidth={1.5} aria-hidden="true" />}
      label={t(locale, "guide.title")}
      tooltip={t(locale, "guide.title")}
      data-testid="creator-guide-btn"
      onClick={() => setGuideOpen(true)}
    />
  );

  const currentHintSpec = getCreatorHintSpec(draft.currentStep);
  const showCurrentHint = shouldShowHint(guideState, "host", currentHintSpec.id);
  const showHideAllOnHint = isFirstHostHint(guideState);

  return (
    <div
      className="om-wizard"
      data-testid="creator-wizard"
      data-undo-count={editorState.undoCount}
      data-redo-count={editorState.redoCount}
    >
      <div className="om-sr-only" aria-live="polite" aria-atomic="true">
        {stepAnnouncement}
      </div>

      {/* Top bar Guide button (all widths & steps) + Undo/Redo (>= 480px on Look, Arrange, Words) */}
      {topbarTarget &&
        createPortal(
          <div className="om-topbar-undo-group">
            {showUndoRedo ? <span className="om-topbar-undo-only">{undoRedoButtons}</span> : null}
            {guideButton}
          </div>,
          topbarTarget,
        )}

      {/* Horizontal Desktop Hairline Stepper / Mobile Collapsed ProgressBar + Sheet */}
      <div className="om-wizard-stepper-bar">
        <div className="om-wizard-stepper-inner">
          <Stepper
            steps={stepperSteps}
            currentStepId={draft.currentStep}
            onSelectStep={navigateStep}
            navLabel={t(locale, "creator.wizardTitle")}
            mobileSummary={t(locale, "creator.mobileStepSummary", {
              current: formatNumber(locale, stepIndex + 1),
              total: formatNumber(locale, CREATOR_STEP_ORDER.length),
              name: currentStepName,
            })}
            sheetTitle={t(locale, "creator.stepsSheetTitle")}
            closeLabel={t(locale, "artwork.close")}
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="om-wizard-body">
        {(creator.usingMemoryFallback || creator.previewSaveWarning || creator.resumableDraft) && (
          <div className="om-wizard-alerts">
            {creator.usingMemoryFallback && (
              <InlineAlert tone="warning" testId="storage-fallback-banner">
                {t(locale, "creator.storageFallbackNotice")}
              </InlineAlert>
            )}

            {creator.previewSaveWarning && (
              <InlineAlert
                tone="danger"
                testId="preview-save-warning"
                actionLabel={activeLayout ? t(locale, "creator.previewContinueAnyway") : undefined}
                actionTestId="preview-continue-anyway-btn"
                onAction={activeLayout ? () => void handleWalkIn3D(true) : undefined}
              >
                {t(locale, "creator.previewSaveWarning")}
              </InlineAlert>
            )}

            {creator.resumableDraft && (
              <Card className="om-resume-card" testId="creator-resume-banner">
                <div className="om-resume-copy">
                  <p className="om-h3">{t(locale, "creator.resumeTitle")}</p>
                  <p className="om-small om-ai-row-meta">{t(locale, "creator.resumeSubtitle")}</p>
                </div>
                <div className="om-resume-actions">
                  <Button
                    variant="secondary"
                    size="md"
                    data-testid="creator-resume-continue"
                    onClick={() => creator.setResumableDraft(null)}
                  >
                    {t(locale, "creator.resumeContinue")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="md"
                    data-testid="creator-resume-fresh"
                    onClick={() => void handleStartFresh()}
                  >
                    {t(locale, "creator.resumeFresh")}
                  </Button>
                </div>
              </Card>
            )}
          </div>
        )}

        <div className={isNarrow ? "om-wizard-grid om-wizard-grid--narrow" : "om-wizard-grid"}>
          <div
            key={draft.currentStep}
            className="om-wizard-col om-step-stage"
            data-dir={transitionDir}
          >
            {/* Canonical Step Header: Placard + Quiet Save Status + H1 + 1-line Hint */}
            <header className="om-step-header">
              <div className="om-step-header-meta">
                <Placard
                  label={t(locale, "creator.stepPlacard", {
                    num: currentNumeral,
                    name: currentStepName,
                  })}
                />
                <div
                  className={
                    isSaveError ? "om-save-status om-save-status--error" : "om-save-status"
                  }
                  data-testid="creator-save-status"
                  data-save-state={creator.saveStatus}
                >
                  <span>{saveStatusText}</span>
                  {isSaveError && (
                    <button
                      type="button"
                      className="om-save-retry"
                      onClick={creator.persistNow}
                    >
                      {t(locale, "creator.saveRetry")}
                    </button>
                  )}
                </div>
              </div>

              <h1 ref={headingRef} tabIndex={-1} className="om-h1 om-h1-focusable">
                {t(locale, STEP_HEADING_KEYS[draft.currentStep])}
              </h1>
              <p className="om-small om-step-hint">
                {t(locale, `creator.hint.${draft.currentStep}` as MessageKey)}
              </p>

              <StatusLine message={statusMessage} testId="creator-status-line" />

              {showCurrentHint && (
                <Hint
                  variant="inline"
                  regionLabel={t(locale, "guide.title")}
                  placardLabel={t(locale, "guide.placard", { num: currentHintSpec.numeral })}
                  text={t(locale, currentHintSpec.textKey)}
                  imageSrc={getGuideImageSrc(currentHintSpec.imageStem, locale)}
                  imageAlt={t(locale, currentHintSpec.textKey)}
                  dismissLabel={t(locale, "guide.gotIt")}
                  hideAllLabel={showHideAllOnHint ? t(locale, "guide.hideAll") : undefined}
                  onDismiss={() => setGuideState(markHintSeen("host", currentHintSpec.id))}
                  onHideAll={showHideAllOnHint ? () => setGuideState(hideAllHints("host")) : undefined}
                  testId={`creator-hint-${currentHintSpec.id}`}
                />
              )}

              {showUndoRedo && <div className="om-wizard-mobile-undo">{undoRedoButtons}</div>}
            </header>

            <Suspense fallback={<StepLoadingFallback label={t(locale, "creator.saving")} />}>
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
                  onRestoreCard={ai.restoreCard}
                  onUndo={handleUndoWithStatus}
                  onRedo={handleRedoWithStatus}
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
                  onOpenPreview3D={activeLayout ? () => setThemePreviewOpen(true) : undefined}
                />
              )}

              {draft.currentStep === "upload" && (
                <StepPhotos
                  locale={locale}
                  artworks={draft.artworks}
                  queue={creator.uploadQueue}
                  duplicateSkippedCount={creator.duplicateSkippedCount}
                  thumbUrls={creator.thumbUrls}
                  onAddFiles={handleAddFilesWithFeedback}
                  onCancelQueueItem={creator.handleCancelQueueItem}
                  onRetryQueueItem={creator.handleRetryQueueItem}
                  onRemoveQueueItem={creator.handleRemoveQueueItem}
                  onRemoveArtwork={creator.handleDeleteArtwork}
                  onReplaceArtworkMedia={creator.handleReplaceArtworkMedia}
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
                  onAssignToSlot={handleAssignToSlotWithFeedback}
                  onMoveToTray={creator.handleMoveToTray}
                  onDeleteArtwork={creator.handleDeleteArtwork}
                  onReplaceArtworkMedia={creator.handleReplaceArtworkMedia}
                  onApplyAutoArrange={creator.handleApplyAutoArrange}
                  onChangeFrameStyle={creator.handleChangeFrameStyle}
                  onChangeCaption={creator.handleChangeCaption}
                  onToggleFavorite={creator.handleToggleFavorite}
                  onSaveVoiceNote={creator.handleSaveVoiceNote}
                  onDeleteVoiceNote={creator.handleDeleteVoiceNote}
                  onUndo={handleUndoWithStatus}
                  onRedo={handleRedoWithStatus}
                  onWalkIn3D={() => void handleWalkIn3D()}
                />
              )}

              {draft.currentStep === "walls" && activeLayout && (
                <StepWords
                  locale={locale}
                  draft={draft}
                  layout={activeLayout}
                  canUndo={editorState.canUndo}
                  canRedo={editorState.canRedo}
                  onUndo={handleUndoWithStatus}
                  onRedo={handleRedoWithStatus}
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
                  thumbUrls={creator.thumbUrls}
                  usingMemoryFallback={creator.usingMemoryFallback}
                  onWalkIn3D={() => void handleWalkIn3D()}
                  onOpenCharacterCustomizer={() => setCharacterModalOpen(true)}
                  apiAvailable={Boolean(apiBaseUrl)}
                  remotePublish={publish.remotePublish}
                  publishState={publish.publishState}
                  publishCount={publish.publishCount}
                  storageSummary={publish.storageSummary}
                  storageLoading={publish.storageLoading}
                  onRefreshStorage={() => void publish.refreshStorageSummary()}
                  onPublishShare={(opts) => void publish.handlePublishShare(opts)}
                  onCancelPublish={publish.handleCancelPublish}
                  onStopSharing={() => void publish.handleStopSharing()}
                  onDeleteEverything={() => void publish.handleDeleteEverything()}
                  photoAiConsent={draft.photoAiConsent}
                  onChangePhotoAiConsent={(enabled: boolean) => {
                    creator.commitUndoableDraft("photo-ai-consent", (prev) => ({
                      ...prev,
                      photoAiConsent: enabled,
                      updatedAt: new Date().toISOString(),
                    }));
                  }}
                />
              )}
            </Suspense>
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar (Back hidden on Step 1; Look step shows Theme · Preview in 3D · Continue) */}
      <div className="om-wizard-actionbar">
        <div
          className={
            isNarrow
              ? "om-wizard-actionbar-inner om-wizard-actionbar-inner--narrow"
              : "om-wizard-actionbar-inner"
          }
        >
          <div className="om-wizard-actionbar-slot">
            {disabledReason && (
              <p className="om-wizard-disabled-reason" role="status">
                {disabledReason}
              </p>
            )}
            <div
              className={
                draft.currentStep === "theme"
                  ? "om-wizard-actionbar-row om-wizard-actionbar-row--look"
                  : "om-wizard-actionbar-row"
              }
            >
              {draft.currentStep === "theme" ? (
                <>
                  <div className="om-look-sticky-summary">
                    <button
                      type="button"
                      className="om-ai-text-btn om-look-sticky-back"
                      data-testid="creator-back-btn"
                      onClick={() => navigateStep("size")}
                    >
                      {t(locale, "creator.back")}
                    </button>
                    <span className="om-small om-look-sticky-name" data-testid="look-selected-name">
                      {(() => {
                        const th = getThemePackById(draft.themeId);
                        return locale === "ar" ? th.name.ar ?? th.name.en : th.name.en;
                      })()}
                    </span>
                  </div>
                  <div className="om-look-sticky-actions">
                    <Button
                      variant="secondary"
                      size="md"
                      data-testid="theme-preview-3d-btn"
                      disabled={!activeLayout}
                      onClick={() => setThemePreviewOpen(true)}
                    >
                      {t(locale, "creator.themePreviewBtn")}
                    </Button>
                    <Button
                      variant="primary"
                      size="lg"
                      data-testid="creator-next-btn"
                      onPointerEnter={preloadNextStep}
                      onTouchStart={preloadNextStep}
                      onClick={() => navigateStep("upload")}
                    >
                      {t(locale, "creator.next")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  {prevStepId ? (
                    <Button
                      variant="ghost"
                      size="md"
                      className="om-wizard-back-btn"
                      data-testid="creator-back-btn"
                      onClick={() => navigateStep(prevStepId)}
                    >
                      {t(locale, "creator.back")}
                    </Button>
                  ) : null}

                  {nextStepId ? (
                    <Button
                      variant={
                        draft.currentStep === "upload" && draft.artworks.length === 0
                          ? "secondary"
                          : "primary"
                      }
                      size="lg"
                      disabled={!canGoNext}
                      className={
                        prevStepId
                          ? "om-wizard-next-btn"
                          : "om-wizard-next-btn om-wizard-next-btn--solo"
                      }
                      data-testid="creator-next-btn"
                      onPointerEnter={preloadNextStep}
                      onTouchStart={preloadNextStep}
                      onClick={() => navigateStep(nextStepId)}
                    >
                      {t(locale, "creator.next")}
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live 3D Theme Preview Modal (Section 5.2 — single lazy WebGL context) */}
      {themePreviewOpen && activeLayout && (
        <Suspense fallback={null}>
          <ThemePreviewModal
            open={themePreviewOpen}
            locale={locale}
            themes={defaultThemeRegistry.getManifestEntries()}
            initialThemeId={draft.themeId}
            layout={activeLayout}
            artworks={buildMuseumArtworksFromDraft({
              ...draft,
              layout: activeLayout,
              artworks: reconcileArtworksWithLayout(draft.artworks, activeLayout),
            })}
            mediaResolver={createLocalDraftMediaResolver(creator.storage, {})}
            onUseTheme={(nextId) => {
              creator.commitUndoableDraft("select-theme", (prev) =>
                prev.themeId === nextId
                  ? prev
                  : { ...prev, themeId: nextId, updatedAt: new Date().toISOString() },
              );
            }}
            onClose={() => setThemePreviewOpen(false)}
          />
        </Suspense>
      )}

      {/* Creator Character Customizer Modal (Section 7.4 — single lazy WebGL context, portaled above app header) */}
      {characterModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="om-avatar-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={t(locale, "avatar.yourCharacter")}
          >
            <div className="om-avatar-modal-frame">
              <Suspense fallback={<StepLoadingFallback label={t(locale, "avatar.yourCharacter")} />}>
                <CharacterCustomizer
                  locale={locale}
                  mode="creator"
                  initialValue={resolveAvatarAppearance(draft.hostCharacter ?? { base: "male" }, "male")}
                  subtitle={t(locale, "avatar.customizeHint")}
                  onClose={() => setCharacterModalOpen(false)}
                  onConfirm={(next) => {
                    creator.commitUndoableDraft("update-character", (prev) => ({
                      ...prev,
                      hostCharacter: next,
                      updatedAt: new Date().toISOString(),
                    }));
                    setCharacterModalOpen(false);
                  }}
                />
              </Suspense>
            </div>
          </div>,
          document.body,
        )}

      {/* Creator Guide Sheet (Phase 10, Sections 2.5 & 3.3 — lazy loaded) */}
      {guideOpen && (
        <Suspense fallback={null}>
          <CreatorGuideModal
            open={guideOpen}
            onClose={() => setGuideOpen(false)}
            locale={locale}
          />
        </Suspense>
      )}

      {/* Confirmation Dialog before discarding local recovery credentials for a published cloud museum */}
      <Dialog
        open={confirmStartFreshRemote}
        onClose={() => setConfirmStartFreshRemote(false)}
        title={t(locale, "creator.startFreshRemoteTitle")}
        confirmLabel={t(locale, "creator.startFreshRemoteConfirm")}
        cancelLabel={t(locale, "creator.startFreshRemoteCancel")}
        onConfirm={() => void handleStartFresh(true)}
        destructive
        testId="start-fresh-remote-confirm"
      >
        {t(locale, "creator.startFreshRemoteBody")}
      </Dialog>
    </div>
  );
}
