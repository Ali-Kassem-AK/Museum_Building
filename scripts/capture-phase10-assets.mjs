#!/usr/bin/env node
/**
 * Captures authentic Phase 10 real-engine & real-UI assets from apps/web/dist/:
 *
 * 1. Landing "How it works" (Section 2.1, 16:10, EN + AR, WebP + AVIF, phone 800w <= 60 KB):
 *    - how-01-look-{en,ar}-{800,1600}.{webp,avif}     (Look step)
 *    - how-02-arrange-{en,ar}-{800,1600}.{webp,avif}  (Arrange step with CC0 plates)
 *    - how-03-walk-{en,ar}-{800,1600}.{webp,avif}     (3D walk with two avatars in 3rd-person)
 *
 * 2. Creator Guide / Hint thumbnails (Sections 2.2 & 2.5, 4:3, 240x180 WebP, EN + AR):
 *    - apps/web/public/guide/step-{story,size,look,photos,arrange,words,share}-{en,ar}.webp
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
const LANDING_OUT = path.join(ROOT, "apps", "web", "public", "landing");
const GUIDE_OUT = path.join(ROOT, "apps", "web", "public", "guide");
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

async function encodeWithinLimit(inputBuf, width, height, format, maxBytes) {
  let quality = format === "avif" ? 58 : 80;
  const minQuality = format === "avif" ? 28 : 42;
  let out = inputBuf;
  while (quality >= minQuality) {
    const pipe = sharp(inputBuf).resize(width, height, { fit: "cover", position: "top" });
    out =
      format === "avif"
        ? await pipe.avif({ quality, effort: 5 }).toBuffer()
        : await pipe.webp({ quality, effort: 5 }).toBuffer();
    if (out.length <= maxBytes || quality <= minQuality) break;
    quality -= 6;
  }
  return out;
}

async function saveLandingVariants(pngBuf, stem, locale) {
  fs.mkdirSync(LANDING_OUT, { recursive: true });
  const specs = [
    { width: 800, height: 500, maxBytes: 58 * 1024 },
    { width: 1600, height: 1000, maxBytes: 115 * 1024 },
  ];
  for (const s of specs) {
    for (const fmt of ["webp", "avif"]) {
      const data = await encodeWithinLimit(pngBuf, s.width, s.height, fmt, s.maxBytes);
      const fname = `${stem}-${locale}-${s.width}.${fmt}`;
      fs.writeFileSync(path.join(LANDING_OUT, fname), data);
      console.log(`  wrote landing/${fname}: ${(data.length / 1024).toFixed(1)} KB`);
    }
  }
}

async function saveGuideThumb(pngBuf, stepName, locale) {
  fs.mkdirSync(GUIDE_OUT, { recursive: true });
  const data = await encodeWithinLimit(pngBuf, 240, 180, "webp", 16 * 1024);
  const fname = `step-${stepName}-${locale}.webp`;
  fs.writeFileSync(path.join(GUIDE_OUT, fname), data);
  console.log(`  wrote guide/${fname}: ${(data.length / 1024).toFixed(1)} KB`);
}

async function setupTwoAvatarWalkMock(page) {
  const museum = structuredClone(EXAMPLE_MUSEUM);
  museum.meta = {
    ...(museum.meta || {}),
    title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
    creatorName: "Sara",
  };
  museum.theme = { themeId: "grand-gallery", version: "1.0.0" };
  const museumId = String(museum.id || "demo-museum-001");
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  };
  const json = async (route, body) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  };
  await page.route(/\/health(\?.*)?$/, (r) => json(r, { ok: true }));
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
  await page.route(/\/api\/share\/realtime-ticket(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      ticket: "mock_walk_ticket",
      museumId,
      role: "guest",
      participantId: "p_guest_shot",
      displayName: "Nour",
      characterBase: "female",
      expiresAt: "2099-01-01T00:00:00.000Z",
    }),
  );
  await page.routeWebSocket(/\/ws\/museum/, (ws) => {
    ws.onMessage((raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === "auth") {
          ws.send(
            JSON.stringify({
              type: "welcome",
              protocolVersion: 2,
              museumId,
              selfRole: "guest",
              selfParticipantId: "p_guest_shot",
              maxPlayers: 2,
              restored: false,
              serverTime: Date.now(),
              players: [
                {
                  participantId: "p_guest_shot",
                  role: "guest",
                  displayName: "Nour",
                  characterBase: "female",
                  x: 0.45,
                  y: 0,
                  z: 1.5,
                  rotY: 180,
                  animState: "idle",
                  cameraMode: "third",
                  voiceConnected: false,
                  voiceMuted: true,
                  voiceSpeaking: false,
                },
                {
                  participantId: "p_host_shot",
                  role: "host",
                  displayName: "Ali",
                  characterBase: "male",
                  x: -0.55,
                  y: 0,
                  z: 1.2,
                  rotY: 170,
                  animState: "idle",
                  cameraMode: "third",
                  voiceConnected: false,
                  voiceMuted: true,
                  voiceSpeaking: false,
                },
              ],
            }),
          );
        } else if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong", t: msg.t, serverTime: Date.now() }));
        }
      } catch {
        // ignore
      }
    });
  });
}

async function captureLocale(browser, baseUrl, locale) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
  });
  // Hide guide hints while capturing clean product screenshots
  await ctx.addInitScript(() => {
    window.localStorage.setItem(
      "om.guide.v1",
      JSON.stringify({
        version: 1,
        host: { seen: ["story", "size", "look", "photos", "arrange", "words", "share"], hidden: true },
        guest: {
          seen: ["first_frame", "walked_5s", "near_artwork", "partner_joins", "partner_close", "partner_speaks"],
          hidden: true,
        },
      }),
    );
  });

  const page = await ctx.newPage();
  const plates = [
    path.join(PLATES_DIR, "plate_01_coast.jpg"),
    path.join(PLATES_DIR, "plate_02_mountain.jpg"),
    path.join(PLATES_DIR, "plate_03_sea.jpg"),
    path.join(PLATES_DIR, "plate_05_floral_vase.jpg"),
  ].filter((p) => fs.existsSync(p));

  const setLang = async () => {
    const btn = page.locator(locale === "ar" ? '[data-testid="lang-btn-ar"]' : '[data-testid="lang-btn-en"]').first();
    if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await btn.click();
      await page.waitForTimeout(200);
    }
  };

  await page.goto(`${baseUrl}/#create`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="creator-wizard"]', { timeout: 15000 });
  await setLang();
  await page.evaluate(() => document.fonts.ready);

  // Story
  await page.locator('[data-testid="creator-purpose-input"]').fill(
    locale === "ar"
      ? "عامان من الرحلات والذكريات الهادئة على البحر."
      : "Two years of seaside trips and quiet coffee mornings.",
  );
  await page.waitForTimeout(200);
  await saveGuideThumb(await page.screenshot({ fullPage: false }), "story", locale);

  // Size
  await page.locator('[data-testid="wizard-step-tab-size"]').first().click();
  await page.waitForSelector('[data-testid="step-size"]', { timeout: 10000 });
  await page.waitForTimeout(250);
  await saveGuideThumb(await page.screenshot({ fullPage: false }), "size", locale);

  // Look -> Landing 01 + Guide thumb
  await page.locator('[data-testid="wizard-step-tab-theme"]').first().click();
  await page.waitForSelector('[data-testid="step-theme"]', { timeout: 10000 });
  await page.waitForTimeout(500);
  const lookShot = await page.screenshot({ fullPage: false });
  await saveLandingVariants(lookShot, "how-01-look", locale);
  await saveGuideThumb(lookShot, "look", locale);

  // Photos
  await page.locator('[data-testid="wizard-step-tab-upload"]').first().click();
  await page.waitForSelector('[data-testid="creator-file-input"]', { timeout: 10000 });
  if (plates.length > 0) {
    await page.locator('[data-testid="creator-file-input"]').first().setInputFiles(plates);
    await page.waitForTimeout(1500);
  }
  await saveGuideThumb(await page.screenshot({ fullPage: false }), "photos", locale);

  // Arrange -> Landing 02 + Guide thumb
  await page.locator('[data-testid="wizard-step-tab-arrange"]').first().click();
  await page.waitForSelector('[data-testid="step-arrange"]', { timeout: 10000 });
  await page.waitForTimeout(450);
  const arrangeShot = await page.screenshot({ fullPage: false });
  await saveLandingVariants(arrangeShot, "how-02-arrange", locale);
  await saveGuideThumb(arrangeShot, "arrange", locale);

  // Words
  await page.locator('[data-testid="wizard-step-tab-walls"]').first().click();
  await page.waitForSelector('[data-testid="step-walls"]', { timeout: 10000 });
  await page.waitForTimeout(450);
  await saveGuideThumb(await page.screenshot({ fullPage: false }), "words", locale);

  // Share
  await page.locator('[data-testid="wizard-step-tab-preview"]').first().click();
  await page.waitForSelector('[data-testid="step-preview"]', { timeout: 10000 });
  await page.waitForTimeout(350);
  await saveGuideThumb(await page.screenshot({ fullPage: false }), "share", locale);

  // Landing 03: Two avatars walking together inside real 3D museum (3rd-person view)
  await setupTwoAvatarWalkMock(page);
  await page.goto(`${baseUrl}/#visit/demo_two_avatar_shot`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="guest-unwrap-btn"]', { timeout: 15000 });
  await setLang();
  await page.locator('[data-testid="guest-unwrap-btn"]').click();
  await page.waitForSelector('[data-testid="guest-character-select"]', { timeout: 15000 });
  const enterBtn = page.locator('[data-testid="avatar-confirm-btn"], [data-testid="guest-enter-3d-btn"]').first();
  await enterBtn.click();
  await page.waitForSelector("canvas", { timeout: 20000 });
  await page.waitForTimeout(2200);
  // Switch to 3rd person so BOTH local and remote avatars appear together in the gallery!
  const viewBtn = page.locator('[data-testid="walk-view-toggle-btn"]').first();
  if (await viewBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await viewBtn.click();
    await page.waitForTimeout(900);
  }
  const walkShot = await page.screenshot({ fullPage: false });
  await saveLandingVariants(walkShot, "how-03-walk", locale);

  await ctx.close();
}

async function main() {
  const { server, port } = await startStaticServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    for (const locale of ["en", "ar"]) {
      console.log(`[capture-phase10-assets] Capturing ${locale}...`);
      await captureLocale(browser, baseUrl, locale);
    }
    console.log("[capture-phase10-assets] Done.");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
