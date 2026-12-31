#!/usr/bin/env node
/**
 * Generates exact Phase 12 image pipeline renditions for all 52 deterministic synthetic fixtures
 * (matching apps/web/src/creator/mediaProcessor.ts: 512px WebP q84 thumb, 2048px WebP q89 large,
 * conditional <=4096px WebP q93 master ONLY when source > 2048px, zero upscaling, EXIF rotated &
 * stripped, transparency preserved), then runs Python scientific quality analysis (PSNR, SSIM,
 * DSSIM, CIELAB ΔE76) and generates safe visual crop comparison images.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURE_MANIFEST_PATH = path.join(ROOT, ".cache", "phase12-fixtures", "manifest.json");
const OUT_DIR = path.join(ROOT, ".cache", "phase12-fixtures", "phase12-renditions");
const REPORT_DIR = path.join(ROOT, "docs", "phase12", "artwork-quality");
const CROP_DIR = path.join(REPORT_DIR, "comparisons");

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(CROP_DIR, { recursive: true });

const RENDITION_THUMB_MAX_DIM = 512;
const RENDITION_WALL_MAX_DIM = 2048;
const RENDITION_MASTER_MAX_DIM = 4096;
const RENDITION_MASTER_MAX_PIXELS = 16_777_216;

function fitWithinNoUpscale(srcW, srcH, maxEdge, maxPixels) {
  let scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  if (maxPixels && srcW * scale * (srcH * scale) > maxPixels) {
    scale = Math.min(scale, Math.sqrt(maxPixels / (srcW * srcH)));
  }
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

function planRenditions(srcW, srcH) {
  const thumb = fitWithinNoUpscale(srcW, srcH, RENDITION_THUMB_MAX_DIM);
  const large = fitWithinNoUpscale(srcW, srcH, RENDITION_WALL_MAX_DIM);
  const needsMaster = Math.max(srcW, srcH) > RENDITION_WALL_MAX_DIM;
  const master = needsMaster
    ? fitWithinNoUpscale(srcW, srcH, RENDITION_MASTER_MAX_DIM, RENDITION_MASTER_MAX_PIXELS)
    : null;
  return { thumb, large, master };
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(FIXTURE_MANIFEST_PATH, "utf8"));
  const manifestOutPath = path.join(OUT_DIR, "renditions-manifest.json");
  let renditionsManifest;

  if (fs.existsSync(manifestOutPath)) {
    renditionsManifest = JSON.parse(fs.readFileSync(manifestOutPath, "utf8"));
    console.log(`[p12-renditions] Reusing existing ${renditionsManifest.count} Phase 12 rendition sets.`);
  } else {
    const outEntries = [];
    let p11TotalBytes = 0;
    let p12TotalBytes = 0;
    let masterCount = 0;

    for (const fx of manifest.entries) {
      const meta = await sharp(fx.originalPath).metadata();
      const oriented = await sharp(fx.originalPath).rotate().toBuffer({ resolveWithObject: true });
      const srcW = oriented.info.width;
      const srcH = oriented.info.height;
      const hasAlpha = Boolean(fx.hasAlpha || meta.hasAlpha);

      const plan = planRenditions(srcW, srcH);
      const variants = {};

      const writeVariant = async (key, dims, quality) => {
        const fileName = `${fx.id}_${key}.webp`;
        const filePath = path.join(OUT_DIR, fileName);
        const t0 = performance.now();
        const info = await sharp(oriented.data)
          .resize(dims.width, dims.height, { fit: "fill", kernel: sharp.kernel.lanczos3 })
          .webp({ quality, effort: 4, smartSubsample: true, alphaQuality: 95 })
          .toFile(filePath);
        const encodeMs = Math.round((performance.now() - t0) * 10) / 10;
        variants[key] = {
          filePath,
          width: info.width,
          height: info.height,
          mimeType: "image/webp",
          bytes: info.size,
          encodeMs,
          upscaled: info.width > srcW || info.height > srcH,
        };
        return variants[key];
      };

      const thumb = await writeVariant("thumb", plan.thumb, 84);
      const large = await writeVariant("large", plan.large, 89);
      let master = null;
      if (plan.master) {
        master = await writeVariant("master", plan.master, 93);
        masterCount += 1;
      }

      const p11Bytes = fx.phase11.thumbBytes + fx.phase11.largeBytes;
      const p12Bytes = thumb.bytes + large.bytes + (master ? master.bytes : 0);
      p11TotalBytes += p11Bytes;
      p12TotalBytes += p12Bytes;

      outEntries.push({
        id: fx.id,
        category: fx.category,
        sourceWidth: srcW,
        sourceHeight: srcH,
        hasAlpha,
        originalPath: fx.originalPath,
        originalBytes: fx.originalBytes,
        variants,
        p11TotalBytes: p11Bytes,
        p12TotalBytes: p12Bytes,
      });
    }

    renditionsManifest = {
      generatedAt: new Date().toISOString(),
      count: outEntries.length,
      masterCount,
      p11TotalBytes,
      p12TotalBytes,
      p11AvgBytesPerPhoto: Math.round(p11TotalBytes / outEntries.length),
      p12AvgBytesPerPhoto: Math.round(p12TotalBytes / outEntries.length),
      entries: outEntries,
    };
    fs.writeFileSync(manifestOutPath, JSON.stringify(renditionsManifest, null, 2));
  }

  const outEntries = renditionsManifest.entries;
  const fxById = new Map(manifest.entries.map((e) => [e.id, e]));
  const pairs = [];

  for (const e of outEntries) {
    const fx = fxById.get(e.id);
    if (!fx) continue;
    pairs.push({
      id: e.id,
      category: e.category,
      variant: "phase11_wall",
      format: "jpeg",
      orig: fx.originalPath,
      test: fx.phase11.largePath,
    });
    pairs.push({
      id: e.id,
      category: e.category,
      variant: "phase12_wall",
      format: "webp",
      orig: fx.originalPath,
      test: e.variants.large.filePath,
    });
    if (e.variants.master) {
      pairs.push({
        id: e.id,
        category: e.category,
        variant: "phase12_master",
        format: "webp",
        orig: fx.originalPath,
        test: e.variants.master.filePath,
      });
    }
  }

  const cropTargets = [
    { cat: "portrait", name: "crop_portrait_face_eyes.png", cropBox: [0.32, 0.18, 0.68, 0.54] },
    { cat: "fine_text", name: "crop_fine_text_code.png", cropBox: [0.06, 0.16, 0.52, 0.52] },
    { cat: "high_freq", name: "crop_high_freq_resolution.png", cropBox: [0.22, 0.22, 0.68, 0.68] },
    { cat: "gradient", name: "crop_smooth_gradient.png", cropBox: [0.2, 0.25, 0.8, 0.75] },
    { cat: "color_checker", name: "crop_colorchecker_srgb.png", cropBox: [0.1, 0.15, 0.9, 0.85] },
    { cat: "transparent", name: "crop_transparent_alpha.png", cropBox: [0.2, 0.2, 0.8, 0.8] },
  ];
  const cropSheets = [];
  for (const target of cropTargets) {
    const fx = manifest.entries.find((x) => x.category === target.cat);
    const p12 = outEntries.find((x) => x.id === fx?.id);
    if (!fx || !p12) continue;
    cropSheets.push({
      orig: fx.originalPath,
      before: fx.phase11.largePath,
      after: p12.variants.large.filePath,
      out: path.join(CROP_DIR, target.name),
      title: `${target.cat}: Original vs Phase 11 (1024px JPEG 0.84) vs Phase 12 (2048px WebP 0.89)`,
      cropBox: target.cropBox,
    });
  }

  const specPath = path.join(OUT_DIR, "analyze-spec.json");
  const evalOutPath = path.join(OUT_DIR, "analyze-results.json");
  fs.writeFileSync(specPath, JSON.stringify({ pairs, cropSheets }, null, 2));

  console.log(`[p12-renditions] Evaluating ${pairs.length} pairs + ${cropSheets.length} crop sheets...`);
  execFileSync(
    "python",
    [
      path.join(ROOT, "scripts", "analyze-image-quality.py"),
      "--input-json",
      specPath,
      "--output-json",
      evalOutPath,
      "--eval-max-edge",
      "1536",
    ],
    { stdio: "inherit" },
  );

  const evalJson = JSON.parse(fs.readFileSync(evalOutPath, "utf8"));
  const byKey = new Map(evalJson.results.map((r) => [`${r.id}::${r.variant}`, r]));

  const rows = [];
  const agg = {
    phase11_wall: { psnr: [], ssim: [], dssim: [], deltaE: [], bytes: [], alphaOk: 0, alphaTotal: 0, upscaled: 0 },
    phase12_wall: { psnr: [], ssim: [], dssim: [], deltaE: [], bytes: [], alphaOk: 0, alphaTotal: 0, upscaled: 0 },
    phase12_master: { psnr: [], ssim: [], dssim: [], deltaE: [], bytes: [], alphaOk: 0, alphaTotal: 0, upscaled: 0 },
  };

  for (const e of outEntries) {
    const r11 = byKey.get(`${e.id}::phase11_wall`);
    const r12w = byKey.get(`${e.id}::phase12_wall`);
    const r12m = byKey.get(`${e.id}::phase12_master`) || r12w;

    const pushAgg = (bucket, r) => {
      if (!r) return;
      if (Number.isFinite(r.psnrDb)) bucket.psnr.push(r.psnrDb);
      if (Number.isFinite(r.ssim)) bucket.ssim.push(r.ssim);
      if (Number.isFinite(r.dssim)) bucket.dssim.push(r.dssim);
      if (Number.isFinite(r.deltaE)) bucket.deltaE.push(r.deltaE);
      bucket.bytes.push(r.bytes);
      if (e.hasAlpha) {
        bucket.alphaTotal += 1;
        if (r.alphaPreserved) bucket.alphaOk += 1;
      }
      if (r.upscaled) bucket.upscaled += 1;
    };

    pushAgg(agg.phase11_wall, r11);
    pushAgg(agg.phase12_wall, r12w);
    pushAgg(agg.phase12_master, r12m);

    rows.push({
      id: e.id,
      category: e.category,
      sourceDims: `${e.sourceWidth}x${e.sourceHeight}`,
      hasAlpha: e.hasAlpha,
      p11WallDims: r11 ? `${r11.renditionWidth}x${r11.renditionHeight}` : "",
      p11WallBytes: r11?.bytes ?? 0,
      p11PsnrDb: r11?.psnrDb ?? null,
      p11Ssim: r11?.ssim ?? null,
      p11Dssim: r11?.dssim ?? null,
      p11DeltaE: r11?.deltaE ?? null,
      p11AlphaPreserved: r11?.alphaPreserved ?? false,
      p12ThumbDims: `${e.variants.thumb.width}x${e.variants.thumb.height}`,
      p12ThumbBytes: e.variants.thumb.bytes,
      p12WallDims: `${e.variants.large.width}x${e.variants.large.height}`,
      p12WallBytes: e.variants.large.bytes,
      p12WallPsnrDb: r12w?.psnrDb ?? null,
      p12WallSsim: r12w?.ssim ?? null,
      p12WallDssim: r12w?.dssim ?? null,
      p12WallDeltaE: r12w?.deltaE ?? null,
      p12WallAlphaPreserved: r12w?.alphaPreserved ?? false,
      p12MasterDims: e.variants.master
        ? `${e.variants.master.width}x${e.variants.master.height}`
        : `${e.variants.large.width}x${e.variants.large.height}`,
      p12MasterBytes: e.variants.master ? e.variants.master.bytes : e.variants.large.bytes,
      p12MasterPsnrDb: r12m?.psnrDb ?? null,
      p12MasterSsim: r12m?.ssim ?? null,
      p12MasterDssim: r12m?.dssim ?? null,
      p12MasterDeltaE: r12m?.deltaE ?? null,
      anyUpscaled: Boolean(r12w?.upscaled || r12m?.upscaled),
      aspectPreserved: Boolean(r12w?.aspectRatioPreserved && r12m?.aspectRatioPreserved),
    });
  }

  const avg = (arr, d = 3) =>
    arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10 ** d) / 10 ** d : null;

  const summary = {
    fixtureCount: outEntries.length,
    masterCount: renditionsManifest.masterCount,
    phase11Wall: {
      avgBytes: Math.round(avg(agg.phase11_wall.bytes, 0)),
      avgPsnrDb: avg(agg.phase11_wall.psnr, 2),
      avgSsim: avg(agg.phase11_wall.ssim, 4),
      avgDssim: avg(agg.phase11_wall.dssim, 4),
      avgDeltaE76: avg(agg.phase11_wall.deltaE, 2),
      alphaPreserved: `${agg.phase11_wall.alphaOk}/${agg.phase11_wall.alphaTotal}`,
      anyUpscaled: agg.phase11_wall.upscaled > 0,
    },
    phase12Wall: {
      avgBytes: Math.round(avg(agg.phase12_wall.bytes, 0)),
      avgPsnrDb: avg(agg.phase12_wall.psnr, 2),
      avgSsim: avg(agg.phase12_wall.ssim, 4),
      avgDssim: avg(agg.phase12_wall.dssim, 4),
      avgDeltaE76: avg(agg.phase12_wall.deltaE, 2),
      alphaPreserved: `${agg.phase12_wall.alphaOk}/${agg.phase12_wall.alphaTotal}`,
      anyUpscaled: agg.phase12_wall.upscaled > 0,
    },
    phase12Master: {
      avgBytes: Math.round(avg(agg.phase12_master.bytes, 0)),
      avgPsnrDb: avg(agg.phase12_master.psnr, 2),
      avgSsim: avg(agg.phase12_master.ssim, 4),
      avgDssim: avg(agg.phase12_master.dssim, 4),
      avgDeltaE76: avg(agg.phase12_master.deltaE, 2),
      alphaPreserved: `${agg.phase12_master.alphaOk}/${agg.phase12_master.alphaTotal}`,
      anyUpscaled: agg.phase12_master.upscaled > 0,
    },
    storage: {
      p11BytesPerPhoto: renditionsManifest.p11AvgBytesPerPhoto,
      p12BytesPerPhoto: renditionsManifest.p12AvgBytesPerPhoto,
      p11Total50MB: Math.round((renditionsManifest.p11AvgBytesPerPhoto * 50) / 10485.76) / 100,
      p12Total50MB: Math.round((renditionsManifest.p12AvgBytesPerPhoto * 50) / 10485.76) / 100,
    },
    rows,
  };

  fs.writeFileSync(
    path.join(REPORT_DIR, "image-quality-comparison.json"),
    JSON.stringify(summary, null, 2),
  );

  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
  ];
  fs.writeFileSync(path.join(REPORT_DIR, "image-quality-comparison.csv"), csvLines.join("\n"));

  console.log("[p12-renditions] Quantitative Summary:");
  console.table({
    phase11_wall_1k_jpg84: summary.phase11Wall,
    phase12_wall_2k_webp89: summary.phase12Wall,
    phase12_master_4k_webp93: summary.phase12Master,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
