import { STAGE_H, STAGE_W } from "./textLayout.js";

/**
 * Caches each style's static SVG backdrop to an offscreen HTMLCanvasElement bitmap
 * (DPR capped at 2) so heavy SVG textures/filters rasterize once and never cost
 * per-frame paint during 60 fps animations or thumbnail scrolling (Section 4).
 */

interface StaticBitmapEntry {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const bitmapCache = new Map<string, StaticBitmapEntry>();
const pendingDecodes = new Map<string, Promise<HTMLCanvasElement | null>>();

function cacheKey(styleId: string, targetW: number, targetH: number): string {
  return `${styleId}@${targetW}x${targetH}`;
}

export function getCachedStaticBackdrop(
  styleId: string,
  targetW = STAGE_W,
  targetH = STAGE_H,
): HTMLCanvasElement | null {
  return bitmapCache.get(cacheKey(styleId, targetW, targetH))?.canvas ?? null;
}

/**
 * Rasterizes pure static SVG markup (no external web fonts) onto an offscreen canvas bitmap.
 * Deduplicated and cached permanently per (styleId, size). Never rejects.
 */
export function loadStaticBackdropBitmap(
  styleId: string,
  buildSvg: () => string,
  targetW = STAGE_W,
  targetH = STAGE_H,
): Promise<HTMLCanvasElement | null> {
  const key = cacheKey(styleId, targetW, targetH);
  const existing = bitmapCache.get(key);
  if (existing) return Promise.resolve(existing.canvas);

  const inFlight = pendingDecodes.get(key);
  if (inFlight) return inFlight;

  if (
    typeof document === "undefined" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof Image === "undefined"
  ) {
    return Promise.resolve(null);
  }

  const promise = new Promise<HTMLCanvasElement | null>((resolve) => {
    let url: string | null = null;
    try {
      const svgMarkup = buildSvg();
      const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, targetW, targetH);
            bitmapCache.set(key, { canvas, width: targetW, height: targetH });
            resolve(canvas);
          } else {
            resolve(null);
          }
        } catch {
          resolve(null);
        } finally {
          if (url) URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        if (url) URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      if (url) URL.revokeObjectURL(url);
      resolve(null);
    }
  }).finally(() => {
    pendingDecodes.delete(key);
  });

  pendingDecodes.set(key, promise);
  return promise;
}

export function clearStaticBackdropCache(): void {
  bitmapCache.clear();
  pendingDecodes.clear();
}
