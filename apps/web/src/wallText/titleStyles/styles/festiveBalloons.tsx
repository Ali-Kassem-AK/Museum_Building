import { useRef } from "react";
import { clamp01, easeEnter, springSettle } from "../easing.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

interface BalloonPalette {
  light: string;
  mid: string;
  dark: string;
  rim: string;
  knot: string;
}

const PALETTES: Readonly<Record<string, BalloonPalette>> = {
  "#D9434E": {
    light: "#F5868E",
    mid: "#D9434E",
    dark: "#8A1E28",
    rim: "#FFBDC2",
    knot: "#A82B36",
  },
  "#F2A93B": {
    light: "#FBD587",
    mid: "#F2A93B",
    dark: "#A96812",
    rim: "#FFE9B8",
    knot: "#BF7B1D",
  },
  "#2F6F8F": {
    light: "#71AFCB",
    mid: "#2F6F8F",
    dark: "#184258",
    rim: "#B5DFEE",
    knot: "#22536C",
  },
  "#F4EFE6": {
    light: "#FFFFFF",
    mid: "#F4EFE6",
    dark: "#BDB4A5",
    rim: "#FFFFFF",
    knot: "#CFC6B7",
  },
};

interface BalloonSpec {
  id: number;
  x: number;
  y: number;
  /** Height in stage units (130-260) */
  height: number;
  color: "#D9434E" | "#F2A93B" | "#2F6F8F" | "#F4EFE6";
  rear: boolean;
  tiltDeg: number;
  periodSec: number;
  phase: number;
  order: number;
  stringCurl: number;
}

// 9 studio balloons: 5 left cluster, 4 right cluster; heights 130-260; rear ones smaller & blurred 3; never cover text
const BALLOONS: readonly BalloonSpec[] = [
  // Rear depth layer (smaller, blurred 3, painted first)
  { id: 0, x: 238, y: 220, height: 148, color: "#2F6F8F", rear: true, tiltDeg: 6, periodSec: 6.4, phase: 0.4, order: 0, stringCurl: 24 },
  { id: 1, x: 108, y: 515, height: 138, color: "#F4EFE6", rear: true, tiltDeg: -7, periodSec: 5.8, phase: 2.1, order: 2, stringCurl: -18 },
  { id: 2, x: 1368, y: 235, height: 152, color: "#F2A93B", rear: true, tiltDeg: -5, periodSec: 6.8, phase: 1.3, order: 1, stringCurl: -22 },
  { id: 3, x: 1495, y: 525, height: 134, color: "#D9434E", rear: true, tiltDeg: 8, periodSec: 5.3, phase: 3.7, order: 3, stringCurl: 16 },
  // Mid & foreground depth layer (tack sharp, 185-260 tall, asymmetric clusters, strictly clear of text)
  { id: 4, x: 112, y: 248, height: 220, color: "#F2A93B", rear: false, tiltDeg: -9, periodSec: 5.1, phase: 1.9, order: 4, stringCurl: -26 },
  { id: 5, x: 184, y: 396, height: 244, color: "#D9434E", rear: false, tiltDeg: 5, periodSec: 4.5, phase: 0.2, order: 5, stringCurl: 24 },
  { id: 6, x: 102, y: 625, height: 184, color: "#2F6F8F", rear: false, tiltDeg: -4, periodSec: 6.1, phase: 4.2, order: 7, stringCurl: -14 },
  { id: 7, x: 1476, y: 265, height: 246, color: "#2F6F8F", rear: false, tiltDeg: 7, periodSec: 4.7, phase: 2.8, order: 6, stringCurl: 25 },
  { id: 8, x: 1414, y: 465, height: 204, color: "#F4EFE6", rear: false, tiltDeg: -6, periodSec: 5.6, phase: 5.0, order: 8, stringCurl: -20 },
];

function buildStudioSweepStaticSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <linearGradient id="fb_sweep" x1="20%" y1="0%" x2="80%" y2="100%">
      <stop offset="0%" stop-color="#BFDCE5" />
      <stop offset="56%" stop-color="#DDE7E7" />
      <stop offset="100%" stop-color="#F3E9DF" />
    </linearGradient>
    <radialGradient id="fb_floorLeft" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#8A9BA3" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#8A9BA3" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="fb_floorRight" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#A6998C" stop-opacity="0.25" />
      <stop offset="100%" stop-color="#A6998C" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="fb_floorCenter" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#9A9EA3" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#9A9EA3" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#fb_sweep)" />
  <!-- Seamless studio floor shadow -->
  <ellipse cx="185" cy="918" rx="195" ry="34" fill="url(#fb_floorLeft)" />
  <ellipse cx="1415" cy="918" rx="185" ry="32" fill="url(#fb_floorRight)" />
  <ellipse cx="800" cy="930" rx="520" ry="30" fill="url(#fb_floorCenter)" />
</svg>`;
}

// Normalized teardrop balloon silhouette (height = 100, center at (0,0), top at y=-50, knot base at y=+50)
const TEARDROP_PATH =
  "M 0 -50 C 26 -50, 41 -31, 41 -8 C 41 16, 23 37, 4.5 49 L -4.5 49 C -23 37, -41 16, -41 -8 C -41 -31, -26 -50, 0 -50 Z";

// Sharp studio softbox window highlight curving across upper-left of balloon
const WINDOW_SPECULAR_1 = "M -24 -27 C -18 -36, -8 -41, -1 -41 L -3 -29 C -10 -29, -16 -24, -20 -17 Z";
const WINDOW_SPECULAR_2 = "M -29 -15 C -27 -18, -24 -21, -21 -22 L -19 -11 C -22 -9, -24 -6, -25 -3 Z";

function BalloonScene({
  text,
  elapsedMs,
  isStill,
  uid,
  lastClick,
}: {
  text: Parameters<TitleStyleDefinition["renderSvgLayer"]>[0]["text"];
  elapsedMs: number;
  isStill: boolean;
  uid: string;
  lastClick?: { x: number; y: number; seq: number } | null;
}) {
  // Track per-balloon click nudge timestamp so clicking any balloon gives THAT balloon a spring nudge
  const nudgeMapRef = useRef<Record<number, { startMs: number; dx: number; dy: number }>>({});
  const lastHandledSeqRef = useRef<number>(0);

  if (lastClick && lastClick.seq !== lastHandledSeqRef.current && !isStill) {
    lastHandledSeqRef.current = lastClick.seq;
    // Find nearest balloon hit
    let bestId = -1;
    let bestDist = Infinity;
    for (const b of BALLOONS) {
      const dist = Math.hypot(lastClick.x - b.x, lastClick.y - b.y);
      if (dist < b.height * 0.65 && dist < bestDist) {
        bestDist = dist;
        bestId = b.id;
      }
    }
    if (bestId >= 0) {
      const target = BALLOONS.find((b) => b.id === bestId)!;
      const pushX = target.x - lastClick.x;
      const pushY = target.y - lastClick.y;
      const len = Math.max(1, Math.hypot(pushX, pushY));
      nudgeMapRef.current[bestId] = {
        startMs: elapsedMs,
        dx: (pushX / len) * 28,
        dy: (pushY / len) * 28 - 18,
      };
    }
  }

  const idleSec = isStill ? 0 : elapsedMs / 1000;
  // Text scales .96 -> 1 on intro
  const textP = isStill ? 1 : easeEnter(clamp01((elapsedMs - 220) / 680));
  const textScale = 0.96 + 0.04 * textP;

  const rearBlurId = `${uid}_rearBlur`;

  const renderBalloon = (b: BalloonSpec) => {
    const pal = PALETTES[b.color]!;
    const gradId = `${uid}_bg_${b.id}`;
    const rimId = `${uid}_rim_${b.id}`;

    // Intro: rise from below (settle, 90ms stagger)
    const riseStart = b.order * 90;
    const riseP = isStill ? 1 : springSettle(Math.max(0, (elapsedMs - riseStart) / 1000), 120, 14);
    const introY = (1 - riseP) * (STAGE_H - b.y + b.height);

    // String trails with delay
    const stringP = isStill ? 1 : springSettle(Math.max(0, (elapsedMs - riseStart - 110) / 1000), 120, 14);
    const stringTrailOffset = (riseP - stringP) * 70;

    // Idle: each floats ±10 units on its own 4-7s period
    const floatY = isStill ? 0 : Math.sin((idleSec / b.periodSec) * Math.PI * 2 + b.phase) * 10;
    const floatRot = isStill ? 0 : Math.cos((idleSec / b.periodSec) * Math.PI * 2 + b.phase) * 2.2;

    // Click spring nudge decay (stiffness 120, damping 14)
    let nudgeX = 0;
    let nudgeY = 0;
    const nudge = nudgeMapRef.current[b.id];
    if (nudge && !isStill) {
      const dt = (elapsedMs - nudge.startMs) / 1000;
      if (dt >= 0 && dt < 2.2) {
        const decay = 1 - springSettle(dt, 120, 14);
        nudgeX = nudge.dx * decay;
        nudgeY = nudge.dy * decay;
      }
    }

    const bx = b.x + nudgeX;
    const by = b.y + introY + floatY + nudgeY;
    const s = b.height / 100;
    const knotY = by + 51 * s;
    const stringEndY = Math.min(STAGE_H + 35, knotY + 420);
    const swayX = isStill ? 0 : Math.sin((idleSec / b.periodSec) * Math.PI * 2 + b.phase - 0.5) * 12;

    return (
      <g key={b.id} filter={b.rear ? `url(#${rearBlurId})` : undefined} opacity={b.rear ? 0.92 : 1}>
        {/* Curved string trailing below knot */}
        <path
          d={`M ${bx.toFixed(1)} ${knotY.toFixed(1)} C ${(bx + b.stringCurl + swayX).toFixed(1)} ${(knotY + 130 + stringTrailOffset).toFixed(1)}, ${(bx - b.stringCurl * 0.7 - swayX * 0.6).toFixed(1)} ${(knotY + 265 + stringTrailOffset).toFixed(1)}, ${(bx + b.stringCurl * 0.35).toFixed(1)} ${stringEndY.toFixed(1)}`}
          fill="none"
          stroke="#6A7682"
          strokeOpacity={b.rear ? 0.42 : 0.62}
          strokeWidth={b.rear ? 1.6 : 2.1}
          strokeLinecap="round"
        />

        {/* Teardrop balloon body */}
        <g transform={`translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${(b.tiltDeg + floatRot).toFixed(2)}) scale(${s.toFixed(3)})`}>
          {/* Pinched latex knot */}
          <path d="M -5 48 L 5 48 L 8.5 56 L -8.5 56 Z" fill={pal.knot} />
          <ellipse cx="0" cy="49.5" rx="6.5" ry="2.2" fill={pal.dark} fillOpacity="0.6" />

          {/* Main 3D teardrop shell */}
          <path d={TEARDROP_PATH} fill={`url(#${gradId})`} />

          {/* Soft bounced studio rim light along lower-right belly */}
          <path
            d="M 10 39 C 25 28, 35 10, 36 -8"
            fill="none"
            stroke={`url(#${rimId})`}
            strokeWidth="5.5"
            strokeLinecap="round"
            opacity="0.58"
          />

          {/* Sharp window-shaped studio softbox highlight */}
          <path d={WINDOW_SPECULAR_1} fill="#FFFFFF" fillOpacity={b.color === "#F4EFE6" ? 0.86 : 0.72} />
          <path d={WINDOW_SPECULAR_2} fill="#FFFFFF" fillOpacity={b.color === "#F4EFE6" ? 0.7 : 0.54} />
        </g>
      </g>
    );
  };

  return (
    <>
      <defs>
        {/* Rear depth layer blur 3 */}
        <filter id={rearBlurId} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="3" />
        </filter>

        {BALLOONS.map((b) => {
          const pal = PALETTES[b.color]!;
          return (
            <g key={`defs_${b.id}`}>
              <radialGradient id={`${uid}_bg_${b.id}`} cx="32%" cy="28%" r="72%">
                <stop offset="0%" stopColor={pal.light} />
                <stop offset="48%" stopColor={pal.mid} />
                <stop offset="88%" stopColor={pal.dark} />
                <stop offset="100%" stopColor={pal.dark} />
              </radialGradient>
              <linearGradient id={`${uid}_rim_${b.id}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={pal.rim} stopOpacity="0" />
                <stop offset="50%" stopColor={pal.rim} stopOpacity="0.88" />
                <stop offset="100%" stopColor={pal.rim} stopOpacity="0" />
              </linearGradient>
            </g>
          );
        })}
      </defs>

      {/* Rear balloons (blurred 3) */}
      <g>{BALLOONS.filter((b) => b.rear).map(renderBalloon)}</g>

      {/* Foreground sharp studio balloons (left 5 & right 4 clusters, never covering text) */}
      <g>{BALLOONS.filter((b) => !b.rear).map(renderBalloon)}</g>

      {/* Text: #24324A with small offset shadow #FFFFFF, scaling .96 -> 1 (always unoccluded) */}
      <g
        opacity={textP}
        transform={`translate(800 490) scale(${textScale.toFixed(4)}) translate(-800 -490)`}
      >
        <StageSvgText fitted={text} dx={3} dy={4} fill="#FFFFFF" fillOpacity={0.92} />
        <StageSvgText fitted={text} fill="#24324A" />
      </g>
    </>
  );
}

export const festiveBalloonsStyle: TitleStyleDefinition = {
  id: "balloons",
  grainOpacity: 0.04,
  introDurationMs: 1450,
  fallbackBg: "#BFDCE5",

  buildStaticBackdropSvg: buildStudioSweepStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid, lastClick }) {
    return (
      <BalloonScene
        text={text}
        elapsedMs={elapsedMs}
        isStill={isStill}
        uid={uid}
        lastClick={lastClick}
      />
    );
  },

  drawCanvasForeground(ctx, text) {
    ctx.save();
    for (const b of BALLOONS) {
      const pal = PALETTES[b.color]!;
      const s = b.height / 100;
      // String
      ctx.strokeStyle = b.rear ? "rgba(106,118,130,0.42)" : "rgba(106,118,130,0.62)";
      ctx.lineWidth = b.rear ? 1.6 : 2.1;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y + 51 * s);
      ctx.quadraticCurveTo(b.x + b.stringCurl, b.y + 220, b.x + b.stringCurl * 0.4, STAGE_H + 20);
      ctx.stroke();

      // Teardrop balloon
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate((b.tiltDeg * Math.PI) / 180);
      if (typeof ctx.scale === "function") ctx.scale(s, s);
      const grad = ctx.createRadialGradient(-14, -18, 4, 0, 0, 56);
      grad.addColorStop(0, pal.light);
      grad.addColorStop(0.5, pal.mid);
      grad.addColorStop(1, pal.dark);
      ctx.fillStyle = grad;
      if (typeof Path2D !== "undefined") {
        ctx.fill(new Path2D(TEARDROP_PATH));
        ctx.fillStyle = "rgba(255,255,255,0.72)";
        ctx.fill(new Path2D(WINDOW_SPECULAR_1));
      } else {
        ctx.beginPath();
        ctx.ellipse(0, 0, 40, 48, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Text #24324A with small offset shadow #FFFFFF
    applyCanvasTextFont(ctx, text);
    for (let i = 0; i < text.lines.length; i += 1) {
      const line = text.lines[i]!;
      const y = text.lineYs[i]!;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillText(line, TEXT_OPTICAL_X + 3, y + 4);
      ctx.fillStyle = "#24324A";
      ctx.fillText(line, TEXT_OPTICAL_X, y);
    }
    ctx.restore();
  },
};
