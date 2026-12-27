import type { ReactNode } from "react";
import type { WallTextStyleId } from "@our-museum/shared";
import type { FittedStageText } from "./textLayout.js";

export type StagePlaybackMode = "still" | "play";

export interface TitleStylePointerState {
  /** Normalized pointer position in stage space [-1, 1] relative to stage center */
  nx: number;
  ny: number;
  active: boolean;
}

export interface TitleStyleClickPulse {
  x: number;
  y: number;
  seq: number;
}

export interface TitleStyleRenderContext {
  styleId: WallTextStyleId;
  text: FittedStageText;
  /** Elapsed ms since intro started; Infinity when in finished still state */
  elapsedMs: number;
  /** True when user has prefers-reduced-motion or mode === 'still' */
  isStill: boolean;
  /** Unique prefix for SVG IDs (prevents collisions when 11 cards are mounted) */
  uid: string;
  /** Small screen / thumbnail flag to halve particle counts */
  compact: boolean;
  /** Pointer interaction state */
  pointer: TitleStylePointerState;
  /** Optional click pulse in 1600x1000 stage coordinates */
  lastClick?: TitleStyleClickPulse | null;
}

export interface ParticleController {
  /** Render a single static snapshot (finished still / reduced motion / export) */
  renderStill(ctx: CanvasRenderingContext2D, w: number, h: number): void;
  /** Advance & render dynamic frame at elapsedMs (intro + idle loop) */
  renderFrame(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    elapsedMs: number,
    dtSec: number,
  ): void;
  /** Optional click handler in 1600x1000 stage coordinates */
  onClick?(stageX: number, stageY: number): void;
  /** Optional pointer move in normalized [-1, 1] coordinates */
  onPointerMove?(nx: number, ny: number, active: boolean): void;
  dispose?(): void;
}

export interface TitleStyleDefinition {
  id: WallTextStyleId;
  /** Monochrome 512x512 grain tile opacity (0 = none) */
  grainOpacity: number;
  /** Total intro duration in ms before transitioning cleanly into idle loop */
  introDurationMs: number;
  /**
   * Builds pure static SVG markup (1600x1000, ZERO external web fonts) for the
   * unchanging physical surface/backdrop so it can be cached once to a bitmap.
   */
  buildStaticBackdropSvg(): string;
  /**
   * Renders the dynamic SVG layer (viewBox="0 0 1600 1000"): animated elements,
   * light sweeps, frames/props that move, and crisp styled SVG text with 25%-padded masks/filters.
   */
  renderSvgLayer(ctx: TitleStyleRenderContext): ReactNode;
  /**
   * Optional Canvas 2D particle/grain controller (gravity dust, falling petals,
   * 3D-flipping confetti, etc.). If omitted, only the shared 512x512 grain tile draws.
   */
  createParticles?(opts: { compact: boolean; text: FittedStageText }): ParticleController;
  /**
   * Draws the exact same foreground & styled text onto a 1600x1000 Canvas2D context
   * (on top of the cached static SVG backdrop bitmap + grain + particles) for 3D plaques & export.
   */
  drawCanvasForeground(
    ctx: CanvasRenderingContext2D,
    text: FittedStageText,
    width: number,
    height: number,
  ): void;
  /**
   * Optional fallback background color while static SVG bitmap decodes on first mount.
   */
  fallbackBg: string;
}
