import { clamp01, easeEnter, easeWrite } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

// Build organic irregular multi-lobed watercolor wash blob paths (NEVER ellipses!)
function buildIrregularWashPath(
  cx: number,
  cy: number,
  baseR: number,
  aspectX: number,
  aspectY: number,
  seedSalt: string,
): string {
  const rng = createStyleRng("animated-brush", seedSalt);
  const count = 14;
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + randRange(rng, -0.14, 0.14);
    // Multi-frequency organic lobes (never circular or elliptical)
    const lobe =
      1 +
      0.24 * Math.sin(angle * 3 + randRange(rng, 0, 1.4)) +
      0.16 * Math.cos(angle * 5 - randRange(rng, 0, 1.2)) +
      randRange(rng, -0.18, 0.22);
    const rx = baseR * aspectX * lobe;
    const ry = baseR * aspectY * lobe;
    pts.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]);
  }

  // Closed smooth Catmull-Rom -> quadratic midpoint spline
  const parts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[(i + 1) % count]!;
    const mx = (p0[0] + p1[0]) * 0.5;
    const my = (p0[1] + p1[1]) * 0.5;
    if (i === 0) {
      const prev = pts[count - 1]!;
      parts.push(`M ${((prev[0] + p0[0]) * 0.5).toFixed(1)} ${((prev[1] + p0[1]) * 0.5).toFixed(1)}`);
    }
    parts.push(`Q ${p0[0].toFixed(1)} ${p0[1].toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

interface WashSpec {
  id: string;
  cx: number;
  cy: number;
  fill: string;
  edgeColor: string;
  startMs: number;
  layers: { d: string; dx: number; dy: number; rot: number; scale: number }[];
  outerEdgePath: string;
}

const WASHES: readonly WashSpec[] = (() => {
  const specs = [
    {
      id: "teal",
      cx: 455,
      cy: 410,
      baseR: 255,
      ax: 1.25,
      ay: 0.88,
      fill: "#2F8F8B",
      edgeColor: "#1F6865",
      startMs: 0,
    },
    {
      id: "coral",
      cx: 1110,
      cy: 530,
      baseR: 245,
      ax: 1.22,
      ay: 0.86,
      fill: "#E9795D",
      edgeColor: "#BD5338",
      startMs: 250,
    },
    {
      id: "ochre",
      cx: 790,
      cy: 610,
      baseR: 235,
      ax: 1.32,
      ay: 0.78,
      fill: "#E5B04B",
      edgeColor: "#B78524",
      startMs: 500,
    },
  ];

  return specs.map((s) => {
    const rng = createStyleRng("animated-brush", `wash-${s.id}`);
    const layers = Array.from({ length: 5 }, (_, idx) => ({
      d: buildIrregularWashPath(s.cx, s.cy, s.baseR * (0.86 + idx * 0.055), s.ax, s.ay, `${s.id}-L${idx}`),
      dx: Number(randRange(rng, -16, 16).toFixed(1)),
      dy: Number(randRange(rng, -14, 14).toFixed(1)),
      rot: Number(randRange(rng, -9, 9).toFixed(1)),
      scale: Number((0.94 + idx * 0.03).toFixed(3)),
    }));
    return {
      id: s.id,
      cx: s.cx,
      cy: s.cy,
      fill: s.fill,
      edgeColor: s.edgeColor,
      startMs: s.startMs,
      layers,
      outerEdgePath: layers[4]!.d,
    };
  });
})();

// 30 splatters of size 2-14 clustered along the diagonal brush stroke direction
interface SplatterDot {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  fill: string;
  opacity: number;
}

const SPLATTERS: readonly SplatterDot[] = (() => {
  const rng = createStyleRng("animated-brush", "splatters-30");
  const palette = ["#2F8F8B", "#E9795D", "#E5B04B", "#23305C"];
  const dots: SplatterDot[] = [];
  for (let i = 0; i < 30; i += 1) {
    // Cluster along stroke path from (210, 560) -> (1390, 420)
    const t = randRange(rng, 0.02, 0.98);
    const spineX = 210 + t * 1180;
    const spineY = 555 - t * 130 + Math.sin(t * Math.PI * 2) * 35;
    const spread = (rng() * rng()) * 210 * (rng() > 0.5 ? 1 : -1);
    const size = randRange(rng, 2, 14);
    const rx = size * 0.5 * randRange(rng, 0.85, 1.35);
    const ry = size * 0.5 * randRange(rng, 0.72, 1.12);
    const colorIdx = t < 0.36 ? 0 : t > 0.68 ? 1 : i % 4 === 0 ? 3 : 2;
    dots.push({
      x: Number((spineX + randRange(rng, -45, 45)).toFixed(1)),
      y: Number((spineY + spread).toFixed(1)),
      rx: Number(rx.toFixed(2)),
      ry: Number(ry.toFixed(2)),
      rot: Number(randRange(rng, -35, 35).toFixed(1)),
      fill: palette[colorIdx]!,
      opacity: Number(randRange(rng, 0.32, 0.74).toFixed(2)),
    });
  }
  return dots;
})();

function buildColdPressPaperStaticSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <filter id="ab_tooth" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="4" seed="42" result="noise" />
      <feDiffuseLighting in="noise" lighting-color="#FFFDF8" surfaceScale="1.9" result="lit">
        <feDistantLight azimuth="135" elevation="58" />
      </feDiffuseLighting>
    </filter>
    <radialGradient id="ab_paperLight" cx="25%" cy="20%" r="85%">
      <stop offset="0%" stop-color="#FDFBF6" />
      <stop offset="65%" stop-color="#FAF7F0" />
      <stop offset="100%" stop-color="#EFEADF" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#ab_paperLight)" />
  <rect width="${STAGE_W}" height="${STAGE_H}" filter="url(#ab_tooth)" opacity="0.22" style="mix-blend-mode:multiply" />
</svg>`;
}

// Wide expressive bristle brush stroke behind the word
const WIDE_BRUSH_PATH =
  "M 175 512 C 420 448, 690 462, 980 484 C 1165 498, 1315 470, 1435 456 L 1420 538 C 1275 552, 1110 572, 875 556 C 610 538, 375 568, 190 562 Z";

const BRISTLE_LINES: readonly number[] = [-36, -24, -14, -4, 7, 17, 27, 38];

export const animatedBrushStyle: TitleStyleDefinition = {
  id: "animated-brush",
  grainOpacity: 0.15,
  introDurationMs: 2650,
  fallbackBg: "#FAF7F0",

  buildStaticBackdropSvg: buildColdPressPaperStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    // Intro: washes bloom 900ms each, 250ms apart
    // Wide brush stroke crosses behind word (800..1450ms)
    const brushP = isStill ? 1 : easeWrite(clamp01((elapsedMs - 750) / 700));
    // Text paints on (1500ms, write), starting at 1050ms
    const textP = isStill ? 1 : easeWrite(clamp01((elapsedMs - 1050) / 1500));

    // Idle: wash edges creep by at most 4 units over 10s
    const idleAngle = isStill ? 0 : ((elapsedMs % 10000) / 10000) * Math.PI * 2;

    const washFilterId = `${uid}_wfilt`;
    const brushMaskId = `${uid}_bmask`;
    const textMaskId = `${uid}_tmask`;
    const dryMaskId = `${uid}_drymask`;
    const dryGradId = `${uid}_drygrad`;
    const brushGradId = `${uid}_bgrad`;

    const box = text.maskRect;
    const revealW = box.width * textP;
    const revealX = text.isArabic ? box.x + (box.width - revealW) : box.x;

    // Dry-bristle trailing streaks region (right 26% in LTR, left 26% in RTL)
    const trailingStartX = text.isArabic
      ? TEXT_OPTICAL_X - text.measuredWidth * 0.56
      : TEXT_OPTICAL_X + text.measuredWidth * 0.24;
    const trailingW = Math.max(90, text.measuredWidth * 0.34);

    return (
      <>
        <defs>
          <filter id={washFilterId} x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="3" seed="17" result="wNoise" />
            <feDisplacementMap in="SourceGraphic" in2="wNoise" scale="16" />
          </filter>

          <linearGradient id={brushGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2F8F8B" stopOpacity="0.22" />
            <stop offset="48%" stopColor="#E5B04B" stopOpacity="0.2" />
            <stop offset="85%" stopColor="#E9795D" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#E9795D" stopOpacity="0.04" />
          </linearGradient>

          <mask id={brushMaskId}>
            <rect x="140" y="380" width={1320 * brushP} height="260" fill="#FFFFFF" />
          </mask>

          <mask id={textMaskId}>
            <rect x={revealX} y={box.y} width={revealW} height={box.height} fill="#FFFFFF" />
          </mask>

          {/* Dry-bristle streaks cutout at trailing end of text */}
          <linearGradient
            id={dryGradId}
            x1={text.isArabic ? "100%" : "0%"}
            y1="0%"
            x2={text.isArabic ? "0%" : "100%"}
            y2="0%"
          >
            <stop offset="0%" stopColor="#000000" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.88" />
          </linearGradient>

          <mask id={dryMaskId}>
            <rect x="0" y="0" width={STAGE_W} height={STAGE_H} fill="#FFFFFF" />
            {/* Horizontal dry-bristle gap streaks at trailing edge */}
            {Array.from({ length: 18 }, (_, i) => {
              const sy = box.y + (i / 18) * box.height;
              const sh = i % 3 === 0 ? 4.2 : 2.2;
              return (
                <rect
                  key={i}
                  x={trailingStartX}
                  y={sy}
                  width={trailingW}
                  height={sh}
                  fill={`url(#${dryGradId})`}
                />
              );
            })}
          </mask>
        </defs>

        {/* Three irregular watercolor washes: 5 stacked displaced layers @ .12 multiply + darker drying edge */}
        <g style={{ mixBlendMode: "multiply" }}>
          {WASHES.map((w, wi) => {
            const bloomP = isStill ? 1 : easeEnter(clamp01((elapsedMs - w.startMs) / 900));
            if (bloomP <= 0.001) return null;
            const creepX = isStill ? 0 : Math.sin(idleAngle + wi * 2.1) * 3.6;
            const creepY = isStill ? 0 : Math.cos(idleAngle + wi * 1.7) * 3.2;
            const scale = 0.18 + 0.82 * bloomP;
            return (
              <g
                key={w.id}
                transform={`translate(${(w.cx + creepX).toFixed(2)} ${(w.cy + creepY).toFixed(2)}) scale(${scale.toFixed(4)}) translate(${-w.cx} ${-w.cy})`}
                filter={`url(#${washFilterId})`}
              >
                {w.layers.map((layer, li) => (
                  <path
                    key={li}
                    d={layer.d}
                    fill={w.fill}
                    fillOpacity={0.12 * bloomP}
                    stroke={li === 4 ? w.edgeColor : "none"}
                    strokeWidth={li === 4 ? 3.2 : 0}
                    strokeOpacity={li === 4 ? 0.24 * bloomP : 0}
                    transform={`translate(${layer.dx} ${layer.dy}) rotate(${layer.rot} ${w.cx} ${w.cy})`}
                  />
                ))}
              </g>
            );
          })}
        </g>

        {/* One wide expressive brush stroke crossing behind the word */}
        {brushP > 0 && (
          <g mask={isStill ? undefined : `url(#${brushMaskId})`} style={{ mixBlendMode: "multiply" }}>
            <path d={WIDE_BRUSH_PATH} fill={`url(#${brushGradId})`} />
            {BRISTLE_LINES.map((off, idx) => (
              <path
                key={idx}
                d={`M 205 ${518 + off} C 520 ${474 + off}, 960 ${512 + off}, 1410 ${482 + off}`}
                fill="none"
                stroke="#FAF7F0"
                strokeWidth={idx % 2 === 0 ? 2.4 : 1.3}
                strokeOpacity="0.46"
              />
            ))}
          </g>
        )}

        {/* 30 watercolor splatters clustered along stroke direction */}
        <g style={{ mixBlendMode: "multiply" }} opacity={isStill ? 1 : clamp01((elapsedMs - 300) / 900)}>
          {SPLATTERS.map((s, idx) => (
            <ellipse
              key={idx}
              cx={s.x}
              cy={s.y}
              rx={s.rx}
              ry={s.ry}
              transform={`rotate(${s.rot} ${s.x} ${s.y})`}
              fill={s.fill}
              fillOpacity={s.opacity}
            />
          ))}
        </g>

        {/* Gouache deep indigo text (#23305C) with dry-bristle streaks at trailing end */}
        <g mask={isStill ? undefined : `url(#${textMaskId})`}>
          <g mask={`url(#${dryMaskId})`}>
            <StageSvgText fitted={text} fill="#23305C" />
          </g>
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    ctx.save();
    if (typeof Path2D !== "undefined") {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      for (const w of WASHES) {
        for (const layer of w.layers) {
          ctx.fillStyle = w.fill;
          ctx.globalAlpha = 0.12;
          ctx.fill(new Path2D(layer.d));
        }
        ctx.strokeStyle = w.edgeColor;
        ctx.globalAlpha = 0.34;
        ctx.lineWidth = 4.5;
        ctx.stroke(new Path2D(w.outerEdgePath));
      }
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = "#2F8F8B";
      ctx.fill(new Path2D(WIDE_BRUSH_PATH));
      ctx.restore();
    }

    // 30 splatters
    for (const s of SPLATTERS) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate((s.rot * Math.PI) / 180);
      ctx.fillStyle = s.fill;
      ctx.globalAlpha = s.opacity;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Deep indigo text
    ctx.globalAlpha = 1;
    applyCanvasTextFont(ctx, text);
    ctx.fillStyle = "#23305C";
    for (let i = 0; i < text.lines.length; i += 1) {
      ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
    }
    ctx.restore();
  },
};
