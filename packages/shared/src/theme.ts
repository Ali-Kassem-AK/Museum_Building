import { z } from "zod";
import {
  ColorSchema,
  IdSchema,
  LayoutShapeSchema,
  LocalizedTextSchema,
  OccasionSchema,
  RoomKindSchema,
  SchemaVersionSchema,
  Vec3Schema,
} from "./primitives.js";

// ── Phase 9 Declarative Theme Vocabulary (Section 3.3) ───────────────────────

export const WALL_TREATMENTS = [
  "plaster",
  "limewash",
  "panelled-wainscot",
  "marble-veined",
  "stone-ashlar",
  "sandstone-blocks",
  "brick-painted",
  "concrete-panels",
  "wood-slats",
  "tiled-dado",
  "lacquer-panels",
  "open-garden-hedge",
] as const;
export type WallTreatment = (typeof WALL_TREATMENTS)[number];
export const WallTreatmentSchema = z.enum(WALL_TREATMENTS);

export const FLOOR_PATTERNS = [
  "herringbone",
  "wide-plank",
  "checker-marble",
  "border-marble",
  "flagstone",
  "sandstone-slab",
  "star-tile",
  "zellige",
  "tatami",
  "polished-concrete",
  "chevron-inlay",
  "grass-path",
  "stepping-stones",
  "glass-dark",
] as const;
export type FloorPattern = (typeof FLOOR_PATTERNS)[number];
export const FloorPatternSchema = z.enum(FLOOR_PATTERNS);

export const CEILING_TYPES = [
  "coffered",
  "flat-skylight",
  "vault-ribbed",
  "barrel-painted",
  "beams-timber",
  "steel-truss",
  "stepped-deco",
  "open-sky",
  "lattice-wood",
  "muqarnas-lite",
  "pitched-cottage",
  "painted-night",
] as const;
export type CeilingType = (typeof CEILING_TYPES)[number];
export const CeilingTypeSchema = z.enum(CEILING_TYPES);

export const OPENING_TYPES = [
  "rect-moulded",
  "roman-arch",
  "pointed-arch",
  "horseshoe-arch",
  "keyhole-arch",
  "post-and-lintel",
  "pylon",
  "shoji-frame",
  "steel-frame",
  "stepped-deco",
  "timber-cottage",
  "flower-arbor",
] as const;
export type OpeningType = (typeof OPENING_TYPES)[number];
export const OpeningTypeSchema = z.enum(OPENING_TYPES);

export const COLUMN_TYPES = [
  "doric",
  "ionic-pilaster",
  "compound-gothic",
  "papyrus",
  "slender-twin",
  "steel-i",
  "timber-post",
  "fluted-deco",
  "none",
] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
export const ColumnTypeSchema = z.enum(COLUMN_TYPES);

export const FRAME_PROFILES = [
  "flat",
  "bevel",
  "stepped",
  "ogee",
  "ornate-carved",
  "float",
  "shadowbox",
  "scroll-mount",
  "tile-border",
  "none",
] as const;
export type FrameProfile = (typeof FRAME_PROFILES)[number];
export const FrameProfileSchema = z.enum(FRAME_PROFILES);

export const PROP_KINDS = [
  "bench",
  "plinth-vase",
  "plinth-bust-abstract",
  "potted-plant",
  "olive-tree",
  "sakura-tree",
  "lantern-hanging",
  "lamp-floor",
  "lamp-wall",
  "candelabrum",
  "fountain",
  "stone-lantern",
  "bamboo",
  "screen",
  "rug",
  "bookshelf",
  "armchair",
  "fireplace",
  "telescope",
  "pendant-industrial",
  "urn",
  "reflecting-pool",
] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export const PropKindSchema = z.enum(PROP_KINDS);

export const THEME_PARTICLE_KINDS = [
  "petals",
  "fireflies",
  "stars",
  "dust-motes",
  "embers",
  "none",
  // Legacy Phase 0 values kept valid for additive compatibility
  "snow",
  "bubbles",
  "confetti",
  "hearts",
  "dust",
] as const;
export type ThemeParticleKind = (typeof THEME_PARTICLE_KINDS)[number];
export const ThemeParticleKindSchema = z.enum(THEME_PARTICLE_KINDS);

export const THEME_SKY_TYPES = [
  "gradient",
  "gradient-stars",
  "garden-horizon",
  "interior-clerestory",
] as const;
export type ThemeSkyType = (typeof THEME_SKY_TYPES)[number];
export const ThemeSkyTypeSchema = z.enum(THEME_SKY_TYPES);

export const THEME_CATEGORIES = ["classic", "modern", "cultural", "dreamy", "occasion"] as const;
export type ThemeCategory = (typeof THEME_CATEGORIES)[number];

export const FOOTSTEP_STYLES = [
  "wood",
  "stone",
  "marble",
  "tatami",
  "grass",
  "concrete",
  "carpet",
] as const;
export type FootstepStyle = (typeof FOOTSTEP_STYLES)[number];

// ── Shared Lighting, Sky, Architecture, Materials & Audio Schemas ────────────

export const LightSchema = z
  .object({
    color: ColorSchema,
    intensity: z.number().min(0).max(10),
  })
  .strict();

export const ThemePaletteSchema = z
  .object({
    primary: ColorSchema,
    secondary: ColorSchema,
    accent: ColorSchema,
    wall: ColorSchema,
    floor: ColorSchema,
    ceiling: ColorSchema,
    text: ColorSchema,
    background: ColorSchema,
  })
  .strict();

export const ThemeMaterialsSchema = z
  .object({
    wallRoughness: z.number().min(0.3).max(1).default(0.88),
    floorRoughness: z.number().min(0.25).max(1).default(0.82),
    ceilingRoughness: z.number().min(0.4).max(1).default(0.94),
    trimRoughness: z.number().min(0.2).max(1).default(0.65),
    trimMetalness: z.number().min(0).max(0.95).default(0.08),
    secondaryWallColor: ColorSchema.optional(),
    secondaryFloorColor: ColorSchema.optional(),
    wainscotColor: ColorSchema.optional(),
    dadoColors: z.array(ColorSchema).max(6).optional(),
    corniceColor: ColorSchema.optional(),
    trimColor: ColorSchema.optional(),
    friezeColors: z.array(ColorSchema).max(6).optional(),
    patternScale: z.number().min(0.25).max(8).optional(),
    aoBandHeightM: z.number().min(0.05).max(0.6).optional(),
    aoDarkenAmount: z.number().min(0).max(0.4).optional(),
  })
  .strict();
export type ThemeMaterials = z.infer<typeof ThemeMaterialsSchema>;

export const ThemeFogSchema = z
  .object({
    color: ColorSchema,
    near: z.number().min(0),
    far: z.number().min(1),
  })
  .strict()
  .refine((f) => f.far > f.near, {
    message: "fog.far must be greater than fog.near",
    path: ["far"],
  });

export const ThemeLightingSchema = z
  .object({
    ambient: LightSchema,
    key: z
      .object({
        color: ColorSchema,
        intensity: z.number().min(0).max(10),
        direction: Vec3Schema,
        castShadows: z.boolean().optional(),
      })
      .strict(),
    artworkSpot: z
      .object({
        color: ColorSchema,
        intensity: z.number().min(0).max(20),
        angleDeg: z.number().min(10).max(90),
        penumbra: z.number().min(0).max(1),
      })
      .strict(),
    artworkPool: z
      .object({
        color: ColorSchema,
        intensity: z.number().min(0).max(2),
        radius: z.number().min(0.3).max(2.5),
        opacity: z.number().min(0).max(0.85),
      })
      .strict()
      .optional(),
    hemisphere: z
      .object({
        sky: ColorSchema,
        ground: ColorSchema,
        intensity: z.number().min(0).max(3),
      })
      .strict()
      .optional(),
    fog: ThemeFogSchema.optional(),
    lightmapAssetId: IdSchema.optional(),
    timeOfDay: z.array(z.enum(["day", "golden", "dusk", "night"])).max(4).optional(),
    shadows: z.boolean().optional(),
    mobile: z
      .object({
        ambientBoost: z.number().min(0.5).max(2).optional(),
        keyMultiplier: z.number().min(0.5).max(2).optional(),
      })
      .strict()
      .optional(),
    floorDecalTints: z.array(ColorSchema).max(4).optional(),
    floorDecalPattern: z.enum(["none", "stained-glass", "mashrabiya", "lantern-pool"]).optional(),
    timeOfDayPresets: z
      .object({
        day: ColorSchema.optional(),
        golden: ColorSchema.optional(),
        dusk: ColorSchema.optional(),
        night: ColorSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const ThemeSkyboxSchema = z
  .object({
    type: z.enum(["color", "gradient", "hdri", "cubemap"]),
    colorTop: ColorSchema.optional(),
    colorBottom: ColorSchema.optional(),
    assetId: IdSchema.optional(),
  })
  .strict()
  .superRefine((sky, ctx) => {
    if (sky.type === "gradient") {
      if (!sky.colorTop) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["colorTop"],
          message: "colorTop is required when skybox.type is gradient",
        });
      }
      if (!sky.colorBottom) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["colorBottom"],
          message: "colorBottom is required when skybox.type is gradient",
        });
      }
    }
    if ((sky.type === "hdri" || sky.type === "cubemap") && !sky.assetId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["assetId"],
        message: "assetId is required when skybox.type is hdri or cubemap",
      });
    }
  });

export const ThemeSkySpecSchema = z
  .object({
    type: ThemeSkyTypeSchema,
    topColor: ColorSchema,
    bottomColor: ColorSchema,
    horizonColor: ColorSchema.optional(),
    starDensity: z.number().min(0).max(1).optional(),
    outdoor: z.boolean().optional(),
  })
  .strict();
export type ThemeSkySpec = z.infer<typeof ThemeSkySpecSchema>;

export const ThemeArchitectureSchema = z
  .object({
    wallKit: WallTreatmentSchema,
    floorKit: FloorPatternSchema,
    ceilingKit: CeilingTypeSchema,
    openingKit: OpeningTypeSchema,
    columnKit: ColumnTypeSchema.default("none"),
    baseboard: z
      .object({
        color: ColorSchema,
        height: z.number().min(0).max(0.45),
        depth: z.number().min(0.01).max(0.12).optional(),
      })
      .strict(),
    cornice: z
      .object({
        color: ColorSchema,
        height: z.number().min(0).max(0.5),
      })
      .strict()
      .optional(),
    wainscotHeight: z.number().min(0).max(1.5).optional(),
    columnModuleM: z.number().min(2).max(6).optional(),
    furniture: z.array(PropKindSchema).max(12).optional(),
    outdoorWallPanels: z.boolean().optional(),
    stainedGlassColors: z.array(ColorSchema).max(4).optional(),
    walkwayColor: ColorSchema.optional(),
    ceilingRibColor: ColorSchema.optional(),
  })
  .strict();
export type ThemeArchitecture = z.infer<typeof ThemeArchitectureSchema>;

export const ThemeKitSchema = z
  .object({
    wall: IdSchema,
    wallCorner: IdSchema.optional(),
    floor: IdSchema,
    ceiling: IdSchema,
    column: IdSchema.optional(),
    doorOpen: IdSchema,
    doorArch: IdSchema.optional(),
    baseboard: IdSchema,
    stairs: IdSchema.optional(),
    bench: IdSchema.optional(),
    cinemaScreen: IdSchema.optional(),
  })
  .strict();

export const ThemeFrameSchema = z
  .object({
    id: IdSchema,
    name: LocalizedTextSchema,
    assetId: IdSchema,
    innerMargin: z.number().min(0).max(0.5),
    default: z.boolean().optional(),
    // Phase 9 declarative frame styling fields
    profile: FrameProfileSchema.optional(),
    color: ColorSchema.optional(),
    accentColor: ColorSchema.optional(),
    matColor: ColorSchema.optional(),
    borderWidth: z.number().min(0).max(0.16).optional(),
    depth: z.number().min(0.01).max(0.12).optional(),
    roughness: z.number().min(0.15).max(1).optional(),
    metalness: z.number().min(0).max(0.95).optional(),
    topMoulding: z.boolean().optional(),
  })
  .strict();

export const ThemePropSchema = z
  .object({
    id: IdSchema,
    assetId: IdSchema,
    placement: z.enum([
      "corner",
      "centerOfRoom",
      "besideDoor",
      "wallFloor",
      "ceiling",
      "floorScatter",
    ]),
    density: z.number().min(0).max(1).optional(),
    roomKinds: z.array(RoomKindSchema).optional(),
    // Phase 9 declarative prop metadata
    kind: PropKindSchema.optional(),
    color: ColorSchema.optional(),
    accentColor: ColorSchema.optional(),
    scale: z.number().min(0.3).max(3).optional(),
    maxPerRoom: z.number().int().min(1).max(8).optional(),
    hasCollider: z.boolean().optional(),
    clearanceRadiusM: z.number().min(0.15).max(2.5).optional(),
  })
  .strict();

export const ThemeParticleSchema = z
  .object({
    type: ThemeParticleKindSchema,
    count: z.number().int().min(0).max(400),
    color: ColorSchema.optional(),
    secondaryColor: ColorSchema.optional(),
    size: z.number().min(0.01).max(0.5).optional(),
    speed: z.number().min(0.05).max(4).optional(),
    lowEndCount: z.number().int().min(0).max(100).optional(),
  })
  .strict();

export const ThemeAudioRecipeSchema = z
  .object({
    masterGain: z.number().min(0.02).max(0.5).default(0.18),
    footstepStyle: z.enum(FOOTSTEP_STYLES).default("wood"),
    drone: z
      .object({
        freqs: z.array(z.number().min(35).max(1200)).min(1).max(5),
        wave: z.enum(["sine", "triangle", "sawtooth"]).default("sine"),
        filterHz: z.number().min(80).max(2400).default(420),
        gain: z.number().min(0).max(0.25).default(0.03),
      })
      .strict()
      .optional(),
    noise: z
      .object({
        color: z.enum(["pink", "brown", "white"]).default("pink"),
        filterType: z.enum(["lowpass", "bandpass", "highpass"]).default("lowpass"),
        filterHz: z.number().min(80).max(6000).default(500),
        q: z.number().min(0.2).max(12).optional(),
        gain: z.number().min(0).max(0.2).default(0.015),
        modHz: z.number().min(0.02).max(2).optional(),
        modDepth: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    sequence: z
      .object({
        scaleHz: z.array(z.number().min(100).max(2400)).min(2).max(12),
        wave: z.enum(["sine", "triangle"]).default("triangle"),
        minIntervalSec: z.number().min(0.5).max(20),
        maxIntervalSec: z.number().min(0.8).max(30),
        decaySec: z.number().min(0.15).max(6),
        gain: z.number().min(0).max(0.25),
        arpeggio: z.boolean().optional(),
        reverbTailSec: z.number().min(0).max(4).optional(),
      })
      .strict()
      .optional(),
    events: z
      .object({
        kind: z.enum(["water-drop", "bell", "bird", "crackle", "drum", "vinyl", "oud-pluck", "glass"]),
        minIntervalSec: z.number().min(0.3).max(25),
        maxIntervalSec: z.number().min(0.5).max(35),
        gain: z.number().min(0).max(0.2),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ThemeAudioRecipe = z.infer<typeof ThemeAudioRecipeSchema>;

export const THEME_MODEL_ROLES = [
  "hero",
  "statue",
  "furniture",
  "small",
  "arch_column",
  "arch_opening",
  "arch_ceiling",
  "arch_wall",
  "arch_floor",
  "frame",
] as const;
export type ThemeModelRole = (typeof THEME_MODEL_ROLES)[number];
export const ThemeModelRoleSchema = z.enum(THEME_MODEL_ROLES);

export const THEME_ANCHOR_KINDS = [
  "entry_hero",
  "end_wall_hero",
  "doorway_flank_l",
  "doorway_flank_r",
  "corner",
  "between_art",
  "ceiling_center",
  "courtyard_center",
  "column_module",
  "doorway_frame",
] as const;
export type ThemeAnchorKind = (typeof THEME_ANCHOR_KINDS)[number];
export const ThemeAnchorKindSchema = z.enum(THEME_ANCHOR_KINDS);

export const THEME_MODEL_ANIMATIONS = [
  "none",
  "slow_spin",
  "flame_flicker",
  "water_scroll",
  "pendulum",
] as const;
export type ThemeModelAnimation = (typeof THEME_MODEL_ANIMATIONS)[number];
export const ThemeModelAnimateSchema = z.enum(THEME_MODEL_ANIMATIONS);

export const ThemeModelInspectableSchema = z
  .object({
    name: LocalizedTextSchema,
    note: LocalizedTextSchema,
    orbitDistance: z.number().min(0.4).max(8).optional(),
  })
  .strict();
export type ThemeModelInspectable = z.infer<typeof ThemeModelInspectableSchema>;

export const ThemeModelAssetSchema = z
  .object({
    id: IdSchema,
    role: ThemeModelRoleSchema,
    anchor: ThemeAnchorKindSchema,
    lod0: z.string().min(1).max(256),
    lod1: z.string().min(1).max(256),
    scale: z.number().min(0.05).max(10).optional(),
    smallRoomScale: z.number().min(0.05).max(10).optional(),
    yOffset: z.number().min(-2).max(10).optional(),
    colliderHalfExtents: z
      .tuple([
        z.number().min(0.05).max(6),
        z.number().min(0.05).max(6),
        z.number().min(0.05).max(6),
      ])
      .optional(),
    inspectable: ThemeModelInspectableSchema.optional(),
    animate: ThemeModelAnimateSchema.optional(),
    maxInstances: z.number().int().min(1).max(64).optional(),
    credit: z
      .object({
        author: z.string().min(1).max(120),
        license: z.string().min(1).max(80),
        url: z.string().max(300).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ThemeModelAsset = z.infer<typeof ThemeModelAssetSchema>;

export const ThemeAssetSchema = z
  .object({
    id: IdSchema,
    type: z.enum(["glb", "ktx2", "png", "jpg", "webp", "hdr", "ogg", "mp3", "json", "font", "procedural"]),
    path: z.string(),
    source: z.enum(["file", "procedural"]).optional(),
    optional: z.boolean().optional(),
    sizeBytes: z.number().int().min(0).optional(),
    license: z.enum(["original", "CC0", "CC-BY", "CC-BY-SA", "licensed"]),
    author: z.string().optional(),
    sourceUrl: z.string().optional(),
    status: z.enum(["placeholder", "draft", "final"]),
  })
  .strict();

export const ThemePackSchema = z
  .object({
    $schema: z.string().optional(),
    schemaVersion: SchemaVersionSchema,
    themeId: IdSchema,
    version: z.string(),
    name: LocalizedTextSchema,
    description: LocalizedTextSchema.optional(),
    category: z.enum(THEME_CATEGORIES),
    tags: z.array(z.string()).optional(),
    tagsAr: z.array(z.string()).optional(),
    occasions: z.array(OccasionSchema).optional(),
    previewAssetId: IdSchema.optional(),
    preview: z.string().optional(),
    palette: ThemePaletteSchema,
    materials: ThemeMaterialsSchema.optional(),
    lighting: ThemeLightingSchema,
    skybox: ThemeSkyboxSchema,
    sky: ThemeSkySpecSchema.optional(),
    kit: ThemeKitSchema,
    architecture: ThemeArchitectureSchema.optional(),
    frames: z
      .array(ThemeFrameSchema)
      .min(1)
      .refine((frames) => frames.filter((f) => f.default === true).length === 1, {
        message: "theme.frames must have exactly 1 default frame",
      }),
    props: z.array(ThemePropSchema).optional(),
    particles: z.array(ThemeParticleSchema).optional(),
    audio: z
      .object({
        music: z.array(IdSchema).optional(),
        ambient: IdSchema.optional(),
        footsteps: IdSchema.optional(),
        recipe: ThemeAudioRecipeSchema.optional(),
      })
      .strict()
      .optional(),
    fonts: z
      .object({
        heading: z.string(),
        body: z.string(),
        arabicHeading: z.string(),
        arabicBody: z.string(),
      })
      .strict(),
    textStyleDefaults: z.array(IdSchema).optional(),
    layoutPreferences: z
      .object({
        preferredShapes: z.array(LayoutShapeSchema).min(1),
        roomHeight: z.number().min(2.5).max(12),
        corridorWidth: z.number().min(1.5).max(8),
        wallSpacingPerArtwork: z.number().min(1.5).max(4),
        ceilingStyle: z.enum(["flat", "vaulted", "open-sky", "glass", "domed"]).optional(),
        outdoorFeel: z.boolean().optional(),
      })
      .strict(),
    layout: z
      .object({
        shapes: z.array(LayoutShapeSchema).min(1),
        roomHeight: z.number().min(2.5).max(12),
        corridorWidth: z.number().min(1.5).max(8),
        artSpacing: z.number().min(0.5).max(3.5),
        ceilingStyle: CeilingTypeSchema,
        indoor: z.boolean(),
      })
      .strict()
      .optional(),
    budgets: z
      .object({
        maxTriangles: z.number().int(),
        maxTextureMemoryMB: z.number().int(),
        maxDownloadMB: z.number(),
        maxDrawCalls: z.number().int().optional(),
        downloadKB: z.number().int().min(1).max(3584).optional(),
        textureMB: z.number().int().min(1).max(192).optional(),
        triangles: z.number().int().min(100).max(300000).optional(),
        drawCalls: z.number().int().min(1).max(150).optional(),
      })
      .strict(),
    quality: z
      .object({
        dropOrder: z
          .array(z.enum(["particles", "shadows", "fog", "props", "pixelRatio", "lightmap"]))
          .optional(),
      })
      .strict()
      .optional(),
    models: z.array(ThemeModelAssetSchema).max(64).optional(),
    assets: z.array(ThemeAssetSchema).min(1),
  })
  .strict();

export type ThemePack = z.infer<typeof ThemePackSchema>;

export interface ThemeManifestFrameEntry {
  id: string;
  name: { en: string; ar: string };
  innerMargin: number;
  default?: boolean;
  profile?: FrameProfile;
  color?: string;
  accentColor?: string;
  matColor?: string;
}

export interface ThemeManifestEntry {
  themeId: string;
  version: string;
  name: { en: string; ar: string };
  description: { en: string; ar: string };
  category: ThemeCategory;
  tags: string[];
  tagsAr: string[];
  occasions: string[];
  palette: {
    primary: string;
    secondary: string;
    accent: string;
    wall: string;
    floor: string;
    ceiling: string;
    text?: string;
    background?: string;
  };
  preview: string;
  layoutPreferences: ThemePack["layoutPreferences"];
  defaultFrameId: string;
  frames: ThemeManifestFrameEntry[];
  spotlightColor: string;
}
