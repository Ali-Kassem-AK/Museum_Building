import { useEffect, useState } from "react";
import { isRestrictedInAppBrowser } from "../auth/inAppBrowser.js";

export const MOBILE_WELCOME_DONE_KEY = "om_mobile_welcome_done_v1";
export const FULLSCREEN_WANTED_KEY = "om_fullscreen_wanted_v1";
export const PHONE_SHORT_SIDE_LIMIT_PX = 600;

export type WelcomeStep = "rotate" | "fullscreen";
export type Step2Variant = "android-fullscreen" | "iphone-safari" | "skip";

export interface MobileEntryCapabilities {
  isPhone: boolean;
  isLandscape: boolean;
  isInAppBrowser: boolean;
  canFullscreen: boolean;
  canOrientationLock: boolean;
  isIPhone: boolean;
  isSafari: boolean;
  isFullscreen: boolean;
  isStandalone: boolean;
}

export function isIPhoneUserAgent(ua: string): boolean {
  return /\b(iPhone|iPod)\b/i.test(ua);
}

/**
 * Identifies iOS Safari specifically (excluding Chrome CriOS, Firefox FxiOS, Edge EdgiOS,
 * Opera OPiOS, DuckDuckGo, Google app, Android Chrome, and restricted social in-app WebViews).
 */
export function isSafariBrowserUserAgent(ua: string): boolean {
  if (!ua) return false;
  if (isRestrictedInAppBrowser(ua)) return false;
  if (!/Safari/i.test(ua)) return false;
  if (
    /\b(CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|YaBrowser|SamsungBrowser|Chrome|Chromium|Android|Firefox|EdgA|OPT)\b/i.test(
      ua,
    )
  ) {
    return false;
  }
  return true;
}

export function isPhoneDevice(input: {
  coarsePointer: boolean;
  width: number;
  height: number;
}): boolean {
  if (!input.coarsePointer) return false;
  const shortSide = Math.min(Math.max(1, input.width), Math.max(1, input.height));
  return shortSide < PHONE_SHORT_SIDE_LIMIT_PX;
}

/**
 * Feature-first fullscreen check (Section 6):
 * - Checks Element.prototype.requestFullscreen and document.fullscreenEnabled.
 * - Also excludes iPhone user agents because iPhone browsers cannot fullscreen a webpage
 *   (ensuring DevTools/Playwright iPhone emulation behaves identically to real iPhones).
 */
export function supportsElementFullscreen(
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
  ua: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
): boolean {
  if (!doc) return false;
  if (isIPhoneUserAgent(ua)) return false;
  const el = doc.documentElement;
  if (!el || typeof el.requestFullscreen !== "function") return false;
  if ("fullscreenEnabled" in doc && doc.fullscreenEnabled === false) return false;
  return true;
}

export function supportsOrientationLock(
  scr: Screen | undefined = typeof screen !== "undefined" ? screen : undefined,
): boolean {
  const ori = scr?.orientation as (ScreenOrientation & { lock?: unknown }) | undefined;
  return typeof ori?.lock === "function";
}

export function readIsCurrentlyFullscreen(
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
): boolean {
  if (doc?.fullscreenElement) return true;
  if (
    win &&
    typeof win.matchMedia === "function" &&
    win.matchMedia("(display-mode: fullscreen)").matches
  ) {
    return true;
  }
  return false;
}

export function readIsStandaloneDisplay(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
  nav: Navigator | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
  if (
    win &&
    typeof win.matchMedia === "function" &&
    win.matchMedia("(display-mode: standalone)").matches
  ) {
    return true;
  }
  return Boolean((nav as (Navigator & { standalone?: boolean }) | undefined)?.standalone);
}

export function readMobileEntryCapabilities(): MobileEntryCapabilities {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      isPhone: false,
      isLandscape: true,
      isInAppBrowser: false,
      canFullscreen: false,
      canOrientationLock: false,
      isIPhone: false,
      isSafari: false,
      isFullscreen: false,
      isStandalone: false,
    };
  }

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const coarsePointer =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches
      : false;
  const width = window.innerWidth || 1;
  const height = window.innerHeight || 1;
  const isLandscape =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(orientation: landscape)").matches
      : width > height;

  const isPhone = isPhoneDevice({ coarsePointer, width, height });
  const isInAppBrowser = isRestrictedInAppBrowser(ua);
  const canFullscreen = supportsElementFullscreen(document, ua);
  const canOrientationLock = canFullscreen && supportsOrientationLock(window.screen);
  const isIPhone = isIPhoneUserAgent(ua);
  const isSafari = isSafariBrowserUserAgent(ua);
  const isFullscreen = readIsCurrentlyFullscreen(document, window);
  const isStandalone = readIsStandaloneDisplay(window, navigator);

  return {
    isPhone,
    isLandscape,
    isInAppBrowser,
    canFullscreen,
    canOrientationLock,
    isIPhone,
    isSafari,
    isFullscreen,
    isStandalone,
  };
}

export function resolveStep2Variant(caps: Pick<
  MobileEntryCapabilities,
  "canFullscreen" | "isFullscreen" | "isSafari" | "isStandalone"
>): Step2Variant {
  if (caps.isFullscreen) return "skip";
  if (caps.canFullscreen) return "android-fullscreen";
  if (caps.isSafari && !caps.isStandalone) return "iphone-safari";
  return "skip";
}

export function readWelcomeCompleted(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.sessionStorage.getItem(MOBILE_WELCOME_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWelcomeCompleted(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(MOBILE_WELCOME_DONE_KEY, "1");
  } catch {
    // Ignore storage restrictions
  }
}

const wantedListeners = new Set<() => void>();

export function readFullscreenWanted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(FULLSCREEN_WANTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function setFullscreenWanted(wanted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (wanted) {
      window.sessionStorage.setItem(FULLSCREEN_WANTED_KEY, "1");
    } else {
      window.sessionStorage.removeItem(FULLSCREEN_WANTED_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
  for (const fn of wantedListeners) fn();
}

export function shouldStartMobileWelcome(
  caps: MobileEntryCapabilities,
  alreadyCompleted: boolean,
): WelcomeStep | null {
  if (!caps.isPhone) return null;
  if (caps.isInAppBrowser) return null;
  if (alreadyCompleted) return null;

  if (!caps.isLandscape) {
    return "rotate";
  }
  const step2 = resolveStep2Variant(caps);
  if (step2 === "skip") return null;
  return "fullscreen";
}

/**
 * Directly requests documentElement fullscreen inside a user tap handler, then
 * attempts landscape orientation lock while ignoring orientation lock errors.
 */
export function requestAppFullscreenAndLandscape(): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  const el = document.documentElement;
  if (!el || typeof el.requestFullscreen !== "function") {
    return Promise.resolve(false);
  }
  try {
    const req = el.requestFullscreen({ navigationUI: "hide" });
    return Promise.resolve(req)
      .then(async () => {
        setFullscreenWanted(true);
        try {
          const ori = window.screen?.orientation as
            | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
            | undefined;
          if (typeof ori?.lock === "function") {
            await ori.lock("landscape").catch(() => {});
          }
        } catch {
          // Ignore orientation lock failures per spec Section 5
        }
        return true;
      })
      .catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

export function exitAppFullscreen(): Promise<void> {
  setFullscreenWanted(false);
  if (typeof document === "undefined" || !document.fullscreenElement) {
    return Promise.resolve();
  }
  try {
    return Promise.resolve(document.exitFullscreen()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

export interface FullscreenState {
  isFullscreen: boolean;
  canFullscreen: boolean;
  isPhone: boolean;
  wanted: boolean;
}

export function useFullscreenState(): FullscreenState {
  const [state, setState] = useState<FullscreenState>(() => {
    const caps = readMobileEntryCapabilities();
    return {
      isFullscreen: caps.isFullscreen,
      canFullscreen: caps.canFullscreen,
      isPhone: caps.isPhone,
      wanted: readFullscreenWanted(),
    };
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const sync = () => {
      const caps = readMobileEntryCapabilities();
      const wanted = readFullscreenWanted();
      setState((prev) => {
        if (
          prev.isFullscreen === caps.isFullscreen &&
          prev.canFullscreen === caps.canFullscreen &&
          prev.isPhone === caps.isPhone &&
          prev.wanted === wanted
        ) {
          return prev;
        }
        return {
          isFullscreen: caps.isFullscreen,
          canFullscreen: caps.canFullscreen,
          isPhone: caps.isPhone,
          wanted,
        };
      });
    };

    wantedListeners.add(sync);
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    const mqFs =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: fullscreen)")
        : null;
    mqFs?.addEventListener?.("change", sync);

    sync();
    return () => {
      wantedListeners.delete(sync);
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      mqFs?.removeEventListener?.("change", sync);
    };
  }, []);

  return state;
}
