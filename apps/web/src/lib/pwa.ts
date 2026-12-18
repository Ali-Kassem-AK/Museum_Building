import { useCallback, useEffect, useState } from "react";

export type PwaPlatform = "ios" | "android" | "desktop";

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export const PWA_DISMISS_STORAGE_KEY = "om_pwa_install_dismissed_v1";

export function detectPwaPlatform(userAgent: string, maxTouchPoints = 0): PwaPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && maxTouchPoints > 1)) {
    return "ios";
  }
  if (ua.includes("android")) {
    return "android";
  }
  return "desktop";
}

export function isInstalledDisplayMode(input: {
  matchFullscreen: boolean;
  matchStandalone: boolean;
  navigatorStandalone: boolean;
}): boolean {
  return input.matchFullscreen || input.matchStandalone || input.navigatorStandalone;
}

export function shouldShowInstallBanner(input: {
  installed: boolean;
  dismissed: boolean;
  hasDeferredPrompt: boolean;
  platform: PwaPlatform;
}): boolean {
  if (input.installed || input.dismissed) return false;
  if (input.hasDeferredPrompt) return true;
  return input.platform === "android" || input.platform === "ios";
}

// Module-level store so early beforeinstallprompt events fired before React mounts are never lost
let deferredPromptEvent: BeforeInstallPromptEvent | null = null;
let installedByEvent = false;
const listeners = new Set<() => void>();
let globalListenersAttached = false;

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

export function initPwaListeners(): void {
  if (globalListenersAttached || typeof window === "undefined") return;
  globalListenersAttached = true;

  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    deferredPromptEvent = ev as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredPromptEvent = null;
    installedByEvent = true;
    notifyListeners();
  });
}

export function registerPwaServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const isSecureContext =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureContext) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
      // Graceful fallback — ordinary browser mode remains 100% functional
    });
  });
}

function readInstalledState(): boolean {
  if (typeof window === "undefined") return false;
  if (installedByEvent) return true;
  const matchFullscreen =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(display-mode: fullscreen)").matches
      : false;
  const matchStandalone =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(display-mode: standalone)").matches
      : false;
  const navigatorStandalone = Boolean(
    (navigator as unknown as { standalone?: boolean }).standalone,
  );
  return isInstalledDisplayMode({ matchFullscreen, matchStandalone, navigatorStandalone });
}

function readDismissedState(): boolean {
  try {
    return window.localStorage.getItem(PWA_DISMISS_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export interface PwaInstallState {
  platform: PwaPlatform;
  installed: boolean;
  canPromptInstall: boolean;
  visible: boolean;
  triggerInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismiss: () => void;
}

export function usePwaInstall(): PwaInstallState {
  const [platform] = useState<PwaPlatform>(() =>
    typeof navigator !== "undefined"
      ? detectPwaPlatform(navigator.userAgent, navigator.maxTouchPoints || 0)
      : "desktop",
  );
  const [installed, setInstalled] = useState<boolean>(() => readInstalledState());
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissedState());
  const [hasPrompt, setHasPrompt] = useState<boolean>(() => deferredPromptEvent !== null);

  useEffect(() => {
    initPwaListeners();
    const sync = () => {
      setInstalled(readInstalledState());
      setHasPrompt(deferredPromptEvent !== null);
    };
    listeners.add(sync);

    const mqFull =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: fullscreen)")
        : null;
    const mqStand =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    mqFull?.addEventListener?.("change", sync);
    mqStand?.addEventListener?.("change", sync);

    sync();
    return () => {
      listeners.delete(sync);
      mqFull?.removeEventListener?.("change", sync);
      mqStand?.removeEventListener?.("change", sync);
    };
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(PWA_DISMISS_STORAGE_KEY, "1");
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const triggerInstall = useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    const promptEv = deferredPromptEvent;
    if (!promptEv) return "unavailable";
    try {
      await promptEv.prompt();
      const choice = await promptEv.userChoice;
      deferredPromptEvent = null;
      setHasPrompt(false);
      if (choice.outcome === "accepted") {
        setInstalled(true);
        return "accepted";
      }
      dismiss();
      return "dismissed";
    } catch {
      return "unavailable";
    }
  }, [dismiss]);

  const visible = shouldShowInstallBanner({
    installed,
    dismissed,
    hasDeferredPrompt: hasPrompt,
    platform,
  });

  return {
    platform,
    installed,
    canPromptInstall: hasPrompt,
    visible,
    triggerInstall,
    dismiss,
  };
}
