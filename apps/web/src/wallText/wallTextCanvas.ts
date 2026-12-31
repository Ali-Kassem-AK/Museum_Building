import * as THREE from "three";
import {
  getWallTextFont,
  getWallTextStyle,
  detectTextDirection,
  type GuestbookEntry,
  type Locale,
  type WallTextStyleId,
} from "@our-museum/shared";
import { getCanvasFontFamily } from "./fontLoader.js";
import { renderTitleStyleToCanvasSync } from "./titleStyles/exportCanvas.js";

/**
 * Phase 7 — High-DPI Canvas2D Wall-Text & Guestbook Texture Engine.
 *
 * Uses native browser HarfBuzz/CoreText/DirectWrite text shaping via Canvas2D (`ctx.direction`)
 * so Arabic connected forms, lam-alef ligatures, tashkeel diacritics, mixed RTL+LTR BiDi text,
 * and full color emoji render accurately across Android Chrome, iOS Safari, and Desktop Chrome.
 *
 * Every one of the 11 visual styles has its own distinct surface, typography treatment,
 * highlights/shadows, and decorative border art.
 */

export const MAX_WALL_TEXT_CACHE_ENTRIES = 64;
export const MAX_WALL_TEXT_CANVAS_WIDTH = 1024;
export const MAX_WALL_TEXT_CANVAS_HEIGHT = 768;

export interface WallTextRenderParams {
  text: string;
  direction: "ltr" | "rtl";
  styleId: string;
  fontId?: string;
  color?: string;
  scale?: number;
  slotWidth: number;
  slotHeight: number;
  /** Monotonic revision bumped when a web font finishes loading to refresh cached texture. */
  fontGeneration?: number;
}

export interface GuestbookWallRenderParams {
  title: string;
  titleDirection: "ltr" | "rtl";
  styleId: string;
  fontId?: string;
  color?: string;
  entries: readonly GuestbookEntry[];
  page: number;
  pageSize: number;
  locale: Locale;
  allowGuestbook: boolean;
  slotWidth: number;
  slotHeight: number;
  fontGeneration?: number;
}

export interface WrappedTextResult {
  lines: string[];
  fontSizePx: number;
  lineHeightPx: number;
  totalHeightPx: number;
}

/**
 * Deterministic word/token wrapper using real `measureText` widths.
 * Preserves explicit newlines, Arabic connected words, mixed AR+EN tokens, and emoji.
 */
export function wrapTextToWidth(
  measureFn: (s: string) => number,
  text: string,
  maxWidthPx: number,
  maxLines = 10,
): string[] {
  const safeMax = Math.max(40, maxWidthPx);
  const rawParagraphs = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0 && lines.length < maxLines) {
        lines.push("");
      }
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = "";

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureFn(candidate) <= safeMax) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) return lines;
        current = "";
      }

      // Single word wider than maxWidth -> split by grapheme/codepoint safely
      if (measureFn(word) > safeMax) {
        const chars = Array.from(word);
        let chunk = "";
        for (const ch of chars) {
          const nextChunk = chunk + ch;
          if (chunk && measureFn(nextChunk) > safeMax) {
            lines.push(chunk);
            if (lines.length >= maxLines) return lines;
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }

    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) return lines;
    }
  }

  return lines.length > 0 ? lines : [""];
}

/**
 * Computes optimal responsive font size and wrapped lines to fill the plaque cleanly
 * without overflowing horizontally or vertically.
 */
export function fitWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontFamily: string,
  fontWeight: number,
  lineHeightMultiplier: number,
  maxWidthPx: number,
  maxHeightPx: number,
  scale = 1,
): WrappedTextResult {
  const clampedScale = Math.max(0.45, Math.min(2.2, Number.isFinite(scale) ? scale : 1));
  const maxFont = Math.round(Math.min(110, maxHeightPx * 0.34) * clampedScale);
  const minFont = 20;

  let bestSize = minFont;
  let bestLines = [text];

  for (let size = Math.max(minFont, maxFont); size >= minFont; size -= 3) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    const lines = wrapTextToWidth((s) => ctx.measureText(s).width, text, maxWidthPx, 9);
    const lineH = size * lineHeightMultiplier;
    const totalH = lines.length * lineH;
    const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    if (totalH <= maxHeightPx && widest <= maxWidthPx + 4) {
      bestSize = size;
      bestLines = lines;
      break;
    }
    bestSize = size;
    bestLines = lines;
  }

  const lineHeightPx = Math.round(bestSize * lineHeightMultiplier);
  return {
    lines: bestLines,
    fontSizePx: bestSize,
    lineHeightPx,
    totalHeightPx: bestLines.length * lineHeightPx,
  };
}

/**
 * Computes aspect-matched Canvas pixel dimensions bounded within mobile GPU budgets.
 */
export function computeWallCanvasSize(
  slotWidth: number,
  slotHeight: number,
): { width: number; height: number } {
  const safeW = Math.max(0.4, slotWidth);
  const safeH = Math.max(0.4, slotHeight);
  const aspect = safeW / safeH;

  let width = MAX_WALL_TEXT_CANVAS_WIDTH;
  let height = Math.round(width / aspect);
  if (height > MAX_WALL_TEXT_CANVAS_HEIGHT) {
    height = MAX_WALL_TEXT_CANVAS_HEIGHT;
    width = Math.round(height * aspect);
  }
  width = Math.max(384, Math.min(MAX_WALL_TEXT_CANVAS_WIDTH, width));
  height = Math.max(256, Math.min(MAX_WALL_TEXT_CANVAS_HEIGHT, height));
  return { width, height };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Renders a single wall text message onto a fresh HTMLCanvasElement using the unified
 * 1600x1000 per-style renderer (same renderer used by Style Grid thumbnails and export).
 */
export function renderWallTextToCanvas(
  params: WallTextRenderParams,
  onReady?: (canvas: HTMLCanvasElement) => void,
): HTMLCanvasElement {
  const style = getWallTextStyle(params.styleId);
  const { width, height } = computeWallCanvasSize(params.slotWidth, params.slotHeight);
  return renderTitleStyleToCanvasSync({
    styleId: style.id as WallTextStyleId,
    text: params.text || " ",
    direction: params.direction,
    scale: params.scale ?? 1,
    width,
    height,
    onReady,
  });
}

/**
 * Renders the Guestbook Wall (title + styled Host/Guest note cards + pagination footer)
 * onto a single high-DPI Canvas texture so even dozens of visible notes cost only 1 draw call.
 */
export function renderGuestbookWallToCanvas(params: GuestbookWallRenderParams): HTMLCanvasElement {
  const style = getWallTextStyle(params.styleId || "handwritten-ink");
  const { width, height } = computeWallCanvasSize(
    Math.max(1.8, params.slotWidth),
    Math.max(1.3, params.slotHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  // Warm museum cork/linen guestbook board
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#FFF9F2");
  bg.addColorStop(1, "#F8ECE2");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const pad = 26;
  ctx.strokeStyle = style.material.backingBorderColor ?? "#D8A986";
  ctx.lineWidth = 8;
  drawRoundedRectPath(ctx, 10, 10, width - 20, height - 20, 22);
  ctx.stroke();

  // Header Title
  const titleFontSpec = getWallTextFont(
    params.fontId ?? (params.titleDirection === "rtl" ? "aref-ruqaa" : "playfair"),
    params.titleDirection,
  );
  const titleFontFamily = getCanvasFontFamily(titleFontSpec.id, params.titleDirection);
  ctx.save();
  ctx.direction = params.titleDirection;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 40px ${titleFontFamily}`;
  ctx.fillStyle = params.color || "#5E2A42";
  ctx.fillText(params.title, width * 0.5, pad + 34, width - pad * 2 - 40);
  ctx.restore();

  // Subtle header divider
  ctx.strokeStyle = "rgba(186, 134, 150, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad + 24, pad + 66);
  ctx.lineTo(width - pad - 24, pad + 66);
  ctx.stroke();

  const totalEntries = params.entries.length;
  const totalPages = Math.max(1, Math.ceil(totalEntries / params.pageSize));
  const safePage = Math.max(0, Math.min(totalPages - 1, params.page));
  // Show newest first on the physical wall so new live notes appear immediately at top!
  const reversed = [...params.entries].reverse();
  const visible = reversed.slice(safePage * params.pageSize, (safePage + 1) * params.pageSize);

  const gridTop = pad + 82;
  const footerHeight = 46;
  const gridHeight = height - gridTop - footerHeight - 16;

  if (visible.length === 0) {
    ctx.save();
    const emptyDir: "ltr" | "rtl" = params.locale === "ar" ? "rtl" : "ltr";
    ctx.direction = emptyDir;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `600 28px ${getCanvasFontFamily(emptyDir === "rtl" ? "cairo" : "nunito", emptyDir)}`;
    ctx.fillStyle = "#8C6B79";
    const emptyMsg = params.allowGuestbook
      ? params.locale === "ar"
        ? "اضغط هنا لترك أول رسالة في سجل الزوار"
        : "Tap to leave the first note on this wall"
      : params.locale === "ar"
        ? "سجل الزوار"
        : "Guestbook wall";
    ctx.fillText(emptyMsg, width * 0.5, gridTop + gridHeight * 0.48, width - 96);
    ctx.restore();
  } else {
    const cols = visible.length <= 2 ? Math.max(1, visible.length) : 3;
    const rows = Math.ceil(visible.length / cols);
    const gap = 16;
    const cardW = (width - pad * 2 - gap * (cols - 1)) / cols;
    const cardH = Math.min(185, (gridHeight - gap * (rows - 1)) / Math.max(1, rows));

    for (let i = 0; i < visible.length; i += 1) {
      const entry = visible[i]!;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = pad + col * (cardW + gap);
      const cy = gridTop + row * (cardH + gap);

      const isHost = entry.authorRole === "host";
      const cardBg = isHost ? "#FFF3DA" : "#FFEBF1";
      const cardAccent = entry.color || (isHost ? "#C48A28" : "#D65078");
      const entryDir = detectTextDirection(entry.text);

      // Note card shadow + body
      ctx.save();
      ctx.fillStyle = "rgba(68, 38, 52, 0.08)";
      drawRoundedRectPath(ctx, cx + 3, cy + 4, cardW, cardH, 14);
      ctx.fill();

      ctx.fillStyle = cardBg;
      drawRoundedRectPath(ctx, cx, cy, cardW, cardH, 14);
      ctx.fill();
      ctx.strokeStyle = `${cardAccent}88`;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Cute top push-pin dot
      ctx.fillStyle = cardAccent;
      ctx.beginPath();
      ctx.arc(cx + cardW * 0.5, cy + 12, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Author label
      const authorLabel = isHost
        ? params.locale === "ar"
          ? "المضيف"
          : "Host"
        : params.locale === "ar"
          ? "الضيف"
          : "Guest";
      ctx.direction = params.locale === "ar" ? "rtl" : "ltr";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 16px ${getCanvasFontFamily(params.locale === "ar" ? "cairo" : "nunito", params.locale === "ar" ? "rtl" : "ltr")}`;
      ctx.fillStyle = cardAccent;
      ctx.fillText(authorLabel, cx + cardW * 0.5, cy + 31, cardW - 20);

      // Note text (properly shaped AR/EN/emoji)
      const noteFontFamily = getCanvasFontFamily(
        entryDir === "rtl" ? "cairo" : "nunito",
        entryDir,
      );
      ctx.direction = entryDir;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const noteFontSize = cardH > 140 ? 20 : 17;
      ctx.font = `600 ${noteFontSize}px ${noteFontFamily}`;
      ctx.fillStyle = "#3E2633";
      const wrapped = wrapTextToWidth(
        (s) => ctx.measureText(s).width,
        entry.text,
        cardW - 28,
        cardH > 140 ? 4 : 3,
      );
      const lineH = noteFontSize * 1.32;
      const bodyTop = cy + 48;
      const bodyH = cardH - 56;
      const startY = bodyTop + bodyH * 0.5 - ((wrapped.length - 1) * lineH) * 0.5;
      for (let li = 0; li < wrapped.length; li += 1) {
        ctx.fillText(wrapped[li]!, cx + cardW * 0.5, startY + li * lineH, cardW - 24);
      }
      ctx.restore();
    }
  }

  // Footer with count, page, & tap hint
  ctx.save();
  const footerDir: "ltr" | "rtl" = params.locale === "ar" ? "rtl" : "ltr";
  ctx.direction = footerDir;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 20px ${getCanvasFontFamily(footerDir === "rtl" ? "cairo" : "nunito", footerDir)}`;
  ctx.fillStyle = "#7D485F";
  const footerText =
    params.locale === "ar"
      ? `${totalEntries} رسالة · صفحة ${safePage + 1}/${totalPages} · اضغط للقراءة والكتابة`
      : `${totalEntries} ${totalEntries === 1 ? "note" : "notes"} · Page ${safePage + 1}/${totalPages} · Tap to read and sign`;
  ctx.fillText(footerText, width * 0.5, height - footerHeight * 0.5 - 6, width - 64);
  ctx.restore();

  return canvas;
}

export function buildWallTextCacheKey(params: WallTextRenderParams): string {
  return JSON.stringify([
    params.text,
    params.direction,
    params.styleId,
    params.fontId ?? "",
    params.color ?? "",
    Number((params.scale ?? 1).toFixed(2)),
    Number(params.slotWidth.toFixed(2)),
    Number(params.slotHeight.toFixed(2)),
    params.fontGeneration ?? 0,
  ]);
}

interface CacheEntry {
  texture: THREE.CanvasTexture;
  refCount: number;
  lastUsed: number;
}

/**
 * Bounded LRU texture cache with ref-counting and automatic GPU disposal.
 * Prevents regenerating textures every frame and bounds texture memory on phones.
 */
export class WallTextTextureCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CacheEntry>();
  private tick = 0;

  constructor(maxEntries = MAX_WALL_TEXT_CACHE_ENTRIES) {
    this.maxEntries = Math.max(4, maxEntries);
  }

  public get size(): number {
    return this.entries.size;
  }

  public acquire(params: WallTextRenderParams): { key: string; texture: THREE.CanvasTexture } {
    const key = buildWallTextCacheKey(params);
    const existing = this.entries.get(key);
    this.tick += 1;

    if (existing) {
      existing.refCount += 1;
      existing.lastUsed = this.tick;
      return { key, texture: existing.texture };
    }

    let textureRef: THREE.CanvasTexture | null = null;
    const canvas = renderWallTextToCanvas(params, () => {
      if (textureRef) {
        textureRef.needsUpdate = true;
      }
    });
    const texture = new THREE.CanvasTexture(canvas);
    textureRef = texture;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    this.entries.set(key, {
      texture,
      refCount: 1,
      lastUsed: this.tick,
    });
    this.evictIfNeeded();
    return { key, texture };
  }

  public release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    this.evictIfNeeded();
  }

  public disposeUnused(): number {
    let disposed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.refCount <= 0) {
        entry.texture.dispose();
        this.entries.delete(key);
        disposed += 1;
      }
    }
    return disposed;
  }

  public disposeAll(): void {
    for (const entry of this.entries.values()) {
      entry.texture.dispose();
    }
    this.entries.clear();
  }

  private evictIfNeeded(): void {
    if (this.entries.size <= this.maxEntries) return;
    // Evict least-recently-used unreferenced entries first
    const unreferenced = [...this.entries.entries()]
      .filter(([, e]) => e.refCount <= 0)
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);

    for (const [key, entry] of unreferenced) {
      if (this.entries.size <= this.maxEntries) break;
      entry.texture.dispose();
      this.entries.delete(key);
    }
  }
}

export const sharedWallTextTextureCache = new WallTextTextureCache();
