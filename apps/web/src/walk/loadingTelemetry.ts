/**
 * Phase 11 — Gallery Loading Stage Evaluator & Instrumentation Telemetry.
 *
 * Pure module computing honest, real-count loading progress and stage transitions:
 * - Shows only stages that genuinely ran (theme -> objects -> artworks -> ready).
 * - Never invents a fake percentage when expected counts are unknown (indeterminate bar).
 * - Anti-flash delay (180 ms) avoids flickering on cached/fast loads.
 * - Slow-network notice + Retry after 10 s; Enter-anyway escape hatch after 16 s (never spins forever).
 */

export type GalleryLoadingStage = "theme" | "objects" | "artworks" | "ready";

export interface GalleryLoadingMetrics {
  firstShellMs: number;
  first3dFrameMs: number | null;
  themeReadyMs: number | null;
  roomReadyMs: number | null;
  visibleArtworkReadyMs: number | null;
  movementReadyMs: number | null;
  allAssetsMs: number | null;
  lateVisibleLoads: number;
  failedAssetCount: number;
  duplicateRequests: number;
  peakConcurrency: number;
}

export interface GalleryLoadingInputs {
  hasSession: boolean;
  elapsedMs: number;
  first3dFrameReady: boolean;
  themeReady: boolean;
  glbExpected: number;
  glbLoaded: number;
  glbFailed: number;
  artTotal: number;
  artReady: number;
  artInFlight: number;
}

export interface GalleryLoadingViewState {
  stage: GalleryLoadingStage;
  done: number;
  total: number;
  /** Honest 0..100 progress or `undefined` when indeterminate. */
  percent: number | undefined;
  isReadyToEnter: boolean;
  showOverlay: boolean;
  isSlow: boolean;
  canEnterAnyway: boolean;
}

export const LOADING_ANTI_FLASH_MS = 180;
export const LOADING_SLOW_THRESHOLD_MS = 10_000;
export const LOADING_ESCAPE_THRESHOLD_MS = 16_000;

export function createInitialLoadingMetrics(): GalleryLoadingMetrics {
  return {
    firstShellMs: 0,
    first3dFrameMs: null,
    themeReadyMs: null,
    roomReadyMs: null,
    visibleArtworkReadyMs: null,
    movementReadyMs: null,
    allAssetsMs: null,
    lateVisibleLoads: 0,
    failedAssetCount: 0,
    duplicateRequests: 0,
    peakConcurrency: 0,
  };
}

export function computeGalleryLoadingState(inputs: GalleryLoadingInputs): GalleryLoadingViewState {
  const {
    hasSession,
    elapsedMs,
    first3dFrameReady,
    themeReady,
    glbExpected,
    glbLoaded,
    glbFailed,
    artTotal,
    artReady,
    artInFlight,
  } = inputs;

  // Test room (no generated session): ready as soon as first 3D frame renders
  if (!hasSession) {
    const isReadyToEnter = first3dFrameReady;
    return {
      stage: isReadyToEnter ? "ready" : "theme",
      done: isReadyToEnter ? 1 : 0,
      total: 1,
      percent: isReadyToEnter ? 100 : undefined,
      isReadyToEnter,
      showOverlay: !isReadyToEnter && elapsedMs >= LOADING_ANTI_FLASH_MS,
      isSlow: !isReadyToEnter && elapsedMs >= LOADING_SLOW_THRESHOLD_MS,
      canEnterAnyway: !isReadyToEnter && elapsedMs >= LOADING_ESCAPE_THRESHOLD_MS,
    };
  }

  const glbSettled = glbLoaded + glbFailed;
  // Require initial room structure & visible objects (either all expected or >= 65% once first 3D frame rendered, or 0 expected)
  const glbRoomReady =
    glbExpected === 0
      ? themeReady && elapsedMs >= 250
      : glbSettled >= glbExpected;

  // Require at least initial nearby artworks (or all artworks if small museum <= 6) when artworks exist
  const initialArtTarget = artTotal === 0 ? 0 : Math.min(artTotal, 6);
  const artRoomReady =
    artTotal === 0 || artReady >= initialArtTarget || (artReady > 0 && artInFlight === 0);

  const isReadyToEnter = first3dFrameReady && themeReady && glbRoomReady && artRoomReady;

  let stage: GalleryLoadingStage = "theme";
  let done = 0;
  let total = 0;
  let percent: number | undefined;

  if (!themeReady) {
    stage = "theme";
    percent = undefined;
  } else if (!glbRoomReady && glbExpected > 0) {
    stage = "objects";
    done = Math.min(glbExpected, glbSettled);
    total = glbExpected;
    const totalUnits = glbExpected + initialArtTarget;
    percent = totalUnits > 0 ? Math.min(96, Math.round(((done + Math.min(initialArtTarget, artReady)) / totalUnits) * 100)) : undefined;
  } else if (!artRoomReady && initialArtTarget > 0) {
    stage = "artworks";
    done = Math.min(initialArtTarget, artReady);
    total = initialArtTarget;
    const totalUnits = glbExpected + initialArtTarget;
    percent = totalUnits > 0 ? Math.min(98, Math.round(((glbExpected + done) / totalUnits) * 100)) : undefined;
  } else {
    stage = "ready";
    done = glbExpected + initialArtTarget;
    total = Math.max(1, done);
    percent = isReadyToEnter ? 100 : 98;
  }

  return {
    stage,
    done,
    total,
    percent,
    isReadyToEnter,
    showOverlay: !isReadyToEnter && elapsedMs >= LOADING_ANTI_FLASH_MS,
    isSlow: !isReadyToEnter && elapsedMs >= LOADING_SLOW_THRESHOLD_MS,
    canEnterAnyway: !isReadyToEnter && elapsedMs >= LOADING_ESCAPE_THRESHOLD_MS,
  };
}
