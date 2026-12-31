import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { generateLayout } from "../../packages/layout/dist/index.js";
import { MuseumSchema, type Museum } from "../../packages/shared/dist/index.js";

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
      title: { en: "Our Museum" },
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

async function mockAuthenticatedApi(page: Page, museum: Museum) {
  const now = new Date().toISOString();
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path === "/api/session") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          authenticated: true,
          sessionExpired: false,
          sessionId: "sess_resilience_1",
          csrfToken: "csrf_resilience_1",
          isFreshForDelete: true,
          freshUntil: now,
          user: {
            id: "user_owner_1",
            name: "Owner User",
            email: "owner@example.com",
            image: null,
          },
          providers: { google: true, github: false, canDisconnect: false },
          authProvidersEnabled: { google: true, github: true },
        }),
      });
      return;
    }

    if (path === "/api/museums") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          museums: [
            {
              id: museum.id,
              title: "Our Museum",
              coverUrl: null,
              updatedAt: now,
              createdAt: now,
            },
          ],
        }),
      });
      return;
    }

    if (path === `/api/museums/${museum.id}`) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          role: "owner",
          title: "Our Museum",
          museum,
          revision: 1,
          updatedAt: now,
          mediaUrls: {},
        }),
      });
      return;
    }

    if (path === "/api/shared") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, museums: [] }),
      });
      return;
    }

    if (path === "/api/account/sessions") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          sessions: [
            {
              id: "sess_resilience_1",
              browser: "Chrome",
              os: "Windows",
              lastActiveAt: now,
              isCurrent: true,
            },
          ],
        }),
      });
      return;
    }

    if (path === "/api/invitations/inspect") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          museumTitle: "Our Museum",
          ownerName: "Owner User",
        }),
      });
      return;
    }

    if (path === "/api/visit/open") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          museum,
          mediaUrls: {},
          shareMeta: { museumId: museum.id, expiresAt: null },
        }),
      });
      return;
    }

    if (path.endsWith("/realtime/ticket") || path.endsWith("/voice/ticket")) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, code: "DISABLED" }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });
}

test.describe("Post-deploy chunk recovery, ErrorBoundary, and full-site route health", () => {
  test("recovers automatically via guarded single reload when MuseumViewerPage chunk returns stale SPA HTML", async ({
    page,
  }) => {
    const museum = buildValidMuseumDoc("mus_chunk_recover", "ottoman-turkish-palace");
    await mockAuthenticatedApi(page, museum);

    // Simulate a post-deploy stale chunk: the FIRST fetch of MuseumViewerPage-*.js returns
    // 200 text/html (Cloudflare SPA fallback); after the auto-reload it serves the real JS chunk.
    let staleInterceptCount = 0;
    await page.route("**/assets/MuseumViewerPage-*.js", async (route) => {
      staleInterceptCount += 1;
      if (staleInterceptCount === 1) {
        await route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body>SPA fallback HTML</body></html>",
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/museums");
    await expect(page.getByTestId(`museum-card-${museum.id}`)).toBeVisible();

    // Click museum card -> triggers stale chunk -> automatic single reload -> renders 3D viewer!
    await page.getByTestId(`museum-card-${museum.id}`).locator("a").first().click();

    await expect(page).toHaveURL(`/museums/${museum.id}`);
    await expect(page.locator("canvas")).toBeVisible({ timeout: 25_000 });
    expect(staleInterceptCount).toBe(2);
  });

  test("shows styled ServerErrorPage instead of blank screen when chunk fails persistently", async ({
    page,
  }) => {
    const museum = buildValidMuseumDoc("mus_chunk_persist_fail", "ottoman-turkish-palace");
    await mockAuthenticatedApi(page, museum);

    let interceptCount = 0;
    await page.route("**/assets/MuseumViewerPage-*.js", async (route) => {
      interceptCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><html><body>Persistent SPA fallback HTML</body></html>",
      });
    });

    await page.goto("/museums");
    await expect(page.getByTestId(`museum-card-${museum.id}`)).toBeVisible();
    await page.getByTestId(`museum-card-${museum.id}`).locator("a").first().click();

    // Reload happens ONCE (guard blocks second reload), then ErrorBoundary shows styled error UI
    await expect(page.getByTestId("app-error-boundary")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
    await expect(page.getByTestId("app-error-boundary-retry-btn")).toBeVisible();
    expect(interceptCount).toBe(2);
  });

  test("every signed-in and public route renders cleanly with zero page errors", async ({
    page,
  }) => {
    const museum = buildValidMuseumDoc("mus_all_routes_1", "ottoman-turkish-palace");
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Signed-out public routes
    await page.route("**/api/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          authenticated: false,
          sessionExpired: false,
          user: null,
          authProvidersEnabled: { google: true, github: true },
        }),
      });
    });

    await page.goto("/");
    await expect(page.locator("main h1")).toBeVisible();

    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();

    await page.goto("/definitely-not-a-real-route");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

    // 2. Signed-in routes
    await page.unroute("**/api/session");
    await mockAuthenticatedApi(page, museum);

    await page.goto("/museums");
    await expect(page.getByTestId("museums-dashboard-page")).toBeVisible();

    await page.goto("/shared");
    await expect(page.getByTestId("shared-with-me-page")).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible();

    await page.goto("/create");
    await expect(page.locator("main h1")).toBeVisible();

    await page.goto(`/museums/${museum.id}/edit`);
    await expect(page.locator("main h1")).toBeVisible();

    await page.goto("/invite#1234567890abcdef1234567890abcdef");
    await expect(page.getByRole("button", { name: "Accept invitation" })).toBeVisible();

    await page.goto(`/museums/${museum.id}`);
    await expect(page.locator("canvas")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByRole("button", { name: /Back to my museums/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Share$/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
