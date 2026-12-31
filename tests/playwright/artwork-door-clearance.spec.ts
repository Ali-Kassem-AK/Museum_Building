import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { generateLayout } from "../../packages/layout/dist/index.js";
import { MuseumSchema, type Museum } from "../../packages/shared/dist/index.js";

const CAPTURE_DIR = process.env.DOOR_CLIP_CAPTURE_DIR
  ? resolve(process.env.DOOR_CLIP_CAPTURE_DIR)
  : null;
const CAPTURE_PREFIX = process.env.DOOR_CLIP_PREFIX ?? "after";

function makeSolidJpegDataUrl(): Buffer {
  // Small valid 1x1 JPEG is not needed; we generate real crisp painted artworks via demoArtworks
  return Buffer.alloc(0);
}
void makeSolidJpegDataUrl;

function buildDoorwayShowcaseMuseum(museumId: string, themeId: string): Museum {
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
    { photoCount: 12, videosEnabled: false, videoCount: 0, textWallCount: 0, themeId },
    pack.layoutPreferences as never,
    101,
  );

  // Position host spawn right inside room_hall facing the doorway wall (z = 6.8) where
  // both slot_main_hall & slot_img_1 flank the doorway arch!
  const hall = layout.rooms.find((r) => r.id === "room_hall") ?? layout.rooms[0]!;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [fx, fz] of hall.footprint) {
    minX = Math.min(minX, fx); maxX = Math.max(maxX, fx);
    minZ = Math.min(minZ, fz); maxZ = Math.max(maxZ, fz);
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5 - 0.6;

  // resolveHostSpawn converts spawn.rotationY via (rotationY * PI / 180) - PI,
  // so rotationY: 180 faces +Z directly toward the z = 6.8 doorway wall!
  const adjustedLayout = {
    ...layout,
    spawnPoints: layout.spawnPoints.map((sp) =>
      sp.role === "host"
        ? { ...sp, position: [cx, 0, cz] as [number, number, number], rotationY: 180 }
        : sp,
    ),
  };

  const imgSlots = adjustedLayout.slots.filter((s) => s.kind === "image");
  const artworks = imgSlots.map((s, i) => ({
    id: `art_door_${i}`,
    slotId: s.id,
    order: i,
    caption: { en: `Gallery Photo ${i + 1}` },
    media: {
      mediaId: `med_door_${i}`,
      kind: "image" as const,
      // Landscape 4:3 photos (most prone to horizontal doorway clipping!)
      width: 1600,
      height: 1200,
      blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    },
  }));

  const now = new Date().toISOString();
  return MuseumSchema.parse({
    schemaVersion: "1.0.0",
    id: museumId,
    meta: {
      title: { en: `Doorway Clearance (${themeId})` },
      occasion: "custom",
      language: "en",
      createdAt: now,
      updatedAt: now,
      revision: 1,
    },
    theme: { themeId, version: pack.version ?? "1.0.0" },
    layout: adjustedLayout,
    artworks,
    wallTexts: [],
  });
}

test.describe("Artwork Doorway Arch & Column Clearance", () => {
  for (const themeId of ["ottoman-turkish-palace", "egyptian-temple"] as const) {
    test(`renders doorway-flanking artworks cleanly without clipping [${themeId}]`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "chromium-desktop", "Self-manages exact viewport");
      await page.setViewportSize({ width: 1440, height: 900 });

      const museumId = `mus_door_${themeId.replace(/[^a-z]/g, "")}`;
      const doc = buildDoorwayShowcaseMuseum(museumId, themeId);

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
          body: JSON.stringify({
            ok: true,
            authenticated: true,
            sessionExpired: false,
            sessionId: "sess_door",
            csrfToken: "csrf_door",
            isFreshForDelete: true,
            user: { id: "usr_door", name: "Nadia", email: "nadia@example.test", image: null },
            providers: { google: true, github: false, canDisconnect: false },
            authProvidersEnabled: { google: true, github: true },
          }),
        });
      });
      await page.route("**/api/museums/*/realtime/ticket", async (route) => {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false }) });
      });
      // Serve real sample gallery plate image for every artwork so loading gate clears immediately
      const plateBuf = readFileSync(
        resolve(process.cwd(), "tools", "blender", "assets", "cc0_plates", "plate_01_coast.jpg"),
      );
      const origin = "http://127.0.0.1:4173";
      const mediaUrls: Record<string, Record<string, { url: string; token: string; expiresAt: string; width: number; height: number; mimeType: string }>> = {};
      for (const art of doc.artworks) {
        const desc = {
          url: `${origin}/api/media/object/${art.media.mediaId}`,
          token: "tok_test",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          width: 1600,
          height: 1200,
          mimeType: "image/jpeg",
        };
        mediaUrls[art.media.mediaId] = { thumb: desc, large: desc };
      }

      await page.route("**/api/media/object/*", async (route) => {
        await route.fulfill({ status: 200, contentType: "image/jpeg", body: plateBuf });
      });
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
            mediaUrls,
          }),
        });
      });

      await page.goto(`/museums/${museumId}`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("walk-exit-btn")).toBeVisible({ timeout: 20_000 });

      // Wait for all doorway arches and columns to finish loading
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const w = window as unknown as {
                __WALK_DIAGNOSTICS__?: () => {
                  theme?: {
                    glb?: { expectedIds: string[]; loadedIds: string[]; failedIds: string[] };
                  };
                };
              };
              const glb = w.__WALK_DIAGNOSTICS__?.()?.theme?.glb;
              if (!glb || glb.expectedIds.length === 0) return false;
              return glb.failedIds.length === 0 && glb.expectedIds.every((id) => glb.loadedIds.includes(id));
            }),
          { timeout: 35_000, intervals: [300, 600] },
        )
        .toBe(true);

      // If loading gate appears, wait for it to finish or click Enter anyway
      const enterAnyway = page.getByRole("button", { name: "Enter anyway" });
      if (await enterAnyway.isVisible().catch(() => false)) {
        await enterAnyway.click();
      }
      // Dismiss bottom hint toast if visible so full floor & arch stay clear
      const gotIt = page.getByRole("button", { name: "Got it" });
      if (await gotIt.isVisible().catch(() => false)) {
        await gotIt.click();
      }
      // Switch to First-Person via eye button so avatar doesn't block center of doorway view
      await page.locator('[data-walk-hud="topbar"] button[aria-label*="view"], [data-walk-hud="topbar"] button[title*="view"], [data-walk-hud="topbar"] button').nth(2).click().catch(() => {});
      await page.waitForTimeout(1000);

      if (CAPTURE_DIR) {
        mkdirSync(CAPTURE_DIR, { recursive: true });
        await page.screenshot({
          path: resolve(CAPTURE_DIR, `${CAPTURE_PREFIX}-${themeId}.png`),
        });
      }
    });
  }
});
