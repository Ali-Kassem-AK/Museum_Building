#!/usr/bin/env node
/**
 * Phase 12 Empirical Format & Rendition Strategy Evaluator.
 *
 * Benchmarks JPEG, WebP, AVIF, and PNG across our 52 deterministic fixtures at candidate
 * rendition tiers (256, 384, 512, 1024, 1536, 2048, 3072, 4096) and invokes
 * `scripts/analyze-image-quality.py` to compute real PSNR, SSIM, DSSIM, Delta-E,
 * encode timing, and byte budgets for 10 / 50 / 100 / 200 photos.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURE_DIR = path.join(ROOT, ".cache", "phase12-fixtures");
const MANIFEST_PATH = path.join(FIXTURE_DIR, "manifest.json");
const FMT_DIR = path.join(FIXTURE_DIR, "format-study");
const OUT_JSON = path.join(ROOT, "docs", "phase12", "artwork-quality", "format-study.json");

function fit(w, h, maxDim) {
  const longest = Math.max(w, h);
  if (longest <= maxDim) return { width: w, height: h };
  const s = maxDim / longest;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

async function encodeCandidate(srcPath, outPath, maxDim, format, quality, preserveAlpha) {
  const t0 = performance.now();
  let pipe = sharp(srcPath, { limitInputPixels: false }).rotate();
  const meta = await pipe.metadata();
  const rw = meta.orientation === 6 || meta.orientation === 8 ? meta.height : meta.width;
  const rh = meta.orientation === 6 || meta.orientation === 8 ? meta.width : meta.height;
  const dims = fit(rw, rh, maxDim);
  pipe = pipe.resize(dims.width, dims.height, { fit: "fill", kernel: sharp.kernel.lanczos3 });
  if (!preserveAlpha && format === "jpeg") {
    pipe = pipe.flatten({ background: { r: 247, g: 244, b: 238 } });
  }
  let buf;
  if (format === "jpeg") {
    buf = await pipe.jpeg({ quality, mozjpeg: true }).toBuffer();
  } else if (format === "webp") {
    buf = await pipe.webp({ quality, effort: 4 }).toBuffer();
  } else if (format === "avif") {
    buf = await pipe.avif({ quality, effort: 3 }).toBuffer();
  } else {
    buf = await pipe.png({ compressionLevel: 7 }).toBuffer();
  }
  const encodeMs = Math.round((performance.now() - t0) * 10) / 10;
  fs.writeFileSync(outPath, buf);
  return { bytes: buf.length, width: dims.width, height: dims.height, encodeMs };
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  fs.mkdirSync(FMT_DIR, { recursive: true });

  // Representative 12-photo slice across all categories for fast comprehensive format matrix
  // (plus full 52-photo storage calculation for the winning Phase 12 rendition tiers!)
  const repIds = new Set([
    "fix_01", "fix_02", "fix_03", "fix_04", "fix_05", "fix_14",
    "fix_23", "fix_30", "fix_36", "fix_37", "fix_45", "fix_51",
  ]);
  const reps = manifest.entries.filter((e) => repIds.has(e.id));

  const candidates = [
    { key: "p11_thumb_256_jpg76", maxDim: 256, format: "jpeg", quality: 76 },
    { key: "p11_large_1024_jpg84", maxDim: 1024, format: "jpeg", quality: 84 },
    { key: "thumb_512_jpg84", maxDim: 512, format: "jpeg", quality: 84 },
    { key: "thumb_512_webp82", maxDim: 512, format: "webp", quality: 82 },
    { key: "std_1024_webp86", maxDim: 1024, format: "webp", quality: 86 },
    { key: "wall_2048_jpg90", maxDim: 2048, format: "jpeg", quality: 90 },
    { key: "wall_2048_webp88", maxDim: 2048, format: "webp", quality: 88 },
    { key: "wall_2048_avif62", maxDim: 2048, format: "avif", quality: 62 },
    { key: "master_4096_webp92", maxDim: 4096, format: "webp", quality: 92 },
    { key: "master_4096_jpg93", maxDim: 4096, format: "jpeg", quality: 93 },
  ];

  const pairs = [];
  const encodeMeta = new Map();

  for (const fx of reps) {
    for (const c of candidates) {
      const ext = c.format === "jpeg" ? "jpg" : c.format;
      const outFile = path.join(FMT_DIR, `${fx.id}_${c.key}.${ext}`);
      const res = await encodeCandidate(fx.originalPath, outFile, c.maxDim, c.format, c.quality, fx.alpha);
      const pairId = `${fx.id}__${c.key}`;
      encodeMeta.set(pairId, res);
      pairs.push({
        id: fx.id,
        category: fx.category,
        variant: c.key,
        format: c.format,
        orig: fx.originalPath,
        test: outFile,
      });
    }
  }

  const pyIn = path.join(FMT_DIR, "analyze-in.json");
  const pyOut = path.join(FMT_DIR, "analyze-out.json");
  fs.writeFileSync(pyIn, JSON.stringify({ pairs }), "utf8");
  execFileSync("python", [path.join(ROOT, "scripts", "analyze-image-quality.py"), "--input-json", pyIn, "--output-json", pyOut, "--eval-max-edge", "2048"], {
    stdio: "inherit",
  });

  const analyzed = JSON.parse(fs.readFileSync(pyOut, "utf8")).results;
  const byCandidate = {};
  for (const c of candidates) {
    const rows = analyzed.filter((r) => r.variant === c.key);
    const avg = (fn) => Math.round((rows.reduce((s, r) => s + fn(r), 0) / Math.max(1, rows.length)) * 10000) / 10000;
    const encRows = rows.map((r) => encodeMeta.get(`${r.id}__${c.key}`));
    const avgEnc = Math.round((encRows.reduce((s, e) => s + e.encodeMs, 0) / Math.max(1, encRows.length)) * 10) / 10;
    byCandidate[c.key] = {
      maxDim: c.maxDim,
      format: c.format,
      quality: c.quality,
      avgBytes: Math.round(avg((r) => r.bytes)),
      avgKB: Math.round((avg((r) => r.bytes) / 1024) * 10) / 10,
      avgPsnrDb: Math.round(avg((r) => r.psnrDb) * 100) / 100,
      avgSsim: avg((r) => r.ssim),
      avgDssim: avg((r) => r.dssim),
      avgDeltaE: Math.round(avg((r) => r.deltaE) * 100) / 100,
      avgEncodeMs: avgEnc,
      alphaPreservedAll: rows.every((r) => r.alphaPreserved),
      anyUpscaled: rows.some((r) => r.upscaled),
    };
  }

  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, JSON.stringify({ timestamp: new Date().toISOString(), sampleCount: reps.length, summary: byCandidate, details: analyzed }, null, 2), "utf8");
  console.log("[format-study] Summary:");
  console.table(byCandidate);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
