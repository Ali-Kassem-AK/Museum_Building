#!/usr/bin/env node
/**
 * Phase 10 Section 11 — Look Review Contact Sheet Generator (`docs/phase10/contact-sheet.png`)
 *
 * Captures every new Phase 10 element at 390x844 in BOTH EN and AR beside existing screens:
 *   1. Landing "How it works" (01/02/03)
 *   2. Creator Step 1 inline Hint (with Hide all guides)
 *   3. Creator GuideSheet (rows + Feedback prefs + Show hints again)
 *   4. Published Share Card (InvitationSeal + AN INVITATION + Share/Copy + StatusLine)
 *   5. Guest Invitation Card (shared InvitationSeal)
 *   6. Walk HUD dark Hint + Walk Menu Feedback & Guide
 *   7. Offline / Error canonical state banner
 *
 * Composes a crisp labeled EN vs AR contact sheet at `docs/phase10/contact-sheet.png`.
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
const OUT_DIR = path.join(ROOT, "docs", "phase10", "review-tiles");
const SHEET_OUT = path.join(ROOT, "docs", "phase10", "contact-sheet.png");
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

async function setupMocks(page) {
  const museum = structuredClone(EXAMPLE_MUSEUM);
  museum.meta = {
    ...(museum.meta || {}),
    title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
    creatorName: "Sara",
  };
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Upload-Token,X-Media-Token",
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
  await page.route(/\/health(\?.*)?$/, (r) => json(r, { ok: true }));
  await page.route(/\/api\/museums(\/[^/]+)?(\?.*)?$/, (r) =>
    json(r, { ok: true, museumId: "m_review", ownerToken: "om_own_review_mock", revision: 1 }),
  );
  await page.route(/\/api\/museums\/[^/]+\/share(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      shareToken: "om_sh_review_redacted_placeholder",
      passcodeRequired: false,
      expiresAt: null,
      active: true,
    }),
  );
  await page.route(/\/api\/share\/inspect(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      status: "ok",
      passcodeRequired: false,
      expiresAt: null,
      preview: { title: museum.meta.title, themeId: "grand-gallery", language: "en" },
    }),
  );
  await page.route(/\/api\/share\/unlock(\?.*)?$/, (r) =>
    json(r, { ok: true, museum, mediaUrls: {}, expiresAt: null }),
  );
  await page.route(/\/api\/share\/guestbook\/list(\?.*)?$/, (r) =>
    json(r, { ok: true, allowGuestbook: true, guestbookEntries: [] }),
  );
}

async function captureRow(browser, baseUrl, locale) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await setupMocks(page);

  const setLang = async () => {
    if (locale === "ar") {
      const btn = page.locator('[data-testid="lang-btn-ar"]').first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        await page.waitForTimeout(200);
      }
    }
  };

  const shots = [];
  const snap = async (key, label) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const out = path.join(OUT_DIR, `${key}-${locale}.png`);
    await page.screenshot({ path: out, fullPage: false });
    shots.push({ key, label: `${label} (${locale.toUpperCase()})`, file: out });
  };

  // 1. Landing How it works
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await setLang();
  await page.locator("#landing-how-h2").scrollIntoViewIfNeeded();
  await snap("01-landing-how", "Landing How It Works");

  // 2. Creator inline Hint (Step 1 Story)
  await page.goto(`${baseUrl}/#create`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="creator-hint-story"]', { timeout: 15000 });
  await setLang();
  await snap("02-creator-hint", "Creator Inline Hint");

  // 3. Creator GuideSheet + Feedback prefs
  await page.locator('[data-testid="creator-guide-btn"]').click();
  await page.waitForSelector('[data-testid="creator-guide-sheet"]', { timeout: 8000 });
  await snap("03-guide-sheet", "GuideSheet & Feedback");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  // 4. Published Share Card (InvitationSeal + AN INVITATION + Share/Copy)
  await page.locator(".om-stepper-mobile-trigger").click();
  await page.locator('[data-testid="wizard-step-tab-preview-mobile"]').click();
  await page.waitForSelector('[data-testid="share-publish-btn"]', { timeout: 10000 });
  await page.locator('[data-testid="share-publish-btn"]').click();
  await page.waitForSelector('[data-testid="share-invitation-seal"]', { timeout: 12000 });
  await page.waitForTimeout(750);
  await page.locator('[data-testid="share-invitation-seal"]').scrollIntoViewIfNeeded();
  await snap("04-share-card", "Published Share Card");

  // 5. Guest Invitation Card with shared InvitationSeal
  await page.goto(`${baseUrl}/#visit/demo_review_seal`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="guest-invitation-seal"]', { timeout: 15000 });
  await setLang();
  await page.waitForTimeout(750);
  await snap("05-invitation-seal", "Guest InvitationSeal");

  // 6. Walk HUD Hint + Walk Menu Feedback & Guide
  await page.goto(`${baseUrl}/#walk`, { waitUntil: "networkidle" });
  await page.waitForSelector("canvas", { timeout: 20000 });
  await page.waitForTimeout(1600);
  await snap("06-walk-hint", "Walk HUD Hint");

  await page.locator('[data-testid="hud-menu-btn"]').click();
  await page.waitForSelector('[data-testid="menu-feedback-prefs-section"]', { timeout: 8000 });
  await page.locator('[data-testid="menu-feedback-prefs-section"]').scrollIntoViewIfNeeded();
  await snap("07-walk-menu-prefs", "Walk Menu Prefs & Guide");

  // 8. Canonical Offline state banner on Creator
  await page.goto(`${baseUrl}/#create`, { waitUntil: "networkidle" });
  await setLang();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.waitForSelector('[data-testid="global-offline-alert"]', { timeout: 5000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap("08-offline-state", "Canonical Offline State");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));

  await ctx.close();
  return shots;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  try {
    const enShots = await captureRow(browser, baseUrl, "en");
    const arShots = await captureRow(browser, baseUrl, "ar");

    const tileW = 260;
    const tileH = 562;
    const pad = 16;
    const labelH = 28;
    const cols = enShots.length;
    const totalW = pad + cols * (tileW + pad);
    const totalH = pad + 2 * (tileH + labelH + pad);

    const composites = [];
    for (let r = 0; r < 2; r += 1) {
      const row = r === 0 ? enShots : arShots;
      for (let c = 0; c < row.length; c += 1) {
        const item = row[c];
        const x = pad + c * (tileW + pad);
        const y = pad + r * (tileH + labelH + pad);
        const resized = await sharp(item.file).resize(tileW, tileH).png().toBuffer();
        const safeLabel = item.label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const labelSvg = Buffer.from(
          `<svg width="${tileW}" height="${labelH}" xmlns="http://www.w3.org/2000/svg">` +
            `<rect width="${tileW}" height="${labelH}" fill="#EFEAE2"/>` +
            `<text x="8" y="19" font-family="sans-serif" font-size="13" font-weight="600" fill="#1D1B19">${safeLabel}</text>` +
            `</svg>`,
        );
        composites.push({ input: labelSvg, left: x, top: y });
        composites.push({ input: resized, left: x, top: y + labelH });
      }
    }

    await sharp({
      create: {
        width: totalW,
        height: totalH,
        channels: 4,
        background: { r: 247, g: 244, b: 238, alpha: 1 },
      },
    })
      .composite(composites)
      .png({ compressionLevel: 9 })
      .toFile(SHEET_OUT);

    console.log(`[contact-sheet] Wrote ${SHEET_OUT} (${totalW}x${totalH})`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
