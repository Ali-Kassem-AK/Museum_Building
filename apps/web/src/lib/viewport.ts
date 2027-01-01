import { useEffect, useState } from "react";

export interface ViewportProbeInput {
  innerWidth: number;
  innerHeight: number;
  orientationPortraitMatch: boolean | null;
  coarsePointer: boolean;
  maxTouchPoints: number;
}

export interface PointerLockEligibilityInput {
  coarsePointer: boolean;
  anyCoarsePointer: boolean;
  finePointer: boolean;
  hoverNone: boolean;
  maxTouchPoints: number;
  hasTouchEvents: boolean;
  lastPointerType?: string | null;
}

/**
 * Pure guard that strictly blocks Pointer Lock (`requestPointerLock`) on ALL smartphones,
 * tablets, and touch-capable devices — and also whenever the active input is touch or pen.
 * Prevents Chrome Android's disruptive "to show your cursor, switch apps, reload or go back"
 * banner and ensures touch drag-to-look can never be hijacked or locked.
 */
export function isPointerLockAllowed(input: PointerLockEligibilityInput): boolean {
  if (input.coarsePointer || input.anyCoarsePointer || input.hoverNone) return false;
  if (input.maxTouchPoints > 0 || input.hasTouchEvents) return false;
  if (!input.finePointer) return false;
  if (
    input.lastPointerType &&
    input.lastPointerType !== "mouse"
  ) {
    return false;
  }
  return true;
}

export interface MobileViewportState {
  width: number;
  height: number;
  visualWidth: number;
  visualHeight: number;
  isPortrait: boolean;
  isCoarsePointer: boolean;
  canUsePointerLock: boolean;
  showLandscapeGate: boolean;
}

export interface ResponsiveCameraFraming {
  fov: number;
  thirdPersonDist: number;
  thirdPersonPivotY: number;
  thirdPersonLookOffsetY: number;
}

/** Short-side threshold below which a touch/coarse device is treated as a phone rather than a large tablet. */
export const PHONE_SHORT_SIDE_MAX_PX = 600;

/**
 * Pure portrait-phone gate detector.
 * - Uses matchMedia("(orientation: portrait)") when available, combined with window inner dimensions.
 * - Triggers ONLY on portrait mobile phones (coarse/touch pointer AND short side < 600px).
 * - Never triggers on desktop browsers, landscape phones, or larger tablets (>= 600px short side).
 */
export function shouldShowLandscapeGate(input: ViewportProbeInput): boolean {
  const w = Math.max(1, input.innerWidth);
  const h = Math.max(1, input.innerHeight);

  const isPortraitByDims = h > w;
  const isPortrait =
    input.orientationPortraitMatch !== null
      ? input.orientationPortraitMatch && isPortraitByDims
      : isPortraitByDims;

  if (!isPortrait) return false;

  const isTouchPhonePointer = input.coarsePointer || input.maxTouchPoints > 0;
  if (!isTouchPhonePointer) return false;

  const shortSide = Math.min(w, h);
  return shortSide < PHONE_SHORT_SIDE_MAX_PX;
}

/**
 * Parses ?debug=1 from either location.search (/?debug=1#walk) or location.hash (/#walk?debug=1).
 * Normal visitors see zero developer telemetry unless debug=1 is explicitly enabled.
 */
export function isDebugModeEnabled(search: string, hash: string): boolean {
  const checkParams = (raw: string): boolean => {
    const query = raw.startsWith("?") ? raw.slice(1) : raw;
    if (!query) return false;
    const params = new URLSearchParams(query);
    const val = params.get("debug");
    return val === "1" || val === "true";
  };

  if (checkParams(search)) return true;

  const qIdx = hash.indexOf("?");
  if (qIdx >= 0) {
    return checkParams(hash.slice(qIdx + 1));
  }
  return false;
}

/**
 * Extracts the canonical route segment from a location.hash, stripping any trailing query (?debug=1).
 */
export function parseHashRoute(hash: string): string {
  const stripped = hash.replace(/^#\/?/, "");
  const qIdx = stripped.indexOf("?");
  return qIdx >= 0 ? stripped.slice(0, qIdx) : stripped;
}

/**
 * Extracts the private guest share token from a fragment route (`#visit/<token>`).
 * Keeping the share token strictly in the URL fragment prevents it from appearing in HTTP
 * requests or static-host access logs.
 */
export function parseVisitTokenFromHash(hash: string): string | null {
  const route = parseHashRoute(hash);
  if (!route.startsWith("visit/")) return null;
  const token = decodeURIComponent(route.slice("visit/".length)).trim();
  return token.length >= 16 ? token : null;
}

/**
 * Computes comfortable responsive third-person framing for short landscape phones vs desktop
 * without breaking wall/ceiling spring-arm collision bounds.
 */
export function getResponsiveCameraFraming(
  width: number,
  height: number,
): ResponsiveCameraFraming {
  const safeH = Math.max(1, height);
  const aspect = width / safeH;

  // Short wide landscape phones (e.g., 800x360, 844x390, 932x430, 1080x480)
  if (safeH <= 500 && aspect >= 1.8) {
    return {
      fov: 60,
      thirdPersonDist: 2.75,
      thirdPersonPivotY: 1.42,
      thirdPersonLookOffsetY: -0.08,
    };
  }

  // Standard desktop / tablet landscape
  return {
    fov: 62,
    thirdPersonDist: 3.3,
    thirdPersonPivotY: 1.42,
    thirdPersonLookOffsetY: -0.06,
  };
}

function readViewportState(): MobileViewportState {
  if (typeof window === "undefined") {
    return {
      width: 1280,
      height: 760,
      visualWidth: 1280,
      visualHeight: 760,
      isPortrait: false,
      isCoarsePointer: false,
      canUsePointerLock: false,
      showLandscapeGate: false,
    };
  }

  const innerWidth = window.innerWidth || 1;
  const innerHeight = window.innerHeight || 1;
  const vv = window.visualViewport;
  const visualWidth = vv ? Math.round(vv.width) : innerWidth;
  const visualHeight = vv ? Math.round(vv.height) : innerHeight;

  const orientationPortraitMatch =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(orientation: portrait)").matches
      : null;

  const coarsePointer =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches
      : false;

  const anyCoarsePointer =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(any-pointer: coarse)").matches
      : false;

  const finePointer =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: fine)").matches
      : false;

  const hoverNone =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(hover: none)").matches
      : false;

  const maxTouchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0;
  const hasTouchEvents = "ontouchstart" in window;

  const canUsePointerLock = isPointerLockAllowed({
    coarsePointer,
    anyCoarsePointer,
    finePointer,
    hoverNone,
    maxTouchPoints,
    hasTouchEvents,
  });

  const showLandscapeGate = shouldShowLandscapeGate({
    innerWidth,
    innerHeight,
    orientationPortraitMatch,
    coarsePointer,
    maxTouchPoints,
  });

  const isPortrait =
    orientationPortraitMatch !== null
      ? orientationPortraitMatch && innerHeight > innerWidth
      : innerHeight > innerWidth;

  return {
    width: innerWidth,
    height: innerHeight,
    visualWidth,
    visualHeight,
    isPortrait,
    isCoarsePointer: coarsePointer || anyCoarsePointer || maxTouchPoints > 0 || hasTouchEvents,
    canUsePointerLock,
    showLandscapeGate,
  };
}

/**
 * Tracks viewport orientation and device pointer type cleanly across resize, orientationchange,
 * orientation media-query changes, visibilitychange, and bfcache pageshow.
 */
export function useMobileViewport(): MobileViewportState {
  const [state, setState] = useState<MobileViewportState>(() => readViewportState());

  useEffect(() => {
    const sync = () => {
      const next = readViewportState();
      setState((prev) => {
        if (
          prev.width === next.width &&
          prev.height === next.height &&
          prev.visualWidth === next.visualWidth &&
          prev.visualHeight === next.visualHeight &&
          prev.isPortrait === next.isPortrait &&
          prev.isCoarsePointer === next.isCoarsePointer &&
          prev.canUsePointerLock === next.canUsePointerLock &&
          prev.showLandscapeGate === next.showLandscapeGate
        ) {
          return prev;
        }
        return next;
      });
    };

    const orientationMq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(orientation: portrait)")
        : null;

    const onVisibility = () => {
      if (!document.hidden) sync();
    };

    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", onVisibility);
    orientationMq?.addEventListener?.("change", sync);

    // Track visualViewport for accurate telemetry measurements without driving container CSS jitter
    const vv = window.visualViewport;
    vv?.addEventListener?.("resize", sync);

    sync();

    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", onVisibility);
      orientationMq?.removeEventListener?.("change", sync);
      vv?.removeEventListener?.("resize", sync);
    };
  }, []);

  return state;
}
