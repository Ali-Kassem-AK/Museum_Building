import { z } from "zod";

/**
 * Phase 9 — Stylized Avatar Contract (`@our-museum/shared`).
 *
 * Single source of truth for avatar bases, skin tones, hair colors, outfit colors,
 * hair styles (including `f-hijab`), outfits, presets, derived harmonious neutrals,
 * strict Zod validation, unknown-key stripping, and legacy base-only defaults.
 */

export const AVATAR_BASES = ["male", "female"] as const;
export type AvatarBase = (typeof AVATAR_BASES)[number];

export const AVATAR_DISPLAY_NAME_MAX = 24;

export interface AvatarColorOption<T extends string = string> {
  readonly hex: T;
  readonly name: { readonly en: string; readonly ar: string };
}

export interface AvatarStyleOption<T extends string = string> {
  readonly id: T;
  readonly base: AvatarBase;
  readonly name: { readonly en: string; readonly ar: string };
  /** True when this style uses the outfit color picker for its own color (e.g. `f-hijab`). */
  readonly usesOutfitColorPicker?: boolean;
}

export const AVATAR_SKIN_TONES = [
  "#F6D9C4",
  "#EBC2A0",
  "#DDA87E",
  "#C68B62",
  "#A86F4C",
  "#8A5538",
  "#6B3F2A",
  "#4A2C1E",
] as const;
export type AvatarSkinTone = (typeof AVATAR_SKIN_TONES)[number];

export const AVATAR_SKIN_OPTIONS: readonly AvatarColorOption<AvatarSkinTone>[] = [
  { hex: "#F6D9C4", name: { en: "Porcelain", ar: "فاتح جدًا" } },
  { hex: "#EBC2A0", name: { en: "Ivory", ar: "فاتح" } },
  { hex: "#DDA87E", name: { en: "Warm sand", ar: "حنطي فاتح" } },
  { hex: "#C68B62", name: { en: "Golden tan", ar: "حنطي" } },
  { hex: "#A86F4C", name: { en: "Caramel", ar: "قمحي دافئ" } },
  { hex: "#8A5538", name: { en: "Chestnut", ar: "أسمر دافئ" } },
  { hex: "#6B3F2A", name: { en: "Umber", ar: "أسمر غامق" } },
  { hex: "#4A2C1E", name: { en: "Espresso", ar: "داكن" } },
] as const;

export const AVATAR_HAIR_COLORS = [
  "#141110",
  "#2E1F16",
  "#5A3A24",
  "#8A5A32",
  "#B98B4E",
  "#D9BE86",
  "#8E3B22",
  "#9A9790",
] as const;
export type AvatarHairColor = (typeof AVATAR_HAIR_COLORS)[number];

export const AVATAR_HAIR_COLOR_OPTIONS: readonly AvatarColorOption<AvatarHairColor>[] = [
  { hex: "#141110", name: { en: "Black", ar: "أسود" } },
  { hex: "#2E1F16", name: { en: "Dark brown", ar: "بني داكن" } },
  { hex: "#5A3A24", name: { en: "Brown", ar: "بني" } },
  { hex: "#8A5A32", name: { en: "Chestnut", ar: "كستنائي" } },
  { hex: "#B98B4E", name: { en: "Honey", ar: "عسلي" } },
  { hex: "#D9BE86", name: { en: "Blonde", ar: "أشقر" } },
  { hex: "#8E3B22", name: { en: "Auburn", ar: "نحاسي" } },
  { hex: "#9A9790", name: { en: "Grey", ar: "رمادي" } },
] as const;

export const AVATAR_OUTFIT_COLORS = [
  "#1D1B19",
  "#F2EEE6",
  "#8E2F2F",
  "#2F4B6E",
  "#3F5E4A",
  "#B07D3A",
  "#6D5A7E",
  "#A8626A",
  "#5C6B73",
  "#C9B79C",
] as const;
export type AvatarOutfitColor = (typeof AVATAR_OUTFIT_COLORS)[number];

export const AVATAR_OUTFIT_COLOR_OPTIONS: readonly AvatarColorOption<AvatarOutfitColor>[] = [
  { hex: "#1D1B19", name: { en: "Charcoal", ar: "فحمي" } },
  { hex: "#F2EEE6", name: { en: "Ivory", ar: "عاجي" } },
  { hex: "#8E2F2F", name: { en: "Oxblood", ar: "عنابي" } },
  { hex: "#2F4B6E", name: { en: "Slate blue", ar: "أزرق رمادي" } },
  { hex: "#3F5E4A", name: { en: "Deep sage", ar: "مريمي داكن" } },
  { hex: "#B07D3A", name: { en: "Ochre", ar: "مغرة ذهبية" } },
  { hex: "#6D5A7E", name: { en: "Plum", ar: "بنفسجي هادئ" } },
  { hex: "#A8626A", name: { en: "Dusty rose", ar: "وردي ترابي" } },
  { hex: "#5C6B73", name: { en: "Steel", ar: "رمادي فولاذي" } },
  { hex: "#C9B79C", name: { en: "Sand", ar: "رملي" } },
] as const;

export const AVATAR_MALE_HAIR_STYLE_IDS = [
  "m-short-crop",
  "m-side-part",
  "m-curly",
  "m-waves-medium",
  "m-buzz",
] as const;
export type AvatarMaleHairStyleId = (typeof AVATAR_MALE_HAIR_STYLE_IDS)[number];

export const AVATAR_FEMALE_HAIR_STYLE_IDS = [
  "f-long-straight",
  "f-bob",
  "f-ponytail",
  "f-curly-full",
  "f-bun",
  "f-hijab",
] as const;
export type AvatarFemaleHairStyleId = (typeof AVATAR_FEMALE_HAIR_STYLE_IDS)[number];

export const AVATAR_HAIR_STYLE_IDS = [
  ...AVATAR_MALE_HAIR_STYLE_IDS,
  ...AVATAR_FEMALE_HAIR_STYLE_IDS,
] as const;
export type AvatarHairStyleId = (typeof AVATAR_HAIR_STYLE_IDS)[number];

export const AVATAR_HAIR_STYLE_OPTIONS: readonly AvatarStyleOption<AvatarHairStyleId>[] = [
  { id: "m-short-crop", base: "male", name: { en: "Short crop", ar: "قصير مرتّب" } },
  { id: "m-side-part", base: "male", name: { en: "Side part", ar: "فرق جانبي" } },
  { id: "m-curly", base: "male", name: { en: "Curly", ar: "مجعّد" } },
  { id: "m-waves-medium", base: "male", name: { en: "Medium waves", ar: "متوسط مموّج" } },
  { id: "m-buzz", base: "male", name: { en: "Buzz", ar: "قصير جدًا" } },
  { id: "f-long-straight", base: "female", name: { en: "Long straight", ar: "طويل مفرود" } },
  { id: "f-bob", base: "female", name: { en: "Bob", ar: "قصير بوب" } },
  { id: "f-ponytail", base: "female", name: { en: "Ponytail", ar: "ذيل حصان" } },
  { id: "f-curly-full", base: "female", name: { en: "Full curls", ar: "مجعّد كثيف" } },
  { id: "f-bun", base: "female", name: { en: "High bun", ar: "كعكة مرفوعة" } },
  {
    id: "f-hijab",
    base: "female",
    name: { en: "Hijab", ar: "حجاب" },
    usesOutfitColorPicker: true,
  },
] as const;

export const AVATAR_MALE_OUTFIT_IDS = [
  "m-knit-trousers",
  "m-blazer",
  "m-shirt-rolled",
  "m-long-coat",
  "m-hoodie",
] as const;
export type AvatarMaleOutfitId = (typeof AVATAR_MALE_OUTFIT_IDS)[number];

export const AVATAR_FEMALE_OUTFIT_IDS = [
  "f-midi-dress",
  "f-blouse-trousers",
  "f-long-coat",
  "f-knit-skirt",
  "f-abaya-modern",
] as const;
export type AvatarFemaleOutfitId = (typeof AVATAR_FEMALE_OUTFIT_IDS)[number];

export const AVATAR_OUTFIT_IDS = [
  ...AVATAR_MALE_OUTFIT_IDS,
  ...AVATAR_FEMALE_OUTFIT_IDS,
] as const;
export type AvatarOutfitId = (typeof AVATAR_OUTFIT_IDS)[number];

export const AVATAR_OUTFIT_OPTIONS: readonly AvatarStyleOption<AvatarOutfitId>[] = [
  { id: "m-knit-trousers", base: "male", name: { en: "Crew sweater", ar: "كنزة صوفية" } },
  { id: "m-blazer", base: "male", name: { en: "Open blazer", ar: "سترة مفتوحة" } },
  { id: "m-shirt-rolled", base: "male", name: { en: "Rolled shirt", ar: "قميص مطوي الكمين" } },
  { id: "m-long-coat", base: "male", name: { en: "Long coat", ar: "معطف طويل" } },
  { id: "m-hoodie", base: "male", name: { en: "Hoodie", ar: "هودي" } },
  { id: "f-midi-dress", base: "female", name: { en: "Midi dress", ar: "فستان متوسط" } },
  { id: "f-blouse-trousers", base: "female", name: { en: "Blouse and trousers", ar: "بلوزة وبنطال" } },
  { id: "f-long-coat", base: "female", name: { en: "Long coat", ar: "معطف طويل" } },
  { id: "f-knit-skirt", base: "female", name: { en: "Knit and skirt", ar: "كنزة وتنورة" } },
  { id: "f-abaya-modern", base: "female", name: { en: "Modern abaya", ar: "عباءة عصرية" } },
] as const;

export const AVATAR_MALE_PRESET_IDS = [
  "m-gallery-evening",
  "m-weekend",
  "m-classic",
  "m-soft",
  "m-bold",
  "m-winter",
] as const;
export type AvatarMalePresetId = (typeof AVATAR_MALE_PRESET_IDS)[number];

export const AVATAR_FEMALE_PRESET_IDS = [
  "f-gallery-evening",
  "f-weekend",
  "f-classic",
  "f-soft",
  "f-bold",
  "f-winter",
] as const;
export type AvatarFemalePresetId = (typeof AVATAR_FEMALE_PRESET_IDS)[number];

export const AVATAR_PRESET_IDS = [
  ...AVATAR_MALE_PRESET_IDS,
  ...AVATAR_FEMALE_PRESET_IDS,
] as const;
export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];

export const LEGACY_AVATAR_PRESET_IDS = ["boy_01", "girl_01"] as const;

export interface AvatarPresetDefinition {
  readonly id: AvatarPresetId;
  readonly base: AvatarBase;
  readonly name: { readonly en: string; readonly ar: string };
  readonly skinTone: AvatarSkinTone;
  readonly hairStyleId: AvatarHairStyleId;
  readonly hairColor: AvatarHairColor;
  readonly outfitId: AvatarOutfitId;
  readonly outfitColor: AvatarOutfitColor;
  readonly hijabColor?: AvatarOutfitColor;
}

export const AVATAR_PRESETS: readonly AvatarPresetDefinition[] = [
  // Male presets (6)
  {
    id: "m-gallery-evening",
    base: "male",
    name: { en: "Gallery evening", ar: "أمسية المعرض" },
    skinTone: "#DDA87E",
    hairStyleId: "m-side-part",
    hairColor: "#141110",
    outfitId: "m-blazer",
    outfitColor: "#1D1B19",
  },
  {
    id: "m-weekend",
    base: "male",
    name: { en: "Weekend", ar: "عطلة نهاية الأسبوع" },
    skinTone: "#EBC2A0",
    hairStyleId: "m-waves-medium",
    hairColor: "#5A3A24",
    outfitId: "m-shirt-rolled",
    outfitColor: "#3F5E4A",
  },
  {
    id: "m-classic",
    base: "male",
    name: { en: "Classic", ar: "كلاسيكي" },
    skinTone: "#F6D9C4",
    hairStyleId: "m-short-crop",
    hairColor: "#2E1F16",
    outfitId: "m-knit-trousers",
    outfitColor: "#2F4B6E",
  },
  {
    id: "m-soft",
    base: "male",
    name: { en: "Soft", ar: "هادئ" },
    skinTone: "#C68B62",
    hairStyleId: "m-curly",
    hairColor: "#2E1F16",
    outfitId: "m-knit-trousers",
    outfitColor: "#C9B79C",
  },
  {
    id: "m-bold",
    base: "male",
    name: { en: "Bold", ar: "جريء" },
    skinTone: "#8A5538",
    hairStyleId: "m-buzz",
    hairColor: "#141110",
    outfitId: "m-hoodie",
    outfitColor: "#8E2F2F",
  },
  {
    id: "m-winter",
    base: "male",
    name: { en: "Winter", ar: "شتوي" },
    skinTone: "#EBC2A0",
    hairStyleId: "m-side-part",
    hairColor: "#8A5A32",
    outfitId: "m-long-coat",
    outfitColor: "#5C6B73",
  },
  // Female presets (6)
  {
    id: "f-gallery-evening",
    base: "female",
    name: { en: "Gallery evening", ar: "أمسية المعرض" },
    skinTone: "#DDA87E",
    hairStyleId: "f-bun",
    hairColor: "#141110",
    outfitId: "f-midi-dress",
    outfitColor: "#8E2F2F",
  },
  {
    id: "f-weekend",
    base: "female",
    name: { en: "Weekend", ar: "عطلة نهاية الأسبوع" },
    skinTone: "#EBC2A0",
    hairStyleId: "f-ponytail",
    hairColor: "#8A5A32",
    outfitId: "f-blouse-trousers",
    outfitColor: "#3F5E4A",
  },
  {
    id: "f-classic",
    base: "female",
    name: { en: "Classic", ar: "كلاسيكي" },
    skinTone: "#F6D9C4",
    hairStyleId: "f-long-straight",
    hairColor: "#5A3A24",
    outfitId: "f-midi-dress",
    outfitColor: "#A8626A",
  },
  {
    id: "f-soft",
    base: "female",
    name: { en: "Soft", ar: "هادئ" },
    skinTone: "#C68B62",
    hairStyleId: "f-bob",
    hairColor: "#2E1F16",
    outfitId: "f-knit-skirt",
    outfitColor: "#C9B79C",
  },
  {
    id: "f-bold",
    base: "female",
    name: { en: "Bold", ar: "جريء" },
    skinTone: "#8A5538",
    hairStyleId: "f-curly-full",
    hairColor: "#141110",
    outfitId: "f-blouse-trousers",
    outfitColor: "#6D5A7E",
  },
  {
    id: "f-winter",
    base: "female",
    name: { en: "Winter", ar: "شتوي" },
    skinTone: "#DDA87E",
    hairStyleId: "f-hijab",
    hairColor: "#2E1F16",
    outfitId: "f-long-coat",
    outfitColor: "#2F4B6E",
    hijabColor: "#F2EEE6",
  },
] as const;

export function sanitizeAvatarDisplayName(raw: string): string {
  let cleaned = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += raw[i]!;
    }
  }
  return cleaned.trim();
}

function makeHexEnumSchema<const T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (val) => (typeof val === "string" ? val.trim().toUpperCase() : val),
    z.enum(values),
  );
}

export const AvatarBaseSchema = z.enum(AVATAR_BASES);
export const AvatarSkinToneSchema = makeHexEnumSchema(AVATAR_SKIN_TONES);
export const AvatarHairColorSchema = makeHexEnumSchema(AVATAR_HAIR_COLORS);
export const AvatarOutfitColorSchema = makeHexEnumSchema(AVATAR_OUTFIT_COLORS);
export const AvatarHairStyleIdSchema = z.enum(AVATAR_HAIR_STYLE_IDS);
export const AvatarOutfitIdSchema = z.enum(AVATAR_OUTFIT_IDS);
export const AvatarPresetIdSchema = z.enum(AVATAR_PRESET_IDS);

export const AvatarDisplayNameSchema = z
  .string()
  .transform((val) => sanitizeAvatarDisplayName(val))
  .refine((val) => val.length <= AVATAR_DISPLAY_NAME_MAX, {
    message: `Display name must be at most ${AVATAR_DISPLAY_NAME_MAX} characters`,
  })
  .transform((val) => (val.length === 0 ? undefined : val));

/**
 * Strict Phase 9 avatar appearance schema for customizer persistence and realtime `profile` sync.
 * Enforces ID enums and palette-only hex colors, strips unknown keys, and sanitizes `displayName`.
 */
export const AvatarAppearanceSchema = z
  .object({
    base: AvatarBaseSchema,
    presetId: AvatarPresetIdSchema.optional(),
    skinTone: AvatarSkinToneSchema.optional(),
    hairStyleId: AvatarHairStyleIdSchema.optional(),
    hairColor: AvatarHairColorSchema.optional(),
    outfitId: AvatarOutfitIdSchema.optional(),
    outfitColor: AvatarOutfitColorSchema.optional(),
    hijabColor: AvatarOutfitColorSchema.optional(),
    displayName: AvatarDisplayNameSchema.optional(),
  })
  .strip();

export type AvatarAppearance = z.infer<typeof AvatarAppearanceSchema>;

/** Fully resolved appearance with every visual slot guaranteed compatible with `base`. */
export interface ResolvedAvatarAppearance {
  readonly base: AvatarBase;
  readonly presetId: AvatarPresetId;
  readonly skinTone: AvatarSkinTone;
  readonly hairStyleId: AvatarHairStyleId;
  readonly hairColor: AvatarHairColor;
  readonly outfitId: AvatarOutfitId;
  readonly outfitColor: AvatarOutfitColor;
  readonly hijabColor: AvatarOutfitColor;
  readonly displayName?: string;
}

export interface AvatarDerivedNeutrals {
  readonly trousers: string;
  readonly shoes: string;
  readonly innerTee: string;
  readonly trim: string;
}

export function getPresetsForBase(base: AvatarBase): readonly AvatarPresetDefinition[] {
  return AVATAR_PRESETS.filter((p) => p.base === base);
}

export function getHairStylesForBase(
  base: AvatarBase,
): readonly AvatarStyleOption<AvatarHairStyleId>[] {
  return AVATAR_HAIR_STYLE_OPTIONS.filter((h) => h.base === base);
}

export function getOutfitsForBase(
  base: AvatarBase,
): readonly AvatarStyleOption<AvatarOutfitId>[] {
  return AVATAR_OUTFIT_OPTIONS.filter((o) => o.base === base);
}

export function getDefaultAvatarAppearance(base: AvatarBase): ResolvedAvatarAppearance {
  const defaultId: AvatarPresetId = base === "female" ? "f-classic" : "m-classic";
  const preset = AVATAR_PRESETS.find((p) => p.id === defaultId) ?? AVATAR_PRESETS[0]!;
  return {
    base: preset.base,
    presetId: preset.id,
    skinTone: preset.skinTone,
    hairStyleId: preset.hairStyleId,
    hairColor: preset.hairColor,
    outfitId: preset.outfitId,
    outfitColor: preset.outfitColor,
    hijabColor: preset.hijabColor ?? preset.outfitColor,
  };
}

export function createAvatarFromPreset(
  presetId: AvatarPresetId,
  displayName?: string,
): ResolvedAvatarAppearance {
  const preset = AVATAR_PRESETS.find((p) => p.id === presetId) ?? AVATAR_PRESETS[0]!;
  const cleanName = displayName ? sanitizeAvatarDisplayName(displayName).slice(0, AVATAR_DISPLAY_NAME_MAX) : "";
  return {
    base: preset.base,
    presetId: preset.id,
    skinTone: preset.skinTone,
    hairStyleId: preset.hairStyleId,
    hairColor: preset.hairColor,
    outfitId: preset.outfitId,
    outfitColor: preset.outfitColor,
    hijabColor: preset.hijabColor ?? preset.outfitColor,
    ...(cleanName ? { displayName: cleanName } : {}),
  };
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/**
 * Resolves any partial, legacy (`{ base }`, `boy_01`/`girl_01`), or fully customized
 * avatar object into a safe, complete `ResolvedAvatarAppearance`.
 * Never throws and always enforces base-compatible hair/outfit IDs and palette colors.
 */
export function resolveAvatarAppearance(
  raw?: Partial<{
    base?: string;
    presetId?: string;
    skinTone?: string;
    hairStyleId?: string;
    hairColor?: string;
    outfitId?: string;
    outfitColor?: string;
    hijabColor?: string;
    displayName?: string;
  }> | null,
  fallbackBase: AvatarBase = "female",
): ResolvedAvatarAppearance {
  const base: AvatarBase =
    raw?.base === "male" || raw?.base === "female" ? raw.base : fallbackBase;

  const baseDefault = getDefaultAvatarAppearance(base);
  const presetsForBase = getPresetsForBase(base);
  const validPreset =
    typeof raw?.presetId === "string"
      ? presetsForBase.find((p) => p.id === raw.presetId)
      : undefined;

  const seed = validPreset
    ? {
        base,
        presetId: validPreset.id,
        skinTone: validPreset.skinTone,
        hairStyleId: validPreset.hairStyleId,
        hairColor: validPreset.hairColor,
        outfitId: validPreset.outfitId,
        outfitColor: validPreset.outfitColor,
        hijabColor: validPreset.hijabColor ?? validPreset.outfitColor,
      }
    : baseDefault;

  const hairIds = base === "male" ? AVATAR_MALE_HAIR_STYLE_IDS : AVATAR_FEMALE_HAIR_STYLE_IDS;
  const outfitIds = base === "male" ? AVATAR_MALE_OUTFIT_IDS : AVATAR_FEMALE_OUTFIT_IDS;

  const normSkin = typeof raw?.skinTone === "string" ? raw.skinTone.trim().toUpperCase() : "";
  const normHairColor =
    typeof raw?.hairColor === "string" ? raw.hairColor.trim().toUpperCase() : "";
  const normOutfitColor =
    typeof raw?.outfitColor === "string" ? raw.outfitColor.trim().toUpperCase() : "";
  const normHijabColor =
    typeof raw?.hijabColor === "string" ? raw.hijabColor.trim().toUpperCase() : "";

  const skinTone: AvatarSkinTone = isOneOf(AVATAR_SKIN_TONES, normSkin)
    ? normSkin
    : seed.skinTone;
  const hairStyleId: AvatarHairStyleId = isOneOf(hairIds, raw?.hairStyleId)
    ? raw.hairStyleId
    : seed.hairStyleId;
  const hairColor: AvatarHairColor = isOneOf(AVATAR_HAIR_COLORS, normHairColor)
    ? normHairColor
    : seed.hairColor;
  const outfitId: AvatarOutfitId = isOneOf(outfitIds, raw?.outfitId)
    ? raw.outfitId
    : seed.outfitId;
  const outfitColor: AvatarOutfitColor = isOneOf(AVATAR_OUTFIT_COLORS, normOutfitColor)
    ? normOutfitColor
    : seed.outfitColor;
  const hijabColor: AvatarOutfitColor = isOneOf(AVATAR_OUTFIT_COLORS, normHijabColor)
    ? normHijabColor
    : validPreset?.hijabColor ?? outfitColor;

  const cleanName =
    typeof raw?.displayName === "string"
      ? sanitizeAvatarDisplayName(raw.displayName).slice(0, AVATAR_DISPLAY_NAME_MAX)
      : "";

  return {
    base,
    presetId: seed.presetId,
    skinTone,
    hairStyleId,
    hairColor,
    outfitId,
    outfitColor,
    hijabColor,
    ...(cleanName ? { displayName: cleanName } : {}),
  };
}

/**
 * Derives fixed harmonious trouser, shoe, inner-tee, and subtle trim neutrals from the
 * chosen outfit and outfit color (Section 7.2).
 */
export function deriveAvatarNeutrals(
  outfitId: AvatarOutfitId,
  outfitColor: AvatarOutfitColor,
): AvatarDerivedNeutrals {
  const isLightOutfit = outfitColor === "#F2EEE6" || outfitColor === "#C9B79C";
  const isVeryDarkOutfit = outfitColor === "#1D1B19";
  const isWarmOutfit =
    outfitColor === "#8E2F2F" ||
    outfitColor === "#B07D3A" ||
    outfitColor === "#A8626A" ||
    outfitColor === "#C9B79C";

  let trousers = isVeryDarkOutfit
    ? "#2E2C29"
    : isLightOutfit
      ? "#3B3732"
      : isWarmOutfit
        ? "#37322D"
        : "#2F353C";

  if (outfitId === "f-knit-skirt") {
    trousers = isLightOutfit ? "#4A433B" : isVeryDarkOutfit ? "#3B3632" : "#EAE3D6";
  } else if (outfitId === "m-shirt-rolled" || outfitId === "f-blouse-trousers") {
    trousers = isLightOutfit ? "#3A3631" : isWarmOutfit ? "#3D3731" : "#343B42";
  }

  const shoes = isLightOutfit ? "#4A3A2E" : isWarmOutfit ? "#3A2C24" : "#242220";
  const innerTee = isLightOutfit ? "#555049" : "#F3EFE7";
  const trim = isVeryDarkOutfit ? "#46423D" : isLightOutfit ? "#C8C0B2" : "#E6DFD3";

  return { trousers, shoes, innerTee, trim };
}

/**
 * Switches base while keeping skin tone, hair color, outfit color, and displayName intact
 * and selecting the matching preset tier's hair style and outfit for the target base.
 */
export function switchAvatarBase(
  current: ResolvedAvatarAppearance,
  nextBase: AvatarBase,
): ResolvedAvatarAppearance {
  if (current.base === nextBase) return current;
  const presetSlug = current.presetId.slice(2); // e.g. "classic", "gallery-evening"
  const nextPresetId = `${nextBase === "male" ? "m" : "f"}-${presetSlug}` as AvatarPresetId;
  const matchingPreset =
    AVATAR_PRESETS.find((p) => p.id === nextPresetId) ??
    AVATAR_PRESETS.find((p) => p.id === (nextBase === "male" ? "m-classic" : "f-classic"))!;

  return {
    base: nextBase,
    presetId: matchingPreset.id,
    skinTone: current.skinTone,
    hairStyleId: matchingPreset.hairStyleId,
    hairColor: current.hairColor,
    outfitId: matchingPreset.outfitId,
    outfitColor: current.outfitColor,
    hijabColor: current.hijabColor,
    ...(current.displayName ? { displayName: current.displayName } : {}),
  };
}
