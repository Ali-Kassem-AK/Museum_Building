#!/usr/bin/env node
/**
 * Phase 9 Real-Engine Theme Preview & Benchmark Capture Script (Sections 1.3, 5.3, 11).
 *
 * Launches the real production web bundle (`apps/web/dist/`), renders EVERY discovered
 * theme pack on the exact same seeded 40-photo museum (`seed=202640`) and camera angle
 * inside the real React Three Fiber 3D engine (NEVER Blender), and writes:
 *
 *   1. `apps/web/public/themes/<theme-id>/preview.webp` (4:3, 640x480, <= 40 KB)
 *   2. `docs/phase9/themes/<theme-id>-desktop.png` (1280x720)
 *   3. `docs/phase9/themes/<theme-id>-phone.png` (390x844)
 *   4. `docs/phase9/themes/contact-sheet-phone.png` (5x3 grid of all 15 themes at phone ratio)
 *   5. `docs/phase9/themes/metrics.json` & `docs/phase9/themes/PERF_AND_DIFF.md`
 *      (per-theme draw calls, triangles, textures, heap, FPS, and pairwise pixel MAE proving
 *       no two themes are near-identical).
 *
 * Usage:
 *   node scripts/capture-theme-previews.mjs
 *   node scripts/capture-theme-previews.mjs --only=grand-gallery,art-deco
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const PUBLIC_THEMES_DIR = path.join(ROOT, "apps", "web", "public", "themes");
const REVIEW_DIR = path.join(ROOT, "docs", "phase9", "themes");
const MANIFEST_PATH = path.join(ROOT, "packages", "shared", "src", "generated", "themeManifest.json");

const SEED = 202640;
const PHOTO_COUNT = 40;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".avif": "image/avif",
};

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      let filePath = path.join(rootDir, rel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function encodeWebpUnder40KB(pngBuf, outPath) {
  for (const quality of [82, 74, 66, 58, 48]) {
    const webp = await sharp(pngBuf)
      .resize(640, 480, { fit: "cover", position: "center" })
      .webp({ quality, effort: 5 })
      .toBuffer();
    if (webp.length <= 40 * 1024 || quality === 48) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, webp);
      return webp.length;
    }
  }
  return 0;
}

async function computeSmallRgb(pngBuf) {
  const { data } = await sharp(pngBuf)
    .resize(64, 48, { fit: "cover" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data;
}

function rgbMae(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

async function buildContactSheet(themeIds, reviewDir) {
  const cols = 5;
  const rows = Math.ceil(themeIds.length / cols);
  const cellW = 195;
  const cellH = 360;
  const labelH = 32;
  const pad = 12;
  const totalW = cols * cellW + (cols + 1) * pad;
  const totalH = rows * (cellH + labelH) + (rows + 1) * pad;

  const composites = [];
  for (let i = 0; i < themeIds.length; i += 1) {
    const id = themeIds[i];
    const phonePath = path.join(reviewDir, `${id}-phone.png`);
    if (!fs.existsSync(phonePath)) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = pad + col * (cellW + pad);
    const top = pad + row * (cellH + labelH + pad);

    const resized = await sharp(phonePath)
      .resize(cellW, cellH, { fit: "cover", position: "center" })
      .png()
      .toBuffer();
    composites.push({ input: resized, left, top });

    const svgLabel = Buffer.from(
      `<svg width="${cellW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect width="100%" height="100%" fill="#F7F4EE"/>` +
        `<text x="${cellW / 2}" y="21" font-family="sans-serif" font-size="12" font-weight="600" fill="#1D1B19" text-anchor="middle">${id}</text>` +
        `</svg>`,
    );
    composites.push({ input: svgLabel, left, top: top + cellH });
  }

  const outPath = path.join(reviewDir, "contact-sheet-phone.png");
  await sharp({
    create: {
      width: totalW,
      height: totalH,
      channels: 4,
      background: { r: 239, g: 234, b: 226, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 8 })
    .toFile(outPath);
  return outPath;
}

async function waitForThemeReady(page, expectedThemeId) {
  await page.waitForFunction(
    (tid) => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      return Boolean(
        d &&
          d.sceneSource === "generated" &&
          d.theme &&
          d.theme.activeId === tid &&
          d.theme.status === "ready" &&
          d.perf.drawCalls > 0,
      );
    },
    expectedThemeId,
    { timeout: 30000 },
  );

  // Position camera cleanly inside the largest gallery room looking diagonally across
  // framed photographs on the main wall, floor pattern, ceiling architecture, doorway/arch,
  // columns, and props (zero clipping into pilasters or props).
  await page.evaluate(() => {
    const d = window.__WALK_DIAGNOSTICS__?.();
    if (!d?.setPlayerPose) return;
    const rooms = d.layoutRooms || [];
    const slots = d.layoutSlots || [];
    // Pick the room with the most image artwork slots
    let bestRoom = null;
    let bestCount = -1;
    for (const r of rooms) {
      if (r.kind === "cinema") continue;
      const cnt = slots.filter((s) => s.roomId === r.id && s.kind === "image").length;
      if (cnt > bestCount) {
        bestCount = cnt;
        bestRoom = r;
      }
    }
    if (bestRoom) {
      const cx = (bestRoom.minX + bestRoom.maxX) * 0.5;
      const cz = (bestRoom.minZ + bestRoom.maxZ) * 0.5;
      const w = bestRoom.maxX - bestRoom.minX;
      const depth = bestRoom.maxZ - bestRoom.minZ;
      const roomImgSlots = slots.filter((s) => s.roomId === bestRoom.id && s.kind === "image");
      // Stand near one unobstructed quadrant facing the richest cluster of framed photos + far doorway
      const camX = bestRoom.minX + Math.max(1.35, w * 0.24);
      const camZ = bestRoom.maxZ - Math.max(1.35, depth * 0.24);
      let targetX = bestRoom.maxX - Math.max(0.4, w * 0.2);
      let targetZ = bestRoom.minZ + Math.max(0.4, depth * 0.12);
      if (roomImgSlots.length > 0) {
        // Aim toward the farthest image artwork cluster on the opposite/side wall
        let bestSlot = roomImgSlots[0];
        let bestDist = -1;
        for (const s of roomImgSlots) {
          const dist = Math.hypot(s.position[0] - camX, s.position[2] - camZ);
          if (dist > bestDist && dist < Math.hypot(w, depth) * 0.92) {
            bestDist = dist;
            bestSlot = s;
          }
        }
        targetX = bestSlot.position[0] * 0.72 + cx * 0.28;
        targetZ = bestSlot.position[2] * 0.72 + cz * 0.28;
      }
      const dx = targetX - camX;
      const dz = targetZ - camZ;
      const yawRad = Math.atan2(-dx, -dz);
      d.setPlayerPose({ x: camX, z: camZ, yawRad });
    }
  });

  // Let procedural textures, artwork thumbnails -> 1K textures, and particles settle
  await page.waitForTimeout(2100);
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    console.error("[capture-theme-previews] apps/web/dist/index.html missing. Run `pnpm run build` first.");
    process.exit(1);
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error("[capture-theme-previews] themeManifest.json missing. Run `pnpm run generate:themes` first.");
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const filterSet = onlyArg
    ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean))
    : null;
  const targets = manifest.filter((m) => !filterSet || filterSet.has(m.themeId));

  fs.mkdirSync(REVIEW_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  const metrics = [];
  const rgbSamples = new Map();

  try {
    // 1. Desktop context (1280x720) — also produces 4:3 card preview.webp (<= 40 KB)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const desktopPage = await desktopCtx.newPage();

    // 2. Phone context (390x844, touch, 4GB/4c low-mid tier)
    const phoneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await phoneCtx.addInitScript(() => {
      Object.defineProperty(navigator, "deviceMemory", { value: 4, configurable: true });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: 4, configurable: true });
    });
    const phonePage = await phoneCtx.newPage();

    for (let i = 0; i < targets.length; i += 1) {
      const entry = targets[i];
      const id = entry.themeId;
      const url = `${baseUrl}/?debug=1&captureTheme=${encodeURIComponent(id)}&seed=${SEED}&photos=${PHOTO_COUNT}&hideHud=1#walk`;

      if (i === 0) {
        await desktopPage.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        await phonePage.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      } else {
        await desktopPage.evaluate((nextId) => {
          const d = window.__WALK_DIAGNOSTICS__?.();
          d?.setCaptureTheme?.(nextId);
        }, id);
        await phonePage.evaluate((nextId) => {
          const d = window.__WALK_DIAGNOSTICS__?.();
          d?.setCaptureTheme?.(nextId);
        }, id);
      }

      await waitForThemeReady(desktopPage, id);
      await waitForThemeReady(phonePage, id);

      const deskDiag = await desktopPage.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
      const phoneDiag = await phonePage.evaluate(() => window.__WALK_DIAGNOSTICS__?.());

      const deskBuf = await desktopPage.screenshot({ type: "png" });
      const phoneBuf = await phonePage.screenshot({ type: "png" });

      const deskPath = path.join(REVIEW_DIR, `${id}-desktop.png`);
      const phonePath = path.join(REVIEW_DIR, `${id}-phone.png`);
      fs.writeFileSync(deskPath, deskBuf);
      fs.writeFileSync(phonePath, phoneBuf);

      const previewPath = path.join(PUBLIC_THEMES_DIR, id, "preview.webp");
      const previewBytes = await encodeWebpUnder40KB(deskBuf, previewPath);
      // Mirror into dist/ too if present
      const distPreviewPath = path.join(DIST_DIR, "themes", id, "preview.webp");
      fs.mkdirSync(path.dirname(distPreviewPath), { recursive: true });
      fs.copyFileSync(previewPath, distPreviewPath);

      rgbSamples.set(id, await computeSmallRgb(deskBuf));

      const row = {
        themeId: id,
        category: entry.category,
        previewKB: Math.round((previewBytes / 1024) * 10) / 10,
        desktop: {
          drawCalls: deskDiag.perf.drawCalls,
          triangles: deskDiag.perf.triangles,
          textures: deskDiag.perf.textures,
          geometries: deskDiag.perf.geometries,
          heapMB: deskDiag.perf.memoryMB,
          avgFps: deskDiag.perf.avgFps,
          propsPlaced: deskDiag.theme.propCount,
          propColliders: deskDiag.theme.propColliderCount,
        },
        phone: {
          tier: phoneDiag.quality?.effectiveTier ?? "unknown",
          drawCalls: phoneDiag.perf.drawCalls,
          triangles: phoneDiag.perf.triangles,
          textures: phoneDiag.perf.textures,
          heapMB: phoneDiag.perf.memoryMB,
          avgFps: phoneDiag.perf.avgFps,
        },
      };
      metrics.push(row);
      console.log(
        `[${String(i + 1).padStart(2, "0")}/${targets.length}] ${id.padEnd(28)} preview=${row.previewKB}KB  desk(dc=${row.desktop.drawCalls}, tris=${row.desktop.triangles}, tex=${row.desktop.textures})  phone(dc=${row.phone.drawCalls}, fps=${row.phone.avgFps}, heap=${row.phone.heapMB}MB)`,
      );
    }

    await desktopCtx.close();
    await phoneCtx.close();
  } finally {
    await browser.close();
    server.close();
  }

  // Pairwise pixel MAE check proving no two themes are near-identical
  let minPair = { a: "", b: "", mae: Number.POSITIVE_INFINITY };
  const sampleIds = Array.from(rgbSamples.keys());
  for (let i = 0; i < sampleIds.length; i += 1) {
    for (let j = i + 1; j < sampleIds.length; j += 1) {
      const a = sampleIds[i];
      const b = sampleIds[j];
      const mae = rgbMae(rgbSamples.get(a), rgbSamples.get(b));
      if (mae < minPair.mae) {
        minPair = { a, b, mae: Math.round(mae * 10) / 10 };
      }
    }
  }

  const allIds = manifest.map((m) => m.themeId);
  const contactSheetPath = await buildContactSheet(allIds, REVIEW_DIR);

  const report = {
    seed: SEED,
    photoCount: PHOTO_COUNT,
    capturedAt: new Date().toISOString(),
    closestPair: minPair,
    metrics,
  };
  fs.writeFileSync(path.join(REVIEW_DIR, "metrics.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");

  const mdLines = [
    "# Phase 9 — Engine-Captured Theme Performance & Pixel Distinctness Report",
    "",
    `- Seeded museum: **${PHOTO_COUNT} photos, seed \`${SEED}\`** (identical layout & camera across all themes)`,
    `- Environment: Headless Chromium + SwiftShader (software WebGL; real phone FPS marked NOT TESTED)`,
    `- Closest pairwise pixel MAE across all ${sampleIds.length} themes: **${minPair.mae} / 255** (\`${minPair.a}\` vs \`${minPair.b}\`)`,
    `- Contact sheet: \`docs/phase9/themes/contact-sheet-phone.png\``,
    "",
    "| Theme ID | Category | Preview (KB) | Desktop Draw Calls | Desktop Tris | Textures | Props | Phone Tier | Phone Draw Calls | Phone Heap (MB) |",
    "|---|---|---:|---:|---:|---:|---:|---|---:|---:|",
    ...metrics.map(
      (m) =>
        `| \`${m.themeId}\` | ${m.category} | ${m.previewKB} | ${m.desktop.drawCalls} | ${m.desktop.triangles} | ${m.desktop.textures} | ${m.desktop.propsPlaced} | ${m.phone.tier} | ${m.phone.drawCalls} | ${m.phone.heapMB ?? "N/A"} |`,
    ),
    "",
  ];
  fs.writeFileSync(path.join(REVIEW_DIR, "PERF_AND_DIFF.md"), mdLines.join("\n"), "utf8");

  console.log(`\nContact sheet saved: ${contactSheetPath}`);
  console.log(`Closest theme pair MAE: ${minPair.mae}/255 (${minPair.a} vs ${minPair.b})`);

  // Enforce hard draw-call (<= 120) and triangle (<= 120k) budgets!
  const violations = [];
  for (const m of metrics) {
    if (m.desktop.drawCalls > 120) violations.push(`${m.themeId}: desktop drawCalls=${m.desktop.drawCalls} > 120`);
    if (m.desktop.triangles > 120000) violations.push(`${m.themeId}: desktop triangles=${m.desktop.triangles} > 120000`);
    if (m.phone.drawCalls > 120) violations.push(`${m.themeId}: phone drawCalls=${m.phone.drawCalls} > 120`);
    if (m.previewKB > 40) violations.push(`${m.themeId}: previewKB=${m.previewKB} > 40 KB`);
  }
  if (minPair.mae < 6.0 && sampleIds.length > 1) {
    violations.push(`Closest themes ${minPair.a} & ${minPair.b} are too visually similar (MAE=${minPair.mae})`);
  }
  if (violations.length > 0) {
    console.error("[capture-theme-previews] BUDGET/DISTINCTNESS VIOLATIONS:");
    for (const v of violations) console.error("  - " + v);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
