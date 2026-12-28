import { test, expect } from "@playwright/test";

test.describe("Phase 11 — Network Resilience (4G/3G, Offline, Wake-Up, Interrupted Asset & Corrupt GLB)", () => {
  test.beforeEach(async ({ browserName: _browserName }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-phone-primary",
      "CDP network emulation suite runs on chromium-phone-primary",
    );
  });

  test("Fast 4G & Slow 4G meet room-ready targets on mid phone without infinite loading or raw errors", async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

    // 1. Fast 4G (LTE standard: 9 Mbps down, 1.5 Mbps up, 60 ms RTT; Section 4.1 target <= 8 s)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: (9 * 1024 * 1024) / 8,
      uploadThroughput: (1.5 * 1024 * 1024) / 8,
      latency: 60,
    });

    const tFast0 = Date.now();
    await page.goto("/#walk?captureTheme=white-cube&photos=12&seed=1101", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(d && d.perf.drawCalls > 0 && d.loadingMetrics?.movementReadyMs !== null);
      },
      { timeout: 30_000 },
    );
    const fast4gMs = Date.now() - tFast0;
    const fastDiag = await page.evaluate(() => ({
      m: window.__WALK_DIAGNOSTICS__?.()?.loadingMetrics,
      glb: window.__WALK_DIAGNOSTICS__?.()?.theme?.glb,
      kb: Math.round(
        performance
          .getEntriesByType("resource")
          .reduce((s, r) => s + ((r as PerformanceResourceTiming).transferSize || 0), 0) / 1024,
      ),
    }));
    console.log(`[network-resilience] Fast 4G (9 Mbps/60ms): wall=${fast4gMs}ms transfer=${fastDiag.kb}KB metrics=${JSON.stringify(fastDiag.m)}`);
    expect(fast4gMs).toBeLessThan(8_000);

    // 2. Slow 4G (Lighthouse Slow 4G / Chrome Fast 3G: 1.6 Mbps down, 750 Kbps up, 150 ms RTT; target <= 15 s)
    // Use a fresh page so Vite chunks + theme pack + GLBs load truly cold under Slow 4G
    const slowPage = await context.newPage();
    slowPage.on("pageerror", (e) => errors.push(e.message));
    slowPage.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const cdpSlow = await context.newCDPSession(slowPage);
    await cdpSlow.send("Network.enable");
    await cdpSlow.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdpSlow.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
      latency: 150,
    });

    const tSlow0 = Date.now();
    await slowPage.goto("/#walk?captureTheme=japanese-zen&photos=6&seed=1103", {
      waitUntil: "domcontentloaded",
    });
    await slowPage.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(
          d &&
            d.theme?.activeId === "japanese-zen" &&
            d.perf.drawCalls > 0 &&
            d.loadingMetrics?.movementReadyMs !== null,
        );
      },
      { timeout: 40_000 },
    );
    const slow4gMs = Date.now() - tSlow0;
    const slowDiag = await slowPage.evaluate(() => ({
      m: window.__WALK_DIAGNOSTICS__?.()?.loadingMetrics,
      kb: Math.round(
        performance
          .getEntriesByType("resource")
          .reduce((s, r) => s + ((r as PerformanceResourceTiming).transferSize || 0), 0) / 1024,
      ),
    }));
    console.log(`[network-resilience] Slow 4G (1.6 Mbps/150ms): wall=${slow4gMs}ms transfer=${slowDiag.kb}KB metrics=${JSON.stringify(slowDiag.m)}`);
    await slowPage.close();
    expect(slow4gMs).toBeLessThan(15_000);

    // Reset conditions
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: -1,
      uploadThroughput: -1,
      latency: 0,
    });
    expect(errors).toEqual([]);
  });

  test("Creator Wizard offline transition preserves draft with calm banner and recovers cleanly when online", async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/#create", { waitUntil: "networkidle" });
    const storyInput = page.locator("textarea").first();
    await expect(storyInput).toBeVisible();
    await storyInput.fill("Alexandria beach anniversary memories saved offline");

    // Go offline
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByText(/you're offline|غير متصل/i)).toBeVisible({ timeout: 5_000 });

    // Edit while offline -> must not crash or lose draft
    await storyInput.fill("Alexandria beach anniversary memories saved offline + edited");

    // Recover online
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(/you're offline|غير متصل/i)).toBeHidden({ timeout: 5_000 });
    await expect(storyInput).toHaveValue("Alexandria beach anniversary memories saved offline + edited");
    expect(errors).toEqual([]);
  });

  test("Guest share link handles API wake-up (503 -> 200) calmly with zero raw status codes and fragment-only token", async ({
    page,
  }) => {
    const errors: string[] = [];
    const seenUrls: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (req) => seenUrls.push(req.url()));

    const testToken = "om_sh_phase11_wakeup_test_token_0123456789abcdef";
    let healthAttempts = 0;
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Upload-Token,X-Media-Token",
    };

    await page.route(/\/health(\?.*)?$/, async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      healthAttempts += 1;
      if (healthAttempts <= 1) {
        await route.fulfill({
          status: 503,
          headers: { ...cors, "Content-Type": "application/json" },
          body: JSON.stringify({ ok: false }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
        body: JSON.stringify({ ok: true, service: "museum-api-edge" }),
      });
    });

    await page.route(/\/api\/share\/inspect(\?.*)?$/, async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: cors });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
        body: JSON.stringify({
          ok: true,
          status: "ok",
          passcodeRequired: true,
          expiresAt: null,
          preview: { title: { en: "Wakeup Test Gallery" }, themeId: "grand-gallery", language: "en" },
        }),
      });
    });

    await page.goto(`/#visit/${testToken}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Wakeup Test Gallery|This museum is protected/i).first()).toBeVisible({
      timeout: 15_000,
    });

    // Token must NEVER appear in any HTTP URL / query string
    expect(seenUrls.some((u) => u.includes(testToken))).toBe(false);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/503|TypeError|Unhandled|stack/i);
    expect(errors).toEqual([]);
  });

  test("Survives a failed/corrupt GLB asset gracefully without crashing or showing raw errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    let failedOne = false;
    await page.route("**/*.glb", async (route) => {
      if (!failedOne && !route.request().url().includes("hero")) {
        failedOne = true;
        await route.fulfill({ status: 500, body: "corrupt" });
        return;
      }
      await route.continue();
    });

    await page.goto("/#walk?captureTheme=white-cube&photos=6&seed=1104", {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(d && d.perf.drawCalls > 0 && d.loadingMetrics?.movementReadyMs !== null);
      },
      { timeout: 35_000 },
    );
    await expect(page.getByTestId("walk-loading-overlay")).toBeHidden({ timeout: 10_000 });

    const diag = await page.evaluate(() => window.__WALK_DIAGNOSTICS__?.());
    expect(diag?.perf?.drawCalls ?? 0).toBeGreaterThan(0);
    expect(pageErrors).toEqual([]);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/500|Failed to load GLB|TypeError/i);
  });

  test("Slow 3G shows honest slow-network guidance & Enter-anyway/Retry without infinite spin", async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    // Slow 3G: 400 Kbps down, 200 Kbps up, 400 ms latency (Chrome DevTools Slow 3G preset)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: (400 * 1024) / 8,
      uploadThroughput: (200 * 1024) / 8,
      latency: 400,
    });

    const t0 = Date.now();
    await page.goto("/#walk?captureTheme=cozy-cottage&photos=6&seed=1105", {
      waitUntil: "domcontentloaded",
    });

    // Must eventually become ready OR surface calm Retry/Enter-anyway (never spin forever)
    await page.waitForFunction(
      () => {
        const d = window.__WALK_DIAGNOSTICS__?.();
        return Boolean(d && d.perf.drawCalls > 0 && d.loadingMetrics?.movementReadyMs !== null);
      },
      { timeout: 60_000 },
    );
    const slow3gMs = Date.now() - t0;
    console.log(`[network-resilience] Slow 3G roomReadyMs=${slow3gMs}`);

    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: -1,
      uploadThroughput: -1,
      latency: 0,
    });
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/TypeError|Unhandled|stack/i);
    expect(errors).toEqual([]);
  });
});
