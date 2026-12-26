import { describe, expect, it } from "vitest";
import {
  AVATAR_DISPLAY_NAME_MAX,
  AVATAR_FEMALE_HAIR_STYLE_IDS,
  AVATAR_FEMALE_OUTFIT_IDS,
  AVATAR_HAIR_COLORS,
  AVATAR_MALE_HAIR_STYLE_IDS,
  AVATAR_MALE_OUTFIT_IDS,
  AVATAR_OUTFIT_COLORS,
  AVATAR_PRESETS,
  AVATAR_SKIN_TONES,
  AvatarAppearanceSchema,
  CharacterSchema,
  createAvatarFromPreset,
  deriveAvatarNeutrals,
  getDefaultAvatarAppearance,
  getHairStylesForBase,
  getOutfitsForBase,
  getPresetsForBase,
  resolveAvatarAppearance,
  switchAvatarBase,
} from "../src/index.js";

describe("Phase 9 Avatar schema & options catalog (Sections 7.2 & 7.5)", () => {
  it("exposes exact option counts and stable IDs for both bases", () => {
    expect(AVATAR_SKIN_TONES).toHaveLength(8);
    expect(AVATAR_HAIR_COLORS).toHaveLength(8);
    expect(AVATAR_OUTFIT_COLORS).toHaveLength(10);
    expect(AVATAR_MALE_HAIR_STYLE_IDS).toEqual([
      "m-short-crop",
      "m-side-part",
      "m-curly",
      "m-waves-medium",
      "m-buzz",
    ]);
    expect(AVATAR_FEMALE_HAIR_STYLE_IDS).toEqual([
      "f-long-straight",
      "f-bob",
      "f-ponytail",
      "f-curly-full",
      "f-bun",
      "f-hijab",
    ]);
    expect(AVATAR_MALE_OUTFIT_IDS).toEqual([
      "m-knit-trousers",
      "m-blazer",
      "m-shirt-rolled",
      "m-long-coat",
      "m-hoodie",
    ]);
    expect(AVATAR_FEMALE_OUTFIT_IDS).toEqual([
      "f-midi-dress",
      "f-blouse-trousers",
      "f-long-coat",
      "f-knit-skirt",
      "f-abaya-modern",
    ]);
    expect(getPresetsForBase("male")).toHaveLength(6);
    expect(getPresetsForBase("female")).toHaveLength(6);
    expect(getHairStylesForBase("male")).toHaveLength(5);
    expect(getHairStylesForBase("female")).toHaveLength(6);
    expect(getOutfitsForBase("male")).toHaveLength(5);
    expect(getOutfitsForBase("female")).toHaveLength(5);
  });

  it("provides all 6 named presets per base filling every appearance field", () => {
    const expectedNames = ["Gallery evening", "Weekend", "Classic", "Soft", "Bold", "Winter"];
    for (const base of ["male", "female"] as const) {
      const presets = getPresetsForBase(base);
      expect(presets.map((p) => p.name.en)).toEqual(expectedNames);
      for (const preset of presets) {
        expect(preset.name.ar.length).toBeGreaterThan(0);
        const created = createAvatarFromPreset(preset.id, "  Alex  ");
        expect(created.base).toBe(base);
        expect(created.displayName).toBe("Alex");
        expect(AvatarAppearanceSchema.safeParse(created).success).toBe(true);
      }
    }
  });

  it("enforces strict enums and palette-only colors, strips unknown keys, and sanitizes displayName", () => {
    const parsed = AvatarAppearanceSchema.parse({
      base: "female",
      presetId: "f-winter",
      skinTone: "#dda87e",
      hairStyleId: "f-hijab",
      hairColor: "#2e1f16",
      outfitId: "f-abaya-modern",
      outfitColor: "#2f4b6e",
      hijabColor: "#f2eee6",
      displayName: "  \u0007Nour\u0000 Al\u001f  ",
      injectedRole: "admin",
      extraField: 123,
    });
    expect(parsed.skinTone).toBe("#DDA87E");
    expect(parsed.hijabColor).toBe("#F2EEE6");
    expect(parsed.displayName).toBe("Nour Al");
    expect("injectedRole" in parsed).toBe(false);
    expect("extraField" in parsed).toBe(false);

    // Rejects arbitrary non-palette color
    expect(
      AvatarAppearanceSchema.safeParse({ base: "male", skinTone: "#123456" }).success,
    ).toBe(false);
    // Rejects unknown hair style ID
    expect(
      AvatarAppearanceSchema.safeParse({ base: "male", hairStyleId: "mohawk" }).success,
    ).toBe(false);
    // Rejects displayName > 24 chars
    expect(
      AvatarAppearanceSchema.safeParse({
        base: "male",
        displayName: "A".repeat(AVATAR_DISPLAY_NAME_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it("preserves backward compatibility with legacy base-only and boy_01/girl_01 documents", () => {
    expect(CharacterSchema.safeParse({ base: "male" }).success).toBe(true);
    expect(CharacterSchema.safeParse({ base: "female", presetId: "girl_01", displayName: "Sara" }).success).toBe(true);
    expect(CharacterSchema.safeParse({ base: "male", presetId: "boy_01", displayName: "Ahmed" }).success).toBe(true);

    const legacyMale = resolveAvatarAppearance({ base: "male" });
    expect(legacyMale).toEqual(getDefaultAvatarAppearance("male"));
    expect(legacyMale.outfitColor).toBe("#2F4B6E");

    const legacyFemale = resolveAvatarAppearance({ base: "female" });
    expect(legacyFemale).toEqual(getDefaultAvatarAppearance("female"));
    expect(legacyFemale.outfitColor).toBe("#A8626A");
  });

  it("derives harmonious neutrals and switches base cleanly while keeping colors and name", () => {
    const start = createAvatarFromPreset("f-gallery-evening", "Maya");
    const switched = switchAvatarBase(start, "male");
    expect(switched.base).toBe("male");
    expect(switched.skinTone).toBe(start.skinTone);
    expect(switched.hairColor).toBe(start.hairColor);
    expect(switched.outfitColor).toBe(start.outfitColor);
    expect(switched.displayName).toBe("Maya");
    expect(AVATAR_MALE_HAIR_STYLE_IDS).toContain(switched.hairStyleId);
    expect(AVATAR_MALE_OUTFIT_IDS).toContain(switched.outfitId);

    for (const preset of AVATAR_PRESETS) {
      const neutrals = deriveAvatarNeutrals(preset.outfitId, preset.outfitColor);
      expect(neutrals.trousers).toMatch(/^#[0-9A-F]{6}$/i);
      expect(neutrals.shoes).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });
});
