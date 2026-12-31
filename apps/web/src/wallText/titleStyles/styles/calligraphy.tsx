import { clamp01, easeEnter, easeWrite } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

function eightPointStarPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M ${pts[0]} L ${pts.slice(1).join(" L ")} Z`;
}

// 14 seeded tiny gold flecks placed around the lapis border (inset 70..130)
const BORDER_GLINT_FLECKS: readonly { x: number; y: number; r: number }[] = [
  { x: 100, y: 100, r: 10 },
  { x: 420, y: 100, r: 8 },
  { x: 800, y: 100, r: 10 },
  { x: 1180, y: 100, r: 8 },
  { x: 1500, y: 100, r: 10 },
  { x: 1500, y: 360, r: 8 },
  { x: 1500, y: 640, r: 8 },
  { x: 1500, y: 900, r: 10 },
  { x: 1180, y: 900, r: 8 },
  { x: 800, y: 900, r: 10 },
  { x: 420, y: 900, r: 8 },
  { x: 100, y: 900, r: 10 },
  { x: 100, y: 640, r: 8 },
  { x: 100, y: 360, r: 8 },
];

function buildVellumStaticSvg(): string {
  const rng = createStyleRng("calligraphy", "vellum-mottling");
  const mottles: string[] = [];
  for (let i = 0; i < 18; i += 1) {
    const cx = randRange(rng, 80, 1520);
    const cy = randRange(rng, 80, 920);
    const rx = randRange(rng, 130, 310);
    const ry = randRange(rng, 90, 220);
    const rot = randRange(rng, 0, 180);
    mottles.push(
      `<ellipse cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${ry.toFixed(0)}" transform="rotate(${rot.toFixed(1)} ${cx.toFixed(0)} ${cy.toFixed(0)})" fill="#D9C49A" fill-opacity="0.25" />`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <filter id="cal_mottleBlur" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="46" />
    </filter>
    <radialGradient id="cal_edges" cx="50%" cy="50%" r="68%">
      <stop offset="52%" stop-color="#B89B68" stop-opacity="0" />
      <stop offset="100%" stop-color="#B89B68" stop-opacity="0.35" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="#F1E6CC" />
  <g filter="url(#cal_mottleBlur)">${mottles.join("")}</g>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#cal_edges)" />
</svg>`;
}

// One reusable 60x60 interlaced vine + eight-point star tile (mirrored at corners)
const TILE_STAR = eightPointStarPath(30, 30, 15.5, 7.2);
const CORNER_STAR = eightPointStarPath(30, 30, 20, 9.5);

function renderLapisBorderGroup(uid: string) {
  const tileId = `${uid}_tile`;
  const cornerId = `${uid}_corner`;
  const goldGradId = `${uid}_bgold`;
  const lapisGradId = `${uid}_lapis`;

  return (
    <>
      <defs>
        <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#A67C2E" />
          <stop offset="45%" stopColor="#F0D584" />
          <stop offset="100%" stopColor="#8E6A22" />
        </linearGradient>

        <linearGradient id={lapisGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#24457F" />
          <stop offset="50%" stopColor="#1E3A6E" />
          <stop offset="100%" stopColor="#162D58" />
        </linearGradient>

        {/* Single 60x60 interlaced gold vine + eight-point star + vermilion dot tile */}
        <pattern id={tileId} x="130" y="70" width="60" height="60" patternUnits="userSpaceOnUse">
          {/* Interlaced vine waves */}
          <path
            d="M 0 14 C 15 4, 22 28, 30 30 C 38 32, 45 56, 60 46"
            fill="none"
            stroke="#DFBC64"
            strokeWidth="2.1"
            strokeOpacity="0.88"
          />
          <path
            d="M 0 46 C 15 56, 22 32, 30 30 C 38 28, 45 4, 60 14"
            fill="none"
            stroke="#C79E42"
            strokeWidth="2.1"
            strokeOpacity="0.82"
          />
          {/* Small scrolling gold tendril leaves */}
          <path d="M 10 24 Q 14 15, 20 18 Q 16 25, 10 24 Z" fill="#E8C873" fillOpacity="0.82" />
          <path d="M 50 36 Q 46 45, 40 42 Q 44 35, 50 36 Z" fill="#E8C873" fillOpacity="0.82" />
          {/* Eight-point star */}
          <path d={TILE_STAR} fill="#E8C873" stroke="#8E6A22" strokeWidth="1.2" />
          <circle cx="30" cy="30" r="3.4" fill="#1E3A6E" stroke="#F4DC94" strokeWidth="1" />
          {/* Small vermilion #A8321F dots between stars */}
          <circle cx="0" cy="30" r="3.2" fill="#A8321F" />
          <circle cx="60" cy="30" r="3.2" fill="#A8321F" />
          <circle cx="30" cy="0" r="3.2" fill="#A8321F" />
          <circle cx="30" cy="60" r="3.2" fill="#A8321F" />
        </pattern>

        {/* Mirrored corner medallion built from the same gold motif */}
        <g id={cornerId}>
          <rect x="0" y="0" width="60" height="60" fill={`url(#${lapisGradId})`} />
          <path
            d="M 6 6 C 24 6, 54 36, 54 54 M 6 54 C 6 36, 36 6, 54 6"
            fill="none"
            stroke="#E8C873"
            strokeWidth="2"
            strokeOpacity="0.85"
          />
          <path d={CORNER_STAR} fill={`url(#${goldGradId})`} stroke="#7C5A1B" strokeWidth="1.3" />
          <circle cx="30" cy="30" r="5" fill="#A8321F" stroke="#F6E0A0" strokeWidth="1.3" />
          <circle cx="10" cy="10" r="2.8" fill="#A8321F" />
          <circle cx="50" cy="50" r="2.8" fill="#A8321F" />
        </g>
      </defs>

      {/* Deep lapis band: 60 wide, inset 70 (outer 70..1530 x 70..930, inner 130..1470 x 130..870) */}
      <g>
        {/* Top, Bottom, Left, Right lapis rails */}
        <rect x="130" y="70" width="1340" height="60" fill={`url(#${lapisGradId})`} />
        <rect x="130" y="870" width="1340" height="60" fill={`url(#${lapisGradId})`} />
        <rect x="70" y="130" width="60" height="740" fill={`url(#${lapisGradId})`} />
        <rect x="1470" y="130" width="60" height="740" fill={`url(#${lapisGradId})`} />

        {/* Repeating gold vine + 8-point star tile across all 4 rails (aligned to exact 60px band centerline) */}
        <rect x="130" y="70" width="1340" height="60" fill={`url(#${tileId})`} />
        <g transform="translate(0 800)">
          <rect x="130" y="70" width="1340" height="60" fill={`url(#${tileId})`} />
        </g>
        <g transform="translate(-60 60)">
          <rect x="130" y="70" width="60" height="740" fill={`url(#${tileId})`} />
        </g>
        <g transform="translate(1340 60)">
          <rect x="130" y="70" width="60" height="740" fill={`url(#${tileId})`} />
        </g>

        {/* Mirrored corner tiles at all four corners */}
        <use href={`#${cornerId}`} transform="translate(70 70)" />
        <use href={`#${cornerId}`} transform="translate(1530 70) scale(-1 1)" />
        <use href={`#${cornerId}`} transform="translate(70 930) scale(1 -1)" />
        <use href={`#${cornerId}`} transform="translate(1530 930) scale(-1 -1)" />

        {/* Gold hairlines on both sides of the lapis band */}
        <rect x="64" y="64" width="1472" height="872" fill="none" stroke="#B68C34" strokeWidth="2.4" />
        <rect x="70" y="70" width="1460" height="860" fill="none" stroke="#E8C873" strokeWidth="2" />
        <rect x="130" y="130" width="1340" height="740" fill="none" stroke="#E8C873" strokeWidth="2" />
        <rect x="136" y="136" width="1328" height="728" fill="none" stroke="#B68C34" strokeWidth="2.4" />
        <rect x="143" y="143" width="1314" height="714" fill="none" stroke="#1E3A6E" strokeOpacity="0.45" strokeWidth="1.2" />
      </g>
    </>
  );
}

export const calligraphyStyle: TitleStyleDefinition = {
  id: "calligraphy",
  grainOpacity: 0.1,
  introDurationMs: 3000,
  fallbackBg: "#F1E6CC",

  buildStaticBackdropSvg: buildVellumStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    // Intro: border draws from 4 corners toward middles (1400ms)
    const borderP = isStill ? 1 : easeEnter(clamp01(elapsedMs / 1400));
    // Text reveals (1600ms, write), starting at 500ms
    const textP = isStill ? 1 : easeWrite(clamp01((elapsedMs - 500) / 1600));
    // Diagonal gold light sweep after text finishes (2100..3000ms)
    const sweepActive = !isStill && elapsedMs >= 2050 && elapsedMs <= 3050;
    const sweepP = sweepActive ? easeWrite(clamp01((elapsedMs - 2050) / 1000)) : -1;

    // Idle: 14 tiny gold flecks glint one at a time
    const idleSec = isStill ? -1 : Math.max(0, (elapsedMs - 2800) / 1000);
    const activeFleckSlot = idleSec >= 0 ? (idleSec / 0.85) % BORDER_GLINT_FLECKS.length : -1;

    const borderMaskId = `${uid}_bmask`;
    const textMaskId = `${uid}_tmask`;
    const goldLeafId = `${uid}_goldLeaf`;
    const sweepGradId = `${uid}_goldSweep`;

    const halfHoriz = 800 * borderP;
    const halfVert = 500 * borderP;
    const box = text.maskRect;
    const revealW = box.width * textP;
    const revealX = text.isArabic ? box.x + (box.width - revealW) : box.x;

    return (
      <>
        <defs>
          {/* 4-corner expansion mask toward the horizontal & vertical middles */}
          <mask id={borderMaskId}>
            <rect x="0" y="0" width={halfHoriz + 10} height={halfVert + 10} fill="#FFFFFF" />
            <rect x={STAGE_W - halfHoriz - 10} y="0" width={halfHoriz + 10} height={halfVert + 10} fill="#FFFFFF" />
            <rect x="0" y={STAGE_H - halfVert - 10} width={halfHoriz + 10} height={halfVert + 10} fill="#FFFFFF" />
            <rect x={STAGE_W - halfHoriz - 10} y={STAGE_H - halfVert - 10} width={halfHoriz + 10} height={halfVert + 10} fill="#FFFFFF" />
          </mask>

          <mask id={textMaskId}>
            <rect x={revealX} y={box.y} width={revealW} height={box.height} fill="#FFFFFF" />
          </mask>

          {/* Gold-leaf gradient: #8E6A22 -> #E8C873 -> #A67C2E */}
          <linearGradient id={goldLeafId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8E6A22" />
            <stop offset="48%" stopColor="#E8C873" />
            <stop offset="100%" stopColor="#A67C2E" />
          </linearGradient>

          <linearGradient id={sweepGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFF6D1" stopOpacity="0" />
            <stop offset="50%" stopColor="#FFF8DE" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#FFF6D1" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Illuminated lapis & gold border */}
        <g mask={isStill ? undefined : `url(#${borderMaskId})`}>
          {renderLapisBorderGroup(uid)}
        </g>

        {/* Gold-leaf offset copy (4 units down-right) + Ink #2A1B14 */}
        <g mask={isStill ? undefined : `url(#${textMaskId})`}>
          <StageSvgText fitted={text} dx={4} dy={4} fill={`url(#${goldLeafId})`} />
          <StageSvgText fitted={text} fill="#2A1B14" />
        </g>

        {/* One diagonal gold catchlight sweep after reveal */}
        {sweepActive && (
          <g
            transform={`translate(${(-220 + sweepP * 2040).toFixed(1)} 500) rotate(24)`}
            opacity={0.48}
            style={{ mixBlendMode: "screen" }}
          >
            <rect x="-110" y="-750" width="220" height="1500" fill={`url(#${sweepGradId})`} />
          </g>
        )}

        {/* Idle: 14 tiny gold flecks on the border glinting one at a time */}
        {activeFleckSlot >= 0 &&
          BORDER_GLINT_FLECKS.map((f, idx) => {
            const dist = Math.abs(activeFleckSlot - idx);
            const wrappedDist = Math.min(dist, BORDER_GLINT_FLECKS.length - dist);
            if (wrappedDist > 0.55) return null;
            const intensity = Math.cos((wrappedDist / 0.55) * (Math.PI * 0.5));
            const r = f.r * (0.65 + 0.55 * intensity);
            return (
              <g key={idx} transform={`translate(${f.x} ${f.y})`} opacity={intensity * 0.92}>
                <path
                  d={`M 0 ${-r} L ${(r * 0.22).toFixed(1)} ${(-r * 0.22).toFixed(1)} L ${r} 0 L ${(r * 0.22).toFixed(1)} ${(r * 0.22).toFixed(1)} L 0 ${r} L ${(-r * 0.22).toFixed(1)} ${(r * 0.22).toFixed(1)} L ${-r} 0 L ${(-r * 0.22).toFixed(1)} ${(-r * 0.22).toFixed(1)} Z`}
                  fill="#FFF7D6"
                />
              </g>
            );
          })}
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    // Deep lapis border band (60 wide, inset 70) + gold hairlines + vermilion & gold star rhythm
    ctx.save();
    ctx.fillStyle = "#1E3A6E";
    ctx.fillRect(70, 70, 1460, 60);
    ctx.fillRect(70, 870, 1460, 60);
    ctx.fillRect(70, 130, 60, 740);
    ctx.fillRect(1470, 130, 60, 740);

    // Gold stars & vermilion dots along the lapis band
    const drawMiniStar = (cx: number, cy: number, r: number) => {
      ctx.fillStyle = "#E8C873";
      ctx.beginPath();
      for (let i = 0; i < 16; i += 1) {
        const a = (i * Math.PI) / 8;
        const rad = i % 2 === 0 ? r : r * 0.48;
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        else ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
    };
    for (let x = 100; x <= 1500; x += 60) {
      drawMiniStar(x, 100, 15);
      drawMiniStar(x, 900, 15);
      if (x < 1500) {
        ctx.fillStyle = "#A8321F";
        ctx.beginPath();
        ctx.arc(x + 30, 100, 3.5, 0, Math.PI * 2);
        ctx.arc(x + 30, 900, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let y = 160; y <= 840; y += 60) {
      drawMiniStar(100, y, 15);
      drawMiniStar(1500, y, 15);
      if (y < 840) {
        ctx.fillStyle = "#A8321F";
        ctx.beginPath();
        ctx.arc(100, y + 30, 3.5, 0, Math.PI * 2);
        ctx.arc(1500, y + 30, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Gold hairlines on both sides
    ctx.strokeStyle = "#B68C34";
    ctx.lineWidth = 2.4;
    ctx.strokeRect(64, 64, 1472, 872);
    ctx.strokeRect(136, 136, 1328, 728);
    ctx.strokeStyle = "#E8C873";
    ctx.lineWidth = 2;
    ctx.strokeRect(70, 70, 1460, 860);
    ctx.strokeRect(130, 130, 1340, 740);

    // Gold-leaf offset copy (4 down-right) + ink #2A1B14
    applyCanvasTextFont(ctx, text);
    const goldGrad = ctx.createLinearGradient(300, 360, 1300, 640);
    goldGrad.addColorStop(0, "#8E6A22");
    goldGrad.addColorStop(0.48, "#E8C873");
    goldGrad.addColorStop(1, "#A67C2E");
    for (let i = 0; i < text.lines.length; i += 1) {
      const line = text.lines[i]!;
      const y = text.lineYs[i]!;
      ctx.fillStyle = goldGrad;
      ctx.fillText(line, TEXT_OPTICAL_X + 4, y + 4);
      ctx.fillStyle = "#2A1B14";
      ctx.fillText(line, TEXT_OPTICAL_X, y);
    }
    ctx.restore();
  },
};
