/**
 * Section 8 — Real-Progress Museum Loading Stage Evaluator & Telemetry.
 *
 * - Real progress only from museum fetches, theme loading, GLTFLoader / LoadingManager,
 *   and initial nearby artwork textures.
 * - Never moves backward (monotonic high-water percentage) and never fakes movement.
 * - Exact stages: "opening" ("Opening the museum…"), "hanging" ("Hanging the artwork…"),
 *   "almost-ready" ("Almost ready…").
 * - Shows room only after its shell, nearby objects, and first textures are ready, then 300ms crossfade.
 * - Slow notice after 15 seconds ("This is taking longer than usual."); keeps loading.
 * - Honest failure state ("The museum couldn’t load." with "Try again").
 */

export type GalleryLoadingStage = "opening" | "hanging" | "almost-ready";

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
  /** Optional real byte-level progress sum [0..glbExpected] from GLTFLoader/LoadingManager. */
  glbProgressUnits?: number;
  artTotal: number;
  artReady: number;
  artInFlight: number;
  /** Previous reported percent so progress never moves backward. */
  previousPercent?: number;
  /** True when museum fetch or scene initialization has failed unrecoverably. */
  failed?: boolean;
}

export interface GalleryLoadingViewState {
  stage: GalleryLoadingStage;
  done: number;
  total: number;
  /** Strictly monotonic 0..100 real progress percentage. */
  percent: number;
  isReadyToEnter: boolean;
  showOverlay: boolean;
  isSlow: boolean;
  failed: boolean;
}

export const LOADING_SLOW_THRESHOLD_MS = 15_000;
export const LOADING_CROSSFADE_MS = 300;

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
    glbProgressUnits,
    artTotal,
    artReady,
    artInFlight,
    previousPercent = 0,
    failed = false,
  } = inputs;

  const floorPct = Math.max(0, Math.min(100, Math.round(previousPercent)));

  if (failed) {
    return {
      stage: "opening",
      done: 0,
      total: 1,
      percent: floorPct,
      isReadyToEnter: false,
      showOverlay: true,
      isSlow: false,
      failed: true,
    };
  }

  // Test room (no generated session): ready as soon as first 3D frame renders
  if (!hasSession) {
    const isReadyToEnter = first3dFrameReady;
    const rawPct = isReadyToEnter ? 100 : 0;
    const percent = Math.max(floorPct, rawPct);
    return {
      stage: isReadyToEnter ? "almost-ready" : "opening",
      done: isReadyToEnter ? 1 : 0,
      total: 1,
      percent,
      isReadyToEnter,
      showOverlay: !isReadyToEnter,
      isSlow: !isReadyToEnter && elapsedMs >= LOADING_SLOW_THRESHOLD_MS,
      failed: false,
    };
  }

  const glbSettled = glbLoaded + glbFailed;
  const glbUnitsDone = Math.min(
    glbExpected,
    Math.max(glbSettled, glbProgressUnits ?? glbSettled),
  );
  const glbRoomReady = glbExpected === 0 ? themeReady : glbSettled >= glbExpected;

  // Require initial nearby artworks (or all artworks if <= 6) when artworks exist
  const initialArtTarget = artTotal === 0 ? 0 : Math.min(artTotal, 6);
  const artUnitsDone = Math.min(initialArtTarget, artReady);
  const artRoomReady =
    artTotal === 0 || artReady >= initialArtTarget || (artReady > 0 && artInFlight === 0);

  const isReadyToEnter = first3dFrameReady && themeReady && glbRoomReady && artRoomReady;

  // Real progress units: theme (1) + shell first frame (1) + initial-room GLBs + initial artworks
  const totalUnits = 2 + glbExpected + initialArtTarget;
  const completedUnits =
    (themeReady ? 1 : 0) +
    (first3dFrameReady ? 1 : 0) +
    glbUnitsDone +
    artUnitsDone;

  const computedPct = isReadyToEnter
    ? 100
    : Math.min(99, Math.round((completedUnits / Math.max(1, totalUnits)) * 100));
  const percent = Math.max(floorPct, computedPct);

  let stage: GalleryLoadingStage = "opening";
  if (isReadyToEnter || (themeReady && glbRoomReady && artRoomReady)) {
    stage = "almost-ready";
  } else if (themeReady && glbRoomReady && initialArtTarget > 0) {
    stage = "hanging";
  } else {
    stage = "opening";
  }

  return {
    stage,
    done: Math.round(completedUnits),
    total: totalUnits,
    percent,
    isReadyToEnter,
    showOverlay: !isReadyToEnter,
    isSlow: !isReadyToEnter && elapsedMs >= LOADING_SLOW_THRESHOLD_MS,
    failed: false,
  };
}
