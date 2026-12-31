import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { generateLayout } from "../../packages/layout/dist/index.js";
import { MuseumSchema, type Museum } from "../../packages/shared/dist/index.js";

/**
 * Regression guard for 3D Theme GLB & Public Asset loading under nested routes.
 *
 * Explicitly fails if:
 * - Any `.glb` request resolves under `/museums/themes/...` or `/create/themes/...`
 * - Any `.glb` response is non-200, `text/html` (SPA fallback), or missing `glTF` magic bytes
 * - Any expected 3D object (`window.__WALK_DIAGNOSTICS__().theme.glb.expectedIds`) fails to load
 * - Any theme preview image on `/create/:id` resolves under `/create/themes/...`
 *
 * Covers Owner (`/museums/:id`), Invited Viewer (`/museums/:id`), and Share-Link Visitor
 * (`/visit#:token`) on both desktop (`1440×900`) and phone (`390×844`) viewports.
 */

function buildValidMuseumDoc(museumId: string, themeId: string): Museum {
  const packPath = resolve(
    process.cwd(),
    "apps",
    "web",
    "src",
    "themes",
    "packs",
    themeId,
    "theme.json",
  );
  const pack = JSON.parse(readFileSync(packPath, "utf8")) as {
    version?: string;
    layoutPreferences?: Record<string, unknown>;
  };
  const layout = generateLayout(
    { photoCount: 4, videosEnabled: false, videoCount: 0, textWallCount: 0, themeId },
    pack.layoutPreferences as never,
    101,
  );
  const now = new Date().toISOString();
  return MuseumSchema.parse({
    schemaVersion: "1.0.0",
    id: museumId,
    meta: {
      title: { en: `3D Test (${themeId})` },
      occasion: "custom",
      language: "en",
      createdAt: now,
      updatedAt: now,
      revision: 1,
    },
    theme: { themeId, version: pack.version ?? "1.0.0" },
    layout,
    artworks: [],
    wallTexts: [],
  });
}

interface GlbAuditRecord {
  url: string;
  pathname: string;
  status: number;
  contentType: string;
  magic: string;
}

function attachStrictGlbObserver(page: Page) {
  const glbRecords: GlbAuditRecord[] = [];
  const badAssetPaths: string[] = [];
  const cspViolations: string[] = [];
  const pageErrors: string[] = [];

  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    const text = msg.text();
    if (/Content Security Policy|Refused to/i.test(text)) {
      cspViolations.push(text);
    }
  });

  page.on("response", async (res) => {
    const url = res.url();
    const u = new URL(url);
    if (
      /\/(museums|create|invite)\/(.*\/)?(themes|avatars|characters)\//.test(u.pathname)
    ) {
      badAssetPaths.push(`${u.pathname} (${res.status()} ${res.headers()["content-type"] ?? ""})`);
    }
    if (!u.pathname.endsWith(".glb")) return;
    let magic = "";
    try {
      const buf = await res.body();
      magic = buf.subarray(0, 4).toString("ascii");
    } catch {
      magic = "UNREADABLE";
    }
    glbRecords.push({
      url,
      pathname: u.pathname,
      status: res.status(),
      contentType: res.headers()["content-type"] ?? "",
      magic,
    });
  });

  return { glbRecords, badAssetPaths, cspViolations, pageErrors };
}

async function assertAllExpected3DModelsLoaded(
  page: Page,
  themeId: string,
  audit: ReturnType<typeof attachStrictGlbObserver>,
) {
  // Wait for WalkDemo diagnostics + all expected GLB objects to finish loading
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const w = window as unknown as {
            __WALK_DIAGNOSTICS__?: () => {
              theme?: {
                activeId?: string;
                glb?: {
                  expectedIds: string[];
                  loadedIds: string[];
                  failedIds: string[];
                  activeLod0Count: number;
                  activeLod1Count: number;
                  inFlightCount: number;
                  queuedCount: number;
                };
              } | null;
            };
          };
          const d = w.__WALK_DIAGNOSTICS__?.();
          const glb = d?.theme?.glb;
          if (!d?.theme || !glb) return { ready: false, reason: "no_diag" };
          const allLoaded =
            glb.expectedIds.length > 0 &&
            glb.expectedIds.every((id) => glb.loadedIds.includes(id));
          return {
            ready:
              allLoaded &&
              glb.failedIds.length === 0 &&
              glb.activeLod0Count + glb.activeLod1Count >= glb.expectedIds.length,
            activeId: d.theme.activeId,
            expectedCount: glb.expectedIds.length,
            loadedCount: glb.loadedIds.length,
            activeCount: glb.activeLod0Count + glb.activeLod1Count,
            failedIds: glb.failedIds,
            missingIds: glb.expectedIds.filter((id) => !glb.loadedIds.includes(id)),
          };
        }),
      { timeout: 45_000, intervals: [250, 500, 1000] },
    )
    .toMatchObject({
      ready: true,
      activeId: themeId,
      failedIds: [],
      missingIds: [],
    });

  // Network-level assertions: zero nested /museums/themes/ requests, zero HTML responses, valid glTF binary
  expect(audit.badAssetPaths, "Nested relative asset URLs detected").toEqual([]);
  expect(audit.cspViolations, "CSP violations detected").toEqual([]);
  expect(audit.pageErrors, "Uncaught page errors detected").toEqual([]);
  expect(audit.glbRecords.length, "Expected real GLB network responses").toBeGreaterThan(0);

  for (const rec of audit.glbRecords) {
    expect(rec.pathname.startsWith("/themes/"), `Bad GLB path: ${rec.pathname}`).toBe(true);
    expect(rec.status, `Non-200 GLB status for ${rec.pathname}`).toBe(200);
    expect(
      rec.contentType.toLowerCase().includes("text/html"),
      `HTML returned instead of GLB for ${rec.pathname}`,
    ).toBe(false);
    expect(rec.magic, `Non-glTF binary payload for ${rec.pathname}`).toBe("glTF");
  }
}

async function stubSessionAndHealth(page: Page, authenticated: boolean) {
  await page.route("**/health", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, service: "museum-api-edge", version: "0.8.0", phase: 12 }),
    });
  });

  await page.route("**/api/session", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        authenticated
          ? {
              ok: true,
              authenticated: true,
              sessionExpired: false,
              sessionId: "sess_3d_test",
              csrfToken: "csrf_3d_test",
              isFreshForDelete: true,
              user: { id: "usr_3d", name: "Nadia", email: "nadia@example.test", image: null },
              providers: { google: true, github: false, canDisconnect: false },
              authProvidersEnabled: { google: true, github: true },
            }
          : {
              ok: true,
              authenticated: false,
              sessionExpired: false,
              csrfToken: null,
              isFreshForDelete: false,
              user: null,
              providers: null,
              authProvidersEnabled: { google: true, github: true },
            },
      ),
    });
  });

  // Keep realtime/voice mocks silent so tests isolate 3D asset loading cleanly
  await page.route("**/api/museums/*/realtime/ticket", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false }) });
  });
  await page.route("**/api/share/realtime-ticket", async (route) => {
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false }) });
  });
}

test.describe("3D Theme Object Loading Regression (Owner, Invited Viewer, Share-Link Visitor — Desktop & Phone)", () => {
  const OWNER_THEMES = ["ottoman-turkish-palace", "egyptian-temple", "japanese-zen"] as const;

  for (const themeId of OWNER_THEMES) {
    test(`Owner on /museums/:id loads every expected 3D GLB model [${themeId}] [desktop]`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewports");
      await page.setViewportSize({ width: 1440, height: 900 });
      const museumId = `mus_owner_${themeId.replace(/[^a-z]/g, "")}`;
      const doc = buildValidMuseumDoc(museumId, themeId);

      await stubSessionAndHealth(page, true);
      await page.route(`**/api/museums/${museumId}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            role: "owner",
            title: doc.meta.title.en,
            museum: doc,
            revision: 1,
            updatedAt: doc.meta.updatedAt,
            mediaUrls: {},
          }),
        });
      });

      const audit = attachStrictGlbObserver(page);
      await page.goto(`/museums/${museumId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId("viewer-share-btn")).toBeVisible();
      await assertAllExpected3DModelsLoaded(page, themeId, audit);
    });
  }

  for (const vp of [
    { label: "desktop", width: 1440, height: 900 },
    { label: "phone", width: 390, height: 844 },
  ] as const) {
    test(`Owner on /museums/:id loads all expected 3D models [${vp.label}]`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewports");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const museumId = `mus_owner_${vp.label}`;
      const doc = buildValidMuseumDoc(museumId, "ottoman-turkish-palace");

      await stubSessionAndHealth(page, true);
      await page.route(`**/api/museums/${museumId}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            role: "owner",
            title: doc.meta.title.en,
            museum: doc,
            revision: 1,
            updatedAt: doc.meta.updatedAt,
            mediaUrls: {},
          }),
        });
      });

      const audit = attachStrictGlbObserver(page);
      await page.goto(`/museums/${museumId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 20_000 });
      await assertAllExpected3DModelsLoaded(page, "ottoman-turkish-palace", audit);
    });

    test(`Invited viewer on /museums/:id loads all expected 3D models [${vp.label}]`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewports");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const museumId = `mus_viewer_${vp.label}`;
      const doc = buildValidMuseumDoc(museumId, "egyptian-temple");

      await stubSessionAndHealth(page, true);
      await page.route(`**/api/museums/${museumId}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            role: "viewer",
            title: doc.meta.title.en,
            museum: doc,
            revision: 1,
            updatedAt: doc.meta.updatedAt,
            mediaUrls: {},
          }),
        });
      });

      const audit = attachStrictGlbObserver(page);
      await page.goto(`/museums/${museumId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 20_000 });
      expect(await page.getByTestId("viewer-share-btn").count()).toBe(0);
      await assertAllExpected3DModelsLoaded(page, "egyptian-temple", audit);
    });

    test(`Share-link visitor on /visit#token loads all expected 3D models [${vp.label}]`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewports");
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const museumId = `mus_share_${vp.label}`;
      const doc = buildValidMuseumDoc(museumId, "japanese-zen");

      await stubSessionAndHealth(page, false);
      await page.route("**/api/share/open", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            museum: doc,
            mediaUrls: {},
            expiresAt: null,
          }),
        });
      });

      const audit = attachStrictGlbObserver(page);
      await page.goto("/visit#test_share_token_3d_verify_0123456789abcdef", {
        waitUntil: "domcontentloaded",
      });
      await page.getByRole("button", { name: "Enter the museum" }).click();
      await page.getByRole("button", { name: "Enter the museum" }).click();
      await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 20_000 });
      expect(await page.getByTestId("viewer-share-btn").count()).toBe(0);
      await assertAllExpected3DModelsLoaded(page, "japanese-zen", audit);
    });
  }

  test("Creator edit route /museums/:id/edit loads theme previews from root /themes/ (not /museums/:id/themes/)", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewport");
    await page.setViewportSize({ width: 1440, height: 900 });
    const museumId = "mus_edit_preview_check";
    const doc = buildValidMuseumDoc(museumId, "ottoman-turkish-palace");

    await stubSessionAndHealth(page, true);
    await page.route(`**/api/museums/${museumId}`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          role: "owner",
          title: doc.meta.title.en,
          museum: doc,
          revision: 1,
          updatedAt: doc.meta.updatedAt,
          mediaUrls: {},
        }),
      });
    });

    const audit = attachStrictGlbObserver(page);
    await page.goto(`/museums/${museumId}/edit`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("creator-wizard")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("wizard-step-tab-theme").click();
    await expect(page.getByTestId("theme-picker-grid")).toBeVisible({ timeout: 15_000 });

    // Confirm theme preview image actually loads with real pixels from /themes/
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const img = document.querySelector(
            '[data-testid="theme-card-ottoman-turkish-palace"] img',
          ) as HTMLImageElement | null;
          return img ? { src: img.getAttribute("src"), complete: img.complete, nw: img.naturalWidth } : null;
        }),
      )
      .toMatchObject({
        src: "/themes/ottoman-turkish-palace/preview.webp",
        complete: true,
      });

    const nw = await page.evaluate(() => {
      const img = document.querySelector(
        '[data-testid="theme-card-ottoman-turkish-palace"] img',
      ) as HTMLImageElement | null;
      return img?.naturalWidth ?? 0;
    });
    expect(nw).toBeGreaterThan(0);
    expect(audit.badAssetPaths).toEqual([]);
    expect(audit.pageErrors).toEqual([]);
  });
});
