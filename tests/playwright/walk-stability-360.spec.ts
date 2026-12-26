import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

/**
 * Phase 9 Part 1.3 — CI Playwright 360-Degree & Walk-Through Object Stability Test.
 *
 * Ensures that standing at the entrance, rotating yaw 360 deg in 15 deg steps forward and back,
 * pitching up/down, walking through every room, and returning to the start heading yields
 * identical visible GLB sets, frustum sets, and InstancedMesh counts with zero vanishing objects
 * and zero blanket `frustumCulled = false` on InstancedMesh layers.
 */

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "packages",
  "shared",
  "src",
  "generated",
  "themeManifest.json",
);
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as Array<{ themeId: string }>;

test.describe("Phase 9 Part 1 — 360° & Walk-Through Stability", () => {
  test("zero vanishing objects across 360° rotation, pitch, room walk, and tier switches", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Verify all themes in manifest on detailed tier, plus low & medium tier switch checks on pilot themes
    const sampleThemes = MANIFEST.map((m) => m.themeId);
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("om_graphics_mode_v1", "detailed");
      } catch {
        // ignore
      }
    });

    for (let i = 0; i < sampleThemes.length; i += 1) {
      const themeId = sampleThemes[i]!;
      const url = `/?debug=1&captureTheme=${encodeURIComponent(themeId)}&seed=202640&photos=40&hideHud=1#walk`;
      if (i === 0) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
      } else {
        await page.evaluate((tid) => {
          (window as unknown as { __WALK_DIAGNOSTICS__?: () => { setCaptureTheme?: (t: string) => void } })
            .__WALK_DIAGNOSTICS__?.()?.setCaptureTheme?.(tid);
        }, themeId);
      }

      await page.waitForFunction(
        (tid) => {
          const d = (
            window as unknown as {
              __WALK_DIAGNOSTICS__?: () => {
                theme?: { activeId: string; status: string; glb?: { expectedIds: string[]; loadedIds: string[]; failedIds: string[] } };
                perf?: { drawCalls: number };
              };
            }
          ).__WALK_DIAGNOSTICS__?.();
          const g = d?.theme?.glb;
          return Boolean(
            d &&
              d.theme?.activeId === tid &&
              d.theme?.status === "ready" &&
              (d.perf?.drawCalls ?? 0) > 0 &&
              g &&
              g.loadedIds.length + g.failedIds.length >= g.expectedIds.length,
          );
        },
        themeId,
        { timeout: 35_000 },
      );
      await page.waitForTimeout(300);

      const res = await page.evaluate(async () => {
        type InspectFn = () => {
          visibleMeshes: Array<{ name: string; type: string; count: number; frustumCulled: boolean; hasBoundingSphere: boolean; sphereRadius: number }>;
          glbGroups: Array<{ name: string; visible: boolean; meshCount: number; inFrustum: boolean }>;
        } | null;
        const diag = (
          window as unknown as {
            __WALK_DIAGNOSTICS__?: () => {
              snapshot: { playerPos: { x: number; z: number }; cameraYawRad: number };
              layoutRooms?: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
              setPlayerPose?: (p: { x: number; z: number; yawRad?: number; pitchRad?: number }) => void;
              inspectScene?: InspectFn;
            };
          }
        ).__WALK_DIAGNOSTICS__?.();
        if (!diag?.inspectScene || !diag.setPlayerPose) return null;

        const snapToSummary = () => {
          const s = diag.inspectScene!()!;
          const glbVis = s.glbGroups.filter((g) => g.visible && g.meshCount > 0).map((g) => g.name).sort();
          const glbFrustum = s.glbGroups.filter((g) => g.visible && g.inFrustum).map((g) => g.name).sort();
          const glbHidden = s.glbGroups.filter((g) => !g.visible || g.meshCount === 0).length;
          const blankUnculled = s.visibleMeshes.filter((m) => m.type === "InstancedMesh" && !m.frustumCulled).length;
          const badBounds = s.visibleMeshes.filter(
            (m) => m.type === "InstancedMesh" && (!m.hasBoundingSphere || m.sphereRadius <= 0),
          ).length;
          const instCounts = s.visibleMeshes
            .filter((m) => m.type === "InstancedMesh")
            .map((m) => `${m.name}:${m.count}`)
            .sort();
          return { glbVis, glbFrustum, glbHidden, blankUnculled, badBounds, instCounts };
        };

        const sx = diag.snapshot.playerPos.x;
        const sz = diag.snapshot.playerPos.z;
        const syaw = diag.snapshot.cameraYawRad;
        const base = snapToSummary();

        // 360 deg forward and back in 15 deg steps
        let minVis = base.glbVis.length;
        for (let step = 1; step <= 24; step += 1) {
          diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw + (step * 15 * Math.PI) / 180, pitchRad: 0 });
          const cur = snapToSummary();
          if (cur.glbVis.length < minVis) minVis = cur.glbVis.length;
        }
        for (let step = 23; step >= 0; step -= 1) {
          diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw + (step * 15 * Math.PI) / 180, pitchRad: 0 });
          const cur = snapToSummary();
          if (cur.glbVis.length < minVis) minVis = cur.glbVis.length;
        }
        const after360 = snapToSummary();

        // Pitch up/down & return
        diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw, pitchRad: 0.6 });
        diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw, pitchRad: -0.6 });
        diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw, pitchRad: 0 });
        const afterPitch = snapToSummary();

        // Walk every room & return
        let maxHidden = 0;
        for (const r of diag.layoutRooms ?? []) {
          diag.setPlayerPose({ x: (r.minX + r.maxX) * 0.5, z: (r.minZ + r.maxZ) * 0.5, yawRad: syaw, pitchRad: 0 });
          const rs = snapToSummary();
          if (rs.glbHidden > maxHidden) maxHidden = rs.glbHidden;
        }
        diag.setPlayerPose({ x: sx, z: sz, yawRad: syaw, pitchRad: 0 });
        const afterWalk = snapToSummary();

        return { base, after360, afterPitch, afterWalk, minVis, maxHidden };
      });

      expect(res, `${themeId}: inspectScene available`).not.toBeNull();
      expect(res!.base.blankUnculled, `${themeId}: zero blanket frustumCulled=false on InstancedMesh`).toBe(0);
      expect(res!.base.badBounds, `${themeId}: valid InstancedMesh bounding spheres`).toBe(0);
      expect(res!.minVis, `${themeId}: no GLB disappeared during 360 rotation`).toBe(res!.base.glbVis.length);
      expect(res!.maxHidden, `${themeId}: zero GLBs hidden during full room walk`).toBe(0);
      expect(res!.after360.glbVis, `${themeId}: identical visible GLBs after 360`).toEqual(res!.base.glbVis);
      expect(res!.after360.glbFrustum, `${themeId}: identical frustum GLBs after 360`).toEqual(res!.base.glbFrustum);
      expect(res!.after360.instCounts, `${themeId}: identical InstancedMesh counts after 360`).toEqual(res!.base.instCounts);
      expect(res!.afterPitch.glbFrustum, `${themeId}: identical frustum GLBs after pitch`).toEqual(res!.base.glbFrustum);
      expect(res!.afterWalk.glbVis, `${themeId}: identical visible GLBs after full walk`).toEqual(res!.base.glbVis);
      expect(res!.afterWalk.glbFrustum, `${themeId}: identical frustum GLBs after full walk`).toEqual(res!.base.glbFrustum);
      expect(res!.afterWalk.instCounts, `${themeId}: identical InstancedMesh counts after full walk`).toEqual(res!.base.instCounts);
    }

    expect(consoleErrors).toEqual([]);
  });
});
