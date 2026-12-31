import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

// Deterministic offset brick wall: 160x62 bricks, mortar 6 #07060A, fills #17131F..#211A29
function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function buildBrickWallStaticSvg(): string {
  const rng = createStyleRng("neon", "brick-wall");
  const brickW = 160;
  const brickH = 62;
  const mortar = 6;
  const stepX = brickW + mortar;
  const stepY = brickH + mortar;

  const rects: string[] = [];
  for (let row = 0; row * stepY < STAGE_H + stepY; row += 1) {
    const offsetX = row % 2 === 1 ? -Math.round(stepX * 0.5) : 0;
    const y = row * stepY;
    for (let x = offsetX - stepX; x < STAGE_W + stepX; x += stepX) {
      const t = rng();
      const fill = lerpHex("#17131F", "#211A29", t);
      const highlightOp = Number(randRange(rng, 0.03, 0.09).toFixed(3));
      const shadeOp = Number(randRange(rng, 0.14, 0.28).toFixed(3));
      // Slight pitted micro-variation on each brick
      rects.push(
        `<rect x="${x}" y="${y}" width="${brickW}" height="${brickH}" rx="2" fill="${fill}" />` +
          `<rect x="${x + 1}" y="${y + 1}" width="${brickW - 2}" height="3" fill="#463959" fill-opacity="${highlightOp}" />` +
          `<rect x="${x + 1}" y="${y + brickH - 4}" width="${brickW - 2}" height="3" fill="#07060A" fill-opacity="${shadeOp}" />`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <radialGradient id="ng_vignette" cx="50%" cy="49%" r="72%">
      <stop offset="28%" stop-color="#07060A" stop-opacity="0" />
      <stop offset="100%" stop-color="#07060A" stop-opacity="0.72" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="#07060A" />
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="#0E0C14" fill-opacity="0.45" />
  <g>${rects.join("")}</g>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#ng_vignette)" />
</svg>`;
}

// Frame tube: x=170, y=190, w=1260, h=620, corner=70 with 40-unit gaps at bottom-left (260..300) and top-right (1300..1340)
const TUBE_PATH_A =
  "M 260 810 L 240 810 A 70 70 0 0 1 170 740 L 170 260 A 70 70 0 0 1 240 190 L 1300 190";
const TUBE_PATH_B =
  "M 1340 190 L 1360 190 A 70 70 0 0 1 1430 260 L 1430 740 A 70 70 0 0 1 1360 810 L 300 810";

const MOUNTING_CLIPS: readonly { x: number; y: number; vertical: boolean }[] = [
  { x: 470, y: 190, vertical: false },
  { x: 1090, y: 190, vertical: false },
  { x: 520, y: 810, vertical: false },
  { x: 1120, y: 810, vertical: false },
  { x: 170, y: 500, vertical: true },
  { x: 1430, y: 500, vertical: true },
];

const ELECTRODE_BOOTS: readonly { x: number; y: number; dir: number }[] = [
  { x: 260, y: 810, dir: 1 },
  { x: 300, y: 810, dir: -1 },
  { x: 1300, y: 190, dir: 1 },
  { x: 1340, y: 190, dir: -1 },
];

// Intro opacity sequence over 700ms: 0, 1, .15, .8, .1, 1
const IGNITION_SEQ: readonly [number, number][] = [
  [0.0, 0],
  [0.14, 1],
  [0.32, 0.15],
  [0.54, 0.8],
  [0.76, 0.1],
  [1.0, 1],
];

function sampleIgnition(elapsedMs: number, startMs: number): number {
  const local = elapsedMs - startMs;
  if (local <= 0) return 0;
  if (local >= 700) return 1;
  const p = local / 700;
  for (let i = 1; i < IGNITION_SEQ.length; i += 1) {
    const [t0, v0] = IGNITION_SEQ[i - 1]!;
    const [t1, v1] = IGNITION_SEQ[i]!;
    if (p <= t1) {
      const f = (p - t0) / Math.max(0.0001, t1 - t0);
      return v0 + (v1 - v0) * f;
    }
  }
  return 1;
}

// Idle frame-only 80ms flicker every 9-14s (seeded schedule, zero full-screen flashing)
const FLICKER_OFFSETS_MS: readonly number[] = (() => {
  const rng = createStyleRng("neon", "flicker-schedule");
  const times: number[] = [];
  let acc = 10500;
  for (let i = 0; i < 12; i += 1) {
    times.push(acc);
    acc += Math.round(randRange(rng, 9000, 14000));
  }
  return times;
})();

function sampleFrameFlicker(elapsedMs: number): number {
  if (elapsedMs < 2000) return 1;
  const loopPeriod = FLICKER_OFFSETS_MS[FLICKER_OFFSETS_MS.length - 1]! + 11000;
  const t = elapsedMs % loopPeriod;
  for (const ft of FLICKER_OFFSETS_MS) {
    if (t >= ft && t <= ft + 80) {
      return 0.24;
    }
  }
  return 1;
}

function drawNeonCanvasForeground(
  ctx: CanvasRenderingContext2D,
  text: FittedStageText,
): void {
  // Pink wall spill on bricks near letters (radial #FF3D8B at .22, screen)
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const pinkSpill = ctx.createRadialGradient(800, 490, 40, 800, 490, 620);
  pinkSpill.addColorStop(0, "rgba(255, 61, 139, 0.28)");
  pinkSpill.addColorStop(0.55, "rgba(255, 61, 139, 0.14)");
  pinkSpill.addColorStop(1, "rgba(255, 61, 139, 0)");
  ctx.fillStyle = pinkSpill;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.restore();

  // Power cable leaving bottom edge
  ctx.save();
  ctx.strokeStyle = "#08070C";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(280, 812);
  ctx.quadraticCurveTo(256, 905, 272, 1005);
  ctx.stroke();
  ctx.restore();

  // Cyan tube frame (with bottom-left & top-right 40-unit gaps)
  const strokeFramePaths = () => {
    const drawCornerArc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
      ctx.arc(cx, cy, r, a0, a1, false);
    };
    // Path A
    ctx.beginPath();
    ctx.moveTo(260, 810);
    ctx.lineTo(240, 810);
    drawCornerArc(240, 740, 70, Math.PI * 0.5, Math.PI);
    ctx.lineTo(170, 260);
    drawCornerArc(240, 260, 70, Math.PI, Math.PI * 1.5);
    ctx.lineTo(1300, 190);
    ctx.stroke();

    // Path B
    ctx.beginPath();
    ctx.moveTo(1340, 190);
    ctx.lineTo(1360, 190);
    drawCornerArc(1360, 260, 70, -Math.PI * 0.5, 0);
    ctx.lineTo(1430, 740);
    drawCornerArc(1360, 740, 70, 0, Math.PI * 0.5);
    ctx.lineTo(300, 810);
    ctx.stroke();
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Cyan 3-pass glow + tube + core
  ctx.shadowColor = "#35E0E8";
  ctx.shadowBlur = 45;
  ctx.strokeStyle = "rgba(53, 224, 232, 0.55)";
  ctx.lineWidth = 14;
  strokeFramePaths();

  ctx.shadowBlur = 16;
  ctx.strokeStyle = "#35E0E8";
  ctx.lineWidth = 10;
  strokeFramePaths();

  ctx.shadowBlur = 4;
  ctx.strokeStyle = "#E4FEFF";
  ctx.lineWidth = 3.5;
  strokeFramePaths();
  ctx.restore();

  // Mounting clips
  for (const clip of MOUNTING_CLIPS) {
    ctx.save();
    ctx.translate(clip.x, clip.y);
    ctx.fillStyle = "#2E2A3A";
    ctx.strokeStyle = "#6F6A80";
    ctx.lineWidth = 2;
    if (clip.vertical) {
      ctx.fillRect(-10, -7, 20, 14);
      ctx.strokeRect(-10, -7, 20, 14);
    } else {
      ctx.fillRect(-7, -10, 14, 20);
      ctx.strokeRect(-7, -10, 14, 20);
    }
    ctx.restore();
  }

  // Tube text: NOT filled letters — stacked outline strokes + 3 glow blurs
  // Keep exact 14 / 10 / 3.5 widths at normal title sizes (>= 160); scale proportionally for tiny 2-line titles
  const tubeScale = Math.max(0.42, Math.min(1, text.fontSize / 160));
  ctx.save();
  applyCanvasTextFont(ctx, text);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (let i = 0; i < text.lines.length; i += 1) {
    const line = text.lines[i]!;
    const y = text.lineYs[i]!;

    // Unlit glass outline 14 wide #5A2038
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#5A2038";
    ctx.lineWidth = 14 * tubeScale;
    ctx.strokeText(line, TEXT_OPTICAL_X, y);

    // 3 glows: 90 @ .35, 28 @ .6, 8 @ .9
    ctx.shadowColor = "#FF3D8B";
    ctx.strokeStyle = "rgba(255, 61, 139, 0.35)";
    ctx.shadowBlur = 90;
    ctx.lineWidth = 12 * tubeScale;
    ctx.strokeText(line, TEXT_OPTICAL_X, y);

    ctx.strokeStyle = "rgba(255, 61, 139, 0.6)";
    ctx.shadowBlur = 28;
    ctx.lineWidth = 10 * tubeScale;
    ctx.strokeText(line, TEXT_OPTICAL_X, y);

    ctx.strokeStyle = "#FF3D8B";
    ctx.shadowBlur = 8;
    ctx.lineWidth = 10 * tubeScale;
    ctx.strokeText(line, TEXT_OPTICAL_X, y);

    // Hot core 3.5 wide #FFE3EF
    ctx.shadowBlur = 2;
    ctx.strokeStyle = "#FFE3EF";
    ctx.lineWidth = 3.5 * tubeScale;
    ctx.strokeText(line, TEXT_OPTICAL_X, y);
  }
  ctx.restore();
}

export const neonGlowStyle: TitleStyleDefinition = {
  id: "neon",
  grainOpacity: 0.08,
  introDurationMs: 1350,
  fallbackBg: "#0E0C14",

  buildStaticBackdropSvg: buildBrickWallStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    // Intro: wall dim -> frame ignites at 200ms (700ms seq) -> text at 600ms (700ms seq)
    const frameIgnition = isStill ? 1 : sampleIgnition(elapsedMs, 200);
    const textIgnition = isStill ? 1 : sampleIgnition(elapsedMs, 600);

    // Idle: glow breathes 0.94..1.0 over 4s; frame-only 80ms flicker every 9-14s
    const breathe = isStill ? 1 : 0.97 + 0.03 * Math.sin(((elapsedMs % 4000) / 4000) * Math.PI * 2);
    const frameFlicker = isStill ? 1 : sampleFrameFlicker(elapsedMs);

    const frameLit = frameIgnition * breathe * frameFlicker;
    const textLit = textIgnition * breathe;

    const pinkSpillId = `${uid}_pinkSpill`;
    const cyanSpillId = `${uid}_cyanSpill`;
    const pinkGlow8 = `${uid}_pg8`;
    const pinkGlow28 = `${uid}_pg28`;
    const pinkGlow90 = `${uid}_pg90`;
    const cyanGlow = `${uid}_cg`;
    const clipGrad = `${uid}_clipMetal`;

    return (
      <>
        <defs>
          {/* Bricks near letters pick up pink light: radial #FF3D8B at .22, screen */}
          <radialGradient id={pinkSpillId} cx="50%" cy="49%" r="44%">
            <stop offset="0%" stopColor="#FF3D8B" stopOpacity="0.22" />
            <stop offset="52%" stopColor="#FF3D8B" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#FF3D8B" stopOpacity="0" />
          </radialGradient>

          {/* Subtle cyan wash onto nearby bricks from frame */}
          <radialGradient id={cyanSpillId} cx="50%" cy="50%" r="60%">
            <stop offset="58%" stopColor="#35E0E8" stopOpacity="0" />
            <stop offset="80%" stopColor="#35E0E8" stopOpacity="0.11" />
            <stop offset="100%" stopColor="#35E0E8" stopOpacity="0" />
          </radialGradient>

          {/* Three distinct blurs for lit text: 8 @ .9, 28 @ .6, 90 @ .35 (25%+ padded!) */}
          <filter id={pinkGlow8} x="-30%" y="-35%" width="160%" height="170%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <filter id={pinkGlow28} x="-35%" y="-40%" width="170%" height="180%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
          <filter id={pinkGlow90} x="-45%" y="-50%" width="190%" height="200%">
            <feGaussianBlur stdDeviation="45" />
          </filter>

          {/* Cyan frame glow */}
          <filter id={cyanGlow} x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="4" result="b1" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="14" result="b2" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="32" result="b3" />
            <feMerge>
              <feMergeNode in="b3" />
              <feMergeNode in="b2" />
              <feMergeNode in="b1" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <linearGradient id={clipGrad} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#857E96" />
            <stop offset="50%" stopColor="#453F54" />
            <stop offset="100%" stopColor="#1B1824" />
          </linearGradient>
        </defs>

        {/* Brick wall ambient light spill (screen blend) */}
        <rect
          width={STAGE_W}
          height={STAGE_H}
          fill={`url(#${cyanSpillId})`}
          opacity={frameLit}
          style={{ mixBlendMode: "screen" }}
        />
        <rect
          width={STAGE_W}
          height={STAGE_H}
          fill={`url(#${pinkSpillId})`}
          opacity={textLit}
          style={{ mixBlendMode: "screen" }}
        />

        {/* Dark power cable leaving bottom edge from bottom-left gap */}
        <g>
          <path
            d="M 284 818 C 284 880, 260 936, 274 1006"
            fill="none"
            stroke="#050408"
            strokeWidth="12"
            strokeOpacity="0.65"
            strokeLinecap="round"
          />
          <path
            d="M 280 812 C 280 874, 256 930, 270 1006"
            fill="none"
            stroke="#0E0C15"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M 278 812 C 278 874, 254 930, 268 1006"
            fill="none"
            stroke="#342E44"
            strokeWidth="1.5"
            strokeOpacity="0.5"
            strokeLinecap="round"
          />
        </g>

        {/* Cyan glass tube frame: shadow + unlit glass + lit glow + hot core */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {/* Wall shadow behind cyan tube */}
          <g transform="translate(6 10)" opacity="0.65">
            <path d={TUBE_PATH_A} stroke="#050408" strokeWidth="15" />
            <path d={TUBE_PATH_B} stroke="#050408" strokeWidth="15" />
          </g>

          {/* Unlit cyan glass tube (always physically present) */}
          <path d={TUBE_PATH_A} stroke="#14444B" strokeWidth="14" />
          <path d={TUBE_PATH_B} stroke="#14444B" strokeWidth="14" />

          {/* Lit cyan tube + glow */}
          <g opacity={frameLit}>
            <g filter={`url(#${cyanGlow})`}>
              <path d={TUBE_PATH_A} stroke="#35E0E8" strokeWidth="10" />
              <path d={TUBE_PATH_B} stroke="#35E0E8" strokeWidth="10" />
            </g>
            <path d={TUBE_PATH_A} stroke="#E4FEFF" strokeWidth="3.5" />
            <path d={TUBE_PATH_B} stroke="#E4FEFF" strokeWidth="3.5" />
          </g>
        </g>

        {/* Silicone electrode boots at both 40-unit tube gaps */}
        {ELECTRODE_BOOTS.map((e, i) => (
          <g key={i} transform={`translate(${e.x} ${e.y})`}>
            <rect
              x={e.dir > 0 ? -4 : -14}
              y="-9"
              width="18"
              height="18"
              rx="4"
              fill="#12101A"
              stroke="#2E293D"
              strokeWidth="1.5"
            />
          </g>
        ))}

        {/* Six small metal mounting clips bolted to the brick */}
        {MOUNTING_CLIPS.map((clip, i) => (
          <g key={i} transform={`translate(${clip.x} ${clip.y})`}>
            {clip.vertical ? (
              <>
                <rect x="-11" y="-8" width="22" height="16" rx="3" fill="#07060A" fillOpacity="0.7" transform="translate(2 3)" />
                <rect x="-11" y="-7" width="22" height="14" rx="2.5" fill={`url(#${clipGrad})`} stroke="#14111C" strokeWidth="1.2" />
                <circle cx="-7" cy="0" r="2" fill="#181522" />
                <circle cx="7" cy="0" r="2" fill="#181522" />
              </>
            ) : (
              <>
                <rect x="-8" y="-11" width="16" height="22" rx="3" fill="#07060A" fillOpacity="0.7" transform="translate(2 3)" />
                <rect x="-7" y="-11" width="14" height="22" rx="2.5" fill={`url(#${clipGrad})`} stroke="#14111C" strokeWidth="1.2" />
                <circle cx="0" cy="-7" r="2" fill="#181522" />
                <circle cx="0" cy="7" r="2" fill="#181522" />
              </>
            )}
          </g>
        ))}

        {/* Tube text: NOT filled letters — stacked outline strokes */}
        {(() => {
          const tubeScale = Math.max(0.42, Math.min(1, text.fontSize / 160));
          return (
            <g strokeLinejoin="round" strokeLinecap="round">
              {/* Wall shadow behind glass lettering */}
              <StageSvgText
                fitted={text}
                dx={6}
                dy={10}
                fill="none"
                stroke="#050408"
                strokeWidth={15 * tubeScale}
                strokeOpacity={0.68}
              />

              {/* Unlit glass outline: 14 wide #5A2038 */}
              <StageSvgText
                fitted={text}
                fill="none"
                stroke="#5A2038"
                strokeWidth={14 * tubeScale}
              />

              {/* Lit glows & plasma core */}
              <g opacity={textLit}>
                {/* Blur 90 at .35 */}
                <g filter={`url(#${pinkGlow90})`} opacity={0.35}>
                  <StageSvgText fitted={text} fill="none" stroke="#FF3D8B" strokeWidth={12 * tubeScale} />
                </g>
                {/* Blur 28 at .6 */}
                <g filter={`url(#${pinkGlow28})`} opacity={0.6}>
                  <StageSvgText fitted={text} fill="none" stroke="#FF3D8B" strokeWidth={11 * tubeScale} />
                </g>
                {/* Blur 8 at .9 */}
                <g filter={`url(#${pinkGlow8})`} opacity={0.9}>
                  <StageSvgText fitted={text} fill="none" stroke="#FF3D8B" strokeWidth={10 * tubeScale} />
                </g>
                {/* Lit color stroke: 10 wide #FF3D8B */}
                <StageSvgText fitted={text} fill="none" stroke="#FF3D8B" strokeWidth={10 * tubeScale} />
                {/* Hot core: 3.5 wide #FFE3EF */}
                <StageSvgText fitted={text} fill="none" stroke="#FFE3EF" strokeWidth={3.5 * tubeScale} />
              </g>
            </g>
          );
        })()}
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    drawNeonCanvasForeground(ctx, text);
  },
};
