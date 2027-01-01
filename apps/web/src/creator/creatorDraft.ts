import {
  ArtworkSchema,
  AvatarAppearanceSchema,
  MuseumMusicSettingsSchema,
  OCCASION_TEMPLATE_IDS,
  WallTextSchema,
  createDefaultMusicSettings,
  type AvatarAppearance,
  type Locale,
  type LocalizedText,
  type Museum,
  type MuseumArtwork,
  type MuseumLayout,
  type MuseumMusicSettings,
  type MuseumSlot,
  type MuseumWallText,
  type OccasionTemplateId,
} from "@our-museum/shared";
import {
  LayoutGenerationError,
  generateLayoutWithStats,
  type LayoutErrorCode,
  type LayoutStats,
} from "@our-museum/layout";
import { getThemePackById } from "./themeCatalog.js";

export const ACTIVE_CREATOR_DRAFT_ID = "active-creator-draft-v1";
export const CREATOR_DRAFT_SCHEMA_VERSION = 1;

export type CreatorStepId =
  | "purpose"
  | "size"
  | "theme"
  | "upload"
  | "arrange"
  | "walls"
  | "preview";

export const CREATOR_STEP_ORDER: readonly CreatorStepId[] = [
  "purpose",
  "size",
  "theme",
  "upload",
  "arrange",
  "walls",
  "preview",
];

export interface CreatorVoiceNoteRecord {
  id: string;
  artworkId: string;
  mediaId: string;
  durationSec: number;
  mimeType: string;
  createdAt: string;
}

export interface CreatorDraftSongRecord {
  id: string;
  mediaId: string;
  title: string;
  artist: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: "audio/mpeg" | "audio/mp4" | "audio/aac";
  sha256: string;
  hasCover: boolean;
  position: number;
  createdAt: string;
}

/**
 * Editable artwork record stored in a local creator draft.
 * Maps 1:1 to @our-museum/shared `MuseumArtwork` when assigned to a wall slot (`slotId !== null`).
 */
export interface CreatorArtworkRecord {
  id: string;
  /** Assigned MuseumSlot id, or null when currently in the unassigned tray. */
  slotId: string | null;
  mediaId: string;
  kind: "image" | "video";
  fileName: string;
  fingerprint: string;
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  wallWidth?: number;
  wallHeight?: number;
  largeWidth: number;
  largeHeight: number;
  /** Optional sanitized high-resolution master dimensions (present when source > 2048px). */
  masterWidth?: number;
  masterHeight?: number;
  thumbMimeType?: string;
  wallMimeType?: string;
  largeMimeType?: string;
  masterMimeType?: string;
  thumbBytes?: number;
  wallBytes?: number;
  largeBytes?: number;
  masterBytes?: number;
  hasAlpha?: boolean;
  /** Image pipeline revision (undefined/1 = legacy 1K JPEG, 2 = Phase 12 512/2048/4096 WebP+alpha). */
  pipelineVersion?: number;
  blurhash: string;
  dominantHex: string;
  dominantHue: number;
  dominantLightness: number;
  durationSec?: number;
  exifStripped: boolean;
  frameStyleId?: string;
  matColor?: string;
  caption?: LocalizedText;
  takenAt?: string;
  isFavorite?: boolean;
  audioNoteId?: string;
  order: number;
}

export interface CreatorDraft {
  id: string;
  draftVersion: number;
  updatedAt: string;
  currentStep: CreatorStepId;
  /** Free-text museum story/purpose (Step 1). */
  purposeText: string;
  /** Optional display title for the museum. */
  title: string;
  /** Free-typed collection inputs (Step 2) — never preset buckets. */
  photoCountInput: string;
  videosEnabled: boolean;
  videoCountInput: string;
  /** Selected theme pack id from ThemePack catalog (Step 3). */
  themeId: string;
  /** Deterministic layout seed (generated once per draft). */
  seed: number;
  /** Uploaded/prepared artworks & their current slot assignments. */
  artworks: CreatorArtworkRecord[];
  /** Basic per-artwork voice note metadata (Blobs live in CreatorStorageAdapter). */
  voiceNotes: Record<string, CreatorVoiceNoteRecord>;
  /** True once the creator manually drags/swaps/removes slots, prompting confirmation before auto-arrange replaces it. */
  hasManualArrangement: boolean;
  /** Monotonic counter for deterministic shuffle variations. */
  shuffleCount: number;
  /** Cached generated layout matching current counts + theme + seed. */
  layout: MuseumLayout | null;
  /** Phase 7 — Selected occasion template id (data-driven starter presets). */
  occasionTemplateId: OccasionTemplateId;
  /** Phase 7 — Optional loved-one / recipient name used on welcome wall. */
  recipientName: string;
  /** Phase 7 — Creator-authored wall texts bound to text slots in `layout.slots`. */
  wallTexts: MuseumWallText[];
  /** Phase 7 — Whether the guest can submit persistent entries to the Guestbook Wall. */
  allowGuestbook: boolean;
  /** Phase 8 — Explicit opt-in consent for future photo-based AI actions (strictly OFF by default). */
  photoAiConsent: boolean;
  /** Phase 8 — Optional accepted AI room concept notes for the museum journey. */
  aiRoomConcepts?: Array<{
    kind: "lobby" | "hall" | "gallery" | "nook" | "cinema";
    name: { en: string; ar: string };
    note: { en: string; ar: string };
  }>;
  /** Phase 8 — Optional accepted AI arrange mode hint (`date` | `color` | `story` | `shuffle`). */
  aiSuggestedArrangeMode?: "date" | "color" | "story" | "shuffle";
  /** Phase 9 — Creator's customized host avatar persisted via autosave & publish. */
  hostCharacter?: AvatarAppearance;
  /** Shared Music — Songs added before the first save, stored locally in IndexedDB. */
  draftSongs?: CreatorDraftSongRecord[];
  /** Shared Music — Music settings kept with the unsaved draft until first save. */
  musicSettings?: MuseumMusicSettings;
}

export interface SizeValidationResult {
  ok: true;
  photoCount: number;
  videosEnabled: boolean;
  videoCount: number;
  layout: MuseumLayout;
  stats: LayoutStats;
}

export interface SizeValidationFailure {
  ok: false;
  errorKey:
    | "invalidPhotoCount"
    | "photoCountRange"
    | "invalidVideoCount"
    | "videoCountRange"
    | "tooManyItems"
    | "infeasibleLayout";
  code: LayoutErrorCode;
}

export function createInitialCreatorDraft(seed = 202640): CreatorDraft {
  return {
    id: ACTIVE_CREATOR_DRAFT_ID,
    draftVersion: CREATOR_DRAFT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    currentStep: "purpose",
    purposeText: "",
    title: "",
    photoCountInput: "20",
    videosEnabled: false,
    videoCountInput: "0",
    themeId: "cherry-blossom-garden",
    seed,
    artworks: [],
    voiceNotes: {},
    hasManualArrangement: false,
    shuffleCount: 0,
    layout: null,
    occasionTemplateId: "custom",
    recipientName: "",
    wallTexts: [],
    allowGuestbook: true,
    photoAiConsent: false,
    draftSongs: [],
    musicSettings: createDefaultMusicSettings(),
  };
}

/**
 * Safely validates and restores a persisted draft object from IndexedDB without crashing on
 * corrupt or partial data.
 */
export function sanitizeLoadedDraft(raw: unknown): CreatorDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<CreatorDraft>;
  if (typeof obj.id !== "string" || obj.draftVersion !== CREATOR_DRAFT_SCHEMA_VERSION) {
    return null;
  }

  const base = createInitialCreatorDraft(
    typeof obj.seed === "number" && Number.isSafeInteger(obj.seed) ? obj.seed : 202640,
  );
  const step: CreatorStepId = CREATOR_STEP_ORDER.includes(obj.currentStep as CreatorStepId)
    ? (obj.currentStep as CreatorStepId)
    : "purpose";

  const artworks = Array.isArray(obj.artworks)
    ? obj.artworks.filter(
        (a): a is CreatorArtworkRecord =>
          Boolean(
            a &&
              typeof a.id === "string" &&
              typeof a.mediaId === "string" &&
              (a.kind === "image" || a.kind === "video") &&
              typeof a.width === "number" &&
              typeof a.height === "number",
          ),
      )
    : [];

  const voiceNotes: Record<string, CreatorVoiceNoteRecord> = {};
  if (obj.voiceNotes && typeof obj.voiceNotes === "object") {
    for (const [k, v] of Object.entries(obj.voiceNotes)) {
      if (v && typeof v.id === "string" && typeof v.mediaId === "string") {
        voiceNotes[k] = v;
      }
    }
  }

  return {
    ...base,
    id: obj.id,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : base.updatedAt,
    currentStep: step,
    purposeText: typeof obj.purposeText === "string" ? obj.purposeText : "",
    title: typeof obj.title === "string" ? obj.title : "",
    photoCountInput:
      typeof obj.photoCountInput === "string" ? obj.photoCountInput : base.photoCountInput,
    videosEnabled: typeof obj.videosEnabled === "boolean" ? obj.videosEnabled : false,
    videoCountInput:
      typeof obj.videoCountInput === "string" ? obj.videoCountInput : base.videoCountInput,
    themeId: typeof obj.themeId === "string" ? obj.themeId : base.themeId,
    artworks,
    voiceNotes,
    hasManualArrangement: Boolean(obj.hasManualArrangement),
    shuffleCount:
      typeof obj.shuffleCount === "number" && Number.isFinite(obj.shuffleCount)
        ? obj.shuffleCount
        : 0,
    layout: obj.layout && typeof obj.layout === "object" && Array.isArray(obj.layout.rooms)
      ? obj.layout
      : null,
    occasionTemplateId: OCCASION_TEMPLATE_IDS.includes(obj.occasionTemplateId as OccasionTemplateId)
      ? (obj.occasionTemplateId as OccasionTemplateId)
      : "custom",
    recipientName: typeof obj.recipientName === "string" ? obj.recipientName.slice(0, 60) : "",
    wallTexts: Array.isArray(obj.wallTexts)
      ? obj.wallTexts.filter((wt): wt is MuseumWallText => WallTextSchema.safeParse(wt).success)
      : [],
    allowGuestbook: typeof obj.allowGuestbook === "boolean" ? obj.allowGuestbook : true,
    // Security invariant: photo-based AI consent defaults strictly OFF unless explicitly confirmed.
    photoAiConsent: obj.photoAiConsent === true,
    ...(Array.isArray(obj.aiRoomConcepts) ? { aiRoomConcepts: obj.aiRoomConcepts } : {}),
    ...(obj.aiSuggestedArrangeMode === "date" ||
    obj.aiSuggestedArrangeMode === "color" ||
    obj.aiSuggestedArrangeMode === "story" ||
    obj.aiSuggestedArrangeMode === "shuffle"
      ? { aiSuggestedArrangeMode: obj.aiSuggestedArrangeMode }
      : {}),
    ...(() => {
      if (!obj.hostCharacter || typeof obj.hostCharacter !== "object") return {};
      const parsed = AvatarAppearanceSchema.safeParse(obj.hostCharacter);
      return parsed.success ? { hostCharacter: parsed.data } : {};
    })(),
    draftSongs: Array.isArray(obj.draftSongs)
      ? obj.draftSongs
          .filter(
            (s): s is CreatorDraftSongRecord =>
              Boolean(
                s &&
                  typeof s.id === "string" &&
                  typeof s.mediaId === "string" &&
                  typeof s.title === "string" &&
                  typeof s.artist === "string" &&
                  typeof s.durationSec === "number" &&
                  typeof s.sizeBytes === "number" &&
                  (s.mimeType === "audio/mpeg" ||
                    s.mimeType === "audio/mp4" ||
                    s.mimeType === "audio/aac") &&
                  typeof s.sha256 === "string",
              ),
          )
          .map((s, idx) => ({
            ...s,
            hasCover: Boolean(s.hasCover),
            position: typeof s.position === "number" ? s.position : idx,
            createdAt: typeof s.createdAt === "string" ? s.createdAt : base.updatedAt,
          }))
      : [],
    musicSettings: (() => {
      if (!obj.musicSettings || typeof obj.musicSettings !== "object") {
        return createDefaultMusicSettings();
      }
      const parsed = MuseumMusicSettingsSchema.safeParse(obj.musicSettings);
      return parsed.success ? parsed.data : createDefaultMusicSettings();
    })(),
  };
}

/**
 * Validates free-typed collection size inputs and generates the real Phase 2 deterministic
 * MuseumLayout for the active theme pack. Maps all generator errors to friendly i18n keys.
 */
export function validateAndGenerateDraftLayout(
  photoCountRaw: string,
  videosEnabled: boolean,
  videoCountRaw: string,
  themeId: string,
  seed: number,
): SizeValidationResult | SizeValidationFailure {
  const trimmedPhotos = photoCountRaw.trim();
  if (!/^\d+$/.test(trimmedPhotos)) {
    return { ok: false, errorKey: "invalidPhotoCount", code: "INVALID_INPUT" };
  }
  const photoCount = Number(trimmedPhotos);
  if (!Number.isSafeInteger(photoCount) || photoCount < 0 || photoCount > 500) {
    return {
      ok: false,
      errorKey: photoCount > 500 ? "tooManyItems" : "photoCountRange",
      code: photoCount > 500 ? "TOO_MANY_ITEMS" : "INVALID_INPUT",
    };
  }

  let videoCount = 0;
  if (videosEnabled) {
    const trimmedVideos = videoCountRaw.trim();
    if (!/^\d+$/.test(trimmedVideos)) {
      return { ok: false, errorKey: "invalidVideoCount", code: "INVALID_VIDEO_CONFIG" };
    }
    videoCount = Number(trimmedVideos);
    if (!Number.isSafeInteger(videoCount) || videoCount < 1 || videoCount > 100) {
      return {
        ok: false,
        errorKey: videoCount > 100 ? "tooManyItems" : "videoCountRange",
        code: videoCount > 100 ? "TOO_MANY_ITEMS" : "INVALID_VIDEO_CONFIG",
      };
    }
  }

  const theme = getThemePackById(themeId);
  const benchProp = theme.props?.find((p) => p.id === "prop_bench")?.id;

  try {
    const { layout, stats } = generateLayoutWithStats(
      {
        photoCount,
        videosEnabled,
        videoCount,
      },
      theme.layoutPreferences,
      seed,
      benchProp ? { benchPropId: benchProp } : undefined,
    );

    return {
      ok: true,
      photoCount,
      videosEnabled,
      videoCount,
      layout,
      stats,
    };
  } catch (err) {
    if (err instanceof LayoutGenerationError) {
      if (err.code === "TOO_MANY_ITEMS") {
        return { ok: false, errorKey: "tooManyItems", code: err.code };
      }
      if (err.code === "INVALID_VIDEO_CONFIG") {
        return { ok: false, errorKey: "videoCountRange", code: err.code };
      }
      return { ok: false, errorKey: "infeasibleLayout", code: err.code };
    }
    return { ok: false, errorKey: "infeasibleLayout", code: "LAYOUT_INFEASIBLE" };
  }
}

/**
 * Checks whether an artwork of kind ("image" | "video") can be placed on a given MuseumSlot.
 */
export function isSlotCompatibleWithArtwork(
  slot: MuseumSlot,
  kind: "image" | "video",
): boolean {
  if (slot.kind === "text") return false;
  if (slot.kind === "any") return true;
  return slot.kind === kind;
}

/**
 * Converts all assigned CreatorArtworkRecords in a draft into strict `@our-museum/shared`
 * `MuseumArtwork[]` objects validated by `ArtworkSchema` for rendering inside Phase 3 `ArtworkLayer`.
 */
export function buildMuseumArtworksFromDraft(draft: CreatorDraft): MuseumArtwork[] {
  const layout = draft.layout;
  if (!layout) return [];
  const slotById = new Map<string, MuseumSlot>();
  for (const s of layout.slots) slotById.set(s.id, s);

  const result: MuseumArtwork[] = [];
  for (const rec of draft.artworks) {
    if (!rec.slotId) continue;
    const slot = slotById.get(rec.slotId);
    if (!slot || !isSlotCompatibleWithArtwork(slot, rec.kind)) continue;

    const captionClean =
      rec.caption && (rec.caption.en?.trim() || rec.caption.ar?.trim())
        ? {
            ...(rec.caption.en?.trim() ? { en: rec.caption.en.trim() } : {}),
            ...(rec.caption.ar?.trim() ? { ar: rec.caption.ar.trim() } : {}),
          }
        : undefined;

    const candidate: MuseumArtwork = {
      id: rec.id,
      slotId: rec.slotId,
      media: {
        mediaId: rec.mediaId,
        kind: rec.kind,
        width: Math.max(1, Math.round(rec.width)),
        height: Math.max(1, Math.round(rec.height)),
        ...(rec.blurhash ? { blurhash: rec.blurhash } : {}),
        ...(rec.kind === "video" && rec.durationSec !== undefined
          ? { durationSec: Math.max(0, rec.durationSec) }
          : {}),
        variants:
          rec.kind === "image"
            ? [
                {
                  key: "thumb",
                  width: Math.max(1, rec.thumbWidth),
                  height: Math.max(1, rec.thumbHeight),
                  ...(rec.thumbMimeType ? { mimeType: rec.thumbMimeType } : {}),
                  ...(rec.thumbBytes && rec.thumbBytes > 0 ? { sizeBytes: Math.round(rec.thumbBytes) } : {}),
                },
                ...(rec.wallWidth && rec.wallHeight
                  ? [
                      {
                        key: "wall" as const,
                        width: Math.max(1, rec.wallWidth),
                        height: Math.max(1, rec.wallHeight),
                        ...(rec.wallMimeType ? { mimeType: rec.wallMimeType } : {}),
                        ...(rec.wallBytes && rec.wallBytes > 0 ? { sizeBytes: Math.round(rec.wallBytes) } : {}),
                      },
                    ]
                  : []),
                {
                  key: "large",
                  width: Math.max(1, rec.largeWidth),
                  height: Math.max(1, rec.largeHeight),
                  ...(rec.largeMimeType ? { mimeType: rec.largeMimeType } : {}),
                  ...(rec.largeBytes && rec.largeBytes > 0 ? { sizeBytes: Math.round(rec.largeBytes) } : {}),
                },
                ...(rec.masterWidth && rec.masterHeight
                  ? [
                      {
                        key: "master" as const,
                        width: Math.max(1, rec.masterWidth),
                        height: Math.max(1, rec.masterHeight),
                        ...(rec.masterMimeType ? { mimeType: rec.masterMimeType } : {}),
                        ...(rec.masterBytes && rec.masterBytes > 0 ? { sizeBytes: Math.round(rec.masterBytes) } : {}),
                      },
                    ]
                  : []),
              ]
            : [
                { key: "poster", width: Math.max(1, rec.thumbWidth), height: Math.max(1, rec.thumbHeight) },
                { key: "video720", width: Math.max(1, rec.width), height: Math.max(1, rec.height) },
              ],
        ...(rec.kind === "image" && rec.masterWidth && rec.masterHeight
          ? { masterWidth: Math.max(1, rec.masterWidth), masterHeight: Math.max(1, rec.masterHeight) }
          : {}),
        ...(rec.hasAlpha ? { hasAlpha: true } : {}),
        ...(rec.pipelineVersion ? { pipelineVersion: rec.pipelineVersion } : {}),
      },
      ...(rec.frameStyleId ? { frameStyleId: rec.frameStyleId } : {}),
      ...(rec.matColor ? { matColor: rec.matColor } : {}),
      ...(captionClean ? { caption: captionClean } : {}),
      ...(rec.takenAt && /^\d{4}-\d{2}-\d{2}$/.test(rec.takenAt) ? { takenAt: rec.takenAt } : {}),
      ...(rec.isFavorite ? { isFavorite: true } : {}),
      ...(rec.audioNoteId && draft.voiceNotes[rec.audioNoteId]
        ? { audioNoteId: rec.audioNoteId }
        : {}),
      order: Math.max(0, Math.floor(rec.order)),
    };

    result.push(ArtworkSchema.parse(candidate));
  }

  return result;
}

/**
 * Reconciles `draft.wallTexts` whenever `layout` regenerates:
 * - Rebinds `welcome`, `loveLetter` (`message`), and `guestbookTitle` (`guestbook`) onto
 *   their reserved special slots in the new layout.
 * - Preserves custom wall texts whose `slotId` still exists as a free `text` slot, or
 *   reassigns them deterministically to the next available regular `text` slot.
 * - Never overlaps artworks or duplicate text slots.
 */
export function reconcileWallTextsWithLayout(
  wallTexts: readonly MuseumWallText[],
  layout: MuseumLayout,
): MuseumWallText[] {
  const slotById = new Map<string, MuseumSlot>();
  for (const s of layout.slots) slotById.set(s.id, s);

  const welcomeSlot = layout.slots.find((s) => s.special === "welcome");
  const messageSlot = layout.slots.find((s) => s.special === "message");
  const guestbookSlot = layout.slots.find((s) => s.special === "guestbook");
  const regularTextSlots = layout.slots.filter((s) => s.kind === "text" && !s.special);

  const used = new Set<string>();
  const out: MuseumWallText[] = [];

  for (const wt of wallTexts) {
    let targetSlotId: string | null = null;
    if (wt.role === "welcome" && welcomeSlot && !used.has(welcomeSlot.id)) {
      targetSlotId = welcomeSlot.id;
    } else if (wt.role === "loveLetter" && messageSlot && !used.has(messageSlot.id)) {
      targetSlotId = messageSlot.id;
    } else if (wt.role === "guestbookTitle" && guestbookSlot && !used.has(guestbookSlot.id)) {
      targetSlotId = guestbookSlot.id;
    } else {
      const existing = slotById.get(wt.slotId);
      if (existing && (existing.kind === "text" || existing.kind === "any") && !used.has(existing.id)) {
        targetSlotId = existing.id;
      } else {
        const free = regularTextSlots.find((s) => !used.has(s.id));
        if (free) targetSlotId = free.id;
      }
    }

    if (!targetSlotId) continue;
    used.add(targetSlotId);
    out.push(targetSlotId === wt.slotId ? wt : { ...wt, slotId: targetSlotId });
  }

  return out;
}

/**
 * Produces strictly `WallTextSchema`-validated `MuseumWallText[]` bound to valid text slots
 * in `draft.layout`, filtering out empty entries.
 */
export function buildMuseumWallTextsFromDraft(draft: CreatorDraft): MuseumWallText[] {
  if (!draft.layout) return [];
  const reconciled = reconcileWallTextsWithLayout(draft.wallTexts, draft.layout);
  const out: MuseumWallText[] = [];
  for (const wt of reconciled) {
    const en = wt.text.en?.trim() ?? "";
    const ar = wt.text.ar?.trim() ?? "";
    if (!en && !ar) continue;
    const cleaned: MuseumWallText = {
      ...wt,
      text: {
        ...(en ? { en } : {}),
        ...(ar ? { ar } : {}),
      },
    };
    const parsed = WallTextSchema.safeParse(cleaned);
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out;
}

/**
 * Hydrates an editable `CreatorDraft` from a saved cloud `Museum` document
 * so the existing Creator Wizard can edit an owned museum at `/museums/:id/edit`.
 */
export function museumToCreatorDraft(museum: Museum, locale: Locale): CreatorDraft {
  const inputs = museum.layout.generation.inputs;
  const seed =
    typeof museum.layout.generation.seed === "number" &&
    Number.isSafeInteger(museum.layout.generation.seed)
      ? museum.layout.generation.seed
      : 202640;

  const title =
    (locale === "ar"
      ? museum.meta.title.ar ?? museum.meta.title.en
      : museum.meta.title.en ?? museum.meta.title.ar) ?? "";

  const voiceNotes: Record<string, CreatorVoiceNoteRecord> = {};
  for (const note of museum.audioNotes ?? []) {
    voiceNotes[note.id] = {
      id: note.id,
      artworkId: note.artworkId,
      mediaId: note.mediaId,
      durationSec: note.durationSec,
      mimeType: "audio/webm",
      createdAt: museum.meta.updatedAt,
    };
  }

  const artworks: CreatorArtworkRecord[] = museum.artworks.map((art, idx) => {
    const thumbVar = art.media.variants?.find((v) => v.key === "thumb" || v.key === "poster");
    const wallVar = art.media.variants?.find((v) => v.key === "wall");
    const largeVar = art.media.variants?.find((v) => v.key === "large" || v.key === "video720");
    const masterVar = art.media.variants?.find((v) => v.key === "master");
    return {
      id: art.id,
      slotId: art.slotId,
      mediaId: art.media.mediaId,
      kind: art.media.kind,
      fileName: art.caption?.en ?? art.caption?.ar ?? `exhibit-${idx + 1}`,
      fingerprint: `remote_${art.media.mediaId}`,
      width: art.media.width,
      height: art.media.height,
      thumbWidth: thumbVar?.width ?? Math.min(400, art.media.width),
      thumbHeight: thumbVar?.height ?? Math.min(400, art.media.height),
      ...(wallVar
        ? {
            wallWidth: wallVar.width,
            wallHeight: wallVar.height,
            ...(wallVar.mimeType ? { wallMimeType: wallVar.mimeType } : {}),
            ...(wallVar.sizeBytes ? { wallBytes: wallVar.sizeBytes } : {}),
          }
        : {}),
      largeWidth: largeVar?.width ?? art.media.width,
      largeHeight: largeVar?.height ?? art.media.height,
      ...(art.media.masterWidth || masterVar?.width
        ? {
            masterWidth: art.media.masterWidth ?? masterVar?.width,
            masterHeight: art.media.masterHeight ?? masterVar?.height,
          }
        : {}),
      ...(thumbVar?.mimeType ? { thumbMimeType: thumbVar.mimeType } : {}),
      ...(largeVar?.mimeType ? { largeMimeType: largeVar.mimeType } : {}),
      ...(masterVar?.mimeType ? { masterMimeType: masterVar.mimeType } : {}),
      ...(thumbVar?.sizeBytes ? { thumbBytes: thumbVar.sizeBytes } : {}),
      ...(largeVar?.sizeBytes ? { largeBytes: largeVar.sizeBytes } : {}),
      ...(masterVar?.sizeBytes ? { masterBytes: masterVar.sizeBytes } : {}),
      ...(art.media.hasAlpha ? { hasAlpha: true } : {}),
      ...(art.media.pipelineVersion ? { pipelineVersion: art.media.pipelineVersion } : {}),
      blurhash: art.media.blurhash ?? "",
      dominantHex: "#D9DCD8",
      dominantHue: 0,
      dominantLightness: 60,
      ...(art.media.durationSec !== undefined ? { durationSec: art.media.durationSec } : {}),
      exifStripped: true,
      ...(art.frameStyleId ? { frameStyleId: art.frameStyleId } : {}),
      ...(art.matColor ? { matColor: art.matColor } : {}),
      ...(art.caption ? { caption: art.caption } : {}),
      ...(art.takenAt ? { takenAt: art.takenAt } : {}),
      ...(art.isFavorite ? { isFavorite: true } : {}),
      ...(art.audioNoteId ? { audioNoteId: art.audioNoteId } : {}),
      order: art.order ?? idx,
    };
  });

  const matchedOccasion = OCCASION_TEMPLATE_IDS.includes(
    museum.meta.occasion as OccasionTemplateId,
  )
    ? (museum.meta.occasion as OccasionTemplateId)
    : "custom";

  return {
    id: `edit-${museum.id}`,
    draftVersion: CREATOR_DRAFT_SCHEMA_VERSION,
    updatedAt: museum.meta.updatedAt,
    currentStep: "purpose",
    purposeText: museum.meta.purposeText ?? "",
    title,
    photoCountInput: String(inputs.photoCount),
    videosEnabled: Boolean(inputs.videosEnabled),
    videoCountInput: String(inputs.videoCount),
    themeId: museum.theme.themeId,
    seed,
    artworks,
    voiceNotes,
    hasManualArrangement: artworks.length > 0,
    shuffleCount: 0,
    layout: museum.layout,
    occasionTemplateId: matchedOccasion,
    recipientName: museum.meta.recipientName ?? "",
    wallTexts: museum.wallTexts ?? [],
    allowGuestbook: museum.settings?.allowGuestbook !== false,
    photoAiConsent: false,
    ...(() => {
      if (!museum.characters?.host) return {};
      const parsed = AvatarAppearanceSchema.safeParse(museum.characters.host);
      return parsed.success ? { hostCharacter: parsed.data } : {};
    })(),
  };
}
