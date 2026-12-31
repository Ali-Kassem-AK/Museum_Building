import { clamp01, easeEnter } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

// Quadratic catenary helpers for the 2 wires at different heights
interface WireDef {
  id: number;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  pivotX: number;
  pivotY: number;
  bulbCount: number;
}

const WIRES: readonly WireDef[] = [
  { id: 0, x0: -20, y0: 96, cx: 760, cy: 292, x1: 1620, y1: 122, pivotX: 800, pivotY: 108, bulbCount: 8 },
  { id: 1, x0: -20, y0: 210, cx: 880, cy: 368, x1: 1620, y1: 164, pivotX: 800, pivotY: 186, bulbCount: 7 },
];

function evalQuad(w: WireDef, t: number): [number, number] {
  const mt = 1 - t;
  const x = mt * mt * w.x0 + 2 * mt * t * w.cx + t * t * w.x1;
  const y = mt * mt * w.y0 + 2 * mt * t * w.cy + t * t * w.y1;
  return [x, y];
}

interface BulbSpec {
  index: number;
  wireId: number;
  x: number;
  y: number;
  baseAngle: number;
  scale: number;
  phase: number;
  lagRad: number;
  igniteMs: number;
}

// Exactly 15 pear-shaped bulbs (8 on upper wire, 7 on lower wire)
const BULBS: readonly BulbSpec[] = (() => {
  const rng = createStyleRng("string-lights", "bulbs-15");
  const list: BulbSpec[] = [];
  let idx = 0;
  for (const w of WIRES) {
    for (let i = 0; i < w.bulbCount; i += 1) {
      const t = (i + 0.65) / (w.bulbCount + 0.3) + randRange(rng, -0.015, 0.015);
      const [x, y] = evalQuad(w, clamp01(t));
      list.push({
        index: idx,
        wireId: w.id,
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        baseAngle: Number(randRange(rng, -4.8, 4.8).toFixed(2)),
        scale: Number((w.id === 0 ? randRange(rng, 0.96, 1.06) : randRange(rng, 0.88, 0.98)).toFixed(3)),
        phase: randRange(rng, 0, Math.PI * 2),
        lagRad: randRange(rng, 0.2, 0.75),
        igniteMs: idx * 80,
      });
      idx += 1;
    }
  }
  return list;
})();

function buildGardenDuskStaticSvg(): string {
  const rng = createStyleRng("string-lights", "garden-dusk");

  // 35 blurred bokeh circles (radius 10-60, #FFC978, .06-.2)
  const bokeh: string[] = [];
  for (let i = 0; i < 35; i += 1) {
    const cx = randRange(rng, 60, 1540);
    const cy = randRange(rng, 140, 880);
    const r = randRange(rng, 10, 60);
    const op = randRange(rng, 0.06, 0.2);
    bokeh.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#FFC978" fill-opacity="${op.toFixed(3)}" />`,
    );
  }

  // Two depth layers of dark leafy garden foliage silhouettes (real leaves & boughs, never circular bubbles!)
  const makeLeafSprig = (x: number, y: number, angleDeg: number, scale: number) =>
    `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${angleDeg.toFixed(1)}) scale(${scale.toFixed(2)})">` +
    `<path d="M 0 0 Q -14 -24, 0 -52 Q 14 -24, 0 0 Z" />` +
    `<path d="M 0 -10 Q -28 -18, -38 -42 Q -12 -32, 0 -10 Z" />` +
    `<path d="M 0 -10 Q 28 -18, 38 -42 Q 12 -32, 0 -10 Z" />` +
    `<path d="M 0 -24 Q -24 -36, -30 -58 Q -8 -44, 0 -24 Z" />` +
    `<path d="M 0 -24 Q 24 -36, 30 -58 Q 8 -44, 0 -24 Z" />` +
    `</g>`;

  const rearLeaves: string[] = [];
  // Undulating rear garden treeline silhouette
  const rearPts: string[] = ["M -20 1010", "L -20 710"];
  for (let i = 0; i <= 36; i += 1) {
    const x = (i / 36) * 1640 - 20;
    const edge = Math.abs((x - 800) / 800);
    const y = 890 - edge * edge * 240 - Math.sin(i * 1.7) * 28 - randRange(rng, 0, 38);
    rearPts.push(`L ${x.toFixed(0)} ${y.toFixed(0)}`);
    if (i % 2 === 0) {
      rearLeaves.push(makeLeafSprig(x, y + 18, randRange(rng, -42, 42), randRange(rng, 0.9, 1.65)));
    }
  }
  rearPts.push("L 1620 1010 Z");
  rearLeaves.unshift(`<path d="${rearPts.join(" ")}" />`);
  // Upper-corner overhanging rear garden boughs
  rearLeaves.push(
    makeLeafSprig(36, 76, 128, 2.3),
    makeLeafSprig(125, 38, 146, 1.8),
    makeLeafSprig(1564, 78, -128, 2.3),
    makeLeafSprig(1475, 40, -146, 1.8),
  );

  const frontLeaves: string[] = [];
  const frontPts: string[] = ["M -20 1010", "L -20 760"];
  for (let i = 0; i <= 40; i += 1) {
    const x = (i / 40) * 1640 - 20;
    const edge = Math.abs((x - 800) / 800);
    const y = 948 - edge * edge * 215 - Math.cos(i * 1.9) * 20 - randRange(rng, 0, 26);
    frontPts.push(`L ${x.toFixed(0)} ${y.toFixed(0)}`);
    if (i % 2 === 1) {
      frontLeaves.push(makeLeafSprig(x, y + 14, randRange(rng, -52, 52), randRange(rng, 0.85, 1.45)));
    }
  }
  frontPts.push("L 1620 1010 Z");
  frontLeaves.unshift(`<path d="${frontPts.join(" ")}" />`);
  // Crisp foreground corner branches reaching into the dusk frame
  frontLeaves.push(
    makeLeafSprig(42, 740, 32, 2.2),
    makeLeafSprig(145, 845, 22, 1.8),
    makeLeafSprig(1558, 735, -34, 2.2),
    makeLeafSprig(1455, 848, -24, 1.8),
    makeLeafSprig(16, 120, 118, 1.9),
    makeLeafSprig(1584, 125, -118, 1.9),
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <linearGradient id="sl_sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#101B33" />
      <stop offset="56%" stop-color="#2B3454" />
      <stop offset="100%" stop-color="#6A4A55" />
    </linearGradient>
    <filter id="sl_bokehBlur" x="-15%" y="-15%" width="130%" height="130%">
      <feGaussianBlur stdDeviation="8" />
    </filter>
    <filter id="sl_rearBlur" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="3" />
    </filter>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#sl_sky)" />
  <g filter="url(#sl_bokehBlur)">${bokeh.join("")}</g>
  <g fill="#181F34" fill-opacity="0.78" filter="url(#sl_rearBlur)">${rearLeaves.join("")}</g>
  <g fill="#0A0F1C">${frontLeaves.join("")}</g>
</svg>`;
}

// Bulb ignition curve: overshoots to 1.15 then settles to 1.0
function sampleBulbIgnition(elapsedMs: number, igniteMs: number): number {
  const local = elapsedMs - igniteMs;
  if (local <= 0) return 0;
  if (local < 180) {
    return 1.15 * easeEnter(local / 180);
  }
  if (local < 440) {
    const p = (local - 180) / 260;
    return 1.15 - 0.15 * easeEnter(p);
  }
  return 1;
}

// Pear-shaped Edison bulb path centered at (0, 0) socket neck -> hangs down to y=46
const PEAR_GLASS_PATH =
  "M -6.5 12 C -8 19, -15.5 25, -15 35 C -14.5 45.5, -7.5 52, 0 52 C 7.5 52, 14.5 45.5, 15 35 C 15.5 25, 8 19, 6.5 12 Z";

export const stringLightsStyle: TitleStyleDefinition = {
  id: "string-lights",
  grainOpacity: 0.05,
  introDurationMs: 1650,
  fallbackBg: "#101B33",

  buildStaticBackdropSvg: buildGardenDuskStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    const idleSec = isStill ? 0 : elapsedMs / 1000;
    // Wires swing ±0.8° over 5s
    const wireSwing0 = isStill ? 0 : Math.sin((idleSec / 5) * Math.PI * 2) * 0.8;
    const wireSwing1 = isStill ? 0 : Math.sin((idleSec / 5) * Math.PI * 2 + 0.7) * 0.8;

    // Average lit fraction across all 15 bulbs drives text warm brightness
    let litSum = 0;
    const bulbStates = BULBS.map((b) => {
      const ignite = isStill ? 1 : sampleBulbIgnition(elapsedMs, b.igniteMs);
      const shimmer = isStill ? 1 : 1 + Math.sin(idleSec * 2.2 + b.phase) * 0.04;
      const intensity = ignite * shimmer;
      litSum += Math.min(1, ignite);
      return { bulb: b, intensity };
    });
    const avgLit = litSum / BULBS.length;
    const textBrightness = isStill ? 1 : 0.34 + 0.66 * avgLit;

    const glow12 = `${uid}_g12`;
    const glow40 = `${uid}_g40`;
    const glow100 = `${uid}_g100`;
    const capGrad = `${uid}_cap`;
    const glassGrad = `${uid}_glass`;
    const textShadowId = `${uid}_tsh`;

    return (
      <>
        <defs>
          {/* Glow #FFB84D in blurs of 12, 40 and 100 (unclipped userSpaceOnUse bounds) */}
          <filter id={glow12} x="-90" y="-60" width="180" height="190" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <filter id={glow40} x="-150" y="-120" width="300" height="310" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="20" />
          </filter>
          <filter id={glow100} x="-220" y="-190" width="440" height="450" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="50" />
          </filter>

          <linearGradient id={capGrad} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3F3A35" />
            <stop offset="42%" stopColor="#857C70" />
            <stop offset="100%" stopColor="#2E2A26" />
          </linearGradient>

          <radialGradient id={glassGrad} cx="36%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#FFFDF2" stopOpacity="0.95" />
            <stop offset="48%" stopColor="#FFE09C" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#F5A63B" stopOpacity="0.62" />
          </radialGradient>

          {/* Soft warm text shadow (25% padded) */}
          <filter id={textShadowId} x="-25%" y="-25%" width="150%" height="150%">
            <feDropShadow dx="0" dy="8" stdDeviation="12" floodColor="#1E130B" floodOpacity="0.62" />
            <feDropShadow dx="0" dy="0" stdDeviation="16" floodColor="#FFB84D" floodOpacity="0.34" />
          </filter>
        </defs>

        {/* Two sagging catenary wires with hanging pear bulbs */}
        {WIRES.map((w) => {
          const swingDeg = w.id === 0 ? wireSwing0 : wireSwing1;
          const wirePath = `M ${w.x0} ${w.y0} Q ${w.cx} ${w.cy}, ${w.x1} ${w.y1}`;
          const wireBulbs = bulbStates.filter((s) => s.bulb.wireId === w.id);

          return (
            <g key={w.id} transform={`rotate(${swingDeg.toFixed(3)} ${w.pivotX} ${w.pivotY})`}>
              {/* Wire: 3 wide #15121A */}
              <path d={wirePath} fill="none" stroke="#15121A" strokeWidth="3" />

              {wireBulbs.map(({ bulb, intensity }) => {
                // Counter-rotate wire swing slightly + per-bulb lag so bulbs hang perpendicular to gravity
                const lagSwing = isStill
                  ? 0
                  : Math.sin((idleSec / 5) * Math.PI * 2 - bulb.lagRad) * 1.1;
                const totalAngle = bulb.baseAngle - swingDeg + lagSwing;
                const glowOp = clamp01(intensity);
                const over = Math.max(0.85, intensity);

                return (
                  <g
                    key={bulb.index}
                    transform={`translate(${bulb.x} ${bulb.y}) rotate(${totalAngle.toFixed(2)}) scale(${bulb.scale})`}
                  >
                    {/* Wide atmospheric glow #FFB84D: blur 100, blur 40, blur 12 */}
                    {glowOp > 0.01 && (
                      <g opacity={Math.min(1, glowOp * over)} style={{ mixBlendMode: "screen" }}>
                        <circle cx="0" cy="34" r="36" fill="#FFB84D" fillOpacity="0.28" filter={`url(#${glow100})`} />
                        <circle cx="0" cy="34" r="24" fill="#FFB84D" fillOpacity="0.52" filter={`url(#${glow40})`} />
                        <circle cx="0" cy="34" r="14" fill="#FFB84D" fillOpacity="0.82" filter={`url(#${glow12})`} />
                      </g>
                    )}

                    {/* Short drop wire + ribbed metal cap */}
                    <line x1="0" y1="0" x2="0" y2="5" stroke="#15121A" strokeWidth="2.4" />
                    <rect x="-6.5" y="4" width="13" height="9" rx="2" fill={`url(#${capGrad})`} stroke="#1D1A18" strokeWidth="1" />
                    <line x1="-6" y1="7" x2="6" y2="7" stroke="#26221F" strokeWidth="1" />
                    <line x1="-6" y1="10" x2="6" y2="10" stroke="#26221F" strokeWidth="1" />

                    {/* Unlit glass body (always visible) */}
                    <path d={PEAR_GLASS_PATH} fill="#2A2632" fillOpacity="0.58" stroke="#6E6670" strokeWidth="1" strokeOpacity="0.55" />

                    {/* Lit warm glass envelope */}
                    {glowOp > 0.01 && (
                      <path
                        d={PEAR_GLASS_PATH}
                        fill={`url(#${glassGrad})`}
                        fillOpacity={Math.min(1, glowOp * 0.96)}
                      />
                    )}

                    {/* Visible glowing filament #FFF4D6 */}
                    <path
                      d="M -3 15 L -2.5 28 C -2.5 34, 2.5 34, 2.5 28 L 3 15 M -4 25 Q 0 31, 4 25"
                      fill="none"
                      stroke="#FFF4D6"
                      strokeWidth={glowOp > 0.05 ? 2.1 : 1}
                      strokeOpacity={glowOp > 0.05 ? Math.min(1, glowOp * over) : 0.25}
                      strokeLinecap="round"
                    />

                    {/* Crisp glass specular highlight on upper-left of pear bulb */}
                    <path
                      d="M -9.5 27 C -10.5 32, -9.5 38, -6.5 42"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="1.9"
                      strokeOpacity={0.34 + 0.34 * glowOp}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Text: #FFF3DC with soft warm shadow; brightness rises as bulbs light */}
        <g opacity={textBrightness} filter={`url(#${textShadowId})`}>
          <StageSvgText fitted={text} fill="#FFF3DC" />
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    ctx.save();
    // Wires
    ctx.strokeStyle = "#15121A";
    ctx.lineWidth = 3;
    for (const w of WIRES) {
      ctx.beginPath();
      ctx.moveTo(w.x0, w.y0);
      ctx.quadraticCurveTo(w.cx, w.cy, w.x1, w.y1);
      ctx.stroke();
    }

    // 15 Pear-shaped glowing bulbs
    for (const b of BULBS) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate((b.baseAngle * Math.PI) / 180);
      if (typeof ctx.scale === "function") ctx.scale(b.scale, b.scale);

      // Soft radial glow #FFB84D
      const glow = ctx.createRadialGradient(0, 34, 4, 0, 34, 92);
      glow.addColorStop(0, "rgba(255, 244, 214, 0.92)");
      glow.addColorStop(0.25, "rgba(255, 184, 77, 0.45)");
      glow.addColorStop(1, "rgba(255, 184, 77, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 34, 92, 0, Math.PI * 2);
      ctx.fill();

      // Cap
      ctx.fillStyle = "#5F584F";
      ctx.fillRect(-6, 4, 12, 9);

      // Pear glass bulb
      if (typeof Path2D !== "undefined") {
        ctx.fillStyle = "#FFE5A3";
        ctx.fill(new Path2D(PEAR_GLASS_PATH));
      } else {
        ctx.fillStyle = "#FFE5A3";
        ctx.beginPath();
        ctx.arc(0, 34, 14, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "#FFF4D6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-2.5, 16);
      ctx.lineTo(0, 32);
      ctx.lineTo(2.5, 16);
      ctx.stroke();
      ctx.restore();
    }

    // Text #FFF3DC with warm shadow
    applyCanvasTextFont(ctx, text);
    ctx.shadowColor = "rgba(255, 184, 77, 0.45)";
    ctx.shadowBlur = 24;
    ctx.fillStyle = "#FFF3DC";
    for (let i = 0; i < text.lines.length; i += 1) {
      ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
    }
    ctx.restore();
  },
};
