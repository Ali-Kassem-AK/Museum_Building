import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { WallTextStyleId } from "@our-museum/shared";
import { ensureTitleStyleFontLoaded } from "./fonts.js";
import { drawGrainOverlay } from "./grain.js";
import { getTitleStyleDefinition } from "./registry.js";
import { getCachedStaticBackdrop, loadStaticBackdropBitmap } from "./staticCache.js";
import { STAGE_H, STAGE_W, layoutStageText } from "./textLayout.js";
import type {
  ParticleController,
  StagePlaybackMode,
  TitleStyleClickPulse,
  TitleStylePointerState,
} from "./types.js";

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}

export interface TitleStyleStageProps {
  styleId: WallTextStyleId;
  text?: string;
  direction?: "ltr" | "rtl";
  scale?: number;
  /** 'still' shows finished still frame with 0 rAF loops; 'play' plays intro -> quiet idle */
  mode?: StagePlaybackMode;
  /** Increment to restart the intro animation cleanly */
  playToken?: number;
  /** True for compact thumbnail cards (halves particle counts & uses efficient 800x500 static bitmap) */
  compact?: boolean;
  /** Enable pointer hover/tilt/click interactions */
  interactive?: boolean;
  /** Override reduced motion */
  reducedMotion?: boolean;
  className?: string;
}

/**
 * Unified 1600x1000 (16:10) Title Style Stage renderer.
 * Used identically for Style Grid thumbnails, large previews, and canvas export.
 *
 * Layer stack:
 *  1. Cached static bitmap canvas (rasterized once from style's pure static SVG)
 *  2. Crisp inline SVG layer (viewBox 0 0 1600 1000) for animated elements & styled text
 *  3. Canvas 2D particle + 512x512 monochrome grain overlay (DPR capped at 2)
 *
 * Performance & accessibility:
 *  - Zero running rAF loops when mode === 'still', reducedMotion, off-screen, or tab hidden.
 *  - DPR capped at 2; particle counts halved on small screens / thumbnails.
 */
export function TitleStyleStage({
  styleId,
  text,
  direction,
  scale = 1,
  mode = "still",
  playToken = 0,
  compact = false,
  interactive = true,
  reducedMotion: reducedMotionProp,
  className,
}: TitleStyleStageProps) {
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const uid = `ts_${styleId.replace(/[^a-z0-9]/g, "")}_${rawUid}`;
  const def = getTitleStyleDefinition(styleId);

  const systemReduced = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? systemReduced;
  const isStill = reducedMotion || mode === "still";

  const rootRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particleCtrlRef = useRef<ParticleController | null>(null);

  const [fontRev, setFontRev] = useState(0);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  const [elapsedMs, setElapsedMs] = useState<number>(() => (isStill ? Number.POSITIVE_INFINITY : 0));
  const [pointer, setPointer] = useState<TitleStylePointerState>({ nx: 0, ny: 0, active: false });
  const [lastClick, setLastClick] = useState<TitleStyleClickPulse | null>(null);

  const isArabicHint = direction === "rtl";

  // 1. Load exact Google Fonts for this style via document.fonts.load() before measuring/drawing
  useEffect(() => {
    let alive = true;
    void ensureTitleStyleFontLoaded(styleId, isArabicHint).then((ok) => {
      if (alive && ok) setFontRev((r) => r + 1);
    });
    return () => {
      alive = false;
    };
  }, [styleId, isArabicHint]);

  // Recompute fitted stage text whenever text, style, direction, scale, or font load changes
  const fittedText = useMemo(
    () => layoutStageText({ text, styleId, direction, scale }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, styleId, direction, scale, fontRev],
  );

  // Also ensure font for detected script (e.g. Arabic typed inside EN tab)
  useEffect(() => {
    if (fittedText.isArabic === isArabicHint) return;
    let alive = true;
    void ensureTitleStyleFontLoaded(styleId, fittedText.isArabic).then((ok) => {
      if (alive && ok) setFontRev((r) => r + 1);
    });
    return () => {
      alive = false;
    };
  }, [styleId, fittedText.isArabic, isArabicHint]);

  // 2. Visibility & IntersectionObserver guards (stop all loops when off-screen or hidden)
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setTabVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const el = rootRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: "120px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // 3. Cache static SVG backdrop to bitmap once per style (800x500 for compact thumbs, 1600x1000 full)
  const staticW = compact ? 800 : STAGE_W;
  const staticH = compact ? 500 : STAGE_H;

  useEffect(() => {
    let alive = true;
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    canvas.width = staticW;
    canvas.height = staticH;

    const paintBitmap = (bmp: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, staticW, staticH);
      ctx.drawImage(bmp, 0, 0, staticW, staticH);
    };

    const cached = getCachedStaticBackdrop(styleId, staticW, staticH);
    if (cached) {
      paintBitmap(cached);
      return;
    }

    // Immediate clean base fill while SVG bitmap rasterizes (~5ms)
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = def.fallbackBg;
      ctx.fillRect(0, 0, staticW, staticH);
    }

    void loadStaticBackdropBitmap(styleId, () => def.buildStaticBackdropSvg(), staticW, staticH).then(
      (bmp) => {
        if (alive && bmp) paintBitmap(bmp);
      },
    );
    return () => {
      alive = false;
    };
  }, [styleId, def, staticW, staticH]);

  // 4. Create particle controller for this style (halving particles on small screens/compact cards)
  useEffect(() => {
    const isSmallScreen =
      compact || (typeof window !== "undefined" && window.innerWidth < 700);
    const ctrl = def.createParticles?.({ compact: isSmallScreen, text: fittedText }) ?? null;
    particleCtrlRef.current = ctrl;
    return () => {
      ctrl?.dispose?.();
      particleCtrlRef.current = null;
    };
  }, [def, compact, fittedText]);

  // 5. Render static snapshot OR drive 60fps rAF loop ONLY when actively playing & visible
  useEffect(() => {
    const fxCanvas = fxCanvasRef.current;
    const renderFxStill = () => {
      if (!fxCanvas) return;
      const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
      const rect = fxCanvas.getBoundingClientRect();
      const targetW = Math.max(320, Math.min(STAGE_W, Math.round((rect.width || (compact ? 400 : 800)) * dpr)));
      const targetH = Math.max(200, Math.min(STAGE_H, Math.round((targetW * STAGE_H) / STAGE_W)));
      if (fxCanvas.width !== targetW || fxCanvas.height !== targetH) {
        fxCanvas.width = targetW;
        fxCanvas.height = targetH;
      }
      const ctx = fxCanvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.save();
      ctx.scale(targetW / STAGE_W, targetH / STAGE_H);
      particleCtrlRef.current?.renderStill(ctx, STAGE_W, STAGE_H);
      ctx.restore();
      if (def.grainOpacity > 0) {
        drawGrainOverlay(ctx, targetW, targetH, def.grainOpacity);
      }
    };

    if (isStill) {
      setElapsedMs(Number.POSITIVE_INFINITY);
      renderFxStill();
      return;
    }

    if (!inView || !tabVisible) {
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    let prevTime = startTime;
    setElapsedMs(0);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const dtSec = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      setElapsedMs(elapsed);

      if (fxCanvas) {
        const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
        const rect = fxCanvas.getBoundingClientRect();
        const targetW = Math.max(320, Math.min(STAGE_W, Math.round((rect.width || (compact ? 400 : 800)) * dpr)));
        const targetH = Math.max(200, Math.min(STAGE_H, Math.round((targetW * STAGE_H) / STAGE_W)));
        if (fxCanvas.width !== targetW || fxCanvas.height !== targetH) {
          fxCanvas.width = targetW;
          fxCanvas.height = targetH;
        }
        const ctx = fxCanvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.save();
          ctx.scale(targetW / STAGE_W, targetH / STAGE_H);
          particleCtrlRef.current?.renderFrame(ctx, STAGE_W, STAGE_H, elapsed, dtSec);
          ctx.restore();
          if (def.grainOpacity > 0) {
            drawGrainOverlay(ctx, targetW, targetH, def.grainOpacity);
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isStill, inView, tabVisible, playToken, def, compact]);

  const handlePointerMove = interactive
    ? (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        setPointer({ nx, ny, active: true });
        particleCtrlRef.current?.onPointerMove?.(nx, ny, true);
      }
    : undefined;

  const handlePointerLeave = interactive
    ? () => {
        setPointer({ nx: 0, ny: 0, active: false });
        particleCtrlRef.current?.onPointerMove?.(0, 0, false);
      }
    : undefined;

  const handleClick = interactive
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const sx = ((e.clientX - rect.left) / rect.width) * STAGE_W;
        const sy = ((e.clientY - rect.top) / rect.height) * STAGE_H;
        particleCtrlRef.current?.onClick?.(sx, sy);
        setLastClick((prev) => ({ x: sx, y: sy, seq: (prev?.seq ?? 0) + 1 }));
      }
    : undefined;

  return (
    <div
      ref={rootRef}
      className={className ? `om-style-stage-frame ${className}` : "om-style-stage-frame"}
      data-style-id={styleId}
      data-stage-mode={isStill ? "still" : "play"}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
    >
      <canvas
        ref={bgCanvasRef}
        className="om-style-stage-layer om-style-stage-bg"
        aria-hidden="true"
      />
      <svg
        viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="om-style-stage-layer om-style-stage-svg"
        aria-hidden="true"
        role="presentation"
      >
        {def.renderSvgLayer({
          styleId,
          text: fittedText,
          elapsedMs: Number.isFinite(elapsedMs) ? elapsedMs : 0,
          isStill,
          uid,
          compact,
          pointer,
          lastClick,
        })}
      </svg>
      <canvas
        ref={fxCanvasRef}
        className="om-style-stage-layer om-style-stage-fx"
        aria-hidden="true"
      />
    </div>
  );
}
