import { useEffect, useState } from "react";

export interface LowEndModeState {
  isLowEnd: boolean;
  prefersReducedMotion: boolean;
  saveData: boolean;
  slowConnection: boolean;
  isCoarsePointer: boolean;
}

interface NavigatorNetworkHints extends Navigator {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
  };
}

export function detectLowEndMode(): LowEndModeState {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      isLowEnd: false,
      prefersReducedMotion: false,
      saveData: false,
      slowConnection: false,
      isCoarsePointer: false,
    };
  }

  const nav = navigator as NavigatorNetworkHints;
  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const prefersReducedData =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-data: reduce)").matches;
  const isCoarsePointer =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(pointer: coarse)").matches ||
      window.matchMedia("(any-pointer: coarse)").matches);

  const saveData = Boolean(nav.connection?.saveData) || prefersReducedData;
  const eff = nav.connection?.effectiveType ?? "";
  const slowConnection = eff === "slow-2g" || eff === "2g" || eff === "3g";
  const lowMem = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
  const lowCpu = typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= 4;

  const isLowEnd = prefersReducedMotion || saveData || lowMem || lowCpu;
  return {
    isLowEnd,
    prefersReducedMotion,
    saveData,
    slowConnection,
    isCoarsePointer,
  };
}

/**
 * Tracks low-end device signals (`deviceMemory <= 4`, `hardwareConcurrency <= 4`,
 * `prefers-reduced-motion`, `prefers-reduced-data`, `Save-Data`) per Section 2A.6.
 * Applies `data-low-end="true"` to `<html>` so CSS disables non-essential animations.
 */
export function useLowEndMode(): LowEndModeState {
  const [state, setState] = useState<LowEndModeState>(() => detectLowEndMode());

  useEffect(() => {
    const sync = () => {
      const next = detectLowEndMode();
      if (typeof document !== "undefined") {
        if (next.isLowEnd) {
          document.documentElement.dataset.lowEnd = "true";
        } else {
          delete document.documentElement.dataset.lowEnd;
        }
      }
      setState(next);
    };

    sync();

    const mqMotion =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const nav = navigator as NavigatorNetworkHints;
    mqMotion?.addEventListener?.("change", sync);
    nav.connection?.addEventListener?.("change", sync);

    return () => {
      mqMotion?.removeEventListener?.("change", sync);
      nav.connection?.removeEventListener?.("change", sync);
    };
  }, []);

  return state;
}
