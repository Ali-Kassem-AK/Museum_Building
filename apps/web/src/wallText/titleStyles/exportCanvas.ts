import type { WallTextStyleId } from "@our-museum/shared";
import { ensureTitleStyleFontLoaded } from "./fonts.js";
import { drawGrainOverlay } from "./grain.js";
import { getTitleStyleDefinition } from "./registry.js";
import { getCachedStaticBackdrop, loadStaticBackdropBitmap } from "./staticCache.js";
import { STAGE_H, STAGE_W, layoutStageText } from "./textLayout.js";

export interface CanvasExportParams {
  styleId: WallTextStyleId;
  text: string;
  direction: "ltr" | "rtl";
  scale?: number;
  width?: number;
  height?: number;
  /** Callback invoked when async static SVG bitmap or font finishes loading */
  onReady?: (canvas: HTMLCanvasElement) => void;
}

function paintCompositeCanvas(
  canvas: HTMLCanvasElement,
  styleId: WallTextStyleId,
  text: string,
  direction: "ltr" | "rtl",
  scale: number,
  backdropBitmap: HTMLCanvasElement | null,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const def = getTitleStyleDefinition(styleId);
  const w = canvas.width;
  const h = canvas.height;
  const fitted = layoutStageText({ text, styleId, direction, scale });

  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, w, h);
  }

  // 1. Static backdrop bitmap (or clean fallback background while decoding)
  if (backdropBitmap && typeof ctx.drawImage === "function") {
    ctx.drawImage(backdropBitmap, 0, 0, w, h);
  } else {
    ctx.fillStyle = def.fallbackBg;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Style foreground + styled text in exact 1600x1000 stage coordinates
  ctx.save();
  if (typeof ctx.scale === "function") {
    ctx.scale(w / STAGE_W, h / STAGE_H);
  }
  def.drawCanvasForeground(ctx, fitted, STAGE_W, STAGE_H);

  // 3. Still particle snapshot (dust, petals, confetti, etc.)
  const particleCtrl = def.createParticles?.({ compact: w < 700, text: fitted });
  if (particleCtrl) {
    particleCtrl.renderStill(ctx, STAGE_W, STAGE_H);
    particleCtrl.dispose?.();
  }
  ctx.restore();

  // 4. Shared 512x512 monochrome grain tile at style's exact opacity
  if (def.grainOpacity > 0) {
    drawGrainOverlay(ctx, w, h, def.grainOpacity);
  }
}

/**
 * Synchronous canvas render for 3D CanvasTexture / unit tests.
 * Uses cached static SVG bitmap immediately if available, or paints clean base +
 * hydrates asynchronously once SVG backdrop & style font finish loading.
 */
export function renderTitleStyleToCanvasSync(params: CanvasExportParams): HTMLCanvasElement {
  const width = params.width ?? 1024;
  const height = params.height ?? Math.round((width * STAGE_H) / STAGE_W);
  const scale = params.scale ?? 1;
  const def = getTitleStyleDefinition(params.styleId);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const cached = getCachedStaticBackdrop(params.styleId, STAGE_W, STAGE_H);
  paintCompositeCanvas(canvas, params.styleId, params.text, params.direction, scale, cached);

  // Hydrate asynchronously if bitmap wasn't cached yet or font is still loading
  if (params.onReady) {
    const isArabic = params.direction === "rtl";
    void Promise.all([
      cached
        ? Promise.resolve(cached)
        : loadStaticBackdropBitmap(params.styleId, () => def.buildStaticBackdropSvg(), STAGE_W, STAGE_H),
      ensureTitleStyleFontLoaded(params.styleId, isArabic),
    ]).then(([bmp]) => {
      paintCompositeCanvas(canvas, params.styleId, params.text, params.direction, scale, bmp);
      params.onReady?.(canvas);
    });
  }

  return canvas;
}

/**
 * Async full-fidelity export (awaits both exact Google Font and static SVG bitmap).
 */
export async function exportTitleStyleToCanvas(
  params: Omit<CanvasExportParams, "onReady">,
): Promise<HTMLCanvasElement> {
  const width = params.width ?? STAGE_W;
  const height = params.height ?? STAGE_H;
  const scale = params.scale ?? 1;
  const def = getTitleStyleDefinition(params.styleId);
  const isArabic = params.direction === "rtl";

  const [bmp] = await Promise.all([
    loadStaticBackdropBitmap(params.styleId, () => def.buildStaticBackdropSvg(), STAGE_W, STAGE_H),
    ensureTitleStyleFontLoaded(params.styleId, isArabic),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paintCompositeCanvas(canvas, params.styleId, params.text, params.direction, scale, bmp);
  return canvas;
}
