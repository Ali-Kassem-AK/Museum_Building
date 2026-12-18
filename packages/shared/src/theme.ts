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
    fog: ThemeFogSchema.optional(),
    lightmapAssetId: IdSchema.optional(),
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
  })
  .strict();

export const ThemeParticleSchema = z
  .object({
    type: z.enum(["petals", "snow", "bubbles", "fireflies", "stars", "confetti", "hearts", "dust"]),
    count: z.number().int().min(1).max(400),
    color: ColorSchema.optional(),
    lowEndCount: z.number().int().min(0).max(100).optional(),
  })
  .strict();

export const ThemeAssetSchema = z
  .object({
    id: IdSchema,
    type: z.enum(["glb", "ktx2", "png", "jpg", "hdr", "ogg", "mp3", "json", "font"]),
    path: z.string(),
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
    category: z.enum(["classic", "modern", "cultural", "dreamy", "occasion"]),
    tags: z.array(z.string()).optional(),
    occasions: z.array(OccasionSchema).optional(),
    previewAssetId: IdSchema.optional(),
    palette: ThemePaletteSchema,
    lighting: ThemeLightingSchema,
    skybox: ThemeSkyboxSchema,
    kit: ThemeKitSchema,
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
    budgets: z
      .object({
        maxTriangles: z.number().int(),
        maxTextureMemoryMB: z.number().int(),
        maxDownloadMB: z.number(),
        maxDrawCalls: z.number().int().optional(),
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
    assets: z.array(ThemeAssetSchema).min(1),
  })
  .strict();

export type ThemePack = z.infer<typeof ThemePackSchema>;
