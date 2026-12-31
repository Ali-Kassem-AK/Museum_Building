import { clamp01, easeEnter } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { ParticleController, TitleStyleDefinition } from "../types.js";

function buildLimestoneStaticSvg(): string {
  const rng = createStyleRng("carved-stone", "limestone-slab");

  // 120 small pits with 3D top-left dark cavity & bottom-right lit rim
  const pits: string[] = [];
  for (let i = 0; i < 120; i += 1) {
    const x = randRange(rng, 52, STAGE_W - 52);
    const y = randRange(rng, 52, STAGE_H - 52);
    const rx = randRange(rng, 1.4, 5.2);
    const ry = rx * randRange(rng, 0.55, 1.15);
    const rot = randRange(rng, 0, 180);
    pits.push(
      `<ellipse cx="${(x + 1).toFixed(1)}" cy="${(y + 1).toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${rot.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#ECE6D7" fill-opacity="0.58" />` +
        `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${rot.toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="#8C806D" fill-opacity="${randRange(rng, 0.34, 0.65).toFixed(2)}" />`,
    );
  }

  // Two hairline cracks entering from edges (top-right and bottom-left)
  const crack1 =
    "M 1345 0 L 1332 34 L 1340 62 L 1318 98 L 1324 128 L 1296 164 L 1301 196 L 1278 232";
  const crack2 =
    "M 0 742 L 38 730 L 66 739 L 106 716 L 138 724 L 176 704 L 210 711 L 244 692";

  // Slightly chipped edges along the 40-wide chiselled bevel
  const chips = [
    "M 412 0 L 424 11 L 440 4 L 448 0 Z",
    "M 1118 0 L 1126 14 L 1144 9 L 1152 0 Z",
    "M 0 330 L 13 342 L 7 358 L 0 366 Z",
    "M 1600 618 L 1586 628 L 1592 648 L 1600 658 Z",
    "M 684 1000 L 696 988 L 714 994 L 724 1000 Z",
    "M 1380 1000 L 1392 985 L 1408 992 L 1418 1000 Z",
  ];

  // Slightly irregular chipped inner bevel frame edges
  const bevelTop = "M 0 0 L 1600 0 L 1560 40 L 1140 41 L 1128 38 L 436 41 L 422 38 L 40 40 Z";
  const bevelLeft = "M 0 0 L 40 40 L 39 348 L 42 362 L 40 960 L 0 1000 Z";
  const bevelBottom = "M 40 960 L 702 959 L 716 962 L 1396 958 L 1560 960 L 1600 1000 L 0 1000 Z";
  const bevelRight = "M 1560 40 L 1600 0 L 1600 1000 L 1560 960 L 1561 640 L 1558 625 Z";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <!-- Three layers of fractal noise: large tonal patches, medium pitting, fine grain -->
    <filter id="cs_patches" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.0055" numOctaves="3" seed="14" result="p" />
      <feColorMatrix in="p" type="matrix" values="0.26 0 0 0 0.72  0.25 0 0 0 0.69  0.22 0 0 0 0.62  0 0 0 0.34 0" />
    </filter>
    <filter id="cs_medium" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.032" numOctaves="3" seed="31" result="m" />
      <feColorMatrix in="m" type="matrix" values="0.35 0 0 0 0.58  0.33 0 0 0 0.55  0.29 0 0 0 0.49  0 0 0 0.22 0" />
    </filter>
    <filter id="cs_fine" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.18" numOctaves="2" seed="73" result="f" />
      <feColorMatrix in="f" type="matrix" values="0.4 0 0 0 0.5  0.38 0 0 0 0.48  0.34 0 0 0 0.44  0 0 0 0.16 0" />
    </filter>
  </defs>

  <!-- Base limestone #CFC6B4 -->
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="#CFC6B4" />
  <rect width="${STAGE_W}" height="${STAGE_H}" filter="url(#cs_patches)" />
  <rect width="${STAGE_W}" height="${STAGE_H}" filter="url(#cs_medium)" style="mix-blend-mode:multiply" />
  <rect width="${STAGE_W}" height="${STAGE_H}" filter="url(#cs_fine)" style="mix-blend-mode:overlay" />

  <!-- 120 small mineral pits -->
  <g>${pits.join("")}</g>

  <!-- Chiselled 40-wide stone bevel (light top & left #E5DECF, dark bottom & right #968B78) -->
  <path d="${bevelTop}" fill="#E5DECF" />
  <path d="${bevelLeft}" fill="#DDD5C5" />
  <path d="${bevelBottom}" fill="#968B78" />
  <path d="${bevelRight}" fill="#A49986" />
  <g stroke="#7A705F" stroke-opacity="0.35" stroke-width="1.5">
    <line x1="0" y1="0" x2="40" y2="40" />
    <line x1="1600" y1="0" x2="1560" y2="40" />
    <line x1="0" y1="1000" x2="40" y2="960" />
    <line x1="1600" y1="1000" x2="1560" y2="960" />
  </g>
  <rect x="40" y="40" width="1520" height="920" fill="none" stroke="#887D6B" stroke-opacity="0.35" stroke-width="2" />

  <!-- Edge chips along chiselled rim -->
  <g fill="#7C7160" fill-opacity="0.65">
    ${chips.map((c) => `<path d="${c}" />`).join("")}
  </g>

  <!-- Two hairline cracks entering from edges -->
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${crack1}" stroke="#EAE3D4" stroke-width="2.2" transform="translate(1.5 1.2)" stroke-opacity="0.68" />
    <path d="${crack1}" stroke="#695F50" stroke-width="1.6" stroke-opacity="0.72" />
    <path d="${crack2}" stroke="#EAE3D4" stroke-width="2.2" transform="translate(1.2 1.5)" stroke-opacity="0.68" />
    <path d="${crack2}" stroke="#695F50" stroke-width="1.6" stroke-opacity="0.72" />
  </g>

  <!-- Carved double line frame inset 90 -->
  <g fill="none">
    <!-- Outer groove -->
    <rect x="92" y="92" width="1420" height="820" stroke="#F1EBDD" stroke-width="2.2" stroke-opacity="0.88" />
    <rect x="90" y="90" width="1420" height="820" stroke="#6E6454" stroke-width="2.4" stroke-opacity="0.82" />
    <!-- Inner groove -->
    <rect x="110" y="110" width="1384" height="784" stroke="#F1EBDD" stroke-width="1.8" stroke-opacity="0.82" />
    <rect x="108" y="108" width="1384" height="784" stroke="#7A705F" stroke-width="1.9" stroke-opacity="0.75" />
  </g>
</svg>`;
}

// Small carved laurel branch centered below the word
function buildLaurelPaths(centerY: number): { stem: string; leaves: string[] } {
  const stem = `M 688 ${(centerY + 4).toFixed(0)} Q 744 ${(centerY - 5).toFixed(0)}, 800 ${(centerY + 2).toFixed(0)} Q 856 ${(centerY - 5).toFixed(0)}, 912 ${(centerY + 4).toFixed(0)}`;
  const leaves: string[] = [];
  const offsets = [-82, -52, -22, 22, 52, 82];
  for (const dx of offsets) {
    const dir = dx < 0 ? -1 : 1;
    const x = 800 + dx;
    const y = centerY;
    // Upper leaf
    leaves.push(
      `M ${x} ${y} C ${(x + dir * 4).toFixed(0)} ${(y - 16).toFixed(0)}, ${(x + dir * 20).toFixed(0)} ${(y - 22).toFixed(0)}, ${(x + dir * 26).toFixed(0)} ${(y - 11).toFixed(0)} C ${(x + dir * 16).toFixed(0)} ${(y - 4).toFixed(0)}, ${(x + dir * 8).toFixed(0)} ${(y - 2).toFixed(0)}, ${x} ${y} Z`,
    );
    // Lower leaf
    leaves.push(
      `M ${x} ${y + 2} C ${(x + dir * 4).toFixed(0)} ${(y + 17).toFixed(0)}, ${(x + dir * 20).toFixed(0)} ${(y + 21).toFixed(0)}, ${(x + dir * 25).toFixed(0)} ${(y + 11).toFixed(0)} C ${(x + dir * 15).toFixed(0)} ${(y + 5).toFixed(0)}, ${(x + dir * 7).toFixed(0)} ${(y + 3).toFixed(0)}, ${x} ${y + 2} Z`,
    );
  }
  return { stem, leaves };
}

interface StoneDust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  delaySec: number;
  alpha: number;
}

// 30 stone dust particles falling from the letters during intro (halved on compact)
function createStoneDustParticles(compact: boolean, text: FittedStageText): ParticleController {
  const rng = createStyleRng("carved-stone", "stone-dust");
  const count = compact ? 15 : 30;
  const halfW = Math.min(520, Math.max(180, text.measuredWidth * 0.48));
  const baseY = text.lineYs[text.lineYs.length - 1] ?? 490;

  const dust: StoneDust[] = Array.from({ length: count }, () => ({
    x: TEXT_OPTICAL_X + randRange(rng, -halfW, halfW),
    y: baseY + randRange(rng, -text.fontSize * 0.3, text.fontSize * 0.35),
    vx: randRange(rng, -16, 16),
    vy: randRange(rng, 20, 75),
    r: randRange(rng, 1.5, 3.8),
    delaySec: randRange(rng, 0.08, 0.85),
    alpha: randRange(rng, 0.42, 0.8),
  }));

  return {
    renderStill() {
      // Settled stone inscription has no suspended mid-air dust
    },
    renderFrame(ctx, _w, _h, elapsedMs) {
      const tSec = elapsedMs / 1000;
      if (tSec > 2.4) return;

      for (const p of dust) {
        const dt = tSec - p.delaySec;
        if (dt <= 0 || dt > 1.35) continue;
        const x = p.x + p.vx * dt;
        const y = p.y + p.vy * dt + 0.5 * 280 * dt * dt;
        if (y > 920) continue;
        const fade = 1 - dt / 1.35;
        ctx.fillStyle = `rgba(118, 108, 92, ${(p.alpha * fade).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}

export const carvedStoneStyle: TitleStyleDefinition = {
  id: "carved-stone",
  grainOpacity: 0.08,
  introDurationMs: 1650,
  fallbackBg: "#CFC6B4",

  buildStaticBackdropSvg: buildLimestoneStaticSvg,
  createParticles: ({ compact, text }) => createStoneDustParticles(compact, text),

  renderSvgLayer({ text, elapsedMs, isStill, uid, pointer }) {
    // Intro: light angle moves from grazing (very low angle) to top-left over 1600ms so carving emerges
    const lightP = isStill ? 1 : easeEnter(clamp01(elapsedMs / 1600));

    // Pointer movement changes light direction; default settled light is from top-left (-0.75, -0.75)
    const targetLx = pointer.active && !isStill ? -pointer.nx * 0.95 : -0.75;
    const targetLy = pointer.active && !isStill ? -pointer.ny * 0.95 : -0.75;

    // Grazing start -> crisp top-left carve
    const lx = -1.6 * (1 - lightP) + targetLx * lightP;
    const ly = -0.15 * (1 - lightP) + targetLy * lightP;

    const shadowDx = (-lx * 4.2).toFixed(2);
    const shadowDy = (-ly * 4.2).toFixed(2);
    const litDx = -lx * 2.8;
    const litDy = -ly * 2.8;
    const carveOpacity = 0.28 + 0.72 * lightP;

    // Idle: soft leaf shadow drifts across over 12s
    const leafCycle = isStill ? -1 : ((elapsedMs % 12000) / 12000);
    const leafDriftX = leafCycle >= 0 ? -360 + leafCycle * 2320 : -900;
    const leafDriftY = leafCycle >= 0 ? 110 + Math.sin(leafCycle * Math.PI * 2) * 55 : -900;

    const lastY = text.lineYs[text.lineYs.length - 1] ?? 490;
    const laurelY = Math.min(820, lastY + text.fontSize * (text.isArabic ? 0.72 : 0.62));
    const laurel = buildLaurelPaths(laurelY);

    const vCutFilterId = `${uid}_vcut`;
    const leafShadowBlurId = `${uid}_leafBlur`;

    return (
      <>
        <defs>
          {/* Hard inner shadow from top-left #4E4537 (NO outer drop shadow! 25% padded) */}
          <filter id={vCutFilterId} x="-25%" y="-25%" width="150%" height="150%">
            <feFlood floodColor="#4E4537" floodOpacity="0.95" result="flood" />
            <feComposite in="flood" in2="SourceAlpha" operator="out" result="inv" />
            <feGaussianBlur in="inv" stdDeviation="1.2" result="soft" />
            <feOffset in="soft" dx={shadowDx} dy={shadowDy} result="shifted" />
            <feComposite in="shifted" in2="SourceAlpha" operator="in" result="innerShadow" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="innerShadow" />
            </feMerge>
          </filter>

          <filter id={leafShadowBlurId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="24" />
          </filter>
        </defs>

        {/* V-shaped cut text: lit lower-right wall #F1EBDD + face #8A7F6C + hard top-left inner shadow #4E4537 */}
        <g opacity={carveOpacity}>
          <StageSvgText fitted={text} dx={litDx} dy={litDy} fill="#F1EBDD" fillOpacity={0.92} />
          <g filter={`url(#${vCutFilterId})`}>
            <StageSvgText fitted={text} fill="#8A7F6C" />
          </g>
        </g>

        {/* Small carved laurel branch centered below the word */}
        <g opacity={carveOpacity}>
          {/* Lit lower-right bevel wall */}
          <g transform={`translate(${(litDx * 0.7).toFixed(2)} ${(litDy * 0.7).toFixed(2)})`}>
            <path d={laurel.stem} fill="none" stroke="#F1EBDD" strokeWidth="3.2" strokeLinecap="round" />
            {laurel.leaves.map((d, i) => (
              <path key={i} d={d} fill="#F1EBDD" />
            ))}
          </g>
          {/* Carved face & inner top-left dark bevel */}
          <g filter={`url(#${vCutFilterId})`}>
            <path d={laurel.stem} fill="none" stroke="#8A7F6C" strokeWidth="3" strokeLinecap="round" />
            {laurel.leaves.map((d, i) => (
              <path key={i} d={d} fill="#8A7F6C" />
            ))}
          </g>
          {/* Central carved berry dot */}
          <circle cx={800 + litDx * 0.6} cy={laurelY + 1 + litDy * 0.6} r="4.5" fill="#F1EBDD" />
          <circle cx="800" cy={laurelY + 1} r="4.2" fill="#7D7260" />
        </g>

        {/* Idle: soft leaf shadow drifting across over 12s (stone-tinted #5C5345, never grey) */}
        {!isStill && leafCycle >= 0 && (
          <g
            transform={`translate(${leafDriftX.toFixed(1)} ${leafDriftY.toFixed(1)}) rotate(-18)`}
            filter={`url(#${leafShadowBlurId})`}
            opacity="0.14"
            fill="#5C5345"
          >
            <path d="M 0 0 C 90 -65, 220 -55, 310 15 C 215 70, 95 65, 0 0 Z" />
            <path d="M 95 85 C 180 35, 305 55, 395 130 C 290 175, 175 155, 95 85 Z" />
            <path d="M -60 150 C 45 105, 165 130, 240 205 C 145 245, 35 220, -60 150 Z" />
          </g>
        )}
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    const lastY = text.lineYs[text.lineYs.length - 1] ?? 490;
    const laurelY = Math.min(820, lastY + text.fontSize * (text.isArabic ? 0.72 : 0.62));
    const laurel = buildLaurelPaths(laurelY);

    ctx.save();
    applyCanvasTextFont(ctx, text);
    for (let i = 0; i < text.lines.length; i += 1) {
      const line = text.lines[i]!;
      const y = text.lineYs[i]!;
      // Lit lower-right wall #F1EBDD
      ctx.fillStyle = "#F1EBDD";
      ctx.fillText(line, TEXT_OPTICAL_X + 2.4, y + 2.4);
      // Dark top-left cut shadow #4E4537
      ctx.fillStyle = "#4E4537";
      ctx.fillText(line, TEXT_OPTICAL_X - 2, y - 2);
      // Carved face #8A7F6C
      ctx.fillStyle = "#8A7F6C";
      ctx.fillText(line, TEXT_OPTICAL_X, y);
    }

    if (typeof Path2D !== "undefined") {
      ctx.strokeStyle = "#8A7F6C";
      ctx.lineWidth = 3;
      ctx.stroke(new Path2D(laurel.stem));
      ctx.fillStyle = "#8A7F6C";
      for (const d of laurel.leaves) {
        ctx.fill(new Path2D(d));
      }
    }
    ctx.restore();
  },
};
