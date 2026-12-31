import { test, expect } from "@playwright/test";

test.describe("Phase 12 — Shared Storage Budget UI (HF 100 GB & Exhaustion Flow)", () => {
  test("displays live authoritative backend storage balance without 500 MB / 950 MB copy and handles shared budget exhaustion (EN & AR)", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-phone-primary" &&
        testInfo.project.name !== "chromium-desktop",
      "Run shared storage UI E2E on primary phone and desktop viewports",
    );

    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    const summaryPayload = {
      ok: true,
      storage: {
        backend: "hf-bucket",
        requestedTargetBytes: 100_000_000_000,
        accountFreeAllowanceBytes: 100_000_000_000,
        otherAccountUsageBytes: 265_671_163,
        safetyHeadroomBytes: 5_000_000_000,
        safeAvailableFreeBytes: 94_734_328_837,
        effectiveBudgetBytes: 94_734_328_837,
        clampedByFreeTier: true,
        clampedReason: "HF 100 GB free allowance minus other account usage and 5 GB headroom.",
        projectStoredBytes: 2_400_000_000,
        projectPendingBytes: 0,
        projectPendingDeletionBytes: 0,
        projectUsedBytes: 2_400_000_000,
        projectRemainingBytes: 92_334_328_837,
        museumCount: 3,
      },
    };

    const exhaustedPayload = {
      ok: false,
      code: "PROJECT_STORAGE_EXHAUSTED",
      message: "Shared project storage budget is full.",
      storage: {
        ...summaryPayload.storage,
        projectStoredBytes: 94_733_828_837,
        projectUsedBytes: 94_733_828_837,
        projectRemainingBytes: 500_000,
      },
    };

    await page.route("**/health", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, service: "museum-api-edge", phase: 12 }),
      });
    });

    await page.route("**/api/storage/summary", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(summaryPayload),
      });
    });

    await page.route("**/api/museums", async (route) => {
      if (route.request().method() === "POST") {
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            museumId: "mus_pw_budget",
            ownerToken: "om_own_pw_budget_secret_1234567890",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/museums/*/storage", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          storage: {
            ...summaryPayload.storage,
            museumUsedBytes: 620_000_000,
            otherMuseumsUsedBytes: 1_780_000_000,
          },
        }),
      });
    });

    await page.route("**/api/museums/*/media/upload-url", async (route) => {
      await route.fulfill({
        status: 413,
        contentType: "application/json",
        body: JSON.stringify(exhaustedPayload),
      });
    });

    // Navigate directly to Creator Wizard and jump to Share step
    await page.goto("/#create", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("creator-wizard")).toBeVisible({ timeout: 20_000 });

    // Open Step 7 (Share) — desktop stepper tab or mobile steps sheet
    const shareTab = page.getByTestId("wizard-step-tab-preview");
    if (await shareTab.isVisible()) {
      await shareTab.click();
    } else {
      // Mobile collapsed stepper: open sheet and tap step 07 (Share)
      const mobileStepperBtn = page.locator("button.om-stepper-mobile-trigger").first();
      await expect(mobileStepperBtn).toBeVisible();
      await mobileStepperBtn.click();
      await page.getByRole("dialog").getByRole("button", { name: /07/ }).click();
    }

    await expect(page.getByTestId("step-preview")).toBeVisible({ timeout: 15_000 });
    const panel = page.getByTestId("private-storage-panel");
    await expect(panel).toBeVisible({ timeout: 15_000 });

    // Assert exact live backend numbers (2.4 GB used, 92.33 GB available, 94.73 GB safe budget of 100 GB) and ZERO 500 MB / 950 MB copy
    await expect(page.getByTestId("storage-used-value")).toContainText("2.4 GB used");
    await expect(page.getByTestId("storage-available-value")).toContainText("92.33 GB available");
    await expect(page.getByTestId("storage-budget-value")).toContainText("94.73 GB");
    expect((await panel.textContent()) ?? "").not.toContain("500 MB");
    expect((await panel.textContent()) ?? "").not.toContain("950 MB");

    // Simulate backend budget exhaustion on refresh -> panel renders clear full alert with zero 500 MB copy
    await page.unroute("**/api/storage/summary");
    await page.route("**/api/storage/summary", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          storage: {
            ...summaryPayload.storage,
            projectStoredBytes: 94_734_328_837,
            projectUsedBytes: 94_734_328_837,
            projectRemainingBytes: 0,
          },
        }),
      });
    });
    await page.getByTestId("storage-refresh-btn").click();
    await expect(page.getByTestId("storage-exhausted-alert")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("storage-exhausted-alert")).toContainText("94.73 GB");
    await expect(page.getByTestId("storage-exhausted-alert")).toContainText("Nothing is deleted automatically.");
    expect((await panel.textContent()) ?? "").not.toContain("500 MB");

    // Verify Arabic RTL rendering of live storage panel (zero 500 MB copy)
    const arToggle = page.getByTestId("lang-btn-ar").first();
    if (await arToggle.isVisible()) {
      await arToggle.click();
      await expect(panel).toContainText("تخزين المتحف الخاص");
      await expect(page.getByTestId("storage-used-value")).toContainText("94.73 GB");
      await expect(page.getByTestId("storage-exhausted-alert")).toContainText("لا يُحذف أي شيء تلقائيًا");
      expect((await panel.textContent()) ?? "").not.toContain("500 MB");
    }

    expect(errors).toEqual([]);
  });
});
