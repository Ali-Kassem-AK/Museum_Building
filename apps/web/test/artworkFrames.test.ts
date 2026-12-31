import { describe, expect, it } from "vitest";
import { ArtworkSchema, type MuseumSlot } from "@our-museum/shared";
import { generateLayout } from "@our-museum/layout";
import {
  buildArtworkSceneData,
  buildCinemaScreenPlacement,
  computeArtworkSpotlight,
  fitArtworkToSlot,
  getFrameStyleKeysPresent,
} from "../src/artwork/artworkLayout";
import {
  blurHashAverageHex,
  decodeBlurHash,
  encodeBlurHash,
  isValidBlurHash,
} from "../src/artwork/blurhash";
import { generateDemoArtworksForLayout } from "../src/artwork/demoArtworks";
import {
  ALL_FRAME_STYLE_KEYS,
  FRAME_STYLE_CATALOG,
  resolveArtworkFrameStyle,
} from "../src/artwork/frameStyles";
import { buildGeneratedSceneData } from "../src/walk/generatedLayoutMeshData";

const CHERRY_BLOSSOM_PREFS = {
  preferredShapes: ["loop" as const, "hubSpoke" as const, "rotunda" as const],
  roomHeight: 3.6,
  corridorWidth: 3.0,
  wallSpacingPerArtwork: 2.4,
  ceilingStyle: "open-sky" as const,
  outdoorFeel: true,
};

const SAMPLE_THEME_FRAMES = [
  { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04, default: true },
  { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.09 },
  { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.06 },
  { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
];

describe("Phase 3 — BlurHash Decoder & Encoder", () => {
  it("decodes valid BlurHash strings and falls back gracefully on invalid/missing inputs", () => {
    const valid = "LEHV6nWB2yk8pyo0adR*.7kCMdnj";
    expect(isValidBlurHash(valid)).toBe(true);
    const pixels = decodeBlurHash(valid, 16, 16);
    expect(pixels.length).toBe(16 * 16 * 4);
    expect(pixels[3]).toBe(255);
    expect(blurHashAverageHex(valid)).toMatch(/^#[0-9a-f]{6}$/);

    // Invalid / missing fallbacks never throw
    expect(isValidBlurHash("")).toBe(false);
    expect(isValidBlurHash("not-valid")).toBe(false);
    const fallback = decodeBlurHash(undefined, 12, 12);
    expect(fallback.length).toBe(12 * 12 * 4);
    expect(blurHashAverageHex(null, "#123456")).toBe("#123456");
  });

  it("round-trips encoded RGB buffers into valid decodable BlurHashes", () => {
    const w = 16;
    const h = 16;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      src[i * 4] = 220;
      src[i * 4 + 1] = 140;
      src[i * 4 + 2] = 165;
      src[i * 4 + 3] = 255;
    }
    const encoded = encodeBlurHash(src, w, h, 4, 3);
    expect(isValidBlurHash(encoded)).toBe(true);
    const decoded = decodeBlurHash(encoded, w, h);
    // Average decoded RGB across the image matches source color closely
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    for (let i = 0; i < w * h; i += 1) {
      sumR += decoded[i * 4]!;
      sumG += decoded[i * 4 + 1]!;
      sumB += decoded[i * 4 + 2]!;
    }
    expect(Math.abs(sumR / (w * h) - 220)).toBeLessThan(15);
    expect(Math.abs(sumG / (w * h) - 140)).toBeLessThan(15);
    expect(Math.abs(sumB / (w * h) - 165)).toBeLessThan(15);
  });
});

describe("Phase 3 — Data-Driven Frame Styles & Auto-Fit Layout", () => {
  it("defines all 6 required frame styles as data and resolves theme defaults + overrides", () => {
    expect(ALL_FRAME_STYLE_KEYS).toEqual([
      "gold",
      "wood",
      "thinModern",
      "floral",
      "polaroid",
      "none",
    ]);

    for (const key of ALL_FRAME_STYLE_KEYS) {
      const def = FRAME_STYLE_CATALOG[key];
      expect(def.label.en).toBeTruthy();
      expect(def.label.ar).toBeTruthy();
    }

    // Theme default (frame_wood_thin) applies when artwork omits frameStyleId
    const defaulted = resolveArtworkFrameStyle({
      themeFrames: SAMPLE_THEME_FRAMES,
    });
    expect(defaulted.key).toBe("wood");
    expect(defaulted.matMargin).toBeCloseTo(0.04, 5);

    // Per-artwork override takes precedence over theme default
    const overridden = resolveArtworkFrameStyle({
      artworkFrameStyleId: "frame_gold",
      artworkMatColor: "#FAF0D7",
      themeFrames: SAMPLE_THEME_FRAMES,
    });
    expect(overridden.key).toBe("gold");
    expect(overridden.metalness).toBeGreaterThan(0.5);
    expect(overridden.matColor).toBe("#FAF0D7");

    // Frameless has zero border & zero mat
    const frameless = resolveArtworkFrameStyle({
      artworkFrameStyleId: "frame_none",
      themeFrames: SAMPLE_THEME_FRAMES,
    });
    expect(frameless.key).toBe("none");
    expect(frameless.hasOuterBars).toBe(false);
    expect(frameless.borderWidth).toBe(0);
    expect(frameless.matMargin).toBe(0);

    // Polaroid has extra bottom chin
    const polaroid = resolveArtworkFrameStyle({
      artworkFrameStyleId: "frame_polaroid",
      themeFrames: SAMPLE_THEME_FRAMES,
    });
    expect(polaroid.key).toBe("polaroid");
    expect(polaroid.matBottomExtra).toBeGreaterThan(0.1);
  });

  it("fits portrait, landscape, and square images with exact aspect ratio and zero slot overflow", () => {
    const slot: MuseumSlot = {
      id: "slot_test",
      roomId: "gallery_1",
      kind: "image",
      position: [0, 1.5, 0],
      rotationY: 0,
      maxWidth: 1.8,
      maxHeight: 1.4,
    };

    const cases: Array<{ name: string; w: number; h: number; expected: "portrait" | "landscape" | "square" }> = [
      { name: "portrait 3:4", w: 3024, h: 4032, expected: "portrait" },
      { name: "tall portrait 2:3", w: 2400, h: 3600, expected: "portrait" },
      { name: "landscape 4:3", w: 4032, h: 3024, expected: "landscape" },
      { name: "wide 16:9", w: 3840, h: 2160, expected: "landscape" },
      { name: "square 1:1", w: 3000, h: 3000, expected: "square" },
    ];

    for (const styleKey of ALL_FRAME_STYLE_KEYS) {
      const style = resolveArtworkFrameStyle({ artworkFrameStyleId: FRAME_STYLE_CATALOG[styleKey].id });
      for (const tc of cases) {
        const fitted = fitArtworkToSlot(slot, tc.w, tc.h, style);
        expect(fitted.orientation).toBe(tc.expected);
        // Strict aspect ratio preservation (never stretched or distorted)
        expect(fitted.imageWidth / fitted.imageHeight).toBeCloseTo(tc.w / tc.h, 4);
        // Outer frame strictly fits inside slot bounds
        expect(fitted.outerWidth).toBeLessThanOrEqual(slot.maxWidth + 1e-6);
        expect(fitted.outerHeight).toBeLessThanOrEqual(slot.maxHeight + 1e-6);
        expect(fitted.imageWidth).toBeGreaterThan(0.1);
        expect(fitted.imageHeight).toBeGreaterThan(0.1);
      }
    }
  });

  it("respects wall normals across all 4 cardinal orientations and places spotlights below ceiling", () => {
    const cardinalCases = [
      { rotY: 0, nx: 0, nz: 1 },
      { rotY: 90, nx: 1, nz: 0 },
      { rotY: 180, nx: 0, nz: -1 },
      { rotY: 270, nx: -1, nz: 0 },
    ];

    for (const c of cardinalCases) {
      const slot: MuseumSlot = {
        id: `s_${c.rotY}`,
        roomId: "r1",
        kind: "image",
        position: [4, 1.5, 4],
        rotationY: c.rotY,
        maxWidth: 1.8,
        maxHeight: 1.4,
      };
      const spot = computeArtworkSpotlight(
        [4 + c.nx * 0.03, 1.5, 4 + c.nz * 0.03],
        [c.nx, c.nz],
        1.2,
        3.6,
      );
      // Spotlight sits inward from wall along normal and strictly below room ceiling
      expect((spot.fixturePosition[0] - 4) * c.nx + (spot.fixturePosition[2] - 4) * c.nz).toBeGreaterThan(0.5);
      expect(spot.fixturePosition[1]).toBeGreaterThan(slot.position[1] + 0.6);
      expect(spot.fixturePosition[1]).toBeLessThan(3.6);
      expect(spot.targetPosition[1]).toBe(1.5);
    }
  });

  it("handles salon double-row layouts with zero vertical overlap and valid schema artworks across collection sizes", () => {
    const sizes = [
      { photos: 3, videos: 0 },
      { photos: 25, videos: 0 },
      { photos: 80, videos: 0 },
      { photos: 100, videos: 5 },
      { photos: 250, videos: 0 },
      { photos: 500, videos: 0 },
      { photos: 500, videos: 30 },
    ];

    for (const s of sizes) {
      const layout = generateLayout(
        { photoCount: s.photos, videosEnabled: s.videos > 0, videoCount: s.videos },
        CHERRY_BLOSSOM_PREFS,
        202630 + s.photos,
        { benchPropId: "prop_bench" },
      );
      const artworks = generateDemoArtworksForLayout(layout);

      // Every generated artwork validates against @our-museum/shared ArtworkSchema
      for (const art of artworks) {
        expect(() => ArtworkSchema.parse(art)).not.toThrow();
      }

      const scene = buildArtworkSceneData({
        layout,
        artworks,
        themeFrames: SAMPLE_THEME_FRAMES,
      });

      // Every non-cinema artwork placed on a real layout slot with wall standoff > 0
      expect(scene.placedArtworks.length).toBeGreaterThanOrEqual(
        Math.min(s.photos, layout.slots.filter((sl) => sl.kind === "image").length),
      );

      // Check salon rows have zero vertical overlap on shared wall columns
      const salonPlaced = scene.placedArtworks.filter((p) => p.slot.row !== undefined);
      for (let i = 0; i < salonPlaced.length; i += 1) {
        const a = salonPlaced[i]!;
        // Floor & ceiling clearances
        expect(a.frameCenter[1] - a.dimensions.outerHeight * 0.5).toBeGreaterThanOrEqual(0.4);
        expect(a.frameCenter[1] + a.dimensions.outerHeight * 0.5).toBeLessThan(a.roomHeight - 0.5);
        for (let j = i + 1; j < salonPlaced.length; j += 1) {
          const b = salonPlaced[j]!;
          if (a.roomId !== b.roomId || a.slot.rotationY !== b.slot.rotationY) continue;
          const horizDist = Math.hypot(
            a.frameCenter[0] - b.frameCenter[0],
            a.frameCenter[2] - b.frameCenter[2],
          );
          if (horizDist < (a.dimensions.outerWidth + b.dimensions.outerWidth) * 0.45) {
            // Stacked vertically -> must have positive gap between outer frames
            const vertDist = Math.abs(a.frameCenter[1] - b.frameCenter[1]);
            const minVert = (a.dimensions.outerHeight + b.dimensions.outerHeight) * 0.5;
            expect(vertDist).toBeGreaterThan(minVert + 0.02);
          }
        }
      }

      // Single-row galleries mount an overhead lamp per piece; salon double-row rooms mount above row 1 only
      const salonRooms = new Set(
        layout.slots.filter((sl) => sl.row === 1).map((sl) => sl.roomId),
      );
      for (const p of scene.placedArtworks) {
        if (p.slot.row === 0 && salonRooms.has(p.roomId)) {
          expect(p.hasOverheadLamp).toBe(false);
        } else {
          expect(p.hasOverheadLamp).toBe(true);
        }
      }
      expect(scene.spotlightFixtures.length).toBeGreaterThan(0);

      // On layouts with >= 6 photos, all 6 frame styles are represented
      if (s.photos >= 6) {
        expect(getFrameStyleKeysPresent(scene.placedArtworks).length).toBe(6);
      }

      // Cinema screen present iff videos > 0
      if (s.videos > 0) {
        expect(scene.cinemaScreen).not.toBeNull();
        expect(scene.cinemaScreen?.artwork).not.toBeNull();
      } else {
        expect(scene.cinemaScreen).toBeNull();
      }

      // GeneratedLayoutGeometry omits placeholder boxes for occupied artwork slots while keeping text slots
      const geom = buildGeneratedSceneData(layout, scene.occupiedSlotIds);
      const textSlotCount = layout.slots.filter((sl) => sl.kind === "text").length;
      expect(geom.slotFrames.length).toBeGreaterThanOrEqual(textSlotCount);
      expect(geom.slotFrames.length).toBeLessThan(layout.slots.length);
    }
  });

  it("handles cinema room with no video assigned gracefully", () => {
    const layout = generateLayout(
      { photoCount: 15, videosEnabled: true, videoCount: 2 },
      CHERRY_BLOSSOM_PREFS,
      202699,
    );
    // Pass zero video artworks to simulate empty cinema state
    const cinema = buildCinemaScreenPlacement(layout, []);
    expect(cinema).not.toBeNull();
    expect(cinema?.artwork).toBeNull();
    // 16:9 screen still fits cleanly inside cinemaScreen slot
    expect(cinema!.screenWidth / cinema!.screenHeight).toBeCloseTo(16 / 9, 2);
    expect(cinema!.bezelWidth).toBeLessThanOrEqual(cinema!.slot.maxWidth + 1e-5);
    expect(cinema!.bezelHeight).toBeLessThanOrEqual(cinema!.slot.maxHeight + 1e-5);
  });

  it("keeps every artwork frame completely clear of doorway arch piers and corner columns across all 16 themes while preserving aspect ratio", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const {
      ARCH_OPENING_HALF_WIDTH_BY_ID,
      getThemeWallObstacleMargins,
    } = await import("../src/artwork/wallClearance.js");

    const packsDir = path.resolve(import.meta.dirname, "..", "src", "themes", "packs");
    let checkedThemes = 0;
    let checkedArtworks = 0;

    for (const tid of fs.readdirSync(packsDir).sort()) {
      const jsonPath = path.join(packsDir, tid, "theme.json");
      if (!fs.existsSync(jsonPath)) continue;
      const pack = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as import("@our-museum/shared").ThemePack;
      checkedThemes += 1;
      const margins = getThemeWallObstacleMargins(pack);
      const archModel = (pack.models ?? []).find((m) => m.role === "arch_opening");
      const rawArchHalfW = archModel
        ? (ARCH_OPENING_HALF_WIDTH_BY_ID[archModel.id] ?? 1.65) * (archModel.scale ?? 1)
        : 1.05;

      for (const count of [4, 12, 25, 60]) {
        const layout = generateLayout(
          { photoCount: count, videosEnabled: false, videoCount: 0, textWallCount: 0 },
          pack.layoutPreferences,
          101,
        );
        const artworks = generateDemoArtworksForLayout(layout);
        const scene = buildArtworkSceneData({
          layout,
          artworks,
          themePack: pack,
          themeFrames: pack.frames,
        });

        for (const p of scene.placedArtworks) {
          checkedArtworks += 1;
          // Aspect ratio strictly preserved
          const expectedRatio = p.artwork.media.width / p.artwork.media.height;
          expect(Math.abs(p.dimensions.aspectRatio - expectedRatio)).toBeLessThan(1e-3);

          const isHoriz = p.slot.rotationY === 0 || p.slot.rotationY === 180;
          const slotCoord = isHoriz ? p.frameCenter[2] : p.frameCenter[0];
          const slotU = isHoriz ? p.frameCenter[0] : p.frameCenter[2];
          const halfFrameW = p.dimensions.outerWidth * 0.5;

          // Zero overlap with any doorway arch pier on the exact same wall!
          for (const door of layout.doors) {
            if (!door.roomIds.includes(p.roomId)) continue;
            const doorHoriz = door.rotationY === 0 || door.rotationY === 180;
            if (doorHoriz !== isHoriz) continue;
            const doorCoord = isHoriz ? door.position[2] : door.position[0];
            if (Math.abs(doorCoord - slotCoord) > 0.35) continue;
            const doorU = isHoriz ? door.position[0] : door.position[2];
            const dist = Math.abs(slotU - doorU);
            const minRequired = halfFrameW + rawArchHalfW + 0.08;
            expect(
              dist,
              `${tid} (n=${count}) artwork ${p.artwork.id} on ${p.slot.id} overlaps doorway ${door.id}: dist=${dist.toFixed(3)} < ${minRequired.toFixed(3)}`,
            ).toBeGreaterThanOrEqual(minRequired);
          }

          // Zero overlap with any same-wall same-row neighbor artwork!
          for (const other of scene.placedArtworks) {
            if (other === p || other.roomId !== p.roomId) continue;
            if (other.slot.rotationY !== p.slot.rotationY) continue;
            if ((other.slot.row ?? 0) !== (p.slot.row ?? 0)) continue;
            const otherU = isHoriz ? other.frameCenter[0] : other.frameCenter[2];
            const dist = Math.abs(slotU - otherU);
            const minSep = (p.dimensions.outerWidth + other.dimensions.outerWidth) * 0.5 + 0.04;
            expect(
              dist,
              `${tid} (n=${count}) artworks ${p.artwork.id} & ${other.artwork.id} overlap horizontally`,
            ).toBeGreaterThanOrEqual(minSep);
          }
        }
      }
      expect(margins.doorHalfBlock(2.0)).toBeGreaterThanOrEqual(rawArchHalfW);
    }

    expect(checkedThemes).toBe(16);
    expect(checkedArtworks).toBeGreaterThan(1000);
  });
});
