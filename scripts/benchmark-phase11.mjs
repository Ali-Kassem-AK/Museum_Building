#!/usr/bin/env node
/**
 * Phase 11 Reproducible Performance Benchmark Harness
 *
 * Measures static build/asset budgets (JS/CSS gzip, fonts, hero, Creator/Walk chunks,
 * all 16 themes preview/LOD0/LOD1 + parsed GLB geometry vs texture bytes) and
 * multi-run headless Chromium runtime telemetry on fixed seeded museums:
 *   - Small museum: 12 photos (seed 1101, grand-gallery)
 *   - Large museum: 120 photos (seed 1102, egyptian-temple)
 * across low / medium / high tiers, plus route, theme-switch, and large-museum heap cycles
 * and 360-degree stability checks.
 *
 * Usage:
 *   node scripts/benchmark-phase11.mjs --out docs/phase11/baseline-raw.json [--runs 3]
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import sharp from "sharp";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");
const PACKS_DIR = path.join(ROOT, "apps", "web", "src", "themes", "packs");
const MANIFEST_PATH = path.join(ROOT, "packages", "shared", "src", "generated", "themeManifest.json");

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
const OUT_PATH = path.resolve(ROOT, getArg("--out", "docs/phase11/baseline-raw.json"));
const RUNS = Math.max(1, Number.parseInt(getArg("--runs", "3"), 10) || 3);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
};

function gzipSize(filePath) {
  return zlib.gzipSync(fs.readFileSync(filePath), { level: 9 }).length;
}
function rawSize(filePath) {
  return fs.statSync(filePath).size;
}
function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

function summarizeNumbers(values) {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return { median: null, min: null, max: null, samples: [] };
  const mid = Math.floor(valid.length / 2);
  const median = valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
  return {
    median: round(median, 2),
    min: round(valid[0], 2),
    max: round(valid[valid.length - 1], 2),
    samples: valid.map((v) => round(v, 2)),
  };
}

/**
 * Parse a GLB binary to separate embedded image bytes vs geometry/accessor buffer bytes.
 */
function inspectGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const rawBytes = buf.length;
  const gzBytes = zlib.gzipSync(buf, { level: 9 }).length;
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) {
    return { rawBytes, gzBytes, textureBytes: 0, geometryBytes: rawBytes, imageCount: 0, meshCount: 0 };
  }
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString("utf8");
  const gltf = JSON.parse(jsonText);
  const bufferViews = gltf.bufferViews || [];
  const imageBvSet = new Set();
  for (const img of gltf.images || []) {
    if (typeof img.bufferView === "number") imageBvSet.add(img.bufferView);
  }
  let textureBytes = 0;
  let geometryBytes = 0;
  bufferViews.forEach((bv, idx) => {
    const len = bv.byteLength || 0;
    if (imageBvSet.has(idx)) textureBytes += len;
    else geometryBytes += len;
  });
  return {
    rawBytes,
    gzBytes,
    textureBytes,
    geometryBytes,
    imageCount: (gltf.images || []).length,
    meshCount: (gltf.meshes || []).length,
    extensionsUsed: gltf.extensionsUsed || [],
  };
}

function measureStaticAssets() {
  const indexHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
  const jsFiles = new Set();
  const cssFiles = new Set();
  for (const m of indexHtml.matchAll(/<script[^>]+src="([^"]+\.js)"/g)) {
    jsFiles.add(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }
  for (const m of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)) {
    jsFiles.add(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }
  for (const m of indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g)) {
    cssFiles.add(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }

  let landingJsRaw = 0;
  let landingJsGz = 0;
  let threeBytesOnLanding = 0;
  for (const rel of jsFiles) {
    const full = path.join(DIST_DIR, rel);
    if (!fs.existsSync(full)) continue;
    landingJsRaw += rawSize(full);
    landingJsGz += gzipSize(full);
    const text = fs.readFileSync(full, "utf8");
    if (text.includes("WebGLRenderer") || text.includes("BufferGeometry")) {
      threeBytesOnLanding += rawSize(full);
    }
  }
  let landingCssRaw = 0;
  let landingCssGz = 0;
  for (const rel of cssFiles) {
    const full = path.join(DIST_DIR, rel);
    if (!fs.existsSync(full)) continue;
    landingCssRaw += rawSize(full);
    landingCssGz += gzipSize(full);
  }

  const fontsDir = path.join(PUBLIC_DIR, "fonts");
  const enFontsBytes =
    rawSize(path.join(fontsDir, "fraunces-400-500-latin.woff2")) +
    rawSize(path.join(fontsDir, "inter-400-600-latin.woff2"));
  const arFontsBytes =
    rawSize(path.join(fontsDir, "amiri-400-arabic.woff2")) +
    rawSize(path.join(fontsDir, "ibm-plex-sans-arabic-400-arabic.woff2")) +
    rawSize(path.join(fontsDir, "fraunces-wordmark-500-custom.woff2"));
  const heroPhoneAvif = rawSize(path.join(PUBLIC_DIR, "hero", "hero-phone-720.avif"));
  const heroPhoneWebp = rawSize(path.join(PUBLIC_DIR, "hero", "hero-phone-720.webp"));
  const landingPhoneFirstLoadBytes =
    landingJsGz + landingCssGz + enFontsBytes + Math.max(heroPhoneAvif, heroPhoneWebp);

  const assetsDir = path.join(DIST_DIR, "assets");
  let creatorChunksGz = 0;
  let threeWalkChunksGz = 0;
  const largestChunks = [];
  for (const file of fs.readdirSync(assetsDir)) {
    if (!file.endsWith(".js")) continue;
    const full = path.join(assetsDir, file);
    const gz = gzipSize(full);
    const raw = rawSize(full);
    largestChunks.push({ file, rawKB: round(raw / 1024, 1), gzKB: round(gz / 1024, 1) });
    if (/^(CreatorWizard|Step|AiSuggestions|creator)/i.test(file)) creatorChunksGz += gz;
    if (/^(WalkDemo|three|react-three|ThemedMuseumScene|ArtworkLayer|AvatarFigure|livekit)/i.test(file)) {
      threeWalkChunksGz += gz;
    }
  }
  largestChunks.sort((a, b) => b.gzKB - a.gzKB);

  // Inspect all 16 themes
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const themes = [];
  for (const entry of manifest) {
    const packPath = path.join(PACKS_DIR, entry.themeId, "theme.json");
    const pack = JSON.parse(fs.readFileSync(packPath, "utf8"));
    const previewPath = path.join(PUBLIC_DIR, "themes", entry.themeId, "preview.webp");
    const previewBytes = fs.existsSync(previewPath) ? rawSize(previewPath) : 0;

    let lod0Raw = 0, lod0Gz = 0, lod0Geo = 0, lod0Tex = 0, lod0Images = 0, lod0Count = 0;
    let lod1Raw = 0, lod1Gz = 0, lod1Geo = 0, lod1Tex = 0, lod1Count = 0;
    const extensions = new Set();

    for (const m of pack.models || []) {
      const p0 = m.lod0 ? path.join(PUBLIC_DIR, m.lod0.replace(/^\/+/, "")) : null;
      if (p0 && fs.existsSync(p0)) {
        const info = inspectGlb(p0);
        lod0Raw += info.rawBytes;
        lod0Gz += info.gzBytes;
        lod0Geo += info.geometryBytes;
        lod0Tex += info.textureBytes;
        lod0Images += info.imageCount;
        lod0Count += 1;
        for (const e of info.extensionsUsed || []) extensions.add(e);
      }
      const p1 = m.lod1 ? path.join(PUBLIC_DIR, m.lod1.replace(/^\/+/, "")) : null;
      if (p1 && fs.existsSync(p1)) {
        const info1 = inspectGlb(p1);
        lod1Raw += info1.rawBytes;
        lod1Gz += info1.gzBytes;
        lod1Geo += info1.geometryBytes;
        lod1Tex += info1.textureBytes;
        lod1Count += 1;
      }
    }
    themes.push({
      themeId: entry.themeId,
      previewKB: round(previewBytes / 1024, 1),
      lod0Files: lod0Count,
      lod0RawKB: round(lod0Raw / 1024, 1),
      lod0GzKB: round(lod0Gz / 1024, 1),
      lod0GeoKB: round(lod0Geo / 1024, 1),
      lod0TexKB: round(lod0Tex / 1024, 1),
      lod0Images,
      lod1Files: lod1Count,
      lod1RawKB: round(lod1Raw / 1024, 1),
      lod1GzKB: round(lod1Gz / 1024, 1),
      lod1GeoKB: round(lod1Geo / 1024, 1),
      lod1TexKB: round(lod1Tex / 1024, 1),
      extensions: [...extensions].sort(),
    });
  }

  return {
    landingJsRawKB: round(landingJsRaw / 1024, 1),
    landingJsGzKB: round(landingJsGz / 1024, 1),
    landingCssRawKB: round(landingCssRaw / 1024, 1),
    landingCssGzKB: round(landingCssGz / 1024, 1),
    threeBytesOnLanding,
    enFontsKB: round(enFontsBytes / 1024, 1),
    arFontsKB: round(arFontsBytes / 1024, 1),
    heroPhoneAvifKB: round(heroPhoneAvif / 1024, 1),
    heroPhoneWebpKB: round(heroPhoneWebp / 1024, 1),
    landingPhoneFirstLoadKB: round(landingPhoneFirstLoadBytes / 1024, 1),
    creatorChunksGzKB: round(creatorChunksGz / 1024, 1),
    threeWalkChunksGzKB: round(threeWalkChunksGz / 1024, 1),
    top10Chunks: largestChunks.slice(0, 10),
    themeCount: themes.length,
    themes,
  };
}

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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function pngMae(bufA, bufB) {
  const a = await sharp(bufA).resize(160, 120).removeAlpha().raw().toBuffer();
  const b = await sharp(bufB).resize(160, 120).removeAlpha().raw().toBuffer();
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]);
  return round(s / a.length, 2);
}

const TIERS = [
  {
    name: "low",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceMemory: 2,
    hardwareConcurrency: 2,
    pref: "smooth",
  },
  {
    name: "medium",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceMemory: 8,
    hardwareConcurrency: 6,
    pref: "auto",
  },
  {
    name: "high",
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
    deviceMemory: 8,
    hardwareConcurrency: 8,
    pref: "detailed",
  },
];

const MUSEUMS = [
  { name: "small_12", themeId: "grand-gallery", photos: 12, seed: 1101 },
  { name: "large_120", themeId: "egyptian-temple", photos: 120, seed: 1102 },
];

async function runSingleWalkBench(browser, baseUrl, tier, museum) {
  const ctx = await browser.newContext({
    viewport: tier.viewport,
    deviceScaleFactor: 1,
    isMobile: tier.isMobile,
    hasTouch: tier.hasTouch,
  });
  await ctx.addInitScript(
    ({ mem, cpu, pref }) => {
      try {
        window.localStorage.setItem("om_graphics_mode_v1", pref);
      } catch {
        // ignore storage errors
      }
      Object.defineProperty(navigator, "deviceMemory", { value: mem, configurable: true });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: cpu, configurable: true });
      window.__P11_LONG_TASKS__ = [];
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__P11_LONG_TASKS__.push({ start: entry.startTime, duration: entry.duration });
          }
        });
        obs.observe({ entryTypes: ["longtask"] });
      } catch {
        // ignore unsupported PerformanceObserver
      }
    },
    { mem: tier.deviceMemory, cpu: tier.hardwareConcurrency, pref: tier.pref },
  );

  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));

  const url = `${baseUrl}/#walk?captureTheme=${museum.themeId}&photos=${museum.photos}&seed=${museum.seed}`;
  const tNavStart = Date.now();
  await page.goto(url, { waitUntil: "domcontentloaded" });

  // First 3D frame
  await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, {
    timeout: 45000,
  });
  const first3dFrameMs = Date.now() - tNavStart;

  // Theme ready
  await page.waitForFunction(
    (tid) => window.__WALK_DIAGNOSTICS__?.()?.theme?.activeId === tid && window.__WALK_DIAGNOSTICS__?.()?.theme?.status === "ready",
    museum.themeId,
    { timeout: 45000 },
  );
  const themeLoadMs = Date.now() - tNavStart;

  // Visible artwork ready
  await page.waitForFunction(
    () => {
      const st = window.__WALK_DIAGNOSTICS__?.()?.artwork?.streaming;
      return !st || ((st.thumbCount + st.full1kCount) > 0 && st.inFlightDownloads === 0);
    },
    { timeout: 45000 },
  );
  const visibleArtworkMs = Date.now() - tNavStart;

  // Room ready (GLBs loaded)
  await page.waitForFunction(
    () => {
      const g = window.__WALK_DIAGNOSTICS__?.()?.theme?.glb;
      return g && g.expectedIds.length > 0 && g.loadedIds.length + g.failedIds.length >= g.expectedIds.length;
    },
    { timeout: 45000 },
  );
  const roomReadyMs = Date.now() - tNavStart;

  const heapBefore = await page.evaluate(() => {
    const m = performance.memory;
    return m ? Math.round((m.usedJSHeapSize / (1024 * 1024)) * 100) / 100 : null;
  });

  // Measure steady walking frames for ~3.5s while moving forward/turning + room transition
  const walkStats = await page.evaluate(async () => {
    const d0 = window.__WALK_DIAGNOSTICS__?.();
    const rooms = d0?.layoutRooms || [];
    const targetRoom = rooms.length > 1 ? rooms[1] : rooms[0];
    const startTasksLen = (window.__P11_LONG_TASKS__ || []).length;

    const frameTimes = [];
    let lastTs = performance.now();
    let active = true;
    const rafLoop = (ts) => {
      frameTimes.push(ts - lastTs);
      lastTs = ts;
      if (active) requestAnimationFrame(rafLoop);
    };
    requestAnimationFrame(rafLoop);

    // Steady yaw + walk simulation
    const t0 = performance.now();
    let roomTransitionMs = null;
    if (d0?.setPlayerPose && rooms.length > 0) {
      const r0 = rooms[0];
      for (let i = 0; i < 16; i += 1) {
        const yaw = (i * Math.PI * 2) / 16;
        d0.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: yaw, pitchRad: 0 });
        await new Promise((r) => setTimeout(r, 80));
      }
      if (rooms.length > 1 && targetRoom) {
        const tTransStart = performance.now();
        d0.setPlayerPose({ x: targetRoom.cx, z: targetRoom.cz, yawRad: 0, pitchRad: 0 });
        for (let k = 0; k < 25; k += 1) {
          await new Promise((r) => setTimeout(r, 60));
          const st = window.__WALK_DIAGNOSTICS__?.()?.artwork?.streaming;
          if (!st || (st.inFlightDownloads === 0 && st.inFlightDecodes === 0)) {
            roomTransitionMs = performance.now() - tTransStart;
            break;
          }
        }
        if (roomTransitionMs == null) roomTransitionMs = performance.now() - tTransStart;
      }
    } else {
      await new Promise((r) => setTimeout(r, 2500));
    }
    const elapsedMs = performance.now() - t0;
    active = false;

    const diag = window.__WALK_DIAGNOSTICS__?.();
    const heapDuring = performance.memory
      ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 100) / 100
      : null;

    const sorted = [...frameTimes].sort((a, b) => a - b);
    const avgFrameMs = sorted.length > 0 ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const p99Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99));
    const p95Ms = sorted[p95Idx] || 0;
    const p99Ms = sorted[p99Idx] || 0;
    const maxMs = sorted[sorted.length - 1] || 0;
    const avgFps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;
    const onePercentLowFps = p99Ms > 0 ? 1000 / p99Ms : 0;
    const dropped33 = sorted.filter((x) => x > 33.3).length;
    const spikes50 = sorted.filter((x) => x > 50).length;

    const longTasks = (window.__P11_LONG_TASKS__ || []).slice(startTasksLen);
    const maxLongTaskMs = longTasks.reduce((m, t) => Math.max(m, t.duration), 0);

    // Estimate GPU texture memory from perf.textures (conservative avg 1.2 MB/tex for 512-1K mipmapped)
    const textures = diag?.perf?.textures ?? 0;

    return {
      elapsedMs,
      sampleCount: sorted.length,
      avgFps,
      onePercentLowFps,
      avgFrameMs,
      p95Ms,
      maxMs,
      dropped33,
      spikes50,
      longTaskCount: longTasks.length,
      maxLongTaskMs,
      roomTransitionMs,
      drawCalls: diag?.perf?.drawCalls ?? 0,
      triangles: diag?.perf?.triangles ?? 0,
      textures,
      geometries: diag?.perf?.geometries ?? 0,
      effectiveTier: diag?.quality?.effectiveTier ?? null,
      dpr: diag?.quality?.dpr ?? null,
      glbFailed: diag?.theme?.glb?.failedIds?.length ?? 0,
      heapDuring,
    };
  });

  // 360 stability quick check (return to start)
  const stability = await page.evaluate(async () => {
    const d = window.__WALK_DIAGNOSTICS__?.();
    if (!d?.layoutRooms?.length || !d?.setPlayerPose || !d?.inspectScene) return null;
    const r0 = d.layoutRooms[0];
    d.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: 0, pitchRad: 0 });
    await new Promise((r) => setTimeout(r, 250));
    const s0 = d.inspectScene();
    const vis0 = s0.glbGroups.filter((g) => g.visible && g.meshCount > 0).map((g) => g.name).sort();
    for (let i = 1; i <= 12; i += 1) {
      d.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: (i * Math.PI * 2) / 12, pitchRad: 0 });
      await new Promise((r) => setTimeout(r, 40));
    }
    d.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: 0, pitchRad: 0 });
    await new Promise((r) => setTimeout(r, 250));
    const s1 = d.inspectScene();
    const vis1 = s1.glbGroups.filter((g) => g.visible && g.meshCount > 0).map((g) => g.name).sort();
    const hiddenCount = s1.glbGroups.filter((g) => !g.visible || g.meshCount === 0).length;
    return {
      sameVisibleSet: vis0.length === vis1.length && vis0.every((v, i) => v === vis1[i]),
      visibleCount: vis1.length,
      hiddenCount,
    };
  });

  const shotA = await page.screenshot();
  await page.evaluate(async () => {
    const d = window.__WALK_DIAGNOSTICS__?.();
    if (d?.layoutRooms?.length && d?.setPlayerPose) {
      const r0 = d.layoutRooms[0];
      d.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: Math.PI, pitchRad: 0 });
      await new Promise((r) => setTimeout(r, 120));
      d.setPlayerPose({ x: r0.cx, z: r0.cz, yawRad: 0, pitchRad: 0 });
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  const shotB = await page.screenshot();
  const returnMae = await pngMae(shotA, shotB);

  const heapAfter = await page.evaluate(() => {
    const m = performance.memory;
    return m ? Math.round((m.usedJSHeapSize / (1024 * 1024)) * 100) / 100 : null;
  });

  await ctx.close();
  return {
    first3dFrameMs,
    themeLoadMs,
    visibleArtworkMs,
    roomReadyMs,
    roomTransitionMs: round(walkStats.roomTransitionMs, 1),
    drawCalls: walkStats.drawCalls,
    triangles: walkStats.triangles,
    textures: walkStats.textures,
    geometries: walkStats.geometries,
    avgFps: round(walkStats.avgFps, 1),
    onePercentLowFps: round(walkStats.onePercentLowFps, 1),
    avgFrameMs: round(walkStats.avgFrameMs, 2),
    p95Ms: round(walkStats.p95Ms, 2),
    maxMs: round(walkStats.maxMs, 2),
    dropped33: walkStats.dropped33,
    spikes50: walkStats.spikes50,
    longTaskCount: walkStats.longTaskCount,
    maxLongTaskMs: round(walkStats.maxLongTaskMs, 1),
    heapBeforeMB: heapBefore,
    heapDuringMB: walkStats.heapDuring,
    heapAfterMB: heapAfter,
    effectiveTier: walkStats.effectiveTier,
    glbFailed: walkStats.glbFailed,
    stability360: { ...(stability || {}), returnMae },
    consoleErrors: errors.length,
  };
}

async function runMemoryCycles(browser, baseUrl) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const readHeap = async () => {
    try {
      await cdp.send("HeapProfiler.collectGarbage");
    } catch {
      // ignore if unsupported
    }
    return page.evaluate(() =>
      performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 100) / 100 : null,
    );
  };

  // 1. Route cycles: Landing -> #create -> #walk -> Landing (3x)
  const routeSamples = [];
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  routeSamples.push({ stage: "landing_0", heapMB: await readHeap() });
  for (let i = 1; i <= 3; i += 1) {
    await page.goto(`${baseUrl}/#create`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(450);
    await page.goto(`${baseUrl}/#walk?captureTheme=grand-gallery&photos=12&seed=1101`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    routeSamples.push({ stage: `landing_${i}`, heapMB: await readHeap() });
  }

  // 2. Theme switch cycles (5 themes x 2)
  await page.goto(`${baseUrl}/#walk?captureTheme=grand-gallery&photos=12&seed=1101`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__WALK_DIAGNOSTICS__?.()?.theme?.status === "ready", { timeout: 30000 });
  await page.waitForTimeout(500);
  const themeOrder = ["egyptian-temple", "ottoman-turkish-palace", "starry-night", "white-cube", "grand-gallery"];
  const themeSamples = [{ step: 0, themeId: "grand-gallery", heapMB: await readHeap() }];
  let stepIdx = 0;
  for (let roundIdx = 0; roundIdx < 2; roundIdx += 1) {
    for (const tid of themeOrder) {
      stepIdx += 1;
      await page.evaluate((t) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(t), tid);
      await page.waitForFunction(
        (t) => window.__WALK_DIAGNOSTICS__?.()?.theme?.activeId === t && window.__WALK_DIAGNOSTICS__?.()?.theme?.status === "ready",
        tid,
        { timeout: 35000 },
      );
      await page.waitForTimeout(350);
      themeSamples.push({ step: stepIdx, themeId: tid, heapMB: await readHeap() });
    }
  }

  // 3. Large museum reload cycle (2x)
  const largeSamples = [];
  for (let i = 1; i <= 2; i += 1) {
    await page.goto(`${baseUrl}/#walk?captureTheme=egyptian-temple&photos=120&seed=1102`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__WALK_DIAGNOSTICS__?.()?.theme?.status === "ready", { timeout: 45000 });
    await page.waitForTimeout(700);
    largeSamples.push({ cycle: i, stage: "loaded", heapMB: await readHeap() });
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    largeSamples.push({ cycle: i, stage: "exited", heapMB: await readHeap() });
  }

  await ctx.close();

  const pct = (a, b) => (a && b ? round(((b - a) / a) * 100, 1) : null);
  return {
    routeCycle: {
      samples: routeSamples,
      warmupToFinalGrowthPct: pct(routeSamples[1]?.heapMB, routeSamples[routeSamples.length - 1]?.heapMB),
    },
    themeCycle: {
      samples: themeSamples,
      warmupToFinalGrowthPct: pct(themeSamples[2]?.heapMB, themeSamples[themeSamples.length - 1]?.heapMB),
    },
    largeMuseumCycle: {
      samples: largeSamples,
      cycle1To2LoadedGrowthPct: pct(largeSamples[0]?.heapMB, largeSamples[2]?.heapMB),
    },
  };
}

async function main() {
  console.log(`[benchmark-phase11] Measuring static build & 16 themes...`);
  const staticStats = measureStaticAssets();

  const { server, port } = await startStaticServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-precise-memory-info",
    ],
  });

  try {
    const runtime = {};
    for (const museum of MUSEUMS) {
      runtime[museum.name] = {};
      for (const tier of TIERS) {
        console.log(`[benchmark-phase11] Running ${museum.name} / tier=${tier.name} (${RUNS} runs)...`);
        const runResults = [];
        for (let r = 0; r < RUNS; r += 1) {
          runResults.push(await runSingleWalkBench(browser, baseUrl, tier, museum));
        }
        const keys = [
          "first3dFrameMs",
          "themeLoadMs",
          "visibleArtworkMs",
          "roomReadyMs",
          "roomTransitionMs",
          "drawCalls",
          "triangles",
          "textures",
          "geometries",
          "avgFps",
          "onePercentLowFps",
          "avgFrameMs",
          "p95Ms",
          "maxMs",
          "dropped33",
          "spikes50",
          "longTaskCount",
          "maxLongTaskMs",
          "heapBeforeMB",
          "heapDuringMB",
          "heapAfterMB",
        ];
        const summary = {};
        for (const k of keys) summary[k] = summarizeNumbers(runResults.map((x) => x[k]));
        runtime[museum.name][tier.name] = {
          runs: runResults,
          summary,
          glbFailedTotal: runResults.reduce((a, b) => a + b.glbFailed, 0),
          consoleErrorsTotal: runResults.reduce((a, b) => a + b.consoleErrors, 0),
          stability360AllPass: runResults.every(
            (x) => x.stability360.sameVisibleSet && x.stability360.hiddenCount === 0 && x.stability360.returnMae <= 6,
          ),
        };
      }
    }

    console.log(`[benchmark-phase11] Running route / theme / large-museum memory cycles...`);
    const memoryCycles = await runMemoryCycles(browser, baseUrl);

    const report = {
      timestamp: new Date().toISOString(),
      environment: {
        platform: process.platform,
        node: process.version,
        browser: "Playwright Chromium (headless ANGLE SwiftShader — software WebGL, NOT hardware GPU FPS)",
        runsPerCell: RUNS,
      },
      staticStats,
      runtime,
      memoryCycles,
    };

    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2), "utf8");
    console.log(`[benchmark-phase11] Wrote ${OUT_PATH}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
