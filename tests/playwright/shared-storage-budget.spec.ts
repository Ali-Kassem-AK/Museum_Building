import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";

const SCREENSHOT_DIR = process.env.UPLOAD_SCREENSHOT_DIR
  ? resolve(process.env.UPLOAD_SCREENSHOT_DIR)
  : resolve(process.cwd(), "test-results", "compact-upload");

const MATRIX: Array<{ name: string; width: number; height: number; locale: "en" | "ar" }> = [
  { name: "320px", width: 320, height: 640, locale: "en" },
  { name: "320px", width: 320, height: 640, locale: "ar" },
  { name: "desktop", width: 1440, height: 900, locale: "en" },
  { name: "desktop", width: 1440, height: 900, locale: "ar" },
];

test.describe("Compact Upload Panel (1 file, partial failure + retry, cancel, 320px & Desktop, EN & AR)", () => {
  for (const cfg of MATRIX) {
    test(`verifies compact upload states, collapsed failures, retry, and cancel [${cfg.name}] [${cfg.locale}]`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "chromium-desktop",
        "Self-manages exact 320px and 1440px viewports cleanly",
      );

      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.setViewportSize({ width: cfg.width, height: cfg.height });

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
            sessionId: "sess_compact",
            csrfToken: "csrf_compact",
            isFreshForDelete: true,
            user: { id: "usr_c", name: "Nadia", email: "nadia@example.test", image: null },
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

      let committedCount = 0;
      let failThirdFile = true;
      let holdFirstPutGate: Promise<void> | null = null;
      let releaseFirstPut: (() => void) | null = null;
      let holdCommitGate: Promise<void> | null = null;
      let releaseCommit: (() => void) | null = null;

      await page.route("**/api/museums", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, museumId: "mus_compact_1", title: "Gallery" }),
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
      const seenMediaOrder: string[] = [];
      let uploadSeq = 0;
      let firstPutPaused = false;

      await page.route("**/api/museums/*/media/status", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, museumId: "mus_compact_1", items: readyItems }),
        });
      });

      await page.route("**/api/museums/*/media/upload-url", async (route) => {
        const body = (route.request().postDataJSON() ?? {}) as {
          mediaId: string;
          variant: string;
          sizeBytes: number;
        };
        if (!seenMediaOrder.includes(body.mediaId)) {
          seenMediaOrder.push(body.mediaId);
        }
        const mediaIdx = seenMediaOrder.indexOf(body.mediaId);
        if (failThirdFile && mediaIdx === 2) {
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
        const uploadId = `upl_c_${uploadSeq}`;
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
          if (holdFirstPutGate && !firstPutPaused) {
            firstPutPaused = true;
            await holdFirstPutGate;
          }
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, exifStripped: true }),
          });
          return;
        }
        await route.continue();
      });

      await page.route("**/api/museums/*/media/*/finalize", async (route) => {
        const mediaId = route.request().url().split("/media/")[1]!.split("/finalize")[0]!;
        const body = (route.request().postDataJSON() ?? {}) as { uploadIds?: string[] };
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

      await page.route("**/api/museums/mus_compact_1", async (route) => {
        if (route.request().method() === "PUT") {
          if (holdCommitGate) {
            await holdCommitGate;
          }
          committedCount += 1;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              museumId: "mus_compact_1",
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
          await page.getByTestId("creator-subbar-step-mobile").click();
          await page.getByRole("dialog").getByRole("button", { name: new RegExp(stepLabel) }).click();
        }
      };

      await openStep("upload", "4/7");
      await expect(page.getByTestId("step-upload")).toBeVisible({ timeout: 15_000 });

      // Add 3 real canvas JPEGs
      await page.evaluate(async () => {
        const makeFile = async (name: string, color: string) => {
          const c = document.createElement("canvas");
          c.width = 640;
          c.height = 480;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 640, 480);
          ctx.fillStyle = "#fff";
          ctx.font = "32px Georgia";
          ctx.fillText(name, 32, 240);
          const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92));
          return new File([blob], name, { type: "image/jpeg" });
        };
        const dt = new DataTransfer();
        dt.items.add(await makeFile("paris-morning.jpg", "#2438A6"));
        dt.items.add(await makeFile("kyoto-lanterns.jpg", "#8E2F2F"));
        dt.items.add(await makeFile("cairo-sunset-long-name-check.jpg", "#2F6B4F"));
        const input = document.querySelector('[data-testid="creator-file-input"]') as HTMLInputElement;
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });

      await expect(page.locator('[data-testid^="uploaded-item-"]')).toHaveCount(3, { timeout: 15_000 });

      await openStep("preview", "7/7");
      await expect(page.getByTestId("step-preview")).toBeVisible({ timeout: 15_000 });

      // Hold the first PUT briefly so we can assert & screenshot the live "Uploading your files" compact panel
      holdFirstPutGate = new Promise<void>((r) => {
        releaseFirstPut = r;
      });

      const publishBtn = page.getByTestId("share-publish-btn");
      await publishBtn.click();

      const panel = page.getByTestId("compact-upload-panel");
      await expect(panel).toBeVisible({ timeout: 10_000 });
      await expect(panel).toHaveAttribute("data-phase", "uploading");
      await expect(publishBtn).toBeDisabled();
      await expect(publishBtn).toHaveText(cfg.locale === "ar" ? "جارٍ الحفظ…" : "Saving…");
      await expect(page.getByTestId("upload-panel-title")).toHaveText(
        cfg.locale === "ar" ? "جارٍ رفع ملفاتك" : "Uploading your files",
      );
      // Strictly ONE progress bar and ZERO filenames while uploading
      await expect(panel.locator('[role="progressbar"]')).toHaveCount(1);
      const uploadingText = await panel.innerText();
      expect(uploadingText).not.toContain("paris-morning.jpg");
      expect(uploadingText).not.toContain("kyoto-lanterns.jpg");
      expect(uploadingText).not.toContain("cairo-sunset");

      // No sideways scroll at 320px
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);

      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `compact-uploading-${cfg.name}-${cfg.locale}.png`),
      });

      // Release PUT -> 2 succeed, 1 fails -> partial failure (NOT committed!)
      releaseFirstPut?.();
      await expect(panel).toHaveAttribute("data-phase", "partial_failure", { timeout: 15_000 });
      expect(committedCount).toBe(0);
      await expect(page.getByTestId("upload-panel-title")).toHaveText(
        cfg.locale === "ar" ? "تم رفع 2، وفشل 1" : "2 uploaded, 1 failed",
      );
      await expect(page.getByTestId("upload-not-saved-notice")).toBeVisible();
      // Failed files list is collapsed by default
      expect(await page.getByTestId("failed-files-list").count()).toBe(0);
      const toggleBtn = page.getByTestId("toggle-failed-files-btn");
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "false");

      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `compact-partial-collapsed-${cfg.name}-${cfg.locale}.png`),
      });

      // Expand failed files list -> shows failed file name + exact storage-full message
      await toggleBtn.click();
      await expect(page.getByTestId("failed-files-list")).toBeVisible();
      await expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByTestId("failed-files-list")).toContainText(
        cfg.locale === "ar"
          ? "تعذّر رفع هذا الملف. مساحة التخزين ممتلئة."
          : "This file couldn't be uploaded. Storage is full.",
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      ).toBeLessThanOrEqual(1);

      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `compact-partial-expanded-${cfg.name}-${cfg.locale}.png`),
      });

      // Click "Retry failed" with server now succeeding, and hold commit briefly to verify "Processing your files…"
      failThirdFile = false;
      holdCommitGate = new Promise<void>((r) => {
        releaseCommit = r;
      });
      await page.getByTestId("share-retry-failed-btn").click();
      await expect(panel).toHaveAttribute("data-phase", "processing", { timeout: 15_000 });
      await expect(page.getByTestId("upload-panel-title")).toHaveText(
        cfg.locale === "ar" ? "جارٍ معالجة ملفاتك…" : "Processing your files…",
      );
      // Must NOT show finished yet while processing!
      expect(await page.getByTestId("share-active-panel").count()).toBe(0);

      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `compact-processing-${cfg.name}-${cfg.locale}.png`),
      });

      // Release commit -> "All 3 files uploaded" (AR: "تم رفع 3 ملفات بالكامل") + share panel ready!
      releaseCommit?.();
      await expect(panel).toHaveAttribute("data-phase", "done", { timeout: 15_000 });
      await expect(page.getByTestId("upload-panel-title")).toHaveText(
        cfg.locale === "ar" ? "تم رفع 3 ملفات بالكامل" : "All 3 files uploaded",
      );
      await expect(page.getByTestId("share-active-panel")).toBeVisible({ timeout: 10_000 });
      expect(committedCount).toBe(1);

      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, `compact-done-${cfg.name}-${cfg.locale}.png`),
      });

      expect(errors).toEqual([]);
    });
  }

  for (const locale of ["en", "ar"] as const) {
    test(`verifies 1-file singular copy, leave-page warning, and Cancel upload [${locale}]`, async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== "chromium-desktop",
        "Runs once per locale in chromium-desktop",
      );

      await page.setViewportSize({ width: 320, height: 640 });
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
            sessionId: "sess_one",
            csrfToken: "csrf_one",
            isFreshForDelete: true,
            user: { id: "usr_one", name: "Nadia", email: "nadia@example.test", image: null },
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

      let committedCount = 0;
      let holdPut = true;
      let releasePut: (() => void) | null = null;
      let uploadSeq = 0;

      await page.route("**/api/museums", async (route) => {
        if (route.request().method() === "POST") {
          await route.fulfill({
            status: 201,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, museumId: "mus_one_1", title: "Solo" }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, museums: [] }),
        });
      });

      await page.route("**/api/museums/*/media/status", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, museumId: "mus_one_1", items: [] }),
        });
      });

      await page.route("**/api/museums/*/media/upload-url", async (route) => {
        uploadSeq += 1;
        const uploadId = `upl_one_${uploadSeq}`;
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
          if (holdPut) {
            await new Promise<void>((r) => {
              releasePut = r;
            });
          }
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, exifStripped: true }),
          });
          return;
        }
        if (route.request().method() === "DELETE") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true }),
          });
          return;
        }
        await route.continue();
      });

      await page.route("**/api/museums/*/media/*/finalize", async (route) => {
        const mediaId = route.request().url().split("/media/")[1]!.split("/finalize")[0]!;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, mediaId, variants: [] }),
        });
      });

      await page.route("**/api/museums/mus_one_1", async (route) => {
        if (route.request().method() === "PUT") {
          committedCount += 1;
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, museumId: "mus_one_1", updatedAt: new Date().toISOString() }),
          });
          return;
        }
        await route.continue();
      });

      await page.addInitScript((loc) => {
        window.localStorage.setItem("our-museum:locale", loc);
      }, locale);

      await page.goto("/create", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("creator-wizard")).toBeVisible({ timeout: 20_000 });

      const openStep = async (stepLabel: string) => {
        await page.getByTestId("creator-subbar-step-mobile").click();
        await page.getByRole("dialog").getByRole("button", { name: new RegExp(stepLabel) }).click();
      };

      await openStep("4/7");
      await expect(page.getByTestId("step-upload")).toBeVisible({ timeout: 15_000 });

      await page.evaluate(async () => {
        const c = document.createElement("canvas");
        c.width = 400;
        c.height = 300;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#2438A6";
        ctx.fillRect(0, 0, 400, 300);
        const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.9));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], "solo-photo.jpg", { type: "image/jpeg" }));
        const input = document.querySelector('[data-testid="creator-file-input"]') as HTMLInputElement;
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });

      await expect(page.locator('[data-testid^="uploaded-item-"]')).toHaveCount(1, { timeout: 15_000 });

      await openStep("7/7");
      await expect(page.getByTestId("step-preview")).toBeVisible({ timeout: 15_000 });

      // 1) Start upload -> verify beforeunload listener prevents unload while uploading -> Cancel upload
      await page.getByTestId("share-publish-btn").click();
      const panel = page.getByTestId("compact-upload-panel");
      await expect(panel).toBeVisible({ timeout: 10_000 });
      await expect(panel).toHaveAttribute("data-phase", "uploading");

      const beforeUnloadPrevented = await page.evaluate(() => {
        const ev = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      expect(beforeUnloadPrevented).toBe(true);

      await page.getByTestId("share-cancel-btn").click();
      releasePut?.();
      await expect(page.getByTestId("share-error-banner")).toBeVisible({ timeout: 10_000 });
      expect(committedCount).toBe(0);

      // Verify beforeunload guard is released once upload stops
      const afterCancelPrevented = await page.evaluate(() => {
        const ev = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
      expect(afterCancelPrevented).toBe(false);

      // 2) Now complete 1-file upload -> singular "1 file uploaded" / "تم رفع ملف واحد"
      holdPut = false;
      await page.getByTestId("share-publish-btn").click();
      await expect(panel).toHaveAttribute("data-phase", "done", { timeout: 15_000 });
      await expect(page.getByTestId("upload-panel-title")).toHaveText(
        locale === "ar" ? "تم رفع ملف واحد" : "1 file uploaded",
      );
      expect(committedCount).toBe(1);
      expect(errors).toEqual([]);
    });
  }
});
