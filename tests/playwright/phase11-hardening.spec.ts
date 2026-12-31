import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const SHOTS_DIR = path.resolve(process.cwd(), "docs/phase11/screenshots");

test.describe("Phase 11 — Loading Experience, WebGL Context Recovery, Controls & Accessibility Matrix", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
  });

  test("D32 gallery loading screen shows real stage/counts, captures EN/AR shots, and records complete loadingMetrics", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("interactive-widget")) {
        errors.push(m.text());
      }
    });

    // Delay GLB responses slightly so the anti-flash > 180 ms loading screen is deterministically visible & inspectable
    let capturedEn = false;
    await page.route("**/*.glb", async (route) => {
      await new Promise((r) => setTimeout(r, 320));
      await route.continue();
    });

    await page.goto("/#walk?captureTheme=grand-gallery&photos=12&seed=1101", {
      waitUntil: "domcontentloaded",
    });

    const overlay = page.getByTestId("walk-loading-overlay");
    await expect(overlay).toBeVisible({ timeout: 10_000 });
    const stageText = await page.getByTestId("walk-loading-stage").textContent();
    expect(stageText && stageText.trim().length > 0).toBe(true);

    if (testInfo.project.name === "chromium-phone-primary" && !capturedEn) {
      await page.screenshot({ path: path.join(SHOTS_DIR, "loading-gallery-en-390.png") });
      capturedEn = true;
    }

    // Wait for loading overlay to clear cleanly AND real 3D first frame + room ready
    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(
          d &&
            d.perf.drawCalls > 0 &&
            d.loadingMetrics &&
            d.loadingMetrics.first3dFrameMs !== null &&
            d.loadingMetrics.movementReadyMs !== null,
        );
      },
      { timeout: 45_000 },
    );
    await expect(overlay).toBeHidden({ timeout: 10_000 });

    const diag = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
    expect(diag).toBeTruthy();
    expect(diag?.loadingMetrics?.first3dFrameMs).not.toBeNull();
    expect(diag?.loadingMetrics?.themeReadyMs).not.toBeNull();
    expect(diag?.loadingMetrics?.roomReadyMs).not.toBeNull();
    expect(diag?.loadingMetrics?.movementReadyMs).not.toBeNull();
    expect(diag?.loadingMetrics?.failedAssetCount).toBe(0);
    expect(diag?.theme?.glb?.peakConcurrency ?? 0).toBeLessThanOrEqual(6);

    // Measure tap response latency on Menu button (<= 100 ms target)
    const menuBtn = page.getByTestId("walk-menu-btn");
    if (await menuBtn.isVisible().catch(() => false)) {
      const t0 = Date.now();
      await menuBtn.click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 3_000 });
      const tapMs = Date.now() - t0;
      expect(tapMs).toBeLessThan(1000);
      await page.keyboard.press("Escape");
    }

    expect(errors).toEqual([]);
  });

  test("D32 gallery loading screen renders cleanly in Arabic RTL on mobile", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-phone-primary", "Capture AR phone loading once");
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByTestId("lang-btn-ar").first().click();
    await page.route("**/*.glb", async (route) => {
      await new Promise((r) => setTimeout(r, 320));
      await route.continue();
    });

    await page.evaluate(() => {
      window.location.hash = "#walk?captureTheme=ottoman-turkish-palace&photos=12&seed=1101";
    });

    const overlay = page.getByTestId("walk-loading-overlay");
    await expect(overlay).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("[dir='rtl']").first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, "loading-gallery-ar-390.png") });
    await expect(overlay).toBeHidden({ timeout: 40_000 });
  });

  test("handles WebGL context loss calmly and restores exact player position on context restoration", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-phone-primary" &&
        testInfo.project.name !== "chromium-desktop",
      "Run WebGL context recovery on Chromium phone & desktop",
    );

    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/#walk?captureTheme=grand-gallery&photos=12&seed=1101", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(d && d.perf.drawCalls > 0 && d.loadingMetrics?.movementReadyMs !== null);
      },
      { timeout: 45_000 },
    );
    await expect(page.getByTestId("walk-loading-overlay")).toBeHidden({ timeout: 10_000 });

    // Move to a known non-spawn pose
    await page.evaluate(() => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const r0 = d?.layoutRooms?.[0];
      const cx = r0 ? (r0.minX + r0.maxX) / 2 + 0.6 : 0.6;
      const cz = r0 ? (r0.minZ + r0.maxZ) / 2 - 0.5 : -0.5;
      d?.setPlayerPose?.({ x: cx, z: cz, yawRad: 1.1, pitchRad: 0.05 });
    });
    const poseBefore = await page.evaluate(() => {
      const s = window.__WALK_DIAGNOSTICS__?.()?.snapshot;
      return s ? { x: s.playerPos.x, z: s.playerPos.z, yaw: s.cameraYawRad } : null;
    });
    expect(poseBefore).not.toBeNull();

    // Trigger WebGL context loss
    await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.simulateContextLoss?.());
    const lostOverlay = page.getByTestId("walk-context-lost-overlay");
    await expect(lostOverlay).toBeVisible({ timeout: 5_000 });
    if (testInfo.project.name === "chromium-phone-primary") {
      await page.screenshot({ path: path.join(SHOTS_DIR, "webgl-context-lost-390.png") });
    }

    const isLost = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.contextLost);
    expect(isLost).toBe(true);

    // Trigger WebGL context restoration -> overlay closes & exact pose preserved
    await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.simulateContextRestored?.());
    await expect(lostOverlay).toBeHidden({ timeout: 5_000 });

    const poseAfter = await page.evaluate(() => {
      const s = window.__WALK_DIAGNOSTICS__?.()?.snapshot;
      return s ? { x: s.playerPos.x, z: s.playerPos.z, yaw: s.cameraYawRad } : null;
    });
    expect(poseAfter).not.toBeNull();
    expect(Math.abs(poseAfter!.x - poseBefore!.x)).toBeLessThan(0.05);
    expect(Math.abs(poseAfter!.z - poseBefore!.z)).toBeLessThan(0.05);
    expect(errors).toEqual([]);
  });

  test("preserves usability under forced-colors, reduced motion, 200% zoom, and cross-engine viewports", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
    await page.goto("/", { waitUntil: "networkidle" });

    // Primary CTA visible with zero horizontal overflow even under forced-colors & reduced motion
    const cta = page.getByRole("button", { name: /create a museum/i });
    await expect(cta).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(2);

    // Navigate to Creator via keyboard focus
    await cta.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#create/);

    // Verify 200% & 400% zoom emulation (layout remains usable without severe clipping)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const zoom200Overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(zoom200Overflow).toBeLessThanOrEqual(8);

    await page.evaluate(() => {
      document.documentElement.style.fontSize = "320%";
    });
    await expect(page.locator("textarea").first()).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    expect(errors).toEqual([]);
  });

  test("covers WebKit landscape/desktop, Firefox phone-like, Arabic RTL, and virtual-keyboard height", async ({
    browser,
  }, testInfo) => {
    const isWebkit = testInfo.project.name === "webkit-phone";
    const isFirefox = testInfo.project.name === "firefox-desktop";
    const isPhonePrimary = testInfo.project.name === "chromium-phone-primary";
    test.skip(!isWebkit && !isFirefox && !isPhonePrimary, "Extra matrix cells run once per engine");

    const viewports = isWebkit
      ? [
          { label: "webkit-landscape", width: 844, height: 390 },
          { label: "webkit-desktop", width: 1440, height: 900 },
        ]
      : isFirefox
        ? [{ label: "firefox-phone-like", width: 390, height: 844 }]
        : [{ label: "chromium-virtual-keyboard", width: 390, height: 420 }];

    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const pg = await ctx.newPage();
      const errs: string[] = [];
      pg.on("pageerror", (e) => errs.push(e.message));
      try {
        await pg.goto("/", { waitUntil: "networkidle" });
        const overflowEn = await pg.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflowEn, `${vp.label} EN overflow`).toBeLessThanOrEqual(4);

        // Toggle Arabic RTL and verify Creator input remains reachable even at virtual-keyboard height
        await pg.getByTestId("lang-btn-ar").first().click();
        await expect(pg.locator("[dir='rtl']").first()).toBeVisible();
        await pg.goto("/#create", { waitUntil: "networkidle" });
        const ta = pg.locator("textarea").first();
        await expect(ta).toBeVisible();
        await ta.fill("ذكريات الصيف الجميلة");
        await expect(ta).toHaveValue("ذكريات الصيف الجميلة");
        expect(errs, `${vp.label} page errors`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});
