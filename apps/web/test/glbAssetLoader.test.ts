import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ThemePackSchema } from "@our-museum/shared";
import {
  __seedGlbCacheForTest,
  acquireThemeGlbAsset,
  disposeThemeGlbCache,
  getGlbRefCount,
  getThemeGlbDiagnostics,
  makeGlbCacheKey,
  normalizeGlbUrl,
  registerThemeGlbExpected,
  selectGlbLod,
  selectGlbLodWithHysteresis,
} from "../src/themes/runtime/glbAssetLoader.js";

describe("Phase 9 T-ENG-002 — Meshopt GLB progressive LOD loader & additive schema", () => {
  it("selects LOD1 on low tier and switches at 4.0 m on medium/high tiers", () => {
    expect(selectGlbLod(1.2, "low")).toBe("lod1");
    expect(selectGlbLod(3.9, "medium")).toBe("lod0");
    expect(selectGlbLod(4.0, "medium")).toBe("lod1");
    expect(selectGlbLod(2.5, "high")).toBe("lod0");
    expect(selectGlbLod(8.2, "high")).toBe("lod1");
  });

  it("normalizes GLB paths to root-absolute URLs safe under nested routes like /museums/:id", async () => {
    expect(normalizeGlbUrl("/themes/egyptian-temple/models/egy_cat_lod0.glb")).toBe(
      "/themes/egyptian-temple/models/egy_cat_lod0.glb",
    );
    expect(normalizeGlbUrl("themes/egyptian-temple/models/egy_cat_lod1.glb")).toBe(
      "/themes/egyptian-temple/models/egy_cat_lod1.glb",
    );
    expect(normalizeGlbUrl("./themes/egyptian-temple/models/egy_cat_lod1.glb")).toBe(
      "/themes/egyptian-temple/models/egy_cat_lod1.glb",
    );

    // Must never resolve under /museums/themes/... when opened from /museums/:id
    const resolvedFromNestedRoute = new URL(
      normalizeGlbUrl("themes/ottoman-turkish-palace/models/tr_fountain_lod0.glb"),
      "https://example.test/museums/mus_105eaeaa86ecfbd725bedfcb",
    );
    expect(resolvedFromNestedRoute.pathname).toBe(
      "/themes/ottoman-turkish-palace/models/tr_fountain_lod0.glb",
    );

    // Every GLB referenced across all 16 theme packs must exist under public/ and normalize to /themes/...
    const fs = await import("node:fs");
    const path = await import("node:path");
    const packsDir = path.resolve(import.meta.dirname, "..", "src", "themes", "packs");
    const publicDir = path.resolve(import.meta.dirname, "..", "public");
    let checked = 0;
    for (const tid of fs.readdirSync(packsDir)) {
      const jsonPath = path.join(packsDir, tid, "theme.json");
      if (!fs.existsSync(jsonPath)) continue;
      const pack = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as {
        models?: Array<{ id: string; lod0: string; lod1: string }>;
      };
      for (const m of pack.models ?? []) {
        for (const rel of [m.lod0, m.lod1]) {
          const url = normalizeGlbUrl(rel);
          expect(url.startsWith("/themes/")).toBe(true);
          const diskPath = path.join(publicDir, url.replace(/^\/+/, ""));
          expect(fs.existsSync(diskPath), `Missing GLB on disk: ${diskPath}`).toBe(true);
          const header = fs.readFileSync(diskPath).subarray(0, 4).toString("ascii");
          expect(header, `Invalid GLB magic header: ${diskPath}`).toBe("glTF");
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(600);
  });

  it("evicts other themes from GPU cache while keeping the active theme", () => {
    disposeThemeGlbCache();
    const gA = new THREE.Group();
    const gB = new THREE.Group();
    const meshA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    gA.add(meshA);

    __seedGlbCacheForTest("egyptian-temple", "egy_cat", "lod0", gA);
    __seedGlbCacheForTest("grand-gallery", "gg_urn", "lod0", gB);
    registerThemeGlbExpected("egyptian-temple", ["egy_cat", "egy_sphinx"]);

    const evicted = disposeThemeGlbCache("egyptian-temple");
    expect(evicted).toBe(1);
    const diagEgy = getThemeGlbDiagnostics("egyptian-temple");
    expect(diagEgy.expectedIds).toEqual(["egy_cat", "egy_sphinx"]);
    expect(diagEgy.loadedIds).toEqual(["egy_cat"]);
    expect(getThemeGlbDiagnostics("grand-gallery").loadedIds).toEqual([]);
    disposeThemeGlbCache();
  });

  it("applies LOD hysteresis (11 m out / 9 m back) without thrashing", () => {
    // Staying in LOD0 until strictly > 11 m
    expect(selectGlbLodWithHysteresis(10.5, "lod0", "medium", false, 11.0, 9.0)).toBe("lod0");
    expect(selectGlbLodWithHysteresis(11.1, "lod0", "medium", false, 11.0, 9.0)).toBe("lod1");
    // Staying in LOD1 until strictly < 9 m
    expect(selectGlbLodWithHysteresis(9.5, "lod1", "medium", false, 11.0, 9.0)).toBe("lod1");
    expect(selectGlbLodWithHysteresis(8.9, "lod1", "medium", false, 11.0, 9.0)).toBe("lod0");
    // Low tier uses LOD1 unless inspected
    expect(selectGlbLodWithHysteresis(2.0, "lod1", "low", false, 11.0, 9.0)).toBe("lod1");
    expect(selectGlbLodWithHysteresis(2.0, "lod1", "low", true, 11.0, 9.0)).toBe("lod0");
  });

  it("defers GPU disposal via reference counting while clones remain mounted", async () => {
    disposeThemeGlbCache();
    const geom = new THREE.BoxGeometry(1, 1, 1);
    let disposedCount = 0;
    const origDispose = geom.dispose.bind(geom);
    geom.dispose = () => {
      disposedCount += 1;
      origDispose();
    };
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geom, new THREE.MeshStandardMaterial()));
    __seedGlbCacheForTest("egyptian-temple", "egy_cat", "lod0", grp, false);

    const handle = await acquireThemeGlbAsset(
      "egyptian-temple",
      "egy_cat",
      "lod0",
      "themes/egyptian-temple/models/egy_cat_lod0.glb",
      { useLambert: false },
    );
    const key = makeGlbCacheKey("egyptian-temple", "egy_cat", "lod0", false);
    expect(getGlbRefCount(key)).toBe(1);

    // Switching themes while clone is still mounted must NOT dispose geometry prematurely
    disposeThemeGlbCache("grand-gallery");
    expect(disposedCount).toBe(0);

    // Releasing the last holder disposes the deferred geometry cleanly
    handle.release();
    expect(getGlbRefCount(key)).toBe(0);
    expect(disposedCount).toBe(1);
    disposeThemeGlbCache();
  });

  it("validates ThemePackSchema with additive models[] and B3 budget ceilings", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const egyPath = path.resolve(
      import.meta.dirname,
      "..",
      "src",
      "themes",
      "packs",
      "egyptian-temple",
      "theme.json",
    );
    const rawPack = JSON.parse(fs.readFileSync(egyPath, "utf8")) as Record<string, unknown>;
    const extended = {
      ...rawPack,
      budgets: {
        ...(rawPack.budgets as Record<string, unknown>),
        maxTriangles: 300000,
        maxTextureMemoryMB: 192,
        maxDownloadMB: 3.5,
        downloadKB: 3200,
        textureMB: 192,
        triangles: 300000,
        drawCalls: 140,
      },
      models: [
        {
          id: "egy_cat",
          role: "statue",
          anchor: "doorway_flank_l",
          lod0: "themes/egyptian-temple/models/egy_cat_lod0.glb",
          lod1: "themes/egyptian-temple/models/egy_cat_lod1.glb",
          scale: 1,
          inspectable: {
            name: { en: "Seated Basalt Cat", ar: "قطة بازلتية جالسة" },
            note: {
              en: "Inspired by Late Period temple votive bronzes and basalt carvings.",
              ar: "مستوحاة من التماثيل النذرية في المعابد المصرية القديمة.",
            },
          },
        },
      ],
    };

    const parsed = ThemePackSchema.safeParse(extended);
    if (!parsed.success) {
      throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    }
    expect(parsed.success).toBe(true);
    expect(parsed.data.models?.[0]?.id).toBe("egy_cat");
  });
});
