import type {
  Locale,
  Occasion,
  ThemeCategory,
  ThemeManifestEntry,
  ThemePack,
} from "@our-museum/shared";
import { THEME_MANIFEST } from "@our-museum/shared";

/**
 * Phase 9 Theme Pack Discovery & Metadata Registry (Section 3.1).
 *
 * - Uses Vite lazy `import.meta.glob` over `packs/<id>/theme.json` (STRICTLY lazy — never eager!)
 *   so full theme packs load on demand and never bloat Landing or Look-step bundles.
 * - Uses the tiny build-time generated `THEME_MANIFEST` for instant picker metadata.
 * - Merges any dynamically discovered glob packs (e.g. fixture packs added without
 *   code edits or manifest regeneration) automatically so adding a new theme =
 *   dropping a new folder with `theme.json` + assets, zero code edits.
 */

export type ThemePackModuleImporter = () => Promise<{ default: unknown } | unknown>;

// Lazy Vite glob discovery — each pack compiles to its own tiny chunk loaded on demand
const BUILTIN_PACK_IMPORTERS: Record<string, ThemePackModuleImporter> = import.meta.glob(
  "../packs/*/theme.json",
);

function extractThemeIdFromGlobPath(globPath: string): string | null {
  const normalized = globPath.replace(/\\/g, "/");
  const match = /\/packs\/([a-z0-9][a-z0-9_-]*)\/theme\.json$/i.exec(normalized);
  return match?.[1] ?? null;
}

export class ThemePackRegistry {
  private readonly importers = new Map<string, ThemePackModuleImporter>();
  private readonly manifestById = new Map<string, ThemeManifestEntry>();
  private readonly dynamicManifestById = new Map<string, ThemeManifestEntry>();

  constructor(
    initialManifest: readonly ThemeManifestEntry[] = THEME_MANIFEST,
    globImporters: Record<string, ThemePackModuleImporter> = BUILTIN_PACK_IMPORTERS,
  ) {
    for (const entry of initialManifest) {
      this.manifestById.set(entry.themeId, entry);
    }
    for (const [globPath, importer] of Object.entries(globImporters)) {
      const id = extractThemeIdFromGlobPath(globPath);
      if (id) {
        this.importers.set(id, importer);
      }
    }
  }

  /** Registers an additional pack importer dynamically (used for zero-code fixture tests). */
  public registerPackImporter(
    themeId: string,
    importer: ThemePackModuleImporter,
    manifestEntry?: ThemeManifestEntry,
  ): void {
    this.importers.set(themeId, importer);
    if (manifestEntry) {
      this.dynamicManifestById.set(themeId, manifestEntry);
    }
  }

  /** Removes a dynamically registered importer (cleanup in tests). */
  public unregisterPackImporter(themeId: string): void {
    this.importers.delete(themeId);
    this.dynamicManifestById.delete(themeId);
  }

  /** Lists every discovered theme ID (build-time manifest + glob-discovered folders). */
  public listThemeIds(): string[] {
    const ids = new Set<string>();
    for (const id of this.manifestById.keys()) ids.add(id);
    for (const id of this.dynamicManifestById.keys()) ids.add(id);
    for (const id of this.importers.keys()) ids.add(id);
    return Array.from(ids);
  }

  /** Returns true if a theme pack folder or manifest entry exists for this ID. */
  public hasTheme(themeId: string): boolean {
    return (
      this.importers.has(themeId) ||
      this.manifestById.has(themeId) ||
      this.dynamicManifestById.has(themeId)
    );
  }

  /** Returns the lazy importer function for a theme ID, if discovered. */
  public getImporter(themeId: string): ThemePackModuleImporter | null {
    return this.importers.get(themeId) ?? null;
  }

  /**
   * Returns tiny picker metadata for all discovered themes synchronously
   * (never triggers loading full pack JSON chunks).
   */
  public getManifestEntries(): ThemeManifestEntry[] {
    const out: ThemeManifestEntry[] = [];
    const seen = new Set<string>();
    for (const entry of this.manifestById.values()) {
      seen.add(entry.themeId);
      out.push(entry);
    }
    for (const entry of this.dynamicManifestById.values()) {
      if (!seen.has(entry.themeId)) {
        seen.add(entry.themeId);
        out.push(entry);
      }
    }
    // Any pack discovered purely via import.meta.glob without a build-time manifest entry yet
    for (const id of this.importers.keys()) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        themeId: id,
        version: "1.0.0",
        name: { en: id, ar: id },
        description: { en: id, ar: id },
        category: "modern",
        tags: [id],
        tagsAr: [id],
        occasions: ["custom"],
        preview: `themes/${id}/preview.webp`,
        palette: {
          primary: "#8E2F2F",
          secondary: "#EFEAE2",
          accent: "#8E2F2F",
          wall: "#F4F3F0",
          floor: "#BDB9B2",
          ceiling: "#FFFFFF",
          text: "#1D1B19",
          background: "#F7F4EE",
        },
        defaultFrameId: "frame_default",
        frames: [
          {
            id: "frame_default",
            name: { en: "Default", ar: "افتراضي" },
            innerMargin: 0.03,
            default: true,
            profile: "flat",
            color: "#1D1B19",
          },
        ],
        spotlightColor: "#FFF6E8",
        layoutPreferences: {
          preferredShapes: ["grid"],
          roomHeight: 4.0,
          corridorWidth: 3.0,
          wallSpacingPerArtwork: 2.4,
          ceilingStyle: "flat",
          outdoorFeel: false,
        },
      });
    }
    return out;
  }

  /**
   * Resolves dynamic manifest entries by reading only newly discovered glob packs
   * that are absent from the build-time manifest (zero-code-edit fixture discovery).
   */
  public async discoverExtraGlobPacks(): Promise<ThemeManifestEntry[]> {
    const newlyFound: ThemeManifestEntry[] = [];
    for (const [id, importer] of this.importers.entries()) {
      if (this.manifestById.has(id) || this.dynamicManifestById.has(id)) continue;
      try {
        const mod = await importer();
        const raw =
          mod && typeof mod === "object" && "default" in mod
            ? (mod as { default: unknown }).default
            : mod;
        if (raw && typeof raw === "object") {
          const entry = themePackToManifestEntry(raw as ThemePack);
          if (entry) {
            this.dynamicManifestById.set(entry.themeId, entry);
            newlyFound.push(entry);
          }
        }
      } catch {
        // Invalid pack will be caught cleanly by ThemeLoader when selected
      }
    }
    return newlyFound;
  }

  public getManifestEntry(themeId: string): ThemeManifestEntry | null {
    return (
      this.dynamicManifestById.get(themeId) ??
      this.manifestById.get(themeId) ??
      this.getManifestEntries().find((e) => e.themeId === themeId) ??
      null
    );
  }

  public getManifestEntryOrFallback(themeId: string): ThemeManifestEntry {
    return (
      this.getManifestEntry(themeId) ??
      this.getManifestEntry("white-cube") ??
      this.getManifestEntries()[0]!
    );
  }
}

export function themePackToManifestEntry(pack: Partial<ThemePack>): ThemeManifestEntry | null {
  if (!pack.themeId || !pack.name || !pack.palette || !pack.frames || pack.frames.length === 0) {
    return null;
  }
  const defFrame = pack.frames.find((f) => f.default === true) ?? pack.frames[0]!;
  const nameEn = pack.name.en ?? pack.name.ar ?? pack.themeId;
  const nameAr = pack.name.ar ?? pack.name.en ?? pack.themeId;
  const descEn = pack.description?.en ?? pack.description?.ar ?? nameEn;
  const descAr = pack.description?.ar ?? pack.description?.en ?? nameAr;
  return {
    themeId: pack.themeId,
    version: pack.version ?? "1.0.0",
    name: { en: nameEn, ar: nameAr },
    description: { en: descEn, ar: descAr },
    category: (pack.category ?? "modern") as ThemeCategory,
    tags: [...(pack.tags ?? [])],
    tagsAr: [...(pack.tagsAr ?? [])],
    occasions: [...(pack.occasions ?? [])] as Occasion[],
    preview: pack.preview ?? `themes/${pack.themeId}/preview.webp`,
    palette: pack.palette,
    defaultFrameId: defFrame.id,
    frames: pack.frames.map((f) => ({
      id: f.id,
      name: {
        en: f.name.en ?? f.name.ar ?? f.id,
        ar: f.name.ar ?? f.name.en ?? f.id,
      },
      innerMargin: f.innerMargin,
      ...(f.default ? { default: true } : {}),
      ...(f.profile ? { profile: f.profile } : {}),
      ...(f.color ? { color: f.color } : {}),
      ...(f.accentColor ? { accentColor: f.accentColor } : {}),
      ...(f.matColor ? { matColor: f.matColor } : {}),
    })),
    spotlightColor: pack.lighting?.artworkSpot?.color ?? "#FFF6E8",
    layoutPreferences: pack.layoutPreferences ?? {
      preferredShapes: ["grid"],
      roomHeight: pack.layout?.roomHeight ?? 4.0,
      corridorWidth: pack.layout?.corridorWidth ?? 3.0,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "flat",
      outdoorFeel: pack.layout ? !pack.layout.indoor : false,
    },
  };
}

export function filterManifestEntries(
  entries: readonly ThemeManifestEntry[],
  options: {
    category: "all" | ThemeCategory;
    query: string;
    locale: Locale;
  },
): ThemeManifestEntry[] {
  const q = options.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (options.category !== "all" && entry.category !== options.category) {
      return false;
    }
    if (!q) return true;
    const hay = [
      entry.themeId,
      entry.name.en,
      entry.name.ar,
      entry.description.en,
      entry.description.ar,
      entry.category,
      ...entry.tags,
      ...(entry.tagsAr ?? []),
      ...entry.occasions,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

export const defaultThemeRegistry = new ThemePackRegistry();
