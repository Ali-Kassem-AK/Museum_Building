import { clamp01, easeEnter, easeWrite } from "../easing.js";
import { createStyleRng, randRange } from "../prng.js";
import { StageSvgText, applyCanvasTextFont } from "../svgText.js";
import { STAGE_H, STAGE_W, TEXT_OPTICAL_X, type FittedStageText } from "../textLayout.js";
import type { TitleStyleDefinition } from "../types.js";

// Deterministic irregular deckled edge path for the 1240 x 760 cotton sheet (centered at 800, 500)
const DECKLED_SHEET_PATH: string = (() => {
  const rng = createStyleRng("handwritten-ink", "deckled-edge");
  const x0 = 180;
  const y0 = 120;
  const w = 1240;
  const h = 760;
  const step = 18;
  const pts: [number, number][] = [];

  // Top edge (left -> right)
  for (let x = x0; x <= x0 + w; x += step) {
    pts.push([x, y0 + randRange(rng, -2.6, 2.6)]);
  }
  // Right edge (top -> bottom)
  for (let y = y0 + step; y <= y0 + h; y += step) {
    pts.push([x0 + w + randRange(rng, -2.6, 2.6), y]);
  }
  // Bottom edge (right -> left)
  for (let x = x0 + w - step; x >= x0; x -= step) {
    pts.push([x, y0 + h + randRange(rng, -2.6, 2.6)]);
  }
  // Left edge (bottom -> top)
  for (let y = y0 + h - step; y > y0; y -= step) {
    pts.push([x0 + randRange(rng, -2.6, 2.6), y]);
  }

  return (
    `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)} ` +
    pts
      .slice(1)
      .map(([x, y]) => `L ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(" ") +
    " Z"
  );
})();

function buildLinenDeskStaticSvg(): string {
  const rng = createStyleRng("handwritten-ink", "linen-desk");
  const weaveLines: string[] = [];
  // Fine horizontal & vertical linen weave threads with organic slub variations
  for (let y = 0; y < STAGE_H; y += 7) {
    const col = y % 14 === 0 ? "#776758" : "#9E8D7C";
    const op = randRange(rng, 0.08, 0.2).toFixed(3);
    weaveLines.push(
      `<line x1="0" y1="${y}" x2="${STAGE_W}" y2="${y}" stroke="${col}" stroke-width="${randRange(rng, 0.8, 1.8).toFixed(1)}" stroke-opacity="${op}" />`,
    );
  }
  for (let x = 0; x < STAGE_W; x += 7) {
    const col = x % 14 === 0 ? "#756556" : "#A29180";
    const op = randRange(rng, 0.07, 0.18).toFixed(3);
    weaveLines.push(
      `<line x1="${x}" y1="0" x2="${x}" y2="${STAGE_H}" stroke="${col}" stroke-width="${randRange(rng, 0.8, 1.7).toFixed(1)}" stroke-opacity="${op}" />`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
  <defs>
    <radialGradient id="hi_deskLight" cx="24%" cy="18%" r="82%">
      <stop offset="0%" stop-color="#9E8D7D" />
      <stop offset="55%" stop-color="#8C7B6B" />
      <stop offset="100%" stop-color="#6F6052" />
    </radialGradient>
    <radialGradient id="hi_deskVig" cx="50%" cy="50%" r="72%">
      <stop offset="40%" stop-color="#3E3328" stop-opacity="0" />
      <stop offset="100%" stop-color="#3E3328" stop-opacity="0.38" />
    </radialGradient>
  </defs>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#hi_deskLight)" />
  <g>${weaveLines.join("")}</g>
  <rect width="${STAGE_W}" height="${STAGE_H}" fill="url(#hi_deskVig)" />
</svg>`;
}

// 9 translucent pressed petals (#B5657A) arranged organically on a dried sprig (#7C7A4B) in lower-right corner
const PRESSED_PETALS: readonly { cx: number; cy: number; rx: number; ry: number; rot: number; op: number }[] = [
  // Primary blossom (5 petals)
  { cx: 1254, cy: 718, rx: 22, ry: 12, rot: -62, op: 0.62 },
  { cx: 1277, cy: 719, rx: 21, ry: 11.5, rot: -12, op: 0.56 },
  { cx: 1280, cy: 738, rx: 22, ry: 12, rot: 46, op: 0.64 },
  { cx: 1258, cy: 747, rx: 20, ry: 11, rot: 112, op: 0.58 },
  { cx: 1244, cy: 733, rx: 20, ry: 11, rot: 168, op: 0.6 },
  // Secondary small blossom (4 petals)
  { cx: 1326, cy: 760, rx: 16, ry: 9, rot: -45, op: 0.6 },
  { cx: 1341, cy: 771, rx: 16, ry: 8.5, rot: 22, op: 0.54 },
  { cx: 1328, cy: 785, rx: 15, ry: 8.5, rot: 95, op: 0.62 },
  { cx: 1312, cy: 773, rx: 15, ry: 8.5, rot: 156, op: 0.57 },
];

function getFlourishGeometry(text: FittedStageText) {
  const halfW = Math.min(360, Math.max(150, text.measuredWidth * 0.36));
  const lastY = text.lineYs[text.lineYs.length - 1] ?? 490;
  const y = Math.min(770, lastY + text.fontSize * (text.isArabic ? 0.58 : 0.46));
  const x0 = TEXT_OPTICAL_X - halfW;
  const x1 = TEXT_OPTICAL_X + halfW;
  // Graceful fountain-pen calligraphic underline flourish + tiny dot at trailing tip
  const path = text.isArabic
    ? `M ${x1.toFixed(0)} ${(y + 2).toFixed(0)} C ${(x1 - halfW * 0.45).toFixed(0)} ${(y - 14).toFixed(0)}, ${(TEXT_OPTICAL_X + 45).toFixed(0)} ${(y + 18).toFixed(0)}, ${TEXT_OPTICAL_X} ${(y + 3).toFixed(0)} C ${(TEXT_OPTICAL_X - 55).toFixed(0)} ${(y - 12).toFixed(0)}, ${(x0 + halfW * 0.35).toFixed(0)} ${(y + 14).toFixed(0)}, ${x0.toFixed(0)} ${(y - 1).toFixed(0)}`
    : `M ${x0.toFixed(0)} ${(y + 2).toFixed(0)} C ${(x0 + halfW * 0.45).toFixed(0)} ${(y - 14).toFixed(0)}, ${(TEXT_OPTICAL_X - 45).toFixed(0)} ${(y + 18).toFixed(0)}, ${TEXT_OPTICAL_X} ${(y + 3).toFixed(0)} C ${(TEXT_OPTICAL_X + 55).toFixed(0)} ${(y - 12).toFixed(0)}, ${(x1 - halfW * 0.35).toFixed(0)} ${(y + 14).toFixed(0)}, ${x1.toFixed(0)} ${(y - 1).toFixed(0)}`;
  const dotX = text.isArabic ? x0 - 22 : x1 + 22;
  const dotY = y - 1;
  return { path, dotX, dotY, approxLen: halfW * 2.3 };
}

function drawPressedFlowerSvg() {
  return (
    <g>
      {/* Subtle contact shadow under pressed sprig */}
      <g transform="translate(3 4)" opacity="0.16">
        <path
          d="M 1164 824 C 1205 796, 1236 764, 1264 734 M 1228 776 C 1268 774, 1300 770, 1326 772"
          fill="none"
          stroke="#4A3F34"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </g>

      {/* Thin dried stem #7C7A4B + tiny side sprig & two narrow pressed leaves */}
      <path
        d="M 1164 824 C 1205 796, 1236 764, 1264 734"
        fill="none"
        stroke="#7C7A4B"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M 1228 776 C 1268 774, 1300 770, 1326 772"
        fill="none"
        stroke="#7C7A4B"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M 1206 792 C 1192 775, 1185 758, 1196 752 C 1208 756, 1212 776, 1206 792 Z"
        fill="#7C7A4B"
        fillOpacity="0.68"
      />
      <path
        d="M 1248 775 C 1264 794, 1272 806, 1262 813 C 1250 808, 1244 791, 1248 775 Z"
        fill="#7C7A4B"
        fillOpacity="0.62"
      />

      {/* 9 translucent pressed petals #B5657A */}
      {PRESSED_PETALS.map((p, i) => (
        <g key={i} transform={`translate(${p.cx} ${p.cy}) rotate(${p.rot})`}>
          <ellipse
            cx="0"
            cy="0"
            rx={p.rx}
            ry={p.ry}
            fill="#B5657A"
            fillOpacity={p.op}
            stroke="#944B5E"
            strokeWidth="0.9"
            strokeOpacity="0.4"
          />
          <line x1={-p.rx * 0.55} y1="0" x2={p.rx * 0.45} y2="0" stroke="#8C4255" strokeWidth="0.7" strokeOpacity="0.32" />
        </g>
      ))}
      {/* Dried flower centers */}
      <circle cx="1262" cy="732" r="5.5" fill="#7D563A" fillOpacity="0.78" />
      <circle cx="1327" cy="772" r="4.2" fill="#7D563A" fillOpacity="0.75" />

      {/* Semi-transparent strip of matte tape holding the stem */}
      <g transform="translate(1210 788) rotate(48)">
        <polygon
          points="-62,-16 -58,-9 -62,-2 -59,6 -62,16 61,16 58,7 62,0 58,-8 62,-16"
          fill="#DDD1BA"
          fillOpacity="0.62"
          stroke="#C2B397"
          strokeWidth="1.2"
          strokeOpacity="0.72"
        />
        <line x1="-54" y1="-12" x2="54" y2="-12" stroke="#FFFFFF" strokeOpacity="0.52" strokeWidth="1.5" />
      </g>
    </g>
  );
}

export const handwrittenInkStyle: TitleStyleDefinition = {
  id: "handwritten-ink",
  grainOpacity: 0.12,
  introDurationMs: 2800,
  fallbackBg: "#8C7B6B",

  buildStaticBackdropSvg: buildLinenDeskStaticSvg,

  renderSvgLayer({ text, elapsedMs, isStill, uid }) {
    // Intro: sheet slides up 40 and settles (800ms, enter)
    const sheetP = isStill ? 1 : easeEnter(clamp01(elapsedMs / 800));
    const sheetSlideY = 40 * (1 - sheetP);

    // Text revealed by soft-edged mask (2200ms, write), starting at 260ms
    const writeStart = 260;
    const writeDur = 2200;
    const writeP = isStill ? 1 : easeWrite(clamp01((elapsedMs - writeStart) / writeDur));

    // Wet sheen at leading edge dries over 900ms after the pen passes
    const wetSheenActive = !isStill && elapsedMs >= writeStart && elapsedMs <= writeStart + writeDur + 900;
    const wetDryFactor =
      elapsedMs > writeStart + writeDur
        ? clamp01(1 - (elapsedMs - (writeStart + writeDur)) / 900)
        : clamp01((elapsedMs - writeStart) / 240);

    // Thin flourish draws underneath, then one small ink dot
    const flourishP = isStill ? 1 : easeWrite(clamp01((elapsedMs - 2460) / 420));
    const dotP = isStill ? 1 : easeEnter(clamp01((elapsedMs - 2840) / 200));

    // Idle: light on paper shifts by 3% over 8s
    const lightShift = isStill ? 0 : Math.sin(((elapsedMs % 8000) / 8000) * Math.PI * 2) * 0.03;

    const flourish = getFlourishGeometry(text);
    const box = text.maskRect;
    const revealW = box.width * writeP;
    const revealX = text.isArabic ? box.x + (box.width - revealW) : box.x;
    const leadingEdgeX = text.isArabic ? revealX : revealX + revealW;

    const shadowTightId = `${uid}_shT`;
    const paperGradId = `${uid}_paper`;
    const inkFilterId = `${uid}_ink`;
    const softMaskId = `${uid}_smask`;
    const maskGradId = `${uid}_mgrad`;
    const wetGradId = `${uid}_wet`;

    return (
      <>
        <defs>
          {/* Two-layer paper shadow (tight + wide), desk-tinted #463A2E */}
          <filter id={shadowTightId} x="-12%" y="-14%" width="128%" height="136%">
            <feDropShadow dx="4" dy="7" stdDeviation="4.5" floodColor="#463A2E" floodOpacity="0.34" result="tight" />
            <feDropShadow dx="14" dy="26" stdDeviation="22" floodColor="#3A2F24" floodOpacity="0.38" />
          </filter>

          {/* Warm cotton paper gradient with top-left light */}
          <linearGradient id={paperGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FDF9F0" />
            <stop offset="52%" stopColor="#FBF6EA" />
            <stop offset="100%" stopColor="#F2E9D7" />
          </linearGradient>

          {/* Fountain-pen ink: 1.5 bleed + darker #131B36 pooling at stroke edges (25% padded!) */}
          <filter id={inkFilterId} x="-25%" y="-25%" width="150%" height="150%">
            {/* Slight 1.5 paper fiber bleed */}
            <feGaussianBlur in="SourceGraphic" stdDeviation="0.85" result="bleed" />
            {/* Edge pooling effect */}
            <feMorphology in="SourceAlpha" operator="erode" radius="1.4" result="inner" />
            <feComposite in="SourceAlpha" in2="inner" operator="out" result="edgeRing" />
            <feFlood floodColor="#131B36" floodOpacity="0.72" result="poolColor" />
            <feComposite in="poolColor" in2="edgeRing" operator="in" result="pooledEdges" />
            <feMerge>
              <feMergeNode in="bleed" />
              <feMergeNode in="SourceGraphic" />
              <feMergeNode in="pooledEdges" />
            </feMerge>
          </filter>

          {/* Soft-edged writing reveal gradient */}
          <linearGradient id={maskGradId} x1={text.isArabic ? "100%" : "0%"} y1="0%" x2={text.isArabic ? "0%" : "100%"} y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="88%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>

          <mask id={softMaskId}>
            <rect
              x={text.isArabic ? revealX - 28 : box.x}
              y={box.y}
              width={Math.max(0, revealW + 28)}
              height={box.height}
              fill={`url(#${maskGradId})`}
            />
          </mask>

          {/* Wet ink sheen band at leading edge */}
          <radialGradient
            id={wetGradId}
            cx={leadingEdgeX}
            cy={text.lineYs[0] ?? 490}
            r="140"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#B8CEF8" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#7A96D4" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#7A96D4" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Cotton sheet rotated -1.5° sliding up 40 on intro */}
        <g
          transform={`translate(0 ${sheetSlideY.toFixed(2)}) rotate(-1.5 800 500)`}
          opacity={0.35 + 0.65 * sheetP}
        >
          {/* Wide soft shadow + tight contact shadow + deckled cotton paper */}
          <path d={DECKLED_SHEET_PATH} fill={`url(#${paperGradId})`} filter={`url(#${shadowTightId})`} />

          {/* Subtle warm top-left paper light modulation (±3% over 8s idle) */}
          <path
            d={DECKLED_SHEET_PATH}
            fill={lightShift >= 0 ? "#FFFFFF" : "#6E5A44"}
            fillOpacity={Math.abs(lightShift)}
          />

          {/* Subtle deckled paper edge highlight */}
          <path d={DECKLED_SHEET_PATH} fill="none" stroke="#E5DAC5" strokeWidth="1.2" strokeOpacity="0.7" />

          {/* Dried pressed-flower sprig across lower right corner, held by semi-transparent tape */}
          {drawPressedFlowerSvg()}

          {/* Fountain-pen ink text (#1F2A4D, #131B36 edge pooling, 1.5 bleed) */}
          <g mask={isStill ? undefined : `url(#${softMaskId})`}>
            <g filter={`url(#${inkFilterId})`}>
              <StageSvgText fitted={text} fill="#1F2A4D" />
            </g>
            {/* Wet ink specular sheen at leading edge drying over 900ms */}
            {wetSheenActive && wetDryFactor > 0.01 && (
              <g opacity={wetDryFactor} style={{ mixBlendMode: "screen" }}>
                <StageSvgText fitted={text} fill={`url(#${wetGradId})`} />
              </g>
            )}
          </g>

          {/* Thin flourish underneath + one small ink dot */}
          {flourishP > 0 && (
            <path
              d={flourish.path}
              fill="none"
              stroke="#1F2A4D"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={flourish.approxLen}
              strokeDashoffset={flourish.approxLen * (1 - flourishP)}
              opacity="0.88"
            />
          )}
          {dotP > 0 && (
            <circle
              cx={flourish.dotX}
              cy={flourish.dotY}
              r={4.2 * dotP}
              fill="#131B36"
              opacity={dotP}
            />
          )}
        </g>
      </>
    );
  },

  drawCanvasForeground(ctx, text) {
    const flourish = getFlourishGeometry(text);
    ctx.save();
    ctx.translate(800, 500);
    ctx.rotate((-1.5 * Math.PI) / 180);
    ctx.translate(-800, -500);

    // Cotton paper sheet with shadow
    if (typeof Path2D !== "undefined") {
      const sheet = new Path2D(DECKLED_SHEET_PATH);
      ctx.save();
      ctx.shadowColor = "rgba(58, 47, 36, 0.38)";
      ctx.shadowOffsetX = 12;
      ctx.shadowOffsetY = 22;
      ctx.shadowBlur = 32;
      ctx.fillStyle = "#FBF6EA";
      ctx.fill(sheet);
      ctx.restore();
    } else {
      ctx.fillStyle = "#FBF6EA";
      ctx.fillRect(180, 120, 1240, 760);
    }

    // Pressed flower sprig & petals
    ctx.save();
    ctx.strokeStyle = "#7C7A4B";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(1164, 824);
    ctx.quadraticCurveTo(1220, 780, 1264, 734);
    ctx.stroke();
    for (const p of PRESSED_PETALS) {
      ctx.save();
      ctx.translate(p.cx, p.cy);
      ctx.rotate((p.rot * Math.PI) / 180);
      ctx.fillStyle = `rgba(181, 101, 122, ${p.op})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // Ink text (#1F2A4D + subtle bleed)
    applyCanvasTextFont(ctx, text);
    ctx.save();
    ctx.shadowColor = "rgba(19, 27, 54, 0.3)";
    ctx.shadowBlur = 2;
    ctx.fillStyle = "#1F2A4D";
    for (let i = 0; i < text.lines.length; i += 1) {
      ctx.fillText(text.lines[i]!, TEXT_OPTICAL_X, text.lineYs[i]!);
    }
    ctx.restore();

    // Flourish & dot
    if (typeof Path2D !== "undefined") {
      ctx.strokeStyle = "#1F2A4D";
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.stroke(new Path2D(flourish.path));
    }
    ctx.fillStyle = "#131B36";
    ctx.beginPath();
    ctx.arc(flourish.dotX, flourish.dotY, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  },
};
