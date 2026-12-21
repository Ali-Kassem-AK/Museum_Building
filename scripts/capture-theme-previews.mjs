#!/usr/bin/env node
/**
 * Generates the 5 Look-step theme preview renders (16:10 WebP, <= 60 kB each)
 * into apps/web/public/themes/<id>.webp (Section 2B.2 & 7.5, R-082).
 *
 * Uses Blender 5.3 Cycles OptiX via tools/blender/render.py --themes (matching each
 * theme's exact architectural palette in themeCatalog.ts with consistent 37-39mm gallery framing),
 * then encodes via sharp to 800x500 WebP <= 60 kB.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const MASTERS = path.join(ROOT, "tools", "blender", "masters");
const OUT = path.join(ROOT, "apps", "web", "public", "themes");

const THEME_IDS = [
  "cherry-blossom-garden",
  "grand-gallery",
  "white-cube",
  "starry-night",
  "cozy-cottage",
];

function findBlender() {
  const candidates = [
    process.env.BLENDER_BIN,
    "blender",
    "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe",
    "C:\\Program Files\\Blender Foundation\\Blender 4.3\\blender.exe",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore" });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

const skipRender = process.argv.includes("--export-only");
fs.mkdirSync(MASTERS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

if (!skipRender) {
  const blender = findBlender();
  if (!blender) {
    console.error("[capture-theme-previews] Blender executable not found on PATH or standard install dirs.");
    process.exit(1);
  }
  console.log(`[capture-theme-previews] Rendering 5 theme previews via ${blender}...`);
  execFileSync(
    blender,
    [
      "--background",
      "--python",
      path.join(ROOT, "tools", "blender", "render.py"),
      "--",
      "--themes",
      "--width",
      "1600",
      "--height",
      "1000",
      "--samples",
      "128",
      "--bit-depth",
      "16",
      "--out-dir",
      MASTERS,
    ],
    { stdio: "inherit" },
  );
}

for (const id of THEME_IDS) {
  const src = path.join(MASTERS, `theme-${id}.png`);
  if (!fs.existsSync(src)) {
    console.error(`[capture-theme-previews] Missing master render: ${src}`);
    process.exit(1);
  }
  const dest = path.join(OUT, `${id}.webp`);
  let quality = 82;
  let written = 0;
  while (quality >= 48) {
    const buf = await sharp(src)
      .resize(800, 500, { fit: "cover" })
      .webp({ quality, effort: 6 })
      .toBuffer();
    if (buf.length <= 58 * 1024 || quality <= 48) {
      fs.writeFileSync(dest, buf);
      written = buf.length;
      break;
    }
    quality -= 5;
  }
  console.log(`  wrote ${id}.webp: ${(written / 1024).toFixed(1)} kB (q=${quality})`);
  if (written > 60 * 1024) {
    console.error(`[capture-theme-previews] Exceeded 60 kB budget for ${id}.webp!`);
    process.exit(1);
  }
}

console.log("[capture-theme-previews] All 5 theme previews ready.");
