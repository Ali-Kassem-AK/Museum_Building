#!/usr/bin/env node
/**
 * Phase 9 Real-Engine Theme Preview & Proof Capture Script (B3, B7, B12, B14, Section 5.3).
 *
 * Launches the real production web bundle (`apps/web/dist/`), renders discovered theme packs
 * inside the real React Three Fiber 3D engine (NEVER Blender), and writes:
 *
 *   1. `apps/web/public/themes/<theme-id>/preview.webp` (4:3, 800x600, <= 80 KB per B12)
 *   2. `docs/phase9/themes/<theme-id>-desktop.png` (1280x720)
 *   3. `docs/phase9/themes/<theme-id>-phone.png` (390x844)
 *   4. When `--proof-theme=<id>` is passed (B14 proof per theme):
 *        - `<id>-phone-1.png` (390x844 entry / hero framing)
 *        - `<id>-phone-2.png` (390x844 hero close-up)
 *        - `<id>-phone-3.png` (390x844 columns + artworks wall)
 *        - `<id>-phone-4.png` (390x844 doorway / cross-gallery view)
 *        - `<id>-landscape.png` (844x390 landscape)
 *        - `<id>-desktop.png` (1280x720 desktop)
 *        - Automated assertions: all GLB expectedIds loaded, zero failedIds, hero in preview frustum,
 *          mean art-wall band luminance >= 0.25 (B7).
 *   5. When `--silhouettes` is passed:
 *        - `docs/phase9/themes/silhouettes-15.png` (5x3 grayscale silhouette comparison sheet).
 *   6. `docs/phase9/themes/contact-sheet-phone.png`, `metrics.json`, `PERF_AND_DIFF.md`.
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
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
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

async function safeWriteFile(targetPath, data) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.writeFileSync(targetPath, data);
      return;
    } catch (err) {
      if (attempt === 7) throw err;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
}

async function encodeWebpUnder80KB(pngBuf, outPath) {
  for (const quality of [84, 76, 68, 58, 48, 40]) {
    const webp = await sharp(pngBuf)
      .resize(800, 600, { fit: "cover", position: "center" })
      .webp({ quality, effort: 5 })
      .toBuffer();
    if (webp.length <= 80 * 1024 || quality === 40) {
      await safeWriteFile(outPath, webp);
      return webp.length;
    }
  }
  return 0;
}

async function computeMeanArtWallLuminance(pngBuf) {
  const meta = await sharp(pngBuf).metadata();
  const w = meta.width || 1280;
  const h = meta.height || 720;
  // Middle horizontal band (25%..68% height) where framed photos and art walls sit at eye height 1.55 m
  const top = Math.round(h * 0.25);
  const height = Math.round(h * 0.43);
  const { data } = await sharp(pngBuf)
    .extract({ left: 0, top, width: w, height })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const srgbToLinear = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  let sum = 0;
  const pxCount = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    const rl =
      0.2126 * srgbToLinear(data[i]) +
      0.7152 * srgbToLinear(data[i + 1]) +
      0.0722 * srgbToLinear(data[i + 2]);
    sum += rl;
  }
  return Math.round((sum / pxCount) * 1000) / 1000;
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

async function buildSilhouetteSheet(themeIds, reviewDir) {
  const cols = 5;
  const rows = Math.ceil(themeIds.length / cols);
  const cellW = 240;
  const cellH = 180;
  const labelH = 26;
  const pad = 10;
  const totalW = cols * cellW + (cols + 1) * pad;
  const totalH = rows * (cellH + labelH) + (rows + 1) * pad;

  const composites = [];
  for (let i = 0; i < themeIds.length; i += 1) {
    const id = themeIds[i];
    const deskPath = path.join(reviewDir, `${id}-desktop.png`);
    if (!fs.existsSync(deskPath)) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = pad + col * (cellW + pad);
    const top = pad + row * (cellH + labelH + pad);

    const gray = await sharp(deskPath)
      .resize(cellW, cellH, { fit: "cover", position: "center" })
      .grayscale()
      .linear(1.25, -18)
      .png()
      .toBuffer();
    composites.push({ input: gray, left, top });

    const svgLabel = Buffer.from(
      `<svg width="${cellW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect width="100%" height="100%" fill="#1D1B19"/>` +
        `<text x="${cellW / 2}" y="17" font-family="sans-serif" font-size="11" font-weight="600" fill="#F7F4EE" text-anchor="middle">${id}</text>` +
        `</svg>`,
    );
    composites.push({ input: svgLabel, left, top: top + cellH });
  }

  const outPath = path.join(reviewDir, "silhouettes-15.png");
  await sharp({
    create: {
      width: totalW,
      height: totalH,
      channels: 4,
      background: { r: 17, g: 16, b: 15, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 8 })
    .toFile(outPath);
  return outPath;
}

async function waitForThemeReady(page, expectedThemeId, shotMode = "hero") {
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
    { timeout: 35000 },
  );

  // Wait for any declared GLB models to finish loading (or fail explicitly)
  await page.waitForFunction(
    () => {
      const g = window.__WALK_DIAGNOSTICS__?.()?.theme?.glb;
      if (!g || g.expectedIds.length === 0) return true;
      return g.loadedIds.length + g.failedIds.length >= g.expectedIds.length;
    },
    undefined,
    { timeout: 30000 },
  ).catch(() => {});

  // Aim camera cleanly at eye height 1.55 m facing the hero, doorway, columns, floor, and artworks
  await page.evaluate((mode) => {
    const d = window.__WALK_DIAGNOSTICS__?.();
    if (!d?.setPlayerPose) return;
    const rooms = d.layoutRooms || [];
    const slots = d.layoutSlots || [];
    const heroPos = d.theme?.heroPosition ?? null;

    let bestRoom = null;
    if (heroPos) {
      bestRoom = rooms.find(
        (r) =>
          heroPos[0] >= r.minX &&
          heroPos[0] <= r.maxX &&
          heroPos[2] >= r.minZ &&
          heroPos[2] <= r.maxZ,
      ) || null;
    }
    if (!bestRoom) {
      let bestArea = -1;
      for (const r of rooms) {
        if (r.kind === "cinema") continue;
        const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
        if (area > bestArea) {
          bestArea = area;
          bestRoom = r;
        }
      }
    }
    if (!bestRoom) return;
    const cx = (bestRoom.minX + bestRoom.maxX) * 0.5;
    const cz = (bestRoom.minZ + bestRoom.maxZ) * 0.5;
    const w = bestRoom.maxX - bestRoom.minX;
    const depth = bestRoom.maxZ - bestRoom.minZ;

    let camX = cx;
    let camZ = bestRoom.maxZ - Math.max(1.4, depth * 0.16);
    let targetX = cx;
    let targetZ = bestRoom.minZ + 1.0;

    if (mode === "hero" && heroPos) {
      const isPortrait = window.innerHeight > window.innerWidth;
      if (isPortrait) {
        // Portrait phones have narrow horizontal FOV: frame one hero diagonally with column + floor + wall
        camX = Math.min(bestRoom.maxX - 0.85, cx + Math.min(1.85, w * 0.24));
        camZ = bestRoom.maxZ - Math.max(0.75, Math.min(1.2, depth * 0.12));
        targetX = heroPos[0] + 0.35;
        targetZ = heroPos[2];
      } else {
        // B12 balanced wide framing: pull back to south end showing heroes, columns, artworks, frieze & ceiling
        camX = cx;
        camZ = bestRoom.maxZ - Math.max(0.55, Math.min(1.1, depth * 0.10));
        targetX = cx;
        targetZ = bestRoom.minZ + 1.1;
      }
    } else if (mode === "hero_close" && heroPos) {
      camX = Math.max(bestRoom.minX + 1.1, Math.min(bestRoom.maxX - 1.1, heroPos[0] + 0.55));
      camZ = Math.min(bestRoom.maxZ - 1.0, heroPos[2] + 2.45);
      targetX = heroPos[0];
      targetZ = heroPos[2];
    } else if (mode === "art_wall") {
      // Find any room that actually has framed image artworks so phone-3 always showcases real art
      const roomImg =
        slots.find((s) => s.roomId === bestRoom.id && s.kind === "image") ||
        slots.find((s) => s.kind === "image") ||
        null;
      const artRoom = (roomImg && rooms.find((r) => r.id === roomImg.roomId)) || bestRoom;
      if (roomImg) {
        const acx = (artRoom.minX + artRoom.maxX) * 0.5;
        const acz = (artRoom.minZ + artRoom.maxZ) * 0.5;
        const vx = acx - roomImg.position[0];
        const vz = acz - roomImg.position[2];
        const vlen = Math.hypot(vx, vz) || 1;
        camX = roomImg.position[0] + (vx / vlen) * Math.min(2.6, Math.max(1.8, (artRoom.maxX - artRoom.minX) * 0.42));
        camZ = roomImg.position[2] + (vz / vlen) * Math.min(2.6, Math.max(1.8, (artRoom.maxZ - artRoom.minZ) * 0.42));
        targetX = roomImg.position[0];
        targetZ = roomImg.position[2];
      } else {
        camX = bestRoom.minX + Math.max(1.25, w * 0.22);
        camZ = cz + Math.min(1.6, depth * 0.2);
        targetX = bestRoom.maxX - 0.5;
        targetZ = cz;
      }
    } else if (mode === "doorway") {
      const doors = d.layoutDoors || [];
      const dr = doors[0];
      if (dr) {
        camX = cx;
        camZ = Math.min(bestRoom.maxZ - 1.2, cz + 1.5);
        targetX = dr.position[0];
        targetZ = dr.position[2];
      }
    }

    const dx = targetX - camX;
    const dz = targetZ - camZ;
    const yawRad = Math.atan2(-dx, -dz);
    d.setPlayerPose({ x: camX, z: camZ, yawRad });
  }, shotMode);

  await page.waitForTimeout(2400);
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
  const proofArg = process.argv.find((a) => a.startsWith("--proof-theme="));
  const wantSilhouettes = process.argv.includes("--silhouettes");
  const proofThemeId = proofArg ? proofArg.slice("--proof-theme=".length).trim() : null;

  if (wantSilhouettes && !onlyArg && !proofThemeId) {
    const out = await buildSilhouetteSheet(manifest.map((m) => m.themeId), REVIEW_DIR);
    console.log(`Silhouette sheet saved: ${out}`);
    return;
  }

  const filterSet = proofThemeId
    ? new Set([proofThemeId])
    : onlyArg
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
  const violations = [];

  try {
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const desktopPage = await desktopCtx.newPage();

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
        await desktopPage.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
        await phonePage.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
      } else {
        await desktopPage.evaluate((nextId) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(nextId), id);
        await phonePage.evaluate((nextId) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(nextId), id);
      }

      await waitForThemeReady(desktopPage, id, "hero");
      await waitForThemeReady(phonePage, id, "hero");

      const deskDiag = await desktopPage.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
      const phoneDiag = await phonePage.evaluate(() => window.__WALK_DIAGNOSTICS__?.());

      const deskBuf = await desktopPage.screenshot({ type: "png" });
      const phoneBuf = await phonePage.screenshot({ type: "png" });

      fs.writeFileSync(path.join(REVIEW_DIR, `${id}-desktop.png`), deskBuf);
      fs.writeFileSync(path.join(REVIEW_DIR, `${id}-phone.png`), phoneBuf);

      const previewPath = path.join(PUBLIC_THEMES_DIR, id, "preview.webp");
      const previewBytes = await encodeWebpUnder80KB(deskBuf, previewPath);
      const distPreviewPath = path.join(DIST_DIR, "themes", id, "preview.webp");
      await safeWriteFile(distPreviewPath, fs.readFileSync(previewPath));

      const meanWallLum = await computeMeanArtWallLuminance(deskBuf);
      rgbSamples.set(id, await computeSmallRgb(deskBuf));

      const glbInfo = deskDiag.theme?.glb ?? { expectedIds: [], loadedIds: [], failedIds: [] };
      const hasGlb = glbInfo.expectedIds.length > 0;

      // Extra B14 proof views when `--proof-theme=<id>` is requested
      const safeWrite = async (targetPath, buf) => {
        for (let attempt = 0; attempt < 6; attempt++) {
          try {
            fs.writeFileSync(targetPath, buf);
            return;
          } catch (err) {
            if (attempt === 5) throw err;
            await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
          }
        }
      };
      if (proofThemeId === id) {
        await safeWrite(path.join(REVIEW_DIR, `${id}-phone-1.png`), phoneBuf);

        await waitForThemeReady(phonePage, id, "hero_close");
        await safeWrite(path.join(REVIEW_DIR, `${id}-phone-2.png`), await phonePage.screenshot({ type: "png" }));

        await waitForThemeReady(phonePage, id, "art_wall");
        await safeWrite(path.join(REVIEW_DIR, `${id}-phone-3.png`), await phonePage.screenshot({ type: "png" }));

        await waitForThemeReady(phonePage, id, "doorway");
        await safeWrite(path.join(REVIEW_DIR, `${id}-phone-4.png`), await phonePage.screenshot({ type: "png" }));

        const landCtx = await browser.newContext({
          viewport: { width: 844, height: 390 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
        });
        const landPage = await landCtx.newPage();
        await landPage.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
        await waitForThemeReady(landPage, id, "hero");
        await safeWrite(path.join(REVIEW_DIR, `${id}-landscape.png`), await landPage.screenshot({ type: "png" }));
        await landCtx.close();

        if (hasGlb && glbInfo.failedIds.length > 0) {
          violations.push(`${id}: GLB failedIds=${glbInfo.failedIds.join(",")}`);
        }
        if (hasGlb && glbInfo.loadedIds.length < glbInfo.expectedIds.length) {
          violations.push(`${id}: GLB loaded ${glbInfo.loadedIds.length}/${glbInfo.expectedIds.length}`);
        }
        if (hasGlb && !deskDiag.theme?.heroPlaced) {
          violations.push(`${id}: hero not placed`);
        }
        if (hasGlb && !deskDiag.theme?.heroInFrustum) {
          violations.push(`${id}: hero not inside preview frustum`);
        }
      }

      const maxDc = hasGlb ? 150 : 120;
      const maxTris = hasGlb ? 300000 : 120000;
      const row = {
        themeId: id,
        category: entry.category,
        previewKB: Math.round((previewBytes / 1024) * 10) / 10,
        meanWallLuminance: meanWallLum,
        heroPlaced: Boolean(deskDiag.theme?.heroPlaced),
        heroInFrustum: Boolean(deskDiag.theme?.heroInFrustum),
        glbExpected: glbInfo.expectedIds.length,
        glbLoaded: glbInfo.loadedIds.length,
        glbFailed: glbInfo.failedIds.length,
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

      if (row.desktop.drawCalls > maxDc) violations.push(`${id}: desktop drawCalls=${row.desktop.drawCalls} > ${maxDc}`);
      if (row.desktop.triangles > maxTris) violations.push(`${id}: desktop triangles=${row.desktop.triangles} > ${maxTris}`);
      if (row.phone.drawCalls > maxDc) violations.push(`${id}: phone drawCalls=${row.phone.drawCalls} > ${maxDc}`);
      if (row.previewKB > 80) violations.push(`${id}: previewKB=${row.previewKB} > 80 KB`);
      if (proofThemeId && row.meanWallLuminance < 0.25) {
        violations.push(`${id}: meanWallLuminance=${row.meanWallLuminance} < 0.25 (B7)`);
      }

      console.log(
        `[${String(i + 1).padStart(2, "0")}/${targets.length}] ${id.padEnd(28)} preview=${row.previewKB}KB  lum=${row.meanWallLuminance}  glb=${row.glbLoaded}/${row.glbExpected}  hero=${row.heroInFrustum}  desk(dc=${row.desktop.drawCalls}, tris=${row.desktop.triangles})  phone(dc=${row.phone.drawCalls}, fps=${row.phone.avgFps})`,
      );
    }

    await desktopCtx.close();
    await phoneCtx.close();
  } finally {
    await browser.close();
    server.close();
  }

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
  if (minPair.mae < 6.0 && sampleIds.length > 1) {
    violations.push(`Closest themes ${minPair.a} & ${minPair.b} too similar (MAE=${minPair.mae})`);
  }

  if (!proofThemeId) {
    const allIds = manifest.map((m) => m.themeId);
    const contactSheetPath = await buildContactSheet(allIds, REVIEW_DIR);
    console.log(`\nContact sheet saved: ${contactSheetPath}`);
    if (wantSilhouettes) {
      const silPath = await buildSilhouetteSheet(allIds, REVIEW_DIR);
      console.log(`Silhouette sheet saved: ${silPath}`);
    }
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
      `- Closest pairwise pixel MAE across ${sampleIds.length} themes: **${minPair.mae} / 255** (\`${minPair.a}\` vs \`${minPair.b}\`)`,
      `- Contact sheet: \`docs/phase9/themes/contact-sheet-phone.png\``,
      "",
      "| Theme ID | Category | Preview (KB) | Art-Wall Lum | GLB | Desk DC | Desk Tris | Phone Tier | Phone DC | Heap (MB) |",
      "|---|---|---:|---:|---:|---:|---:|---|---:|---:|",
      ...metrics.map(
        (m) =>
          `| \`${m.themeId}\` | ${m.category} | ${m.previewKB} | ${m.meanWallLuminance} | ${m.glbLoaded}/${m.glbExpected} | ${m.desktop.drawCalls} | ${m.desktop.triangles} | ${m.phone.tier} | ${m.phone.drawCalls} | ${m.phone.heapMB ?? "N/A"} |`,
      ),
      "",
    ];
    fs.writeFileSync(path.join(REVIEW_DIR, "PERF_AND_DIFF.md"), mdLines.join("\n"), "utf8");
  } else {
    fs.writeFileSync(
      path.join(REVIEW_DIR, `${proofThemeId}-proof.json`),
      `${JSON.stringify({ seed: SEED, photoCount: PHOTO_COUNT, metrics, violations }, null, 2)}\n`,
      "utf8",
    );
  }

  if (violations.length > 0) {
    console.error("[capture-theme-previews] VIOLATIONS:");
    for (const v of violations) console.error("  - " + v);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
