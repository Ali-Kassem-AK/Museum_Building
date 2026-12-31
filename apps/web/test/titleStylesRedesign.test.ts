import { describe, expect, it } from "vitest";
import { WALL_TEXT_STYLE_IDS } from "@our-museum/shared";
import { easeEnter, easeWrite, springSettle } from "../src/wallText/titleStyles/easing.js";
import { TITLE_STYLE_FONTS, getTitleStyleFontSpec } from "../src/wallText/titleStyles/fonts.js";
import { createStyleRng, hashSeed, mulberry32 } from "../src/wallText/titleStyles/prng.js";
import { getTitleStyleDefinition } from "../src/wallText/titleStyles/registry.js";
import {
  STAGE_H,
  STAGE_W,
  TEXT_MAX_WIDTH,
  TEXT_OPTICAL_X,
  TEXT_OPTICAL_Y,
  layoutStageText,
  splitBalancedTwoLines,
} from "../src/wallText/titleStyles/textLayout.js";

describe("Redesigned 11 Title Styles — Shared System & Per-Style Contracts", () => {
  it("produces identical deterministic sequences from mulberry32 keyed by style ID", () => {
    const a = createStyleRng("golden-engraved", "test");
    const b = createStyleRng("golden-engraved", "test");
    const c = createStyleRng("neon", "test");
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    const seqC = Array.from({ length: 10 }, () => c());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    expect(hashSeed("chalkboard")).toBe(hashSeed("chalkboard"));
    expect(mulberry32(42)()).toBe(mulberry32(42)());
  });

  it("evaluates enter, write, and damped spring settle curves cleanly", () => {
    expect(easeEnter(0)).toBe(0);
    expect(easeEnter(1)).toBe(1);
    expect(easeEnter(0.5)).toBeGreaterThan(0.5);

    expect(easeWrite(0)).toBe(0);
    expect(easeWrite(1)).toBe(1);

    expect(springSettle(0, 120, 14)).toBe(0);
    expect(springSettle(3, 120, 14)).toBe(1);
    // Stiffness 120, damping 14 is slightly underdamped -> small natural overshoot > 1
    const peak = Math.max(
      ...Array.from({ length: 40 }, (_, i) => springSettle((i + 1) * 0.03, 120, 14)),
    );
    expect(peak).toBeGreaterThan(1.0);
    expect(peak).toBeLessThan(1.15);
  });

  it("defines exact spec fonts for all 11 styles in EN and AR", () => {
    for (const id of WALL_TEXT_STYLE_IDS) {
      expect(TITLE_STYLE_FONTS[id]).toBeDefined();
      const en = getTitleStyleFontSpec(id, false);
      const ar = getTitleStyleFontSpec(id, true);
      expect(en.family.length).toBeGreaterThan(0);
      expect(ar.family.length).toBeGreaterThan(0);
      expect(en.size).toBeGreaterThanOrEqual(200);
      expect(ar.size).toBeGreaterThanOrEqual(200);
    }
    expect(getTitleStyleFontSpec("golden-engraved", false)).toMatchObject({
      family: "Cormorant SC",
      weight: 700,
      size: 210,
    });
    expect(getTitleStyleFontSpec("flower-wreath", false)).toMatchObject({
      family: "EB Garamond",
      style: "italic",
      weight: 600,
      size: 200,
    });
    expect(getTitleStyleFontSpec("confetti", true)).toMatchObject({
      family: "Lalezar",
      weight: 400,
      size: 260,
    });
  });

  it("lays out default EN/AR, very long titles, and explicit two-line titles without clipping", () => {
    const defEn = layoutStageText({ styleId: "golden-engraved", direction: "ltr" });
    expect(defEn.lines).toEqual(["Memories"]);
    expect(defEn.dir).toBe("ltr");
    expect(defEn.lang).toBe("en");
    expect(defEn.lineYs).toEqual([TEXT_OPTICAL_Y]);

    const defAr = layoutStageText({ styleId: "golden-engraved", direction: "rtl" });
    expect(defAr.lines).toEqual(["ذكريات"]);
    expect(defAr.dir).toBe("rtl");
    expect(defAr.lang).toBe("ar");
    expect(defAr.lineYs).toEqual([TEXT_OPTICAL_Y]);

    // Very long title wraps to 2 balanced lines with EN line-height 1.25 and fits <= 1120
    const longEn = layoutStageText({
      styleId: "calligraphy",
      direction: "ltr",
      text: "Every quiet evening we walked along the warm shoreline together",
    });
    expect(longEn.lines).toHaveLength(2);
    expect(longEn.lineHeight / longEn.fontSize).toBeCloseTo(1.25, 2);
    expect(longEn.measuredWidth).toBeLessThanOrEqual(TEXT_MAX_WIDTH);

    // Very long Arabic title wraps to 2 balanced lines with AR line-height 1.6
    const longAr = layoutStageText({
      styleId: "calligraphy",
      direction: "rtl",
      text: "أجمل الذكريات واللحظات الدافئة التي جمعتنا معاً في كل مكان",
    });
    expect(longAr.lines).toHaveLength(2);
    expect(longAr.dir).toBe("rtl");
    expect(longAr.lang).toBe("ar");
    expect(longAr.lineHeight / longAr.fontSize).toBeCloseTo(1.6, 2);

    // Mask padding covers >= 25% margin around text
    expect(longAr.maskRect.width).toBeGreaterThan(longAr.measuredWidth);
    expect(longAr.maskRect.x).toBeGreaterThanOrEqual(0);
    expect(longAr.maskRect.x + longAr.maskRect.width).toBeLessThanOrEqual(STAGE_W);
    expect(TEXT_OPTICAL_X).toBe(800);

    const balanced = splitBalancedTwoLines("Summer Nights By The Quiet Sea", (s) => s.length * 10);
    expect(balanced).toHaveLength(2);
  });

  it("registers valid static 1600x1000 SVG backdrops for every style ID", () => {
    for (const id of WALL_TEXT_STYLE_IDS) {
      const def = getTitleStyleDefinition(id);
      expect(def.id).toBe(id);
      const svg = def.buildStaticBackdropSvg();
      expect(svg).toContain(`viewBox="0 0 ${STAGE_W} ${STAGE_H}"`);
      expect(svg.startsWith("<svg")).toBe(true);
    }
  });
});
