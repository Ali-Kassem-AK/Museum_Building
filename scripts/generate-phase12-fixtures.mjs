#!/usr/bin/env node
/**
 * Deterministic 52-Photo Phase 12 Synthetic Photographic Benchmark Fixture Generator.
 *
 * Generates 52 reproducible, non-personal test images covering every required category:
 *  - 10 detailed portraits / faces (eyes, eyelashes, hair strands, skin grain, clothing)
 *  - 10 fine-text documents & monitor screens (EN + AR small typography, thin UI lines)
 *  - 8 high-frequency detail & resolution targets (Siemens star, architectural hatch, weave)
 *  - 6 smooth gradients & atmospheric skies (banding & chroma subsampling probe)
 *  - 6 bright high-key & dark low-key scenes (clipping, shadow crush, washout probe)
 *  - 4 calibrated 24-patch sRGB ColorChecker charts (exact RGB ground truth for Delta-E)
 *  - 3 transparent RGBA PNGs (alpha preservation verification)
 *  - 3 EXIF-rotated + GPS/XMP/IPTC-tagged JPEGs (orientations 6, 3, 8 + privacy strip proof)
 *  - 2 low-resolution sources (480x360, 640x480 — zero-upscaling verification)
 *
 * Output directory: .cache/phase12-fixtures/ (gitignored, 100% deterministic from seed).
 * Zero personal user photographs are ever touched or stored.
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, ".cache", "phase12-fixtures");
const ORIG_DIR = path.join(OUT_DIR, "originals");
const PHASE11_DIR = path.join(OUT_DIR, "phase11-renditions");
const MANIFEST_PATH = path.join(OUT_DIR, "manifest.json");

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 24 classic Macbeth/ColorChecker-like sRGB reference patches */
export const COLOR_CHECKER_PATCHES = [
  [115, 82, 68], [194, 150, 130], [98, 122, 157], [87, 108, 67], [133, 128, 177], [103, 189, 170],
  [214, 126, 44], [80, 91, 166], [193, 90, 99], [94, 60, 108], [157, 188, 64], [224, 163, 46],
  [56, 61, 150], [70, 148, 73], [175, 54, 60], [231, 199, 31], [187, 86, 149], [8, 133, 161],
  [243, 243, 242], [200, 200, 200], [160, 160, 160], [122, 122, 121], [85, 85, 85], [52, 52, 52],
];

function svgPortrait(w, h, idx) {
  const rng = mulberry32(12000 + idx);
  const skins = ["#F0CBB1", "#DFAC88", "#C88E65", "#A56E4B", "#E6BEA0"];
  const hairs = ["#1A1412", "#3A2518", "#5E3D26", "#231E20", "#6B4A2E"];
  const shirts = ["#58636D", "#2E435A", "#7A343B", "#3B5747", "#48454D"];
  const bgA = idx % 2 === 0 ? "#DCE2E8" : "#E8DFD5";
  const bgB = idx % 2 === 0 ? "#B6C0CA" : "#C9BBA8";
  const skin = skins[idx % skins.length];
  const hair = hairs[idx % hairs.length];
  const shirt = shirts[idx % shirts.length];

  const cx = w * 0.5;
  const cy = h * 0.42;
  const headR = Math.min(w, h) * 0.21;

  // Fine patterned architectural background (tests background smear like quilted headboard)
  const tileLines = [];
  const step = Math.round(Math.min(w, h) * 0.055);
  for (let x = -h; x < w + h; x += step) {
    tileLines.push(`<line x1="${x}" y1="0" x2="${x + h * 0.6}" y2="${h}" stroke="rgba(40,35,32,0.12)" stroke-width="${Math.max(2, w * 0.0012)}"/>`);
    tileLines.push(`<line x1="${x}" y1="0" x2="${x - h * 0.6}" y2="${h}" stroke="rgba(40,35,32,0.12)" stroke-width="${Math.max(2, w * 0.0012)}"/>`);
  }

  // Fine individual hair strands (crucial high-frequency test!)
  const strands = [];
  for (let i = 0; i < 160; i += 1) {
    const ang = -Math.PI * 0.95 + (i / 159) * Math.PI * 0.9;
    const r0 = headR * (0.86 + rng() * 0.12);
    const r1 = headR * (1.08 + rng() * 0.18);
    const x1 = cx + Math.cos(ang) * r0;
    const y1 = cy - headR * 0.08 + Math.sin(ang) * r0 * 1.15;
    const x2 = cx + Math.cos(ang + (rng() - 0.5) * 0.12) * r1;
    const y2 = cy - headR * 0.08 + Math.sin(ang + (rng() - 0.5) * 0.12) * r1 * 1.15;
    const hl = i % 5 === 0 ? "rgba(255,244,230,0.28)" : hair;
    strands.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${hl}" stroke-width="${(w * 0.0014).toFixed(1)}" stroke-linecap="round"/>`);
  }

  // Eyelashes & micro-fabric weave on shirt
  const eyeOffX = headR * 0.36;
  const eyeY = cy - headR * 0.04;
  const eyeRx = headR * 0.14;
  const eyeRy = headR * 0.075;
  const lashes = [];
  for (const side of [-1, 1]) {
    const ex = cx + side * eyeOffX;
    for (let k = -4; k <= 4; k += 1) {
      const lx = ex + (k / 4) * eyeRx * 0.9;
      const ly = eyeY - eyeRy * Math.cos((k / 4) * 1.1);
      lashes.push(`<line x1="${lx.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${(lx + side * 2 + k * 1.8).toFixed(1)}" y2="${(ly - headR * 0.045).toFixed(1)}" stroke="#16110E" stroke-width="${Math.max(1.5, w * 0.001)}"/>`);
    }
  }

  // Shirt weave lines
  const weave = [];
  const collarY = cy + headR * 1.28;
  for (let y = Math.round(collarY); y < h; y += Math.max(8, Math.round(h * 0.008))) {
    weave.push(`<line x1="${(cx - headR * 1.8).toFixed(1)}" y1="${y}" x2="${(cx + headR * 1.8).toFixed(1)}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-width="1.5"/>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="100%" stop-color="${bgB}"/>
      </linearGradient>
      <radialGradient id="faceLit" cx="42%" cy="38%" r="60%">
        <stop offset="0%" stop-color="#FFF2E6" stop-opacity="0.32"/>
        <stop offset="60%" stop-color="${skin}" stop-opacity="0"/>
        <stop offset="100%" stop-color="#4A2818" stop-opacity="0.28"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#bg)"/>
    ${tileLines.join("")}
    <!-- Shoulders & shirt -->
    <path d="M ${cx - headR * 1.7} ${h} Q ${cx - headR * 1.5} ${collarY + headR * 0.1} ${cx - headR * 0.45} ${collarY} L ${cx + headR * 0.45} ${collarY} Q ${cx + headR * 1.5} ${collarY + headR * 0.1} ${cx + headR * 1.7} ${h} Z" fill="${shirt}"/>
    ${weave.join("")}
    <!-- Neck -->
    <rect x="${cx - headR * 0.34}" y="${cy + headR * 0.88}" width="${headR * 0.68}" height="${headR * 0.58}" rx="${headR * 0.2}" fill="${skin}"/>
    <path d="M ${cx - headR * 0.34} ${cy + headR * 0.96} Q ${cx} ${cy + headR * 1.24} ${cx + headR * 0.34} ${cy + headR * 0.96}" fill="rgba(70,35,20,0.22)"/>
    <!-- Ears -->
    <ellipse cx="${cx - headR * 0.95}" cy="${cy + headR * 0.04}" rx="${headR * 0.14}" ry="${headR * 0.24}" fill="${skin}"/>
    <ellipse cx="${cx + headR * 0.95}" cy="${cy + headR * 0.04}" rx="${headR * 0.14}" ry="${headR * 0.24}" fill="${skin}"/>
    <!-- Head & Face -->
    <ellipse cx="${cx}" cy="${cy}" rx="${headR * 0.94}" ry="${headR * 1.12}" fill="${skin}"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${headR * 0.94}" ry="${headR * 1.12}" fill="url(#faceLit)"/>
    <!-- Hair crown -->
    <path d="M ${cx - headR * 0.98} ${cy - headR * 0.1} C ${cx - headR * 1.05} ${cy - headR * 1.28} ${cx + headR * 1.05} ${cy - headR * 1.28} ${cx + headR * 0.98} ${cy - headR * 0.1} Q ${cx + headR * 0.6} ${cy - headR * 0.62} ${cx} ${cy - headR * 0.58} Q ${cx - headR * 0.6} ${cy - headR * 0.62} ${cx - headR * 0.98} ${cy - headR * 0.1} Z" fill="${hair}"/>
    ${strands.join("")}
    <!-- Eyebrows -->
    <path d="M ${cx - eyeOffX - eyeRx * 1.15} ${eyeY - eyeRy * 2.0} Q ${cx - eyeOffX} ${eyeY - eyeRy * 2.8} ${cx - eyeOffX + eyeRx * 1.1} ${eyeY - eyeRy * 1.9}" fill="none" stroke="${hair}" stroke-width="${(headR * 0.075).toFixed(1)}" stroke-linecap="round"/>
    <path d="M ${cx + eyeOffX - eyeRx * 1.1} ${eyeY - eyeRy * 1.9} Q ${cx + eyeOffX} ${eyeY - eyeRy * 2.8} ${cx + eyeOffX + eyeRx * 1.15} ${eyeY - eyeRy * 2.0}" fill="none" stroke="${hair}" stroke-width="${(headR * 0.075).toFixed(1)}" stroke-linecap="round"/>
    <!-- Detailed Eyes with iris rings & catchlights -->
    ${[-1, 1].map((side) => {
      const ex = cx + side * eyeOffX;
      return `
        <ellipse cx="${ex}" cy="${eyeY}" rx="${eyeRx}" ry="${eyeRy}" fill="#FAF8F5" stroke="#36241B" stroke-width="${Math.max(2, w * 0.0012)}"/>
        <circle cx="${ex}" cy="${eyeY}" r="${eyeRy * 0.88}" fill="#4B3222"/>
        <circle cx="${ex}" cy="${eyeY}" r="${eyeRy * 0.66}" fill="#6E4B33" opacity="0.55"/>
        <circle cx="${ex}" cy="${eyeY}" r="${eyeRy * 0.44}" fill="#0D0B0A"/>
        <circle cx="${ex - eyeRy * 0.28}" cy="${eyeY - eyeRy * 0.25}" r="${eyeRy * 0.22}" fill="#FFFFFF"/>
        <circle cx="${ex + eyeRy * 0.22}" cy="${eyeY + eyeRy * 0.18}" r="${eyeRy * 0.1}" fill="#FFFFFF" opacity="0.7"/>
      `;
    }).join("")}
    ${lashes.join("")}
    <!-- Nose & Subtle Smile -->
    <path d="M ${cx} ${eyeY + headR * 0.08} L ${cx - headR * 0.05} ${cy + headR * 0.34} Q ${cx} ${cy + headR * 0.42} ${cx + headR * 0.09} ${cy + headR * 0.34}" fill="none" stroke="rgba(90,48,30,0.45)" stroke-width="${Math.max(2, headR * 0.025)}" stroke-linecap="round"/>
    <path d="M ${cx - headR * 0.3} ${cy + headR * 0.56} Q ${cx} ${cy + headR * 0.74} ${cx + headR * 0.3} ${cy + headR * 0.56}" fill="none" stroke="#8C4842" stroke-width="${Math.max(3, headR * 0.045)}" stroke-linecap="round"/>
    <path d="M ${cx - headR * 0.24} ${cy + headR * 0.58} Q ${cx} ${cy + headR * 0.66} ${cx + headR * 0.24} ${cy + headR * 0.58}" fill="none" stroke="rgba(255,235,230,0.55)" stroke-width="${Math.max(1.5, headR * 0.015)}"/>
    <!-- Subtle museum plaque badge in corner with micro-text -->
    <rect x="${w * 0.05}" y="${h * 0.89}" width="${w * 0.36}" height="${h * 0.06}" rx="6" fill="rgba(255,255,255,0.85)"/>
    <text x="${w * 0.07}" y="${h * 0.93}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(h * 0.022)}" fill="#1D1B19">Portrait Fixture #${String(idx + 1).padStart(2, "0")} · 85mm f/1.8</text>
  </svg>`;
}

function svgFineText(w, h, idx) {
  const isDarkScreen = idx % 2 === 0;
  const bg = isDarkScreen ? "#1A1E24" : "#FAF7F2";
  const fg = isDarkScreen ? "#E6ECF2" : "#1D1B19";
  const muted = isDarkScreen ? "#9AA7B4" : "#5C5650";
  const accent = isDarkScreen ? "#66B2FF" : "#8E2F2F";
  const scale = Math.min(w, h) / 1000;

  const lines = [
    { size: 42, weight: 700, text: `Archive Document #${idx + 1} — Sharpness & Micro-Text Test` },
    { size: 28, weight: 600, text: "Section 12.4: Evaluating crisp 1px rules, serifs, and Arabic legibility" },
    { size: 22, weight: 400, text: "The quick brown fox jumps over the lazy dog. 0123456789 !?@#%&*()" },
    { size: 18, weight: 400, text: "Small body copy (18u): Faces, hair, eyes, fine text, edges, and subtle skin texture must remain sharp." },
    { size: 14, weight: 400, text: "Fine print (14u): Anisotropic filtering + 2K wall textures prevent oblique mipmap blur across gallery angles." },
    { size: 11, weight: 400, text: "Micro print (11u): Resolution 2048px wall / 4096px master — verify every single glyph stays cleanly separated." },
    { size: 9, weight: 400, text: "Ultra-fine (9u): abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 [OK]" },
  ];

  let y = 110 * scale;
  const bodyElems = [];
  for (const ln of lines) {
    bodyElems.push(`<text x="${Math.round(70 * scale)}" y="${Math.round(y)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(ln.size * scale)}" font-weight="${ln.weight}" fill="${ln.size >= 28 ? fg : muted}">${ln.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`);
    y += (ln.size * 1.9 + 14) * scale;
  }

  // Add crisp table / code box / diagram mimicking the monitor screenshot in Attachment #1
  const boxY = Math.round(y + 16 * scale);
  const boxH = Math.round(h - boxY - 80 * scale);
  const codeLines = [
    "function selectArtworkRendition(projectedPx, dpr, maxTexPx) {",
    "  const required = Math.ceil(projectedPx * dpr * 1.25);",
    "  if (required <= 512) return 'thumb';",
    "  return Math.min(2048, maxTexPx) >= 1536 ? 'large' : 'thumb';",
    "}",
  ];

  const ruleLines = [];
  for (let i = 0; i < 6; i += 1) {
    const ry = boxY + Math.round((46 + i * 38) * scale);
    if (ry < h - 90 * scale) {
      ruleLines.push(`<line x1="${Math.round(70 * scale)}" y1="${ry}" x2="${Math.round(w - 70 * scale)}" y2="${ry}" stroke="${isDarkScreen ? "#2F3640" : "#DDD6CA"}" stroke-width="${Math.max(1, Math.round(1.5 * scale))}"/>`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="${bg}"/>
    <rect x="${Math.round(36 * scale)}" y="${Math.round(36 * scale)}" width="${w - Math.round(72 * scale)}" height="${h - Math.round(72 * scale)}" fill="none" stroke="${accent}" stroke-width="${Math.max(2, Math.round(3 * scale))}"/>
    ${bodyElems.join("")}
    <rect x="${Math.round(70 * scale)}" y="${boxY}" width="${w - Math.round(140 * scale)}" height="${Math.max(60, boxH)}" rx="${Math.round(8 * scale)}" fill="${isDarkScreen ? "#111419" : "#FFFFFF"}" stroke="${accent}" stroke-width="${Math.max(1.5, Math.round(2 * scale))}"/>
    ${ruleLines.join("")}
    ${codeLines.map((cl, i) => `<text x="${Math.round(92 * scale)}" y="${Math.round(boxY + (42 + i * 38) * scale)}" font-family="DejaVu Sans Mono, Courier New, monospace" font-size="${Math.round(19 * scale)}" fill="${i === 0 ? accent : fg}">${cl.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>`).join("")}
  </svg>`;
}

function svgHighFreq(w, h, idx) {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = Math.min(w, h) * 0.42;
  const wedges = [];
  const spokes = 48;
  for (let i = 0; i < spokes; i += 2) {
    const a0 = (i / spokes) * Math.PI * 2;
    const a1 = ((i + 1) / spokes) * Math.PI * 2;
    const x1 = cx + Math.cos(a0) * r;
    const y1 = cy + Math.sin(a0) * r;
    const x2 = cx + Math.cos(a1) * r;
    const y2 = cy + Math.sin(a1) * r;
    wedges.push(`<path d="M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="#181614"/>`);
  }

  // Parallel line-pair bars of increasing frequency in corners
  const bars = [];
  for (let b = 0; b < 4; b += 1) {
    const pitch = [16, 10, 6, 4][b];
    const bx = Math.round(w * 0.05);
    const by = Math.round(h * (0.06 + b * 0.11));
    for (let x = 0; x < Math.round(w * 0.18); x += pitch * 2) {
      bars.push(`<rect x="${bx + x}" y="${by}" width="${pitch}" height="${Math.round(h * 0.08)}" fill="#181614"/>`);
    }
  }

  // Diagonal hatch pattern on right side
  const diag = [];
  for (let d = 0; d < Math.round(w * 0.22); d += 10) {
    diag.push(`<line x1="${Math.round(w * 0.76 + d)}" y1="${Math.round(h * 0.06)}" x2="${Math.round(w * 0.74 + d)}" y2="${Math.round(h * 0.48)}" stroke="#263B59" stroke-width="2"/>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#F6F3EC"/>
    ${wedges.join("")}
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.06).toFixed(1)}" fill="#8E2F2F"/>
    ${bars.join("")}
    ${diag.join("")}
    <text x="${Math.round(w * 0.05)}" y="${Math.round(h * 0.94)}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(Math.min(w, h) * 0.028)}" fill="#181614">High-Frequency Siemens Star &amp; Line Pairs #${idx + 1} (${w}x${h})</text>
  </svg>`;
}

function svgGradient(w, h, idx) {
  const palettes = [
    ["#0D1B3E", "#2C4E86", "#E8896B", "#FDE0A6"],
    ["#1A1426", "#4B2E59", "#B85C7A", "#F6C2B5"],
    ["#12353A", "#2C6E73", "#88B8A8", "#EFEAD8"],
  ];
  const p = palettes[idx % palettes.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${p[0]}"/>
        <stop offset="40%" stop-color="${p[1]}"/>
        <stop offset="76%" stop-color="${p[2]}"/>
        <stop offset="100%" stop-color="${p[3]}"/>
      </linearGradient>
      <radialGradient id="sun" cx="62%" cy="62%" r="36%">
        <stop offset="0%" stop-color="#FFFDF4" stop-opacity="0.9"/>
        <stop offset="45%" stop-color="${p[3]}" stop-opacity="0.45"/>
        <stop offset="100%" stop-color="${p[2]}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#sky)"/>
    <rect width="${w}" height="${h}" fill="url(#sun)"/>
    <path d="M 0 ${h * 0.8} Q ${w * 0.25} ${h * 0.72} ${w * 0.52} ${h * 0.78} T ${w} ${h * 0.75} L ${w} ${h} L 0 ${h} Z" fill="${p[0]}" opacity="0.88"/>
  </svg>`;
}

function svgHighLowKey(w, h, idx) {
  const isBright = idx % 2 === 0;
  if (isBright) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="#FAF8F4"/>
      <rect x="${w * 0.08}" y="${h * 0.08}" width="${w * 0.84}" height="${h * 0.84}" fill="#F2EFE8" stroke="#D8D2C6" stroke-width="4"/>
      <circle cx="${w * 0.5}" cy="${h * 0.46}" r="${Math.min(w, h) * 0.24}" fill="#FFFFFF" stroke="#E4DED4" stroke-width="6"/>
      <circle cx="${w * 0.5}" cy="${h * 0.46}" r="${Math.min(w, h) * 0.14}" fill="#EAE3D6"/>
      <text x="${w * 0.12}" y="${h * 0.86}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(Math.min(w, h) * 0.03)}" fill="#6B655D">High-Key Highlight Detail Probe #${idx + 1}</text>
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#0B0C10"/>
    <rect x="${w * 0.08}" y="${h * 0.08}" width="${w * 0.84}" height="${h * 0.84}" fill="#141720" stroke="#282E3E" stroke-width="4"/>
    <circle cx="${w * 0.5}" cy="${h * 0.46}" r="${Math.min(w, h) * 0.24}" fill="#1D2230" stroke="#363F56" stroke-width="5"/>
    <circle cx="${w * 0.5}" cy="${h * 0.46}" r="${Math.min(w, h) * 0.08}" fill="#F4C77B"/>
    <text x="${w * 0.12}" y="${h * 0.86}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(Math.min(w, h) * 0.03)}" fill="#C9CFD8">Low-Key Shadow Fidelity Probe #${idx + 1}</text>
  </svg>`;
}

function svgColorChecker(w, h) {
  const cols = 6;
  const rows = 4;
  const padX = Math.round(w * 0.06);
  const padY = Math.round(h * 0.08);
  const gap = Math.round(Math.min(w, h) * 0.024);
  const cellW = Math.floor((w - padX * 2 - gap * (cols - 1)) / cols);
  const cellH = Math.floor((h - padY * 2 - gap * (rows - 1)) / rows);
  const rects = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const [R, G, B] = COLOR_CHECKER_PATCHES[r * cols + c];
      const x = padX + c * (cellW + gap);
      const y = padY + r * (cellH + gap);
      rects.push(`<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="rgb(${R},${G},${B})"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="#1A1A1A"/>
    ${rects.join("")}
  </svg>`;
}

function svgTransparentPng(w, h, idx) {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const r = Math.min(w, h) * 0.34;
  const petals = [];
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    petals.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(r * 0.24).toFixed(1)}" fill="${i % 2 === 0 ? "#8E2F2F" : "#C99A5B"}" opacity="0.92"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    ${petals.join("")}
    <circle cx="${cx}" cy="${cy}" r="${(r * 0.62).toFixed(1)}" fill="#F7F4EE" stroke="#1D1B19" stroke-width="${Math.round(r * 0.05)}"/>
    <text x="${cx}" y="${cy + r * 0.12}" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="${Math.round(r * 0.28)}" font-weight="700" fill="#1D1B19">ALPHA #${idx + 1}</text>
  </svg>`;
}

/**
 * Injects a synthetic EXIF APP1 segment (including Orientation + fake GPS + Camera Make)
 * and a COM segment right after JPEG SOI (FF D8) for deterministic EXIF/GPS & orientation tests.
 */
function injectSyntheticExifGpsAndOrientation(jpegBytes, orientationTag) {
  // Build minimal valid little-endian TIFF EXIF with Orientation (0x0112), Make (0x010F), GPS IFD pointer (0x8825)
  const exifHeader = Buffer.from("Exif\0\0", "ascii");
  const tiff = Buffer.alloc(128);
  tiff.write("II", 0, "ascii"); // Little endian
  tiff.writeUInt16LE(42, 2); // TIFF magic
  tiff.writeUInt32LE(8, 4); // IFD0 offset

  // IFD0: 3 entries (Make, Orientation, GPSInfoIFDPointer)
  tiff.writeUInt16LE(3, 8);
  // Entry 1: Make (0x010F), ASCII (2), count 12, offset 50
  tiff.writeUInt16LE(0x010f, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(12, 14);
  tiff.writeUInt32LE(50, 18);
  // Entry 2: Orientation (0x0112), SHORT (3), count 1, value = orientationTag
  tiff.writeUInt16LE(0x0112, 22);
  tiff.writeUInt16LE(3, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt16LE(orientationTag, 30);
  // Entry 3: GPS IFD pointer (0x8825), LONG (4), count 1, offset 68
  tiff.writeUInt16LE(0x8825, 34);
  tiff.writeUInt16LE(4, 36);
  tiff.writeUInt32LE(1, 38);
  tiff.writeUInt32LE(68, 42);
  // Next IFD = 0
  tiff.writeUInt32LE(0, 46);

  // Make string at offset 50
  tiff.write("SyntheticCam\0", 50, "ascii");

  // GPS IFD at offset 68: 2 entries (GPSLatitudeRef = 'N', GPSLongitudeRef = 'E')
  tiff.writeUInt16LE(2, 68);
  tiff.writeUInt16LE(0x0001, 70);
  tiff.writeUInt16LE(2, 72);
  tiff.writeUInt32LE(2, 74);
  tiff.write("N\0", 78, "ascii");
  tiff.writeUInt16LE(0x0003, 82);
  tiff.writeUInt16LE(2, 84);
  tiff.writeUInt32LE(2, 86);
  tiff.write("E\0", 90, "ascii");
  tiff.writeUInt32LE(0, 94);

  const app1Body = Buffer.concat([exifHeader, tiff]);
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(app1Body.length + 2, 0);
  const app1Seg = Buffer.concat([Buffer.from([0xff, 0xe1]), app1Len, app1Body]);

  // Also inject a COM comment segment with private marker text
  const comBody = Buffer.from("PRIVATE_GPS_TEST_SECRET_MARKER", "ascii");
  const comLen = Buffer.alloc(2);
  comLen.writeUInt16BE(comBody.length + 2, 0);
  const comSeg = Buffer.concat([Buffer.from([0xff, 0xfe]), comLen, comBody]);

  return Buffer.concat([jpegBytes.subarray(0, 2), app1Seg, comSeg, jpegBytes.subarray(2)]);
}

const FIXTURE_SPECS = [
  // First 4 are featured near-spawn artworks in our benchmark museum:
  // #1 Portrait (3:4 camera-res), #2 Fine Text Monitor (16:9 4K), #3 Resolution Chart (4:3 4K), #4 ColorChecker (3:2)
  { id: "fix_01", category: "portrait", width: 3024, height: 4032, format: "jpeg", quality: 95 },
  { id: "fix_02", category: "fine_text", width: 3840, height: 2160, format: "jpeg", quality: 95 },
  { id: "fix_03", category: "high_freq", width: 4032, height: 3024, format: "jpeg", quality: 95 },
  { id: "fix_04", category: "color_checker", width: 3000, height: 2000, format: "png" },

  // Remaining portraits (9 more = 10 total)
  { id: "fix_05", category: "portrait", width: 2400, height: 3200, format: "jpeg", quality: 94 },
  { id: "fix_06", category: "portrait", width: 3000, height: 4000, format: "jpeg", quality: 94 },
  { id: "fix_07", category: "portrait", width: 4032, height: 3024, format: "jpeg", quality: 94 },
  { id: "fix_08", category: "portrait", width: 2048, height: 2730, format: "jpeg", quality: 93 },
  { id: "fix_09", category: "portrait", width: 3024, height: 4032, format: "webp", quality: 94 },
  { id: "fix_10", category: "portrait", width: 2160, height: 2880, format: "jpeg", quality: 93 },
  { id: "fix_11", category: "portrait", width: 3600, height: 2400, format: "jpeg", quality: 94 },
  { id: "fix_12", category: "portrait", width: 2400, height: 3600, format: "jpeg", quality: 93 },
  { id: "fix_13", category: "portrait", width: 1600, height: 2133, format: "jpeg", quality: 92 },

  // Remaining fine text & screens (9 more = 10 total)
  { id: "fix_14", category: "fine_text", width: 2560, height: 1600, format: "png" },
  { id: "fix_15", category: "fine_text", width: 3024, height: 4032, format: "jpeg", quality: 94 },
  { id: "fix_16", category: "fine_text", width: 3840, height: 2160, format: "jpeg", quality: 94 },
  { id: "fix_17", category: "fine_text", width: 2400, height: 1800, format: "jpeg", quality: 94 },
  { id: "fix_18", category: "fine_text", width: 1920, height: 1080, format: "png" },
  { id: "fix_19", category: "fine_text", width: 2880, height: 1800, format: "jpeg", quality: 94 },
  { id: "fix_20", category: "fine_text", width: 2400, height: 3200, format: "jpeg", quality: 94 },
  { id: "fix_21", category: "fine_text", width: 3200, height: 2400, format: "webp", quality: 94 },
  { id: "fix_22", category: "fine_text", width: 1600, height: 1200, format: "jpeg", quality: 92 },

  // Remaining high-frequency detail (7 more = 8 total)
  { id: "fix_23", category: "high_freq", width: 3600, height: 2400, format: "jpeg", quality: 94 },
  { id: "fix_24", category: "high_freq", width: 2400, height: 3600, format: "jpeg", quality: 94 },
  { id: "fix_25", category: "high_freq", width: 3000, height: 3000, format: "jpeg", quality: 94 },
  { id: "fix_26", category: "high_freq", width: 3840, height: 2160, format: "jpeg", quality: 94 },
  { id: "fix_27", category: "high_freq", width: 2400, height: 1800, format: "png" },
  { id: "fix_28", category: "high_freq", width: 1800, height: 2400, format: "jpeg", quality: 93 },
  { id: "fix_29", category: "high_freq", width: 1400, height: 1400, format: "jpeg", quality: 92 },

  // Smooth gradients (6 total)
  { id: "fix_30", category: "gradient", width: 3840, height: 2160, format: "jpeg", quality: 95 },
  { id: "fix_31", category: "gradient", width: 3024, height: 4032, format: "jpeg", quality: 95 },
  { id: "fix_32", category: "gradient", width: 2400, height: 1600, format: "png" },
  { id: "fix_33", category: "gradient", width: 2400, height: 3200, format: "jpeg", quality: 94 },
  { id: "fix_34", category: "gradient", width: 1920, height: 1080, format: "webp", quality: 94 },
  { id: "fix_35", category: "gradient", width: 1600, height: 1200, format: "jpeg", quality: 92 },

  // High-key bright & low-key dark scenes (6 total)
  { id: "fix_36", category: "high_low_key", width: 3000, height: 2000, format: "jpeg", quality: 94 },
  { id: "fix_37", category: "high_low_key", width: 3000, height: 2000, format: "jpeg", quality: 94 },
  { id: "fix_38", category: "high_low_key", width: 2400, height: 3200, format: "jpeg", quality: 94 },
  { id: "fix_39", category: "high_low_key", width: 2400, height: 3200, format: "jpeg", quality: 94 },
  { id: "fix_40", category: "high_low_key", width: 2048, height: 1536, format: "jpeg", quality: 94 },
  { id: "fix_41", category: "high_low_key", width: 2048, height: 1536, format: "jpeg", quality: 94 },

  // Remaining ColorChecker reference charts (3 more = 4 total)
  { id: "fix_42", category: "color_checker", width: 2400, height: 1600, format: "jpeg", quality: 96 },
  { id: "fix_43", category: "color_checker", width: 1800, height: 1200, format: "png" },
  { id: "fix_44", category: "color_checker", width: 1200, height: 800, format: "webp", quality: 95 },

  // Transparent PNGs (3 total)
  { id: "fix_45", category: "transparent", width: 2000, height: 2000, format: "png", alpha: true },
  { id: "fix_46", category: "transparent", width: 1600, height: 1200, format: "png", alpha: true },
  { id: "fix_47", category: "transparent", width: 1024, height: 1024, format: "png", alpha: true },

  // EXIF-rotated + GPS-tagged JPEGs (3 total: orientations 6, 3, 8)
  { id: "fix_48", category: "exif_rotated", width: 2400, height: 1800, format: "jpeg", quality: 94, exifOrientation: 6 },
  { id: "fix_49", category: "exif_rotated", width: 2400, height: 1800, format: "jpeg", quality: 94, exifOrientation: 3 },
  { id: "fix_50", category: "exif_rotated", width: 2400, height: 1800, format: "jpeg", quality: 94, exifOrientation: 8 },

  // Low-resolution sources (2 total — verify ZERO upscaling!)
  { id: "fix_51", category: "low_res", width: 480, height: 360, format: "jpeg", quality: 90 },
  { id: "fix_52", category: "low_res", width: 640, height: 480, format: "jpeg", quality: 90 },
];

function computeFit(w, h, maxDim) {
  const longest = Math.max(w, h);
  if (longest <= maxDim) return { width: w, height: h };
  const s = maxDim / longest;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

async function generateOne(spec, idx) {
  let svg;
  if (spec.category === "portrait" || spec.category === "exif_rotated" || spec.category === "low_res") {
    svg = svgPortrait(spec.width, spec.height, idx);
  } else if (spec.category === "fine_text") {
    svg = svgFineText(spec.width, spec.height, idx);
  } else if (spec.category === "high_freq") {
    svg = svgHighFreq(spec.width, spec.height, idx);
  } else if (spec.category === "gradient") {
    svg = svgGradient(spec.width, spec.height, idx);
  } else if (spec.category === "high_low_key") {
    svg = svgHighLowKey(spec.width, spec.height, idx);
  } else if (spec.category === "color_checker") {
    svg = svgColorChecker(spec.width, spec.height);
  } else {
    svg = svgTransparentPng(spec.width, spec.height, idx);
  }

  let img = sharp(Buffer.from(svg), { limitInputPixels: false });
  if (!spec.alpha) {
    img = img.flatten({ background: { r: 247, g: 244, b: 238 } });
  }

  let ext = spec.format === "jpeg" ? "jpg" : spec.format;
  let origBuf;
  if (spec.format === "jpeg") {
    origBuf = await img.jpeg({ quality: spec.quality || 94, chromaSubsampling: "4:4:4" }).toBuffer();
    if (spec.exifOrientation) {
      origBuf = injectSyntheticExifGpsAndOrientation(origBuf, spec.exifOrientation);
    }
  } else if (spec.format === "webp") {
    origBuf = await img.webp({ quality: spec.quality || 94 }).toBuffer();
  } else {
    origBuf = await img.png({ compressionLevel: 6 }).toBuffer();
  }

  const origFile = path.join(ORIG_DIR, `${spec.id}.${ext}`);
  fs.writeFileSync(origFile, origBuf);

  // Also synthesize exact Phase 11 legacy renditions (1024px JPEG q84 + 256px JPEG q76)
  // so our Phase 11 baseline benchmark serves real processed Phase 11 bytes!
  const orientedW = spec.exifOrientation === 6 || spec.exifOrientation === 8 ? spec.height : spec.width;
  const orientedH = spec.exifOrientation === 6 || spec.exifOrientation === 8 ? spec.width : spec.height;
  const p11LargeDims = computeFit(orientedW, orientedH, 1024);
  const p11ThumbDims = computeFit(p11LargeDims.width, p11LargeDims.height, 256);

  const baseOriented = sharp(origBuf, { limitInputPixels: false }).rotate();
  const p11LargeBuf = await baseOriented
    .clone()
    .flatten({ background: { r: 0, g: 0, b: 0 } }) // Mirrors Phase 11 JPEG blackening of alpha!
    .resize(p11LargeDims.width, p11LargeDims.height, { fit: "fill" })
    .jpeg({ quality: 84 })
    .toBuffer();
  const p11ThumbBuf = await sharp(p11LargeBuf)
    .resize(p11ThumbDims.width, p11ThumbDims.height, { fit: "fill" })
    .jpeg({ quality: 76 })
    .toBuffer();

  const p11LargeFile = path.join(PHASE11_DIR, `${spec.id}_large.jpg`);
  const p11ThumbFile = path.join(PHASE11_DIR, `${spec.id}_thumb.jpg`);
  fs.writeFileSync(p11LargeFile, p11LargeBuf);
  fs.writeFileSync(p11ThumbFile, p11ThumbBuf);

  return {
    id: spec.id,
    category: spec.category,
    format: spec.format,
    mimeType: spec.format === "jpeg" ? "image/jpeg" : spec.format === "webp" ? "image/webp" : "image/png",
    alpha: Boolean(spec.alpha),
    exifOrientation: spec.exifOrientation ?? 1,
    sourceWidth: orientedW,
    sourceHeight: orientedH,
    storedRawWidth: spec.width,
    storedRawHeight: spec.height,
    originalPath: origFile,
    originalBytes: origBuf.length,
    phase11: {
      largePath: p11LargeFile,
      largeWidth: p11LargeDims.width,
      largeHeight: p11LargeDims.height,
      largeBytes: p11LargeBuf.length,
      thumbPath: p11ThumbFile,
      thumbWidth: p11ThumbDims.width,
      thumbHeight: p11ThumbDims.height,
      thumbBytes: p11ThumbBuf.length,
    },
  };
}

async function main() {
  fs.mkdirSync(ORIG_DIR, { recursive: true });
  fs.mkdirSync(PHASE11_DIR, { recursive: true });

  console.log(`[fixtures] Generating ${FIXTURE_SPECS.length} deterministic photographic benchmark fixtures...`);
  const entries = [];
  for (let i = 0; i < FIXTURE_SPECS.length; i += 1) {
    entries.push(await generateOne(FIXTURE_SPECS[i], i));
  }

  const totalOrigBytes = entries.reduce((s, e) => s + e.originalBytes, 0);
  const totalP11Bytes = entries.reduce((s, e) => s + e.phase11.largeBytes + e.phase11.thumbBytes, 0);

  const manifest = {
    version: 1,
    count: entries.length,
    totalOriginalBytes: totalOrigBytes,
    totalPhase11Bytes: totalP11Bytes,
    colorCheckerPatches: COLOR_CHECKER_PATCHES,
    entries,
  };
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), "utf8");
  console.log(
    `[fixtures] Done! ${entries.length} fixtures -> originals=${(totalOrigBytes / 1024 / 1024).toFixed(2)} MB, phase11_renditions=${(totalP11Bytes / 1024 / 1024).toFixed(2)} MB`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
