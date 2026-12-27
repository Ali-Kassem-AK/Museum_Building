import { mulberry32, hashSeed } from "./prng.js";

/**
 * Generates ONE 512 x 512 monochrome noise tile once and reuses it across all styles
 * at the opacity each style specifies (Section 1).
 */

export const GRAIN_TILE_SIZE = 512;

let cachedGrainCanvas: HTMLCanvasElement | null = null;
let cachedGrainDataUrl: string | null = null;

export function getGrainTileCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (cachedGrainCanvas) return cachedGrainCanvas;

  const canvas = document.createElement("canvas");
  canvas.width = GRAIN_TILE_SIZE;
  canvas.height = GRAIN_TILE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof ctx.createImageData !== "function") {
    return null;
  }

  const img = ctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
  const data = img.data;
  const rng = mulberry32(hashSeed("our-museum-grain-512"));

  for (let i = 0; i < data.length; i += 4) {
    // Soft bell-like monochrome grain centered at mid-gray with subtle dark/light specks
    const v = Math.floor(((rng() + rng()) * 0.5) * 255);
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  cachedGrainCanvas = canvas;
  return canvas;
}

export function getGrainTileDataUrl(): string | null {
  if (cachedGrainDataUrl) return cachedGrainDataUrl;
  const canvas = getGrainTileCanvas();
  if (!canvas || typeof canvas.toDataURL !== "function") return null;
  try {
    cachedGrainDataUrl = canvas.toDataURL("image/png");
    return cachedGrainDataUrl;
  } catch {
    return null;
  }
}

export function drawGrainOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  opacity: number,
): void {
  if (opacity <= 0) return;
  const tile = getGrainTileCanvas();
  if (!tile || typeof ctx.createPattern !== "function") return;
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = "overlay";
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
