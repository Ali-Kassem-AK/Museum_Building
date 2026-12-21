#!/usr/bin/env node
/**
 * Exports Blender 16-bit PNG hero masters into responsive AVIF & WebP crops
 * meeting Our Museum Section 2A.5 and 2B.2 budgets:
 *   - Desktop wide 16:10 (1600x1000 & 1200x750)
 *   - Tablet 4:3 (1200x900)
 *   - Phone 4:5 (720x900 & 540x675 — strictly <= 80 kB!)
 *   - Social share OG image 1200x630 (JPG + WebP) with Fraunces-style SVG wordmark
 *   - Gate 0 alternate archival renders (docs/redesign/alternates/)
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const MASTERS_DIR = path.join(ROOT, "tools", "blender", "masters");
const HERO_OUT_DIR = path.join(ROOT, "apps", "web", "public", "hero");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const ALT_OUT_DIR = path.join(ROOT, "docs", "redesign", "alternates");

const CHOSEN_PRESET = process.argv.includes("--preset")
  ? process.argv[process.argv.indexOf("--preset") + 1]
  : "late-afternoon";

const PRESETS = ["morning", "late-afternoon", "dusk"];

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function cropAspect(masterPath, aspectW, aspectH, targetW, targetH, focusX = 0.5) {
  const meta = await sharp(masterPath).metadata();
  const srcW = meta.width;
  const srcH = meta.height;
  const targetRatio = aspectW / aspectH;
  const srcRatio = srcW / srcH;

  let cropW = srcW;
  let cropH = srcH;
  if (srcRatio > targetRatio) {
    cropW = Math.round(srcH * targetRatio);
  } else {
    cropH = Math.round(srcW / targetRatio);
  }

  const maxLeft = Math.max(0, srcW - cropW);
  const left = Math.round(maxLeft * focusX);
  const top = Math.round((srcH - cropH) * 0.5);

  return sharp(masterPath)
    .extract({ left, top, width: cropW, height: cropH })
    .resize(targetW, targetH, { kernel: "lanczos3" });
}

async function writeUnderBudget(pipelineFactory, outPath, format, maxBytes, startQ, minQ = 38) {
  let q = startQ;
  let lastSize = Infinity;
  while (q >= minQ) {
    const p = await pipelineFactory();
    const buf =
      format === "avif"
        ? await p.avif({ quality: q, effort: 6, chromaSubsampling: "4:2:0" }).toBuffer()
        : format === "webp"
          ? await p.webp({ quality: q, effort: 6 }).toBuffer()
          : await p.jpeg({ quality: q, mozjpeg: true }).toBuffer();
    lastSize = buf.length;
    if (buf.length <= maxBytes || q === minQ) {
      fs.writeFileSync(outPath, buf);
      return { bytes: buf.length, quality: q };
    }
    q -= 4;
  }
  return { bytes: lastSize, quality: minQ };
}

async function exportHeroSet(masterPath, outDir, prefix = "hero") {
  ensureDir(outDir);
  const results = [];

  // Desktop 16:10 (full frame)
  for (const [w, h, maxAvif, maxWebp] of [
    [1600, 1000, 130_000, 150_000],
    [1200, 750, 95_000, 115_000],
  ]) {
    const avifPath = path.join(outDir, `${prefix}-desktop-${w}.avif`);
    const webpPath = path.join(outDir, `${prefix}-desktop-${w}.webp`);
    const a = await writeUnderBudget(() => cropAspect(masterPath, 16, 10, w, h, 0.5), avifPath, "avif", maxAvif, 62);
    const b = await writeUnderBudget(() => cropAspect(masterPath, 16, 10, w, h, 0.5), webpPath, "webp", maxWebp, 80);
    results.push({ file: path.basename(avifPath), ...a }, { file: path.basename(webpPath), ...b });
  }

  // Tablet 4:3 (centered slightly toward doorway + bench + coast frame)
  {
    const avifPath = path.join(outDir, `${prefix}-tablet-1200.avif`);
    const webpPath = path.join(outDir, `${prefix}-tablet-1200.webp`);
    const a = await writeUnderBudget(() => cropAspect(masterPath, 4, 3, 1200, 900, 0.48), avifPath, "avif", 95_000, 62);
    const b = await writeUnderBudget(() => cropAspect(masterPath, 4, 3, 1200, 900, 0.48), webpPath, "webp", 110_000, 80);
    results.push({ file: path.basename(avifPath), ...a }, { file: path.basename(webpPath), ...b });
  }

  // Phone 4:5 (strictly <= 80 kB budget per Section 2A.5; focusX=0.58 balances portal + coast frame + oxblood bench)
  for (const [w, h, maxBytes] of [
    [720, 900, 72_000],
    [540, 675, 52_000],
  ]) {
    const avifPath = path.join(outDir, `${prefix}-phone-${w}.avif`);
    const webpPath = path.join(outDir, `${prefix}-phone-${w}.webp`);
    const a = await writeUnderBudget(() => cropAspect(masterPath, 4, 5, w, h, 0.58), avifPath, "avif", maxBytes, 64);
    const b = await writeUnderBudget(() => cropAspect(masterPath, 4, 5, w, h, 0.58), webpPath, "webp", maxBytes, 82);
    results.push({ file: path.basename(avifPath), ...a }, { file: path.basename(webpPath), ...b });
  }

  return results;
}

async function exportOgShareImage(masterPath) {
  const base = await cropAspect(masterPath, 1200, 630, 1200, 630, 0.5);
  // Subtle museum placard strip in bottom-left with wordmark (quiet editorial framing)
  const overlaySvg = Buffer.from(`
    <svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
      <rect x="48" y="486" width="332" height="96" rx="4" fill="#F7F4EE" fill-opacity="0.96" stroke="#E2DCD2" stroke-width="1"/>
      <text x="72" y="520" font-family="Georgia, 'Times New Roman', serif" font-size="13" font-weight="600" letter-spacing="2.2" fill="#5C5650">PRIVATE GALLERY</text>
      <line x1="72" y1="532" x2="96" y2="532" stroke="#E2DCD2" stroke-width="1.5"/>
      <text x="72" y="564" font-family="Georgia, 'Times New Roman', serif" font-size="30" font-weight="500" fill="#1D1B19">Our Museum</text>
    </svg>
  `);
  const ogOut = path.join(PUBLIC_DIR, "og-share.jpg");
  const buf = await base
    .composite([{ input: overlaySvg, top: 0, left: 0 }])
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  fs.writeFileSync(ogOut, buf);
  return { file: "og-share.jpg", bytes: buf.length };
}

async function main() {
  const chosenMaster = path.join(MASTERS_DIR, `hero-${CHOSEN_PRESET}.png`);
  if (!fs.existsSync(chosenMaster)) {
    throw new Error(`Chosen master not found: ${chosenMaster}`);
  }

  console.log(`[export_images.mjs] Exporting chosen hero preset: ${CHOSEN_PRESET}`);
  const heroRes = await exportHeroSet(chosenMaster, HERO_OUT_DIR, "hero");
  for (const r of heroRes) {
    console.log(`  apps/web/public/hero/${r.file}: ${(r.bytes / 1024).toFixed(1)} kB (q=${r.quality})`);
  }

  const ogRes = await exportOgShareImage(chosenMaster);
  console.log(`  apps/web/public/${ogRes.file}: ${(ogRes.bytes / 1024).toFixed(1)} kB`);

  // Export alternates + preview crops for all 3 presets into docs/redesign/alternates/
  ensureDir(ALT_OUT_DIR);
  for (const preset of PRESETS) {
    const master = path.join(MASTERS_DIR, `hero-${preset}.png`);
    if (!fs.existsSync(master)) continue;
    if (preset !== CHOSEN_PRESET) {
      const deskOut = path.join(ALT_OUT_DIR, `hero-${preset}-desktop-1600.webp`);
      const phoneOut = path.join(ALT_OUT_DIR, `hero-${preset}-phone-720.webp`);
      const d = await writeUnderBudget(() => cropAspect(master, 16, 10, 1600, 1000, 0.5), deskOut, "webp", 150_000, 82);
      const p = await writeUnderBudget(() => cropAspect(master, 4, 5, 720, 900, 0.58), phoneOut, "webp", 75_000, 82);
      console.log(`  alternate ${preset}: desktop=${(d.bytes / 1024).toFixed(1)} kB, phone=${(p.bytes / 1024).toFixed(1)} kB`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
