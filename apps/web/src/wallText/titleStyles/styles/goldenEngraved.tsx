import { createStyleRng, randRange } from "../prng.js";
import { clamp01, easeEnter, easeWrite } from "../easing.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

// Precompute deterministic walnut grain & screw angles once from seed = "golden-engraved"
interface WalnutGrainLine {
  d: string;
  stroke: string;
  width: number;
  opacity: number;
}

const WALNUT_GRAIN_LINES: readonly WalnutGrainLine[] = (() => {
  const rng = createStyleRng("golden-engraved", "walnut-grain");
  const lines: WalnutGrainLine[] = [];
  for (let i = 0; i < 60; i += 1) {
    const baseY = (i / 60) * STAGE_H + randRange(rng, -8, 8);
    const amp1 = randRange(rng, 4, 18) * (rng() > 0.5 ? 1 : -1);
    const amp2 = randRange(rng, 4, 16) * (rng() > 0.5 ? 1 : -1);
    const amp3 = randRange(rng, 3, 14) * (rng() > 0.5 ? 1 : -1);
    const d = [
      `M -20 ${baseY.toFixed(1)}`,
      `C 320 ${(baseY + amp1).toFixed(1)}, 540 ${(baseY - amp1 * 0.6).toFixed(1)}, 800 ${(baseY + amp2 * 0.5).toFixed(1)}`,
      `C 1080 ${(baseY + amp2).toFixed(1)}, 1340 ${(baseY - amp3).toFixed(1)}, 1620 ${(baseY + amp3 * 0.4).toFixed(1)}`,
    ].join(" ");
    lines.push({
      d,
      stroke: i % 2 === 0 ? "#120A06" : "#6B4429",
      width: Number(randRange(rng, 1, 4).toFixed(2)),
      opacity: Number(randRange(rng, 0.15, 0.45).toFixed(3)),
    });
  }
  return lines;
})();

const BRUSHED_PATTERN_LINES: readonly { y: number; color: string; opacity: number }[] = (() => {
  const rng = createStyleRng("golden-engraved", "brushed-brass");
  const rows: { y: number; color: string; opacity: number }[] = [];
  for (let y = 0; y < 48; y += 2) {
    if (rng() > 0.28) {
      rows.push({
        y,
        color: rng() > 0.5 ? "#FFFFFF" : "#000000",
        opacity: 0.06,
      });
    }
  }
  return rows;
})();

const SCREWS: readonly { cx: number; cy: number; angle: number }[] = (() => {
  const rng = createStyleRng("golden-engraved", "screws");
  const coords: [number, number][] = [
    [150 + 80, 150 + 80],
    [1450 - 80, 150 + 80],
    [150 + 80, 850 - 80],
    [1450 - 80, 850 - 80],
  ];
  const baseAngles = [24, -41, 68, -17];
  return coords.map(([cx, cy], idx) => ({
    cx,
    cy,
    angle: baseAngles[idx]! + Math.round(randRange(rng, -8, 8)),
  }));
})();

function buildWalnutStaticSvg(): string {
  const grainPaths = WALNUT_GRAIN_LINES.map(
    (g) =>
      `<path d="${g.d}" fill="none" stroke="${g.stroke}" stroke-width="${g.width}" stroke-opacity="${g.opacity}" stroke-linecap="round" />`,
  ).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <linearGradient id="ge_walnut" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4A2E1C" />
      <stop offset="48%" stop-color="#352014" />
      <stop offset="100%" stop-color="#24160F" />
    </linearGradient>
    <radialGradient id="ge_vignette" cx="50%" cy="48%" r="68%">
      <stop offset="35%" stop-color="#0D0705" stop-opacity="0" />
      <stop offset="100%" stop-color="#0D0705" stop-opacity="0.6" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#ge_walnut)" />
  <g>${grainPaths}</g>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#ge_vignette)" />
</svg>`;
}

function drawBrassPlateCanvas(
  ctx: CanvasRenderingContext2D,
  text: FittedStageText,
): void {
  const px = 150;
  const py = 150;
  const pw = 1300;
  const ph = 700;
  const r = 10;

  const roundRect = (x: number, y: number, w: number, h: number, rad: number) => {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  };

  // Drop shadow 0/24 blur 48 #0D0705 at .7
  ctx.save();
  ctx.shadowColor = "rgba(13, 7, 5, 0.7)";
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 24;
  ctx.shadowBlur = 48;
  roundRect(px, py, pw, ph, r);
  ctx.fillStyle = "#8A6629";
  ctx.fill();
  ctx.restore();

  // Brass gradient at 115 deg
  ctx.save();
  roundRect(px, py, pw, ph, r);
  if (typeof ctx.clip === "function") ctx.clip();

  const rad115 = (115 * Math.PI) / 180;
  const cx = px + pw * 0.5;
  const cy = py + ph * 0.5;
  const dx = Math.sin(rad115) * (pw * 0.55);
  const dy = -Math.cos(rad115) * (ph * 0.65);
  const grad = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  grad.addColorStop(0, "#7A5A24");
  grad.addColorStop(0.28, "#C9A45C");
  grad.addColorStop(0.45, "#F3DC9A");
  grad.addColorStop(0.62, "#B58D45");
  grad.addColorStop(1, "#6E4F1F");
  ctx.fillStyle = grad;
  ctx.fillRect(px, py, pw, ph);

  // Horizontal brushed lines (1 high, white and black at .06)
  for (let y = py; y < py + ph; y += 2) {
    const row = BRUSHED_PATTERN_LINES[(y - py) % BRUSHED_PATTERN_LINES.length];
    if (!row) continue;
    ctx.fillStyle = row.color === "#FFFFFF" ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(px, y, pw, 1);
  }

  // Subtle top-left bevel highlight & bottom-right dark rim
  ctx.strokeStyle = "rgba(255, 240, 194, 0.45)";
  ctx.lineWidth = 2;
  roundRect(px + 1, py + 1, pw - 2, ph - 2, r - 1);
  ctx.stroke();

  // Two engraved rules inset 38 and 52 (2 wide #4A3312 + 1.5 highlight #FFF0C2 below)
  for (const inset of [38, 52]) {
    const rx = px + inset;
    const ry = py + inset;
    const rw = pw - inset * 2;
    const rh = ph - inset * 2;
    ctx.strokeStyle = "#FFF0C2";
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.5;
    roundRect(rx, ry + 1.8, rw, rh, 4);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#4A3312";
    ctx.lineWidth = 2;
    roundRect(rx, ry, rw, rh, 4);
    ctx.stroke();
  }

  // Four slotted screws radius 16, inset 80
  for (const s of SCREWS) {
    ctx.save();
    ctx.translate(s.cx, s.cy);
    ctx.beginPath();
    ctx.arc(0, 1.5, 16.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(22, 14, 3, 0.55)";
    ctx.fill();

    const sg = ctx.createRadialGradient(-5, -5, 1, 0, 0, 16);
    sg.addColorStop(0, "#FFF3C6");
    sg.addColorStop(0.45, "#D2AC62");
    sg.addColorStop(0.85, "#876428");
    sg.addColorStop(1, "#4B3310");
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fillStyle = sg;
    ctx.fill();

    ctx.rotate((s.angle * Math.PI) / 180);
    ctx.fillStyle = "rgba(255, 238, 184, 0.72)";
    ctx.fillRect(-13, 1.4, 26, 1.6);
    ctx.fillStyle = "#2E1E08";
    ctx.fillRect(-13, -1.6, 26, 3.2);
    ctx.restore();
  }

  // Engraved text cut into metal:
  // Lower edge highlight 0/2.5 #FFE9AE at .85 + Fill #3B270C + inner shadow 0/4 blur 3 #160E03
  applyCanvasTextFont(ctx, text);
  for (let i = 0; i < text.lines.length; i += 1) {
    const line = text.lines[i]!;
    const y = text.lineYs[i]!;

    ctx.save();
    ctx.fillStyle = "rgba(255, 233, 174, 0.85)";
    ctx.fillText(line, TEXT_OPTICAL_X, y + 2.5);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "#3B270C";
    ctx.fillText(line, TEXT_OPTICAL_X, y);
    // Crisp upper interior recess line simulating inner shadow 0/4 #160E03
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = "#160E03";
    ctx.lineWidth = Math.max(1.5, text.fontSize * 0.012);
    ctx.strokeText(line, TEXT_OPTICAL_X, y - 0.8);
    ctx.restore();
  }

  ctx.restore();
}

export const goldenEngravedStyle: TitleStyleDefinition = {
  id: "golden-engraved",
  grainOpacity: 0.04,
  introDurationMs: 1650,
  fallbackBg: "#24160F",

  buildStaticBackdropSvg: buildWalnutStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid, pointer }) {
    // Intro: plate fades in & scales 1.03 -> 1 (900ms, enter)
    const introP = isStill ? 1 : easeEnter(clamp01(elapsedMs / 900));
    const plateOpacity = introP;
    const plateScale = 1 + 0.03 * (1 - introP);

    // Specular sweep: 220-wide band at 20deg sweeps L->R once (1400ms, write), repeats every 7s at half strength
    let sweepProgress = -1;
    let sweepStrength = 0;
    if (!isStill) {
      if (elapsedMs >= 200 && elapsedMs <= 1600) {
        sweepProgress = easeWrite(clamp01((elapsedMs - 200) / 1400));
        sweepStrength = 0.58;
      } else if (elapsedMs > 1600) {
        const idleElapsed = elapsedMs - 1600;
        const cyclePos = idleElapsed % 7000;
        if (cyclePos >= 5600) {
          sweepProgress = easeWrite(clamp01((cyclePos - 5600) / 1400));
          sweepStrength = 0.29; // half strength
        }
      }
    }

    const sweepX = sweepProgress >= 0 ? -180 + sweepProgress * 1960 : -500;

    // Hover / tilt: highlight follows pointer; plate rotates at most 3 deg
    const tiltX = pointer.active && !isStill ? -pointer.ny * 3 : 0;
    const tiltY = pointer.active && !isStill ? pointer.nx * 3 : 0;
    const ptrLightX = 800 + (pointer.active ? pointer.nx * 520 : -140);
    const ptrLightY = 500 + (pointer.active ? pointer.ny * 260 : -110);

    const plateTransform =
      tiltX !== 0 || tiltY !== 0 || plateScale !== 1
        ? {
            transform: `perspective(1800px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) scale(${plateScale.toFixed(4)})`,
            transformOrigin: "800px 500px",
          }
        : undefined;

    const gradId = `${uid}_brass`;
    const shadowId = `${uid}_drop`;
    const clipId = `${uid}_clip`;
    const brushId = `${uid}_brush`;
    const screwGradId = `${uid}_screw`;
    const engraveFilterId = `${uid}_engrave`;
    const sweepGradId = `${uid}_sweep`;
    const ptrGradId = `${uid}_ptr`;

    return (
      <>
        <defs>
          {/* Brass gradient at 115°: #7A5A24 0%, #C9A45C 28%, #F3DC9A 45%, #B58D45 62%, #6E4F1F 100% */}
          <linearGradient id={gradId} x1="4.7%" y1="28.9%" x2="95.3%" y2="71.1%">
            <stop offset="0%" stopColor="#7A5A24" />
            <stop offset="28%" stopColor="#C9A45C" />
            <stop offset="45%" stopColor="#F3DC9A" />
            <stop offset="62%" stopColor="#B58D45" />
            <stop offset="100%" stopColor="#6E4F1F" />
          </linearGradient>

          {/* Drop shadow 0/24, blur 48, #0D0705 at .7 */}
          <filter id={shadowId} x="-15%" y="-15%" width="130%" height="145%">
            <feDropShadow
              dx="0"
              dy="24"
              stdDeviation="24"
              floodColor="#0D0705"
              floodOpacity="0.7"
            />
          </filter>

          <clipPath id={clipId}>
            <rect x="150" y="150" width="1300" height="700" rx="10" ry="10" />
          </clipPath>

          {/* Horizontal brushed lines: 1 high, white and black at .06 */}
          <pattern id={brushId} width="1300" height="48" patternUnits="userSpaceOnUse">
            {BRUSHED_PATTERN_LINES.map((row) => (
              <rect
                key={row.y}
                x="0"
                y={row.y}
                width="1300"
                height="1"
                fill={row.color}
                fillOpacity={row.opacity}
              />
            ))}
          </pattern>

          {/* Radial metal screw gradient (top-left light) */}
          <radialGradient id={screwGradId} cx="32%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#FFF5CC" />
            <stop offset="38%" stopColor="#D8B368" />
            <stop offset="78%" stopColor="#8A6629" />
            <stop offset="100%" stopColor="#46300E" />
          </radialGradient>

          {/* True inner shadow 0/4 blur 3 #160E03 with 25% padding so dots/diacritics never clip */}
          <filter id={engraveFilterId} x="-25%" y="-25%" width="150%" height="150%">
            <feFlood floodColor="#160E03" floodOpacity="0.92" result="flood" />
            <feComposite in="flood" in2="SourceAlpha" operator="out" result="inv" />
            <feGaussianBlur in="inv" stdDeviation="1.6" result="blur" />
            <feOffset in="blur" dx="0" dy="4" result="offset" />
            <feComposite in="offset" in2="SourceAlpha" operator="in" result="innerShadow" />
            <feMerge>
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="innerShadow" />
            </feMerge>
          </filter>

          {/* 220-wide soft specular sweep gradient */}
          <linearGradient id={sweepGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFF6D6" stopOpacity="0" />
            <stop offset="45%" stopColor="#FFF6D6" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFF6D6" stopOpacity="0" />
          </linearGradient>

          {/* Pointer-following subtle highlight */}
          <radialGradient
            id={ptrGradId}
            cx={ptrLightX}
            cy={ptrLightY}
            r="520"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFF7DB" stopOpacity={pointer.active ? 0.34 : 0.14} />
            <stop offset="55%" stopColor="#F3DC9A" stopOpacity={pointer.active ? 0.12 : 0.04} />
            <stop offset="100%" stopColor="#F3DC9A" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g opacity={plateOpacity} style={plateTransform}>
          {/* Plate base with walnut-tinted drop shadow */}
          <rect
            x="150"
            y="150"
            width="1300"
            height="700"
            rx="10"
            ry="10"
            fill={`url(#${gradId})`}
            filter={`url(#${shadowId})`}
          />

          {/* Clipped plate contents */}
          <g clipPath={`url(#${clipId})`}>
            {/* Horizontal brushed brass texture */}
            <rect x="150" y="150" width="1300" height="700" fill={`url(#${brushId})`} />

            {/* Subtle top-left bevel sheen & bottom-right brass edge depth */}
            <rect
              x="151"
              y="151"
              width="1298"
              height="698"
              rx="9"
              ry="9"
              fill="none"
              stroke="#FFF2C6"
              strokeOpacity="0.48"
              strokeWidth="2"
            />
            <rect
              x="152"
              y="152"
              width="1296"
              height="696"
              rx="8"
              ry="8"
              fill="none"
              stroke="#4A3312"
              strokeOpacity="0.42"
              strokeWidth="2"
            />

            {/* Pointer-following / top-left ambient specular highlight */}
            <rect
              x="150"
              y="150"
              width="1300"
              height="700"
              fill={`url(#${ptrGradId})`}
              style={{ mixBlendMode: "screen" }}
            />

            {/* Two engraved rules inset 38 and 52 (2 wide #4A3312 + 1.5 highlight #FFF0C2 below) */}
            {[38, 52].map((inset) => (
              <g key={inset}>
                <rect
                  x={150 + inset}
                  y={150 + inset + 1.6}
                  width={1300 - inset * 2}
                  height={700 - inset * 2}
                  rx="4"
                  ry="4"
                  fill="none"
                  stroke="#FFF0C2"
                  strokeOpacity="0.82"
                  strokeWidth="1.5"
                />
                <rect
                  x={150 + inset}
                  y={150 + inset}
                  width={1300 - inset * 2}
                  height={700 - inset * 2}
                  rx="4"
                  ry="4"
                  fill="none"
                  stroke="#4A3312"
                  strokeWidth="2"
                />
              </g>
            ))}

            {/* Four slotted screws radius 16, inset 80, slots at different angles */}
            {SCREWS.map((s, idx) => (
              <g key={idx} transform={`translate(${s.cx} ${s.cy})`}>
                {/* Countersunk seat shadow */}
                <circle cx="0" cy="1.5" r="17.2" fill="#2A1B08" fillOpacity="0.58" />
                <circle cx="-0.5" cy="-0.5" r="16.5" fill="#FFF0C2" fillOpacity="0.32" />
                {/* Screw head */}
                <circle cx="0" cy="0" r="16" fill={`url(#${screwGradId})`} stroke="#4A3312" strokeWidth="1" />
                {/* Machined slot at unique angle */}
                <g transform={`rotate(${s.angle})`}>
                  <rect x="-13.5" y="1.4" width="27" height="1.5" rx="0.6" fill="#FFE9AE" fillOpacity="0.72" />
                  <rect x="-13.5" y="-1.7" width="27" height="3.2" rx="0.9" fill="#2B1B07" />
                </g>
              </g>
            ))}

            {/* Text cut into metal: lower edge highlight 0/2.5 #FFE9AE @ .85 + fill #3B270C + inner shadow */}
            <StageSvgText
              fitted={text}
              dy={2.5}
              fill="#FFE9AE"
              fillOpacity={0.85}
            />
            <g filter={`url(#${engraveFilterId})`}>
              <StageSvgText fitted={text} fill="#3B270C" />
            </g>

            {/* 220-wide soft specular band at 20°, clipped to plate, blend screen */}
            {sweepProgress >= 0 && sweepStrength > 0 && (
              <g
                transform={`translate(${sweepX.toFixed(1)} 500) rotate(20)`}
                opacity={sweepStrength}
                style={{ mixBlendMode: "screen" }}
              >
                <rect x="-110" y="-650" width="220" height="1300" fill={`url(#${sweepGradId})`} />
              </g>
            )}
          </g>
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    drawBrassPlateCanvas(ctx, text);
  },
};
