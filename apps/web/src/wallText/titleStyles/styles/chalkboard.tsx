import { clamp01, easeWrite } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { ParticleController, TitleStyleDefinition } from "../types.js";

function buildChalkboardStaticSvg(): string {
  const rng = createStyleRng("chalkboard", "slate-and-oak");

  // 8 large faint eraser smears (#DDE5DC at .04, blur 40 -> stdDeviation 20)
  const smears: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const cx = randRange(rng, 220, 1380);
    const cy = randRange(rng, 180, 820);
    const rx = randRange(rng, 160, 320);
    const ry = randRange(rng, 70, 145);
    const rot = randRange(rng, -24, 24);
    smears.push(
      `<ellipse cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${ry.toFixed(0)}" transform="rotate(${rot.toFixed(1)} ${cx.toFixed(0)} ${cy.toFixed(0)})" fill="#DDE5DC" fill-opacity="0.04" />`,
    );
  }

  // 900 dust specks of size 1-3 at .05-.2
  const specks: string[] = [];
  for (let i = 0; i < 900; i += 1) {
    const x = randRange(rng, 58, STAGE_W - 58);
    const y = randRange(rng, 58, STAGE_H - 58);
    const size = randRange(rng, 1, 3);
    const op = randRange(rng, 0.05, 0.2);
    specks.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(size * 0.5).toFixed(2)}" fill="#F2F0E6" fill-opacity="${op.toFixed(3)}" />`,
    );
  }

  // Oak wood grain lines for the 4 mitred rails (54 wide)
  const topGrain: string[] = [];
  const bottomGrain: string[] = [];
  const leftGrain: string[] = [];
  const rightGrain: string[] = [];
  for (let i = 0; i < 14; i += 1) {
    const off = 4 + (i / 14) * 46;
    const op = randRange(rng, 0.14, 0.34).toFixed(2);
    const col = i % 2 === 0 ? "#6C4621" : "#CCA06B";
    const w = randRange(rng, 1, 2.6).toFixed(1);
    topGrain.push(
      `<path d="M 0 ${off.toFixed(1)} Q 520 ${(off + randRange(rng, -4, 4)).toFixed(1)}, 1040 ${(off + randRange(rng, -4, 4)).toFixed(1)} T 1600 ${off.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" />`,
    );
    const by = STAGE_H - 54 + off;
    bottomGrain.push(
      `<path d="M 0 ${by.toFixed(1)} Q 480 ${(by + randRange(rng, -4, 4)).toFixed(1)}, 1020 ${(by + randRange(rng, -4, 4)).toFixed(1)} T 1600 ${by.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" />`,
    );
    leftGrain.push(
      `<path d="M ${off.toFixed(1)} 0 Q ${(off + randRange(rng, -4, 4)).toFixed(1)} 480, ${off.toFixed(1)} 1000" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" />`,
    );
    const rx = STAGE_W - 54 + off;
    rightGrain.push(
      `<path d="M ${rx.toFixed(1)} 0 Q ${(rx + randRange(rng, -4, 4)).toFixed(1)} 520, ${rx.toFixed(1)} 1000" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" />`,
    );
  }

  // Subtle chalk dust pile along bottom ledge near chalk sticks
  const ledgeDust: string[] = [];
  for (let i = 0; i < 65; i += 1) {
    const dx = randRange(rng, 980, 1340);
    const dy = randRange(rng, 933, 956);
    const dr = randRange(rng, 0.7, 2.2);
    const col = rng() > 0.35 ? "#F2F0E6" : "#F4D35E";
    ledgeDust.push(
      `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${dr.toFixed(2)}" fill="${col}" fill-opacity="${randRange(rng, 0.14, 0.45).toFixed(2)}" />`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <linearGradient id="cb_slate" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#2B443A" />
      <stop offset="55%" stop-color="#263D34" />
      <stop offset="100%" stop-color="#22372F" />
    </linearGradient>
    <filter id="cb_smearBlur" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="20" />
    </filter>
    <linearGradient id="cb_oakH" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#B5834E" />
      <stop offset="48%" stop-color="#A67644" />
      <stop offset="100%" stop-color="#8B5E33" />
    </linearGradient>
    <linearGradient id="cb_oakBottom" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#9A6B3C" />
      <stop offset="55%" stop-color="#8C5F33" />
      <stop offset="100%" stop-color="#764E28" />
    </linearGradient>
    <linearGradient id="cb_oakL" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#B5834E" />
      <stop offset="60%" stop-color="#9A6B3C" />
      <stop offset="100%" stop-color="#85582F" />
    </linearGradient>
    <linearGradient id="cb_oakR" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#8A5D33" />
      <stop offset="50%" stop-color="#9A6B3C" />
      <stop offset="100%" stop-color="#7A512A" />
    </linearGradient>
    <linearGradient id="cb_whiteChalk" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FAF8F2" />
      <stop offset="65%" stop-color="#ECE9DD" />
      <stop offset="100%" stop-color="#C8C4B6" />
    </linearGradient>
    <linearGradient id="cb_yellowChalk" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FBE38A" />
      <stop offset="65%" stop-color="#F4D35E" />
      <stop offset="100%" stop-color="#C7A53A" />
    </linearGradient>
    <clipPath id="cb_clipTop"><polygon points="0,0 1600,0 1546,54 54,54" /></clipPath>
    <clipPath id="cb_clipBottom"><polygon points="54,946 1546,946 1600,1000 0,1000" /></clipPath>
    <clipPath id="cb_clipLeft"><polygon points="0,0 54,54 54,946 0,1000" /></clipPath>
    <clipPath id="cb_clipRight"><polygon points="1546,54 1600,0 1600,1000 1546,946" /></clipPath>
    <linearGradient id="cb_innerTop" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#101B16" stop-opacity="0.72" />
      <stop offset="100%" stop-color="#101B16" stop-opacity="0" />
    </linearGradient>
    <linearGradient id="cb_innerLeft" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#101B16" stop-opacity="0.62" />
      <stop offset="100%" stop-color="#101B16" stop-opacity="0" />
    </linearGradient>
  </defs>

  <!-- Slate surface -->
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#cb_slate)" />

  <!-- 8 large faint eraser smears -->
  <g filter="url(#cb_smearBlur)">${smears.join("")}</g>

  <!-- 900 dust specks -->
  <g>${specks.join("")}</g>

  <!-- Recessed inner shadow on slate from oak frame (top-left light) -->
  <rect x="54" y="54" width="1492" height="34" fill="url(#cb_innerTop)" />
  <rect x="54" y="54" width="32" height="892" fill="url(#cb_innerLeft)" />
  <rect x="54" y="54" width="1492" height="892" fill="none" stroke="#13211C" stroke-width="4" stroke-opacity="0.6" />

  <!-- 54-wide mitred oak frame -->
  <g clip-path="url(#cb_clipTop)">
    <polygon points="0,0 1600,0 1546,54 54,54" fill="url(#cb_oakH)" />
    ${topGrain.join("")}
  </g>
  <g clip-path="url(#cb_clipBottom)">
    <polygon points="54,946 1546,946 1600,1000 0,1000" fill="url(#cb_oakBottom)" />
    ${bottomGrain.join("")}
  </g>
  <g clip-path="url(#cb_clipLeft)">
    <polygon points="0,0 54,54 54,946 0,1000" fill="url(#cb_oakL)" />
    ${leftGrain.join("")}
  </g>
  <g clip-path="url(#cb_clipRight)">
    <polygon points="1546,54 1600,0 1600,1000 1546,946" fill="url(#cb_oakR)" />
    ${rightGrain.join("")}
  </g>

  <!-- Mitred corner seam lines + subtle inner lip -->
  <g stroke="#5A391A" stroke-opacity="0.58" stroke-width="2">
    <line x1="0" y1="0" x2="54" y2="54" />
    <line x1="1600" y1="0" x2="1546" y2="54" />
    <line x1="0" y1="1000" x2="54" y2="946" />
    <line x1="1600" y1="1000" x2="1546" y2="946" />
  </g>
  <rect x="54" y="54" width="1492" height="892" fill="none" stroke="#6E4823" stroke-width="2" />
  <line x1="54" y1="946" x2="1546" y2="946" stroke="#C89A67" stroke-opacity="0.45" stroke-width="1.5" />

  <!-- Bottom chalk ledge -->
  <g>
    <!-- Ledge cast shadow onto lower rail -->
    <rect x="240" y="955" width="1120" height="16" rx="4" fill="#3B230E" fill-opacity="0.48" />
    <!-- Top face of wooden tray -->
    <rect x="236" y="932" width="1128" height="22" rx="4" fill="#B88752" stroke="#6D4722" stroke-width="1.5" />
    <!-- Front lip of tray -->
    <rect x="236" y="947" width="1128" height="10" rx="2" fill="#8C5F33" />
    <line x1="240" y1="934" x2="1360" y2="934" stroke="#D7AE7C" stroke-opacity="0.6" stroke-width="1.5" />

    <!-- Dust smudges on ledge -->
    <ellipse cx="1125" cy="942" rx="110" ry="6" fill="#F2F0E6" fill-opacity="0.18" />
    ${ledgeDust.join("")}

    <!-- White chalk stick (slightly worn, resting on tray) -->
    <g transform="translate(1030 924) rotate(-2.4)">
      <rect x="2" y="13" width="114" height="7" rx="3" fill="#2A1A0B" fill-opacity="0.38" />
      <path d="M 0 3 L 106 1 L 116 4 L 114 14 L 2 15 Q -2 9 0 3 Z" fill="url(#cb_whiteChalk)" stroke="#D4D1C5" stroke-width="1" />
      <ellipse cx="111" cy="8.5" rx="3" ry="5.5" fill="#E3E0D4" />
    </g>

    <!-- Yellow chalk stick -->
    <g transform="translate(1176 926) rotate(1.8)">
      <rect x="2" y="12" width="84" height="6" rx="3" fill="#2A1A0B" fill-opacity="0.36" />
      <path d="M 0 2 L 78 2 L 85 5 L 83 13 L 1 14 Q -2 8 0 2 Z" fill="url(#cb_yellowChalk)" stroke="#C9A842" stroke-width="1" />
      <ellipse cx="81.5" cy="8" rx="2.6" ry="5" fill="#E6C34D" />
    </g>
  </g>
</svg>`;
}

interface ChalkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  life: number;
  maxLife: number;
}

interface DustMote {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  vx: number;
  vy: number;
  phase: number;
}

function createChalkParticles(compact: boolean, text: FittedStageText): ParticleController {
  const rng = createStyleRng("chalkboard", "particles");
  const moteCount = compact ? 6 : 12;
  const motes: DustMote[] = [];
  for (let i = 0; i < moteCount; i += 1) {
    motes.push({
      x: randRange(rng, 110, 1490),
      y: randRange(rng, 110, 860),
      r: randRange(rng, 1.5, 3.2),
      baseAlpha: randRange(rng, 0.14, 0.34),
      vx: randRange(rng, -5, 7),
      vy: randRange(rng, -3.5, 4.5),
      phase: randRange(rng, 0, Math.PI * 2),
    });
  }

  const falling: ChalkParticle[] = [];
  let spawnAccum = 0;
  let lastElapsed = -1;

  const drawMotes = (ctx: CanvasRenderingContext2D, elapsedSec: number) => {
    for (const m of motes) {
      const x = 90 + (((m.x + m.vx * elapsedSec - 90) % 1420) + 1420) % 1420;
      const y = 90 + (((m.y + m.vy * elapsedSec + Math.sin(elapsedSec * 0.6 + m.phase) * 14 - 90) % 790) + 790) % 790;
      const alpha = m.baseAlpha * (0.72 + 0.28 * Math.sin(elapsedSec * 0.9 + m.phase));
      ctx.fillStyle = `rgba(242, 240, 230, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  return {
    renderStill(ctx) {
      drawMotes(ctx, 2.5);
    },
    renderFrame(ctx, _w, _h, elapsedMs, dtSec) {
      if (elapsedMs < lastElapsed) {
        falling.length = 0;
        spawnAccum = 0;
      }
      lastElapsed = elapsedMs;

      // During text writing (0..1800ms), shed chalk dust particles from the writing edge under gravity
      if (elapsedMs >= 40 && elapsedMs <= 1800) {
        const p = easeWrite(clamp01(elapsedMs / 1800));
        const box = text.maskRect;
        const edgeX = text.isArabic ? box.x + box.width * (1 - p) : box.x + box.width * p;
        const baseY = text.lineYs[0] ?? 490;
        const rate = compact ? 14 : 26;
        spawnAccum += dtSec * rate;
        while (spawnAccum >= 1) {
          spawnAccum -= 1;
          falling.push({
            x: edgeX + randRange(rng, -16, 16),
            y: baseY + randRange(rng, -text.fontSize * 0.35, text.fontSize * 0.38),
            vx: randRange(rng, -26, 26),
            vy: randRange(rng, -18, 22),
            r: randRange(rng, 1.3, 3.1),
            alpha: randRange(rng, 0.38, 0.78),
            life: 0,
            maxLife: randRange(rng, 0.75, 1.5),
          });
        }
      }

      // Advance falling chalk dust under gravity
      for (let i = falling.length - 1; i >= 0; i -= 1) {
        const pt = falling[i]!;
        pt.life += dtSec;
        if (pt.life >= pt.maxLife || pt.y > 930) {
          falling.splice(i, 1);
          continue;
        }
        pt.vy += 320 * dtSec; // gravity
        pt.vx *= 0.985;
        pt.x += pt.vx * dtSec;
        pt.y += pt.vy * dtSec;
        const fade = 1 - pt.life / pt.maxLife;
        ctx.fillStyle = `rgba(242, 240, 230, ${(pt.alpha * fade).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 12 slow-drifting idle dust motes
      drawMotes(ctx, elapsedMs / 1000);
    },
  };
}

function getDoodleGeometry(text: FittedStageText) {
  const halfW = Math.min(540, Math.max(210, text.measuredWidth * 0.52));
  const lastY = text.lineYs[text.lineYs.length - 1] ?? 490;
  const underY = Math.min(820, lastY + text.fontSize * (text.isArabic ? 0.72 : 0.48));
  const x0 = TEXT_OPTICAL_X - halfW;
  const x1 = TEXT_OPTICAL_X + halfW;

  // Hand-drawn two overlapping underline passes in #F4D35E
  const pass1 = `M ${x0.toFixed(0)} ${(underY + 4).toFixed(0)} C ${(x0 + halfW * 0.65).toFixed(0)} ${(underY - 9).toFixed(0)}, ${(x1 - halfW * 0.62).toFixed(0)} ${(underY + 11).toFixed(0)}, ${x1.toFixed(0)} ${(underY - 3).toFixed(0)}`;
  const pass2 = `M ${(x0 + 18).toFixed(0)} ${(underY + 15).toFixed(0)} C ${(x0 + halfW * 0.72).toFixed(0)} ${(underY + 2).toFixed(0)}, ${(x1 - halfW * 0.54).toFixed(0)} ${(underY + 20).toFixed(0)}, ${(x1 - 12).toFixed(0)} ${(underY + 9).toFixed(0)}`;

  // Two tiny uneven hand-drawn stars in #9FD0E0 (irregular SVG paths, never icons)
  const star1X = Math.min(1410, x1 + 44);
  const star1Y = Math.max(150, (text.lineYs[0] ?? 490) - text.fontSize * 0.36);
  const star2X = Math.max(190, x0 - 48);
  const star2Y = Math.min(825, underY - 18);

  const star1Path = `M ${star1X} ${star1Y - 22} L ${star1X + 5} ${star1Y - 5} L ${star1X + 21} ${star1Y - 3} L ${star1X + 7} ${star1Y + 6} L ${star1X + 13} ${star1Y + 21} L ${star1X - 1} ${star1Y + 10} L ${star1X - 15} ${star1Y + 19} L ${star1X - 8} ${star1Y + 4} L ${star1X - 20} ${star1Y - 6} L ${star1X - 4} ${star1Y - 6} Z`;
  const star2Path = `M ${star2X} ${star2Y - 17} L ${star2X + 4} ${star2Y - 4} L ${star2X + 17} ${star2Y - 1} L ${star2X + 5} ${star2Y + 5} L ${star2X + 9} ${star2Y + 17} L ${star2X - 1} ${star2Y + 8} L ${star2X - 12} ${star2Y + 14} L ${star2X - 6} ${star2Y + 3} L ${star2X - 16} ${star2Y - 4} L ${star2X - 3} ${star2Y - 5} Z`;

  return { pass1, pass2, star1Path, star2Path, approxLen: halfW * 2.15 };
}

export const chalkboardStyle: TitleStyleDefinition = {
  id: "chalkboard",
  grainOpacity: 0.1,
  introDurationMs: 2650,
  fallbackBg: "#22372F",

  buildStaticBackdropSvg: buildChalkboardStaticSvg,
  createParticles: ({ compact, text }) => createChalkParticles(compact, text),

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    const writeP = isStill ? 1 : easeWrite(clamp01(elapsedMs / 1800));
    const underlineP = isStill ? 1 : easeWrite(clamp01((elapsedMs - 1800) / 500));
    const star1P = isStill ? 1 : easeWrite(clamp01((elapsedMs - 2300) / 180));
    const star2P = isStill ? 1 : easeWrite(clamp01((elapsedMs - 2460) / 180));

    const doodles = getDoodleGeometry(text);
    const box = text.maskRect;
    const revealW = box.width * writeP;
    const revealX = text.isArabic ? box.x + (box.width - revealW) : box.x;

    const chalkFilterId = `${uid}_chalk`;
    const raggedFilterId = `${uid}_ragged`;
    const writeMaskId = `${uid}_wmask`;

    return (
      <>
        <defs>
          {/* Text roughened by turbulence displacement 4 + fine noise cutout (~18% slate show-through) */}
          <filter id={chalkFilterId} x="-25%" y="-25%" width="150%" height="150%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.055 0.075"
              numOctaves="3"
              seed="11"
              result="roughNoise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="roughNoise"
              scale="4"
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
            {/* Fine chalk grain mask letting ~18% of board show through each stroke */}
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.42"
              numOctaves="2"
              seed="29"
              result="grain"
            />
            <feColorMatrix
              in="grain"
              type="matrix"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 2.6 -0.46"
              result="chalkMask"
            />
            <feComposite in="displaced" in2="chalkMask" operator="in" />
          </filter>

          {/* Soft ragged writing-edge mask */}
          <filter id={raggedFilterId} x="-15%" y="-15%" width="130%" height="130%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04 0.14" numOctaves="2" seed="5" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="26" />
            <feGaussianBlur stdDeviation="4" />
          </filter>

          <mask id={writeMaskId}>
            <rect
              x={revealX - 24}
              y={box.y}
              width={revealW + 48}
              height={box.height}
              fill="#FFFFFF"
              filter={isStill ? undefined : `url(#${raggedFilterId})`}
            />
          </mask>
        </defs>

        {/* Chalk text (#F2F0E6) written through ragged mask */}
        <g mask={isStill ? undefined : `url(#${writeMaskId})`}>
          <g filter={`url(#${chalkFilterId})`}>
            <StageSvgText fitted={text} fill="#F2F0E6" />
          </g>
        </g>

        {/* Hand-drawn underline: two overlapping passes in #F4D35E */}
        {underlineP > 0 && (
          <g filter={`url(#${chalkFilterId})`} fill="none" stroke="#F4D35E" strokeLinecap="round">
            <path
              d={doodles.pass1}
              strokeWidth="9"
              strokeOpacity="0.92"
              strokeDasharray={doodles.approxLen}
              strokeDashoffset={doodles.approxLen * (1 - clamp01(underlineP * 1.45))}
            />
            <path
              d={doodles.pass2}
              strokeWidth="5.5"
              strokeOpacity="0.72"
              strokeDasharray={doodles.approxLen}
              strokeDashoffset={doodles.approxLen * (1 - clamp01((underlineP - 0.32) / 0.68))}
            />
          </g>
        )}

        {/* Two tiny uneven stars in #9FD0E0 */}
        <g filter={`url(#${chalkFilterId})`} fill="none" stroke="#9FD0E0" strokeWidth="4.2" strokeLinejoin="round" strokeLinecap="round">
          {star1P > 0 && (
            <path
              d={doodles.star1Path}
              opacity={star1P}
              fill="#9FD0E0"
              fillOpacity={0.22 * star1P}
            />
          )}
          {star2P > 0 && (
            <path
              d={doodles.star2Path}
              opacity={star2P}
              fill="#9FD0E0"
              fillOpacity={0.22 * star2P}
            />
          )}
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    const doodles = getDoodleGeometry(text);
    ctx.save();
    applyCanvasTextFont(ctx, text);
    // Slightly dusty chalk text
    ctx.fillStyle = "rgba(242, 240, 230, 0.88)";
    for (let i = 0; i < text.lines.length; i += 1) {
      ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
    }

    // Two-pass yellow underline
    if (typeof Path2D !== "undefined") {
      ctx.strokeStyle = "#F4D35E";
      ctx.lineCap = "round";
      ctx.lineWidth = 8.5;
      ctx.stroke(new Path2D(doodles.pass1));
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 5;
      ctx.stroke(new Path2D(doodles.pass2));

      // Two uneven blue stars
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#9FD0E0";
      ctx.fillStyle = "rgba(159, 208, 224, 0.22)";
      ctx.lineWidth = 4;
      const s1 = new Path2D(doodles.star1Path);
      const s2 = new Path2D(doodles.star2Path);
      ctx.fill(s1);
      ctx.stroke(s1);
      ctx.fill(s2);
      ctx.stroke(s2);
    }
    ctx.restore();
  },
};
