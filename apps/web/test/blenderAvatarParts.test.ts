import { afterEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createAvatarFromPreset, deriveAvatarNeutrals } from "@our-museum/shared";
import {
  clearBlenderAvatarPartCache,
  remapAvatarMaskColors,
} from "../src/avatar/blenderAvatarParts.js";

describe("Phase 9 Stage 4 — Blender Avatar Color-Mask Remapper (B10)", () => {
  afterEach(() => {
    clearBlenderAvatarPartCache();
  });

  it("remaps all 6 RGB/CMY mask channels to live appearance colors without mutating source", () => {
    const geo = new THREE.BufferGeometry();
    // 6 vertices: RED(skin), GREEN(hair), BLUE(eye), YELLOW(lip), MAGENTA(shoe), CYAN(sole)
    geo.setAttribute(
      "position",
      new THREE.BufferAttribute(
        new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0]),
        3,
      ),
    );
    geo.setAttribute(
      "color",
      new THREE.BufferAttribute(
        new Float32Array([
          1, 0, 0, // skin
          0, 1, 0, // hair
          0, 0, 1, // eye
          1, 1, 0, // lip
          1, 0, 1, // shoe
          0, 1, 1, // sole
        ]),
        3,
      ),
    );

    const appearance = createAvatarFromPreset("m-classic");
    const neutrals = deriveAvatarNeutrals(appearance.outfitId, appearance.outfitColor);
    const remapped = remapAvatarMaskColors(geo, appearance);
    const out = remapped.getAttribute("color");

    const expectRgb = (idx: number, hex: string) => {
      const c = new THREE.Color(hex);
      expect(out.getX(idx)).toBeCloseTo(c.r, 4);
      expect(out.getY(idx)).toBeCloseTo(c.g, 4);
      expect(out.getZ(idx)).toBeCloseTo(c.b, 4);
    };

    expectRgb(0, appearance.skinTone);
    expectRgb(1, appearance.hairColor);
    expectRgb(2, "#1B1917");
    expectRgb(4, neutrals.shoes);
    expectRgb(5, "#E2DDD4");

    // Lip (idx 3) is warm-tinted between skinTone and #A95F56
    const skin = new THREE.Color(appearance.skinTone);
    expect(out.getX(3)).not.toBeCloseTo(1, 2);
    expect(out.getY(3)).not.toBeCloseTo(1, 2);
    expect(Math.abs(out.getX(3) - skin.r)).toBeLessThan(0.5);

    // Source attribute remains untouched
    expect(geo.getAttribute("color").getX(0)).toBe(1);
    expect(geo.getAttribute("color").getY(0)).toBe(0);
    remapped.dispose();
    geo.dispose();
  });
});
