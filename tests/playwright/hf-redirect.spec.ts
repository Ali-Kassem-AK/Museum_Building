import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const REDIRECT_DIR = path.join(ROOT, "deploy", "hf-space-redirect");
const NEW_URL = "https://our-museum-api.our-museum-realtime-edge.workers.dev/";

let server: http.Server | null = null;
let baseUrl = "";

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const clean = (req.url || "/").split("?")[0]!;
    const target = clean === "/robots.txt" ? "robots.txt" : "index.html";
    const file = path.join(REDIRECT_DIR, target);
    const ct = target.endsWith(".txt") ? "text/plain; charset=utf-8" : "text/html; charset=utf-8";
    res.writeHead(200, { "Content-Type": ct });
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((resolve) => {
    server!.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind redirect test server");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
});

test.describe("Old Hugging Face Space Redirect Page (deploy/hf-space-redirect)", () => {
  test("auto-redirects ordinary visits to the new workers.dev address without forwarding old fragments", async ({
    page,
  }) => {
    let redirectedTo: string | null = null;
    await page.route(`${NEW_URL}**`, (route) => {
      redirectedTo = route.request().url();
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><title>New Site</title><h1>New Site</h1>",
      });
    });

    await page.goto(`${baseUrl}/#create`);
    await expect(page.locator("h1")).toHaveText("New Site");
    expect(redirectedTo).toBe(NEW_URL);
  });

  test("does NOT auto-redirect retired #visit links, scrubs the token from the URL, supports EN/AR and passes WCAG 2.2 AA at 320px and 1440px", async ({
    browser,
  }) => {
    for (const scheme of ["light", "dark"] as const) {
      for (const vp of [
        { width: 320, height: 568 },
        { width: 1440, height: 900 },
      ]) {
        const ctx = await browser.newContext({ colorScheme: scheme, viewport: vp, hasTouch: vp.width < 640 });
        const page = await ctx.newPage();

        await page.goto(`${baseUrl}/#visit/retired_old_token_1234567890abcdef`);
        await expect(page.locator("h1")).toHaveText("This link is no longer active");
        await expect(page.locator("#page-body")).toContainText("older links have been retired");
        await expect(page.locator("#cta-link")).toHaveAttribute("href", NEW_URL);
        await expect(page.locator("#cta-link")).toHaveAttribute("target", "_top");

        // Old token MUST be scrubbed from URL bar
        expect(page.url()).not.toContain("retired_old_token");
        expect(page.url()).not.toContain("#visit");

        // No sideways scroll
        const sw = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(sw).toBeLessThanOrEqual(vp.width);

        // WCAG 2.2 AA in English
        const axeEn = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(axeEn.violations).toEqual([]);

        // Switch to Arabic RTL and re-verify
        await page.locator("#lang-btn").click();
        await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
        await expect(page.locator("h1")).toHaveText("لم يعد هذا الرابط نشطًا");
        const swAr = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(swAr).toBeLessThanOrEqual(vp.width);

        const axeAr = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(axeAr.violations).toEqual([]);

        await ctx.close();
      }
    }
  });
});
