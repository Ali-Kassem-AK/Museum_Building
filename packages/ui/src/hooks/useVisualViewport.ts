import { useEffect, useState } from "react";

export interface VisualViewportMetrics {
  keyboardInsetPx: number;
  visualHeight: number;
  isKeyboardOpen: boolean;
}

/**
 * Tracks the on-screen keyboard inset via `window.visualViewport` (Section 2A.3, R-039)
 * and publishes `--om-keyboard-inset` on `<html>` so sticky action bars and bottom sheets
 * ride cleanly above the mobile keyboard even where `interactive-widget=resizes-content`
 * is unsupported (e.g. iOS Safari).
 */
export function useVisualViewport(): VisualViewportMetrics {
  const [metrics, setMetrics] = useState<VisualViewportMetrics>(() => ({
    keyboardInsetPx: 0,
    visualHeight: typeof window !== "undefined" ? window.innerHeight : 844,
    isKeyboardOpen: false,
  }));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;

    const update = () => {
      const layoutH = window.innerHeight;
      const visualH = vv ? Math.round(vv.height) : layoutH;
      const offsetTop = vv ? Math.round(vv.offsetTop) : 0;
      const rawInset = Math.max(0, layoutH - visualH - offsetTop);
      // Treat insets >= 100px as an open virtual keyboard (ignores small browser bar shifts)
      const isKeyboardOpen = rawInset >= 100;
      const keyboardInsetPx = isKeyboardOpen ? rawInset : 0;

      document.documentElement.style.setProperty("--om-keyboard-inset", `${keyboardInsetPx}px`);
      document.documentElement.style.setProperty("--om-vv-offset-bottom", `${keyboardInsetPx}px`);
      setMetrics((prev) =>
        prev.keyboardInsetPx === keyboardInsetPx &&
        prev.visualHeight === visualH &&
        prev.isKeyboardOpen === isKeyboardOpen
          ? prev
          : { keyboardInsetPx, visualHeight: visualH, isKeyboardOpen },
      );
    };

    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);

    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.documentElement.style.setProperty("--om-keyboard-inset", "0px");
      document.documentElement.style.setProperty("--om-vv-offset-bottom", "0px");
    };
  }, []);

  return metrics;
}
