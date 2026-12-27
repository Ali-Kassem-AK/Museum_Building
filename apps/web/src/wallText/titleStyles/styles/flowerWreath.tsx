import { clamp01, easeEnter, easeWrite, springSettle } from "../easing.js";
import { createStyleRng, randPick, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { ParticleController, TitleStyleDefinition } from "../types.js";

const CX = 800;
const CY = 500;
const RX = 620;
const RY = 370;

function wreathPoint(theta: number, rOff = 0): [number, number] {
  const wobble = Math.sin(theta * 3 + 0.5) * 9 + Math.cos(theta * 5 - 0.8) * 5;
  return [
    CX + Math.cos(theta) * (RX + wobble + rOff),
    CY + Math.sin(theta) * (RY + wobble * 0.72 + rOff * 0.78),
  ];
}

function buildStemPath(phaseShift: number, radialOffset: number): string {
  const steps = 72;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const wave = Math.sin(theta * 7 + phaseShift) * 11 + Math.cos(theta * 4 - phaseShift) * 6;
    pts.push(wreathPoint(theta, radialOffset + wave));
  }
  const cmds = [`M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const mx = ((prev[0] + cur[0]) * 0.5).toFixed(1);
    const my = ((prev[1] + cur[1]) * 0.5).toFixed(1);
    cmds.push(`Q ${prev[0].toFixed(1)} ${prev[1].toFixed(1)}, ${mx} ${my}`);
  }
  cmds.push("Z");
  return cmds.join(" ");
}

const STEM_PATH_1 = buildStemPath(0.2, -5);
const STEM_PATH_2 = buildStemPath(2.6, 6);

// 3 botanical leaf shapes (origin at base (0,0), pointing +X so unfurl & sway pivot cleanly from base!)
function leafShapePath(shape: 0 | 1 | 2, len: number): { body: string; midrib: string } {
  if (shape === 0) {
    // Pointed olive / willow leaf
    const w = len * 0.34;
    return {
      body: `M 0 0 C ${(len * 0.25).toFixed(1)} ${(-w).toFixed(1)}, ${(len * 0.74).toFixed(1)} ${(-w * 0.78).toFixed(1)}, ${len.toFixed(1)} 0 C ${(len * 0.74).toFixed(1)} ${(w * 0.78).toFixed(1)}, ${(len * 0.25).toFixed(1)} ${w.toFixed(1)}, 0 0 Z`,
      midrib: `M 2 0 Q ${(len * 0.5).toFixed(1)} ${(-w * 0.08).toFixed(1)}, ${(len * 0.9).toFixed(1)} 0`,
    };
  }
  if (shape === 1) {
    // Broad ovate rose / eucalyptus leaf
    const w = len * 0.52;
    return {
      body: `M 0 0 C ${(len * 0.16).toFixed(1)} ${(-w * 0.92).toFixed(1)}, ${(len * 0.68).toFixed(1)} ${(-w).toFixed(1)}, ${len.toFixed(1)} 0 C ${(len * 0.68).toFixed(1)} ${w.toFixed(1)}, ${(len * 0.16).toFixed(1)} ${(w * 0.92).toFixed(1)}, 0 0 Z`,
      midrib: `M 2 0 Q ${(len * 0.48).toFixed(1)} ${(w * 0.06).toFixed(1)}, ${(len * 0.88).toFixed(1)} 0`,
    };
  }
  // Slender curving botanical blade
  const w = len * 0.24;
  return {
    body: `M 0 0 C ${(len * 0.3).toFixed(1)} ${(-w * 1.15).toFixed(1)}, ${(len * 0.72).toFixed(1)} ${(-w * 0.9).toFixed(1)}, ${len.toFixed(1)} ${(-w * 0.35).toFixed(1)} C ${(len * 0.72).toFixed(1)} ${(w * 0.75).toFixed(1)}, ${(len * 0.28).toFixed(1)} ${(w * 0.85).toFixed(1)}, 0 0 Z`,
    midrib: `M 2 0 Q ${(len * 0.52).toFixed(1)} ${(-w * 0.25).toFixed(1)}, ${(len * 0.92).toFixed(1)} ${(-w * 0.3).toFixed(1)}`,
  };
}

interface LeafSpec {
  x: number;
  y: number;
  angleDeg: number;
  len: number;
  shape: 0 | 1 | 2;
  fill: string;
  midribColor: string;
  phase: number;
  order: number;
  body: string;
  midrib: string;
}

// Generate 96 leaves (>= 90), denser at lower-left (~2.1..2.9 rad) & upper-right (~-1.0..-0.2 rad), never mirrored
const LEAVES: readonly LeafSpec[] = (() => {
  const rng = createStyleRng("flower-wreath", "leaves-96");
  const colors = ["#3F5E3C", "#6F8F5E", "#9CB08A"] as const;
  const midribs = ["#2D452B", "#4F6B45", "#6E875E"] as const;
  const list: LeafSpec[] = [];

  for (let i = 0; i < 96; i += 1) {
    // Base distribution around circle + extra density clusters at lower-left & upper-right
    let theta: number;
    if (i < 66) {
      theta = (i / 66) * Math.PI * 2 + randRange(rng, -0.06, 0.06);
    } else if (i < 82) {
      // Lower-left lush cluster (approx 115°..190° in screen coords where +Y is down -> 2.0..3.3 rad)
      theta = randRange(rng, 2.05, 3.28);
    } else {
      // Upper-right lush cluster (-65°..10° -> -1.15..0.18 rad)
      theta = randRange(rng, -1.18, 0.16);
    }

    const rOff = randRange(rng, -24, 24);
    const [x, y] = wreathPoint(theta, rOff);
    // Tangent along ellipse
    const tx = -RX * Math.sin(theta);
    const ty = RY * Math.cos(theta);
    const tangentDeg = (Math.atan2(ty, tx) * 180) / Math.PI;
    const splay = (i % 2 === 0 ? 1 : -1) * randRange(rng, 18, 64);
    const angleDeg = tangentDeg + splay;
    const len = randRange(rng, 38, 76);
    const shape = (i % 3) as 0 | 1 | 2;
    const colIdx = Math.floor(rng() * 3) as 0 | 1 | 2;
    const paths = leafShapePath(shape, len);

    list.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      angleDeg: Number(angleDeg.toFixed(1)),
      len: Number(len.toFixed(1)),
      shape,
      fill: colors[colIdx]!,
      midribColor: midribs[colIdx]!,
      phase: randRange(rng, 0, Math.PI * 2),
      order: i,
      body: paths.body,
      midrib: paths.midrib,
    });
  }
  return list;
})();

type FlowerSpecies = "rose" | "anemone" | "forgetMeNot";

interface FlowerSpec {
  species: FlowerSpecies;
  x: number;
  y: number;
  scale: number;
  rot: number;
  delayMs: number;
}

// Exactly 11 flowers in 3 species — denser at lower-left and upper-right, never mirrored
const FLOWERS: readonly FlowerSpec[] = (() => {
  const rng = createStyleRng("flower-wreath", "flowers-11");
  const placements: { species: FlowerSpecies; theta: number; rOff: number; scale: number }[] = [
    // Lower-left rich cluster (4 flowers)
    { species: "rose", theta: 2.48, rOff: 8, scale: 1.18 },
    { species: "anemone", theta: 2.16, rOff: -12, scale: 1.04 },
    { species: "forgetMeNot", theta: 2.86, rOff: 18, scale: 0.96 },
    { species: "rose", theta: 3.12, rOff: -8, scale: 0.9 },
    // Upper-right rich cluster (4 flowers)
    { species: "rose", theta: -0.62, rOff: 10, scale: 1.14 },
    { species: "anemone", theta: -0.22, rOff: -10, scale: 0.98 },
    { species: "forgetMeNot", theta: -0.98, rOff: 16, scale: 0.94 },
    { species: "forgetMeNot", theta: 0.14, rOff: 14, scale: 0.88 },
    // Sparse delicate accents along upper-left & lower-right (3 flowers, asymmetric!)
    { species: "anemone", theta: -2.28, rOff: 6, scale: 0.92 },
    { species: "rose", theta: 0.88, rOff: -6, scale: 0.96 },
    { species: "forgetMeNot", theta: 1.48, rOff: 12, scale: 0.86 },
  ];
  return placements.map((p, idx) => {
    const [x, y] = wreathPoint(p.theta, p.rOff);
    return {
      species: p.species,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      scale: Number((p.scale * randRange(rng, 0.95, 1.06)).toFixed(3)),
      rot: Number(randRange(rng, 0, 360).toFixed(1)),
      delayMs: 750 + idx * 95,
    };
  });
})();

// Buds & #C89B3C seed dots
interface BudSpec {
  x: number;
  y: number;
  rot: number;
  color: string;
}

const BUDS: readonly BudSpec[] = (() => {
  const rng = createStyleRng("flower-wreath", "buds");
  const thetas = [-1.52, -0.42, 0.52, 1.82, 2.32, 2.74, -2.72, -1.94];
  const cols = ["#E68A93", "#F6C4C2", "#C4546A", "#6C86C4"];
  return thetas.map((th, i) => {
    const [x, y] = wreathPoint(th, randRange(rng, -20, 22));
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      rot: Number((((th * 180) / Math.PI) + 90 + randRange(rng, -28, 28)).toFixed(1)),
      color: cols[i % cols.length]!,
    };
  });
})();

const SEED_DOTS: readonly { x: number; y: number; r: number }[] = (() => {
  const rng = createStyleRng("flower-wreath", "seeds");
  const dots: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 42; i += 1) {
    const th = i < 24 ? randRange(rng, 0, Math.PI * 2) : i < 33 ? randRange(rng, 2.0, 3.2) : randRange(rng, -1.1, 0.15);
    const [x, y] = wreathPoint(th, randRange(rng, -34, 34));
    dots.push({
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      r: Number(randRange(rng, 2.6, 5.2).toFixed(2)),
    });
  }
  return dots;
})();

function buildBotanicalBgStaticSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <radialGradient id="fw_bg" cx="50%" cy="50%" r="58%">
      <stop offset="0%" stop-color="#FBF8EE" />
      <stop offset="58%" stop-color="#F5F5EA" />
      <stop offset="100%" stop-color="#EFF1E6" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#fw_bg)" />
</svg>`;
}

function renderFlowerSvg(f: FlowerSpec, elapsedMs: number, isStill: boolean, idx: number) {
  const petalOpen = (petalIdx: number) => {
    if (isStill) return 1;
    const tSec = (elapsedMs - f.delayMs - petalIdx * 45) / 1000;
    return tSec <= 0 ? 0 : Math.max(0, springSettle(tSec, 120, 14));
  };

  if (f.species === "rose") {
    // Garden rose: layered curved petals (#F6C4C2 outer, #E68A93 mid, #C4546A inner)
    const outerAngles = [0, 72, 144, 216, 288];
    const midAngles = [36, 108, 180, 252, 324];
    const innerAngles = [18, 138, 258];
    return (
      <g key={idx} transform={`translate(${f.x} ${f.y}) rotate(${f.rot}) scale(${f.scale})`}>
        {outerAngles.map((a, pi) => {
          const s = petalOpen(pi);
          if (s <= 0.01) return null;
          return (
            <path
              key={`o${pi}`}
              d="M 0 -4 C -18 -14, -26 -38, 0 -42 C 26 -38, 18 -14, 0 -4 Z"
              fill="#F6C4C2"
              stroke="#E19EA4"
              strokeWidth="1.1"
              transform={`rotate(${a}) scale(${s.toFixed(3)})`}
            />
          );
        })}
        {midAngles.map((a, pi) => {
          const s = petalOpen(pi + 3);
          if (s <= 0.01) return null;
          return (
            <path
              key={`m${pi}`}
              d="M 0 -2 C -15 -10, -20 -28, 0 -31 C 20 -28, 15 -10, 0 -2 Z"
              fill="#E68A93"
              stroke="#C96876"
              strokeWidth="1.1"
              transform={`rotate(${a}) scale(${s.toFixed(3)})`}
            />
          );
        })}
        {innerAngles.map((a, pi) => {
          const s = petalOpen(pi + 6);
          if (s <= 0.01) return null;
          return (
            <path
              key={`i${pi}`}
              d="M 0 0 C -11 -6, -13 -19, 2 -20 C 14 -18, 10 -6, 0 0 Z"
              fill="#C4546A"
              stroke="#9D394E"
              strokeWidth="1"
              transform={`rotate(${a}) scale(${s.toFixed(3)})`}
            />
          );
        })}
        {petalOpen(8) > 0.05 && (
          <circle cx="0" cy="0" r={5.5 * petalOpen(8)} fill="#9E3A50" />
        )}
      </g>
    );
  }

  if (f.species === "anemone") {
    // Anemone: 7 overlapping creamy #FDF9F2 petals, velvety dark #2E2A3A center
    const angles = [0, 52, 104, 155, 207, 258, 310];
    const centerS = petalOpen(6);
    return (
      <g key={idx} transform={`translate(${f.x} ${f.y}) rotate(${f.rot}) scale(${f.scale})`}>
        {angles.map((a, pi) => {
          const s = petalOpen(pi);
          if (s <= 0.01) return null;
          return (
            <g key={pi} transform={`rotate(${a}) scale(${s.toFixed(3)})`}>
              <path
                d="M 0 -6 C -15 -12, -19 -36, 0 -41 C 19 -36, 15 -12, 0 -6 Z"
                fill="#FDF9F2"
                stroke="#DCD4C4"
                strokeWidth="1.2"
              />
              <line x1="0" y1="-10" x2="0" y2="-32" stroke="#E5DDCE" strokeWidth="1" />
            </g>
          );
        })}
        {centerS > 0.02 && (
          <g transform={`scale(${centerS.toFixed(3)})`}>
            <circle cx="0" cy="0" r="12.5" fill="#2E2A3A" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <circle
                key={a}
                cx={(Math.cos((a * Math.PI) / 180) * 14.5).toFixed(1)}
                cy={(Math.sin((a * Math.PI) / 180) * 14.5).toFixed(1)}
                r="2.2"
                fill="#2E2A3A"
              />
            ))}
            <circle cx="-3" cy="-3" r="3.2" fill="#4B455C" fillOpacity="0.65" />
          </g>
        )}
      </g>
    );
  }

  // Small blue forget-me-nots (#6C86C4) with golden ring center (main + tiny budded companion)
  const fAngles = [0, 72, 144, 216, 288];
  const centerS = petalOpen(4);
  return (
    <g key={idx} transform={`translate(${f.x} ${f.y}) rotate(${f.rot}) scale(${f.scale})`}>
      {fAngles.map((a, pi) => {
        const s = petalOpen(pi);
        if (s <= 0.01) return null;
        return (
          <path
            key={pi}
            d="M 0 -3 C -9 -8, -12 -22, 0 -24 C 12 -22, 9 -8, 0 -3 Z"
            fill="#6C86C4"
            stroke="#526BA8"
            strokeWidth="0.9"
            transform={`rotate(${a}) scale(${s.toFixed(3)})`}
          />
        );
      })}
      {centerS > 0.02 && (
        <g transform={`scale(${centerS.toFixed(3)})`}>
          <circle cx="0" cy="0" r="6" fill="#F8E28B" />
          <circle cx="0" cy="0" r="2.8" fill="#C89B3C" />
        </g>
      )}
    </g>
  );
}

// Idle falling petal every 6 seconds (Canvas 2D)
function createFallingPetalController(): ParticleController {
  const rng = createStyleRng("flower-wreath", "falling-petals");
  const petalColors = ["#F6C4C2", "#E68A93", "#FDF9F2", "#6C86C4"];

  return {
    renderStill() {
      // Clean still botanical illustration without mid-air frozen petal
    },
    renderFrame(ctx, _w, _h, elapsedMs) {
      if (elapsedMs < 2400) return;
      const cycleIndex = Math.floor((elapsedMs - 2400) / 6000);
      const localSec = ((elapsedMs - 2400) % 6000) / 1000;
      if (localSec > 4.2) return;

      const p = localSec / 4.2;
      const startX = 460 + ((cycleIndex * 237) % 680);
      const startY = 175 + ((cycleIndex * 91) % 90);
      const x = startX + Math.sin(localSec * 2.1 + cycleIndex) * 48 + localSec * 14;
      const y = startY + localSec * 110 + localSec * localSec * 14;
      const rot = localSec * 1.4 + Math.sin(localSec * 2.6) * 0.5;
      const alpha = p < 0.15 ? p / 0.15 : p > 0.72 ? (1 - p) / 0.28 : 1;
      const col = petalColors[cycleIndex % petalColors.length] ?? randPick(rng, petalColors);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = Math.max(0, Math.min(0.88, alpha * 0.88));
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

export const flowerWreathStyle: TitleStyleDefinition = {
  id: "flower-wreath",
  grainOpacity: 0.07,
  introDurationMs: 2550,
  fallbackBg: "#EFF1E6",

  buildStaticBackdropSvg: buildBotanicalBgStaticSvg,
  createParticles: () => createFallingPetalController(),

  renderSvgLayer({ text, elapsedMs, isStill }) {
    // Intro: stems grow (1200ms) -> leaves unfurl with 20ms stagger -> flowers open petal by petal (settle) -> text fades in with 12-unit rise
    const stemP = isStill ? 1 : easeWrite(clamp01(elapsedMs / 1200));
    const stemLen = 3350;
    const textP = isStill ? 1 : easeEnter(clamp01((elapsedMs - 1750) / 700));
    const textRiseY = 12 * (1 - textP);

    const idleSec = isStill ? 0 : elapsedMs / 1000;

    return (
      <>
        {/* Two intertwined uneven botanical stems #4F6B45 */}
        <g fill="none" strokeLinecap="round">
          <path
            d={STEM_PATH_1}
            stroke="#4F6B45"
            strokeWidth="7"
            strokeDasharray={stemLen}
            strokeDashoffset={stemLen * (1 - stemP)}
          />
          <path
            d={STEM_PATH_2}
            stroke="#3E5836"
            strokeWidth="5"
            strokeOpacity="0.88"
            strokeDasharray={stemLen}
            strokeDashoffset={stemLen * (1 - clamp01((stemP - 0.08) / 0.92))}
          />
        </g>

        {/* 96 leaves in 3 shapes (#3F5E3C, #6F8F5E, #9CB08A) with midribs; unfurl from base with 20ms stagger & sway ±1.2° */}
        <g>
          {LEAVES.map((leaf) => {
            const startMs = 180 + (leaf.order % 48) * 20;
            const unfurl = isStill ? 1 : easeEnter(clamp01((elapsedMs - startMs) / 420));
            if (unfurl <= 0.01) return null;
            const sway = isStill ? 0 : Math.sin(idleSec * 1.15 + leaf.phase) * 1.2;
            return (
              <g
                key={leaf.order}
                transform={`translate(${leaf.x} ${leaf.y}) rotate(${(leaf.angleDeg + sway).toFixed(2)}) scale(${unfurl.toFixed(3)})`}
              >
                <path d={leaf.body} fill={leaf.fill} />
                <path d={leaf.midrib} fill="none" stroke={leaf.midribColor} strokeWidth="1.35" strokeOpacity="0.72" />
              </g>
            );
          })}
        </g>

        {/* Buds & #C89B3C seed dots */}
        <g opacity={isStill ? 1 : clamp01((elapsedMs - 900) / 600)}>
          {BUDS.map((b, i) => (
            <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.rot})`}>
              <path d="M 0 0 C -7 -8, -6 -20, 0 -24 C 6 -20, 7 -8, 0 0 Z" fill={b.color} />
              <path d="M -6 -2 Q 0 -10, 6 -2 L 0 4 Z" fill="#4F6B45" />
            </g>
          ))}
          {SEED_DOTS.map((sd, i) => (
            <circle key={i} cx={sd.x} cy={sd.y} r={sd.r} fill="#C89B3C" />
          ))}
        </g>

        {/* 11 flowers in 3 species opening petal by petal (settle) */}
        <g>{FLOWERS.map((f, idx) => renderFlowerSvg(f, elapsedMs, isStill, idx))}</g>

        {/* Text: #3A2A33, flat, no effects; fades in with 12-unit rise */}
        <g opacity={textP} transform={`translate(0 ${textRiseY.toFixed(2)})`}>
          <StageSvgText fitted={text} fill="#3A2A33" />
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    ctx.save();
    // Stems
    if (typeof Path2D !== "undefined") {
      ctx.strokeStyle = "#4F6B45";
      ctx.lineWidth = 7;
      ctx.stroke(new Path2D(STEM_PATH_1));
      ctx.strokeStyle = "#3E5836";
      ctx.lineWidth = 5;
      ctx.stroke(new Path2D(STEM_PATH_2));

      // Leaves with midribs
      for (const leaf of LEAVES) {
        ctx.save();
        ctx.translate(leaf.x, leaf.y);
        ctx.rotate((leaf.angleDeg * Math.PI) / 180);
        ctx.fillStyle = leaf.fill;
        ctx.fill(new Path2D(leaf.body));
        ctx.strokeStyle = leaf.midribColor;
        ctx.lineWidth = 1.3;
        ctx.stroke(new Path2D(leaf.midrib));
        ctx.restore();
      }
    }

    // Seed dots
    ctx.fillStyle = "#C89B3C";
    for (const sd of SEED_DOTS) {
      ctx.beginPath();
      ctx.arc(sd.x, sd.y, sd.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 11 Flowers
    for (const f of FLOWERS) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate((f.rot * Math.PI) / 180);
      if (typeof ctx.scale === "function") ctx.scale(f.scale, f.scale);
      if (f.species === "rose") {
        for (const [r, col] of [[34, "#F6C4C2"], [24, "#E68A93"], [14, "#C4546A"]] as const) {
          ctx.fillStyle = col;
          for (let i = 0; i < 5; i += 1) {
            const a = (i * Math.PI * 2) / 5 + r * 0.1;
            ctx.beginPath();
            ctx.ellipse(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.55, r * 0.42, a, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (f.species === "anemone") {
        ctx.fillStyle = "#FDF9F2";
        for (let i = 0; i < 7; i += 1) {
          const a = (i * Math.PI * 2) / 7;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 22, Math.sin(a) * 22, 16, 11, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#2E2A3A";
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = "#6C86C4";
        for (let i = 0; i < 5; i += 1) {
          const a = (i * Math.PI * 2) / 5;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 13, Math.sin(a) * 13, 9.5, 7, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "#F8E28B";
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Text: #3A2A33, flat, no effects
    applyCanvasTextFont(ctx, text);
    ctx.fillStyle = "#3A2A33";
    for (let i = 0; i < text.lines.length; i += 1) {
      ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
    }
    ctx.restore();
  },
};
