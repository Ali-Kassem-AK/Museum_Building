import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const TMP_IMG_DIR = path.resolve(process.cwd(), ".cache/pw-phase12-imgs");

async function ensureTestImages() {
  fs.mkdirSync(TMP_IMG_DIR, { recursive: true });
  const img1 = path.join(TMP_IMG_DIR, "original_3k.png");
  const img2 = path.join(TMP_IMG_DIR, "replacement_3k.png");
  if (!fs.existsSync(img1)) {
    const svg1 = `<svg xmlns="http://www.w3.org/2000/svg" width="2600" height="1800">
      <rect width="2600" height="1800" fill="#2A4D69"/>
      <circle cx="1300" cy="900" r="520" fill="#E7D8C9"/>
      <text x="1300" y="920" font-size="96" font-family="sans-serif" text-anchor="middle" fill="#1D1B19">MEMORY 01</text>
    </svg>`;
    await sharp(Buffer.from(svg1)).png().toFile(img1);
  }
  if (!fs.existsSync(img2)) {
    const svg2 = `<svg xmlns="http://www.w3.org/2000/svg" width="2800" height="2000">
      <rect width="2800" height="2000" fill="#7A3E3E"/>
      <rect x="420" y="340" width="1960" height="1320" fill="#F4EFE6"/>
      <text x="1400" y="1020" font-size="96" font-family="sans-serif" text-anchor="middle" fill="#1D1B19">REPLACED HQ</text>
    </svg>`;
    await sharp(Buffer.from(svg2)).png().toFile(img2);
  }
  return { img1, img2 };
}

test.describe("Phase 12 — Artwork Quality, Look Closer Zoom/Pan, Replace Photo & Multi-Theme Rendering", () => {
  test("Look Closer supports zoom in/out, wheel, double-click, keyboard (+/-/0/Escape), honest dimensions & RTL", async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/#walk?captureTheme=white-cube&photos=8&seed=1201", {
      waitUntil: "domcontentloaded",
    });

    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(d && d.perf.drawCalls > 0 && d.artwork && d.artwork.placedArtworkCount > 0);
      },
      { timeout: 45_000 },
    );

    // Open artwork #1 in Look Closer
    const firstArtId = await page.evaluate(() => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const ids = Object.keys(d?.artwork?.sampleTiers ?? {});
      const id = ids[0];
      if (id) d?.openArtworkById?.(id);
      return id ?? null;
    });
    expect(firstArtId).toBeTruthy();

    const modal = page.getByTestId("look-closer-modal");
    await expect(modal).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("look-closer-image")).toBeVisible({ timeout: 15_000 });

    // Honest dimensions readout (never fake HD/4K badge)
    await expect(page.getByTestId("look-closer-dimensions")).toBeVisible();
    const modalText = (await modal.textContent()) ?? "";
    expect(modalText).not.toMatch(/\b(4K|UHD|HD)\b/);

    // Button zoom in & reset
    expect(await modal.getAttribute("data-zoom-scale")).toBe("1.00");
    await page.getByTestId("look-closer-zoom-in").click();
    expect(Number(await modal.getAttribute("data-zoom-scale"))).toBeGreaterThan(1.4);
    await expect(page.getByTestId("look-closer-zoom-reset")).toBeVisible();

    // Keyboard '+' zooms further, '-' zooms out, '0' resets
    await page.keyboard.press("+");
    expect(Number(await modal.getAttribute("data-zoom-scale"))).toBeGreaterThanOrEqual(2.0);
    await page.keyboard.press("-");
    expect(Number(await modal.getAttribute("data-zoom-scale"))).toBeLessThanOrEqual(1.6);
    await page.keyboard.press("0");
    expect(await modal.getAttribute("data-zoom-scale")).toBe("1.00");

    // Double-click toggles zoom on viewport
    const viewport = page.getByTestId("look-closer-zoom-viewport");
    await viewport.dblclick();
    expect(Number(await modal.getAttribute("data-zoom-scale"))).toBeGreaterThan(2.0);

    // Drag pan while zoomed keeps modal open and moves image cleanly
    const box = await viewport.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 4 });
      await page.mouse.up();
    }
    await expect(modal).toBeVisible();

    // Mouse wheel (desktop) or zoom-out button (mobile touch) zooms out cleanly
    if (box && !testInfo.project.use.isMobile) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 200);
    } else {
      await page.getByTestId("look-closer-zoom-out").click();
    }
    expect(Number(await modal.getAttribute("data-zoom-scale"))).toBeLessThan(2.5);

    // Escape closes modal cleanly
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    expect(errors).toEqual([]);
  });

  test("Look Closer respects Arabic RTL and prefers-reduced-motion", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-phone-primary", "Run reduced-motion RTL phone check once");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByTestId("lang-btn-ar").first().click();
    await page.goto("/#walk?captureTheme=moroccan-riad&photos=6&seed=1202", {
      waitUntil: "domcontentloaded",
    });

    await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, {
      timeout: 45_000,
    });

    await page.evaluate(() => {
      const d = window.__WALK_DIAGNOSTICS__?.();
      const firstId = Object.keys(d?.artwork?.sampleTiers ?? {})[0];
      if (firstId) d?.openArtworkById?.(firstId);
    });

    const modal = page.getByTestId("look-closer-modal");
    await expect(modal).toBeVisible({ timeout: 15_000 });
    expect(await modal.getAttribute("dir")).toBe("rtl");

    const transitionDuration = await page
      .getByTestId("look-closer-image")
      .evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(transitionDuration === "0s" || transitionDuration === "0ms").toBe(true);

    await page.getByTestId("look-closer-close").click();
    await expect(modal).toBeHidden();
  });

  test("Creator Wizard uploads high-res photo and replaces it non-destructively while keeping caption & frame", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "Run full Creator replace flow on desktop once");
    const { img1, img2 } = await ensureTestImages();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/#create", { waitUntil: "domcontentloaded" });
    // Jump directly to Photos tab via stepper
    await page.getByTestId("wizard-step-tab-upload").click();
    await page.getByTestId("creator-file-input").setInputFiles(img1);
    await expect(page.getByTestId("uploaded-media-grid")).toBeVisible({ timeout: 25_000 });

    // Move to Arrange step, select artwork, set caption & frame
    await page.getByTestId("wizard-step-tab-arrange").click();
    await expect(page.getByTestId("step-arrange")).toBeVisible({ timeout: 15_000 });

    // Select first placed artwork (or tray item)
    const placedItem = page.locator("[data-testid^='placed-artwork-'], [data-testid^='tray-artwork-']").first();
    await placedItem.click();
    await expect(page.getByTestId("artwork-inspector")).toBeVisible({ timeout: 10_000 });

    const captionInput = page.getByTestId("inspector-caption-input");
    await captionInput.fill("Keep this memory caption");
    await page.getByTestId("frame-style-btn-gold").click();

    // Non-destructively replace the photo with img2
    await page.getByTestId("inspector-replace-input").setInputFiles(img2);
    await expect(page.getByTestId("inspector-replace-success")).toBeVisible({ timeout: 25_000 });

    // Verify caption and honest stored resolution dimensions survived replacement!
    await expect(captionInput).toHaveValue("Keep this memory caption");
    const inspectorText = (await page.getByTestId("artwork-inspector").textContent()) ?? "";
    expect(inspectorText).toContain("2,048");
    expect(inspectorText).toContain("2,800");
    expect(errors).toEqual([]);
  });

  test("WebGL context loss and restoration recover cleanly without crashing artwork streaming", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "Run context-loss simulation once");
    await page.goto("/#walk?captureTheme=grand-gallery&photos=8&seed=1203", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(() => (window.__WALK_DIAGNOSTICS__?.()?.perf?.drawCalls ?? 0) > 0, {
      timeout: 45_000,
    });

    await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.simulateContextLoss?.());
    await expect(page.getByTestId("walk-context-lost-overlay")).toBeVisible({ timeout: 5_000 });

    await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.simulateContextRestored?.());
    await expect(page.getByTestId("walk-context-lost-overlay")).toBeHidden({ timeout: 5_000 });

    const streaming = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.()?.artwork?.streaming);
    expect(streaming).toBeTruthy();
    expect(streaming.totalArtworks).toBeGreaterThan(0);
  });

  test("Representative themes render artworks cleanly with anisotropic filtering and zero console errors", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "Run multi-theme sweep on desktop once");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const themes = [
      "white-cube",
      "grand-gallery",
      "egyptian-temple",
      "cherry-blossom-garden",
      "japanese-zen",
      "starry-night",
      "moroccan-riad",
      "gothic-cathedral",
    ];

    await page.goto("/#walk?captureTheme=white-cube&photos=6&seed=1205", {
      waitUntil: "domcontentloaded",
    });

    for (const themeId of themes) {
      if (themeId !== "white-cube") {
        await page.evaluate((id) => window.__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(id), themeId);
      }
      await page.waitForFunction(
        (expected) => {
          const d = window.__WALK_DIAGNOSTICS__?.();
          return Boolean(
            d &&
              d.perf.drawCalls > 0 &&
              d.theme?.activeId === expected &&
              d.artwork?.streaming &&
              (d.artwork.streaming.thumbCount + d.artwork.streaming.full1kCount) > 0,
          );
        },
        themeId,
        { timeout: 45_000 },
      );

      const diag = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
      expect(diag?.theme?.activeId).toBe(themeId);
      expect(diag?.artwork?.rendererLimits?.appliedAnisotropy).toBeGreaterThanOrEqual(1);
      expect(diag?.artwork?.streaming?.failedLoads).toBe(0);
    }

    expect(errors).toEqual([]);
  });
});
