import * as THREE from "three";
import type {
  CeilingType,
  FloorPattern,
  ThemePack,
  WallTreatment,
} from "@our-museum/shared";

/**
 * Deterministic, seeded procedural canvas texture generator for Phase 9 theme packs (Section 3.3).
 *
 * - Supports all 12 wall treatments, 14 floor patterns, 12 ceiling types, warm artwork light-pool
 *   decals, radial blob shadows, and floor light decals (stained glass / mashrabiya / lantern pools).
 * - Resolution obeys quality tier: 512 px on medium/high, 256 px on low (P-02 / Section 3.3).
 * - Calm hanging zone rule (Section 2): wall patterns keep low contrast in the middle hanging band
 *   (0.9 m to 2.4 m) while wainscot, dado, frieze, and architectural detail stay cleanly outside it.
 * - Cached per `(themeId, texturePx)` and disposed cleanly whenever a theme is evicted.
 */

export interface ThemeTextureBundle {
  themeId: string;
  sizePx: 256 | 512;
  wall: THREE.CanvasTexture | null;
  secondaryWall: THREE.CanvasTexture | null;
  floor: THREE.CanvasTexture | null;
  ceiling: THREE.CanvasTexture | null;
  lightPool: THREE.CanvasTexture | null;
  blobShadow: THREE.CanvasTexture | null;
  floorDecal: THREE.CanvasTexture | null;
  estimatedBytes: number;
  dispose: () => void;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace(/^#/, "");
  const n = Number.parseInt(c.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbCss(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a >= 0.999 ? `rgb(${cr},${cg},${cb})` : `rgba(${cr},${cg},${cb},${a.toFixed(3)})`;
}

function shiftHex(hex: string, delta: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbCss(r + delta, g + delta, b + delta);
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  return rgbCss(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function makeCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  return { canvas, ctx };
}

function finalizeRepeatTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

/** Subtle matte plaster / limewash grain (always calm so artworks remain the hero). */
function paintSoftGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  baseHex: string,
  rng: () => number,
  strength: number,
  blotches: number,
): void {
  const [br, bg, bb] = hexToRgb(baseHex);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < blotches; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = size * (0.08 + rng() * 0.18);
    const dir = rng() > 0.5 ? 1 : -1;
    const d = dir * strength;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, rgbCss(br + d, bg + d, bb + d, 0.14));
    grad.addColorStop(1, rgbCss(br + d, bg + d, bb + d, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

function paintWallTexture(
  treatment: WallTreatment,
  pack: ThemePack,
  size: number,
  useSecondary = false,
): THREE.CanvasTexture | null {
  const pair = makeCanvas(size);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const rng = mulberry32(hashSeed(`${pack.themeId}:wall:${treatment}:${useSecondary ? "2" : "1"}`));
  const baseHex = useSecondary
    ? pack.materials?.secondaryWallColor ?? pack.palette.wall
    : pack.palette.wall;
  const wainscotHex = pack.materials?.wainscotColor ?? pack.palette.secondary;
  const accentHex = pack.palette.accent;
  const dadoColors = pack.materials?.dadoColors ?? [pack.palette.secondary, pack.palette.accent];
  const friezeColors = pack.materials?.friezeColors ?? [pack.palette.accent, pack.palette.primary];

  // Start with calm base across hanging zone
  paintSoftGrain(ctx, size, baseHex, rng, 10, 32);

  // Canvas Y=0 is TOP of wall, Y=size is BOTTOM of wall.
  // Hanging zone (~0.9m..2.4m on a 3.6-4.8m wall) maps to roughly Y in [0.24*size .. 0.74*size].
  // Ornament lives cleanly in top frieze (Y < 0.18*size) or bottom wainscot/dado (Y > 0.78*size).
  if (treatment === "plaster") {
    paintSoftGrain(ctx, size, baseHex, rng, 7, 42);
    if (pack.architecture?.wainscotHeight && pack.architecture.wainscotHeight > 0.1) {
      const dadoY = Math.round(size * 0.77);
      ctx.fillStyle = wainscotHex;
      ctx.fillRect(0, dadoY, size, size - dadoY);
      ctx.fillStyle = shiftHex(wainscotHex, -18);
      ctx.fillRect(0, dadoY, size, Math.max(3, Math.round(size * 0.012)));
      // Subtle recessed wainscot panels
      ctx.strokeStyle = shiftHex(wainscotHex, -16);
      ctx.lineWidth = Math.max(2, size * 0.005);
      const cols = 3;
      const pw = size / cols;
      for (let i = 0; i < cols; i += 1) {
        ctx.strokeRect(i * pw + size * 0.03, dadoY + size * 0.04, pw - size * 0.06, size - dadoY - size * 0.08);
      }
    }
  } else if (treatment === "limewash") {
    paintSoftGrain(ctx, size, baseHex, rng, 16, 65);
    // Gentle horizontal brush wash strokes
    const [r, g, b] = hexToRgb(baseHex);
    for (let i = 0; i < 45; i += 1) {
      const y = rng() * size;
      const h = 4 + rng() * 14;
      const d = (rng() - 0.5) * 14;
      ctx.fillStyle = rgbCss(r + d, g + d, b + d, 0.1);
      ctx.fillRect(0, y, size, h);
    }
    if (pack.architecture?.wainscotHeight && pack.architecture.wainscotHeight > 0.1) {
      const dadoY = Math.round(size * 0.76);
      ctx.fillStyle = wainscotHex;
      ctx.fillRect(0, dadoY, size, size - dadoY);
      ctx.fillStyle = shiftHex(wainscotHex, -18);
      ctx.fillRect(0, dadoY, size, Math.max(3, Math.round(size * 0.012)));
    }
  } else if (treatment === "panelled-wainscot") {
    paintSoftGrain(ctx, size, baseHex, rng, 8, 28);
    const dadoY = Math.round(size * 0.75);
    ctx.fillStyle = wainscotHex;
    ctx.fillRect(0, dadoY, size, size - dadoY);
    ctx.fillStyle = shiftHex(wainscotHex, -22);
    ctx.fillRect(0, dadoY, size, Math.max(4, Math.round(size * 0.016)));
    ctx.strokeStyle = shiftHex(wainscotHex, -20);
    ctx.lineWidth = Math.max(2, size * 0.006);
    for (let i = 0; i < 4; i += 1) {
      const x = (i * size) / 4;
      ctx.strokeRect(x + size * 0.025, dadoY + size * 0.04, size / 4 - size * 0.05, size - dadoY - size * 0.07);
    }
  } else if (treatment === "marble-veined") {
    paintSoftGrain(ctx, size, baseHex, rng, 8, 30);
    // Ultra-soft low-contrast marble veining so hanging zone stays calm
    const vein = shiftHex(baseHex, -20);
    ctx.strokeStyle = vein;
    ctx.globalAlpha = 0.22;
    for (let v = 0; v < 7; v += 1) {
      ctx.lineWidth = 1 + rng() * 2.5;
      ctx.beginPath();
      let vx = rng() * size;
      let vy = 0;
      ctx.moveTo(vx, vy);
      for (let step = 1; step <= 8; step += 1) {
        vx += (rng() - 0.45) * size * 0.14;
        vy = (step / 8) * size;
        ctx.lineTo(vx, vy);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Terracotta / colored dado band at bottom
    const dadoY = Math.round(size * 0.78);
    ctx.fillStyle = wainscotHex;
    ctx.fillRect(0, dadoY, size, size - dadoY);
    ctx.fillStyle = shiftHex(wainscotHex, -18);
    ctx.fillRect(0, dadoY, size, Math.max(3, Math.round(size * 0.014)));
  } else if (treatment === "stone-ashlar") {
    paintSoftGrain(ctx, size, baseHex, rng, 12, 36);
    const rows = 8;
    const rowH = size / rows;
    ctx.strokeStyle = shiftHex(baseHex, -20);
    ctx.lineWidth = Math.max(1.5, size * 0.004);
    for (let r = 0; r < rows; r += 1) {
      const y = r * rowH;
      const cols = 4;
      const cw = size / cols;
      const offset = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const bx = c * cw + offset;
        // Very restrained tonal shift (<= 7 RGB steps) to keep hanging zone serene
        const tone = (rng() - 0.5) * 10;
        ctx.fillStyle = shiftHex(baseHex, tone);
        ctx.globalAlpha = 0.35;
        ctx.fillRect(bx + 1, y + 1, cw - 2, rowH - 2);
        ctx.globalAlpha = 0.55;
        ctx.strokeRect(bx, y, cw, rowH);
      }
    }
    ctx.globalAlpha = 1;
  } else if (treatment === "sandstone-blocks") {
    paintSoftGrain(ctx, size, baseHex, rng, 12, 42);
    // Subtle sandstone ashlar courses
    const rows = 7;
    const rowH = size / rows;
    ctx.strokeStyle = shiftHex(baseHex, -22);
    ctx.lineWidth = Math.max(1.5, size * 0.004);
    ctx.globalAlpha = 0.4;
    for (let r = 1; r < rows; r += 1) {
      const y = r * rowH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const cols = 3;
      const cw = size / cols;
      const off = (r % 2) * cw * 0.5;
      for (let c = 0; c <= cols; c += 1) {
        const x = (c * cw + off) % size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowH);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // High decorative geometric lotus/papyrus frieze band ONLY at top (Y < 0.16*size, never in hanging zone)
    const friezeTop = Math.round(size * 0.03);
    const friezeH = Math.round(size * 0.12);
    ctx.fillStyle = shiftHex(baseHex, -16);
    ctx.fillRect(0, friezeTop, size, friezeH);
    const c1 = friezeColors[0] ?? "#2C8C87";
    const c2 = friezeColors[1] ?? "#D4AF37";
    ctx.fillStyle = c1;
    ctx.fillRect(0, friezeTop, size, Math.max(3, size * 0.01));
    ctx.fillRect(0, friezeTop + friezeH - Math.max(3, size * 0.01), size, Math.max(3, size * 0.01));
    // Abstract lotus-fan geometric repeat (zero invented hieroglyphic text)
    const motifs = 8;
    const mw = size / motifs;
    for (let i = 0; i < motifs; i += 1) {
      const mx = (i + 0.5) * mw;
      const my = friezeTop + friezeH * 0.78;
      ctx.fillStyle = i % 2 === 0 ? c1 : c2;
      ctx.beginPath();
      ctx.moveTo(mx, friezeTop + friezeH * 0.18);
      ctx.lineTo(mx - mw * 0.24, my);
      ctx.lineTo(mx + mw * 0.24, my);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = shiftHex(baseHex, 14);
      ctx.beginPath();
      ctx.arc(mx, friezeTop + friezeH * 0.26, mw * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (treatment === "brick-painted") {
    paintSoftGrain(ctx, size, baseHex, rng, 8, 24);
    const rows = 14;
    const cols = 6;
    const rh = size / rows;
    const cw = size / cols;
    ctx.strokeStyle = shiftHex(baseHex, -16);
    ctx.lineWidth = Math.max(1.2, size * 0.004);
    ctx.globalAlpha = 0.42;
    for (let r = 0; r < rows; r += 1) {
      const y = r * rh;
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const bx = c * cw + off;
        const d = (rng() - 0.5) * 9;
        ctx.fillStyle = shiftHex(baseHex, d);
        ctx.fillRect(bx + 1, y + 1, cw - 2, rh - 2);
        ctx.strokeRect(bx, y, cw, rh);
      }
    }
    ctx.globalAlpha = 1;
  } else if (treatment === "concrete-panels") {
    paintSoftGrain(ctx, size, baseHex, rng, 11, 38);
    ctx.strokeStyle = shiftHex(baseHex, -22);
    ctx.lineWidth = Math.max(2, size * 0.005);
    ctx.globalAlpha = 0.45;
    for (let i = 1; i < 3; i += 1) {
      const p = (i * size) / 3;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    // Subtle tie-rod dimples near panel corners
    ctx.fillStyle = shiftHex(baseHex, -28);
    for (let r = 0; r < 3; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        const x0 = (c * size) / 3;
        const y0 = (r * size) / 3;
        const m = size * 0.035;
        for (const [dx, dy] of [[m, m], [size / 3 - m, m], [m, size / 3 - m], [size / 3 - m, size / 3 - m]] as const) {
          ctx.beginPath();
          ctx.arc(x0 + dx, y0 + dy, Math.max(1.5, size * 0.005), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  } else if (treatment === "wood-slats") {
    // Calm plaster center framed by dark timber vertical slats at panel edges (hanging zone stays quiet)
    const slatHex = pack.materials?.trimColor ?? pack.materials?.secondaryWallColor ?? "#4A3A2C";
    paintSoftGrain(ctx, size, baseHex, rng, 7, 24);
    const postW = Math.round(size * 0.055);
    ctx.fillStyle = slatHex;
    ctx.fillRect(0, 0, postW, size);
    ctx.fillRect(size - postW, 0, postW, size);
    ctx.fillRect(0, 0, size, Math.round(size * 0.04));
    ctx.fillRect(0, Math.round(size * 0.94), size, Math.round(size * 0.06));
    // Subtle secondary slat lines only near top transom & bottom
    ctx.fillStyle = shiftHex(slatHex, 14);
    ctx.fillRect(0, Math.round(size * 0.14), size, Math.max(2, Math.round(size * 0.012)));
  } else if (treatment === "tiled-dado") {
    paintSoftGrain(ctx, size, baseHex, rng, 10, 34);
    const dadoY = Math.round(size * 0.76);
    const bandH = size - dadoY;
    const c1 = dadoColors[0] ?? "#1F7A7A";
    const c2 = dadoColors[1] ?? "#1F4E79";
    const c3 = dadoColors[2] ?? "#F4EFE6";
    ctx.fillStyle = c3;
    ctx.fillRect(0, dadoY, size, bandH);
    // Geometric diamond / star zellige tiles strictly inside lower dado band (below 0.9m)
    const tileCols = 10;
    const tw = size / tileCols;
    const tileRows = Math.max(2, Math.round(bandH / tw));
    const th = bandH / tileRows;
    for (let r = 0; r < tileRows; r += 1) {
      for (let c = 0; c < tileCols; c += 1) {
        const cx = (c + 0.5) * tw;
        const cy = dadoY + (r + 0.5) * th;
        ctx.fillStyle = (r + c) % 2 === 0 ? c1 : c2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - th * 0.42);
        ctx.lineTo(cx + tw * 0.42, cy);
        ctx.lineTo(cx, cy + th * 0.42);
        ctx.lineTo(cx - tw * 0.42, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Crisp top border molding separating dado from calm plaster
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, dadoY - Math.max(3, Math.round(size * 0.01)), size, Math.max(4, Math.round(size * 0.014)));
  } else if (treatment === "lacquer-panels") {
    // Deep matte-satin lacquer with thin architectural brass pinstripe border near top & bottom
    paintSoftGrain(ctx, size, baseHex, rng, 6, 20);
    const m = Math.round(size * 0.06);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(2, size * 0.006);
    ctx.strokeRect(m, m, size - m * 2, size - m * 2);
    // Corner deco steps strictly in outer corners (well outside hanging center)
    const s = Math.round(size * 0.045);
    ctx.strokeRect(m + s * 0.35, m + s * 0.35, s, s);
    ctx.strokeRect(size - m - s * 1.35, m + s * 0.35, s, s);
    ctx.strokeRect(m + s * 0.35, size - m - s * 1.35, s, s);
    ctx.strokeRect(size - m - s * 1.35, size - m - s * 1.35, s, s);
  } else if (treatment === "open-garden-hedge") {
    // Calm plaster display panel texture with subtle woven paper-plaster finish
    paintSoftGrain(ctx, size, baseHex, rng, 6, 28);
    // Subtle timber base border at bottom
    const footH = Math.round(size * 0.05);
    ctx.fillStyle = "#8D633F";
    ctx.fillRect(0, size - footH, size, footH);
  }

  const repeatX =
    treatment === "tiled-dado" ||
    treatment === "brick-painted" ||
    treatment === "stone-ashlar" ||
    treatment === "sandstone-blocks" ||
    treatment === "wood-slats" ||
    treatment === "lacquer-panels"
      ? 2
      : 1;
  return finalizeRepeatTexture(canvas, repeatX, 1, true);
}

function paintFloorTexture(
  pattern: FloorPattern,
  pack: ThemePack,
  size: number,
): THREE.CanvasTexture | null {
  const pair = makeCanvas(size);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const rng = mulberry32(hashSeed(`${pack.themeId}:floor:${pattern}`));
  const baseHex = pack.palette.floor;
  const altHex = pack.materials?.secondaryFloorColor ?? shiftHex(baseHex, -22);
  const accentHex = pack.palette.accent;

  paintSoftGrain(ctx, size, baseHex, rng, 8, 22);

  if (pattern === "herringbone") {
    const step = size / 8;
    ctx.strokeStyle = shiftHex(baseHex, -26);
    ctx.lineWidth = Math.max(1, size * 0.004);
    for (let y = -step; y < size + step; y += step) {
      for (let x = -step; x < size + step; x += step) {
        const odd = (Math.floor(x / step) + Math.floor(y / step)) % 2 === 0;
        ctx.fillStyle = shiftHex(baseHex, (rng() - 0.5) * 18);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(odd ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillRect(-step * 0.65, -step * 0.24, step * 1.3, step * 0.48);
        ctx.strokeRect(-step * 0.65, -step * 0.24, step * 1.3, step * 0.48);
        ctx.restore();
      }
    }
  } else if (pattern === "wide-plank") {
    const planks = 6;
    const ph = size / planks;
    ctx.strokeStyle = shiftHex(baseHex, -26);
    ctx.lineWidth = Math.max(1.5, size * 0.005);
    for (let p = 0; p < planks; p += 1) {
      const y = p * ph;
      ctx.fillStyle = shiftHex(baseHex, (rng() - 0.5) * 16);
      ctx.fillRect(0, y, size, ph);
      // Soft wood grain lines
      ctx.strokeStyle = shiftHex(baseHex, -14);
      ctx.globalAlpha = 0.28;
      for (let g = 0; g < 4; g += 1) {
        const gy = y + ph * (0.2 + g * 0.2);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + 2, size * 0.66, gy - 2, size, gy);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = shiftHex(baseHex, -28);
      ctx.strokeRect(0, y, size, ph);
      const jointX = ((p * 0.37 + 0.2) % 1) * size;
      ctx.beginPath();
      ctx.moveTo(jointX, y);
      ctx.lineTo(jointX, y + ph);
      ctx.stroke();
    }
  } else if (pattern === "checker-marble") {
    const cells = 4;
    const cw = size / cells;
    for (let r = 0; r < cells; r += 1) {
      for (let c = 0; c < cells; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? baseHex : altHex;
        ctx.fillRect(c * cw, r * cw, cw, cw);
      }
    }
    ctx.strokeStyle = shiftHex(baseHex, -24);
    ctx.lineWidth = Math.max(1, size * 0.004);
    for (let i = 0; i <= cells; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * cw, 0);
      ctx.lineTo(i * cw, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cw);
      ctx.lineTo(size, i * cw);
      ctx.stroke();
    }
  } else if (pattern === "border-marble") {
    // Cream marble field with dark architectural border inlay
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    const m = size * 0.09;
    ctx.strokeStyle = altHex;
    ctx.lineWidth = Math.max(6, size * 0.032);
    ctx.strokeRect(m, m, size - m * 2, size - m * 2);
    ctx.lineWidth = Math.max(2, size * 0.008);
    ctx.strokeRect(m * 1.55, m * 1.55, size - m * 3.1, size - m * 3.1);
  } else if (pattern === "flagstone") {
    const rows = 5;
    const rh = size / rows;
    ctx.strokeStyle = shiftHex(baseHex, -24);
    ctx.lineWidth = Math.max(2, size * 0.008);
    for (let r = 0; r < rows; r += 1) {
      const cols = 3 + (r % 2);
      const cw = size / cols;
      for (let c = 0; c < cols; c += 1) {
        ctx.fillStyle = shiftHex(baseHex, (rng() - 0.5) * 16);
        ctx.fillRect(c * cw + 2, r * rh + 2, cw - 4, rh - 4);
        ctx.strokeRect(c * cw, r * rh, cw, rh);
      }
    }
  } else if (pattern === "sandstone-slab") {
    const grid = 3;
    const cw = size / grid;
    ctx.strokeStyle = shiftHex(baseHex, -24);
    ctx.lineWidth = Math.max(2, size * 0.007);
    for (let r = 0; r < grid; r += 1) {
      for (let c = 0; c < grid; c += 1) {
        ctx.fillStyle = shiftHex(baseHex, (rng() - 0.5) * 14);
        ctx.fillRect(c * cw, r * cw, cw, cw);
        ctx.strokeRect(c * cw, r * cw, cw, cw);
      }
    }
  } else if (pattern === "star-tile") {
    // Geometric 8-point star mosaic (strictly mathematical symmetry, zero figures or text)
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    const cells = 3;
    const cw = size / cells;
    const starC = pack.materials?.dadoColors?.[0] ?? "#1F7A7A";
    const crossC = pack.materials?.dadoColors?.[1] ?? "#1F4E79";
    for (let r = 0; r < cells; r += 1) {
      for (let c = 0; c < cells; c += 1) {
        const cx = (c + 0.5) * cw;
        const cy = (r + 0.5) * cw;
        const rad = cw * 0.34;
        ctx.fillStyle = (r + c) % 2 === 0 ? starC : crossC;
        // Two overlapping rotated squares form an authentic 8-point star
        ctx.fillRect(cx - rad * 0.72, cy - rad * 0.72, rad * 1.44, rad * 1.44);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-rad * 0.72, -rad * 0.72, rad * 1.44, rad * 1.44);
        ctx.restore();
        ctx.fillStyle = baseHex;
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "zellige") {
    const palette = pack.materials?.dadoColors ?? ["#2F6B55", "#D9992B", "#F5EFE4", "#2F4FA8"];
    const cells = 6;
    const cw = size / cells;
    ctx.fillStyle = palette[2] ?? "#F5EFE4";
    ctx.fillRect(0, 0, size, size);
    for (let r = 0; r < cells; r += 1) {
      for (let c = 0; c < cells; c += 1) {
        const cx = (c + 0.5) * cw;
        const cy = (r + 0.5) * cw;
        ctx.fillStyle = palette[(r * 3 + c) % palette.length]!;
        ctx.beginPath();
        ctx.moveTo(cx, cy - cw * 0.44);
        ctx.lineTo(cx + cw * 0.44, cy);
        ctx.lineTo(cx, cy + cw * 0.44);
        ctx.lineTo(cx - cw * 0.44, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = Math.max(1, size * 0.004);
    for (let i = 0; i <= cells; i += 1) {
      ctx.strokeRect(0, i * cw, size, cw);
    }
  } else if (pattern === "tatami") {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    // Fine woven rush lines
    ctx.strokeStyle = shiftHex(baseHex, -12);
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35;
    for (let y = 0; y < size; y += Math.max(3, Math.round(size / 84))) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Dark cloth border (heri) around mat modules
    const border = Math.max(6, Math.round(size * 0.032));
    ctx.strokeStyle = altHex;
    ctx.lineWidth = border;
    ctx.strokeRect(border * 0.5, border * 0.5, size - border, size - border);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();
  } else if (pattern === "polished-concrete") {
    paintSoftGrain(ctx, size, baseHex, rng, 10, 55);
    ctx.strokeStyle = shiftHex(baseHex, -16);
    ctx.lineWidth = Math.max(1, size * 0.003);
    ctx.globalAlpha = 0.35;
    ctx.strokeRect(0, 0, size, size);
    ctx.globalAlpha = 1;
  } else if (pattern === "chevron-inlay") {
    // B6.7: solid alternating black & ivory chevron bands with brass frame border (zero thin moiré lines)
    const darkHex = "#1B1B1D";
    const ivoryHex = mixHex(altHex, "#E8DFC8", 0.5);
    ctx.fillStyle = darkHex;
    ctx.fillRect(0, 0, size, size);
    const bands = 4;
    const bandH = size / bands;
    const tipDrop = bandH * 0.65;
    for (let i = -2; i <= bands + 2; i += 1) {
      const y = i * bandH;
      ctx.fillStyle = i % 2 === 0 ? ivoryHex : darkHex;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size * 0.5, y + tipDrop);
      ctx.lineTo(size, y);
      ctx.lineTo(size, y + bandH);
      ctx.lineTo(size * 0.5, y + bandH + tipDrop);
      ctx.lineTo(0, y + bandH);
      ctx.closePath();
      ctx.fill();
    }
    // Subtle satin brass border around tile module (12 cm visual proportion, soft alpha to avoid aliasing)
    const bw = Math.max(4, size * 0.032);
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = 0.82;
    ctx.lineWidth = bw;
    ctx.strokeRect(bw * 0.5, bw * 0.5, size - bw, size - bw);
    // Subtle center chevron seam line for inlay realism
    ctx.strokeStyle = shiftHex(darkHex, 14);
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = Math.max(2, size * 0.008);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (pattern === "grass-path" || pattern === "stepping-stones") {
    paintSoftGrain(ctx, size, baseHex, rng, 12, 46);
    // Soft blades / botanical specks
    for (let i = 0; i < 120; i += 1) {
      ctx.fillStyle = shiftHex(baseHex, rng() > 0.5 ? 10 : -14);
      ctx.globalAlpha = 0.28;
      ctx.fillRect(rng() * size, rng() * size, 2, 6);
    }
    ctx.globalAlpha = 1;
    if (pattern === "stepping-stones") {
      const stoneHex = mixHex(altHex, "#B5AFA2", 0.45);
      const stones: Array<[number, number, number, number, number]> = [
        [0.24, 0.2, 0.125, 0.09, 0.14],
        [0.56, 0.34, 0.12, 0.088, -0.16],
        [0.32, 0.58, 0.13, 0.092, 0.1],
        [0.68, 0.74, 0.12, 0.086, -0.12],
        [0.84, 0.18, 0.11, 0.08, -0.18],
      ];
      for (const [sx, sy, rx, ry, ang] of stones) {
        ctx.fillStyle = shiftHex(baseHex, -22);
        ctx.beginPath();
        ctx.ellipse(sx * size + 2, sy * size + 3, rx * size, ry * size, ang, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = stoneHex;
        ctx.beginPath();
        ctx.ellipse(sx * size, sy * size, rx * size, ry * size, ang, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = shiftHex(stoneHex, -16);
        ctx.lineWidth = Math.max(1, size * 0.004);
        ctx.stroke();
      }
    }
  } else if (pattern === "glass-dark") {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    // Subtle dark architectural tile grid + faint reflected starlight specks
    ctx.strokeStyle = shiftHex(baseHex, 18);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.globalAlpha = 0.35;
    ctx.strokeRect(0, 0, size * 0.5, size * 0.5);
    ctx.strokeRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 36; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      const r = 0.8 + rng() * 1.8;
      ctx.fillStyle = i % 5 === 0 ? accentHex : "#B8CBE8";
      ctx.globalAlpha = 0.18 + rng() * 0.25;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const defaultFloorRepeat = pattern === "border-marble" ? 1 : 3.5;
  const scale = pack.materials?.patternScale ?? defaultFloorRepeat;
  return finalizeRepeatTexture(canvas, scale, scale, true);
}

function paintCeilingTexture(
  ceilingType: CeilingType,
  pack: ThemePack,
  size: number,
): THREE.CanvasTexture | null {
  const pair = makeCanvas(size);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const rng = mulberry32(hashSeed(`${pack.themeId}:ceil:${ceilingType}`));
  const baseHex = pack.palette.ceiling;
  const ribHex = pack.architecture?.ceilingRibColor ?? pack.palette.accent;

  paintSoftGrain(ctx, size, baseHex, rng, 6, 18);

  if (ceilingType === "coffered") {
    const cells = 3;
    const cw = size / cells;
    for (let r = 0; r < cells; r += 1) {
      for (let c = 0; c < cells; c += 1) {
        const x = c * cw;
        const y = r * cw;
        ctx.fillStyle = shiftHex(baseHex, -16);
        ctx.fillRect(x + cw * 0.1, y + cw * 0.1, cw * 0.8, cw * 0.8);
        ctx.fillStyle = shiftHex(baseHex, -8);
        ctx.fillRect(x + cw * 0.18, y + cw * 0.18, cw * 0.64, cw * 0.64);
        ctx.strokeStyle = mixHex(baseHex, ribHex, 0.35);
        ctx.lineWidth = Math.max(1.5, size * 0.005);
        ctx.strokeRect(x + cw * 0.14, y + cw * 0.14, cw * 0.72, cw * 0.72);
      }
    }
  } else if (ceilingType === "flat-skylight") {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    const pad = size * 0.14;
    ctx.fillStyle = mixHex(baseHex, "#EAF3FA", 0.65);
    ctx.fillRect(pad, pad, size - pad * 2, size - pad * 2);
    ctx.strokeStyle = shiftHex(baseHex, -22);
    ctx.lineWidth = Math.max(2, size * 0.01);
    ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, pad);
    ctx.lineTo(size * 0.5, size - pad);
    ctx.moveTo(pad, size * 0.5);
    ctx.lineTo(size - pad, size * 0.5);
    ctx.stroke();
  } else if (ceilingType === "vault-ribbed") {
    ctx.strokeStyle = shiftHex(baseHex, -26);
    ctx.lineWidth = Math.max(4, size * 0.02);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size, size);
    ctx.moveTo(size, 0);
    ctx.lineTo(0, size);
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.moveTo(0, size * 0.5);
    ctx.lineTo(size, size * 0.5);
    ctx.stroke();
  } else if (ceilingType === "barrel-painted") {
    // Soft blue vault sky with thin gilt ribs
    paintSoftGrain(ctx, size, baseHex, rng, 12, 34);
    ctx.strokeStyle = ribHex;
    ctx.lineWidth = Math.max(3, size * 0.014);
    for (let i = 1; i <= 3; i += 1) {
      const x = (i * size) / 4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
  } else if (ceilingType === "beams-timber" || ceilingType === "pitched-cottage") {
    const beamHex = pack.architecture?.ceilingRibColor ?? shiftHex(pack.palette.floor, -12);
    const beams = 4;
    const bw = size / beams;
    ctx.fillStyle = beamHex;
    for (let i = 0; i < beams; i += 1) {
      ctx.fillRect(i * bw, 0, bw * 0.22, size);
    }
  } else if (ceilingType === "steel-truss") {
    ctx.strokeStyle = "#3A3A3D";
    ctx.lineWidth = Math.max(3, size * 0.014);
    ctx.strokeRect(size * 0.04, size * 0.04, size * 0.92, size * 0.92);
    for (let i = 0; i < 4; i += 1) {
      const x = (i * size) / 4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + size / 4, size);
      ctx.stroke();
    }
  } else if (ceilingType === "stepped-deco") {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    for (let s = 1; s <= 3; s += 1) {
      const m = s * size * 0.09;
      ctx.fillStyle = shiftHex(baseHex, s * 10);
      ctx.fillRect(m, m, size - m * 2, size - m * 2);
      ctx.strokeStyle = ribHex;
      ctx.lineWidth = Math.max(2, size * 0.007);
      ctx.strokeRect(m, m, size - m * 2, size - m * 2);
    }
  } else if (ceilingType === "lattice-wood") {
    const wood = pack.architecture?.ceilingRibColor ?? "#5C3A21";
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    const cells = 6;
    const cw = size / cells;
    ctx.strokeStyle = wood;
    ctx.lineWidth = Math.max(3, size * 0.015);
    for (let i = 0; i <= cells; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * cw, 0);
      ctx.lineTo(i * cw, size);
      ctx.moveTo(0, i * cw);
      ctx.lineTo(size, i * cw);
      ctx.stroke();
    }
  } else if (ceilingType === "painted-night") {
    // Deep lapis night sky ceiling with small geometric gold stars (Egyptian temple)
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);
    const starColor = pack.palette.accent === "#2C8C87" ? "#D8B25C" : pack.palette.accent;
    ctx.fillStyle = starColor;
    const grid = 6;
    const step = size / grid;
    for (let r = 0; r < grid; r += 1) {
      for (let c = 0; c < grid; c += 1) {
        const cx = (c + 0.5 + (rng() - 0.5) * 0.25) * step;
        const cy = (r + 0.5 + (rng() - 0.5) * 0.25) * step;
        const rad = size * 0.014;
        ctx.beginPath();
        for (let k = 0; k < 5; k += 1) {
          const a1 = (k * Math.PI * 2) / 5 - Math.PI / 2;
          const a2 = a1 + Math.PI / 5;
          if (k === 0) ctx.moveTo(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad);
          else ctx.lineTo(cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad);
          ctx.lineTo(cx + Math.cos(a2) * rad * 0.45, cy + Math.sin(a2) * rad * 0.45);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  const ceilRepeat = ceilingType === "flat-skylight" || ceilingType === "stepped-deco" ? 1 : 2;
  return finalizeRepeatTexture(canvas, ceilRepeat, ceilRepeat, true);
}

function paintLightPoolTexture(poolColor: string): THREE.CanvasTexture | null {
  const pair = makeCanvas(128);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const [r, g, b] = hexToRgb(poolColor);
  const grad = ctx.createRadialGradient(64, 38, 6, 64, 64, 62);
  grad.addColorStop(0, rgbCss(r, g, b, 0.85));
  grad.addColorStop(0.45, rgbCss(r, g, b, 0.35));
  grad.addColorStop(1, rgbCss(r, g, b, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function paintBlobShadowTexture(): THREE.CanvasTexture | null {
  const pair = makeCanvas(128);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, "rgba(18, 16, 14, 0.42)");
  grad.addColorStop(0.55, "rgba(18, 16, 14, 0.16)");
  grad.addColorStop(1, "rgba(18, 16, 14, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function paintFloorDecalTexture(pack: ThemePack): THREE.CanvasTexture | null {
  const kind = pack.lighting.floorDecalPattern;
  if (!kind || kind === "none") return null;
  const pair = makeCanvas(128);
  if (!pair) return null;
  const { canvas, ctx } = pair;
  const tints = pack.lighting.floorDecalTints ?? [pack.palette.accent];

  if (kind === "stained-glass") {
    const [r1, g1, b1] = hexToRgb(tints[0] ?? "#2F4B7C");
    const [r2, g2, b2] = hexToRgb(tints[1] ?? "#8E2F3B");
    const gA = ctx.createRadialGradient(44, 64, 4, 44, 64, 46);
    gA.addColorStop(0, rgbCss(r1, g1, b1, 0.38));
    gA.addColorStop(1, rgbCss(r1, g1, b1, 0));
    ctx.fillStyle = gA;
    ctx.fillRect(0, 0, 128, 128);
    const gB = ctx.createRadialGradient(84, 64, 4, 84, 64, 42);
    gB.addColorStop(0, rgbCss(r2, g2, b2, 0.32));
    gB.addColorStop(1, rgbCss(r2, g2, b2, 0));
    ctx.fillStyle = gB;
    ctx.fillRect(0, 0, 128, 128);
  } else if (kind === "mashrabiya") {
    ctx.fillStyle = "rgba(255, 245, 224, 0.24)";
    for (let r = 1; r <= 4; r += 1) {
      for (let c = 1; c <= 4; c += 1) {
        const cx = c * 25;
        const cy = r * 25;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 8);
        ctx.lineTo(cx + 8, cy);
        ctx.lineTo(cx, cy + 8);
        ctx.lineTo(cx - 8, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (kind === "lantern-pool") {
    const [r, g, b] = hexToRgb(tints[0] ?? "#FFCE8F");
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
    grad.addColorStop(0, rgbCss(r, g, b, 0.36));
    grad.addColorStop(1, rgbCss(r, g, b, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a complete procedural texture bundle for a ThemePack at the requested
 * resolution (`256` low tier, `512` medium/high). Caller MUST call `dispose()` on eviction.
 */
export function buildThemeTextureBundle(
  pack: ThemePack,
  sizePx: 256 | 512 = 512,
): ThemeTextureBundle {
  const arch = pack.architecture;
  const wallKit: WallTreatment = arch?.wallKit ?? "plaster";
  const floorKit: FloorPattern = arch?.floorKit ?? "wide-plank";
  const ceilingKit: CeilingType = arch?.ceilingKit ?? "coffered";

  const wall = paintWallTexture(wallKit, pack, sizePx, false);
  const secondaryWall = pack.materials?.secondaryWallColor
    ? paintWallTexture(
        wallKit === "brick-painted" ? "concrete-panels" : wallKit,
        pack,
        sizePx,
        true,
      )
    : null;
  const floor = paintFloorTexture(floorKit, pack, sizePx);
  const ceiling =
    ceilingKit === "open-sky" || ceilingKit === "muqarnas-lite"
      ? null
      : paintCeilingTexture(ceilingKit, pack, sizePx);
  const lightPool = paintLightPoolTexture(
    pack.lighting.artworkPool?.color ?? pack.lighting.artworkSpot.color,
  );
  const blobShadow = paintBlobShadowTexture();
  const floorDecal = paintFloorDecalTexture(pack);

  const mainTexCount =
    (wall ? 1 : 0) + (secondaryWall ? 1 : 0) + (floor ? 1 : 0) + (ceiling ? 1 : 0);
  const decalTexCount = (lightPool ? 1 : 0) + (blobShadow ? 1 : 0) + (floorDecal ? 1 : 0);
  // RGBA 4 bytes/px + ~33% mipmaps
  const estimatedBytes = Math.round(
    mainTexCount * sizePx * sizePx * 4 * 1.33 + decalTexCount * 128 * 128 * 4,
  );

  const textures = [wall, secondaryWall, floor, ceiling, lightPool, blobShadow, floorDecal];
  let disposed = false;

  return {
    themeId: pack.themeId,
    sizePx,
    wall,
    secondaryWall,
    floor,
    ceiling,
    lightPool,
    blobShadow,
    floorDecal,
    estimatedBytes,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const tex of textures) {
        tex?.dispose();
      }
    },
  };
}
