import type { WallTextStyleId } from "@our-museum/shared";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

/**
 * Temporary stub used ONLY while building styles 2.1 -> 2.11 sequentially.
 * Removed before final verification once all 11 styles are implemented.
 */
export function createPendingStyleStub(id: WallTextStyleId, bg: string, fg: string): TitleStyleDefinition {
  return {
    id,
    grainOpacity: 0.05,
    introDurationMs: 600,
    fallbackBg: bg,
    buildStaticBackdropSvg() {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
        <rect width="${STAGE_W}" height="${STAGE_H}" fill="${bg}" />
      </svg>`;
    },
    renderSvgLayer({ text }) {
      return <StageSvgText fitted={text} fill={fg} />;
    },
    drawCanvasForeground(ctx, text) {
      ctx.save();
      applyCanvasTextFont(ctx, text);
      ctx.fillStyle = fg;
      for (let i = 0; i < text.lines.length; i += 1) {
        ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
      }
      ctx.restore();
    },
  };
}
