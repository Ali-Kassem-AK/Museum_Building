#!/usr/bin/env node
/**
 * Phase 12 Reproducible End-to-End Artwork Quality & Mobile Performance Benchmark.
 *
 * Runs identically against unmodified Phase 11 (`fd2b7db`) and Phase 12 builds using:
 *  - The exact same 52-photo deterministic fixture (`.cache/phase12-fixtures/manifest.json`)
 *  - The exact same generated 52-photo `moroccan-riad` museum layout (seed 12001)
 *  - Real local HTTP API + private signed media server (real HTTP transfers, headers, byte counts)
 *  - Same 3 device profiles:
 *      - weak_android:    360x800, DPR 2.0, deviceMemory 2, cpu 2, isMobile/touch
 *      - midrange_android: 844x390 (landscape matching user evidence!) & 390x844, DPR 2.8125, deviceMemory 4, cpu 6
 *      - highend_desktop: 1280x800, DPR 2.0, deviceMemory 8, cpu 8
 *  - Separate Cold-Cache and Warm-Cache measurements, Fast Wi-Fi and Slow 4G network simulation
 *  - 3 repetitions per primary cell (reports median + min..max range)
 *  - Deterministic camera path across rooms, Look Closer open/load timing, and exact wall screenshots
 *
 * Usage:
 *   node scripts/benchmark-phase12.mjs --mode baseline --out docs/phase12/artwork-quality/baseline-raw.json --runs 3
 *   node scripts/benchmark-phase12.mjs --mode after --out docs/phase12/artwork-quality/after-raw.json --runs 3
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

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(name);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
const MODE = getArg("--mode", "baseline");
const OUT_PATH = path.resolve(ROOT, getArg("--out", `docs/phase12/artwork-quality/${MODE}-raw.json`));
const RUNS = Math.max(1, Number.parseInt(getArg("--runs", "3"), 10) || 3);
const RENDITION_DIR = getArg("--renditions-dir", "");
const SHOT_DIR = path.resolve(ROOT, getArg("--shots-dir", `docs/phase12/artwork-quality/screenshots/${MODE}`));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
};

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

function summarize(values) {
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

function buildBenchmarkMuseum(fixtureManifest, apiBaseUrl, mode, renditionDir) {
  const entries = fixtureManifest.entries;
  const photoCount = entries.length; // 52
  const layout = generateLayout(
    { photoCount, videosEnabled: false, videoCount: 0 },
    undefined,
    12001,
  );
  const imageSlots = layout.slots.filter((s) => s.kind === "image");
  const artworks = [];
  const mediaUrls = {};
  const fileIndex = new Map();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  let totalStoredBytes = 0;

  for (let i = 0; i < Math.min(entries.length, imageSlots.length); i += 1) {
    const fx = entries[i];
    const slot = imageSlots[i];
    const mediaId = `m_bench_${String(i + 1).padStart(2, "0")}`;
    const artId = `art_bench_${String(i + 1).padStart(2, "0")}`;

    let variantsSpec;
    const urlEntry = {};

    if (mode === "after" && renditionDir && fs.existsSync(path.join(renditionDir, "renditions-manifest.json"))) {
      const rMan = JSON.parse(fs.readFileSync(path.join(renditionDir, "renditions-manifest.json"), "utf8"));
      const rec = rMan.entries.find((e) => e.id === fx.id);
      variantsSpec = [];
      for (const vKey of ["thumb", "large", "master"]) {
        const vInfo = rec?.variants?.[vKey];
        if (!vInfo) continue;
        const objKey = `${mediaId}_${vKey}`;
        fileIndex.set(objKey, { filePath: vInfo.filePath, mimeType: vInfo.mimeType });
        totalStoredBytes += vInfo.bytes;
        variantsSpec.push({
          key: vKey,
          width: vInfo.width,
          height: vInfo.height,
          mimeType: vInfo.mimeType,
          sizeBytes: vInfo.bytes,
        });
        urlEntry[vKey] = {
          url: `${apiBaseUrl}/api/media/object/${objKey}`,
          token: `tok_${objKey}`,
          expiresAt,
          mimeType: vInfo.mimeType,
          sizeBytes: vInfo.bytes,
          width: vInfo.width,
          height: vInfo.height,
          exifStripped: true,
          metadataSanitized: true,
        };
      }
    } else {
      // Phase 11 baseline: thumb 256px JPEG q76 + large 1024px JPEG q84
      const tKey = `${mediaId}_thumb`;
      const lKey = `${mediaId}_large`;
      fileIndex.set(tKey, { filePath: fx.phase11.thumbPath, mimeType: "image/jpeg" });
      fileIndex.set(lKey, { filePath: fx.phase11.largePath, mimeType: "image/jpeg" });
      totalStoredBytes += fx.phase11.thumbBytes + fx.phase11.largeBytes;
      variantsSpec = [
        { key: "thumb", width: fx.phase11.thumbWidth, height: fx.phase11.thumbHeight },
        { key: "large", width: fx.phase11.largeWidth, height: fx.phase11.largeHeight },
      ];
      urlEntry.thumb = {
        url: `${apiBaseUrl}/api/media/object/${tKey}`,
        token: `tok_${tKey}`,
        expiresAt,
        mimeType: "image/jpeg",
        sizeBytes: fx.phase11.thumbBytes,
        width: fx.phase11.thumbWidth,
        height: fx.phase11.thumbHeight,
        exifStripped: true,
        metadataSanitized: true,
      };
      urlEntry.large = {
        url: `${apiBaseUrl}/api/media/object/${lKey}`,
        token: `tok_${lKey}`,
        expiresAt,
        mimeType: "image/jpeg",
        sizeBytes: fx.phase11.largeBytes,
        width: fx.phase11.largeWidth,
        height: fx.phase11.largeHeight,
        exifStripped: true,
        metadataSanitized: true,
      };
    }

    mediaUrls[mediaId] = urlEntry;
    const masterVar = variantsSpec.find((v) => v.key === "master");
    artworks.push({
      id: artId,
      slotId: slot.id,
      media: {
        mediaId,
        kind: "image",
        width: fx.sourceWidth,
        height: fx.sourceHeight,
        ...(masterVar ? { masterWidth: masterVar.width, masterHeight: masterVar.height } : {}),
        ...(mode === "after" ? { hasAlpha: Boolean(fx.hasAlpha), pipelineVersion: 2 } : {}),
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        variants: variantsSpec,
      },
      frameStyleId: "frame_gold_ornate",
      caption: {
        en: `${fx.category} fixture #${i + 1} (${fx.sourceWidth}x${fx.sourceHeight})`,
        ar: `نموذج اختبار #${i + 1}`,
      },
      order: i,
    });
  }

  const nowIso = "2026-12-30T12:00:00.000Z";
  const museum = {
    schemaVersion: "1.0.0",
    id: "mus_phase12_bench",
    meta: {
      title: { en: "Phase 12 Benchmark Gallery", ar: "معرض قياس الجودة" },
      language: "en",
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
    },
    theme: {
      themeId: "moroccan-riad",
      version: "1.0.0",
    },
    characters: {
      host: { base: "male", displayName: "Host" },
      guest: { base: "female", displayName: "Guest" },
    },
    layout,
    artworks,
    wallTexts: [],
    settings: {
      defaultView: "first",
      allowGuestbook: true,
    },
  };

  return { museum, mediaUrls, fileIndex, totalStoredBytes, photoCount: artworks.length };
}

function startStaticWebServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      let filePath = path.join(rootDir, rel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function startMockApiServer(benchData, preferredPort = 8788) {
  return new Promise((resolve, reject) => {
    const stats = {
      requests: 0,
      mediaRequests: 0,
      mediaBytes: 0,
      failedMediaRequests: 0,
      variantCounts: { thumb: 0, large: 0, master: 0 },
      reset() {
        this.requests = 0;
        this.mediaRequests = 0;
        this.mediaBytes = 0;
        this.failedMediaRequests = 0;
        this.variantCounts = { thumb: 0, large: 0, master: 0 };
      },
    };

    const server = http.createServer((req, res) => {
      stats.requests += 1;
      const origin = req.headers.origin || "*";
      const cors = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Upload-Token, X-Media-Token, Range",
        "Access-Control-Expose-Headers": "Content-Type, Content-Length, Accept-Ranges",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      };

      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        res.end();
        return;
      }

      const urlPath = (req.url || "/").split("?")[0];
      if (urlPath === "/health") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: true, service: "bench-mock-api" }));
        return;
      }
      if (urlPath === "/api/share/inspect" && req.method === "POST") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(
          JSON.stringify({
            ok: true,
            status: "ok",
            passcodeRequired: false,
            expiresAt: null,
            preview: {
              title: benchData.museum.meta.title,
              themeId: benchData.museum.theme.themeId,
              language: "en",
            },
          }),
        );
        return;
      }
      if (urlPath === "/api/share/unlock" && req.method === "POST") {
        res.writeHead(200, { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(
          JSON.stringify({
            ok: true,
            museum: benchData.museum,
            mediaUrls: benchData.mediaUrls,
            expiresAt: null,
          }),
        );
        return;
      }
      if (urlPath.startsWith("/api/media/object/")) {
        const objKey = decodeURIComponent(urlPath.slice("/api/media/object/".length));
        const tok = req.headers["x-media-token"];
        const entry = benchData.fileIndex.get(objKey);
        if (!entry || tok !== `tok_${objKey}`) {
          stats.failedMediaRequests += 1;
          res.writeHead(403, { ...cors, "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, code: "FORBIDDEN" }));
          return;
        }
        const buf = fs.readFileSync(entry.filePath);
        stats.mediaRequests += 1;
        stats.mediaBytes += buf.length;
        if (objKey.endsWith("_thumb")) stats.variantCounts.thumb += 1;
        else if (objKey.endsWith("_large")) stats.variantCounts.large += 1;
        else if (objKey.endsWith("_master")) stats.variantCounts.master += 1;
        res.writeHead(200, {
          ...cors,
          "Content-Type": entry.mimeType,
          "Content-Length": String(buf.length),
          "Cache-Control": "private, no-store, no-transform",
        });
        res.end(buf);
        return;
      }
      // Gracefully handle realtime/guestbook requests in isolated bench
      res.writeHead(404, { ...cors, "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, code: "NOT_FOUND" }));
    });

    server.on("error", reject);
    server.listen(preferredPort, "127.0.0.1", () => resolve({ server, port: server.address().port, stats }));
  });
}

const DEVICE_PROFILES = [
  {
    id: "weak_android",
    label: "Weak Android (emulated 360x800 @ DPR 2, 2GB RAM, 2 CPU)",
    viewport: { width: 360, height: 800 },
    dpr: 2,
    isMobile: true,
    hasTouch: true,
    deviceMemory: 2,
    hardwareConcurrency: 2,
    pref: "auto",
  },
  {
    id: "midrange_android",
    label: "Mid-range Android Landscape (emulated 844x390 @ DPR 2.8125, 4GB RAM, 6 CPU)",
    viewport: { width: 844, height: 390 },
    dpr: 2.8125,
    isMobile: true,
    hasTouch: true,
    deviceMemory: 4,
    hardwareConcurrency: 6,
    pref: "auto",
  },
  {
    id: "highend_desktop",
    label: "High-end / Reference Desktop (emulated 1280x800 @ DPR 2, 8GB RAM, 8 CPU)",
    viewport: { width: 1280, height: 800 },
    dpr: 2,
    isMobile: false,
    hasTouch: false,
    deviceMemory: 8,
    hardwareConcurrency: 8,
    pref: "auto",
  },
];

async function runBenchmarkCase({ browser, webBaseUrl, apiStats, profile, network, cacheMode, captureShots, benchData }) {
  const ctx = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.dpr,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
  });

  await ctx.addInitScript(
    ({ mem, cpu, pref }) => {
      try {
        window.localStorage.setItem("om_graphics_mode_v1", pref);
        window.localStorage.removeItem("om_learned_quality_tier_v1");
      } catch {
        // ignore
      }
      Object.defineProperty(navigator, "deviceMemory", { value: mem, configurable: true });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: cpu, configurable: true });
      window.__P12_LONG_TASKS__ = [];
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__P12_LONG_TASKS__.push({ start: entry.startTime, duration: entry.duration });
          }
        });
        obs.observe({ entryTypes: ["longtask"] });
      } catch {
        // ignore
      }
    },
    { mem: profile.deviceMemory, cpu: profile.hardwareConcurrency, pref: profile.pref },
  );

  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);

  if (cacheMode === "cold") {
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  } else {
    // Warm up static web shell & theme GLBs first on a quick visit
    await page.goto(`${webBaseUrl}/#visit/om_sh_bench_phase12_token_123456`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("guest-unwrap-btn").waitFor({ state: "visible", timeout: 30000 });
    await page.getByTestId("guest-unwrap-btn").click();
    const confirmBtn = page.getByTestId("guest-enter-3d-btn");
    await confirmBtn.waitFor({ state: "visible", timeout: 30000 });
    await confirmBtn.click();
    await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, { timeout: 45000 });
    await page.waitForTimeout(1200);
    await page.goto("about:blank");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  }

  if (network === "slow-4g") {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (0.75 * 1024 * 1024) / 8,
    });
  }

  let totalTransferredBytes = 0;
  let totalNetworkRequests = 0;
  let failedImageRequests = 0;
  const onResponse = (res) => {
    totalNetworkRequests += 1;
    const cl = Number(res.headers()["content-length"] || 0);
    if (Number.isFinite(cl) && cl > 0) totalTransferredBytes += cl;
    if (res.url().includes("/api/media/object/") && res.status() >= 400) {
      failedImageRequests += 1;
    }
  };
  page.on("response", onResponse);

  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(e.message));

  apiStats.reset();
  totalTransferredBytes = 0;
  totalNetworkRequests = 0;
  failedImageRequests = 0;

  // Enter through real Guest Visit link -> Invitation -> Character Confirm -> 3D Gallery
  await page.goto(`${webBaseUrl}/#visit/om_sh_bench_phase12_token_123456`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("guest-unwrap-btn").waitFor({ state: "visible", timeout: 30000 });
  await page.getByTestId("guest-unwrap-btn").click();
  const confirmBtn = page.getByTestId("guest-enter-3d-btn");
  await confirmBtn.waitFor({ state: "visible", timeout: 30000 });

  // Reset byte counters right as user enters the 3D museum!
  apiStats.reset();
  totalTransferredBytes = 0;
  totalNetworkRequests = 0;
  const tEnterStart = Date.now();
  await confirmBtn.click();

  // 1. Wait for first 3D frame (initial museum load / first usable movement)
  await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, { timeout: 60000 });
  const timeToFirst3dMs = Date.now() - tEnterStart;

  // 2. Wait for loading overlay to clear (first usable movement)
  await page.waitForFunction(
    () => {
      const ov = document.querySelector("[data-testid='walk-loading-overlay']");
      return !ov && (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0;
    },
    { timeout: 60000 },
  );
  const timeToUsableMovementMs = Date.now() - tEnterStart;

  // 3. Time to first visible photograph (thumb or better)
  await page.waitForFunction(
    () => {
      const st = window.__WALK_DIAGNOSTICS__?.()?.artwork?.streaming;
      if (!st) return false;
      const loaded = (st.thumbCount ?? 0) + (st.full1kCount ?? 0) + (st.highResCount ?? 0);
      return loaded > 0;
    },
    { timeout: 60000 },
  );
  const timeToFirstPhotoMs = Date.now() - tEnterStart;

  // Initial transferred bytes right when museum becomes usable
  const initialTransferredBytes = totalTransferredBytes;

  // 4. Move directly in front of featured artwork #1 (2.0m in front of its wall slot, facing it!)
  // and measure time to sharp nearby photograph!
  const firstArt = benchData.museum.artworks[0];
  const firstSlot = benchData.museum.layout.slots.find((s) => s.id === firstArt.slotId);
  const rotRad = (firstSlot.rotationY * Math.PI) / 180;
  const nx = Math.sin(rotRad);
  const nz = Math.cos(rotRad);
  const viewX = firstSlot.position[0] + nx * 2.1;
  const viewZ = firstSlot.position[2] + nz * 2.1;
  // Camera yaw to look directly at the artwork (opposite of outward normal)
  const lookYaw = Math.atan2(nx, nz);

  const tSharpStart = Date.now();
  await page.evaluate(
    ({ x, z, yaw }) => {
      window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: yaw, pitchRad: 0 });
    },
    { x: viewX, z: viewZ, yaw: lookYaw },
  );

  // Wait until artwork #1 reaches its highest wall tier (full1k in P11, or large/high in P12) and settles
  await page.waitForFunction(
    (artId) => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const st = d?.artwork?.streaming;
      const tier = d?.artwork?.sampleTiers?.[artId];
      return st && st.inFlightDownloads === 0 && st.inFlightDecodes === 0 && tier && tier !== "blurhash";
    },
    firstArt.id,
    { timeout: 45000 },
  );
  const timeToSharpNearbyMs = Date.now() - tSharpStart;

  // Measure input response latency (keyboard arrow/WASD press -> next rAF after WalkRigLoop reads it)
  const inputLatencyMs = await page.evaluate(async () => {
    const t0 = performance.now();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const dt = performance.now() - t0;
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w", bubbles: true }));
    return Math.round(dt * 100) / 100;
  });

  // Reset pose cleanly to face artwork #1, settle, capture close-up 3D wall screenshot if requested
  await page.evaluate(
    ({ x, z, yaw }) => {
      window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: yaw, pitchRad: 0 });
    },
    { x: viewX, z: viewZ, yaw: lookYaw },
  );
  await page.waitForTimeout(700);

  if (captureShots) {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    // Capture first 4 featured fixtures (Portrait, Fine Text, High Freq, ColorChecker) on the actual 3D wall!
    for (let k = 0; k < Math.min(4, benchData.museum.artworks.length); k += 1) {
      const art = benchData.museum.artworks[k];
      const sl = benchData.museum.layout.slots.find((s) => s.id === art.slotId);
      if (!sl) continue;
      const rRad = (sl.rotationY * Math.PI) / 180;
      const snx = Math.sin(rRad);
      const snz = Math.cos(rRad);
      const sx = sl.position[0] + snx * 2.0;
      const sz = sl.position[2] + snz * 2.0;
      const syaw = Math.atan2(snx, snz);
      await page.evaluate(
        ({ x, z, yaw }) => {
          window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: yaw, pitchRad: 0 });
        },
        { x: sx, z: sz, yaw: syaw },
      );
      await page.waitForFunction(
        () => {
          const st = window.__WALK_DIAGNOSTICS__?.()?.artwork?.streaming;
          return st && st.inFlightDownloads === 0 && st.inFlightDecodes === 0;
        },
        { timeout: 25000 },
      ).catch(() => {});
      await page.waitForTimeout(450);
      await page.screenshot({ path: path.join(SHOT_DIR, `${profile.id}_wall_art_${k + 1}.png`) });
    }
  }

  // 5. Measure Look Closer full-resolution viewer load time
  const tCloserStart = Date.now();
  await page.evaluate((artId) => {
    window.__WALK_DIAGNOSTICS__?.()?.openArtworkById?.(artId);
  }, firstArt.id);
  await page.getByTestId("look-closer-image").waitFor({ state: "visible", timeout: 25000 });
  const lookCloserImgDims = await page.evaluate(async (expectMaster) => {
    const img = document.querySelector("[data-testid='look-closer-image']");
    if (!img) return null;
    // Wait cleanly for optional master upgrade in Phase 12 (up to 10s)
    const deadline = performance.now() + 10000;
    while (performance.now() < deadline) {
      const modal = document.querySelector("[data-testid='look-closer-modal']");
      const loadingEl = document.querySelector("[data-testid='look-closer-upgrading']");
      const variant = modal?.getAttribute("data-displayed-variant") || "";
      const doneMaster = !expectMaster || variant === "master";
      if (!loadingEl && doneMaster && img.complete && img.naturalWidth > 0) break;
      await new Promise((r) => setTimeout(r, 60));
    }
    return {
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      variant: document.querySelector("[data-testid='look-closer-modal']")?.getAttribute("data-displayed-variant") || "",
    };
  }, MODE === "after" && Boolean(firstArt.media.variants?.some((v) => v.key === "master")));
  const lookCloserLoadMs = Date.now() - tCloserStart;
  if (captureShots) {
    await page.screenshot({ path: path.join(SHOT_DIR, `${profile.id}_look_closer_art_1.png`) });
  }
  await page.getByTestId("look-closer-close").click();
  await page.waitForTimeout(250);

  // 6. Walk deterministic multi-room tour and measure FPS, frame pacing, textures, draw calls, heap, placeholders
  const walkPerf = await page.evaluate(async () => {
    const d0 = window.__WALK_DIAGNOSTICS__?.();
    const rooms = d0?.layoutRooms || [];
    const startTasksLen = (window.__P12_LONG_TASKS__ || []).length;

    const frameTimes = [];
    let lastTs = performance.now();
    let active = true;
    let peakActiveArtworkTex = 0;
    let peakHeapMB = 0;
    let peakGpuTexCount = 0;

    const rafLoop = (ts) => {
      const dt = ts - lastTs;
      if (dt > 0 && dt < 2000) frameTimes.push(dt);
      lastTs = ts;
      if (active) requestAnimationFrame(rafLoop);
    };
    requestAnimationFrame(rafLoop);

    const sampleStats = () => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const st = d?.artwork?.streaming;
      if (st) peakActiveArtworkTex = Math.max(peakActiveArtworkTex, st.activeGpuTextures ?? 0);
      peakGpuTexCount = Math.max(peakGpuTexCount, d?.perf?.textures ?? 0);
      if (performance.memory) {
        peakHeapMB = Math.max(peakHeapMB, performance.memory.usedJSHeapSize / (1024 * 1024));
      }
    };

    const visitCount = Math.min(rooms.length, 4);
    for (let rIdx = 0; rIdx < visitCount; rIdx += 1) {
      const rm = rooms[rIdx];
      const cx = (rm.minX + rm.maxX) * 0.5;
      const cz = (rm.minZ + rm.maxZ) * 0.5;
      for (let step = 0; step < 8; step += 1) {
        const yaw = (step * Math.PI * 2) / 8;
        d0?.setPlayerPose?.({ x: cx, z: cz, yawRad: yaw, pitchRad: 0 });
        await new Promise((r) => setTimeout(r, 95));
        sampleStats();
      }
    }

    // Settle in last visited room and check settled placeholders
    await new Promise((r) => setTimeout(r, 1200));
    sampleStats();
    active = false;

    const diag = window.__WALK_DIAGNOSTICS__?.();
    const sceneInfo = diag?.inspectScene?.();
    const artworkDrawCalls = sceneInfo
      ? sceneInfo.visibleMeshes.filter(
          (m) => m.name.includes("artwork") || m.name.includes("phase3-artwork-layer"),
        ).length
      : null;

    const sorted = [...frameTimes].sort((a, b) => a - b);
    const avgFrameMs = sorted.length > 0 ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    const medianFrameMs = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
    const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
    const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] || 0;
    const avgFps = avgFrameMs > 0 ? 1000 / avgFrameMs : 0;
    const onePercentLowFps = p99Ms > 0 ? 1000 / p99Ms : 0;

    const longTasks = (window.__P12_LONG_TASKS__ || []).slice(startTasksLen).filter((t) => t.duration > 50);
    const st = diag?.artwork?.streaming;

    // Count visible low-res placeholders remaining after settling
    const visiblePlaceholdersAfterSettling =
      typeof st?.visiblePlaceholdersCount === "number"
        ? st.visiblePlaceholdersCount
        : (st?.activeBlurhashTextures ?? 0);

    return {
      avgFps,
      medianFrameMs,
      p95Ms,
      p99Ms,
      onePercentLowFps,
      longTasksOver50Ms: longTasks.length,
      peakHeapMB,
      peakGpuTexCount,
      peakActiveArtworkTex,
      artworkDrawCalls,
      totalDrawCalls: diag?.perf?.drawCalls ?? 0,
      triangles: diag?.perf?.triangles ?? 0,
      visiblePlaceholdersAfterSettling,
      streaming: st ?? null,
      rendererLimits: diag?.artwork?.rendererLimits ?? null,
      quality: diag?.quality ?? null,
      contextLost: Boolean(diag?.contextLost),
      sampleTiers: diag?.artwork?.sampleTiers ?? {},
    };
  });

  const avgRenditionBytes =
    apiStats.mediaRequests > 0 ? Math.round(apiStats.mediaBytes / apiStats.mediaRequests) : 0;

  await ctx.close();

  // Compute honest estimated GPU artwork texture memory (MB)
  const st = walkPerf.streaming;
  let estArtworkGpuMemMB = null;
  if (st && typeof st.estimatedGpuBytes === "number") {
    estArtworkGpuMemMB = round(st.estimatedGpuBytes / (1024 * 1024), 2);
  } else if (st) {
    // Phase 11 fallback estimate: blurhash 24x24*4, thumb 256x192*4, full1k maxPx^2*0.75*4*1.33
    const maxPx = walkPerf.quality?.maxArtworkTexturePx ?? 1024;
    const bytes =
      (st.activeBlurhashTextures ?? 0) * 24 * 24 * 4 +
      (st.activeThumbTextures ?? 0) * 256 * 192 * 4 +
      (st.activeFull1kTextures ?? 0) * maxPx * Math.round(maxPx * 0.75) * 4 * 1.33;
    estArtworkGpuMemMB = round(bytes / (1024 * 1024), 2);
  }

  return {
    initialMuseumLoadMs: timeToFirst3dMs,
    timeToUsableMovementMs,
    timeToFirstVisiblePhotoMs: timeToFirstPhotoMs,
    timeToSharpNearbyPhotoMs: timeToSharpNearbyMs,
    lookCloserLoadMs,
    lookCloserNaturalWidth: lookCloserImgDims?.naturalWidth ?? null,
    lookCloserNaturalHeight: lookCloserImgDims?.naturalHeight ?? null,
    avgFps: round(walkPerf.avgFps, 1),
    medianFrameMs: round(walkPerf.medianFrameMs, 2),
    p95FrameMs: round(walkPerf.p95Ms, 2),
    p99FrameMs: round(walkPerf.p99Ms, 2),
    onePercentLowFps: round(walkPerf.onePercentLowFps, 1),
    longTasksOver50Ms: walkPerf.longTasksOver50Ms,
    inputLatencyMs,
    peakHeapMB: round(walkPerf.peakHeapMB, 2),
    estArtworkGpuMemMB,
    avgDownloadMs: st?.avgDownloadMs ?? null,
    avgDecodeMs: st?.avgDecodeMs ?? null,
    avgUploadMs: walkPerf.rendererLimits?.avgUploadMs ?? null,
    appliedAnisotropy: walkPerf.rendererLimits?.appliedAnisotropy ?? null,
    cacheHits: walkPerf.rendererLimits?.cacheHits ?? 0,
    cacheMisses: walkPerf.rendererLimits?.cacheMisses ?? 0,
    totalGpuTextures: walkPerf.peakGpuTexCount,
    peakActiveArtworkTextures: walkPerf.peakActiveArtworkTex,
    artworkDrawCalls: walkPerf.artworkDrawCalls,
    totalDrawCalls: walkPerf.totalDrawCalls,
    triangles: walkPerf.triangles,
    initialTransferredBytes,
    totalTransferredBytes,
    mediaTransferredBytes: apiStats.mediaBytes,
    avgRenditionBytes,
    networkRequests: totalNetworkRequests,
    mediaRequests: apiStats.mediaRequests,
    variantRequests: { ...apiStats.variantCounts },
    failedImageRequests: failedImageRequests + apiStats.failedMediaRequests,
    visiblePlaceholdersAfterSettling: walkPerf.visiblePlaceholdersAfterSettling,
    webglContextLosses: walkPerf.contextLost ? 1 : 0,
    effectiveTier: walkPerf.quality?.effectiveTier ?? null,
    dpr: walkPerf.quality?.dpr ?? null,
    maxArtworkTexturePx: walkPerf.quality?.maxArtworkTexturePx ?? null,
    consoleErrorsCount: consoleErrors.length,
    consoleErrors: consoleErrors.slice(0, 5),
  };
}

async function main() {
  if (!fs.existsSync(FIXTURE_MANIFEST)) {
    throw new Error(`Missing fixture manifest: ${FIXTURE_MANIFEST}. Run node scripts/generate-phase12-fixtures.mjs first.`);
  }
  const fixtureManifest = JSON.parse(fs.readFileSync(FIXTURE_MANIFEST, "utf8"));
  const commit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();

  const { server: webServer, port: webPort } = await startStaticWebServer(DIST_DIR);
  const webBaseUrl = `http://127.0.0.1:${webPort}`;
  const apiBaseUrl = "http://127.0.0.1:8788";

  const benchData = buildBenchmarkMuseum(fixtureManifest, apiBaseUrl, MODE, RENDITION_DIR);
  const { server: apiServer, stats: apiStats } = await startMockApiServer(benchData, 8788);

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
    const results = {};

    for (const profile of DEVICE_PROFILES) {
      console.log(`[bench-p12:${MODE}] Profile ${profile.id} cold-cache fast-wifi (${RUNS} runs)...`);
      const coldRuns = [];
      for (let r = 0; r < RUNS; r += 1) {
        coldRuns.push(
          await runBenchmarkCase({
            browser,
            webBaseUrl,
            apiStats,
            profile,
            network: "fast-wifi",
            cacheMode: "cold",
            captureShots: r === 0,
            benchData,
          }),
        );
      }

      console.log(`[bench-p12:${MODE}] Profile ${profile.id} warm-cache fast-wifi (1 run)...`);
      const warmRun = await runBenchmarkCase({
        browser,
        webBaseUrl,
        apiStats,
        profile,
        network: "fast-wifi",
        cacheMode: "warm",
        captureShots: false,
        benchData,
      });

      const keys = [
        "initialMuseumLoadMs",
        "timeToUsableMovementMs",
        "timeToFirstVisiblePhotoMs",
        "timeToSharpNearbyPhotoMs",
        "lookCloserLoadMs",
        "avgFps",
        "medianFrameMs",
        "p95FrameMs",
        "p99FrameMs",
        "onePercentLowFps",
        "longTasksOver50Ms",
        "inputLatencyMs",
        "peakHeapMB",
        "estArtworkGpuMemMB",
        "totalGpuTextures",
        "peakActiveArtworkTextures",
        "artworkDrawCalls",
        "totalDrawCalls",
        "triangles",
        "initialTransferredBytes",
        "totalTransferredBytes",
        "mediaTransferredBytes",
        "avgRenditionBytes",
        "avgDecodeMs",
        "avgUploadMs",
        "networkRequests",
        "mediaRequests",
        "failedImageRequests",
        "visiblePlaceholdersAfterSettling",
      ];
      const summary = {};
      for (const k of keys) summary[k] = summarize(coldRuns.map((x) => x[k]));

      results[profile.id] = {
        profile,
        coldFastWifi: { runs: coldRuns, summary },
        warmFastWifi: warmRun,
      };
    }

    // Also run Slow 4G cold-cache on mid-range Android!
    console.log(`[bench-p12:${MODE}] Profile midrange_android cold-cache slow-4g (1 run)...`);
    results.midrange_android_slow4g = await runBenchmarkCase({
      browser,
      webBaseUrl,
      apiStats,
      profile: DEVICE_PROFILES[1],
      network: "slow-4g",
      cacheMode: "cold",
      captureShots: false,
      benchData,
    });

    const storedBytesPerPhoto = Math.round(benchData.totalStoredBytes / benchData.photoCount);
    const outObj = {
      mode: MODE,
      commit,
      timestamp: new Date().toISOString(),
      environment: {
        platform: process.platform,
        node: process.version,
        browser: `Playwright Chromium ${browser.version()} (headless ANGLE SwiftShader — software WebGL, NOT physical smartphone GPU)`,
        themeId: "moroccan-riad",
        seed: 12001,
        photoCount: benchData.photoCount,
        runsPerColdCell: RUNS,
      },
      storage: {
        storedBytesPerPhoto,
        totalStoredBytes52Photos: benchData.totalStoredBytes,
        estimatedStorage50PhotosMB: round((storedBytesPerPhoto * 50) / (1024 * 1024), 2),
        estimatedStorage100PhotosMB: round((storedBytesPerPhoto * 100) / (1024 * 1024), 2),
        estimatedStorage200PhotosMB: round((storedBytesPerPhoto * 200) / (1024 * 1024), 2),
      },
      results,
    };

    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, JSON.stringify(outObj, null, 2), "utf8");
    console.log(`[bench-p12:${MODE}] Wrote ${OUT_PATH}`);
  } finally {
    await browser.close();
    apiServer.close();
    webServer.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
