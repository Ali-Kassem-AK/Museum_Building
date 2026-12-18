import type { LocalizedText, ThemePack } from "@our-museum/shared";

export type ThemeFrameEntry = ThemePack["frames"][number];

/**
 * Canonical Phase 3 frame style keys — data-driven definitions for all 6 required styles.
 */
export type FrameStyleKey =
  | "gold"
  | "wood"
  | "thinModern"
  | "floral"
  | "polaroid"
  | "none";

export interface FrameStyleDefinition {
  key: FrameStyleKey;
  /** Canonical schema-compatible frameStyleId (matches @our-museum/shared IdSchema). */
  id: string;
  /** Aliases recognized from ThemePack.frames or artwork.frameStyleId overrides. */
  aliases: readonly string[];
  label: LocalizedText;
  /** Outer molding border width on left, right, top (meters). 0 for frameless ("none"). */
  borderWidth: number;
  /** Bottom border width (meters). Larger for Polaroid instant-photo chin. */
  bottomBorderWidth: number;
  /** Inner mat margin around the artwork image (meters). */
  matMargin: number;
  /** Additional bottom mat margin for Polaroid caption space (meters). */
  matBottomExtra: number;
  /** Physical extrusion depth off the wall (meters). */
  depth: number;
  /** Primary molding material color. */
  frameColor: string;
  /** Secondary trim / inner lip / corner accent color (optional). */
  accentColor?: string;
  /** Default mat / paper backing color (overridable via artwork.matColor). */
  defaultMatColor: string;
  roughness: number;
  metalness: number;
  /** Whether to place small decorative corner medallions (floral / ornate gold). */
  cornerStyle: "none" | "goldCorner" | "floralMedallion";
  /** Whether frame has visible outer molding bars. */
  hasOuterBars: boolean;
}

export const FRAME_STYLE_CATALOG: Readonly<Record<FrameStyleKey, FrameStyleDefinition>> = {
  gold: {
    key: "gold",
    id: "frame_gold",
    aliases: ["frame_gold", "gold", "ornate_gold", "frame_gold_ornate", "classic_gold"],
    label: { en: "Classic Gold", ar: "إطار ذهبي كلاسيكي" },
    borderWidth: 0.068,
    bottomBorderWidth: 0.068,
    matMargin: 0.042,
    matBottomExtra: 0,
    depth: 0.046,
    frameColor: "#CFA349",
    accentColor: "#E8C97A",
    defaultMatColor: "#FBF5E8",
    roughness: 0.34,
    metalness: 0.68,
    cornerStyle: "goldCorner",
    hasOuterBars: true,
  },
  wood: {
    key: "wood",
    id: "frame_wood_thin",
    aliases: ["frame_wood_thin", "frame_wood", "wood", "soft_wood", "oak"],
    label: { en: "Soft Wood", ar: "خشب ناعم" },
    borderWidth: 0.052,
    bottomBorderWidth: 0.052,
    matMargin: 0.036,
    matBottomExtra: 0,
    depth: 0.036,
    frameColor: "#B7885E",
    accentColor: "#9A6E47",
    defaultMatColor: "#FAF4EE",
    roughness: 0.65,
    metalness: 0.04,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  thinModern: {
    key: "thinModern",
    id: "frame_thin_modern",
    aliases: ["frame_thin_modern", "frame_modern", "thin_modern", "thinModern", "modern", "minimal"],
    label: { en: "Thin Modern", ar: "إطار عصري رفيع" },
    borderWidth: 0.022,
    bottomBorderWidth: 0.022,
    matMargin: 0.028,
    matBottomExtra: 0,
    depth: 0.028,
    frameColor: "#2C272E",
    accentColor: "#463F49",
    defaultMatColor: "#FFFFFF",
    roughness: 0.42,
    metalness: 0.24,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  floral: {
    key: "floral",
    id: "frame_floral",
    aliases: ["frame_floral", "floral", "blossom", "flower"],
    label: { en: "Blossom Floral", ar: "إطار الأزهار" },
    borderWidth: 0.062,
    bottomBorderWidth: 0.062,
    matMargin: 0.048,
    matBottomExtra: 0,
    depth: 0.038,
    frameColor: "#E49AB0",
    accentColor: "#F9D6E2",
    defaultMatColor: "#FFF7FA",
    roughness: 0.56,
    metalness: 0.06,
    cornerStyle: "floralMedallion",
    hasOuterBars: true,
  },
  polaroid: {
    key: "polaroid",
    id: "frame_polaroid",
    aliases: ["frame_polaroid", "polaroid", "instant"],
    label: { en: "Polaroid", ar: "بولارويد" },
    borderWidth: 0.044,
    bottomBorderWidth: 0.044,
    matMargin: 0.012,
    matBottomExtra: 0.145,
    depth: 0.018,
    frameColor: "#FCFBF8",
    accentColor: "#EFEAE2",
    defaultMatColor: "#FCFBF8",
    roughness: 0.78,
    metalness: 0.0,
    cornerStyle: "none",
    hasOuterBars: true,
  },
  none: {
    key: "none",
    id: "frame_none",
    aliases: ["frame_none", "none", "frameless"],
    label: { en: "Frameless", ar: "بدون إطار" },
    borderWidth: 0,
    bottomBorderWidth: 0,
    matMargin: 0,
    matBottomExtra: 0,
    depth: 0.016,
    frameColor: "#E6DCE0",
    defaultMatColor: "#FFFFFF",
    roughness: 0.85,
    metalness: 0.0,
    cornerStyle: "none",
    hasOuterBars: false,
  },
};

export const ALL_FRAME_STYLE_KEYS: readonly FrameStyleKey[] = [
  "gold",
  "wood",
  "thinModern",
  "floral",
  "polaroid",
  "none",
];

const ALIAS_TO_KEY = new Map<string, FrameStyleKey>();
for (const key of ALL_FRAME_STYLE_KEYS) {
  const def = FRAME_STYLE_CATALOG[key];
  ALIAS_TO_KEY.set(key.toLowerCase(), key);
  ALIAS_TO_KEY.set(def.id.toLowerCase(), key);
  for (const alias of def.aliases) {
    ALIAS_TO_KEY.set(alias.toLowerCase(), key);
  }
}

export interface ResolvedFrameStyle extends FrameStyleDefinition {
  /** Resolved mat color (artwork.matColor override or style default). */
  matColor: string;
}

/**
 * Resolves a schema frameStyleId or short name into one of the 6 data-driven frame definitions.
 */
export function resolveFrameStyleKey(styleId: string | undefined | null): FrameStyleKey | null {
  if (!styleId) return null;
  const direct = ALIAS_TO_KEY.get(styleId.trim().toLowerCase());
  if (direct) return direct;
  // Substring fallback for custom theme frame ids like "frame_gold_baroque" or "frame_wood_dark"
  const lower = styleId.toLowerCase();
  if (lower.includes("none") || lower.includes("frameless")) return "none";
  if (lower.includes("polaroid") || lower.includes("instant")) return "polaroid";
  if (lower.includes("floral") || lower.includes("flower") || lower.includes("blossom")) return "floral";
  if (lower.includes("gold") || lower.includes("brass") || lower.includes("gilt")) return "gold";
  if (lower.includes("modern") || lower.includes("thin") || lower.includes("minimal")) return "thinModern";
  if (lower.includes("wood") || lower.includes("oak") || lower.includes("walnut")) return "wood";
  return null;
}

/**
 * Resolves the effective frame style for an artwork using:
 * 1. Per-artwork `artworkFrameStyleId` override (if provided and valid)
 * 2. Theme default frame (`themeFrames.find(f => f.default)`) or explicit `themeDefaultFrameId`
 * 3. Fallback to "wood"
 * Also applies theme `innerMargin` when matching a theme frame entry, and `matColorOverride`.
 */
export function resolveArtworkFrameStyle(options: {
  artworkFrameStyleId?: string;
  artworkMatColor?: string;
  themeFrames?: readonly ThemeFrameEntry[];
  themeDefaultFrameId?: string;
}): ResolvedFrameStyle {
  const { artworkFrameStyleId, artworkMatColor, themeFrames, themeDefaultFrameId } = options;

  const themeDefaultEntry = themeFrames?.find((f) => f.default === true);
  const effectiveId =
    artworkFrameStyleId ?? themeDefaultEntry?.id ?? themeDefaultFrameId ?? "frame_wood_thin";

  const key = resolveFrameStyleKey(effectiveId) ?? "wood";
  const base = FRAME_STYLE_CATALOG[key];

  // Respect theme innerMargin when the chosen frame id matches a theme frame entry (except frameless)
  const matchingThemeFrame = themeFrames?.find(
    (f) => f.id.toLowerCase() === effectiveId.toLowerCase(),
  );
  const matMargin =
    key === "none"
      ? 0
      : matchingThemeFrame !== undefined && key !== "polaroid"
        ? Math.max(0, Math.min(0.12, matchingThemeFrame.innerMargin))
        : base.matMargin;

  return {
    ...base,
    matMargin,
    matColor: artworkMatColor ?? base.defaultMatColor,
  };
}
