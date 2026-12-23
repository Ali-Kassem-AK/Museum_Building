import {
  THEME_MANIFEST,
  ThemePackSchema,
  type Occasion,
  type ThemeManifestEntry,
  type ThemePack,
} from "@our-museum/shared";
import { defaultThemeRegistry } from "../themes/runtime/registry.js";

/**
 * Phase 9 Manifest-Backed Theme Catalog Compatibility Layer.
 *
 * Full theme packs live in `apps/web/src/themes/packs/<theme-id>/theme.json` and
 * load lazily via `defaultThemeLoader.loadTheme(themeId)`.
 * This module serves tiny build-time manifest metadata (`THEME_MANIFEST`) so picker
 * UIs and layout utilities NEVER eagerly bundle full pack JSONs, while preserving
 * 100% API compatibility for existing callers and Phase 4–8 unit tests.
 */

function manifestEntryToThemePack(entry: ThemeManifestEntry): ThemePack {
  const frames = entry.frames.map((f) => ({
    id: f.id,
    name: f.name,
    assetId: `asset_${f.id}`,
    innerMargin: f.innerMargin,
    ...(f.default ? { default: true } : {}),
    ...(f.profile ? { profile: f.profile } : {}),
    ...(f.color ? { color: f.color } : {}),
    ...(f.accentColor ? { accentColor: f.accentColor } : {}),
    ...(f.matColor ? { matColor: f.matColor } : {}),
  }));

  const frameAssets = frames.map((f) => ({
    id: f.assetId,
    type: "procedural" as const,
    path: `procedural/${f.id}`,
    source: "procedural" as const,
    license: "original" as const,
    status: "final" as const,
  }));

  return ThemePackSchema.parse({
    schemaVersion: "1.0.0",
    themeId: entry.themeId,
    version: entry.version,
    name: entry.name,
    description: entry.description,
    category: entry.category,
    tags: entry.tags,
    tagsAr: entry.tagsAr,
    occasions: entry.occasions as Occasion[],
    previewAssetId: "preview",
    preview: entry.preview,
    palette: {
      primary: entry.palette.primary,
      secondary: entry.palette.secondary,
      accent: entry.palette.accent,
      wall: entry.palette.wall,
      floor: entry.palette.floor,
      ceiling: entry.palette.ceiling,
      text: entry.palette.text ?? "#1D1B19",
      background: entry.palette.background ?? entry.palette.wall,
    },
    lighting: {
      ambient: { color: "#FFF8F0", intensity: 0.72 },
      key: { color: "#FFF2DC", intensity: 0.85, direction: [-0.35, -1, -0.35], castShadows: false },
      artworkSpot: { color: entry.spotlightColor || "#FFF6E8", intensity: 2.1, angleDeg: 38, penumbra: 0.6 },
    },
    skybox: {
      type: "gradient",
      colorTop: entry.palette.ceiling,
      colorBottom: entry.palette.background ?? entry.palette.wall,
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
    frames,
    props: [
      {
        id: "prop_bench",
        kind: "bench",
        assetId: "prop_bench",
        placement: "centerOfRoom",
        density: 0.6,
        roomKinds: ["gallery", "hall"],
      },
    ],
    fonts: {
      heading: "Fraunces",
      body: "Inter",
      arabicHeading: "Amiri",
      arabicBody: "IBM Plex Sans Arabic",
    },
    layoutPreferences: entry.layoutPreferences,
    budgets: {
      maxTriangles: 120000,
      maxTextureMemoryMB: 96,
      maxDownloadMB: 0.35,
      maxDrawCalls: 120,
    },
    assets: [
      {
        id: "preview",
        type: "webp",
        path: entry.preview,
        source: "file",
        license: "original",
        status: "final",
      },
      { id: "kit_wall", type: "procedural", path: "procedural/wall", source: "procedural", license: "original", status: "final" },
      { id: "kit_floor", type: "procedural", path: "procedural/floor", source: "procedural", license: "original", status: "final" },
      { id: "kit_ceiling", type: "procedural", path: "procedural/ceiling", source: "procedural", license: "original", status: "final" },
      { id: "kit_door", type: "procedural", path: "procedural/door", source: "procedural", license: "original", status: "final" },
      { id: "kit_baseboard", type: "procedural", path: "procedural/baseboard", source: "procedural", license: "original", status: "final" },
      { id: "prop_bench", type: "procedural", path: "procedural/bench", source: "procedural", license: "original", status: "final" },
      { id: "kit_cinema", type: "procedural", path: "procedural/cinema", source: "procedural", license: "original", status: "final" },
      ...frameAssets,
    ],
  });
}

export const CREATOR_THEME_CATALOG: readonly ThemePack[] = THEME_MANIFEST.map(
  manifestEntryToThemePack,
);

export function getThemeManifestById(themeId: string): ThemeManifestEntry {
  return defaultThemeRegistry.getManifestEntryOrFallback(themeId);
}

export function getThemePackById(themeId: string): ThemePack {
  const existing = CREATOR_THEME_CATALOG.find((t) => t.themeId === themeId);
  if (existing) return existing;
  const dynamicEntry = defaultThemeRegistry.getManifestEntry(themeId);
  if (dynamicEntry) return manifestEntryToThemePack(dynamicEntry);
  return (
    CREATOR_THEME_CATALOG.find((t) => t.themeId === "white-cube") ??
    CREATOR_THEME_CATALOG[0]!
  );
}

const OCCASION_KEYWORDS: ReadonlyArray<{ occasion: Occasion; keywords: readonly string[] }> = [
  { occasion: "valentine", keywords: ["valentine", "love", "girlfriend", "boyfriend", "wife", "husband", "romantic", "حب", "حبيبتي", "حبيبي", "فالنتاين", "رومانسي"] },
  { occasion: "anniversary", keywords: ["anniversary", "year together", "years together", "ذكرى", "سنوية", "زواجنا"] },
  { occasion: "birthday", keywords: ["birthday", "bday", "born", "ميلاد", "عيد ميلاد"] },
  { occasion: "wedding", keywords: ["wedding", "bride", "groom", "married", "زفاف", "فرح", "عرس"] },
  { occasion: "graduation", keywords: ["graduation", "graduate", "university", "college", "تخرج", "جامعة"] },
  { occasion: "ramadan", keywords: ["ramadan", "رمضان", "فانوس", "فوانيس"] },
  { occasion: "eid", keywords: ["eid", "عيد", "عيد مبارك"] },
  { occasion: "christmas", keywords: ["christmas", "xmas", "winter", "كريسماس", "شتاء"] },
  { occasion: "newyear", keywords: ["new year", "2026", "2027", "سنة جديدة", "عام جديد"] },
  { occasion: "missYou", keywords: ["miss you", "far apart", "long distance", "وحشتيني", "اشتقت"] },
];

export interface ThemeSuggestionMatch {
  themeId: string;
  matchedOccasion: Occasion | null;
  score: number;
}

/**
 * Pure rule-based keyword matcher driven strictly by pack metadata (occasions, EN tags, AR tags).
 * Never hardcodes theme IDs; supports newly added packs automatically.
 */
export function suggestThemesFromPurpose(
  purposeText: string,
  catalog: ReadonlyArray<{
    themeId: string;
    occasions?: readonly string[];
    tags?: readonly string[];
    tagsAr?: readonly string[];
  }> = THEME_MANIFEST,
): ThemeSuggestionMatch[] {
  const normalized = purposeText.trim().toLowerCase();
  if (normalized.length < 2) return [];

  const detectedOccasions = new Set<Occasion>();
  for (const rule of OCCASION_KEYWORDS) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      detectedOccasions.add(rule.occasion);
    }
  }

  const matches: ThemeSuggestionMatch[] = [];
  for (const pack of catalog) {
    let score = 0;
    let matchedOccasion: Occasion | null = null;
    for (const occ of pack.occasions ?? []) {
      if (detectedOccasions.has(occ as Occasion)) {
        score += 3;
        matchedOccasion ??= occ as Occasion;
      }
    }
    for (const tag of pack.tags ?? []) {
      if (tag.length >= 2 && normalized.includes(tag.toLowerCase())) {
        score += 2;
      }
    }
    for (const tagAr of pack.tagsAr ?? []) {
      if (tagAr.length >= 2 && normalized.includes(tagAr.toLowerCase())) {
        score += 2;
      }
    }
    if (score > 0) {
      matches.push({ themeId: pack.themeId, matchedOccasion, score });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.themeId.localeCompare(b.themeId));
  return matches.slice(0, 3);
}
