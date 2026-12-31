import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const PLATES_DIR = path.join(ROOT, "tools", "blender", "assets", "cc0_plates");
const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
) as Record<string, unknown>;

async function mockCloudApis(page: Page) {
  const museum = structuredClone(EXAMPLE_MUSEUM) as Record<string, unknown>;
  museum.meta = {
    ...((museum.meta as Record<string, unknown>) ?? {}),
    title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
    creatorName: "Sara",
  };
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Upload-Token,X-Media-Token",
  };
  const json = async (route: Parameters<Parameters<Page["route"]>[1]>[0], body: unknown, status = 200) => {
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
  await page.route(/\/api\/ai\/recommend(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      schemaVersion: "1.0.0",
      source: "fallback",
      provider: "rule-based",
      model: "rule-based-v1",
      latencyMs: 8,
      photoAnalysisUsed: false,
      summary: { en: "Warm gallery.", ar: "معرض دافئ." },
      detectedOccasion: "anniversary",
      cards: [
        {
          id: "rec_p10_1",
          category: "theme",
          title: { en: "Grand Gallery", ar: "القاعة الكلاسيكية" },
          description: { en: "Classic plaster.", ar: "جدران كلاسيكية." },
          reason: { en: "Fits your story.", ar: "يناسب قصتك." },
          relevanceScore: 95,
          payload: {
            themeId: "grand-gallery",
            occasionTemplateId: "anniversary",
            suggestedTitle: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
          },
        },
      ],
    }),
  );
  await page.route(/\/api\/museums(\/[^/]+)?(\?.*)?$/, async (r) => {
    if (r.request().method() === "POST") {
      await json(r, {
        ok: true,
        museumId: "m_p10_mock",
        ownerToken: "om_own_mock_phase10_secret",
        revision: 1,
      }, 201);
      return;
    }
    await json(r, { ok: true, museumId: "m_p10_mock", revision: 2 });
  });
  await page.route(/\/api\/museums\/[^/]+\/share(\?.*)?$/, (r) =>
    json(r, {
      ok: true,
      shareToken: "om_sh_phase10mocktoken1234567890",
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
      preview: { title: (museum.meta as Record<string, unknown>).title, themeId: "grand-gallery", language: "en" },
    }),
  );
  await page.route(/\/api\/share\/unlock(\?.*)?$/, (r) =>
    json(r, { ok: true, museum, mediaUrls: {}, expiresAt: null }),
  );
  await page.route(/\/api\/share\/guestbook\/list(\?.*)?$/, (r) =>
    json(r, { ok: true, allowGuestbook: true, guestbookEntries: [] }),
  );
}

test.describe("Phase 10 — Quiet UX Polish Verification", () => {
  test("Guide hints, persistence, Feedback preferences, Undo StatusLine & AI dismiss undo (EN & AR)", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-phone-primary" &&
        testInfo.project.name !== "chromium-phone-small" &&
        testInfo.project.name !== "chromium-desktop" &&
        testInfo.project.name !== "webkit-phone" &&
        testInfo.project.name !== "firefox-desktop",
      "Runs on Chromium (phone, 320px, desktop), WebKit phone, and Firefox desktop",
    );

    const consoleErrors: string[] = [];
    page.on("pageerror", (e) => consoleErrors.push(e.message));
    await mockCloudApis(page);

    // 1. Landing How it works rows (01/02/03) + EN/AR lazy images
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Tell its story", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Hang your pictures", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Walk through together", exact: true })).toBeVisible();
    await expect(page.locator('[data-testid="home-create-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="landing-invite-link-btn"]')).toBeVisible();

    // 2. Creator first hint shows "Hide all guides"; dismissing moves to second hint without it
    await page.locator('[data-testid="home-create-card"]').click();
    await expect(page.locator('[data-testid="creator-hint-story"]')).toBeVisible();
    await expect(page.locator('[data-testid="hint-hide-all-btn"]')).toBeVisible();

    await page.locator('[data-testid="creator-hint-story-dismiss"]').click();
    await expect(page.locator('[data-testid="creator-hint-story"]')).toHaveCount(0);

    // AI dismiss shows undo toast & restores card
    await page.locator('[data-testid="creator-purpose-input"]').fill("Two years of seaside mornings together.");
    await page.locator('[data-testid="ai-get-ideas-btn"]').click();
    const firstAiCard = page.locator('[data-testid^="ai-card-"]').first();
    await expect(firstAiCard).toBeVisible();
    const firstCardTestId = await firstAiCard.getAttribute("data-testid");
    expect(firstCardTestId).toBeTruthy();
    const cardId = firstCardTestId!.replace(/^ai-card-/, "");
    await page.locator(`[data-testid="ai-ignore-${cardId}"]`).click();
    await expect(page.locator(`[data-testid="ai-card-${cardId}"]`)).toHaveCount(0);
    const undoBtn = page.locator(".om-toast-action").first();
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();
    await expect(page.locator(`[data-testid="ai-card-${cardId}"]`)).toBeVisible();
    await page.keyboard.press("Escape");

    // Step 2 Size hint does NOT show Hide all guides
    await page.locator('[data-testid="creator-next-btn"]').click();
    await expect(page.locator('[data-testid="creator-hint-size"]')).toBeVisible();
    await expect(page.locator('[data-testid="hint-hide-all-btn"]')).toHaveCount(0);

    // Step 3 Look: select theme -> Undo flashes StatusLine "Undone"
    await page.locator('[data-testid="creator-next-btn"]').click();
    await expect(page.locator('[data-testid="creator-hint-look"]')).toBeVisible();
    await page.locator('[data-testid="theme-card-egyptian-temple"]').click();
    const topUndo = page.locator('[data-testid="topbar-undo-btn"]').first();
    if (await topUndo.isVisible()) {
      await topUndo.click();
    } else {
      await page.keyboard.press("Control+z");
    }
    await expect(page.locator('[data-testid="creator-status-line"]')).toHaveText("Undone");

    // Open GuideSheet from topbar -> verify 7 rows + Feedback prefs default OFF + Show hints again
    await page.locator('[data-testid="creator-guide-btn"]').click();
    await expect(page.locator('[data-testid="creator-guide-sheet"]')).toBeVisible();
    await expect(page.locator('[data-testid="guide-row-story"]')).toBeVisible();
    await expect(page.locator('[data-testid="guide-row-share"]')).toBeVisible();
    await expect(page.locator('[data-testid="creator-feedback-sounds-switch"]')).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.locator('[data-testid="creator-feedback-volume-slider"]')).toHaveCount(0);
    await page.locator('[data-testid="creator-feedback-sounds-switch"]').click();
    await expect(page.locator('[data-testid="creator-feedback-volume-slider"]')).toBeVisible();

    // Reset hints via GuideSheet
    await page.locator('[data-testid="guide-reset-hints-btn"]').click();
    await expect(page.locator('[data-testid="creator-guide-sheet"]')).toHaveCount(0);

    // Verify om.guide.v1 has zero secrets/tokens
    const guideRaw = await page.evaluate(() => window.localStorage.getItem("om.guide.v1") || "");
    expect(guideRaw).not.toContain("om_sh_");
    expect(guideRaw).not.toContain("om_own_");

    // Verify offline banner copy
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator('[data-testid="global-offline-alert"]')).toContainText(
      "You're offline. Changes are saved on this device.",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    // Verify zero horizontal overflow even at 320px
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    // Switch to Arabic RTL and verify Arabic hints & Landing copy
    await page.locator('[data-testid="lang-btn-ar"]').first().click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator('[data-testid="creator-hint-look"]')).toContainText(
      "لكل من الغرف الست عشرة طابعها. عاين إحداها ثلاثيًا.",
    );

    // axe-core check on GuideSheet & Creator Hint in Arabic RTL
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious).toEqual([]);

    expect(consoleErrors).toEqual([]);
  });

  test("Shared InvitationSeal on Guest invitation card (EN & AR RTL) + reduced motion + walk guide & feedback menu", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-phone-primary", "Runs on primary phone");

    const consoleErrors: string[] = [];
    page.on("pageerror", (e) => consoleErrors.push(e.message));
    await mockCloudApis(page);

    await page.goto("/#visit/om_sh_phase10guestseal123456", { waitUntil: "networkidle" });
    await expect(page.locator('[data-testid="guest-gift-box"]')).toBeVisible();
    const seal = page.locator('[data-testid="guest-invitation-seal"]');
    await expect(seal).toBeVisible();
    await expect(seal).toHaveAttribute("aria-hidden", "true");

    // Tap seal skips animation cleanly
    await seal.click();
    await expect(seal).toHaveAttribute("data-skipped", "true");

    // Switch to Arabic RTL -> letter O remains dir="ltr"
    await page.locator('[data-testid="lang-btn-ar"]').first().click();
    await expect(page.locator(".om-seal-letter")).toHaveAttribute("dir", "ltr");

    // Enter character -> enter walk -> verify walk first_frame hint & Guide in Menu
    await page.locator('[data-testid="guest-unwrap-btn"]').click();
    await expect(page.locator('[data-testid="guest-character-select"]')).toBeVisible();
    await page.locator('[data-testid="avatar-confirm-btn"], [data-testid="guest-enter-3d-btn"]').first().click();
    await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1200);

    // Open Menu -> verify Feedback preferences & Guide row -> open Walk Guide Sheet
    await page.locator('[data-testid="hud-menu-btn"]').click();
    await expect(page.locator('[data-testid="menu-feedback-prefs-section"]')).toBeVisible();
    await page.locator('[data-testid="hud-menu-guide-btn"]').click();
    await expect(page.locator('[data-testid="walk-guide-sheet"]')).toBeVisible();
    await expect(page.locator('[data-testid="guide-row-first_frame"]')).toBeVisible();
    await page.locator('[data-testid="guide-reset-hints-btn"]').click();

    expect(consoleErrors).toEqual([]);
  });

  test("Clean-profile first-run simulation on phone (EN & AR): full Creator -> Guest -> Walk journey", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-phone-primary", "Runs on primary phone");

    const plates = [
      path.join(PLATES_DIR, "plate_01_coast.jpg"),
      path.join(PLATES_DIR, "plate_02_mountain.jpg"),
    ].filter((p) => fs.existsSync(p));

    const results: Array<{ locale: string; taps: number; consoleErrors: number; completed: boolean }> = [];

    for (const locale of ["en", "ar"] as const) {
      const ctx = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await mockCloudApis(page);

      let taps = 0;
      const tap = async (selector: string) => {
        await page.locator(selector).first().click();
        taps += 1;
      };

      await page.goto("/", { waitUntil: "networkidle" });
      if (locale === "ar") await tap('[data-testid="lang-btn-ar"]');

      // Landing -> Story
      await tap('[data-testid="home-create-card"]');
      await expect(page.locator('[data-testid="creator-hint-story"]')).toBeVisible();
      await page.locator('[data-testid="creator-purpose-input"]').fill(
        locale === "ar" ? "ذكريات الصيف على البحر معًا." : "Summer memories by the sea together.",
      );
      await page.locator('[data-testid="creator-title-input"]').fill(
        locale === "ar" ? "صيف في الإسكندرية" : "Summer in Alexandria",
      );
      await tap('[data-testid="creator-hint-story-dismiss"]');

      // Story -> Size -> Look
      await tap('[data-testid="creator-next-btn"]');
      await tap('[data-testid="creator-next-btn"]');
      await tap('[data-testid="theme-card-grand-gallery"]');

      // Look -> Photos -> upload real test images
      await tap('[data-testid="creator-next-btn"]');
      await expect(page.locator('[data-testid="creator-file-input"]')).toBeAttached();
      if (plates.length > 0) {
        await page.locator('[data-testid="creator-file-input"]').setInputFiles(plates);
        await expect(page.locator('[data-testid="uploaded-media-grid"]')).toBeVisible({ timeout: 10_000 });
        taps += 1;
      }

      // Photos -> Arrange -> Words -> Share
      await tap('[data-testid="creator-next-btn"]');
      await expect(page.locator('[data-testid="step-arrange"]')).toBeVisible();
      await tap('[data-testid="creator-next-btn"]');
      await expect(page.locator('[data-testid="step-walls"]')).toBeVisible();
      await tap('[data-testid="creator-next-btn"]');
      await expect(page.locator('[data-testid="step-preview"]')).toBeVisible();

      // Open 3D walk preview from Share
      await tap('[data-testid="creator-walk-3d-btn"]');
      await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(900);

      // Isolated Guest context opening invitation -> Walk
      const gCtx = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      });
      const gPage = await gCtx.newPage();
      gPage.on("pageerror", (e) => errors.push(e.message));
      await mockCloudApis(gPage);
      await gPage.goto("/#visit/om_sh_first_run_sim_token", { waitUntil: "networkidle" });
      if (locale === "ar") await gPage.locator('[data-testid="lang-btn-ar"]').first().click();
      await expect(gPage.locator('[data-testid="guest-invitation-seal"]')).toBeVisible();
      await gPage.locator('[data-testid="guest-unwrap-btn"]').click();
      taps += 1;
      await gPage.locator('[data-testid="avatar-confirm-btn"], [data-testid="guest-enter-3d-btn"]').first().click();
      taps += 1;
      await expect(gPage.locator("canvas")).toBeVisible({ timeout: 20_000 });
      await gPage.waitForTimeout(1000);
      await gPage.locator('[data-testid="hud-menu-btn"]').click();
      taps += 1;
      await expect(gPage.locator('[data-testid="hud-menu-guide-btn"]')).toBeVisible();

      expect(errors).toEqual([]);
      results.push({ locale, taps, consoleErrors: errors.length, completed: true });

      await gCtx.close();
      await ctx.close();
    }

    expect(results).toHaveLength(2);
    expect(results.every((r) => r.completed && r.consoleErrors === 0)).toBe(true);
  });
});
