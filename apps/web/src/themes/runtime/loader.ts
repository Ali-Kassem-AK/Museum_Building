import { useEffect, useState } from "react";
import {
  ThemePackSchema,
  validateThemePack,
  type ThemePack,
} from "@our-museum/shared";
import { resolvePublicAssetUrl } from "../../lib/publicAssetUrl.js";
import {
  defaultThemeRegistry,
  type ThemePackRegistry,
} from "./registry.js";

/**
 * Phase 9 Theme Pack Runtime Loader, Bounded Cache & Disposal Manager (Section 3.4).
 *
 * Responsibilities:
 * - Discovers, parses, validates (`validateThemePack`), checks references & unique IDs.
 * - Resolves asset URLs safely and survives missing optional assets.
 * - Deduplicates concurrent in-flight requests for the same theme ID.
 * - Keeps at most `MAX_CACHED_THEMES = 2` themes (current + previous) and invokes
 *   registered resource disposers (textures, geometries, materials, audio) on eviction.
 * - Falls back cleanly to `white-cube` with `isFallback: true` and friendly metadata
 *   whenever an unknown, legacy, or corrupt pack fails — never blanking the scene or
 *   deleting user artworks/wall texts.
 */

export const FALLBACK_THEME_ID = "white-cube";
export const MAX_CACHED_THEMES = 2;

export type ThemeLoadStatus = "idle" | "loading" | "ready" | "fallback";

export interface ThemeLoadResult {
  requestedId: string;
  activeId: string;
  pack: ThemePack;
  status: "ready" | "fallback";
  isFallback: boolean;
  fallbackReason?: "unknown_id" | "load_error" | "validation_error";
  validationErrors?: string[];
  resolvedAssets: Record<string, string>;
  missingOptionalAssetIds: string[];
  loadMs: number;
}

/**
 * Built-in emergency White Cube pack used ONLY if even the async `white-cube` chunk
 * cannot be fetched (e.g. offline failure), guaranteeing zero blank scenes ever.
 */
export const EMERGENCY_WHITE_CUBE_PACK: ThemePack = ThemePackSchema.parse({
  schemaVersion: "1.0.0",
  themeId: "white-cube",
  version: "1.0.0",
  name: { en: "White Cube", ar: "المكعب الأبيض" },
  description: {
    en: "Clean sunlit plaster rooms with minimal framing that keeps focus on your photos.",
    ar: "قاعات بيضاء هادئة بإطارات بسيطة تبرز صورك بوضوح.",
  },
  category: "modern",
  tags: ["modern", "minimal", "clean", "gallery", "bright", "photography"],
  tagsAr: ["عصري", "بسيط", "أبيض", "معرض", "هادئ"],
  occasions: ["custom", "graduation", "birthday", "none"],
  previewAssetId: "preview",
  preview: "themes/white-cube/preview.webp",
  palette: {
    primary: "#1B1B1B",
    secondary: "#E6E4DF",
    accent: "#1B1B1B",
    wall: "#F4F3F0",
    floor: "#BDB9B2",
    ceiling: "#FFFFFF",
    text: "#1D1B19",
    background: "#F4F3F0",
  },
  materials: {
    wallRoughness: 0.9,
    floorRoughness: 0.72,
    ceilingRoughness: 0.94,
    trimRoughness: 0.48,
    trimMetalness: 0.25,
    secondaryFloorColor: "#AEAAA2",
    trimColor: "#1B1B1B",
    aoBandHeightM: 0.25,
    aoDarkenAmount: 0.18,
  },
  lighting: {
    ambient: { color: "#FFFFFF", intensity: 0.85 },
    key: { color: "#FFFFFF", intensity: 0.75, direction: [-0.25, -1, -0.25], castShadows: false },
    artworkSpot: { color: "#FFFDF8", intensity: 1.9, angleDeg: 40, penumbra: 0.6 },
    artworkPool: { color: "#FFFDF8", intensity: 0.85, radius: 1.25, opacity: 0.24 },
    hemisphere: { sky: "#FFFFFF", ground: "#D8D4CD", intensity: 0.4 },
    timeOfDay: ["day"],
    shadows: false,
    mobile: { ambientBoost: 1.05, keyMultiplier: 0.95 },
  },
  skybox: { type: "gradient", colorTop: "#EDF0F4", colorBottom: "#FFFFFF" },
  sky: {
    type: "interior-clerestory",
    topColor: "#EDF0F4",
    bottomColor: "#FFFFFF",
    outdoor: false,
  },
  kit: {
    wall: "kit_wall",
    floor: "kit_floor",
    ceiling: "kit_ceiling",
    doorOpen: "kit_door",
    baseboard: "kit_baseboard",
    bench: "prop_bench",
    cinemaScreen: "kit_cinema",
  },
  architecture: {
    wallKit: "plaster",
    floorKit: "polished-concrete",
    ceilingKit: "flat-skylight",
    openingKit: "steel-frame",
    columnKit: "none",
    baseboard: { color: "#E4E1DB", height: 0.08, depth: 0.02 },
    ceilingRibColor: "#DCD9D2",
    furniture: ["bench"],
  },
  frames: [
    {
      id: "frame_thin_black_float",
      name: { en: "Thin Black Float", ar: "أسود رفيع عائم" },
      assetId: "frame_default",
      innerMargin: 0.028,
      default: true,
      profile: "float",
      color: "#1B1B1B",
      accentColor: "#333333",
      matColor: "#FFFFFF",
      borderWidth: 0.022,
      depth: 0.034,
      roughness: 0.45,
      metalness: 0.2,
    },
    {
      id: "frame_none",
      name: { en: "Frameless", ar: "بدون إطار" },
      assetId: "frame_none",
      innerMargin: 0,
      profile: "none",
      color: "#1B1B1B",
    },
  ],
  props: [
    {
      id: "prop_bench",
      kind: "bench",
      assetId: "prop_bench",
      placement: "centerOfRoom",
      density: 0.85,
      maxPerRoom: 1,
      roomKinds: ["gallery", "hall", "lobby"],
      color: "#E8E5DF",
      accentColor: "#1B1B1B",
      hasCollider: true,
    },
  ],
  particles: [{ type: "none", count: 0 }],
  audio: {
    ambient: "audio_ambient",
    recipe: {
      masterGain: 0.1,
      footstepStyle: "concrete",
      noise: { color: "pink", filterType: "lowpass", filterHz: 320, gain: 0.014 },
    },
  },
  fonts: {
    heading: "Fraunces",
    body: "Inter",
    arabicHeading: "Amiri",
    arabicBody: "IBM Plex Sans Arabic",
  },
  layoutPreferences: {
    preferredShapes: ["grid", "corridor"],
    roomHeight: 4.0,
    corridorWidth: 3.0,
    wallSpacingPerArtwork: 2.6,
    ceilingStyle: "flat",
    outdoorFeel: false,
  },
  layout: {
    shapes: ["grid", "corridor"],
    roomHeight: 4.0,
    corridorWidth: 3.0,
    artSpacing: 1.4,
    ceilingStyle: "flat-skylight",
    indoor: true,
  },
  budgets: {
    maxTriangles: 120000,
    maxTextureMemoryMB: 96,
    maxDownloadMB: 0.35,
    maxDrawCalls: 120,
    downloadKB: 25,
    textureMB: 16,
    triangles: 14000,
    drawCalls: 28,
  },
  assets: [
    { id: "preview", type: "webp", path: "themes/white-cube/preview.webp", source: "file", license: "original", status: "final" },
    { id: "kit_wall", type: "procedural", path: "procedural/plaster", source: "procedural", license: "original", status: "final" },
    { id: "kit_floor", type: "procedural", path: "procedural/polished-concrete", source: "procedural", license: "original", status: "final" },
    { id: "kit_ceiling", type: "procedural", path: "procedural/flat-skylight", source: "procedural", license: "original", status: "final" },
    { id: "kit_door", type: "procedural", path: "procedural/steel-frame", source: "procedural", license: "original", status: "final" },
    { id: "kit_baseboard", type: "procedural", path: "procedural/baseboard", source: "procedural", license: "original", status: "final" },
    { id: "prop_bench", type: "procedural", path: "procedural/bench", source: "procedural", license: "original", status: "final" },
    { id: "kit_cinema", type: "procedural", path: "procedural/cinema", source: "procedural", license: "original", status: "final" },
    { id: "frame_default", type: "procedural", path: "procedural/frame-float", source: "procedural", license: "original", status: "final" },
    { id: "frame_none", type: "procedural", path: "procedural/frame-none", source: "procedural", license: "original", status: "final" },
    { id: "audio_ambient", type: "procedural", path: "procedural/audio-air", source: "procedural", license: "original", status: "final" },
  ],
});

interface CacheEntry {
  themeId: string;
  result: ThemeLoadResult;
  lastUsedAt: number;
  disposers: Set<() => void>;
}

function resolvePackAssets(pack: ThemePack): {
  resolvedAssets: Record<string, string>;
  missingOptionalAssetIds: string[];
} {
  const resolvedAssets: Record<string, string> = {};
  const missingOptionalAssetIds: string[] = [];
  for (const asset of pack.assets) {
    if (asset.type === "procedural" || asset.path.startsWith("procedural/")) {
      resolvedAssets[asset.id] = asset.path;
      continue;
    }
    if (!asset.path || asset.path.includes("..") || /^https?:\/\//i.test(asset.path)) {
      if (asset.optional) {
        missingOptionalAssetIds.push(asset.id);
      }
      continue;
    }
    resolvedAssets[asset.id] = resolvePublicAssetUrl(asset.path);
  }
  return { resolvedAssets, missingOptionalAssetIds };
}

export class ThemeLoader {
  private readonly registry: ThemePackRegistry;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<ThemeLoadResult>>();
  private readonly maxCached: number;
  private useClock = 0;
  private evictionCount = 0;

  constructor(registry: ThemePackRegistry = defaultThemeRegistry, maxCached = MAX_CACHED_THEMES) {
    this.registry = registry;
    this.maxCached = Math.max(1, maxCached);
  }

  public getCachedThemeIds(): string[] {
    return Array.from(this.cache.keys());
  }

  public getEvictionCount(): number {
    return this.evictionCount;
  }

  public getCachedPack(themeId: string): ThemePack | null {
    const entry = this.cache.get(themeId);
    if (!entry) return null;
    this.useClock += 1;
    entry.lastUsedAt = this.useClock;
    return entry.result.pack;
  }

  /**
   * Registers a GPU/audio resource disposer tied to a cached theme ID.
   * Invoked automatically when the theme is evicted beyond the 2-theme LRU cache.
   */
  public registerDisposer(themeId: string, disposer: () => void): () => void {
    const entry = this.cache.get(themeId);
    if (entry) {
      entry.disposers.add(disposer);
      return () => entry.disposers.delete(disposer);
    }
    return () => {};
  }

  private putCache(themeId: string, result: ThemeLoadResult): void {
    this.useClock += 1;
    const existing = this.cache.get(themeId);
    if (existing) {
      existing.result = result;
      existing.lastUsedAt = this.useClock;
      return;
    }
    this.cache.set(themeId, {
      themeId,
      result,
      lastUsedAt: this.useClock,
      disposers: new Set(),
    });
    this.evictOldestIfNeeded(themeId);
  }

  private evictOldestIfNeeded(keepThemeId: string): void {
    while (this.cache.size > this.maxCached) {
      let oldestKey: string | null = null;
      let oldestTick = Number.POSITIVE_INFINITY;
      for (const [k, v] of this.cache.entries()) {
        if (k === keepThemeId) continue;
        if (v.lastUsedAt < oldestTick) {
          oldestTick = v.lastUsedAt;
          oldestKey = k;
        }
      }
      if (!oldestKey) break;
      const victim = this.cache.get(oldestKey);
      this.cache.delete(oldestKey);
      this.evictionCount += 1;
      if (victim) {
        for (const fn of victim.disposers) {
          try {
            fn();
          } catch {
            // Never let a disposer failure break theme switching
          }
        }
        victim.disposers.clear();
      }
    }
  }

  /**
   * Disposes all cached themes and clears in-flight promises (used on teardown/tests).
   */
  public disposeAll(): void {
    for (const entry of this.cache.values()) {
      for (const fn of entry.disposers) {
        try {
          fn();
        } catch {
          // Ignore disposer failure
        }
      }
      entry.disposers.clear();
    }
    this.cache.clear();
    this.inFlight.clear();
  }

  /**
   * Loads, validates, and caches a ThemePack lazily by ID.
   * Deduplicates concurrent requests and falls back safely to `white-cube` on any error.
   */
  public async loadTheme(requestedId: string): Promise<ThemeLoadResult> {
    const cleanId = (requestedId || "").trim();

    // Fast path: cache hit
    const cached = this.cache.get(cleanId);
    if (cached && cached.result.activeId === cleanId && !cached.result.isFallback) {
      this.useClock += 1;
      cached.lastUsedAt = this.useClock;
      return cached.result;
    }

    // In-flight deduplication
    const existingPromise = this.inFlight.get(cleanId);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = this.loadThemeInternal(cleanId).finally(() => {
      this.inFlight.delete(cleanId);
    });
    this.inFlight.set(cleanId, promise);
    return promise;
  }

  private async loadThemeInternal(requestedId: string): Promise<ThemeLoadResult> {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const importer = this.registry.getImporter(requestedId);

    if (!importer) {
      return this.buildFallbackResult(requestedId, "unknown_id", [`Unknown themeId: "${requestedId}"`], t0);
    }

    try {
      const mod = await importer();
      const raw =
        mod && typeof mod === "object" && "default" in mod
          ? (mod as { default: unknown }).default
          : mod;

      const validation = validateThemePack(raw);
      if (!validation.ok) {
        return this.buildFallbackResult(
          requestedId,
          "validation_error",
          validation.errors,
          t0,
        );
      }

      const pack = validation.theme;
      if (pack.themeId !== requestedId) {
        return this.buildFallbackResult(
          requestedId,
          "validation_error",
          [`themeId mismatch: expected "${requestedId}", found "${pack.themeId}"`],
          t0,
        );
      }

      const { resolvedAssets, missingOptionalAssetIds } = resolvePackAssets(pack);
      const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const result: ThemeLoadResult = {
        requestedId,
        activeId: pack.themeId,
        pack,
        status: "ready",
        isFallback: false,
        resolvedAssets,
        missingOptionalAssetIds,
        loadMs: Math.max(0, Math.round((t1 - t0) * 10) / 10),
      };
      this.putCache(pack.themeId, result);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return this.buildFallbackResult(requestedId, "load_error", [msg], t0);
    }
  }

  private async buildFallbackResult(
    requestedId: string,
    reason: "unknown_id" | "load_error" | "validation_error",
    errors: string[],
    t0: number,
  ): Promise<ThemeLoadResult> {
    let fallbackPack: ThemePack = EMERGENCY_WHITE_CUBE_PACK;
    if (requestedId !== FALLBACK_THEME_ID) {
      const cachedFallback = this.cache.get(FALLBACK_THEME_ID);
      if (cachedFallback && !cachedFallback.result.isFallback) {
        fallbackPack = cachedFallback.result.pack;
      } else {
        const fbImporter = this.registry.getImporter(FALLBACK_THEME_ID);
        if (fbImporter) {
          try {
            const mod = await fbImporter();
            const raw =
              mod && typeof mod === "object" && "default" in mod
                ? (mod as { default: unknown }).default
                : mod;
            const parsed = validateThemePack(raw);
            if (parsed.ok) {
              fallbackPack = parsed.theme;
            }
          } catch {
            fallbackPack = EMERGENCY_WHITE_CUBE_PACK;
          }
        }
      }
    }

    const { resolvedAssets, missingOptionalAssetIds } = resolvePackAssets(fallbackPack);
    const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const result: ThemeLoadResult = {
      requestedId,
      activeId: fallbackPack.themeId,
      pack: fallbackPack,
      status: "fallback",
      isFallback: true,
      fallbackReason: reason,
      validationErrors: errors,
      resolvedAssets,
      missingOptionalAssetIds,
      loadMs: Math.max(0, Math.round((t1 - t0) * 10) / 10),
    };
    this.putCache(fallbackPack.themeId, result);
    return result;
  }
}

export const defaultThemeLoader = new ThemeLoader(defaultThemeRegistry);

export interface UseThemePackState {
  status: ThemeLoadStatus;
  pack: ThemePack;
  result: ThemeLoadResult | null;
  isFallback: boolean;
}

/**
 * React hook lazily loading a ThemePack by ID with clean fallback and zero scene blanking.
 */
export function useThemePack(
  themeId: string | undefined,
  loader: ThemeLoader = defaultThemeLoader,
): UseThemePackState {
  const effectiveRequestedId = themeId || FALLBACK_THEME_ID;
  const cachedImmediate = loader.getCachedPack(effectiveRequestedId);

  const [state, setState] = useState<UseThemePackState>(() => ({
    status: cachedImmediate ? "ready" : "loading",
    pack: cachedImmediate ?? EMERGENCY_WHITE_CUBE_PACK,
    result: null,
    isFallback: false,
  }));

  useEffect(() => {
    let cancelled = false;
    const cached = loader.getCachedPack(effectiveRequestedId);
    if (cached) {
      setState((prev) =>
        prev.pack.themeId === cached.themeId && prev.status === "ready"
          ? prev
          : { status: "ready", pack: cached, result: null, isFallback: false },
      );
      return () => {
        cancelled = true;
      };
    }

    setState((prev) => ({ ...prev, status: "loading" }));
    void loader.loadTheme(effectiveRequestedId).then((res) => {
      if (cancelled) return;
      setState({
        status: res.status,
        pack: res.pack,
        result: res,
        isFallback: res.isFallback,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [effectiveRequestedId, loader]);

  return state;
}
