import { containsArabicCharacters, type WallTextStyleId } from "@our-museum/shared";
import { formatCssFontFamily, getTitleStyleFontSpec, type TitleStyleFontFaceSpec } from "./fonts.js";

/**
 * Shared optical text layout on the 1600 x 1000 stage (Section 1):
 * - Optical center: x = 800, y = 490
 * - Max width: 1120
 * - Start at style's base size and shrink until single line fits, down to 90.
 * - Below 90, wrap to two balanced lines with line-height 1.25 (EN) or 1.6 (AR).
 * - Arabic: dir="rtl", lang="ar", letter-spacing 0 always, never split per-letter.
 * - 25% padding on masks and filters so dots, diacritics and swashes are never clipped.
 */

export const STAGE_W = 1600;
export const STAGE_H = 1000;
export const TEXT_OPTICAL_X = 800;
export const TEXT_OPTICAL_Y = 490;
export const TEXT_MAX_WIDTH = 1120;
export const TEXT_SINGLE_LINE_MIN = 90;
export const TEXT_HARD_MIN = 42;

export interface FittedStageText {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  lineYs: number[];
  isArabic: boolean;
  dir: "ltr" | "rtl";
  lang: "en" | "ar";
  fontSpec: TitleStyleFontFaceSpec;
  fontFamily: string;
  /** Padded bounding box (25% padding) for masks & reveal clips */
  maskRect: { x: number; y: number; width: number; height: number };
  /** Widest measured line width in stage units */
  measuredWidth: number;
}

let measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx;
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 4;
  measureCtx = c.getContext("2d");
  return measureCtx;
}

function measureWidth(text: string, fontSize: number, spec: TitleStyleFontFaceSpec): number {
  const ctx = getMeasureCtx();
  if (!ctx || typeof ctx.measureText !== "function") {
    return Array.from(text).length * fontSize * 0.54;
  }
  ctx.font = `${spec.style} ${spec.weight} ${fontSize}px ${formatCssFontFamily(spec)}`;
  return ctx.measureText(text).width;
}

/**
 * Splits a string into two balanced lines minimizing max(width(line1), width(line2)).
 * Never breaks inside an Arabic or Latin word unless there is only one massive token.
 */
export function splitBalancedTwoLines(
  text: string,
  measure: (s: string) => number,
): [string, string] | [string] {
  const explicitLines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (explicitLines.length >= 2) {
    return [explicitLines[0]!, explicitLines.slice(1).join(" ")];
  }

  const single = explicitLines[0] ?? text.trim();
  const words = single.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    return [single || " "];
  }

  let bestSplit = 1;
  let bestScore = Infinity;

  for (let i = 1; i < words.length; i += 1) {
    const left = words.slice(0, i).join(" ");
    const right = words.slice(i).join(" ");
    const lw = measure(left);
    const rw = measure(right);
    const score = Math.max(lw, rw) + Math.abs(lw - rw) * 0.15;
    if (score < bestScore) {
      bestScore = score;
      bestSplit = i;
    }
  }

  return [words.slice(0, bestSplit).join(" "), words.slice(bestSplit).join(" ")];
}

export function resolveDefaultTitleText(rawText: string | undefined, isArabic: boolean): string {
  const trimmed = (rawText ?? "").trim();
  if (trimmed.length > 0) return trimmed;
  return isArabic ? "ذكريات" : "Memories";
}

export function layoutStageText(params: {
  text?: string;
  styleId: WallTextStyleId;
  direction?: "ltr" | "rtl";
  scale?: number;
  maxWidth?: number;
  centerY?: number;
}): FittedStageText {
  const raw = (params.text ?? "").trim();
  const hasArabic = containsArabicCharacters(raw);
  const isArabic = params.direction ? params.direction === "rtl" || hasArabic : hasArabic;
  const text = resolveDefaultTitleText(raw, isArabic);
  const fontSpec = getTitleStyleFontSpec(params.styleId, isArabic);
  const fontFamily = formatCssFontFamily(fontSpec);
  const maxW = params.maxWidth ?? TEXT_MAX_WIDTH;
  const centerY = params.centerY ?? TEXT_OPTICAL_Y;
  const scaleFactor = Math.max(0.6, Math.min(1.5, params.scale ?? 1));
  const startSize = Math.round(fontSpec.size * scaleFactor);
  const lineHeightRatio = isArabic ? 1.6 : 1.25;

  const hasExplicitNewline = text.includes("\n");
  let lines: string[] = [text];
  let fontSize = startSize;
  let measuredWidth = measureWidth(text, fontSize, fontSpec);

  // Step 1: single line shrink down to 90 (unless explicit newline)
  if (!hasExplicitNewline) {
    while (fontSize > TEXT_SINGLE_LINE_MIN && measuredWidth > maxW) {
      fontSize -= 2;
      measuredWidth = measureWidth(text, fontSize, fontSpec);
    }
  }

  // Step 2: if still wider than maxW at 90 (or explicit newline), wrap to 2 balanced lines
  if (hasExplicitNewline || measuredWidth > maxW) {
    const startTwoLineSize = hasExplicitNewline
      ? Math.min(startSize, Math.round(startSize * 0.72))
      : TEXT_SINGLE_LINE_MIN;
    fontSize = startTwoLineSize;
    lines = splitBalancedTwoLines(text, (s) => measureWidth(s, fontSize, fontSpec));
    measuredWidth = Math.max(...lines.map((l) => measureWidth(l, fontSize, fontSpec)));

    while (fontSize > TEXT_HARD_MIN && measuredWidth > maxW) {
      fontSize -= 2;
      lines = splitBalancedTwoLines(text, (s) => measureWidth(s, fontSize, fontSpec));
      measuredWidth = Math.max(...lines.map((l) => measureWidth(l, fontSize, fontSpec)));
    }
  }

  const lineHeight = fontSize * lineHeightRatio;
  const lineYs: number[] =
    lines.length === 1
      ? [centerY]
      : [centerY - lineHeight * 0.5, centerY + lineHeight * 0.5];

  // 25% generous padding around text box so dots, diacritics, and script swashes never clip
  const blockH = lines.length === 1 ? fontSize * 1.45 : lineHeight + fontSize * 1.45;
  const padX = Math.max(measuredWidth * 0.25, fontSize * 0.75);
  const padY = Math.max(blockH * 0.25, fontSize * 0.55);
  const maskW = Math.min(STAGE_W, measuredWidth + padX * 2);
  const maskH = Math.min(STAGE_H, blockH + padY * 2);

  return {
    lines,
    fontSize,
    lineHeight,
    lineYs,
    isArabic,
    dir: isArabic ? "rtl" : "ltr",
    lang: isArabic ? "ar" : "en",
    fontSpec,
    fontFamily,
    measuredWidth,
    maskRect: {
      x: Math.max(0, TEXT_OPTICAL_X - maskW * 0.5),
      y: Math.max(0, centerY - maskH * 0.5),
      width: maskW,
      height: maskH,
    },
  };
}
