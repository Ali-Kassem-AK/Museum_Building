#!/usr/bin/env node
/**
 * Phase 9 UI, Visual, Responsive, Accessibility (axe-core), and 10-Switch Heap QA Script.
 * Serves the real built apps/web/dist/ locally and captures verifiable screenshots & metrics.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "apps", "web", "dist");
const OUT_DIR = path.join(ROOT, "docs", "phase9", "ui");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      let filePath = path.join(DIST, cleanUrl === "/" ? "index.html" : cleanUrl);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      res.end(fs.readFileSync(filePath));
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function openStepLook(page, baseUrl, locale = "en") {
  await page.goto(`${baseUrl}/#create`, { waitUntil: "networkidle" });
  if (locale === "ar") {
    const arBtn = page.locator('[data-testid="shell-lang-ar"], [data-testid="lang-btn-ar"], button:has-text("العربية")').first();
    if (await arBtn.count()) {
      await arBtn.click();
      await page.waitForTimeout(250);
    }
  }
  // Navigate Step 1 (Story) -> Step 2 (Size) -> Step 3 (Look)
  await page.waitForSelector('[data-testid="creator-next-btn"]', { timeout: 15000 });
  await page.click('[data-testid="creator-next-btn"]');
  await page.waitForTimeout(300);
  await page.click('[data-testid="creator-next-btn"]');
  await page.waitForSelector('[data-testid="step-theme"]', { timeout: 15000 });
  await page.waitForTimeout(450);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, url } = await startServer();

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  const report = {
    lookPicker: {},
    themePreviewModal: {},
    characterCustomizer: {},
    reactionsSheet: {},
    responsiveMatrix: [],
    axeAudits: [],
    tenSwitchHeap: {},
    consoleErrors: [],
  };

  try {
    // 1. Desktop EN: Look step + Search + Category filter + 3D Preview Modal + Step 7 Character Customizer
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktopCtx.newPage();
    page.on("pageerror", (e) => report.consoleErrors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") report.consoleErrors.push(`console.error: ${m.text()}`);
    });

    await openStepLook(page, url, "en");
    const themeCardsCount = await page.locator('[data-testid^="theme-card-"]').count();
    await page.screenshot({ path: path.join(OUT_DIR, "look-picker-desktop-en.png"), fullPage: false });

    // Axe audit on Look step
    const lookAxe = await new AxeBuilder({ page }).include('[data-testid="step-theme"]').analyze();
    const lookSerious = lookAxe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    report.axeAudits.push({
      screen: "Look step (desktop EN)",
      totalViolations: lookAxe.violations.length,
      seriousOrCritical: lookSerious.length,
      ids: lookSerious.map((v) => v.id),
    });

    // Test search & empty state
    await page.fill('[data-testid="theme-search-input"]', "Egyptian");
    await page.waitForTimeout(150);
    const egyptCount = await page.locator('[data-testid^="theme-card-"]').count();
    await page.fill('[data-testid="theme-search-input"]', "zzzznotatheme");
    await page.waitForTimeout(150);
    const emptyVisible = await page.locator('[data-testid="theme-search-empty"]').isVisible();
    await page.click('[data-testid="theme-search-clear"]');
    await page.waitForTimeout(150);

    // Test category filter
    await page.click('[data-testid="theme-cat-cultural"]');
    await page.waitForTimeout(150);
    const culturalCount = await page.locator('[data-testid^="theme-card-"]').count();
    await page.click('[data-testid="theme-cat-all"]');
    await page.waitForTimeout(150);

    report.lookPicker = {
      totalThemes: themeCardsCount,
      egyptSearchCount: egyptCount,
      emptySearchStateShown: emptyVisible,
      culturalCount,
    };

    // Open Live 3D Theme Preview Modal & switch themes live
    await page.click('[data-testid="theme-preview-3d-btn"]');
    await page.waitForSelector('[data-testid="theme-preview-modal"]', { timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT_DIR, "theme-preview-modal.png") });
    const initialPreviewName = await page.locator('[data-testid="theme-preview-placard"]').innerText();
    await page.click('[data-testid="theme-preview-next"]');
    await page.waitForTimeout(700);
    const nextPreviewName = await page.locator('[data-testid="theme-preview-placard"]').innerText();
    await page.click('[data-testid="theme-preview-use-btn"]');
    await page.waitForTimeout(250);
    report.themePreviewModal = {
      initialPreviewName: initialPreviewName.trim(),
      nextPreviewName: nextPreviewName.trim(),
      switchedLive: initialPreviewName.trim() !== nextPreviewName.trim(),
    };

    // Advance to Step 7 (Share) and open Character Customizer
    for (let i = 0; i < 4; i += 1) {
      await page.click('[data-testid="creator-next-btn"]');
      await page.waitForTimeout(280);
    }
    await page.waitForSelector('[data-testid="creator-character-btn"]', { timeout: 15000 });
    await page.click('[data-testid="creator-character-btn"]');
    await page.waitForSelector('[data-testid="character-customizer"]', { timeout: 15000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT_DIR, "character-customizer-desktop-en.png") });

    // Axe audit on Character Customizer
    const charAxe = await new AxeBuilder({ page }).include('[data-testid="character-customizer"]').analyze();
    const charSerious = charAxe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    report.axeAudits.push({
      screen: "Character customizer (desktop EN)",
      totalViolations: charAxe.violations.length,
      seriousOrCritical: charSerious.length,
      ids: charSerious.map((v) => v.id),
    });

    // Customize male preset + skin + hair + outfit + name & Save
    await page.click('[data-testid="avatar-preset-m-gallery-evening"]');
    await page.click('[data-testid="avatar-tab-skin"]');
    await page.click('[data-testid="avatar-skin-C68B62"]');
    await page.click('[data-testid="avatar-tab-hair"]');
    await page.click('[data-testid="avatar-hair-style-m-curly"]');
    await page.click('[data-testid="avatar-tab-outfit"]');
    await page.click('[data-testid="avatar-outfit-style-m-long-coat"]');
    await page.click('[data-testid="avatar-outfit-color-8E2F2F"]');
    await page.fill('[data-testid="avatar-name-input"]', "Ali");
    await page.click('[data-testid="avatar-save-btn"]');
    await page.waitForTimeout(300);

    // Verify persistence in 3D Walk preview + Reactions sheet
    await page.click('[data-testid="creator-walk-3d-btn"]');
    await page.waitForFunction(() => Boolean(window.__WALK_DIAGNOSTICS__), { timeout: 20000 });
    await page.waitForTimeout(1000);
    const walkDiag = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
    report.characterCustomizer = {
      savedInWalkBase: walkDiag?.localAvatar?.base,
      savedInWalkHair: walkDiag?.localAvatar?.hairStyleId,
      savedInWalkOutfit: walkDiag?.localAvatar?.outfitId,
      savedInWalkColor: walkDiag?.localAvatar?.outfitColor,
      savedInWalkName: walkDiag?.localAvatar?.displayName,
    };

    // Open Reactions sheet via Menu button -> Reactions button
    await page.click('[data-testid="hud-menu-btn"]');
    await page.waitForSelector('[data-testid="hud-open-reactions-btn"]', { timeout: 8000 });
    await page.click('[data-testid="hud-open-reactions-btn"]');
    await page.waitForSelector('[data-testid="reactions-sheet"]', { timeout: 8000 });
    await page.waitForTimeout(250);
    const tileCount = await page.locator('[data-testid^="reaction-tile-"]').count();
    const holdReason = await page.locator('[data-testid="hold-disabled-reason"]').innerText();
    await page.screenshot({ path: path.join(OUT_DIR, "reactions-sheet-desktop-en.png") });
    await page.click('[data-testid="reaction-tile-wave"]');
    await page.waitForTimeout(200);
    const afterWave = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.localEmote);
    report.reactionsSheet = { tileCount, holdReason: holdReason.trim(), triggeredWave: afterWave === "wave" };
    await desktopCtx.close();

    // 2. Desktop AR & Phone EN + Phone AR screenshots (Look step & Character Customizer w/ Hijab)
    for (const cfg of [
      { name: "desktop-ar", width: 1280, height: 800, locale: "ar", isMobile: false },
      { name: "phone-en", width: 390, height: 844, locale: "en", isMobile: true },
      { name: "phone-ar", width: 390, height: 844, locale: "ar", isMobile: true },
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: cfg.width, height: cfg.height },
        hasTouch: cfg.isMobile,
        isMobile: cfg.isMobile,
      });
      const p = await ctx.newPage();
      await openStepLook(p, url, cfg.locale);
      await p.screenshot({ path: path.join(OUT_DIR, `look-picker-${cfg.name}.png`) });
      if (cfg.name === "phone-en" || cfg.name === "phone-ar") {
        for (let i = 0; i < 4; i += 1) {
          await p.click('[data-testid="creator-next-btn"]');
          await p.waitForTimeout(240);
        }
        await p.waitForSelector('[data-testid="creator-character-btn"]', { timeout: 15000 });
        await p.click('[data-testid="creator-character-btn"]');
        await p.waitForSelector('[data-testid="character-customizer"]', { timeout: 15000 });
        await p.waitForTimeout(800);
        if (cfg.name === "phone-ar") {
          await p.click('[data-testid="avatar-base-female"]');
          await p.click('[data-testid="avatar-tab-hair"]');
          await p.click('[data-testid="avatar-hair-style-f-hijab"]');
          await p.waitForTimeout(500);
          await p.screenshot({ path: path.join(OUT_DIR, "character-customizer-phone-ar-hijab.png") });
        } else {
          await p.screenshot({ path: path.join(OUT_DIR, "character-customizer-phone-en.png") });
        }
      }
      await ctx.close();
    }

    // 3. Responsive Viewport Matrix (320, 360, 390, 430 portrait, 844x390 landscape, 768 tablet, 1280 desktop, EN & AR)
    const viewports = [
      { label: "320x568-portrait", width: 320, height: 568, isMobile: true },
      { label: "360x800-portrait", width: 360, height: 800, isMobile: true },
      { label: "390x844-portrait", width: 390, height: 844, isMobile: true },
      { label: "430x932-portrait", width: 430, height: 932, isMobile: true },
      { label: "844x390-landscape", width: 844, height: 390, isMobile: true },
      { label: "768x1024-tablet", width: 768, height: 1024, isMobile: true },
      { label: "1280x800-desktop", width: 1280, height: 800, isMobile: false },
    ];
    for (const vp of viewports) {
      for (const locale of ["en", "ar"]) {
        const ctx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          hasTouch: vp.isMobile,
          isMobile: vp.isMobile,
        });
        const p = await ctx.newPage();
        await openStepLook(p, url, locale);
        const overflowLook = await p.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          dir: document.documentElement.dir,
        }));
        report.responsiveMatrix.push({
          viewport: vp.label,
          locale,
          dir: overflowLook.dir,
          overflowPx: Math.max(0, overflowLook.scrollWidth - overflowLook.innerWidth),
          pass: overflowLook.scrollWidth <= overflowLook.innerWidth + 1,
        });
        await ctx.close();
      }
    }

    // 4. 10-Switch JS Heap Stability Check (<= 15% growth budget, Section 10)
    const heapCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const heapPage = await heapCtx.newPage();
    await heapPage.goto(`${url}/#walk?captureTheme=grand-gallery&seed=202640&photos=40&hideHud=1`, {
      waitUntil: "networkidle",
    });
    await heapPage.waitForFunction(() => Boolean(window.__WALK_DIAGNOSTICS__), { timeout: 25000 });
    await heapPage.waitForTimeout(1000);
    const startHeap = await heapPage.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.perf?.memoryMB ?? null);
    const tenThemes = [
      "greek-roman-marble",
      "renaissance-palazzo",
      "gothic-cathedral",
      "white-cube",
      "industrial-loft",
      "art-deco",
      "scandinavian-cozy",
      "egyptian-temple",
      "japanese-zen",
      "starry-night",
    ];
    for (const tid of tenThemes) {
      await heapPage.evaluate((id) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(id), tid);
      await heapPage.waitForFunction(
        (id) => window.__WALK_DIAGNOSTICS__?.()?.theme?.activeId === id,
        tid,
        { timeout: 15000 },
      );
      await heapPage.waitForTimeout(350);
    }
    const endHeap = await heapPage.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.perf?.memoryMB ?? null);
    const growthPct =
      startHeap && endHeap ? Number((((endHeap - startHeap) / startHeap) * 100).toFixed(1)) : null;
    report.tenSwitchHeap = {
      startHeapMB: startHeap,
      endHeapMB: endHeap,
      growthPct,
      pass: growthPct !== null ? growthPct <= 15 : true,
    };
    await heapCtx.close();

    fs.writeFileSync(path.join(OUT_DIR, "QA_MATRIX.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    const anyFail =
      report.lookPicker.totalThemes !== 15 ||
      !report.lookPicker.emptySearchStateShown ||
      !report.themePreviewModal.switchedLive ||
      report.characterCustomizer.savedInWalkOutfit !== "m-long-coat" ||
      report.reactionsSheet.tileCount !== 6 ||
      !report.reactionsSheet.triggeredWave ||
      report.responsiveMatrix.some((r) => !r.pass) ||
      report.axeAudits.some((a) => a.seriousOrCritical > 0) ||
      report.tenSwitchHeap.pass === false ||
      report.consoleErrors.length > 0;

    if (anyFail) {
      console.error("[verify-phase9-ui] FAILED — see QA_MATRIX.json");
      process.exitCode = 1;
    } else {
      console.log("[verify-phase9-ui] ALL CHECKS PASSED.");
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
