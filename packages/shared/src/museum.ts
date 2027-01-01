import { z } from "zod";
import {
  AVATAR_DISPLAY_NAME_MAX,
  AvatarHairColorSchema,
  AvatarHairStyleIdSchema,
  AvatarOutfitColorSchema,
  AvatarOutfitIdSchema,
  AvatarPresetIdSchema,
  AvatarSkinToneSchema,
  LEGACY_AVATAR_PRESET_IDS,
  sanitizeAvatarDisplayName,
} from "./avatar.js";
import {
  ColorSchema,
  DateOnlySchema,
  IdSchema,
  LayoutShapeSchema,
  LayoutTierSchema,
  LocaleSchema,
  LocalizedTextSchema,
  OccasionSchema,
  RoomKindSchema,
  SchemaVersionSchema,
  TimestampSchema,
  Vec2Schema,
  Vec3Schema,
} from "./primitives.js";

export const PaletteOverrideSchema = z
  .object({
    primary: ColorSchema.optional(),
    secondary: ColorSchema.optional(),
    accent: ColorSchema.optional(),
    wall: ColorSchema.optional(),
    floor: ColorSchema.optional(),
    ceiling: ColorSchema.optional(),
  })
  .strict();

export const MetaSchema = z
  .object({
    title: LocalizedTextSchema,
    creatorName: z.string().max(60).optional(),
    recipientName: z.string().max(60).optional(),
    occasion: OccasionSchema.optional(),
    purposeText: z.string().max(2000).optional(),
    language: LocaleSchema,
    createdAt: TimestampSchema,
    updatedAt: TimestampSchema,
    revision: z.number().int().min(1),
  })
  .strict();

export const CharacterSchema = z
  .object({
    base: z.enum(["male", "female"]),
    presetId: z.union([AvatarPresetIdSchema, z.enum(LEGACY_AVATAR_PRESET_IDS)]).optional(),
    skinTone: AvatarSkinToneSchema.optional(),
    hairStyleId: AvatarHairStyleIdSchema.optional(),
    hairColor: AvatarHairColorSchema.optional(),
    outfitId: AvatarOutfitIdSchema.optional(),
    outfitColor: AvatarOutfitColorSchema.optional(),
    hijabColor: AvatarOutfitColorSchema.optional(),
    displayName: z
      .string()
      .transform((val) => sanitizeAvatarDisplayName(val).slice(0, AVATAR_DISPLAY_NAME_MAX))
      .transform((val) => (val.length === 0 ? undefined : val))
      .optional(),
  })
  .strip();

export const GenerationInputsSchema = z
  .object({
    photoCount: z.number().int().min(0).max(500),
    videosEnabled: z.boolean(),
    videoCount: z.number().int().min(0).max(100),
    textWallCount: z.number().int().min(0).max(200),
  })
  .strict()
  .superRefine((inp, ctx) => {
    if (!inp.videosEnabled && inp.videoCount !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["videoCount"],
        message: "videoCount must be 0 when videosEnabled is false",
      });
    }
    if (inp.videosEnabled && inp.videoCount < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["videoCount"],
        message: "videoCount must be at least 1 when videosEnabled is true",
      });
    }
  });

export const GenerationSchema = z
  .object({
    generatorVersion: z.string(),
    seed: z.union([z.number().int(), z.string()]),
    inputs: GenerationInputsSchema,
    tier: LayoutTierSchema,
    shape: LayoutShapeSchema,
  })
  .strict();

export const RoomSchema = z
  .object({
    id: IdSchema,
    kind: RoomKindSchema,
    name: LocalizedTextSchema,
    level: z.number().int().min(-1).max(5),
    floorY: z.number().optional(),
    footprint: z.array(Vec2Schema).min(3).max(64),
    height: z.number().min(2).max(14),
    themeOverrideId: IdSchema.optional(),
    secret: z
      .object({
        unlockAt: TimestampSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const WallSchema = z
  .object({
    id: IdSchema,
    roomIds: z.array(IdSchema).min(1).max(2),
    start: Vec2Schema,
    end: Vec2Schema,
    level: z.number().int(),
    height: z.number().min(1),
    thickness: z.number().min(0.05).max(1),
  })
  .strict();

export const DoorSchema = z
  .object({
    id: IdSchema,
    roomIds: z.tuple([IdSchema, IdSchema]),
    position: Vec3Schema,
    rotationY: z.number(),
    width: z.number().min(0.8).max(6),
    height: z.number().min(1.8).max(6),
    style: z.enum(["open", "arch", "door", "glass", "curtain"]),
  })
  .strict();

export const ConnectorSchema = z
  .object({
    id: IdSchema,
    kind: z.enum(["stairs", "ramp"]),
    fromRoomId: IdSchema,
    toRoomId: IdSchema,
    start: Vec3Schema,
    end: Vec3Schema,
    width: z.number().min(1),
  })
  .strict();

export const ColliderSchema = z
  .object({
    id: IdSchema,
    type: z.literal("box"),
    center: Vec3Schema,
    size: Vec3Schema,
    rotationY: z.number(),
  })
  .strict();

export const SlotSchema = z
  .object({
    id: IdSchema,
    roomId: IdSchema,
    wallId: IdSchema.optional(),
    kind: z.enum(["image", "video", "text", "any"]),
    position: Vec3Schema,
    rotationY: z.number(),
    maxWidth: z.number().min(0.3),
    maxHeight: z.number().min(0.3),
    row: z.number().int().min(0).max(2).optional(),
    special: z.enum(["welcome", "message", "guestbook", "mainHall", "cinemaScreen"]).optional(),
  })
  .strict();

export const PlacedPropSchema = z
  .object({
    id: IdSchema,
    propId: IdSchema,
    position: Vec3Schema,
    rotationY: z.number(),
    scale: z.number().min(0.1).max(10).optional(),
  })
  .strict();

export const SpawnPointSchema = z
  .object({
    id: IdSchema,
    role: z.enum(["host", "guest", "any"]),
    position: Vec3Schema,
    rotationY: z.number(),
  })
  .strict();

export const MinimapSchema = z
  .object({
    bounds: z
      .object({
        min: Vec2Schema,
        max: Vec2Schema,
      })
      .strict(),
    levels: z.number().int().min(1).max(6),
  })
  .strict();

export const LayoutSchema = z
  .object({
    generation: GenerationSchema,
    rooms: z.array(RoomSchema).min(1).max(120),
    walls: z.array(WallSchema),
    doors: z.array(DoorSchema),
    connectors: z.array(ConnectorSchema).optional(),
    colliders: z.array(ColliderSchema),
    slots: z.array(SlotSchema).min(1),
    props: z.array(PlacedPropSchema).optional(),
    spawnPoints: z.array(SpawnPointSchema).min(2),
    minimap: MinimapSchema,
  })
  .strict();

export const MediaVariantSchema = z
  .object({
    key: z.enum(["thumb", "wall", "medium", "large", "master", "poster", "video480", "video720"]),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    mimeType: z.string().min(3).max(64).optional(),
    sizeBytes: z.number().int().min(1).optional(),
  })
  .strict();

export const MediaRefSchema = z
  .object({
    mediaId: IdSchema,
    kind: z.enum(["image", "video"]),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    blurhash: z.string().max(100).optional(),
    durationSec: z.number().min(0).optional(),
    posterMediaId: IdSchema.optional(),
    variants: z.array(MediaVariantSchema).optional(),
    masterWidth: z.number().int().min(1).optional(),
    masterHeight: z.number().int().min(1).optional(),
    hasAlpha: z.boolean().optional(),
    pipelineVersion: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const ArtworkSchema = z
  .object({
    id: IdSchema,
    slotId: IdSchema,
    media: MediaRefSchema,
    frameStyleId: IdSchema.optional(),
    matColor: ColorSchema.optional(),
    caption: LocalizedTextSchema.optional(),
    takenAt: DateOnlySchema.optional(),
    isFavorite: z.boolean().optional(),
    audioNoteId: IdSchema.optional(),
    order: z.number().int().min(0).optional(),
  })
  .strict();

export const WallTextSchema = z
  .object({
    id: IdSchema,
    slotId: IdSchema,
    role: z.enum(["welcome", "message", "guestbookTitle", "decor", "loveLetter"]),
    text: LocalizedTextSchema,
    styleId: IdSchema,
    occasionTemplateId: IdSchema.optional(),
    fontId: IdSchema.optional(),
    color: ColorSchema.optional(),
    scale: z.number().min(0.2).max(3).optional(),
    direction: z.enum(["auto", "ltr", "rtl"]).optional(),
    animation: z.enum(["none", "writeOn", "glow", "float", "sparkle"]).optional(),
  })
  .strict();

export const GuestbookEntrySchema = z
  .object({
    id: IdSchema,
    slotId: IdSchema,
    authorRole: z.enum(["host", "guest"]),
    text: z.string().max(500),
    color: ColorSchema.optional(),
    createdAt: TimestampSchema,
  })
  .strict();

export const AudioNoteSchema = z
  .object({
    id: IdSchema,
    artworkId: IdSchema,
    mediaId: IdSchema,
    durationSec: z.number().min(0).max(60),
    transcript: LocalizedTextSchema.optional(),
  })
  .strict();

export const SettingsSchema = z
  .object({
    music: z
      .object({
        trackId: IdSchema.optional(),
        volume: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    ambientId: IdSchema.optional(),
    timeOfDay: z.enum(["day", "golden", "dusk", "night"]).optional(),
    defaultView: z.enum(["first", "third"]).optional(),
    allowGuestbook: z.boolean().optional(),
    captionsOn: z.boolean().optional(),
  })
  .strict();

export const MuseumSchema = z
  .object({
    $schema: z.string().optional(),
    schemaVersion: SchemaVersionSchema,
    id: IdSchema,
    meta: MetaSchema,
    theme: z
      .object({
        themeId: IdSchema,
        version: z.string(),
        paletteOverride: PaletteOverrideSchema.optional(),
      })
      .strict(),
    characters: z
      .object({
        host: CharacterSchema.optional(),
        guest: CharacterSchema.optional(),
      })
      .strict()
      .optional(),
    layout: LayoutSchema,
    artworks: z.array(ArtworkSchema).max(500),
    wallTexts: z.array(WallTextSchema).max(200),
    guestbookEntries: z.array(GuestbookEntrySchema).max(1000).optional(),
    audioNotes: z.array(AudioNoteSchema).max(500).optional(),
    settings: SettingsSchema.optional(),
    surprise: z
      .object({
        opensAt: TimestampSchema,
        teaserText: LocalizedTextSchema.optional(),
      })
      .strict()
      .optional(),
    access: z
      .object({
        passcodeRequired: z.boolean().optional(),
        expiresAt: TimestampSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type Museum = z.infer<typeof MuseumSchema>;
export type MuseumLayout = z.infer<typeof LayoutSchema>;
export type MuseumRoom = z.infer<typeof RoomSchema>;
export type MuseumSlot = z.infer<typeof SlotSchema>;
export type MuseumArtwork = z.infer<typeof ArtworkSchema>;
export type MuseumWallText = z.infer<typeof WallTextSchema>;
export type GuestbookEntry = z.infer<typeof GuestbookEntrySchema>;
export type MuseumCollider = z.infer<typeof ColliderSchema>;
