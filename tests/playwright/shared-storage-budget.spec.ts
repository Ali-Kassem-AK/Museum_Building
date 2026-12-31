import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";

const SCREENSHOT_DIR = process.env.UPLOAD_SCREENSHOT_DIR
  ? resolve(process.env.UPLOAD_SCREENSHOT_DIR)
  : resolve(process.cwd(), "test-results", "upload-states");

const FORBIDDEN_STORAGE_TEXTS = [
  "0 B used",
  "94.73 GB",
  "available",
  "Project budget",
  "safe free limit",
  "shared target",
  "hf-bucket",
  "private bucket",
  "Private museum storage",
  "تخزين المتحف الخاص",
  "سعة المشروع",
  "الحد المجاني الآمن",
];

const MATRIX: Array<{ name: string; width: number; height: number; locale: "en" | "ar" }> = [
  { name: "320px", width: 320, height: 640, locale: "en" },
  { name: "320px", width: 320, height: 640, locale: "ar" },
  { name: "desktop", width: 1440, height: 900, locale: "en" },
  { name: "desktop", width: 1440, height: 900, locale: "ar" },
];

test.describe("Hidden Storage Capacity & Per-File Upload States (320px & Desktop, EN & AR)", () => {
  for (const cfg of MATRIX) {
    test(`hides storage capacity and verifies real upload states [${cfg.name}] [${cfg.locale}]`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "chromium-desktop",
        "Self-manages exact 320px and 1440px viewports cleanly",
      );

      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.setViewportSize({ width: cfg.width, height: cfg.height });

      const storageApiCalls: string[] = [];
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));

      await page.route("**/api/session", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            authenticated: true,
            sessionExpired: false,
            sessionId: "sess_pw_upload",
            csrfToken: "csrf_pw_upload",
            isFreshForDelete: true,
            user: { id: "usr_pw", name: "Nadia", email: "nadia@example.test", image: null },
            providers: { google: true, github: false, canDisconnect: false },
            authProvidersEnabled: { google: true, github: true },
          }),
        });
      });

      await page.route("**/health", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, service: "museum-api-edge", version: "0.8.0", phase: 12 }),
        });
      });

      await page.route("**/api/storage/summary*", async (route) => {
        storageApiCalls.push(route.request().url());
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, code: "NOT_FOUND" }),
        });
      });

      await page.route("**/api/museums/*/storage*", async (route) => {
        storageApiCalls.push(route.request().url());
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, code: "NOT_FOUND" }),
        });
      });

      let committedMuseum = false;
      let failSecondItemWithFull = true;
      let firstPhotoFinalizeCalls = 0;

      await page.route("**/api/museums", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, museumId: "mus_pw_upload_1", title: "Evening Walk" }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, museums: [] }),
        });
      });

      const readyItems: Array<{
        uploadId: string;
        mediaId: string;
        variant: string;
        status: string;
        sizeBytes: number;
        chunkIndex: number;
        totalChunks: number;
        totalSizeBytes: number;
        sha256: null;
      }> = [];
      const uploadMeta = new Map<string, { mediaId: string; variant: string; sizeBytes: number }>();
      let uploadSeq = 0;
      let firstMediaId = "";
      let secondMediaId = "";

      await page.route("**/api/museums/*/media/status", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, museumId: "mus_pw_upload_1", items: readyItems }),
        });
      });

      await page.route("**/api/museums/*/media/upload-url", async (route) => {
        const body = (route.request().postDataJSON() ?? {}) as {
          mediaId: string;
          variant: string;
          sizeBytes: number;
        };
        if (!firstMediaId) firstMediaId = body.mediaId;
        else if (!secondMediaId && body.mediaId !== firstMediaId) secondMediaId = body.mediaId;

        if (body.mediaId === secondMediaId && failSecondItemWithFull) {
          await route.fulfill({
            status: 413,
            contentType: "application/json",
            body: JSON.stringify({
              ok: false,
              code: "PROJECT_STORAGE_EXHAUSTED",
              message: "This file couldn't be uploaded. Storage is full.",
            }),
          });
          return;
        }
        uploadSeq += 1;
        const uploadId = `upl_pw_${uploadSeq}`;
        uploadMeta.set(uploadId, {
          mediaId: body.mediaId,
          variant: body.variant,
          sizeBytes: body.sizeBytes,
        });
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            uploadId,
            objectKey: `obj_${uploadId}`,
            uploadUrl: `${new URL(route.request().url()).origin}/api/media/upload/${uploadId}`,
            uploadToken: `tok_${uploadId}`,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            maxBytes: 20_000_000,
            chunkIndex: 0,
            totalChunks: 1,
          }),
        });
      });

      await page.route("**/api/media/upload/*", async (route) => {
        if (route.request().method() === "PUT") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, exifStripped: true }),
          });
          return;
        }
        await route.continue();
      });

      let releaseFinalize!: () => void;
      const finalizeGate = new Promise<void>((r) => {
        releaseFinalize = r;
      });

      await page.route("**/api/museums/*/media/*/finalize", async (route) => {
        const mediaId = route.request().url().split("/media/")[1]!.split("/finalize")[0]!;
        const body = (route.request().postDataJSON() ?? {}) as { uploadIds?: string[] };
        if (mediaId === firstMediaId && firstPhotoFinalizeCalls === 0) {
          firstPhotoFinalizeCalls += 1;
          await finalizeGate;
        }
        for (const uid of body.uploadIds ?? []) {
          const meta = uploadMeta.get(uid);
          if (meta) {
            readyItems.push({
              uploadId: uid,
              mediaId: meta.mediaId,
              variant: meta.variant,
              status: "ready",
              sizeBytes: meta.sizeBytes,
              chunkIndex: 0,
              totalChunks: 1,
              totalSizeBytes: meta.sizeBytes,
              sha256: null,
            });
          }
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, mediaId, variants: [] }),
        });
      });

      await page.route("**/api/museums/mus_pw_upload_1", async (route) => {
        if (route.request().method() === "PUT") {
          committedMuseum = true;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              museumId: "mus_pw_upload_1",
              updatedAt: new Date().toISOString(),
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.addInitScript((loc) => {
        window.localStorage.setItem("our-museum:locale", loc);
      }, cfg.locale);

      await page.goto("/create", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("creator-wizard")).toBeVisible({ timeout: 20_000 });

      const openStep = async (stepKey: string, stepLabel: string) => {
        const tab = page.getByTestId(`wizard-step-tab-${stepKey}`);
        if (await tab.isVisible()) {
          await tab.click();
        } else {
          const mobileBtn = page.getByTestId("creator-subbar-step-mobile");
          await expect(mobileBtn).toBeVisible();
          await mobileBtn.click();
          await page.getByRole("dialog").getByRole("button", { name: new RegExp(stepLabel) }).click();
        }
      };

      await openStep("upload", "4/7");
      await expect(page.getByTestId("step-upload")).toBeVisible({ timeout: 15_000 });

      await page.evaluate(async () => {
        const makeFile = async (name: string, color: string) => {
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 480;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 640, 480);
          ctx.fillStyle = "#ffffff";
          ctx.font = "36px Georgia";
          ctx.fillText(name, 40, 240);
          const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.92));
          return new File([blob], name, { type: "image/jpeg" });
        };
        const f1 = await makeFile("paris-morning-walk.jpg", "#2438A6");
        const f2 = await makeFile("kyoto-lantern-street-extremely-long-filename-check.jpg", "#8E2F2F");
        const dt = new DataTransfer();
        dt.items.add(f1);
        dt.items.add(f2);
        const input = document.querySelector('[data-testid="creator-file-input"]') as HTMLInputElement;
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });

      await expect(page.getByTestId("uploaded-media-grid")).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('[data-testid^="uploaded-item-"]')).toHaveCount(2, { timeout: 15_000 });

      await openStep("preview", "7/7");
      await expect(page.getByTestId("step-preview")).toBeVisible({ timeout: 15_000 });

      // 1. Idle state: ZERO storage panel, ZERO upload list, ZERO capacity copy, ZERO storage API requests
      expect(await page.getByTestId("private-storage-panel").count()).toBe(0);
      expect(await page.getByTestId("publish-upload-list").count()).toBe(0);
      const idleBody = (await page.locator("body").innerText()).toLowerCase();
      for (const bad of FORBIDDEN_STORAGE_TEXTS) {
        expect(idleBody, `${cfg.name} ${cfg.locale} idle must not contain "${bad}"`).not.toContain(
          bad.toLowerCase(),
        );
      }
      expect(storageApiCalls).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);

      // 2. Active upload: capture `processing` + `uploading` states with MB transferred & percentage
      await page.getByTestId("share-publish-btn").click();
      const listBox = page.getByTestId("publish-upload-list");
      await expect(listBox).toBeVisible({ timeout: 10_000 });
      await expect(
        page.locator('[data-testid^="upload-item-"][data-status="processing"]').first(),
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        page.locator('[data-testid^="upload-item-"][data-status="uploading"]').first(),
      ).toBeVisible({ timeout: 10_000 });
      await expect(page.locator('[data-testid^="upload-item-bytes-"]').first()).toContainText("MB");
      await expect(page.locator('[data-testid^="upload-item-pct-"]').first()).toContainText("100%");

      await listBox.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `upload-active-${cfg.name}-${cfg.locale}.png`),
        fullPage: false,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);

      // 3. Release finalize -> item 1 = `done`, item 2 = `failed` (exact Storage is full message + Retry)
      releaseFinalize();
      await expect(
        page.locator('[data-testid^="upload-item-"][data-status="done"]').first(),
      ).toBeVisible({ timeout: 10_000 });
      await expect(
        page.locator('[data-testid^="upload-item-"][data-status="failed"]').first(),
      ).toBeVisible({ timeout: 10_000 });

      const expectedFullMsg =
        cfg.locale === "ar"
          ? "تعذّر رفع هذا الملف. مساحة التخزين ممتلئة."
          : "This file couldn't be uploaded. Storage is full.";
      await expect(page.locator('[data-testid^="upload-item-error-"]').first()).toHaveText(
        expectedFullMsg,
      );

      const retryBtn = page.locator('[data-testid^="retry-upload-item-"]').first();
      await expect(retryBtn).toBeVisible();
      const retryBox = await retryBtn.boundingBox();
      expect(retryBox).not.toBeNull();
      if (cfg.width <= 360) {
        expect(retryBox!.height).toBeGreaterThanOrEqual(44);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);

      await listBox.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `upload-done-failed-${cfg.name}-${cfg.locale}.png`),
        fullPage: false,
      });

      const failBody = (await page.locator("body").innerText()).toLowerCase();
      for (const bad of FORBIDDEN_STORAGE_TEXTS) {
        expect(failBody, `${cfg.name} ${cfg.locale} failed must not contain "${bad}"`).not.toContain(
          bad.toLowerCase(),
        );
      }

      // 4. Retry succeeds cleanly and clears upload list when finished
      failSecondItemWithFull = false;
      await retryBtn.click();
      await expect(page.getByTestId("share-active-panel")).toBeVisible({ timeout: 15_000 });
      expect(await page.getByTestId("publish-upload-list").count()).toBe(0);
      expect(committedMuseum).toBe(true);
      expect(storageApiCalls).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});
