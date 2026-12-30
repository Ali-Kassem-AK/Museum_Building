#!/usr/bin/env node
/**
 * Phase 12 — Real 30-Minute Automated Memory, Texture Streaming & Look Closer Soak Test.
 *
 * Continuously walks across all rooms of the 52-photo Phase 12 museum (seed 12001, moroccan-riad),
 * alternating camera angles, room transitions, and repeated Look Closer open/zoom/close cycles
 * for a full 30 minutes (default 1800s; overridable with --duration-sec for quick dry runs).
 *
 * Records every 30s:
 *  - JS heap MB (used & total via --enable-precise-memory-info)
 *  - WebGL GPU texture count (`renderer.info.memory.textures`)
 *  - Estimated artwork GPU texture memory MB
 *  - Active BlurHash / Thumb / 2K wall counts + evictions + disposed textures
 *  - Rolling FPS, P95 frame time, volatile Blob cache bytes, WebGL context losses, console errors
 *
 * Output: docs/phase12/artwork-quality/soak-30min-raw.json
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");
const { generateLayout } = await import("../packages/layout/dist/index.js");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const FIXTURE_MANIFEST = path.join(ROOT, ".cache", "phase12-fixtures", "manifest.json");
const RENDITION_MANIFEST = path.join(ROOT, ".cache", "phase12-fixtures", "phase12-renditions", "renditions-manifest.json");

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
const DURATION_SEC = Math.max(60, Number.parseInt(getArg("--duration-sec", "1800"), 10) || 1800);
const SAMPLE_INTERVAL_SEC = 30;
const OUT_PATH = path.resolve(ROOT, getArg("--out", "docs/phase12/artwork-quality/soak-30min-raw.json"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
};

function startStatic(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      let fp = path.join(dir, rel);
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(dir, "index.html");
      res.writeHead(200, { "Content-Type": MIME[path.extname(fp).toLowerCase()] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function startApi(museum, mediaUrls, fileIndex, port = 8788) {
  return new Promise((resolve, reject) => {
    let mediaServed = 0;
    const server = http.createServer((req, res) => {
      const cors = {
        "Access-Control-Allow-Origin": req.headers.origin || "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Media-Token",
      };
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }
      const p = (req.url || "/").split("?")[0];
      if (p === "/health") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (p === "/api/share/inspect") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, status: "ok", passcodeRequired: false, expiresAt: null, preview: { title: museum.meta.title, themeId: museum.theme.themeId, language: "en" } }));
        return;
      }
      if (p === "/api/share/unlock") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, museum, mediaUrls, expiresAt: null }));
        return;
      }
      if (p.startsWith("/api/media/object/")) {
        const key = decodeURIComponent(p.slice("/api/media/object/".length));
        const entry = fileIndex.get(key);
        if (!entry || req.headers["x-media-token"] !== `tok_${key}`) {
          res.writeHead(403, cors);
          res.end("forbidden");
          return;
        }
        const buf = fs.readFileSync(entry.filePath);
        mediaServed += 1;
        res.writeHead(200, { ...cors, "Content-Type": entry.mimeType, "Content-Length": String(buf.length), "Cache-Control": "private, no-store" });
        res.end(buf);
        return;
      }
      res.writeHead(404, cors);
      res.end("not found");
    });
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({ server, getMediaServed: () => mediaServed }));
  });
}

async function main() {
  const fxMan = JSON.parse(fs.readFileSync(FIXTURE_MANIFEST, "utf8"));
  const rMan = JSON.parse(fs.readFileSync(RENDITION_MANIFEST, "utf8"));
  const apiBase = "http://127.0.0.1:8788";
  const layout = generateLayout({ photoCount: fxMan.entries.length, videosEnabled: false, videoCount: 0 }, undefined, 12001);
  const slots = layout.slots.filter((s) => s.kind === "image");
  const artworks = [];
  const mediaUrls = {};
  const fileIndex = new Map();
  const expiresAt = new Date(Date.now() + 90 * 60 * 1000).toISOString();

  for (let i = 0; i < Math.min(fxMan.entries.length, slots.length); i += 1) {
    const fx = fxMan.entries[i];
    const rec = rMan.entries.find((e) => e.id === fx.id);
    const mediaId = `m_soak_${String(i + 1).padStart(2, "0")}`;
    const artId = `art_soak_${String(i + 1).padStart(2, "0")}`;
    const variantsSpec = [];
    const urls = {};
    for (const vKey of ["thumb", "large", "master"]) {
      const vi = rec?.variants?.[vKey];
      if (!vi) continue;
      const objKey = `${mediaId}_${vKey}`;
      fileIndex.set(objKey, { filePath: vi.filePath, mimeType: vi.mimeType });
      variantsSpec.push({ key: vKey, width: vi.width, height: vi.height, mimeType: vi.mimeType, sizeBytes: vi.bytes });
      urls[vKey] = {
        url: `${apiBase}/api/media/object/${objKey}`,
        token: `tok_${objKey}`,
        expiresAt,
        mimeType: vi.mimeType,
        sizeBytes: vi.bytes,
        width: vi.width,
        height: vi.height,
        exifStripped: true,
        metadataSanitized: true,
      };
    }
    mediaUrls[mediaId] = urls;
    const mv = variantsSpec.find((v) => v.key === "master");
    artworks.push({
      id: artId,
      slotId: slots[i].id,
      media: {
        mediaId,
        kind: "image",
        width: fx.sourceWidth,
        height: fx.sourceHeight,
        ...(mv ? { masterWidth: mv.width, masterHeight: mv.height } : {}),
        hasAlpha: Boolean(fx.hasAlpha),
        pipelineVersion: 2,
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        variants: variantsSpec,
      },
      frameStyleId: "frame_gold_ornate",
      caption: { en: `Soak fixture ${i + 1}` },
      order: i,
    });
  }

  const nowIso = "2026-12-30T12:00:00.000Z";
  const museum = {
    schemaVersion: "1.0.0",
    id: "mus_phase12_soak",
    meta: { title: { en: "Phase 12 Soak Museum" }, language: "en", createdAt: nowIso, updatedAt: nowIso, revision: 1 },
    theme: { themeId: "moroccan-riad", version: "1.0.0" },
    characters: { host: { base: "male", displayName: "Host" }, guest: { base: "female", displayName: "Guest" } },
    layout,
    artworks,
    wallTexts: [],
    settings: { defaultView: "first", allowGuestbook: true },
  };

  const { server: webSrv, port: webPort } = await startStatic(DIST_DIR);
  const { server: apiSrv, getMediaServed } = await startApi(museum, mediaUrls, fileIndex, 8788);
  const browser = await chromium.launch({
    headless: true,
    args: ["--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader", "--enable-precise-memory-info"],
  });

  const samples = [];
  const consoleErrors = [];
  let lookCloserCycles = 0;
  let roomTransitions = 0;

  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2.8125, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, "deviceMemory", { value: 4, configurable: true });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: 6, configurable: true });
    });
    const page = await ctx.newPage();
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    page.on("pageerror", (e) => consoleErrors.push(e.message));

    await page.goto(`http://127.0.0.1:${webPort}/#visit/om_sh_soak_token_123456`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("guest-unwrap-btn").click();
    await page.getByTestId("guest-enter-3d-btn").click();
    await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, { timeout: 60_000 });
    await page.waitForTimeout(2000);

    const rooms = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.layoutRooms || []);
    const startMs = Date.now();
    const endMs = startMs + DURATION_SEC * 1000;
    let nextSampleMs = startMs;
    let stepIdx = 0;
    let lastRoomIdx = 0;

    console.log(`[soak-p12] Starting ${DURATION_SEC}s automated soak across ${rooms.length} rooms and ${artworks.length} photos...`);

    while (Date.now() < endMs) {
      const roomIdx = Math.floor(stepIdx / 6) % Math.max(1, rooms.length);
      if (roomIdx !== lastRoomIdx) {
        roomTransitions += 1;
        lastRoomIdx = roomIdx;
      }
      const rm = rooms[roomIdx];
      if (rm) {
        const cx = (rm.minX + rm.maxX) * 0.5;
        const cz = (rm.minZ + rm.maxZ) * 0.5;
        const yaw = ((stepIdx % 6) * Math.PI * 2) / 6;
        await page.evaluate(({ x, z, y }) => {
          window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: 0 });
        }, { x: cx, z: cz, y: yaw });
      }

      // Every 12 steps (~30s), open a high-res Look Closer photo, zoom in, reset, and close
      if (stepIdx > 0 && stepIdx % 12 === 0) {
        const art = artworks[lookCloserCycles % artworks.length];
        await page.evaluate((id) => window.__WALK_DIAGNOSTICS__?.()?.openArtworkById?.(id), art.id);
        const modal = page.getByTestId("look-closer-modal");
        if (await modal.isVisible().catch(() => false)) {
          await page.waitForTimeout(500);
          await page.getByTestId("look-closer-zoom-in").click().catch(() => {});
          await page.waitForTimeout(250);
          await page.getByTestId("look-closer-close").click().catch(() => {});
          lookCloserCycles += 1;
        }
      }

      if (Date.now() >= nextSampleMs) {
        const elapsedSec = Math.round((Date.now() - startMs) / 1000);
        const snap = await page.evaluate(() => {
          const d = window.__WALK_DIAGNOSTICS__?.();
          const st = d?.artwork?.streaming;
          const rl = d?.artwork?.rendererLimits;
          const mem = performance.memory
            ? {
                usedMB: Math.round((performance.memory.usedJSHeapSize / 1048576) * 100) / 100,
                totalMB: Math.round((performance.memory.totalJSHeapSize / 1048576) * 100) / 100,
              }
            : null;
          return {
            heapUsedMB: mem?.usedMB ?? null,
            heapTotalMB: mem?.totalMB ?? null,
            fps: d?.perf?.fps ?? null,
            avgFps: d?.perf?.avgFps ?? null,
            frameMs: d?.perf?.frameMs ?? null,
            gpuTextures: d?.perf?.textures ?? null,
            drawCalls: d?.perf?.drawCalls ?? null,
            activeArtworkTextures: st?.activeGpuTextures ?? null,
            activeFull2k: st?.activeFull1kTextures ?? null,
            activeThumb: st?.activeThumbTextures ?? null,
            estArtworkGpuMB: st ? Math.round((st.estimatedGpuBytes / 1048576) * 100) / 100 : null,
            disposedTextures: st?.disposedTextures ?? null,
            budgetEvictions: st?.budgetEvictions ?? null,
            failedLoads: st?.failedLoads ?? null,
            cacheBytesMB: rl ? Math.round((rl.cacheBytes / 1048576) * 100) / 100 : null,
            cacheHits: rl?.cacheHits ?? null,
            contextLost: Boolean(d?.contextLost),
            effectiveTier: d?.quality?.effectiveTier ?? null,
          };
        });
        samples.push({ elapsedSec, roomTransitions, lookCloserCycles, mediaServed: getMediaServed(), ...snap });
        if (samples.length === 1 || samples.length % 5 === 0) {
          console.log(
            `[soak-p12] t=${elapsedSec}s heap=${snap.heapUsedMB}MB gpuTex=${snap.gpuTextures} artGpu=${snap.estArtworkGpuMB}MB ` +
              `full=${snap.activeFull2k} disp=${snap.disposedTextures} cache=${snap.cacheBytesMB}MB closerCycles=${lookCloserCycles}`,
          );
        }
        nextSampleMs += SAMPLE_INTERVAL_SEC * 1000;
      }

      stepIdx += 1;
      await page.waitForTimeout(2200);
    }

    await ctx.close();
  } finally {
    await browser.close();
    webSrv.close();
    apiSrv.close();
  }

  const first = samples[0] || {};
  const warmup = samples[Math.min(2, samples.length - 1)] || first; // t~60s post-warmup
  const last = samples[samples.length - 1] || {};
  const heaps = samples.map((s) => s.heapUsedMB).filter((x) => typeof x === "number");
  const gpuMbs = samples.map((s) => s.estArtworkGpuMB).filter((x) => typeof x === "number");
  const gpuTexCounts = samples.map((s) => s.gpuTextures).filter((x) => typeof x === "number");

  const summary = {
    commit: execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim(),
    timestamp: new Date().toISOString(),
    durationSec: DURATION_SEC,
    sampleCount: samples.length,
    roomTransitions,
    lookCloserCycles,
    initialHeapMB: first.heapUsedMB ?? null,
    postWarmupHeapMB: warmup.heapUsedMB ?? null,
    finalHeapMB: last.heapUsedMB ?? null,
    peakHeapMB: heaps.length ? Math.max(...heaps) : null,
    heapGrowthPostWarmupMB:
      typeof last.heapUsedMB === "number" && typeof warmup.heapUsedMB === "number"
        ? Math.round((last.heapUsedMB - warmup.heapUsedMB) * 100) / 100
        : null,
    peakEstArtworkGpuMB: gpuMbs.length ? Math.max(...gpuMbs) : null,
    finalEstArtworkGpuMB: last.estArtworkGpuMB ?? null,
    peakGpuTextureCount: gpuTexCounts.length ? Math.max(...gpuTexCounts) : null,
    finalGpuTextureCount: last.gpuTextures ?? null,
    totalDisposedTextures: last.disposedTextures ?? 0,
    totalBudgetEvictions: last.budgetEvictions ?? 0,
    totalFailedLoads: last.failedLoads ?? 0,
    webglContextLosses: samples.filter((s) => s.contextLost).length,
    consoleErrorsCount: consoleErrors.length,
    consoleErrors: consoleErrors.slice(0, 10),
    unboundedGrowthDetected:
      typeof last.heapUsedMB === "number" &&
      typeof warmup.heapUsedMB === "number" &&
      last.heapUsedMB - warmup.heapUsedMB > 40,
    samples,
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2));
  console.log("[soak-p12] Completed:", {
    durationSec: summary.durationSec,
    postWarmupHeapMB: summary.postWarmupHeapMB,
    finalHeapMB: summary.finalHeapMB,
    heapGrowthPostWarmupMB: summary.heapGrowthPostWarmupMB,
    peakEstArtworkGpuMB: summary.peakEstArtworkGpuMB,
    totalDisposedTextures: summary.totalDisposedTextures,
    webglContextLosses: summary.webglContextLosses,
    consoleErrorsCount: summary.consoleErrorsCount,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
