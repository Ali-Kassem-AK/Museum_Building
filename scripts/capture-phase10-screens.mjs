#!/usr/bin/env node
/**
 * Phase 10 Before/After Screenshot Capture Matrix
 *
 * Captures every core screen at 390x844 (phone) and 1440x900 (desktop) in both EN and AR:
 *   01-landing, 02-story, 03-size, 04-look, 05-photos, 06-arrange, 07-words,
 *   08-share, 09-walk, 10-guest-passcode, 11-guest-invitation, 12-guest-character
 *
 * Usage:
 *   node scripts/capture-phase10-screens.mjs --out=docs/phase10/before
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const PLATES_DIR = path.join(ROOT, "tools", "blender", "assets", "cc0_plates");
const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
);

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
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function buildMockMuseum() {
  const m = structuredClone(EXAMPLE_MUSEUM);
  m.meta = {
    ...(m.meta || {}),
    title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
    creatorName: "Sara",
  };
  m.settings = { allowGuestbook: true };
  m.guestbookEntries = [
    {
      id: "gb_p10_1",
      slotId: "slot_guestbook",
      authorRole: "host",
      text: "Every room holds a quiet afternoon by the sea.",
      color: "#8E2F2F",
      createdAt: "2026-08-14T16:20:00.000Z",
    },
  ];
  return m;
}

async function setupMocks(page, opts = { passcodeRequired: false }) {
  const museum = buildMockMuseum();
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  const json = async (route, body, status = 200) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  };

  await page.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await page.route(/fonts\.gstatic\.com/, (r) => r.fulfill({ status: 200, contentType: "font/woff2", body: Buffer.alloc(0) }));
  await page.route(/\/health(\?.*)?$/, (r) => json(r, { ok: true }));
  await page.route(/\/api\/share\/inspect(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      status: "ok",
      passcodeRequired: Boolean(opts.passcodeRequired),
      expiresAt: null,
      preview: { title: museum.meta.title, themeId: "grand-gallery", language: "en" },
    }),
  );
  await page.route(/\/api\/share\/unlock(\?.*)?$/, (r) =>
    json(r, { ok: true, museum, mediaUrls: {}, expiresAt: null }),
  );
  await page.route(/\/api\/share\/guestbook\/list(\?.*)?$/, (r) =>
    json(r, { ok: true, allowGuestbook: true, guestbookEntries: museum.guestbookEntries }),
  );
}

async function setLocale(page, locale) {
  const btn = page.locator(locale === "ar" ? '[data-testid="lang-btn-ar"]' : '[data-testid="lang-btn-en"]').first();
  if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(200);
  }
}

async function gotoStep(page, stepId) {
  const desktopTab = page.locator(`[data-testid="wizard-step-tab-${stepId}"]`).first();
  if (await desktopTab.isVisible({ timeout: 400 }).catch(() => false)) {
    await desktopTab.click();
    await page.waitForTimeout(350);
    return;
  }
  const mobileTrigger = page.locator(".om-stepper-mobile-trigger").first();
  if (await mobileTrigger.isVisible({ timeout: 600 }).catch(() => false)) {
    await mobileTrigger.click();
    await page.waitForTimeout(250);
    const sheetBtn = page.locator(`[data-testid="wizard-step-tab-${stepId}-mobile"]`).first();
    await sheetBtn.click();
    await page.waitForTimeout(350);
  }
}

async function captureViewportLocale(browser, baseUrl, outRoot, vpName, vp, locale) {
  const dir = path.join(outRoot, vpName, locale);
  fs.mkdirSync(dir, { recursive: true });

  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.isMobile,
    isMobile: vp.isMobile,
    deviceScaleFactor: vp.isMobile ? 2 : 1,
  });
  const page = await ctx.newPage();
  await setupMocks(page, { passcodeRequired: false });

  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false });
  };

  // 01 Landing
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await setLocale(page, locale);
  await shot("01-landing");

  // 02-08 Creator Wizard
  await page.goto(`${baseUrl}/#create`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="creator-wizard"]', { timeout: 15000 });
  await setLocale(page, locale);
  await shot("02-story");

  await gotoStep(page, "size");
  await shot("03-size");

  await gotoStep(page, "theme");
  await page.waitForTimeout(400);
  await shot("04-look");

  await gotoStep(page, "upload");
  const plates = [
    path.join(PLATES_DIR, "plate_01_coast.jpg"),
    path.join(PLATES_DIR, "plate_02_mountain.jpg"),
  ].filter((p) => fs.existsSync(p));
  if (plates.length > 0) {
    const fileInput = page.locator('[data-testid="creator-file-input"]').first();
    await fileInput.setInputFiles(plates);
    await page.waitForTimeout(1200);
  }
  await shot("05-photos");

  await gotoStep(page, "arrange");
  await page.waitForTimeout(300);
  await shot("06-arrange");

  await gotoStep(page, "walls");
  await page.waitForTimeout(350);
  await shot("07-words");

  await gotoStep(page, "preview");
  await page.waitForTimeout(300);
  await shot("08-share");

  // 09 Walk
  await page.goto(`${baseUrl}/#walk`, { waitUntil: "networkidle" });
  await page.waitForSelector("canvas", { timeout: 20000 });
  await page.waitForTimeout(1600);
  await shot("09-walk");

  // 11 Guest Invitation & 12 Guest Character
  await page.goto(`${baseUrl}/#visit/demo_token_phase10_capture`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="guest-gift-box"]', { timeout: 15000 });
  await setLocale(page, locale);
  await page.waitForTimeout(500);
  await shot("11-guest-invitation");

  await page.locator('[data-testid="guest-unwrap-btn"]').first().click();
  await page.waitForSelector('[data-testid="guest-character-select"]', { timeout: 15000 });
  await page.waitForTimeout(700);
  await shot("12-guest-character");

  await ctx.close();

  // 10 Guest Passcode (separate mock context)
  const pCtx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.isMobile,
    isMobile: vp.isMobile,
    deviceScaleFactor: vp.isMobile ? 2 : 1,
  });
  const pPage = await pCtx.newPage();
  await setupMocks(pPage, { passcodeRequired: true });
  await pPage.goto(`${baseUrl}/#visit/demo_token_passcode_capture`, { waitUntil: "networkidle" });
  await pPage.waitForSelector('[data-testid="guest-passcode-form"]', { timeout: 15000 });
  await setLocale(pPage, locale);
  await pPage.evaluate(() => document.fonts.ready);
  await pPage.waitForTimeout(250);
  await pPage.screenshot({ path: path.join(dir, "10-guest-passcode.png"), fullPage: false });
  await pCtx.close();
}

async function main() {
  const outArg = process.argv.find((a) => a.startsWith("--out="));
  const outRel = outArg ? outArg.slice("--out=".length) : "docs/phase10/before";
  const outRoot = path.resolve(ROOT, outRel);

  const { server, port } = await startStaticServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  try {
    const viewports = [
      { name: "phone-390x844", width: 390, height: 844, isMobile: true },
      { name: "desktop-1440x900", width: 1440, height: 900, isMobile: false },
    ];
    for (const vp of viewports) {
      for (const locale of ["en", "ar"]) {
        console.log(`[capture-phase10] ${vp.name} / ${locale}...`);
        await captureViewportLocale(browser, baseUrl, outRoot, vp.name, vp, locale);
      }
    }
    console.log(`[capture-phase10] Done -> ${outRoot}`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
