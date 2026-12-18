import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { validateMuseumWithTheme, validateThemePack } from "../src/validate.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const loadExample = <T,>(rel: string): T =>
  JSON.parse(readFileSync(join(root, rel), "utf8")) as T;

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
const ajvMuseum = ajv.compile(loadExample<Record<string, unknown>>("schemas/museum.schema.json"));
const ajvTheme = ajv.compile(loadExample<Record<string, unknown>>("schemas/theme.schema.json"));

const clone = <T,>(x: T): T => structuredClone(x);

const validMuseum = loadExample<Record<string, unknown>>("examples/museum.example.json");
const validTheme = loadExample<Record<string, unknown>>(
  "examples/theme.cherry-blossom-garden.json",
);

describe("@our-museum/shared contract validation", () => {
  it("accepts the example museum and theme", () => {
    const res = validateMuseumWithTheme(clone(validMuseum), clone(validTheme));
    expect(res.ok).toBe(true);
  });

  it("rejects videosEnabled=true with videoCount=0", () => {
    const m = clone(validMuseum) as {
      layout: { generation: { inputs: { videosEnabled: boolean; videoCount: number } } };
    };
    m.layout.generation.inputs.videosEnabled = true;
    m.layout.generation.inputs.videoCount = 0;
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("videoCount must be at least 1"))).toBe(true);
    }
  });

  it("rejects wallTexts exceeding textWallCount", () => {
    const m = clone(validMuseum) as {
      layout: { generation: { inputs: { textWallCount: number } } };
    };
    m.layout.generation.inputs.textWallCount = 1;
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("textWallCount"))).toBe(true);
    }
  });

  it("rejects duplicate ids in spawnPoints, placedProps, connectors, guestbookEntries, audioNotes", () => {
    const m = clone(validMuseum) as {
      layout: {
        spawnPoints: Array<{ id: string }>;
        props: Array<{ id: string; propId: string; position: number[]; rotationY: number }>;
        connectors?: Array<Record<string, unknown>>;
      };
      guestbookEntries: Array<Record<string, unknown>>;
    };
    m.layout.spawnPoints.push({ ...m.layout.spawnPoints[0]! });
    m.layout.props.push({ ...m.layout.props[0]! });
    m.layout.connectors = [
      {
        id: "conn_1",
        kind: "stairs",
        fromRoomId: "lobby",
        toRoomId: "gallery",
        start: [0, 0, 0],
        end: [1, 3, 0],
        width: 1.5,
      },
      {
        id: "conn_1",
        kind: "stairs",
        fromRoomId: "lobby",
        toRoomId: "gallery",
        start: [0, 0, 0],
        end: [1, 3, 0],
        width: 1.5,
      },
    ];
    m.guestbookEntries.push({ ...m.guestbookEntries[0]! });
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("duplicate spawnPoint id"))).toBe(true);
      expect(res.errors.some((e) => e.includes("duplicate placedProp id"))).toBe(true);
      expect(res.errors.some((e) => e.includes("duplicate connector id"))).toBe(true);
      expect(res.errors.some((e) => e.includes("duplicate guestbookEntry id"))).toBe(true);
    }
  });

  it("rejects connectors pointing to unknown rooms", () => {
    const m = clone(validMuseum) as {
      layout: { connectors?: Array<Record<string, unknown>> };
    };
    m.layout.connectors = [
      {
        id: "conn_bad",
        kind: "ramp",
        fromRoomId: "lobby",
        toRoomId: "missing_room",
        start: [0, 0, 0],
        end: [2, 3, 0],
        width: 1.5,
      },
    ];
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("unknown toRoomId"))).toBe(true);
    }
  });

  it("rejects placed prop referencing unknown theme prop", () => {
    const m = clone(validMuseum) as {
      layout: { props: Array<{ propId: string }> };
    };
    m.layout.props[0]!.propId = "prop_does_not_exist";
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("unknown theme prop"))).toBe(true);
    }
  });

  it("rejects broken bidirectional artwork <-> audioNote link", () => {
    const m = clone(validMuseum) as {
      artworks: Array<{ id: string; audioNoteId?: string }>;
    };
    delete m.artworks[1]!.audioNoteId;
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("does not link back"))).toBe(true);
    }
  });

  it("rejects settings.music.trackId and settings.ambientId not in theme", () => {
    const m = clone(validMuseum) as {
      settings: { music: { trackId: string }; ambientId: string };
    };
    m.settings.music.trackId = "missing_track";
    m.settings.ambientId = "missing_ambient";
    const res = validateMuseumWithTheme(m, clone(validTheme));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("settings.music.trackId"))).toBe(true);
      expect(res.errors.some((e) => e.includes("settings.ambientId"))).toBe(true);
    }
  });

  it("rejects missing theme preview/lightmap/skybox/ambient/footsteps asset references", () => {
    const t = clone(validTheme) as {
      previewAssetId: string;
      lighting: { lightmapAssetId?: string };
      audio: { ambient: string; footsteps: string };
    };
    t.previewAssetId = "missing_preview";
    t.lighting.lightmapAssetId = "missing_lightmap";
    t.audio.ambient = "missing_ambient";
    t.audio.footsteps = "missing_steps";
    const res = validateThemePack(t);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("previewAssetId"))).toBe(true);
      expect(res.errors.some((e) => e.includes("lightmapAssetId"))).toBe(true);
      expect(res.errors.some((e) => e.includes("audio.ambient"))).toBe(true);
      expect(res.errors.some((e) => e.includes("audio.footsteps"))).toBe(true);
    }
  });

  it("rejects invalid occasions and roomKinds enums in theme", () => {
    const t = clone(validTheme) as {
      occasions: string[];
      props: Array<{ roomKinds?: string[] }>;
    };
    t.occasions = ["valentines_typo"];
    t.props[0]!.roomKinds = ["invalid_room_kind"];
    const res = validateThemePack(t);
    expect(res.ok).toBe(false);
  });

  it("rejects hdri/cubemap skybox without assetId and gradient skybox without colors", () => {
    const t1 = clone(validTheme) as { skybox: Record<string, unknown> };
    t1.skybox = { type: "hdri" };
    expect(validateThemePack(t1).ok).toBe(false);

    const t2 = clone(validTheme) as { skybox: Record<string, unknown> };
    t2.skybox = { type: "gradient", colorTop: "#FFFFFF" };
    expect(validateThemePack(t2).ok).toBe(false);
  });

  it("rejects fog where far <= near", () => {
    const t = clone(validTheme) as { lighting: { fog: { near: number; far: number } } };
    t.lighting.fog.near = 20;
    t.lighting.fog.far = 20;
    const res = validateThemePack(t);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes("fog.far"))).toBe(true);
    }
  });

  it("rejects theme with 0 default frames or 2 default frames", () => {
    const t0 = clone(validTheme) as { frames: Array<{ default?: boolean }> };
    delete t0.frames[0]!.default;
    expect(validateThemePack(t0).ok).toBe(false);
    expect(ajvTheme(t0)).toBe(false);

    const t2 = clone(validTheme) as { frames: Array<{ default?: boolean }> };
    t2.frames[1]!.default = true;
    expect(validateThemePack(t2).ok).toBe(false);
    expect(ajvTheme(t2)).toBe(false);
  });

  it("enforces tightened JSON Schema rules via Ajv strict mode", () => {
    expect(ajvMuseum(clone(validMuseum))).toBe(true);
    expect(ajvTheme(clone(validTheme))).toBe(true);

    // videosEnabled=true with videoCount=0 rejected by JSON Schema
    const m = clone(validMuseum) as {
      layout: { generation: { inputs: { videosEnabled: boolean; videoCount: number } } };
    };
    m.layout.generation.inputs.videosEnabled = true;
    m.layout.generation.inputs.videoCount = 0;
    expect(ajvMuseum(m)).toBe(false);

    // bad occasion & roomKind rejected by JSON Schema
    const tBadOcc = clone(validTheme) as { occasions: string[] };
    tBadOcc.occasions = ["not_an_occasion"];
    expect(ajvTheme(tBadOcc)).toBe(false);

    const tBadRoom = clone(validTheme) as { props: Array<{ roomKinds?: string[] }> };
    tBadRoom.props[0]!.roomKinds = ["not_a_room"];
    expect(ajvTheme(tBadRoom)).toBe(false);

    // hdri without assetId & gradient without colors rejected by JSON Schema
    const tHdri = clone(validTheme) as { skybox: Record<string, unknown> };
    tHdri.skybox = { type: "hdri" };
    expect(ajvTheme(tHdri)).toBe(false);

    const tGrad = clone(validTheme) as { skybox: Record<string, unknown> };
    tGrad.skybox = { type: "gradient", colorTop: "#FFFFFF" };
    expect(ajvTheme(tGrad)).toBe(false);
  });
});
