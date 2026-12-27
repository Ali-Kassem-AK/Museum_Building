import { useEffect, useRef, useState } from "react";
import type { Locale, WallTextStyleId } from "@our-museum/shared";
import { exportTitleStyleToCanvas } from "../../wallText/titleStyles/exportCanvas.js";

export interface LazyWallThumbSpec {
  id: string;
  styleId: WallTextStyleId;
  text: string;
  direction: "ltr" | "rtl";
  fontId?: string;
  color?: string;
}

const THUMB_CACHE = new Map<string, string>();
const MAX_THUMB_CACHE = 96;
const THUMB_W = 240;
const THUMB_H = 150;

function cacheKeyFor(spec: LazyWallThumbSpec): string {
  return `${spec.styleId}|${spec.direction}|${spec.fontId ?? ""}|${spec.color ?? ""}|${spec.text.slice(0, 48)}`;
}

function setCachedThumb(key: string, url: string): void {
  if (THUMB_CACHE.size >= MAX_THUMB_CACHE) {
    const oldest = THUMB_CACHE.keys().next().value;
    if (oldest !== undefined) THUMB_CACHE.delete(oldest);
  }
  THUMB_CACHE.set(key, url);
}

async function renderThumbnailDataUrl(spec: LazyWallThumbSpec): Promise<string | null> {
  if (typeof document === "undefined") return null;
  try {
    const full = await exportTitleStyleToCanvas({
      text: spec.text,
      direction: spec.direction,
      styleId: spec.styleId,
      width: 480,
      height: 300,
    });
    const out = document.createElement("canvas");
    out.width = THUMB_W;
    out.height = THUMB_H;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(full, 0, 0, THUMB_W, THUMB_H);
    const webp = out.toDataURL("image/webp", 0.8);
    return webp.startsWith("data:image/webp") ? webp : out.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Lazily renders real Canvas2D wall-text thumbnails — at most ONE per animation frame,
 * only while the container is visible (IntersectionObserver), inside requestIdleCallback,
 * and cached by (style, direction, font, color, text) (Section 2A.6 & 7.8, R-066, R-241).
 */
export function useLazyWallThumbnails(
  specs: readonly LazyWallThumbSpec[],
  enabled: boolean,
  _locale: Locale,
): {
  containerRef: React.RefObject<HTMLDivElement>;
  thumbs: Readonly<Record<string, string>>;
} {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [thumbs, setThumbs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const spec of specs) {
      const hit = THUMB_CACHE.get(cacheKeyFor(spec));
      if (hit) initial[spec.id] = hit;
    }
    return initial;
  });

  useEffect(() => {
    if (!enabled) {
      setVisible(false);
      return;
    }
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const el = containerRef.current;
    if (!el) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
        }
      },
      { rootMargin: "640px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);

  // Immediately hydrate cached entries when specs change
  useEffect(() => {
    const hits: Record<string, string> = {};
    let changed = false;
    for (const spec of specs) {
      const hit = THUMB_CACHE.get(cacheKeyFor(spec));
      if (hit) {
        hits[spec.id] = hit;
        changed = true;
      }
    }
    if (changed) {
      setThumbs((prev) => {
        let diff = false;
        for (const [k, v] of Object.entries(hits)) {
          if (prev[k] !== v) {
            diff = true;
            break;
          }
        }
        return diff ? { ...prev, ...hits } : prev;
      });
    }
  }, [specs]);

  // Render missing specs strictly 1 per animation frame via idle callback
  useEffect(() => {
    if (!enabled || !visible || typeof window === "undefined") return;
    let cancelled = false;
    let rafId = 0;
    let idleId = 0;
    let timeoutId = 0;

    const pending = specs.filter((spec) => !THUMB_CACHE.has(cacheKeyFor(spec)));
    if (pending.length === 0) return;

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    let idx = 0;

    const scheduleNext = () => {
      if (cancelled || idx >= pending.length) return;
      rafId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        const runWork = () => {
          if (cancelled || idx >= pending.length) return;
          const spec = pending[idx]!;
          idx += 1;
          const key = cacheKeyFor(spec);
          const cachedUrl = THUMB_CACHE.get(key) ?? null;
          if (cachedUrl) {
            if (!cancelled) {
              setThumbs((prev) =>
                prev[spec.id] === cachedUrl ? prev : { ...prev, [spec.id]: cachedUrl },
              );
            }
            scheduleNext();
            return;
          }
          void renderThumbnailDataUrl(spec).then((url) => {
            if (url) setCachedThumb(key, url);
            if (url && !cancelled) {
              setThumbs((prev) => (prev[spec.id] === url ? prev : { ...prev, [spec.id]: url }));
            }
            scheduleNext();
          });
        };

        if (typeof win.requestIdleCallback === "function") {
          idleId = win.requestIdleCallback(runWork, { timeout: 120 });
        } else {
          timeoutId = window.setTimeout(runWork, 0);
        }
      });
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (idleId && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [enabled, visible, specs]);

  return { containerRef, thumbs };
}
