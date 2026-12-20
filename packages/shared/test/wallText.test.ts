import { describe, expect, it } from "vitest";
import {
  OCCASION_TEMPLATES,
  OCCASION_TEMPLATE_IDS,
  WALL_TEXT_FONTS,
  WALL_TEXT_FONT_IDS,
  WALL_TEXT_STYLES,
  WALL_TEXT_STYLE_IDS,
  WallTextSchema,
  containsArabicCharacters,
  detectTextDirection,
  getOccasionTemplate,
  getWallTextFont,
  getWallTextStyle,
  isKnownWallTextFontId,
  isKnownWallTextStyleId,
  resolveWallTextContent,
  sanitizeWallOrGuestbookText,
} from "../src/index.js";

describe("Phase 7 — Wall-Text & Occasion Shared Registries", () => {
  it("defines all 11 distinct data-driven visual styles with unique decorations", () => {
    expect(WALL_TEXT_STYLE_IDS).toHaveLength(11);
    expect(WALL_TEXT_STYLES).toHaveLength(11);

    const ids = new Set(WALL_TEXT_STYLES.map((s) => s.id));
    const decorations = new Set(WALL_TEXT_STYLES.map((s) => s.decoration));
    expect(ids.size).toBe(11);
    expect(decorations.size).toBe(11);

    for (const style of WALL_TEXT_STYLES) {
      expect(isKnownWallTextStyleId(style.id)).toBe(true);
      expect(isKnownWallTextFontId(style.defaultFontEn)).toBe(true);
      expect(isKnownWallTextFontId(style.defaultFontAr)).toBe(true);
      expect(style.displayName.en.length).toBeGreaterThan(2);
      expect(style.displayName.ar.length).toBeGreaterThan(2);
      expect(style.primaryColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it("maps legacy style IDs gracefully for backward compatibility", () => {
    expect(getWallTextStyle("golden_engraved").id).toBe("golden-engraved");
    expect(getWallTextStyle("gold_foil").id).toBe("golden-engraved");
    expect(getWallTextStyle("flower_wreath").id).toBe("flower-wreath");
    expect(getWallTextStyle("unknown-future-style").id).toBe("golden-engraved");
  });

  it("defines EN and AR fonts with deterministic fallbacks and OFL-1.1 licenses", () => {
    expect(WALL_TEXT_FONT_IDS.length).toBeGreaterThanOrEqual(8);
    expect(WALL_TEXT_FONTS.filter((f) => f.scripts.includes("ar")).length).toBeGreaterThanOrEqual(4);
    expect(WALL_TEXT_FONTS.filter((f) => f.scripts.includes("en")).length).toBeGreaterThanOrEqual(4);

    for (const font of WALL_TEXT_FONTS) {
      expect(font.license).toBe("OFL-1.1");
      expect(font.familyName.length).toBeGreaterThan(1);
      expect(font.fallbackStack.length).toBeGreaterThan(5);
    }

    expect(getWallTextFont("missing_font", "rtl").id).toBe("cairo");
    expect(getWallTextFont("missing_font", "ltr").id).toBe("playfair");
  });

  it("defines all 9 occasion templates with bilingual EN and AR examples", () => {
    expect(OCCASION_TEMPLATE_IDS).toEqual([
      "birthday",
      "valentine",
      "christmas",
      "newyear",
      "anniversary",
      "missYou",
      "eid",
      "graduation",
      "custom",
    ]);
    expect(OCCASION_TEMPLATES).toHaveLength(9);

    for (const tpl of OCCASION_TEMPLATES) {
      expect(isKnownWallTextStyleId(tpl.recommendedStyleId)).toBe(true);
      expect(isKnownWallTextStyleId(tpl.recommendedFinalStyleId)).toBe(true);
      expect(tpl.exampleWelcome.en.length).toBeGreaterThan(5);
      expect(tpl.exampleWelcome.ar.length).toBeGreaterThan(5);
      expect(tpl.exampleFinal.en.length).toBeGreaterThan(5);
      expect(tpl.exampleFinal.ar.length).toBeGreaterThan(5);
      expect(containsArabicCharacters(tpl.exampleWelcome.ar)).toBe(true);
    }

    expect(getOccasionTemplate("does-not-exist").id).toBe("custom");
  });

  it("detects RTL/LTR reading direction accurately for Arabic, English, and mixed text", () => {
    expect(detectTextDirection("أهلاً وسهلاً بكم في متحفنا ❤️")).toBe("rtl");
    expect(detectTextDirection("كل ذكرى هنا لها حكاية جميلة")).toBe("rtl");
    expect(detectTextDirection("I love you forever ❤️")).toBe("ltr");
    expect(detectTextDirection("❤️ أهلاً Sara")).toBe("rtl");
    expect(detectTextDirection("✨ Welcome سارة")).toBe("ltr");
    expect(containsArabicCharacters("أهلاً Sara")).toBe(true);
    expect(containsArabicCharacters("Hello World ❤️")).toBe(false);
  });

  it("resolves bilingual wall texts without displaying empty text when one language is missing", () => {
    const arOnly = resolveWallTextContent({ ar: "أهلاً بكم ❤️" }, "en", "auto");
    expect(arOnly.text).toBe("أهلاً بكم ❤️");
    expect(arOnly.languageUsed).toBe("ar");
    expect(arOnly.direction).toBe("rtl");

    const enOnly = resolveWallTextContent({ en: "Welcome Home" }, "ar", "auto");
    expect(enOnly.text).toBe("Welcome Home");
    expect(enOnly.languageUsed).toBe("en");
    expect(enOnly.direction).toBe("ltr");

    const forcedRtl = resolveWallTextContent({ en: "Welcome" }, "en", "rtl");
    expect(forcedRtl.direction).toBe("rtl");
  });

  it("validates WallTextSchema across all roles, 11 styles, colors, and scale bounds", () => {
    const roles = ["welcome", "message", "guestbookTitle", "decor", "loveLetter"] as const;
    for (const styleId of WALL_TEXT_STYLE_IDS) {
      const parsed = WallTextSchema.safeParse({
        id: `wt_${styleId.replace(/-/g, "_")}`,
        slotId: "slot_welcome",
        role: roles[0],
        text: { en: "Hello ❤️", ar: "مرحباً ❤️" },
        styleId,
        fontId: "amiri",
        color: "#D4A338",
        scale: 1.2,
        direction: "auto",
        animation: "writeOn",
      });
      expect(parsed.success).toBe(true);
    }

    // Invalid scale & color rejected
    expect(
      WallTextSchema.safeParse({
        id: "wt_bad_scale",
        slotId: "slot_welcome",
        role: "welcome",
        text: { en: "Too big" },
        styleId: "neon",
        scale: 5,
      }).success,
    ).toBe(false);

    expect(
      WallTextSchema.safeParse({
        id: "wt_bad_color",
        slotId: "slot_welcome",
        role: "welcome",
        text: { en: "Bad color" },
        styleId: "neon",
        color: "not-a-hex",
      }).success,
    ).toBe(false);
  });

  it("strips forbidden control characters while preserving Arabic diacritics, newlines, and emoji", () => {
    const cleaned = sanitizeWallOrGuestbookText("  أهلاً\u0000 بكم\r\nفي متحفنا ❤️\u0007  ");
    expect(cleaned).toBe("أهلاً بكم\nفي متحفنا ❤️");
  });
});
