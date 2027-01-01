import { useEffect } from "react";

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
  removeEventListener?: (type: "release", listener: () => void) => void;
}

interface WakeLockNavigatorLike {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
}

/**
 * Pure controller wrapping the Screen Wake Lock API (Section 7).
 * - Requests screen wake lock when active where supported.
 * - Re-requests automatically whenever the page becomes visible again after backgrounding.
 * - Safely ignores unsupported browsers, low-battery denials, or permission errors.
 */
export function createScreenWakeLockController(
  nav: WakeLockNavigatorLike | undefined = typeof navigator !== "undefined"
    ? (navigator as unknown as WakeLockNavigatorLike)
    : undefined,
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
) {
  let sentinel: WakeLockSentinelLike | null = null;
  let active = false;
  let requesting = false;

  const onSentinelRelease = () => {
    sentinel = null;
  };

  const requestLock = async (): Promise<boolean> => {
    if (!active || requesting) return false;
    if (doc && doc.visibilityState !== "visible") return false;
    const api = nav?.wakeLock;
    if (!api || typeof api.request !== "function") return false;
    if (sentinel && !sentinel.released) return true;

    requesting = true;
    try {
      const next = await api.request("screen");
      if (!active) {
        await next.release().catch(() => {});
        return false;
      }
      sentinel = next;
      sentinel.addEventListener?.("release", onSentinelRelease);
      return true;
    } catch {
      return false;
    } finally {
      requesting = false;
    }
  };

  const onVisibilityChange = () => {
    if (doc?.visibilityState === "visible" && active) {
      void requestLock();
    }
  };

  return {
    start(): void {
      if (active) return;
      active = true;
      doc?.addEventListener("visibilitychange", onVisibilityChange);
      void requestLock();
    },
    async stop(): Promise<void> {
      active = false;
      doc?.removeEventListener("visibilitychange", onVisibilityChange);
      const current = sentinel;
      sentinel = null;
      if (current) {
        current.removeEventListener?.("release", onSentinelRelease);
        try {
          await current.release();
        } catch {
          // Ignore release errors
        }
      }
    },
    isHeld(): boolean {
      return Boolean(sentinel && !sentinel.released);
    },
  };
}

export function useScreenWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const ctrl = createScreenWakeLockController();
    ctrl.start();
    return () => {
      void ctrl.stop();
    };
  }, [enabled]);
}
