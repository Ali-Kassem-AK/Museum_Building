#!/usr/bin/env node
/**
 * Mobile Performance Budget Checker (Section 2A.5, R-049..R-058)
 *
 * Inspects apps/web/dist/ build output and fails CI if any budget is exceeded:
 *   - Landing initial JS (gzip): <= 100 kB (no Three.js, no creator code, no inactive locale)
 *   - Landing initial CSS (gzip): <= 20 kB
 *   - Hero image on phone: <= 80 kB (AVIF & WebP)
 *   - First-screen font payload (EN & AR): < 180 kB each
 *   - Landing total first-load transferred: <= 600 kB (initial JS + CSS + EN fonts + hero phone)
 *   - Creator route additional JS (gzip): <= 250 kB
 *
 * Usage:
 *   node scripts/check-budgets.mjs          (strict — fails on any breach)
 *   node scripts/check-budgets.mjs --warn   (report-only during Gate A before Step 3 code-splitting)
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const ASSETS_DIR = path.join(DIST_DIR, "assets");
const PUBLIC_DIR = path.join(ROOT, "apps", "web", "public");

const WARN_ONLY = process.argv.includes("--warn");

const BUDGETS = {
  landingJsGzipBytes: 100 * 1024,
  landingCssGzipBytes: 20 * 1024,
  heroPhoneBytes: 80 * 1024,
  fontsFirstScreenBytes: 180 * 1024,
  landingTotalBytes: 600 * 1024,
  creatorJsGzipBytes: 250 * 1024,
};

function gzipSize(filePath) {
  const buf = fs.readFileSync(filePath);
  return zlib.gzipSync(buf, { level: 9 }).length;
}

function rawSize(filePath) {
  return fs.statSync(filePath).size;
}

function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} kB`;
}

function parseEntryAssets(indexHtml) {
  const jsFiles = [];
  const cssFiles = [];
  const modulePreloads = [];

  for (const m of indexHtml.matchAll(/<script[^>]+src="([^"]+\.js)"/g)) {
    jsFiles.push(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }
  for (const m of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)) {
    modulePreloads.push(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }
  for (const m of indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g)) {
    cssFiles.push(m[1].replace(/^\.\//, "").replace(/^\//, ""));
  }
  return { jsFiles: [...new Set([...jsFiles, ...modulePreloads])], cssFiles: [...new Set(cssFiles)] };
}

function main() {
  if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
    console.error("[check-budgets] apps/web/dist/index.html not found. Run `pnpm run build` first.");
    process.exit(1);
  }

  const indexHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
  const { jsFiles, cssFiles } = parseEntryAssets(indexHtml);

  let landingJsGz = 0;
  let landingHasThree = false;
  for (const rel of jsFiles) {
    const full = path.join(DIST_DIR, rel);
    if (!fs.existsSync(full)) continue;
    landingJsGz += gzipSize(full);
    const content = fs.readFileSync(full, "utf8");
    if (content.includes("WebGLRenderer") || content.includes("BufferGeometry")) {
      landingHasThree = true;
    }
  }

  let landingCssGz = 0;
  for (const rel of cssFiles) {
    const full = path.join(DIST_DIR, rel);
    if (!fs.existsSync(full)) continue;
    landingCssGz += gzipSize(full);
  }

  // Fonts payload (EN first screen vs AR first screen)
  const fontsDir = path.join(PUBLIC_DIR, "fonts");
  const enFontBytes =
    rawSize(path.join(fontsDir, "fraunces-400-500-latin.woff2")) +
    rawSize(path.join(fontsDir, "inter-400-600-latin.woff2"));
  const arFontBytes =
    rawSize(path.join(fontsDir, "amiri-400-arabic.woff2")) +
    rawSize(path.join(fontsDir, "ibm-plex-sans-arabic-400-arabic.woff2")) +
    rawSize(path.join(fontsDir, "fraunces-wordmark-500-custom.woff2"));

  // Hero phone image (AVIF + WebP)
  const heroAvif = path.join(PUBLIC_DIR, "hero", "hero-phone-720.avif");
  const heroWebp = path.join(PUBLIC_DIR, "hero", "hero-phone-720.webp");
  const heroPhoneAvifBytes = fs.existsSync(heroAvif) ? rawSize(heroAvif) : 0;
  const heroPhoneWebpBytes = fs.existsSync(heroWebp) ? rawSize(heroWebp) : 0;

  // Creator route additional JS (chunks matching CreatorWizard / Step* / creator*)
  let creatorChunkGz = 0;
  if (fs.existsSync(ASSETS_DIR)) {
    for (const file of fs.readdirSync(ASSETS_DIR)) {
      if (!file.endsWith(".js")) continue;
      if (/^(CreatorWizard|Step|AiSuggestions|creator)/i.test(file)) {
        creatorChunkGz += gzipSize(path.join(ASSETS_DIR, file));
      }
    }
  }

  // Landing "How it works" phone 800w captures (Phase 10 Section 2.1: <= 60 KB each, EN + AR, WebP + AVIF)
  const howPhoneStems = [
    "how-01-look-en-800",
    "how-01-look-ar-800",
    "how-02-arrange-en-800",
    "how-02-arrange-ar-800",
    "how-03-walk-en-800",
    "how-03-walk-ar-800",
  ];
  let maxHowPhoneBytes = 0;
  let missingHowPhone = 0;
  for (const stem of howPhoneStems) {
    for (const ext of ["webp", "avif"]) {
      const p = path.join(PUBLIC_DIR, "landing", `${stem}.${ext}`);
      if (!fs.existsSync(p)) {
        missingHowPhone += 1;
      } else {
        maxHowPhoneBytes = Math.max(maxHowPhoneBytes, rawSize(p));
      }
    }
  }

  // Approximate Landing total transferred on phone first load (entry JS gz + CSS gz + active EN fonts + WebP fallback hero)
  const landingTotalPhoneBytes = landingJsGz + landingCssGz + enFontBytes + Math.max(heroPhoneAvifBytes, heroPhoneWebpBytes);

  const checks = [
    {
      name: "Landing initial JS (gzip)",
      actual: landingJsGz,
      limit: BUDGETS.landingJsGzipBytes,
      ok: landingJsGz <= BUDGETS.landingJsGzipBytes,
    },
    {
      name: "Landing excludes Three.js 3D engine",
      actualText: landingHasThree ? "CONTAINS THREE.JS" : "isolated (0 bytes)",
      limitText: "isolated",
      ok: !landingHasThree,
    },
    {
      name: "Landing initial CSS (gzip)",
      actual: landingCssGz,
      limit: BUDGETS.landingCssGzipBytes,
      ok: landingCssGz <= BUDGETS.landingCssGzipBytes,
    },
    {
      name: "Hero phone AVIF (720w)",
      actual: heroPhoneAvifBytes,
      limit: BUDGETS.heroPhoneBytes,
      ok: heroPhoneAvifBytes > 0 && heroPhoneAvifBytes <= BUDGETS.heroPhoneBytes,
    },
    {
      name: "Hero phone WebP (720w)",
      actual: heroPhoneWebpBytes,
      limit: BUDGETS.heroPhoneBytes,
      ok: heroPhoneWebpBytes > 0 && heroPhoneWebpBytes <= BUDGETS.heroPhoneBytes,
    },
    {
      name: "EN first-screen fonts",
      actual: enFontBytes,
      limit: BUDGETS.fontsFirstScreenBytes,
      ok: enFontBytes <= BUDGETS.fontsFirstScreenBytes,
    },
    {
      name: "AR first-screen fonts",
      actual: arFontBytes,
      limit: BUDGETS.fontsFirstScreenBytes,
      ok: arFontBytes <= BUDGETS.fontsFirstScreenBytes,
    },
    {
      name: "Landing total phone first load",
      actual: landingTotalPhoneBytes,
      limit: BUDGETS.landingTotalBytes,
      ok: landingTotalPhoneBytes <= BUDGETS.landingTotalBytes,
    },
    {
      name: "Creator additional JS chunks (gzip)",
      actual: creatorChunkGz,
      limit: BUDGETS.creatorJsGzipBytes,
      ok: creatorChunkGz <= BUDGETS.creatorJsGzipBytes,
    },
    {
      name: "Landing How-It-Works phone 800w max",
      actual: maxHowPhoneBytes,
      limit: 60 * 1024,
      ok: missingHowPhone === 0 && maxHowPhoneBytes > 0 && maxHowPhoneBytes <= 60 * 1024,
    },
  ];

  console.log("Mobile Performance Budget Report (Section 2A.5)");
  console.log("=".repeat(72));
  let failures = 0;
  for (const c of checks) {
    if (!c.ok) failures += 1;
    const status = c.ok ? "PASS" : WARN_ONLY ? "WARN" : "FAIL";
    const actualStr = c.actualText ?? kb(c.actual);
    const limitStr = c.limitText ?? `<= ${kb(c.limit)}`;
    console.log(`${status.padEnd(5)} ${c.name.padEnd(38)} ${actualStr.padStart(16)}  (${limitStr})`);
  }
  console.log("=".repeat(72));

  if (failures > 0 && !WARN_ONLY) {
    console.error(`FAILED: ${failures} budget check(s) exceeded.`);
    process.exit(1);
  }
  console.log(failures === 0 ? "ALL BUDGETS PASS." : `WARN MODE: ${failures} budget(s) pending Step 3 route code-splitting.`);
}

main();
