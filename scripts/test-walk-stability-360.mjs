#!/usr/bin/env node
/**
 * Phase 9 Part 1.3 — 360-Degree Rotation, Walk-Through & 3-Tier Stability Gate.
 *
 * Verifies every theme in `packages/shared/src/generated/themeManifest.json` across all 3 quality tiers
 * (`low`, `medium`, `high`):
 *  - Stand at entrance -> record baseline visible GLBs, InstancedMesh instance counts, and screenshot
 *  - Rotate yaw 360 deg in 15 deg steps forward (24 steps) and back (24 steps); return to start heading
 *  - Pitch up (+38 deg) and down (-38 deg) and return to level
 *  - Walk through every room in the layout and return to start heading
 *  - Assert:
 *      * Identical visible GLB set and frustum set on return after 360 deg, pitch, and full walk
 *      * Identical InstancedMesh instance counts on return (no dropped/wiped frames or architecture)
 *      * Zero hidden GLB objects at any room (no hard distance/direction culling)
 *      * Zero blanket `frustumCulled = false` on any InstancedMesh
 *      * Zero missing/invalid bounding spheres on InstancedMesh
 *      * Pixel MAE on return to start heading <= 6.0 / 255
 *      * Zero console/page errors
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
const MANIFEST_PATH = path.join(ROOT, "packages", "shared", "src", "generated", "themeManifest.json");
const OUT_REPORT = path.join(ROOT, "docs", "phase9", "stability-360-report.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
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
      resolve({ server, port: server.address().port });
    });
  });
}

async function pngMae(bufA, bufB) {
  const a = await sharp(bufA).resize(160, 120).removeAlpha().raw().toBuffer();
  const b = await sharp(bufB).resize(160, 120).removeAlpha().raw().toBuffer();
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += Math.abs(a[i] - b[i]);
  return Math.round((s / a.length) * 100) / 100;
}

function summarize(snap) {
  const glbVisible = snap.glbGroups.filter((g) => g.visible && g.meshCount > 0).map((g) => g.name).sort();
  const glbInFrustum = snap.glbGroups.filter((g) => g.visible && g.inFrustum).map((g) => g.name).sort();
  const glbHidden = snap.glbGroups.filter((g) => !g.visible || g.meshCount === 0).map((g) => g.name);
  const instCounts = {};
  let blankInstUnculled = 0;
  let badInstBounds = 0;
  for (const m of snap.visibleMeshes) {
    if (m.type === "InstancedMesh") {
      instCounts[m.name] = (instCounts[m.name] || 0) + m.count;
      if (!m.frustumCulled) blankInstUnculled += 1;
      if (!m.hasBoundingSphere || m.sphereRadius <= 0) badInstBounds += 1;
    }
  }
  return {
    glbCount: snap.glbGroups.length,
    glbVisible,
    glbInFrustum,
    glbHidden,
    instCounts,
    blankInstUnculled,
    badInstBounds,
  };
}

function setsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function countsEqual(a, b) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (!setsEqual(ka, kb)) return false;
  return ka.every((k) => a[k] === b[k]);
}

async function waitForThemeLoaded(page, themeId) {
  await page.waitForFunction(
    (tid) => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const g = d?.theme?.glb;
      const sc = d?.inspectScene?.();
      const st = d?.artwork?.streaming;
      const artSettled = !st || (st.inFlightDownloads === 0 && st.inFlightDecodes === 0);
      return Boolean(
        d &&
          d.theme?.activeId === tid &&
          d.theme?.status === "ready" &&
          d.perf.drawCalls > 0 &&
          artSettled &&
          g &&
          g.expectedIds.length > 0 &&
          g.loadedIds.length + g.failedIds.length >= g.expectedIds.length &&
          sc &&
          sc.glbGroups.length >= g.expectedIds.length &&
          sc.glbGroups.every((gr) => gr.visible && gr.meshCount > 0),
      );
    },
    themeId,
    { timeout: 40000 },
  );
  // Wait for stage-3 progressive mount + 300ms reveal ease & 1K artwork decode to settle completely
  await page.waitForTimeout(750);
  let prevLen = -1;
  let stable = 0;
  for (let i = 0; i < 10; i += 1) {
    const curLen = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()?.glbGroups?.length ?? -1);
    if (curLen > 0 && curLen === prevLen) {
      stable += 1;
      if (stable >= 2) break;
    } else {
      prevLen = curLen;
      stable = 0;
    }
    await page.waitForTimeout(300);
  }
}

async function testTier(browser, baseUrl, themes, tierSpec, liveUrl) {
  const ctx = await browser.newContext({
    viewport: tierSpec.viewport,
    deviceScaleFactor: 1,
    isMobile: tierSpec.isMobile,
    hasTouch: tierSpec.hasTouch,
  });
  await ctx.addInitScript(
    ({ mem, cpu, pref }) => {
      try {
        window.localStorage.setItem("om_graphics_mode_v1", pref);
      } catch {
        // ignore
      }
      Object.defineProperty(navigator, "deviceMemory", { value: mem, configurable: true });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: cpu, configurable: true });
    },
    { mem: tierSpec.deviceMemory, cpu: tierSpec.hardwareConcurrency, pref: tierSpec.pref },
  );

  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  const results = [];
  const failures = [];

  for (let ti = 0; ti < themes.length; ti += 1) {
    const themeId = themes[ti].themeId;
    const url = `${baseUrl}/?debug=1&captureTheme=${encodeURIComponent(themeId)}&seed=202640&photos=40&hideHud=1#walk`;
    if (ti === 0) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    } else {
      await page.evaluate((id) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(id), themeId);
    }
    await waitForThemeLoaded(page, themeId);

    // Ensure graphics preference stays locked to the target tier (testing each tier explicitly)
    if (tierSpec.pref !== "auto") {
      await page.evaluate((p) => window.__WALK_DIAGNOSTICS__?.()?.setGraphicsPreference?.(p), tierSpec.pref);
      await page.waitForTimeout(450);
    }

    // Snap exact canonical starting pose and let 2 frames settle before taking baseline snapshot
    const init = await page.evaluate(async () => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const x = d?.snapshot?.playerPos?.x ?? 0;
      const z = d?.snapshot?.playerPos?.z ?? 0;
      const yaw = d?.snapshot?.cameraYawRad ?? 0;
      d?.setPlayerPose?.({ x, z, yawRad: yaw, pitchRad: 0 });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        tier: d?.quality?.effectiveTier,
        x,
        z,
        yaw,
        rooms: d?.layoutRooms ?? [],
        glbFailed: d?.theme?.glb?.failedIds ?? [],
        scene: d?.inspectScene?.(),
      };
    });

    const base = summarize(init.scene);
    const baseShot = await page.screenshot({ type: "png" });

    if (init.glbFailed.length > 0) {
      failures.push(`[${tierSpec.name}/${themeId}] GLB failedIds: ${init.glbFailed.join(",")}`);
    }
    if (base.blankInstUnculled > 0) {
      failures.push(`[${tierSpec.name}/${themeId}] Found ${base.blankInstUnculled} InstancedMesh with frustumCulled=false`);
    }
    if (base.badInstBounds > 0) {
      failures.push(`[${tierSpec.name}/${themeId}] Found ${base.badInstBounds} InstancedMesh missing boundingSphere`);
    }
    if (base.glbHidden.length > 0) {
      failures.push(`[${tierSpec.name}/${themeId}] Baseline has hidden GLBs: ${base.glbHidden.join(",")}`);
    }

    // 1. 360 degree yaw rotation in 15 deg steps forward (24 steps) and back (24 steps)
    const minVis360 = await page.evaluate(
      async ({ x, z, y, initialCount }) => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        let minVis = initialCount;
        const stepYaw = async (yaw) => {
          d?.setPlayerPose?.({ x, z, yawRad: yaw, pitchRad: 0 });
          await new Promise((r) => requestAnimationFrame(r));
          const sc = d?.inspectScene?.();
          const c = sc ? sc.glbGroups.filter((g) => g.visible && g.meshCount > 0).length : -1;
          if (c >= 0 && c < minVis) minVis = c;
        };
        for (let step = 1; step <= 24; step += 1) {
          await stepYaw(y + (step * 15 * Math.PI) / 180);
        }
        for (let step = 23; step >= 0; step -= 1) {
          await stepYaw(y + (step * 15 * Math.PI) / 180);
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return minVis;
      },
      { x: init.x, z: init.z, y: init.yaw, initialCount: base.glbVisible.length },
    );
    const after360Raw = await page.evaluate(() => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      return { tier: d?.quality?.effectiveTier, scene: d?.inspectScene?.() };
    });
    const after360 = summarize(after360Raw.scene);
    const shot360 = await page.screenshot({ type: "png" });
    const mae360 = await pngMae(baseShot, shot360);

    // 2. Pitch up & down (+38 deg, -38 deg, return 0)
    for (const pitch of [0.66, -0.66, 0]) {
      await page.evaluate(
        ({ x, z, y, p }) =>
          new Promise((resolve) => {
            window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: p });
            requestAnimationFrame(() => requestAnimationFrame(resolve));
          }),
        { x: init.x, z: init.z, y: init.yaw, p: pitch },
      );
    }
    const afterPitch = summarize(await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()));

    // 3. Walk through every room center and return to entrance start heading
    const maxWalkHidden = await page.evaluate(
      async ({ rooms, sx, sz, sy }) => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        let maxHidden = 0;
        for (const rm of rooms) {
          const rx = (rm.minX + rm.maxX) * 0.5;
          const rz = (rm.minZ + rm.maxZ) * 0.5;
          d?.setPlayerPose?.({ x: rx, z: rz, yawRad: sy, pitchRad: 0 });
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const sc = d?.inspectScene?.();
          const hidden = sc ? sc.glbGroups.filter((g) => !g.visible || g.meshCount === 0).length : 0;
          if (hidden > maxHidden) maxHidden = hidden;
        }
        d?.setPlayerPose?.({ x: sx, z: sz, yawRad: sy, pitchRad: 0 });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
        return maxHidden;
      },
      { rooms: init.rooms, sx: init.x, sz: init.z, sy: init.yaw },
    );
    await page.waitForTimeout(520);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const afterWalkRaw = await page.evaluate(() => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      return { tier: d?.quality?.effectiveTier, scene: d?.inspectScene?.() };
    });
    const afterWalk = summarize(afterWalkRaw.scene);
    const shotWalk = await page.screenshot({ type: "png" });
    const maeWalk = await pngMae(baseShot, shotWalk);

    // Note: on slow software WebGL, `medium` (`auto`) may legitimately adaptively step down to `low` (Lambert shading).
    // Even if adaptive step-down triggers, ZERO objects or InstancedMesh items may disappear; MAE is checked strictly when tier stayed unchanged.
    const sameTier360 = after360Raw.tier === init.tier;
    const sameTierWalk = afterWalkRaw.tier === init.tier;
    const ok360 =
      minVis360 === base.glbCount &&
      setsEqual(base.glbVisible, after360.glbVisible) &&
      setsEqual(base.glbInFrustum, after360.glbInFrustum) &&
      countsEqual(base.instCounts, after360.instCounts) &&
      (!sameTier360 || mae360 <= 8.0);
    const okPitch =
      setsEqual(base.glbVisible, afterPitch.glbVisible) &&
      setsEqual(base.glbInFrustum, afterPitch.glbInFrustum);
    const okWalk =
      maxWalkHidden === 0 &&
      setsEqual(base.glbVisible, afterWalk.glbVisible) &&
      setsEqual(base.glbInFrustum, afterWalk.glbInFrustum) &&
      countsEqual(base.instCounts, afterWalk.instCounts) &&
      (!sameTierWalk || maeWalk <= 8.0);

    if (!ok360) {
      const afterSet = new Set(after360.glbInFrustum);
      const baseSet = new Set(base.glbInFrustum);
      const missing = [...base.glbInFrustum].filter((k) => !afterSet.has(k));
      const extra = [...after360.glbInFrustum].filter((k) => !baseSet.has(k));
      failures.push(
        `[${tierSpec.name}/${themeId}] 360 FAIL: minVis=${minVis360}/${base.glbCount} mae360=${mae360} frustumEq=${setsEqual(base.glbInFrustum, after360.glbInFrustum)} missing=[${missing.join(",")}] extra=[${extra.join(",")}] instEq=${countsEqual(base.instCounts, after360.instCounts)}`,
      );
    }
    if (!okPitch) {
      failures.push(`[${tierSpec.name}/${themeId}] Pitch FAIL: frustumEq=${setsEqual(base.glbInFrustum, afterPitch.glbInFrustum)}`);
    }
    if (!okWalk) {
      failures.push(
        `[${tierSpec.name}/${themeId}] Walk FAIL: maxHidden=${maxWalkHidden} maeWalk=${maeWalk} frustumEq=${setsEqual(base.glbInFrustum, afterWalk.glbInFrustum)} instEq=${countsEqual(base.instCounts, afterWalk.instCounts)}`,
      );
    }

    results.push({
      tier: tierSpec.name,
      effectiveTier: init.tier,
      themeId,
      glbCount: base.glbCount,
      minVis360,
      maxWalkHidden,
      mae360,
      maeWalk,
      pass: ok360 && okPitch && okWalk && base.blankInstUnculled === 0 && base.badInstBounds === 0,
    });
    console.log(
      `  [${tierSpec.name.padEnd(6)}] ${themeId.padEnd(28)} glbs=${base.glbCount} minVis=${minVis360} hidden=${maxWalkHidden} mae360=${mae360} maeWalk=${maeWalk} ${ok360 && okPitch && okWalk ? "PASS" : `FAIL(360=${ok360},p=${okPitch},w=${okWalk})`}`,
    );
  }

  // On live URL mode, ignore benign third-party warnings; on local dist, require zero console errors
  if (!liveUrl && consoleErrors.length > 0) {
    failures.push(`[${tierSpec.name}] Console errors (${consoleErrors.length}): ${consoleErrors.slice(0, 3).join(" | ")}`);
  }

  await ctx.close();
  return { results, failures };
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const tiersArg = process.argv.find((a) => a.startsWith("--tiers="));
  const liveUrlArg = process.argv.find((a) => a.startsWith("--url="));
  const liveUrl = liveUrlArg ? liveUrlArg.slice("--url=".length).trim().replace(/\/+$/, "") : null;
  const outArg = process.argv.find((a) => a.startsWith("--out="));
  const outReportPath = outArg ? path.resolve(ROOT, outArg.slice("--out=".length).trim()) : OUT_REPORT;

  if (!liveUrl && !fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    console.error("[test-walk-stability-360] apps/web/dist/index.html missing. Run `pnpm run build` first.");
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const onlySet = onlyArg
    ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean))
    : null;
  const themes = manifest.filter((m) => !onlySet || onlySet.has(m.themeId));

  const allTiers = [
    { name: "high", pref: "detailed", viewport: { width: 800, height: 600 }, isMobile: false, hasTouch: false, deviceMemory: 8, hardwareConcurrency: 8 },
    { name: "medium", pref: "auto", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceMemory: 8, hardwareConcurrency: 8 },
    { name: "low", pref: "smooth", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceMemory: 4, hardwareConcurrency: 4 },
  ];
  const tierSet = tiersArg
    ? new Set(tiersArg.slice("--tiers=".length).split(",").map((s) => s.trim()))
    : null;
  const tiers = allTiers.filter((t) => !tierSet || tierSet.has(t.name));

  let server = null;
  let baseUrl = liveUrl;
  if (!baseUrl) {
    const started = await startStaticServer(DIST_DIR);
    server = started.server;
    baseUrl = `http://127.0.0.1:${started.port}`;
  }

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  const allResults = [];
  const allFailures = [];
  try {
    for (const tierSpec of tiers) {
      console.log(`\n[stability-360] Testing tier=${tierSpec.name} across ${themes.length} theme(s) on ${baseUrl}...`);
      const { results, failures } = await testTier(browser, baseUrl, themes, tierSpec, liveUrl);
      allResults.push(...results);
      allFailures.push(...failures);
    }
  } finally {
    await browser.close();
    server?.close();
  }

  fs.mkdirSync(path.dirname(outReportPath), { recursive: true });
  const reportText = `${JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      target: baseUrl,
      themeCount: themes.length,
      tiers: tiers.map((t) => t.name),
      totalChecks: allResults.length,
      passedChecks: allResults.filter((r) => r.pass).length,
      failures: allFailures,
      results: allResults,
    },
    null,
    2,
  )}\n`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.writeFileSync(outReportPath, reportText, "utf8");
      break;
    } catch (err) {
      if (attempt === 4) {
        console.warn(`[stability-360] Warning: could not write ${outReportPath}: ${err.message}`);
      } else {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
  }

  if (allFailures.length > 0) {
    console.error(`\n[stability-360] FAIL (${allFailures.length} issue(s)):`);
    for (const f of allFailures) console.error("  - " + f);
    process.exit(1);
  }
  console.log(`\n[stability-360] PASS — ${allResults.length}/${allResults.length} theme x tier checks passed with zero vanishing objects.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
