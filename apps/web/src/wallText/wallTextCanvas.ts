import * as THREE from "three";
import {
  containsArabicCharacters,
  detectTextDirection,
  getWallTextFont,
  getWallTextStyle,
  type GuestbookEntry,
  type Locale,
  type WallTextStyleSpec,
} from "@our-museum/shared";
import { getCanvasFontFamily } from "./fontLoader.js";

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

function drawFlowerBlossom(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  petalColor: string,
  centerColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = petalColor;
  for (let i = 0; i < 5; i += 1) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.ellipse(
      Math.cos(a) * radius * 0.58,
      Math.sin(a) * radius * 0.58,
      radius * 0.46,
      radius * 0.32,
      a,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.fillStyle = centerColor;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  len: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(len * 0.45, 0, len * 0.55, len * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStyleBackdropAndDecor(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  style: WallTextStyleSpec,
  activeColor: string,
): void {
  const pad = Math.round(Math.min(w, h) * 0.055);
  ctx.save();

  switch (style.decoration) {
    case "gold-filigree": {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#241912");
      bg.addColorStop(0.5, "#38281D");
      bg.addColorStop(1, "#1F150E");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle diagonal metallic sheen
      const sheen = ctx.createLinearGradient(0, 0, w, h);
      sheen.addColorStop(0, "rgba(255, 240, 175, 0.0)");
      sheen.addColorStop(0.45, "rgba(255, 240, 175, 0.07)");
      sheen.addColorStop(0.55, "rgba(255, 240, 175, 0.0)");
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, w, h);

      // Double gold fillet frame + ornate corners
      ctx.strokeStyle = "#D4A338";
      ctx.lineWidth = 5;
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
      ctx.strokeStyle = "rgba(255, 238, 168, 0.65)";
      ctx.lineWidth = 2;
      ctx.strokeRect(pad + 12, pad + 12, w - (pad + 12) * 2, h - (pad + 12) * 2);

      // Corner filigree diamonds
      const corners: [number, number][] = [
        [pad + 12, pad + 12],
        [w - pad - 12, pad + 12],
        [pad + 12, h - pad - 12],
        [w - pad - 12, h - pad - 12],
      ];
      ctx.fillStyle = "#F5D77A";
      for (const [cx, cy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 10);
        ctx.lineTo(cx + 10, cy);
        ctx.lineTo(cx, cy + 10);
        ctx.lineTo(cx - 10, cy);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case "neon-halo": {
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, w * 0.68);
      bg.addColorStop(0, "#23163B");
      bg.addColorStop(0.65, "#151028");
      bg.addColorStop(1, "#0C0918");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Ambient neon wash behind lettering
      const aura = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.45);
      aura.addColorStop(0, `${activeColor}44`);
      aura.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, w, h);

      // Glowing rounded tube border
      ctx.shadowColor = activeColor;
      ctx.shadowBlur = 24;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = 6;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
      ctx.stroke();
      ctx.shadowBlur = 8;
      ctx.strokeStyle = "#FFF0F7";
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 26);
      ctx.stroke();
      break;
    }

    case "chalk-frame": {
      ctx.fillStyle = "#222E29";
      ctx.fillRect(0, 0, w, h);

      // Soft chalk dust haze
      const dust = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.55);
      dust.addColorStop(0, "rgba(255, 255, 255, 0.08)");
      dust.addColorStop(1, "rgba(0, 0, 0, 0.16)");
      ctx.fillStyle = dust;
      ctx.fillRect(0, 0, w, h);

      // Wooden chalkboard trim
      ctx.strokeStyle = "#8C6239";
      ctx.lineWidth = 20;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.strokeStyle = "#B38252";
      ctx.lineWidth = 3;
      ctx.strokeRect(20, 20, w - 40, h - 40);

      // Hand-drawn dashed chalk inner line
      ctx.save();
      ctx.strokeStyle = "rgba(248, 246, 238, 0.55)";
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      drawRoundedRectPath(ctx, pad + 8, pad + 8, w - (pad + 8) * 2, h - (pad + 8) * 2, 14);
      ctx.stroke();
      ctx.restore();

      // Cute chalk corner sparkles
      ctx.fillStyle = "#FBD38D";
      ctx.font = "28px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("✦", pad + 34, pad + 34);
      ctx.fillText("✦", w - pad - 34, pad + 34);
      ctx.fillText("✦", pad + 34, h - pad - 34);
      ctx.fillText("✦", w - pad - 34, h - pad - 34);
      break;
    }

    case "parchment-seal": {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#FFFBF2");
      bg.addColorStop(1, "#F7E9D6");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Faint stationery lines
      ctx.strokeStyle = "rgba(180, 148, 118, 0.16)";
      ctx.lineWidth = 1.5;
      for (let y = pad + 40; y < h - pad - 20; y += 44) {
        ctx.beginPath();
        ctx.moveTo(pad + 26, y);
        ctx.lineTo(w - pad - 26, y);
        ctx.stroke();
      }

      // Delicate archival border
      ctx.strokeStyle = "#D8BCA2";
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 16);
      ctx.stroke();

      // Wax seal in bottom-right corner
      const sx = w - pad - 48;
      const sy = h - pad - 44;
      ctx.fillStyle = "#C44569";
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#E88AA4";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#FFF5F7";
      ctx.font = "20px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("♥", sx, sy + 1);
      break;
    }

    case "arabesque-flourish": {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#FFFBF6");
      bg.addColorStop(1, "#F9EAF0");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Double gold-and-plum ornate cartouche
      ctx.strokeStyle = "#C7923E";
      ctx.lineWidth = 5;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 22);
      ctx.stroke();

      ctx.strokeStyle = "rgba(107, 39, 66, 0.35)";
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, pad + 14, pad + 14, w - (pad + 14) * 2, h - (pad + 14) * 2, 16);
      ctx.stroke();

      // Top & bottom calligraphic flourish dividers
      const drawFlourish = (y: number) => {
        ctx.strokeStyle = "#C7923E";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(w * 0.25, y);
        ctx.quadraticCurveTo(w * 0.5, y - 14, w * 0.75, y);
        ctx.stroke();
        ctx.fillStyle = "#C7923E";
        ctx.beginPath();
        ctx.moveTo(w * 0.5, y - 10);
        ctx.lineTo(w * 0.5 + 10, y);
        ctx.lineTo(w * 0.5, y + 10);
        ctx.lineTo(w * 0.5 - 10, y);
        ctx.closePath();
        ctx.fill();
      };
      drawFlourish(pad + 34);
      drawFlourish(h - pad - 34);
      break;
    }

    case "brush-stroke": {
      ctx.fillStyle = "#FFFDF9";
      ctx.fillRect(0, 0, w, h);

      // Expressive soft rose watercolor brush sweep across center
      const sweep = ctx.createLinearGradient(pad, 0, w - pad, 0);
      sweep.addColorStop(0, "rgba(242, 155, 178, 0.04)");
      sweep.addColorStop(0.25, "rgba(242, 155, 178, 0.22)");
      sweep.addColorStop(0.75, "rgba(242, 155, 178, 0.20)");
      sweep.addColorStop(1, "rgba(242, 155, 178, 0.03)");
      ctx.fillStyle = sweep;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.52, w * 0.43, h * 0.28, -0.04, 0, Math.PI * 2);
      ctx.fill();

      // Artistic ink splatters on corners
      const dots: [number, number, number, string][] = [
        [pad + 26, pad + 32, 7, "rgba(158, 42, 82, 0.3)"],
        [pad + 44, pad + 20, 4, "rgba(232, 106, 138, 0.4)"],
        [w - pad - 30, h - pad - 28, 8, "rgba(158, 42, 82, 0.28)"],
        [w - pad - 50, h - pad - 18, 4, "rgba(232, 106, 138, 0.4)"],
      ];
      for (const [dx, dy, dr, dc] of dots) {
        ctx.fillStyle = dc;
        ctx.beginPath();
        ctx.arc(dx, dy, dr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = "#F0C5D3";
      ctx.lineWidth = 3;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 18);
      ctx.stroke();
      break;
    }

    case "flower-wreath": {
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 30, w * 0.5, h * 0.5, w * 0.65);
      bg.addColorStop(0, "#FFFFFF");
      bg.addColorStop(1, "#FCEAF0");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft botanical oval vine wreath
      const rx = w * 0.43;
      const ry = h * 0.4;
      ctx.strokeStyle = "#77A884";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.5, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Leaves & blossoms placed deterministically around the oval perimeter
      const palette = ["#F28BA8", "#FFB3C6", "#F7B267", "#E86A8A"];
      const count = 16;
      for (let i = 0; i < count; i += 1) {
        const theta = (i / count) * Math.PI * 2;
        const bx = w * 0.5 + Math.cos(theta) * rx;
        const by = h * 0.5 + Math.sin(theta) * ry;
        drawLeaf(ctx, bx, by, theta + 0.6, 26, "#6DA67B");
        drawLeaf(ctx, bx, by, theta - 0.8, 22, "#8DC299");
        if (i % 2 === 0) {
          drawFlowerBlossom(
            ctx,
            bx,
            by,
            19 + (i % 3) * 3,
            palette[i % palette.length]!,
            "#FFE28A",
          );
        }
      }
      break;
    }

    case "string-lights": {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#1C162B");
      bg.addColorStop(0.55, "#2A2140");
      bg.addColorStop(1, "#1D172E");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Draped catenary string wire along top
      const wireY = pad + 20;
      ctx.strokeStyle = "rgba(215, 195, 165, 0.65)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pad, wireY);
      ctx.quadraticCurveTo(w * 0.25, wireY + 38, w * 0.5, wireY + 12);
      ctx.quadraticCurveTo(w * 0.75, wireY + 38, w - pad, wireY);
      ctx.stroke();

      // Warm glowing fairy bulbs along top & bottom edges
      const bulbCount = 9;
      for (let i = 0; i < bulbCount; i += 1) {
        const t = i / (bulbCount - 1);
        const bx = pad + t * (w - pad * 2);
        const sag = Math.sin(t * Math.PI * 2) * 14 + Math.sin(t * Math.PI) * 18;
        const by = wireY + Math.abs(sag) + 6;
        const glow = ctx.createRadialGradient(bx, by, 2, bx, by, 28);
        glow.addColorStop(0, "rgba(255, 240, 175, 0.95)");
        glow.addColorStop(0.35, "rgba(255, 204, 102, 0.45)");
        glow.addColorStop(1, "rgba(255, 204, 102, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(bx, by, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#FFF9DB";
        ctx.beginPath();
        ctx.arc(bx, by, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = "rgba(255, 209, 102, 0.4)";
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 18);
      ctx.stroke();
      break;
    }

    case "balloons": {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#FFF9F4");
      bg.addColorStop(0.5, "#FFF0F5");
      bg.addColorStop(1, "#FFF7E5");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "#F4A6B7";
      ctx.lineWidth = 4;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 22);
      ctx.stroke();

      // Painted festive balloon clusters on left & right margins
      const balloons: [number, number, number, string][] = [
        [pad + 46, pad + 78, 30, "#FF6B9D"],
        [pad + 78, pad + 110, 24, "#FFD166"],
        [w - pad - 48, pad + 76, 30, "#72C8FF"],
        [w - pad - 80, pad + 112, 24, "#FF8FAB"],
      ];
      for (const [bx, by, br, col] of balloons) {
        // String
        ctx.strokeStyle = "rgba(140, 110, 125, 0.45)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx, by + br * 1.15);
        ctx.quadraticCurveTo(bx + 10, by + br * 2.1, bx - 4, by + br * 2.9);
        ctx.stroke();
        // Balloon body
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(bx, by, br * 0.85, br * 1.08, 0, 0, Math.PI * 2);
        ctx.fill();
        // Gloss highlight
        ctx.fillStyle = "rgba(255, 255, 255, 0.48)";
        ctx.beginPath();
        ctx.ellipse(bx - br * 0.28, by - br * 0.34, br * 0.18, br * 0.34, -0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "carved-slab": {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#E2DCD2");
      bg.addColorStop(0.5, "#D5CEC2");
      bg.addColorStop(1, "#C4BCB0");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle deterministic marble/stone mineral flecks
      for (let i = 0; i < 95; i += 1) {
        const fx = ((i * 197 + 41) % (w - 40)) + 20;
        const fy = ((i * 131 + 29) % (h - 40)) + 20;
        const fr = 1 + (i % 3);
        ctx.fillStyle = i % 2 === 0 ? "rgba(90, 82, 74, 0.12)" : "rgba(255, 252, 245, 0.22)";
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Chiseled recessed stone border (dark top-left bevel, light bottom-right bevel)
      ctx.strokeStyle = "rgba(70, 64, 58, 0.42)";
      ctx.lineWidth = 6;
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
      ctx.strokeStyle = "rgba(255, 252, 246, 0.65)";
      ctx.lineWidth = 3;
      ctx.strokeRect(pad + 5, pad + 5, w - pad * 2 - 4, h - pad * 2 - 4);
      break;
    }

    case "confetti": {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#FFFDF7");
      bg.addColorStop(0.5, "#FFF4FA");
      bg.addColorStop(1, "#F0F9FF");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "#F4A6C1";
      ctx.lineWidth = 4;
      drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, 20);
      ctx.stroke();

      // Deterministic festive confetti pieces concentrated around the perimeter
      const colors = ["#FF5D8F", "#FFD166", "#38BDF8", "#A855F7", "#34D399", "#FB923C"];
      for (let i = 0; i < 48; i += 1) {
        const edge = i % 4;
        let cx = pad + 20 + ((i * 97) % (w - pad * 2 - 40));
        let cy = pad + 18 + ((i * 53) % 58);
        if (edge === 1) {
          cy = h - pad - 18 - ((i * 47) % 58);
        } else if (edge === 2) {
          cx = pad + 18 + ((i * 37) % 68);
          cy = pad + 24 + ((i * 71) % (h - pad * 2 - 48));
        } else if (edge === 3) {
          cx = w - pad - 18 - ((i * 41) % 68);
          cy = pad + 24 + ((i * 83) % (h - pad * 2 - 48));
        }
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(((i * 37) % 360) * (Math.PI / 180));
        ctx.fillStyle = colors[i % colors.length]!;
        if (i % 3 === 0) {
          ctx.fillRect(-7, -3.5, 14, 7);
        } else if (i % 3 === 1) {
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -6);
          ctx.lineTo(6, 5);
          ctx.lineTo(-6, 5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      break;
    }
  }

  ctx.restore();
}

function drawStyledLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly string[],
  centerX: number,
  startY: number,
  lineHeightPx: number,
  fontSizePx: number,
  style: WallTextStyleSpec,
  activeColor: string,
): void {
  ctx.save();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const y = startY + i * lineHeightPx;

    switch (style.decoration) {
      case "gold-filigree": {
        // Dark carved recess underneath + metallic gold linear gradient + fine bevel
        ctx.fillStyle = "rgba(10, 6, 3, 0.72)";
        ctx.fillText(line, centerX + 2, y + 3);
        const grad = ctx.createLinearGradient(0, y - fontSizePx * 0.55, 0, y + fontSizePx * 0.55);
        grad.addColorStop(0, "#FFF4C2");
        grad.addColorStop(0.35, activeColor);
        grad.addColorStop(0.68, "#B47B17");
        grad.addColorStop(1, "#FCE592");
        ctx.fillStyle = grad;
        ctx.fillText(line, centerX, y);
        ctx.strokeStyle = "rgba(255, 248, 210, 0.45)";
        ctx.lineWidth = Math.max(1, fontSizePx * 0.025);
        ctx.strokeText(line, centerX, y);
        break;
      }

      case "neon-halo": {
        // Multi-pass luminous neon glow + white-hot filament center
        ctx.shadowColor = activeColor;
        ctx.shadowBlur = 32;
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        ctx.shadowBlur = 14;
        ctx.fillText(line, centerX, y);
        ctx.shadowBlur = 4;
        ctx.fillStyle = "#FFF7FB";
        ctx.fillText(line, centerX, y);
        ctx.shadowBlur = 0;
        break;
      }

      case "chalk-frame": {
        // Subtle grainy double-pass chalk effect
        ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
        ctx.fillText(line, centerX + 1.5, y + 1.5);
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        break;
      }

      case "carved-slab": {
        // Chiseled stone relief: bright lower-right edge + dark upper-left recess
        ctx.fillStyle = "rgba(255, 252, 246, 0.85)";
        ctx.fillText(line, centerX + 2, y + 2);
        ctx.fillStyle = "rgba(38, 34, 30, 0.55)";
        ctx.fillText(line, centerX - 1.5, y - 1.5);
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        break;
      }

      case "string-lights": {
        ctx.shadowColor = "rgba(255, 209, 102, 0.65)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        ctx.shadowBlur = 0;
        break;
      }

      case "balloons":
      case "confetti": {
        ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
        ctx.fillText(line, centerX + 2, y + 2.5);
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        break;
      }

      default: {
        ctx.fillStyle = "rgba(50, 28, 38, 0.12)";
        ctx.fillText(line, centerX + 1.5, y + 2);
        ctx.fillStyle = activeColor;
        ctx.fillText(line, centerX, y);
        break;
      }
    }
  }
  ctx.restore();
}

/**
 * Renders a single wall text message onto a fresh HTMLCanvasElement.
 * Works cleanly in any browser Canvas2D environment (including headless Chromium).
 */
export function renderWallTextToCanvas(params: WallTextRenderParams): HTMLCanvasElement {
  const style = getWallTextStyle(params.styleId);
  const effectiveDirection = params.direction;
  const hasArabic = containsArabicCharacters(params.text);
  const chosenFontId =
    params.fontId ?? (hasArabic || effectiveDirection === "rtl" ? style.defaultFontAr : style.defaultFontEn);
  const fontSpec = getWallTextFont(chosenFontId, effectiveDirection);
  const fontFamily = getCanvasFontFamily(fontSpec.id, effectiveDirection);
  const activeColor = params.color || style.primaryColor;

  const { width, height } = computeWallCanvasSize(params.slotWidth, params.slotHeight);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  drawStyleBackdropAndDecor(ctx, width, height, style, activeColor);

  // Inner safe text box (extra margin for wreath/balloons/confetti decorations)
  const horizMarginRatio =
    style.decoration === "flower-wreath" ||
    style.decoration === "balloons" ||
    style.decoration === "confetti"
      ? 0.2
      : 0.14;
  const vertMarginRatio =
    style.decoration === "string-lights" || style.decoration === "arabesque-flourish" ? 0.24 : 0.18;

  const maxTextW = width * (1 - horizMarginRatio * 2);
  const maxTextH = height * (1 - vertMarginRatio * 2);

  ctx.direction = effectiveDirection;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const fitted = fitWrappedText(
    ctx,
    params.text || " ",
    fontFamily,
    fontSpec.defaultWeight,
    fontSpec.lineHeightMultiplier,
    maxTextW,
    maxTextH,
    params.scale ?? style.defaultScale,
  );

  ctx.font = `${fontSpec.defaultWeight} ${fitted.fontSizePx}px ${fontFamily}`;
  const blockCenterY =
    style.decoration === "string-lights" ? height * 0.55 : height * 0.5;
  const startY =
    blockCenterY - fitted.totalHeightPx * 0.5 + fitted.lineHeightPx * 0.5;

  drawStyledLines(
    ctx,
    fitted.lines,
    width * 0.5,
    startY,
    fitted.lineHeightPx,
    fitted.fontSizePx,
    style,
    activeColor,
  );

  return canvas;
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
        ? "اضغط هنا لترك أول رسالة في دفتر الزوار 💌"
        : "Tap to leave the very first note on this wall 💌"
      : params.locale === "ar"
        ? "دفتر الزوار جاهز لذكرياتكم ✨"
        : "Guestbook wall — memories live here ✨";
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

      // Author pill label
      const authorLabel = isHost
        ? params.locale === "ar"
          ? "المضيف ★"
          : "★ Host"
        : params.locale === "ar"
          ? "الضيف ♥"
          : "♥ Guest";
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
      ? `${totalEntries} رسالة • صفحة ${safePage + 1}/${totalPages} • اضغط للقراءة والكتابة ✍️`
      : `${totalEntries} ${totalEntries === 1 ? "note" : "notes"} • Page ${safePage + 1}/${totalPages} • Tap to read & sign ✍️`;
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

    const canvas = renderWallTextToCanvas(params);
    const texture = new THREE.CanvasTexture(canvas);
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
