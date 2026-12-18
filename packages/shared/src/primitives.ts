import { z } from "zod";

export const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id format");
export const Vec2Schema = z.tuple([z.number(), z.number()]);
export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
export const ColorSchema = z
  .string()
  .regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "Invalid hex color");
export const TimestampSchema = z.string().datetime({ offset: true });
export const DateOnlySchema = z.string().date();
export const SchemaVersionSchema = z.string().regex(/^1\.\d+\.\d+$/, "Unsupported schemaVersion");

export const LocaleSchema = z.enum(["en", "ar"]);
export type Locale = z.infer<typeof LocaleSchema>;

export const LocalizedTextSchema = z
  .object({
    en: z.string().max(2000).optional(),
    ar: z.string().max(2000).optional(),
  })
  .strict()
  .refine((val) => val.en !== undefined || val.ar !== undefined, {
    message: "localizedText must include at least one language (en or ar)",
  });
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

export const OccasionSchema = z.enum([
  "none",
  "birthday",
  "valentine",
  "anniversary",
  "wedding",
  "christmas",
  "newyear",
  "eid",
  "ramadan",
  "graduation",
  "missYou",
  "custom",
]);
export type Occasion = z.infer<typeof OccasionSchema>;

export const RoomKindSchema = z.enum([
  "lobby",
  "hall",
  "gallery",
  "cinema",
  "nook",
  "loveLetter",
  "secret",
  "corridor",
  "outdoor",
]);
export type RoomKind = z.infer<typeof RoomKindSchema>;

export const LayoutShapeSchema = z.enum([
  "single",
  "corridor",
  "loop",
  "hubSpoke",
  "grid",
  "spiral",
  "rotunda",
]);
export type LayoutShape = z.infer<typeof LayoutShapeSchema>;

export const LayoutTierSchema = z.enum(["cozy", "small", "multi", "wings", "campus"]);
export type LayoutTier = z.infer<typeof LayoutTierSchema>;
