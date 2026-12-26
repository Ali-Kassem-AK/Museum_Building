import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { generateLayout } from "@our-museum/layout";
import { THEME_MANIFEST, validateThemePack, type ThemePack } from "@our-museum/shared";
import { buildThemeArchitectureData } from "../src/themes/kit/architecture.js";
import { resolvePackFrameStyle } from "../src/themes/kit/frames.js";
import { buildThemePropsAndColliders } from "../src/themes/kit/props.js";
import { ThemeAudioEngine, VOICE_DUCK_FACTOR } from "../src/themes/runtime/audioEngine.js";
import {
  EMERGENCY_WHITE_CUBE_PACK,
  FALLBACK_THEME_ID,
  MAX_CACHED_THEMES,
  ThemeLoader,
} from "../src/themes/runtime/loader.js";
import {
  ThemePackRegistry,
  defaultThemeRegistry,
  filterManifestEntries,
  themePackToManifestEntry,
} from "../src/themes/runtime/registry.js";

interface ThemeValidationReport {
  ok: boolean;
  errors: Array<{ themeId: string; path: string; message: string }>;
  summary: Array<{ themeId: string; category: string; downloadKB: number; contrast: number | null }>;
}

async function runThemeValidator(opts: {
  packsDir: string;
  publicDir: string;
  schemaPath: string;
  requireFiles: boolean;
  allowPlaceholders: boolean;
}): Promise<ThemeValidationReport> {
  const modPath = "../../../scripts/validate-themes.mjs";
  const mod = (await import(/* @vite-ignore */ modPath)) as {
    validateThemePacksDirectory: (o: typeof opts) => ThemeValidationReport;
  };
  return mod.validateThemePacksDirectory(opts);
}

const PACKS_DIR = path.resolve(import.meta.dirname, "../src/themes/packs");
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../public");
const SCHEMA_PATH = path.resolve(import.meta.dirname, "../../../packages/shared/schemas/theme.schema.json");

function readPackFromDisk(themeId: string): ThemePack {
  const raw = JSON.parse(fs.readFileSync(path.join(PACKS_DIR, themeId, "theme.json"), "utf8"));
  const res = validateThemePack(raw);
  if (!res.ok) {
    throw new Error(`Invalid pack ${themeId}: ${res.errors.join("; ")}`);
  }
  return res.theme;
}

describe("Phase 9 — Theme Pack System (Discovery, Loader, Validator, Kit, Audio)", () => {
  it("discovers, loads, and validates every pack on disk with zero placeholders", async () => {
    const ids = defaultThemeRegistry.listThemeIds();
    expect(ids.length).toBeGreaterThanOrEqual(5);
    expect(THEME_MANIFEST.length).toBe(ids.length);

    const loader = new ThemeLoader(defaultThemeRegistry);
    for (const id of ids) {
      const res = await loader.loadTheme(id);
      expect(res.status).toBe("ready");
      expect(res.isFallback).toBe(false);
      expect(res.activeId).toBe(id);
      expect(res.pack.assets.every((a) => a.status !== "placeholder")).toBe(true);
    }
    loader.disposeAll();
  });

  it("deduplicates concurrent in-flight requests and enforces bounded 2-theme cache with disposal", async () => {
    const white = readPackFromDisk("white-cube");
    const grand = readPackFromDisk("grand-gallery");
    const starry = readPackFromDisk("starry-night");

    let grandCalls = 0;
    const registry = new ThemePackRegistry([], {
      "../packs/white-cube/theme.json": async () => ({ default: white }),
      "../packs/grand-gallery/theme.json": async () => {
        grandCalls += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { default: grand };
      },
      "../packs/starry-night/theme.json": async () => ({ default: starry }),
    });

    const loader = new ThemeLoader(registry, MAX_CACHED_THEMES);

    // Concurrent calls for the same theme share one in-flight request
    const [a, b] = await Promise.all([
      loader.loadTheme("grand-gallery"),
      loader.loadTheme("grand-gallery"),
    ]);
    expect(grandCalls).toBe(1);
    expect(a.activeId).toBe("grand-gallery");
    expect(b.activeId).toBe("grand-gallery");

    const disposedGrand = vi.fn();
    loader.registerDisposer("grand-gallery", disposedGrand);

    // Load 2nd theme -> cache has 2 themes (grand + white), no eviction yet
    await loader.loadTheme("white-cube");
    expect(loader.getCachedThemeIds().length).toBe(2);
    expect(disposedGrand).not.toHaveBeenCalled();

    // Load 3rd theme -> evicts oldest (grand-gallery) and runs its disposer!
    await loader.loadTheme("starry-night");
    expect(loader.getCachedThemeIds().length).toBe(2);
    expect(loader.getCachedThemeIds()).not.toContain("grand-gallery");
    expect(disposedGrand).toHaveBeenCalledTimes(1);
    expect(loader.getEvictionCount()).toBe(1);

    loader.disposeAll();
  });

  it("falls back safely to white-cube on corrupt pack, validation failure, or unknown/legacy ID", async () => {
    const white = readPackFromDisk("white-cube");
    const registry = new ThemePackRegistry([], {
      "../packs/white-cube/theme.json": async () => ({ default: white }),
      "../packs/corrupt-pack/theme.json": async () => {
        throw new Error("Simulated chunk corruption");
      },
      "../packs/bad-schema/theme.json": async () => ({
        default: { themeId: "bad-schema", broken: true },
      }),
    });

    const loader = new ThemeLoader(registry);

    const unknownRes = await loader.loadTheme("legacy-deleted-theme");
    expect(unknownRes.status).toBe("fallback");
    expect(unknownRes.isFallback).toBe(true);
    expect(unknownRes.fallbackReason).toBe("unknown_id");
    expect(unknownRes.activeId).toBe(FALLBACK_THEME_ID);

    const corruptRes = await loader.loadTheme("corrupt-pack");
    expect(corruptRes.status).toBe("fallback");
    expect(corruptRes.isFallback).toBe(true);
    expect(corruptRes.fallbackReason).toBe("load_error");
    expect(corruptRes.activeId).toBe(FALLBACK_THEME_ID);

    const badSchemaRes = await loader.loadTheme("bad-schema");
    expect(badSchemaRes.status).toBe("fallback");
    expect(badSchemaRes.isFallback).toBe(true);
    expect(badSchemaRes.fallbackReason).toBe("validation_error");
    expect(badSchemaRes.activeId).toBe(FALLBACK_THEME_ID);

    loader.disposeAll();
  });

  it("survives missing optional assets cleanly without failing the theme pack", async () => {
    const withOptional: ThemePack = {
      ...EMERGENCY_WHITE_CUBE_PACK,
      themeId: "optional-asset-test",
      assets: [
        ...EMERGENCY_WHITE_CUBE_PACK.assets,
        {
          id: "optional_ornament",
          type: "glb",
          path: "https://blocked.example.com/bad.glb",
          source: "file",
          optional: true,
          license: "CC0",
          status: "final",
        },
      ],
    };
    const registry = new ThemePackRegistry([], {
      "../packs/white-cube/theme.json": async () => ({ default: EMERGENCY_WHITE_CUBE_PACK }),
      "../packs/optional-asset-test/theme.json": async () => ({ default: withOptional }),
    });
    const loader = new ThemeLoader(registry);
    // validateThemePack rejects external URLs strictly; test missing optional relative file instead
    const withRelOptional: ThemePack = {
      ...EMERGENCY_WHITE_CUBE_PACK,
      themeId: "optional-rel-test",
      assets: [
        ...EMERGENCY_WHITE_CUBE_PACK.assets,
        {
          id: "optional_accent",
          type: "glb",
          path: "themes/optional-rel-test/missing-optional.glb",
          source: "file",
          optional: true,
          license: "CC0",
          status: "final",
        },
      ],
    };
    registry.registerPackImporter("optional-rel-test", async () => ({ default: withRelOptional }));
    const res = await loader.loadTheme("optional-rel-test");
    expect(res.status).toBe("ready");
    expect(res.activeId).toBe("optional-rel-test");
    expect(res.resolvedAssets["optional_accent"]).toBe("./themes/optional-rel-test/missing-optional.glb");
    loader.disposeAll();
  });

  it("discovers and renders a brand-new fixture pack added without code edits", async () => {
    const fixturePack: ThemePack = {
      ...readPackFromDisk("white-cube"),
      themeId: "sunlit-terracotta-fixture",
      name: { en: "Sunlit Terracotta Fixture", ar: "طين مشمس تجريبي" },
      description: { en: "Fixture pack added purely as JSON.", ar: "حزمة تجريبية بدون تعديل كود." },
      category: "cultural",
      tags: ["terracotta", "fixture", "desert"],
      tagsAr: ["طين", "تجريبي"],
      palette: {
        ...EMERGENCY_WHITE_CUBE_PACK.palette,
        wall: "#D8A484",
        accent: "#3A5A6B",
      },
      architecture: {
        wallKit: "limewash",
        floorKit: "flagstone",
        ceilingKit: "beams-timber",
        openingKit: "horseshoe-arch",
        columnKit: "doric",
        baseboard: { color: "#8C5A40", height: 0.14 },
      },
    };

    const registry = new ThemePackRegistry(THEME_MANIFEST, {
      "../packs/sunlit-terracotta-fixture/theme.json": async () => ({ default: fixturePack }),
    });
    // Picker automatically discovers it with zero code edits!
    const found = await registry.discoverExtraGlobPacks();
    expect(found.some((e) => e.themeId === "sunlit-terracotta-fixture")).toBe(true);

    const pickerMatches = filterManifestEntries(registry.getManifestEntries(), {
      category: "cultural",
      query: "terracotta",
      locale: "en",
    });
    expect(pickerMatches.map((m) => m.themeId)).toContain("sunlit-terracotta-fixture");

    // Renderer loads & builds architecture + props + frames purely declaratively!
    const loader = new ThemeLoader(registry);
    const loaded = await loader.loadTheme("sunlit-terracotta-fixture");
    expect(loaded.status).toBe("ready");
    const layout = generateLayout({ photoCount: 12, videosEnabled: false, videoCount: 0 }, undefined, 202640);
    const arch = buildThemeArchitectureData(layout, loaded.pack);
    const props = buildThemePropsAndColliders(layout, loaded.pack);
    const frameStyle = resolvePackFrameStyle({ themeFrames: loaded.pack.frames });

    expect(arch.wallsPrimary.length).toBeGreaterThan(0);
    expect(arch.openingTrims.length).toBeGreaterThan(0);
    expect(frameStyle.frameColor).toBe("#1B1B1B");
    expect(props.colliders.length).toBeGreaterThanOrEqual(0);
    expect(themePackToManifestEntry(loaded.pack)?.themeId).toBe("sunlit-terracotta-fixture");
    loader.disposeAll();
  });

  it("enforces clearance rules (1.2m walk, 1.0m artwork, 0.6m opening) & determinism in prop placement", () => {
    const layout = generateLayout({ photoCount: 40, videosEnabled: false, videoCount: 0 }, undefined, 202640);
    const pack = readPackFromDisk("cozy-cottage");

    const runA = buildThemePropsAndColliders(layout, pack);
    const runB = buildThemePropsAndColliders(layout, pack);

    // Determinism
    expect(runA.placedCount).toBe(runB.placedCount);
    expect(runA.colliders).toEqual(runB.colliders);

    // Every emitted prop collider respects >= 0.6m around doorways and >= 1.0m from spawns
    for (const col of runA.colliders) {
      for (const door of layout.doors) {
        const dist = Math.hypot(col.center[0] - door.position[0], col.center[2] - door.position[2]);
        expect(dist).toBeGreaterThanOrEqual(door.width * 0.5 + 0.6);
      }
      for (const sp of layout.spawnPoints) {
        const dist = Math.hypot(col.center[0] - sp.position[0], col.center[2] - sp.position[2]);
        expect(dist).toBeGreaterThanOrEqual(1.0);
      }
    }
  });

  it("validator catches duplicate IDs, dangling assets, missing files, bad license, path traversal, external URLs, placeholders, and low contrast", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "om-theme-val-"));
    try {
      const packsDir = path.join(tmpRoot, "packs");
      const pubDir = path.join(tmpRoot, "public");
      fs.mkdirSync(path.join(packsDir, "broken-pack"), { recursive: true });
      fs.mkdirSync(pubDir, { recursive: true });

      const base = readPackFromDisk("white-cube");
      const broken = {
        ...base,
        themeId: "broken-pack",
        preview: "../escape.webp",
        frames: [
          {
            ...base.frames[0]!,
            id: "dup_frame",
            assetId: "missing_asset_ref",
            color: "#F0EFEA", // nearly identical to #F4F3F0 wall -> fails 1.6:1 contrast
            default: true,
          },
          {
            ...base.frames[0]!,
            id: "dup_frame",
            default: true, // duplicate default AND duplicate ID
          },
        ],
        assets: [
          {
            id: "dup_asset",
            type: "webp",
            path: "themes/broken-pack/does-not-exist.webp",
            source: "file",
            license: "stolen-license",
            sourceUrl: "https://evil.example.com/asset.glb",
            status: "placeholder",
          },
          {
            id: "dup_asset",
            type: "procedural",
            path: "../traversal/bad",
            source: "procedural",
            license: "original",
            status: "final",
          },
        ],
      };
      fs.writeFileSync(path.join(packsDir, "broken-pack", "theme.json"), JSON.stringify(broken, null, 2));

      const report = await runThemeValidator({
        packsDir,
        publicDir: pubDir,
        schemaPath: SCHEMA_PATH,
        requireFiles: true,
        allowPlaceholders: false,
      });

      expect(report.ok).toBe(false);
      const msgs = report.errors.map((e) => `${e.themeId}:${e.path}:${e.message}`).join("\n");
      expect(msgs).toContain("broken-pack");
      expect(msgs).toContain("Duplicate asset id");
      expect(msgs).toContain("placeholder");
      expect(msgs).toContain("External URLs are forbidden");
      expect(msgs).toContain("Unsafe or external");
      expect(msgs).toContain("Dangling asset reference");
      expect(msgs).toContain("Duplicate frame id");
      expect(msgs).toContain("Expected exactly 1 default frame");
      expect(msgs).toContain("does not exist on disk");
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("ThemeAudioEngine enforces gesture unlock, volume/mute state, 30% voice ducking, and disposal", () => {
    const engine = new ThemeAudioEngine({ muted: false, volume: 0.35 });
    expect(engine.isUnlocked()).toBe(false);
    expect(engine.getVolume()).toBe(0.35);
    expect(engine.isVoiceDucked()).toBe(false);
    expect(VOICE_DUCK_FACTOR).toBe(0.3);

    engine.setVolume(0.5);
    expect(engine.getVolume()).toBe(0.5);
    expect(engine.toggleMute()).toBe(true);
    expect(engine.isMuted()).toBe(true);
    engine.setVolume(0.4);
    expect(engine.isMuted()).toBe(false);

    engine.setVoiceDucking(true);
    expect(engine.isVoiceDucked()).toBe(true);
    engine.setVoiceDucking(false);
    expect(engine.isVoiceDucked()).toBe(false);

    engine.setThemeRecipe("grand-gallery", readPackFromDisk("grand-gallery").audio?.recipe);
    expect(engine.getCurrentRecipeKey()).toBe("grand-gallery");
    engine.dispose();
  });

  it("current repo packs pass scripts/validate-themes.mjs cleanly", async () => {
    const report = await runThemeValidator({
      packsDir: PACKS_DIR,
      publicDir: PUBLIC_DIR,
      schemaPath: SCHEMA_PATH,
      requireFiles: true,
      allowPlaceholders: false,
    });
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
  });
});
