import { afterEach, describe, expect, it } from "vitest";
import {
  AVATAR_FEMALE_HAIR_STYLE_IDS,
  AVATAR_FEMALE_OUTFIT_IDS,
  AVATAR_HAIR_COLORS,
  AVATAR_MALE_HAIR_STYLE_IDS,
  AVATAR_MALE_OUTFIT_IDS,
  AVATAR_OUTFIT_COLORS,
  AVATAR_PRESETS,
  AVATAR_SKIN_TONES,
  createAvatarFromPreset,
  resolveAvatarAppearance,
} from "@our-museum/shared";
import {
  clearAvatarGeometryCache,
  getAvatarProportions,
  getOrBuildAvatarGeometries,
} from "../src/avatar/avatarGeometry.js";
import {
  createInitialCreatorDraft,
  sanitizeLoadedDraft,
} from "../src/creator/creatorDraft.js";

describe("Phase 9 Stylized 3D Avatar Geometry & Persistence (Sections 7.1–7.5)", () => {
  afterEach(() => {
    clearAvatarGeometryCache();
  });

  it("matches prescribed figurine heights (male 1.70 m, female 1.66 m)", () => {
    expect(getAvatarProportions("male").totalHeight).toBe(1.7);
    expect(getAvatarProportions("female").totalHeight).toBe(1.66);
  });

  it("builds all 12 presets within hard <= 12 draw calls and <= 4,000 triangles budgets", () => {
    for (const preset of AVATAR_PRESETS) {
      const appearance = createAvatarFromPreset(preset.id);
      const built = getOrBuildAvatarGeometries(appearance);
      expect(built.totalDrawCalls).toBeLessThanOrEqual(12);
      expect(built.totalTriangles).toBeGreaterThan(200);
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
      expect(built.head.getAttribute("color")).toBeDefined();
      expect(built.chest.getAttribute("color")).toBeDefined();
      expect(built.hips.getAttribute("color")).toBeDefined();
    }
  });

  it("builds every male and female hair style (including f-hijab) and every outfit with distinct vertex geometry", () => {
    const headTriCounts = new Set<number>();
    for (const hairStyleId of AVATAR_MALE_HAIR_STYLE_IDS) {
      const built = getOrBuildAvatarGeometries(
        resolveAvatarAppearance({ base: "male", hairStyleId }),
      );
      expect(built.totalDrawCalls).toBeLessThanOrEqual(12);
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
      headTriCounts.add(built.head.getAttribute("position").count);
    }
    for (const hairStyleId of AVATAR_FEMALE_HAIR_STYLE_IDS) {
      const built = getOrBuildAvatarGeometries(
        resolveAvatarAppearance({
          base: "female",
          hairStyleId,
          hijabColor: "#F2EEE6",
        }),
      );
      expect(built.totalDrawCalls).toBeLessThanOrEqual(12);
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
      headTriCounts.add(built.head.getAttribute("position").count);
    }
    // Hair styles produce geometrically varied silhouettes
    expect(headTriCounts.size).toBeGreaterThanOrEqual(6);

    for (const outfitId of AVATAR_MALE_OUTFIT_IDS) {
      const built = getOrBuildAvatarGeometries(
        resolveAvatarAppearance({ base: "male", outfitId }),
      );
      expect(built.totalDrawCalls).toBeLessThanOrEqual(12);
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
    }
    for (const outfitId of AVATAR_FEMALE_OUTFIT_IDS) {
      const built = getOrBuildAvatarGeometries(
        resolveAvatarAppearance({ base: "female", outfitId }),
      );
      expect(built.totalDrawCalls).toBeLessThanOrEqual(12);
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
    }
  });

  it("caches identical avatar appearances and evicts/disposes cleanly beyond LRU limit", () => {
    const a = createAvatarFromPreset("m-classic");
    const first = getOrBuildAvatarGeometries(a);
    const second = getOrBuildAvatarGeometries(a);
    expect(second).toBe(first);

    // Cycle through > 16 unique combinations to trigger LRU eviction without throwing
    for (let i = 0; i < 20; i += 1) {
      const skinTone = AVATAR_SKIN_TONES[i % AVATAR_SKIN_TONES.length]!;
      const hairColor = AVATAR_HAIR_COLORS[i % AVATAR_HAIR_COLORS.length]!;
      const outfitColor = AVATAR_OUTFIT_COLORS[i % AVATAR_OUTFIT_COLORS.length]!;
      const built = getOrBuildAvatarGeometries(
        resolveAvatarAppearance({ base: i % 2 === 0 ? "male" : "female", skinTone, hairColor, outfitColor }),
      );
      expect(built.totalTriangles).toBeLessThanOrEqual(4000);
    }
  });

  it("round-trips creator hostCharacter safely through sanitizeLoadedDraft", () => {
    const draft = createInitialCreatorDraft(202640);
    draft.hostCharacter = {
      base: "male",
      presetId: "m-gallery-evening",
      skinTone: "#DDA87E",
      hairStyleId: "m-side-part",
      hairColor: "#141110",
      outfitId: "m-blazer",
      outfitColor: "#8E2F2F",
      displayName: "Ali",
    };

    const restored = sanitizeLoadedDraft({
      ...draft,
      hostCharacter: { ...draft.hostCharacter, rogueField: "strip-me" },
    });
    expect(restored?.hostCharacter).toEqual(draft.hostCharacter);
    expect("rogueField" in (restored?.hostCharacter ?? {})).toBe(false);
  });
});
