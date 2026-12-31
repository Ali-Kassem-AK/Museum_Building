import { z } from "zod";
import { IdSchema } from "./primitives.js";
import { MAX_SONG_BYTES } from "./mediaLimits.js";

/**
 * Shared Music in the Museum — Contract, Validation, and Room Sync Helpers.
 */

export const MUSIC_TITLE_MAX_LEN = 80;
export const MUSIC_ARTIST_MAX_LEN = 60;
export const MUSIC_DELETE_UNDO_WINDOW_MS = 6_000;
export const MUSIC_DEFAULT_VISITOR_VOLUME = 60;
export const MUSIC_DRIFT_THRESHOLD_SEC = 1.5;
export const MUSIC_PRELOAD_REMAINING_SEC = 20;
export const MUSIC_FADE_MS = 300;
export const MUSIC_VOICE_DUCK_FACTOR = 0.3;
export const MUSIC_VOICE_RESTORE_DELAY_MS = 1_000;
export const MUSIC_ERROR_SKIP_DELAY_MS = 3_000;
export const MUSIC_MAX_CONSECUTIVE_ERRORS = 3;
export const MUSIC_PREV_RESTART_THRESHOLD_SEC = 3;
export const MUSIC_UPLOAD_CONCURRENCY = 3;

export const SHARE_MEDIA_COOKIE_NAME = "om_share_media";
export const SHARE_MEDIA_COOKIE_TTL_SEC = 3_600; // 1 hour

export const MusicRepeatModeSchema = z.enum(["off", "all", "one"]);
export type MusicRepeatMode = z.infer<typeof MusicRepeatModeSchema>;

export const MusicMimeTypeSchema = z.enum(["audio/mpeg", "audio/mp4", "audio/aac"]);
export type MusicMimeType = z.infer<typeof MusicMimeTypeSchema>;

function stripMusicControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i]!;
    }
  }
  return out;
}

export function stripFileExtension(fileName: string): string {
  const clean = fileName.trim().replace(/^.*[/\\]/, "");
  const dot = clean.lastIndexOf(".");
  if (dot > 0) return clean.slice(0, dot).trim();
  return clean;
}

export function sanitizeSongTitle(raw: string | null | undefined, fallbackFileName?: string): string {
  const candidate = stripMusicControlChars(raw ?? "").trim();
  if (candidate.length > 0) {
    return candidate.slice(0, MUSIC_TITLE_MAX_LEN);
  }
  const fromFile = stripMusicControlChars(stripFileExtension(fallbackFileName ?? "")).trim();
  if (fromFile.length > 0) {
    return fromFile.slice(0, MUSIC_TITLE_MAX_LEN);
  }
  return "Untitled";
}

export function sanitizeSongArtist(raw: string | null | undefined): string {
  return stripMusicControlChars(raw ?? "").trim().slice(0, MUSIC_ARTIST_MAX_LEN);
}

export const MuseumSongSchema = z
  .object({
    id: IdSchema,
    museumId: IdSchema,
    mediaId: IdSchema,
    title: z.string().trim().min(1).max(MUSIC_TITLE_MAX_LEN),
    artist: z.string().trim().max(MUSIC_ARTIST_MAX_LEN),
    durationSec: z.number().finite().min(0).max(36_000),
    sizeBytes: z.number().int().min(1).max(MAX_SONG_BYTES),
    mimeType: MusicMimeTypeSchema,
    sha256: z.string().regex(/^[0-9a-f]{64}$/i),
    hasCover: z.boolean(),
    audioUrl: z.string().min(1),
    coverUrl: z.string().min(1).nullable(),
    audioObjectKey: z.string().min(1),
    coverObjectKey: z.string().min(1).nullable(),
    position: z.number().int().min(0),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type MuseumSong = z.infer<typeof MuseumSongSchema>;

export const MuseumMusicSettingsSchema = z
  .object({
    startOnEnter: z.boolean(),
    allowVisitorControl: z.boolean(),
    firstSongId: IdSchema.nullable(),
    defaultVisitorVolume: z.number().int().min(0).max(100),
  })
  .strict();
export type MuseumMusicSettings = z.infer<typeof MuseumMusicSettingsSchema>;

export const MuseumMusicSettingsPatchSchema = z
  .object({
    startOnEnter: z.boolean().optional(),
    allowVisitorControl: z.boolean().optional(),
    firstSongId: IdSchema.nullable().optional(),
    defaultVisitorVolume: z.number().int().min(0).max(100).optional(),
  })
  .strict();
export type MuseumMusicSettingsPatch = z.infer<typeof MuseumMusicSettingsPatchSchema>;

export const CreateMuseumSongSchema = z
  .object({
    mediaId: IdSchema,
    title: z
      .string()
      .trim()
      .min(1)
      .max(MUSIC_TITLE_MAX_LEN)
      .transform((v) => stripMusicControlChars(v).trim()),
    artist: z
      .string()
      .trim()
      .max(MUSIC_ARTIST_MAX_LEN)
      .default("")
      .transform((v) => stripMusicControlChars(v).trim()),
    durationSec: z.number().finite().min(0).max(36_000),
    sha256: z
      .string()
      .trim()
      .regex(/^[0-9a-f]{64}$/i)
      .transform((v) => v.toLowerCase()),
    hasCover: z.boolean().default(false),
  })
  .strict()
  .refine((v) => v.title.length >= 1, { path: ["title"], message: "Title is required" });
export type CreateMuseumSongInput = z.infer<typeof CreateMuseumSongSchema>;

export const RenameMuseumSongSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(MUSIC_TITLE_MAX_LEN)
      .transform((v) => stripMusicControlChars(v).trim()),
    artist: z
      .string()
      .trim()
      .max(MUSIC_ARTIST_MAX_LEN)
      .default("")
      .transform((v) => stripMusicControlChars(v).trim()),
  })
  .strict()
  .refine((v) => v.title.length >= 1, { path: ["title"], message: "Title is required" });
export type RenameMuseumSongInput = z.infer<typeof RenameMuseumSongSchema>;

export const ReorderMuseumSongsSchema = z
  .object({
    songIds: z.array(IdSchema).min(0).max(50),
  })
  .strict();
export type ReorderMuseumSongsInput = z.infer<typeof ReorderMuseumSongsSchema>;

export const MuseumMusicLibrarySchema = z
  .object({
    songs: z.array(MuseumSongSchema).max(50),
    settings: MuseumMusicSettingsSchema,
    revision: z.number().int().min(0),
  })
  .strict();
export type MuseumMusicLibrary = z.infer<typeof MuseumMusicLibrarySchema>;

export const MusicRoomStateSchema = z
  .object({
    queueOrder: z.array(IdSchema).max(50),
    songId: IdSchema.nullable(),
    playing: z.boolean(),
    position: z.number().finite().min(0).max(36_000),
    serverStartTime: z.number().int().min(0),
    shuffle: z.boolean(),
    repeat: MusicRepeatModeSchema,
    revision: z.number().int().min(0),
    allowVisitorControl: z.boolean(),
    startOnEnter: z.boolean(),
    firstSongId: IdSchema.nullable(),
    defaultVisitorVolume: z.number().int().min(0).max(100),
  })
  .strict();
export type MusicRoomState = z.infer<typeof MusicRoomStateSchema>;

export const MusicTicketConfigSchema = z
  .object({
    allowVisitorControl: z.boolean(),
    startOnEnter: z.boolean(),
    firstSongId: IdSchema.nullable(),
    defaultVisitorVolume: z.number().int().min(0).max(100),
    songIds: z.array(IdSchema).max(50),
    songDurations: z.record(IdSchema, z.number().finite().min(0).max(36_000)).optional(),
  })
  .strict();
export type MusicTicketConfig = z.infer<typeof MusicTicketConfigSchema>;

export function createDefaultMusicSettings(): MuseumMusicSettings {
  return {
    startOnEnter: true,
    allowVisitorControl: false,
    firstSongId: null,
    defaultVisitorVolume: MUSIC_DEFAULT_VISITOR_VOLUME,
  };
}

export function resolveConfiguredFirstSongId(
  songIds: readonly string[],
  firstSongId: string | null | undefined,
): string | null {
  if (songIds.length === 0) return null;
  if (firstSongId && songIds.includes(firstSongId)) return firstSongId;
  return songIds[0] ?? null;
}

export function createInitialMusicRoomState(
  songIds: readonly string[],
  settings: MuseumMusicSettings = createDefaultMusicSettings(),
  nowMs = Date.now(),
): MusicRoomState {
  const queueOrder = [...songIds];
  return {
    queueOrder,
    songId: null,
    playing: false,
    position: 0,
    serverStartTime: Math.floor(nowMs),
    shuffle: false,
    repeat: "off",
    revision: 0,
    allowVisitorControl: settings.allowVisitorControl,
    startOnEnter: settings.startOnEnter,
    firstSongId: settings.firstSongId && queueOrder.includes(settings.firstSongId) ? settings.firstSongId : null,
    defaultVisitorVolume: settings.defaultVisitorVolume,
  };
}

/**
 * Computes the expected live playback position in seconds for a `MusicRoomState` at `nowServerMs`.
 */
export function computeLivePlaybackPosition(
  state: Pick<MusicRoomState, "playing" | "position" | "serverStartTime">,
  nowServerMs: number,
  durationSec?: number,
): number {
  const base = Number.isFinite(state.position) && state.position >= 0 ? state.position : 0;
  let computed = base;
  if (state.playing && Number.isFinite(state.serverStartTime)) {
    const elapsedSec = Math.max(0, (nowServerMs - state.serverStartTime) / 1000);
    computed = base + elapsedSec;
  }
  if (typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0) {
    return Math.min(durationSec, Math.max(0, computed));
  }
  return Math.max(0, computed);
}

/**
 * Formats seconds into tabular `m:ss` (or `h:mm:ss` when >= 1 hour).
 */
export function formatMusicTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
