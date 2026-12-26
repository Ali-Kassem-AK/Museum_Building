#!/usr/bin/env node
/**
 * Part 1.1 Reproduction & Verification Script for Vanishing Objects.
 *
 * Tests:
 * 1. Stand at entrance -> record baseline visible meshes, GLB groups, instance counts, screenshot.
 * 2. Rotate yaw in 15 deg steps through 360 deg forward and 360 deg back; compare start vs return.
 * 3. Pitch up (+40 deg) and down (-40 deg) and return to 0; compare.
 * 4. Quality tier transitions (detailed -> smooth -> detailed); compare visible GLB/mesh sets.
 * 5. Wait 30 s (checks adaptive step-down / disposal / unmount drift); compare.
 * 6. Walk through every room center and return to entrance start heading; compare.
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
const OUT_DIR = path.join(ROOT, "docs", "phase9", "vanishing-repro");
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

function summarizeScene(snap) {
  const glbVisible = snap.glbGroups.filter((g) => g.visible && g.meshCount > 0).map((g) => g.name).sort();
  const glbInFrustum = snap.glbGroups.filter((g) => g.visible && g.inFrustum).map((g) => g.name).sort();
  const glbHidden = snap.glbGroups.filter((g) => !g.visible || g.meshCount === 0).map((g) => `${g.name}(vis=${g.visible},m=${g.meshCount},d=${g.worldDist})`);
  const instTotals = {};
  let blankFrustumCulledFalse = 0;
  let missingBounds = 0;
  for (const m of snap.visibleMeshes) {
    if (m.type === "InstancedMesh") {
      instTotals[m.name] = (instTotals[m.name] || 0) + m.count;
      if (!m.frustumCulled) blankFrustumCulledFalse += 1;
      if (!m.hasBoundingSphere || m.sphereRadius <= 0) missingBounds += 1;
    }
  }
  return {
    totalMeshes: snap.totalMeshes,
    visibleMeshCount: snap.visibleMeshes.length,
    glbCount: snap.glbGroups.length,
    glbVisible,
    glbInFrustum,
    glbHidden,
    instTotals,
    blankFrustumCulledFalse,
    missingBounds,
  };
}

function diffSets(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  return {
    missingInB: a.filter((x) => !sb.has(x)),
    addedInB: b.filter((x) => !sa.has(x)),
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const themeId = process.argv[2] || "egyptian-temple";
  const wait30s = !process.argv.includes("--no-wait");
  const { server, port } = await startStaticServer(DIST_DIR);
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  const consoleErrors = [];
  const findings = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    const url = `http://127.0.0.1:${port}/?debug=1&captureTheme=${encodeURIComponent(themeId)}&seed=202640&photos=40&hideHud=1#walk`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });

    await page.waitForFunction(
      (tid) => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        const g = d?.theme?.glb;
        return Boolean(
          d &&
            d.theme?.activeId === tid &&
            d.theme?.status === "ready" &&
            d.perf.drawCalls > 0 &&
            g &&
            g.expectedIds.length > 0 &&
            g.loadedIds.length + g.failedIds.length >= g.expectedIds.length,
        );
      },
      themeId,
      { timeout: 35000 },
    );
    await page.waitForTimeout(1500);

    // Get entrance pose
    const initDiag = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
    const startX = initDiag.snapshot.playerPos.x;
    const startZ = initDiag.snapshot.playerPos.z;
    const startYaw = initDiag.snapshot.cameraYawRad;
    const rooms = initDiag.layoutRooms || [];

    const baselineSnap = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.());
    const baselineSum = summarizeScene(baselineSnap);
    const baselineShot = await page.screenshot({ type: "png" });
    fs.writeFileSync(path.join(OUT_DIR, `${themeId}-00-start.png`), baselineShot);

    console.log(`[REPRO] Theme=${themeId} Start pose=(${startX.toFixed(2)}, ${startZ.toFixed(2)}) yaw=${startYaw.toFixed(2)}`);
    console.log(`[REPRO] Baseline: totalMeshes=${baselineSum.totalMeshes} glbCount=${baselineSum.glbCount} glbVisible=${baselineSum.glbVisible.length} glbInFrustum=${baselineSum.glbInFrustum.length} blankFrustumCulledFalse=${baselineSum.blankFrustumCulledFalse} missingBounds=${baselineSum.missingBounds}`);
    if (baselineSum.glbHidden.length > 0) {
      console.log(`[REPRO] Baseline hidden GLBs (${baselineSum.glbHidden.length}):`, baselineSum.glbHidden.slice(0, 8));
      findings.push(`Baseline already had ${baselineSum.glbHidden.length} hidden GLBs (e.g. ${baselineSum.glbHidden.slice(0, 3).join(", ")})`);
    }
    if (baselineSum.blankFrustumCulledFalse > 0) {
      findings.push(`InstancedMesh blanket frustumCulled=false count=${baselineSum.blankFrustumCulledFalse}, missingBoundingSphere=${baselineSum.missingBounds}`);
    }

    // 1. 360 degree yaw rotation in 15 deg steps forward (24 steps) and back (24 steps)
    let minGlbVisible = baselineSum.glbVisible.length;
    let maxGlbVisible = baselineSum.glbVisible.length;
    for (let step = 1; step <= 24; step += 1) {
      const yaw = startYaw + (step * 15 * Math.PI) / 180;
      await page.evaluate(({ x, z, y }) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: 0 }), { x: startX, z: startZ, y: yaw });
      await page.waitForTimeout(120);
      const s = summarizeScene(await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()));
      minGlbVisible = Math.min(minGlbVisible, s.glbVisible.length);
      maxGlbVisible = Math.max(maxGlbVisible, s.glbVisible.length);
    }
    for (let step = 23; step >= 0; step -= 1) {
      const yaw = startYaw + (step * 15 * Math.PI) / 180;
      await page.evaluate(({ x, z, y }) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: 0 }), { x: startX, z: startZ, y: yaw });
      await page.waitForTimeout(120);
      const s = summarizeScene(await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()));
      minGlbVisible = Math.min(minGlbVisible, s.glbVisible.length);
      maxGlbVisible = Math.max(maxGlbVisible, s.glbVisible.length);
    }
    await page.waitForTimeout(400);
    const afterYawSnap = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.());
    const afterYawSum = summarizeScene(afterYawSnap);
    const afterYawShot = await page.screenshot({ type: "png" });
    fs.writeFileSync(path.join(OUT_DIR, `${themeId}-01-after-360.png`), afterYawShot);
    const mae360 = await pngMae(baselineShot, afterYawShot);
    const diff360 = diffSets(baselineSum.glbInFrustum, afterYawSum.glbInFrustum);
    console.log(`[REPRO] After 360 fwd+back: mae=${mae360} glbVisRange=[${minGlbVisible}..${maxGlbVisible}] frustumDiff=missing:${diff360.missingInB.length},added:${diff360.addedInB.length}`);
    if (diff360.missingInB.length > 0 || diff360.addedInB.length > 0 || mae360 > 4) {
      findings.push(`360 yaw mismatch: mae=${mae360}, missing=${diff360.missingInB.join(",")}, added=${diff360.addedInB.join(",")}`);
    }

    // 2. Pitch up & down
    for (const p of [0.65, -0.65, 0]) {
      await page.evaluate(({ x, z, y, pitch }) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: pitch }), { x: startX, z: startZ, y: startYaw, pitch: p });
      await page.waitForTimeout(200);
    }
    const afterPitchSum = summarizeScene(await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()));
    const diffPitch = diffSets(baselineSum.glbInFrustum, afterPitchSum.glbInFrustum);
    console.log(`[REPRO] After pitch up/down: frustumDiff=missing:${diffPitch.missingInB.length},added:${diffPitch.addedInB.length}`);

    // 3. Walk through all rooms and return to start!
    let maxWalkHidden = 0;
    let maxWalkRoomDist = 0;
    for (const rm of rooms) {
      const rx = (rm.minX + rm.maxX) * 0.5;
      const rz = (rm.minZ + rm.maxZ) * 0.5;
      await page.evaluate(({ x, z, y }) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: 0 }), { x: rx, z: rz, y: startYaw });
      await page.waitForTimeout(450);
      const rs = summarizeScene(await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.()));
      maxWalkHidden = Math.max(maxWalkHidden, rs.glbHidden.length);
      maxWalkRoomDist = Math.max(maxWalkRoomDist, Math.hypot(rx - startX, rz - startZ));
      console.log(`  [WALK] room=${rm.id} (${rx.toFixed(1)},${rz.toFixed(1)}) glbVis=${rs.glbVisible.length}/${rs.glbCount} hidden=${rs.glbHidden.length} inFrustum=${rs.glbInFrustum.length}`);
    }
    // Return to start heading
    await page.evaluate(({ x, z, y }) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({ x, z, yawRad: y, pitchRad: 0 }), { x: startX, z: startZ, y: startYaw });
    await page.waitForTimeout(500);
    const afterWalkSnap = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.());
    const afterWalkSum = summarizeScene(afterWalkSnap);
    const afterWalkShot = await page.screenshot({ type: "png" });
    fs.writeFileSync(path.join(OUT_DIR, `${themeId}-02-after-walk.png`), afterWalkShot);
    const maeWalk = await pngMae(baselineShot, afterWalkShot);
    const diffWalk = diffSets(baselineSum.glbInFrustum, afterWalkSum.glbInFrustum);
    console.log(`[REPRO] Return after full walk: mae=${maeWalk} maxWalkHidden=${maxWalkHidden} maxDist=${maxWalkRoomDist.toFixed(1)}m frustumDiff=missing:${diffWalk.missingInB.length},added:${diffWalk.addedInB.length}`);
    if (diffWalk.missingInB.length > 0 || diffWalk.addedInB.length > 0 || maeWalk > 4 || maxWalkHidden > 0) {
      findings.push(`Walk-through mismatch/hiding: mae=${maeWalk}, maxWalkHidden=${maxWalkHidden}, missing=${diffWalk.missingInB.join(",")}, added=${diffWalk.addedInB.join(",")}`);
    }

    // 4. Quality tier changes (smooth -> detailed -> auto)
    for (const pref of ["smooth", "detailed", "auto"]) {
      await page.evaluate((p) => window.__WALK_DIAGNOSTICS__?.()?.setGraphicsPreference?.(p), pref);
      await page.waitForTimeout(900);
      const qRes = await page.evaluate(() => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return { quality: d?.quality, perf: d?.perf, scene: d?.inspectScene?.() };
      });
      const qs = summarizeScene(qRes.scene);
      const qShot = await page.screenshot({ type: "png" });
      fs.writeFileSync(path.join(OUT_DIR, `${themeId}-03-tier-${pref}.png`), qShot);
      const diffQ = diffSets(baselineSum.glbVisible, qs.glbVisible);
      console.log(`[REPRO] Tier pref=${pref} effective=${qRes.quality.effectiveTier} glbVis=${qs.glbVisible.length}/${qs.glbCount} diff=missing:${diffQ.missingInB.length},added:${diffQ.addedInB.length} dc=${qRes.perf.drawCalls} tris=${qRes.perf.triangles}`);
      if (diffQ.missingInB.length > 0) {
        findings.push(`Tier ${pref} dropped GLBs: ${diffQ.missingInB.join(",")}`);
      }
    }

    // 5. Wait 30 s to catch adaptive step-down or delayed disposal/unmount bugs
    if (wait30s) {
      console.log("[REPRO] Waiting 30 s to test adaptive quality / delayed unmount...");
      await page.waitForTimeout(30000);
      const wRes = await page.evaluate(() => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return { quality: d?.quality, perf: d?.perf, scene: d?.inspectScene?.() };
      });
      const afterWaitSum = summarizeScene(wRes.scene);
      const afterWaitShot = await page.screenshot({ type: "png" });
      fs.writeFileSync(path.join(OUT_DIR, `${themeId}-04-after-30s.png`), afterWaitShot);
      const mae30 = await pngMae(baselineShot, afterWaitShot);
      const diff30 = diffSets(baselineSum.glbInFrustum, afterWaitSum.glbInFrustum);
      console.log(`[REPRO] After 30s: tier=${wRes.quality.effectiveTier} drops=${wRes.quality.adaptiveDrops} mae=${mae30} glbVis=${afterWaitSum.glbVisible.length}/${afterWaitSum.glbCount} frustumDiff=missing:${diff30.missingInB.length},added:${diff30.addedInB.length}`);
      if (diff30.missingInB.length > 0 || mae30 > 8) {
        findings.push(`After 30s mismatch: tier=${wRes.quality.effectiveTier}, drops=${wRes.quality.adaptiveDrops}, mae=${mae30}, missing=${diff30.missingInB.join(",")}`);
      }
    }

    // Check individual GLB boundingSphere validity directly!
    const badBounds = await page.evaluate(() => {
      const s = window.__WALK_DIAGNOSTICS__?.()?.inspectScene?.();
      if (!s) return [];
      return s.visibleMeshes
        .filter((m) => !m.hasBoundingSphere || m.sphereRadius <= 0 || m.sphereRadius > 100)
        .slice(0, 20);
    });
    if (badBounds.length > 0) {
      console.log(`[REPRO] Meshes with missing/bad boundingSphere (${badBounds.length}):`, badBounds);
      findings.push(`${badBounds.length} meshes have missing/bad boundingSphere`);
    }

    console.log("\n=== REPRO FINDINGS ===");
    for (const f of findings) console.log(" - " + f);
    console.log(`Console errors: ${consoleErrors.length}`);
    for (const e of consoleErrors.slice(0, 10)) console.log(" [ERR] " + e);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
