import type { SVGProps } from "react";
import { TEXT_OPTICAL_X, type FittedStageText } from "./textLayout.js";

export interface StageSvgTextProps
  extends Omit<SVGProps<SVGTextElement>, "x" | "y" | "children"> {
  fitted: FittedStageText;
  /** Optional x/y offset in stage units (e.g., for shadows or gold-leaf offset copies) */
  dx?: number;
  dy?: number;
  /** Optional x override (defaults to optical center 800) */
  centerX?: number;
}

/**
 * Renders fitted stage text as native SVG <text> lines:
 * - Optical center at x=800, y=490 (1 or 2 balanced lines)
 * - Arabic: dir="rtl", lang="ar", letterSpacing={0}, NEVER split per-letter
 * - Preserves full HarfBuzz Arabic joining, tashkeel diacritics, and swashes
 */
export function StageSvgText({
  fitted,
  dx = 0,
  dy = 0,
  centerX = TEXT_OPTICAL_X,
  ...rest
}: StageSvgTextProps) {
  const x = centerX + dx;
  const rtlAttr = { dir: fitted.dir } as Record<string, string>;
  return (
    <>
      {fitted.lines.map((line, i) => (
        <text
          key={i}
          x={x}
          y={fitted.lineYs[i]! + dy}
          textAnchor="middle"
          dominantBaseline="central"
          direction={fitted.dir}
          unicodeBidi={fitted.isArabic ? "plaintext" : "normal"}
          lang={fitted.lang}
          fontFamily={fitted.fontFamily}
          fontSize={fitted.fontSize}
          fontWeight={fitted.fontSpec.weight}
          fontStyle={fitted.fontSpec.style}
          letterSpacing={fitted.isArabic ? 0 : rest.letterSpacing}
          {...rtlAttr}
          {...rest}
        >
          {line}
        </text>
      ))}
    </>
  );
}

/**
 * Helper to configure a Canvas 2D context identically to StageSvgText for export / 3D textures.
 */
export function applyCanvasTextFont(
  ctx: CanvasRenderingContext2D,
  fitted: FittedStageText,
): void {
  ctx.direction = fitted.dir;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${fitted.fontSpec.style} ${fitted.fontSpec.weight} ${fitted.fontSize}px ${fitted.fontFamily}`;
}
