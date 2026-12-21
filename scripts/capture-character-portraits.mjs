#!/usr/bin/env node
/**
 * Generates static studio WebP portraits of the existing male and female characters
 * on surface-2 (#EFEAE2) into apps/web/public/characters/{female,male}.webp
 * (Section 2B.2 & 7.10, R-083, R-157).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const MASTERS = path.join(ROOT, "tools", "blender", "masters");
const OUT = path.join(ROOT, "apps", "web", "public", "characters");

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
    console.error("[capture-character-portraits] Blender executable not found.");
    process.exit(1);
  }
  console.log(`[capture-character-portraits] Rendering 2 character portraits via ${blender}...`);
  execFileSync(
    blender,
    [
      "--background",
      "--python",
      path.join(ROOT, "tools", "blender", "render.py"),
      "--",
      "--characters",
      "--width",
      "900",
      "--height",
      "1200",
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

for (const id of ["female", "male"]) {
  const src = path.join(MASTERS, `character-${id}.png`);
  if (!fs.existsSync(src)) {
    console.error(`[capture-character-portraits] Missing master render: ${src}`);
    process.exit(1);
  }
  const dest = path.join(OUT, `${id}.webp`);
  const buf = await sharp(src)
    .resize(480, 640, { fit: "cover" })
    .webp({ quality: 82, effort: 6 })
    .toBuffer();
  fs.writeFileSync(dest, buf);
  console.log(`  wrote ${id}.webp: ${(buf.length / 1024).toFixed(1)} kB`);
}

console.log("[capture-character-portraits] Both character portraits ready.");
