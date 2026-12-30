import {
  AVAILABLE_THEME_IDS,
  AiRecommendResponseSchema,
  AvatarAppearanceSchema,
  MAX_VIDEO_TOTAL_BYTES,
  MuseumSchema,
  VARIANT_MAX_BYTES,
  VIDEO_CHUNK_BYTES,
  WALL_TEXT_FONT_IDS,
  WALL_TEXT_STYLE_IDS,
  formatMiB,
  generateRuleBasedRecommendations,
  getOccasionTemplate,
  type AiRecommendResponse,
  type GuestbookEntry,
  type Locale,
  type Museum,
  type Occasion,
  type ProjectStorageSummary,
} from "@our-museum/shared";
import {
  buildMuseumArtworksFromDraft,
  buildMuseumWallTextsFromDraft,
  type CreatorDraft,
} from "../creator/creatorDraft.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";
import type {
  CreatorStorageAdapter,
  MediaBlobVariantKey,
} from "../creator/storageAdapter.js";
import { getThemePackById } from "../creator/themeCatalog.js";

/**
 * Phase 5 Museum API client, signed-URL upload orchestrator, wake-up health monitor,
 * and remote signed-media `ArtworkMediaResolver`.
 *
 * Security & privacy invariants:
 * - Share tokens live strictly in URL fragments (`#visit/<token>`) and are sent in POST bodies,
 *   never in HTTP query strings or logged URLs.
 * - Owner tokens live strictly on the creator's device (`CreatorStorageAdapter`) and are sent in
 *   `Authorization: Bearer <ownerToken>` headers, never in URLs.
 * - Private media downloads use `X-Media-Token` headers over short-lived (5-minute) HMAC tokens.
 * - Never exposes raw status codes or stack traces to end users.
 */

export const REMOTE_PUBLISH_STATE_ID = "creator-remote-publish-v1";

export interface RemotePublishRecord {
  museumId: string;
  ownerToken: string;
  shareUrl: string;
  passcodeRequired: boolean;
  expiresAt: string | null;
  active: boolean;
  publishedAt: string;
}

export interface SignedMediaDescriptor {
  url: string;
  token: string;
  expiresAt: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount?: number;
  width?: number;
  height?: number;
  exifStripped: boolean;
  metadataSanitized: boolean;
}

export type SignedMediaMap = Record<
  string,
  Partial<Record<MediaBlobVariantKey, SignedMediaDescriptor>>
>;

export type ShareInspectResult =
  | {
      status: "ok" | "passcode_required";
      passcodeRequired: boolean;
      expiresAt: string | null;
      preview: {
        title: { en?: string; ar?: string };
        themeId: string;
        language: Locale;
        recipientName?: string;
      };
    }
  | { status: "invalid" | "expired" | "revoked" | "offline" };

export type ShareUnlockResult =
  | {
      ok: true;
      museum: Museum;
      mediaUrls: SignedMediaMap;
      expiresAt: string | null;
    }
  | {
      ok: false;
      code:
        | "WRONG_PASSCODE"
        | "PASSCODE_REQUIRED"
        | "PASSCODE_RATE_LIMITED"
        | "SHARE_INVALID"
        | "SHARE_EXPIRED"
        | "SHARE_REVOKED"
        | "OFFLINE";
      remainingAttempts?: number;
      retryAfterSec?: number;
    };

export interface RemoteMediaStatusItem {
  uploadId: string;
  mediaId: string;
  variant: MediaBlobVariantKey;
  status: "pending" | "uploading" | "uploaded" | "ready";
  sizeBytes: number;
  chunkIndex: number;
  totalChunks: number;
  totalSizeBytes: number;
  sha256: string | null;
  r2Multipart: boolean;
}

export interface PublishUploadDetail {
  done: number;
  total: number;
  bytesUploaded: number;
  totalBytes: number;
  resumedParts: number;
  retriedParts: number;
}

export class MuseumApiError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly storage?: ProjectStorageSummary;

  constructor(code: string, message: string, status = 0, storage?: ProjectStorageSummary) {
    super(message);
    this.name = "MuseumApiError";
    this.code = code;
    this.status = status;
    this.storage = storage;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Checks backend `/health` with warm exponential backoff (for sleeping free services or cold starts).
 */
export async function wakeBackendWithBackoff(
  apiBaseUrl: string,
  options: {
    maxAttempts?: number;
    signal?: AbortSignal;
    onAttempt?: (attempt: number) => void;
  } = {},
): Promise<boolean> {
  const maxAttempts = options.maxAttempts ?? 4;
  const delaysMs = [600, 1200, 2400, 4000];
  const healthUrl = `${apiBaseUrl.replace(/\/+$/, "")}/health`;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (options.signal?.aborted) return false;
    options.onAttempt?.(attempt);
    try {
      const res = await fetch(healthUrl, {
        method: "GET",
        signal: options.signal,
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { ok?: boolean };
        if (data?.ok) return true;
      }
    } catch {
      if (options.signal?.aborted) return false;
    }
    if (attempt < maxAttempts) {
      try {
        await sleep(delaysMs[attempt - 1] ?? 3000, options.signal);
      } catch {
        return false;
      }
    }
  }
  return false;
}

/**
 * Converts a local Phase 4 `CreatorDraft` into a schema-validated `@our-museum/shared` `Museum` document.
 */
export function buildMuseumDocumentFromDraft(
  draft: CreatorDraft,
  locale: Locale,
  museumId = "mus_draft_pending",
): Museum {
  if (!draft.layout) {
    throw new MuseumApiError("NO_LAYOUT", "Museum layout is not ready yet.");
  }

  const theme = getThemePackById(draft.themeId);
  const artworks = buildMuseumArtworksFromDraft(draft);
  const wallTexts = buildMuseumWallTextsFromDraft(draft);
  const assignedArtworkIds = new Set(artworks.map((a) => a.id));

  const audioNotes: NonNullable<Museum["audioNotes"]> = [];
  for (const note of Object.values(draft.voiceNotes)) {
    if (assignedArtworkIds.has(note.artworkId)) {
      audioNotes.push({
        id: note.id,
        artworkId: note.artworkId,
        mediaId: note.mediaId,
        durationSec: Math.min(60, Math.max(0, note.durationSec)),
      });
    }
  }

  const nowIso = new Date().toISOString();
  const titleTrimmed = draft.title.trim();
  const titleObj =
    titleTrimmed.length > 0
      ? locale === "ar"
        ? { ar: titleTrimmed }
        : { en: titleTrimmed }
      : { en: "Our Museum", ar: "متحفنا" };

  const occasionSpec = getOccasionTemplate(draft.occasionTemplateId);
  const recipientTrimmed = draft.recipientName.trim().slice(0, 60);
  const totalTextSlots = draft.layout.slots.filter(
    (s) => s.kind === "text" || s.kind === "any",
  ).length;
  const adjustedLayout =
    wallTexts.length > draft.layout.generation.inputs.textWallCount &&
    wallTexts.length <= totalTextSlots
      ? {
          ...draft.layout,
          generation: {
            ...draft.layout.generation,
            inputs: {
              ...draft.layout.generation.inputs,
              textWallCount: wallTexts.length,
            },
          },
        }
      : draft.layout;

  const candidate: Museum = {
    schemaVersion: "1.0.0",
    id: museumId,
    meta: {
      title: titleObj,
      ...(draft.purposeText.trim() ? { purposeText: draft.purposeText.trim().slice(0, 2000) } : {}),
      occasion: occasionSpec.museumOccasion,
      ...(recipientTrimmed ? { recipientName: recipientTrimmed } : {}),
      language: locale,
      createdAt: draft.updatedAt || nowIso,
      updatedAt: nowIso,
      revision: 1,
    },
    theme: {
      themeId: theme.themeId,
      version: theme.version,
    },
    characters: {
      host: (() => {
        if (!draft.hostCharacter) return { base: "male" as const };
        const parsed = AvatarAppearanceSchema.safeParse(draft.hostCharacter);
        return parsed.success ? parsed.data : { base: "male" as const };
      })(),
      guest: { base: "female" },
    },
    layout: adjustedLayout,
    artworks,
    wallTexts,
    ...(audioNotes.length > 0 ? { audioNotes } : {}),
    settings: {
      defaultView: "first",
      allowGuestbook: draft.allowGuestbook,
    },
  };

  return MuseumSchema.parse(candidate);
}

/**
 * Builds the private fragment-based share URL (`<origin><pathname>#visit/<token>`).
 */
export function buildGuestShareUrl(shareToken: string, locationOrigin?: string, locationPath?: string): string {
  const origin =
    locationOrigin ??
    (typeof window !== "undefined" ? window.location.origin : "https://aliiis-museum-web.static.hf.space");
  const pathname =
    locationPath ??
    (typeof window !== "undefined" ? window.location.pathname : "/");
  const normalizedPath = pathname.endsWith("/") ? pathname : `${pathname}`;
  return `${origin}${normalizedPath}#visit/${encodeURIComponent(shareToken)}`;
}

async function apiJson<T>(
  url: string,
  init: RequestInit,
): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store" });
  } catch (err) {
    if (init.signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
    }
    throw new MuseumApiError("OFFLINE", "Could not reach the museum backend.", 0);
  }
  const text = await res.text();
  let parsed: unknown = {};
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }
  return { status: res.status, data: parsed as T };
}

/**
 * Fetches authoritative project-wide shared storage usage and effective safe budget from backend.
 */
export async function fetchProjectStorageSummary(
  apiBaseUrl: string,
  signal?: AbortSignal,
): Promise<ProjectStorageSummary | null> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok: boolean; storage?: ProjectStorageSummary }>(
      `${cleanBase}/api/storage/summary`,
      { method: "GET", signal },
    );
    if (res.status === 200 && res.data.ok && res.data.storage) {
      return res.data.storage;
    }
  } catch {
    // Graceful degradation when backend is unreachable
  }
  return null;
}

/**
 * Fetches authoritative shared project storage + current museum storage usage for an owner.
 */
export async function fetchOwnerMuseumStorage(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  signal?: AbortSignal,
): Promise<ProjectStorageSummary | null> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok: boolean; storage?: ProjectStorageSummary }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/storage`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${ownerToken}` },
        signal,
      },
    );
    if (res.status === 200 && res.data.ok && res.data.storage) {
      return res.data.storage;
    }
  } catch {
    // Graceful degradation
  }
  return null;
}

/**
 * Fetches owner-authenticated remote media upload status so retries and browser refreshes
 * cleanly resume already-uploaded parts without creating duplicates.
 */
export async function fetchOwnerMuseumMediaStatus(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  signal?: AbortSignal,
): Promise<{ storage: ProjectStorageSummary | null; items: RemoteMediaStatusItem[] } | null> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok: boolean;
      storage?: ProjectStorageSummary;
      items?: RemoteMediaStatusItem[];
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/status`, {
      method: "GET",
      headers: { Authorization: `Bearer ${ownerToken}` },
      signal,
    });
    if (res.status === 200 && res.data.ok) {
      return {
        storage: res.data.storage ?? null,
        items: Array.isArray(res.data.items) ? res.data.items : [],
      };
    }
  } catch {
    // Fall back to standard idempotent upload-url requests
  }
  return null;
}

/**
 * Cancels an unfinalized upload reservation and rolls back its reserved capacity on the backend.
 */
export async function cancelRemoteUploadReservation(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  uploadId: string,
): Promise<ProjectStorageSummary | null> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok: boolean; storage?: ProjectStorageSummary }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/upload/${encodeURIComponent(uploadId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    if (res.status === 200 && res.data.ok && res.data.storage) {
      return res.data.storage;
    }
  } catch {
    // Best-effort cancellation; server expiry cron cleans up any missed reservation
  }
  return null;
}

function chooseSafeUploadConcurrency(override?: number): number {
  if (typeof override === "number" && Number.isFinite(override) && override >= 1) {
    return Math.min(4, Math.max(1, Math.floor(override)));
  }
  if (typeof navigator !== "undefined") {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const lowMem = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
    const lowCpu = typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency <= 4;
    const coarse =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches;
    if (lowMem || lowCpu || coarse) return 2;
  }
  return 3;
}

function isTransientUploadError(err: unknown): boolean {
  if (!(err instanceof MuseumApiError)) return false;
  if (err.code === "CANCELLED") return false;
  if (err.code === "PROJECT_STORAGE_EXHAUSTED" || err.code === "MUSEUM_QUOTA_EXCEEDED") return false;
  if (err.code === "FILE_TOO_LARGE" || err.code === "UNAUTHORIZED" || err.code === "FORBIDDEN") {
    return false;
  }
  if (err.code === "OFFLINE") return true;
  return err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500;
}

export interface PublishMuseumParams {
  apiBaseUrl: string;
  draft: CreatorDraft;
  locale: Locale;
  storage: CreatorStorageAdapter;
  existingPublish?: RemotePublishRecord | null;
  passcode?: string | null;
  expiresInHours?: number | null;
  maxConcurrency?: number;
  maxPartRetries?: number;
  onProgress?: (done: number, total: number) => void;
  onUploadDetail?: (detail: PublishUploadDetail) => void;
  onStorageUpdated?: (summary: ProjectStorageSummary) => void;
  onRecoverySaved?: (record: RemotePublishRecord) => void;
  signal?: AbortSignal;
}

/**
 * End-to-end atomic Creator publish pipeline:
 * 1. Pre-flight check: verifies durable device storage is available (never silently publishes
 *    without a recoverable owner key) AND verifies EVERY placed artwork and voice note has all
 *    required local media Blobs (`thumb`+`large`, `poster`+`video`, `voice`) before any network call.
 * 2. Acquires or verifies the remote museum container:
 *    - If first publish, creates an empty staging container (`artworks: []`) and IMMEDIATELY persists
 *      `{ museumId, ownerToken }` to `storage` (cleaning up the empty container if saving fails).
 *    - If republishing an existing museum, verifies owner access with `GET` WITHOUT modifying the
 *      live museum document yet so guests never see a partially uploaded museum!
 * 3. Uploads & finalizes every required media variant through single-use signed URLs.
 * 4. Atomically commits the full `Museum` document via `PUT /api/museums/:id` (server verifies all
 *    referenced media is `ready` and prunes obsolete/superseded remote objects).
 * 5. Creates/updates the 160-bit guest share link ONLY after step 4 succeeds.
 * 6. Persists the updated share record privately on-device inside `CreatorStorageAdapter`.
 */
export async function publishCreatorMuseum(
  params: PublishMuseumParams,
): Promise<RemotePublishRecord> {
  const {
    apiBaseUrl,
    draft,
    locale,
    storage,
    existingPublish,
    passcode,
    expiresInHours,
    maxConcurrency,
    maxPartRetries = 3,
    onProgress,
    onUploadDetail,
    onStorageUpdated,
    onRecoverySaved,
    signal,
  } = params;
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");

  // Step 0A: Refuse silent unrecoverable publication when durable local storage is unavailable
  if (storage.persistenceMode === "memory-fallback") {
    throw new MuseumApiError(
      "RECOVERY_STORAGE_UNAVAILABLE",
      "Durable local storage is required to safely persist private museum owner credentials.",
      0,
    );
  }

  const museumDoc = buildMuseumDocumentFromDraft(
    draft,
    locale,
    existingPublish?.museumId ?? "mus_new",
  );

  // Step 0B: Strict pre-flight check — EVERY artwork & voice note MUST have ALL required local Blobs!
  interface UploadTask {
    mediaId: string;
    variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }>;
  }
  const uploadTasks: UploadTask[] = [];
  const missingMedia: string[] = [];

  for (const art of museumDoc.artworks) {
    if (art.media.kind === "image") {
      const thumb = await storage.getMediaBlob(art.media.mediaId, "thumb");
      const large = await storage.getMediaBlob(art.media.mediaId, "large");
      const wantsMaster = Boolean(art.media.variants?.some((v) => v.key === "master"));
      const master = wantsMaster
        ? await storage.getMediaBlob(art.media.mediaId, "master")
        : null;
      if (!thumb || thumb.size === 0) missingMedia.push(`${art.media.mediaId}:thumb`);
      if (!large || large.size === 0) missingMedia.push(`${art.media.mediaId}:large`);
      if (thumb && thumb.size > 0 && large && large.size > 0) {
        const variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }> = [
          { variant: "thumb", blob: thumb },
          { variant: "large", blob: large },
        ];
        if (master && master.size > 0) {
          variants.push({ variant: "master", blob: master });
        } else if (wantsMaster && art.media.variants) {
          // Honest metadata: never advertise a master variant in the document if blob is absent
          art.media.variants = art.media.variants.filter((v) => v.key !== "master");
          delete art.media.masterWidth;
          delete art.media.masterHeight;
        }
        uploadTasks.push({
          mediaId: art.media.mediaId,
          variants,
        });
      }
    } else {
      const poster = await storage.getMediaBlob(art.media.mediaId, "poster");
      const video = await storage.getMediaBlob(art.media.mediaId, "video");
      if (!poster || poster.size === 0) missingMedia.push(`${art.media.mediaId}:poster`);
      if (!video || video.size === 0) missingMedia.push(`${art.media.mediaId}:video`);
      if (poster && poster.size > 0 && video && video.size > 0) {
        uploadTasks.push({
          mediaId: art.media.mediaId,
          variants: [
            { variant: "poster", blob: poster },
            { variant: "video", blob: video },
          ],
        });
      }
    }
  }
  for (const note of museumDoc.audioNotes ?? []) {
    const voice = await storage.getMediaBlob(note.mediaId, "voice");
    if (!voice || voice.size === 0) {
      missingMedia.push(`${note.mediaId}:voice`);
    } else {
      uploadTasks.push({
        mediaId: note.mediaId,
        variants: [{ variant: "voice", blob: voice }],
      });
    }
  }

  if (missingMedia.length > 0) {
    throw new MuseumApiError(
      "MISSING_LOCAL_MEDIA",
      `Required local media variants are missing before publish: ${missingMedia.join(", ")}`,
      0,
    );
  }

  // Step 0C: Pre-flight per-file size validation (NO arbitrary 500 MB per-museum restriction;
  // shared project-wide capacity is enforced authoritatively and atomically by the backend).
  let totalPlannedBytes = 0;
  let totalUploadUnits = 0;
  for (const task of uploadTasks) {
    for (const item of task.variants) {
      totalPlannedBytes += item.blob.size;
      if (item.variant === "video") {
        if (item.blob.size > MAX_VIDEO_TOTAL_BYTES) {
          throw new MuseumApiError(
            "FILE_TOO_LARGE",
            `Video exceeds maximum allowed size (${formatMiB(MAX_VIDEO_TOTAL_BYTES)}).`,
            413,
          );
        }
        totalUploadUnits +=
          item.blob.size > VIDEO_CHUNK_BYTES
            ? Math.ceil(item.blob.size / VIDEO_CHUNK_BYTES)
            : 1;
      } else {
        const limit = VARIANT_MAX_BYTES[item.variant];
        if (item.blob.size > limit) {
          throw new MuseumApiError(
            "FILE_TOO_LARGE",
            `Media variant ${item.variant} exceeds maximum allowed size (${formatMiB(limit)}).`,
            413,
          );
        }
        totalUploadUnits += 1;
      }
    }
  }

  const totalSteps = 3 + totalUploadUnits + uploadTasks.length;
  let completedSteps = 0;
  let bytesUploaded = 0;
  let resumedParts = 0;
  let retriedParts = 0;
  const report = (deltaBytes = 0) => {
    completedSteps += 1;
    bytesUploaded = Math.min(totalPlannedBytes, bytesUploaded + deltaBytes);
    onProgress?.(completedSteps, totalSteps);
    onUploadDetail?.({
      done: completedSteps,
      total: totalSteps,
      bytesUploaded,
      totalBytes: totalPlannedBytes,
      resumedParts,
      retriedParts,
    });
  };

  // Step 1: Verify existing remote museum (read-only GET!) OR create an empty staging container
  let museumId = existingPublish?.museumId ?? "";
  let ownerToken = existingPublish?.ownerToken ?? "";

  if (museumId && ownerToken) {
    const check = await apiJson<{ ok: boolean; code?: string; message?: string }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
        },
        signal,
      },
    );
    if (check.status === 404 || check.status === 401 || check.status === 403) {
      // Previous remote museum was deleted or credentials rotated; create a fresh container cleanly
      museumId = "";
      ownerToken = "";
    } else if (check.status >= 400 || !check.data.ok) {
      throw new MuseumApiError(
        check.data.code ?? "VERIFY_FAILED",
        check.data.message ?? "Could not reach existing museum.",
        check.status,
      );
    }
  }

  if (!museumId || !ownerToken) {
    // Create an empty staging museum container (no artworks yet, no share link yet)
    const stagingDoc: Museum = {
      ...museumDoc,
      artworks: [],
      audioNotes: undefined,
    };
    const created = await apiJson<{
      ok: boolean;
      museumId?: string;
      ownerToken?: string;
      code?: string;
      message?: string;
    }>(`${cleanBase}/api/museums`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stagingDoc),
      signal,
    });
    if (
      created.status >= 400 ||
      !created.data.ok ||
      !created.data.museumId ||
      !created.data.ownerToken
    ) {
      throw new MuseumApiError(
        created.data.code ?? "CREATE_FAILED",
        created.data.message ?? "Could not create museum.",
        created.status,
      );
    }
    museumId = created.data.museumId;
    ownerToken = created.data.ownerToken;

    // Persist owner recovery credentials IMMEDIATELY before starting any media upload!
    const recoveryRecord: RemotePublishRecord = {
      museumId,
      ownerToken,
      shareUrl: "",
      passcodeRequired: false,
      expiresAt: null,
      active: false,
      publishedAt: new Date().toISOString(),
    };
    try {
      await storage.saveDraft(REMOTE_PUBLISH_STATE_ID, recoveryRecord);
    } catch {
      // Best-effort cleanup of empty staging container so zero orphan remains remotely
      try {
        await fetch(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${ownerToken}` },
          cache: "no-store",
        });
      } catch {
        // Ignore cleanup failure
      }
      throw new MuseumApiError(
        "RECOVERY_SAVE_FAILED",
        "Could not persist private owner recovery credentials on this device.",
        0,
      );
    }
    onRecoverySaved?.(recoveryRecord);
  }
  report();

  // Step 2: Resumable, bounded-concurrency media upload & per-media finalization.
  // Query remote media status when resuming/republishing so already-uploaded or ready parts
  // are skipped cleanly after network interruptions or browser refreshes.
  const remoteStatusByPartKey = new Map<string, RemoteMediaStatusItem>();
  if (existingPublish?.museumId === museumId && ownerToken) {
    const remoteStatus = await fetchOwnerMuseumMediaStatus(
      cleanBase,
      museumId,
      ownerToken,
      signal,
    );
    if (remoteStatus?.storage) {
      onStorageUpdated?.(remoteStatus.storage);
    }
    for (const item of remoteStatus?.items ?? []) {
      const partKey = `${item.mediaId}:${item.variant}:${item.chunkIndex}:${item.totalChunks}`;
      const existing = remoteStatusByPartKey.get(partKey);
      if (!existing || item.status === "ready" || (item.status === "uploaded" && existing.status !== "ready")) {
        remoteStatusByPartKey.set(partKey, item);
      }
    }
  }

  const concurrency = chooseSafeUploadConcurrency(maxConcurrency);
  const activeReservations = new Set<string>();
  const retryDelaysMs = [500, 1400, 3000];

  const cancelActiveReservations = async () => {
    if (activeReservations.size === 0) return;
    const ids = Array.from(activeReservations);
    activeReservations.clear();
    await Promise.all(
      ids.map((uid) => cancelRemoteUploadReservation(cleanBase, museumId, ownerToken, uid)),
    );
  };

  interface PartWorkItem {
    variant: MediaBlobVariantKey;
    mimeType: string;
    blob: Blob;
    useChunked: boolean;
    chunkIndex: number;
    totalChunks: number;
    partSize: number;
  }

  const uploadSinglePart = async (mediaId: string, part: PartWorkItem): Promise<string> => {
    const partKey = `${mediaId}:${part.variant}:${part.chunkIndex}:${part.totalChunks}`;
    const existing = remoteStatusByPartKey.get(partKey);
    if (
      existing &&
      (existing.status === "uploaded" || existing.status === "ready") &&
      existing.sizeBytes === part.partSize
    ) {
      resumedParts += 1;
      report(part.partSize);
      return existing.uploadId;
    }

    let lastErr: unknown;
    for (let attempt = 1; attempt <= Math.max(1, maxPartRetries); attempt += 1) {
      if (signal?.aborted) {
        throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
      }
      let reservedUploadId: string | null = null;
      try {
        const chunkBlob = part.useChunked
          ? part.blob.slice(
              part.chunkIndex * VIDEO_CHUNK_BYTES,
              Math.min(part.blob.size, (part.chunkIndex + 1) * VIDEO_CHUNK_BYTES),
            )
          : part.blob;

        const reqUrl = await apiJson<{
          ok: boolean;
          alreadyUploaded?: boolean;
          status?: string;
          uploadId?: string;
          uploadUrl?: string;
          uploadToken?: string;
          storage?: ProjectStorageSummary;
          code?: string;
          message?: string;
        }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/upload-url`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({
            mediaId,
            variant: part.variant,
            mimeType: part.mimeType,
            sizeBytes: chunkBlob.size,
            ...(part.useChunked
              ? {
                  chunkIndex: part.chunkIndex,
                  totalChunks: part.totalChunks,
                  totalSizeBytes: part.blob.size,
                }
              : {}),
          }),
          signal,
        });

        if (reqUrl.data.storage) {
          onStorageUpdated?.(reqUrl.data.storage);
        }

        if (reqUrl.status >= 400 || !reqUrl.data.ok) {
          throw new MuseumApiError(
            reqUrl.data.code ?? "UPLOAD_URL_FAILED",
            reqUrl.data.message ?? "Could not start media upload.",
            reqUrl.status,
            reqUrl.data.storage,
          );
        }

        // Server-side idempotent duplicate prevention (already uploaded/ready from prior attempt)
        if (reqUrl.data.alreadyUploaded && reqUrl.data.uploadId) {
          resumedParts += 1;
          report(chunkBlob.size);
          return reqUrl.data.uploadId;
        }

        if (!reqUrl.data.uploadId || !reqUrl.data.uploadUrl || !reqUrl.data.uploadToken) {
          throw new MuseumApiError(
            reqUrl.data.code ?? "UPLOAD_URL_FAILED",
            reqUrl.data.message ?? "Could not start media upload.",
            reqUrl.status,
            reqUrl.data.storage,
          );
        }

        reservedUploadId = reqUrl.data.uploadId;
        activeReservations.add(reservedUploadId);

        const bytes = await chunkBlob.arrayBuffer();
        const putRes = await apiJson<{ ok: boolean; code?: string; message?: string }>(
          reqUrl.data.uploadUrl,
          {
            method: "PUT",
            headers: {
              "Content-Type": part.mimeType,
              "X-Upload-Token": reqUrl.data.uploadToken,
            },
            body: bytes,
            signal,
          },
        );
        activeReservations.delete(reservedUploadId);
        reservedUploadId = null;

        if (putRes.status >= 400 || !putRes.data.ok) {
          throw new MuseumApiError(
            putRes.data.code ?? "MEDIA_UPLOAD_FAILED",
            putRes.data.message ?? "Could not upload media file.",
            putRes.status,
          );
        }

        report(chunkBlob.size);
        return reqUrl.data.uploadId;
      } catch (err) {
        if (reservedUploadId) {
          activeReservations.delete(reservedUploadId);
          // Roll back pending reservation immediately on cancellation or permanent failure
          if (signal?.aborted || !isTransientUploadError(err) || attempt >= maxPartRetries) {
            await cancelRemoteUploadReservation(cleanBase, museumId, ownerToken, reservedUploadId);
          }
        }
        lastErr = err;
        if (signal?.aborted || !isTransientUploadError(err) || attempt >= maxPartRetries) {
          throw err;
        }
        retriedParts += 1;
        await sleep(retryDelaysMs[attempt - 1] ?? 3000, signal);
      }
    }
    throw lastErr;
  };

  try {
    for (const task of uploadTasks) {
      if (signal?.aborted) {
        throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
      }

      // Build ordered part descriptors for this media item
      const parts: PartWorkItem[] = [];
      let allPartsAlreadyReady = true;
      for (const item of task.variants) {
        const mimeType =
          (item.blob.type || "").split(";")[0]?.trim() ||
          (item.variant === "video" ? "video/mp4" : "application/octet-stream");
        const useChunked = item.variant === "video" && item.blob.size > VIDEO_CHUNK_BYTES;
        const totalChunks = useChunked ? Math.ceil(item.blob.size / VIDEO_CHUNK_BYTES) : 1;
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
          const partSize = useChunked
            ? Math.min(item.blob.size, (chunkIndex + 1) * VIDEO_CHUNK_BYTES) -
              chunkIndex * VIDEO_CHUNK_BYTES
            : item.blob.size;
          const partKey = `${task.mediaId}:${item.variant}:${chunkIndex}:${totalChunks}`;
          const existing = remoteStatusByPartKey.get(partKey);
          if (!(existing && existing.status === "ready" && existing.sizeBytes === partSize)) {
            allPartsAlreadyReady = false;
          }
          parts.push({
            variant: item.variant,
            mimeType,
            blob: item.blob,
            useChunked,
            chunkIndex,
            totalChunks,
            partSize,
          });
        }
      }

      if (allPartsAlreadyReady && parts.length > 0) {
        for (const p of parts) {
          resumedParts += 1;
          report(p.partSize);
        }
        report();
        continue;
      }

      // Run parts for this media item with bounded concurrency (2 on smartphones, 3 on desktop)
      const uploadedIds: string[] = new Array<string>(parts.length);
      let nextPartIndex = 0;
      let firstError: unknown = null;

      const workerCount = Math.min(concurrency, Math.max(1, parts.length));
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (nextPartIndex < parts.length && !firstError) {
            if (signal?.aborted) {
              firstError = new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
              return;
            }
            const idx = nextPartIndex;
            nextPartIndex += 1;
            const part = parts[idx]!;
            try {
              uploadedIds[idx] = await uploadSinglePart(task.mediaId, part);
            } catch (err) {
              if (!firstError) firstError = err;
              return;
            }
          }
        }),
      );

      if (firstError) {
        throw firstError;
      }

      const finRes = await apiJson<{
        ok: boolean;
        storage?: ProjectStorageSummary;
        code?: string;
        message?: string;
      }>(
        `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/${encodeURIComponent(task.mediaId)}/finalize`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({ uploadIds: uploadedIds }),
          signal,
        },
      );
      if (finRes.data.storage) {
        onStorageUpdated?.(finRes.data.storage);
      }
      if (finRes.status >= 400 || !finRes.data.ok) {
        throw new MuseumApiError(
          finRes.data.code ?? "MEDIA_FINALIZE_FAILED",
          finRes.data.message ?? "Could not verify uploaded media.",
          finRes.status,
          finRes.data.storage,
        );
      }
      report();
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof MuseumApiError && err.code === "CANCELLED")) {
      await cancelActiveReservations();
      throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
    }
    throw err;
  }

  // Step 3: Atomically commit the full museum document ONLY AFTER every media item is finalized ready!
  // The server verifies every referenced media variant is ready and prunes obsolete remote media.
  const finalMuseumDoc: Museum = { ...museumDoc, id: museumId };
  const commitRes = await apiJson<{ ok: boolean; code?: string; message?: string }>(
    `${cleanBase}/api/museums/${encodeURIComponent(museumId)}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify(finalMuseumDoc),
      signal,
    },
  );
  if (commitRes.status >= 400 || !commitRes.data.ok) {
    throw new MuseumApiError(
      commitRes.data.code ?? "SAVE_FAILED",
      commitRes.data.message ?? "Could not commit museum document.",
      commitRes.status,
    );
  }
  report();

  // Step 4: Create/update share link ONLY AFTER museum document & all media objects are verified ready
  const shareRes = await apiJson<{
    ok: boolean;
    shareToken?: string;
    passcodeRequired?: boolean;
    expiresAt?: string | null;
    code?: string;
    message?: string;
  }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/share`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ownerToken}`,
    },
    body: JSON.stringify({
      passcode: passcode && passcode.trim().length > 0 ? passcode.trim() : null,
      expiresInHours: expiresInHours ?? null,
    }),
    signal,
  });

  if (shareRes.status >= 400 || !shareRes.data.ok || !shareRes.data.shareToken) {
    throw new MuseumApiError(
      shareRes.data.code ?? "SHARE_FAILED",
      shareRes.data.message ?? "Could not create share link.",
      shareRes.status,
    );
  }
  report();

  const record: RemotePublishRecord = {
    museumId,
    ownerToken,
    shareUrl: buildGuestShareUrl(shareRes.data.shareToken),
    passcodeRequired: Boolean(shareRes.data.passcodeRequired),
    expiresAt: shareRes.data.expiresAt ?? null,
    active: true,
    publishedAt: new Date().toISOString(),
  };

  // Update persisted owner capability & active share URL privately on creator's device
  try {
    await storage.saveDraft(REMOTE_PUBLISH_STATE_ID, record);
  } catch {
    // Recovery credentials (`museumId` + `ownerToken`) were already durably saved before uploads.
  }

  return record;
}

export async function stopSharingRemoteMuseum(
  apiBaseUrl: string,
  publish: RemotePublishRecord,
  storage: CreatorStorageAdapter,
): Promise<RemotePublishRecord> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  const res = await apiJson<{ ok: boolean; code?: string; message?: string }>(
    `${cleanBase}/api/museums/${encodeURIComponent(publish.museumId)}/share/revoke`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${publish.ownerToken}`,
      },
    },
  );
  if (res.status >= 400 || !res.data.ok) {
    throw new MuseumApiError(
      res.data.code ?? "REVOKE_FAILED",
      res.data.message ?? "Could not stop sharing.",
      res.status,
    );
  }
  const updated: RemotePublishRecord = { ...publish, active: false };
  try {
    await storage.saveDraft(REMOTE_PUBLISH_STATE_ID, updated);
  } catch {
    // Ignore local persistence errors
  }
  return updated;
}

export async function deleteRemoteMuseumEverything(
  apiBaseUrl: string,
  publish: RemotePublishRecord,
  storage: CreatorStorageAdapter,
): Promise<void> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  const res = await apiJson<{ ok: boolean; code?: string; message?: string }>(
    `${cleanBase}/api/museums/${encodeURIComponent(publish.museumId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${publish.ownerToken}`,
      },
    },
  );
  if (res.status >= 400 && res.status !== 404) {
    throw new MuseumApiError(
      res.data.code ?? "DELETE_FAILED",
      res.data.message ?? "Could not delete remote museum.",
      res.status,
    );
  }
  try {
    await storage.deleteDraft(REMOTE_PUBLISH_STATE_ID);
  } catch {
    // Ignore local cleanup errors
  }
}

export async function inspectGuestShareLink(
  apiBaseUrl: string,
  shareToken: string,
  signal?: AbortSignal,
): Promise<ShareInspectResult> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok: boolean;
      status?: "ok" | "passcode_required" | "invalid" | "expired" | "revoked";
      passcodeRequired?: boolean;
      expiresAt?: string | null;
      preview?: {
        title: { en?: string; ar?: string };
        themeId: string;
        language: Locale;
        recipientName?: string;
      };
    }>(`${cleanBase}/api/share/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareToken }),
      signal,
    });
    if (res.status === 200 && res.data.ok && res.data.preview) {
      return {
        status: res.data.passcodeRequired ? "passcode_required" : "ok",
        passcodeRequired: Boolean(res.data.passcodeRequired),
        expiresAt: res.data.expiresAt ?? null,
        preview: res.data.preview,
      };
    }
    if (res.data.status === "expired") return { status: "expired" };
    if (res.data.status === "revoked") return { status: "revoked" };
    return { status: "invalid" };
  } catch {
    return { status: "offline" };
  }
}

export async function unlockGuestShareLink(
  apiBaseUrl: string,
  shareToken: string,
  passcode?: string,
  signal?: AbortSignal,
): Promise<ShareUnlockResult> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok: boolean;
      museum?: unknown;
      mediaUrls?: SignedMediaMap;
      expiresAt?: string | null;
      code?: string;
      remainingAttempts?: number;
      retryAfterSec?: number;
    }>(`${cleanBase}/api/share/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shareToken,
        ...(passcode !== undefined ? { passcode } : {}),
      }),
      signal,
    });

    if (res.status === 200 && res.data.ok && res.data.museum) {
      const parsed = MuseumSchema.safeParse(res.data.museum);
      if (!parsed.success) {
        return { ok: false, code: "SHARE_INVALID" };
      }
      return {
        ok: true,
        museum: parsed.data,
        mediaUrls: res.data.mediaUrls ?? {},
        expiresAt: res.data.expiresAt ?? null,
      };
    }

    const code = res.data.code;
    if (
      code === "WRONG_PASSCODE" ||
      code === "PASSCODE_REQUIRED" ||
      code === "PASSCODE_RATE_LIMITED" ||
      code === "SHARE_INVALID" ||
      code === "SHARE_EXPIRED" ||
      code === "SHARE_REVOKED"
    ) {
      return {
        ok: false,
        code,
        remainingAttempts: res.data.remainingAttempts,
        retryAfterSec: res.data.retryAfterSec,
      };
    }
    return { ok: false, code: "SHARE_INVALID" };
  } catch {
    return { ok: false, code: "OFFLINE" };
  }
}

function blobToCanvas(blob: Blob, signal?: AbortSignal): Promise<HTMLCanvasElement | null> {
  if (typeof document === "undefined" || signal?.aborted) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      URL.revokeObjectURL(url);
    };
    const onAbort = () => {
      cleanup();
      resolve(null);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    img.onload = () => {
      cleanup();
      if (signal?.aborted) {
        resolve(null);
        return;
      }
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, w);
      canvas.height = Math.max(1, h);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.onerror = () => {
      cleanup();
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Remote signed-URL `ArtworkMediaResolver` for Phase 5 Guest 3D walkthroughs.
 * Fetches private media via `X-Media-Token` headers (never exposing tokens in URLs) and
 * refreshes short-lived 5-minute signed descriptors seamlessly if a guest walks longer than 4.5 min.
 */
export function createRemoteMuseumMediaResolver(params: {
  initialMediaUrls: SignedMediaMap;
  voiceMediaByNoteId?: Readonly<Record<string, string>>;
  refreshMediaUrls?: () => Promise<SignedMediaMap | null>;
  /** Max volatile in-memory Blob cache budget (bytes). Strictly cleared on unmount, zero persistence. */
  maxVolatileCacheBytes?: number;
}): ArtworkMediaResolver {
  let activeMap: SignedMediaMap = params.initialMediaUrls;
  let refreshInFlight: Promise<SignedMediaMap | null> | null = null;
  const maxCacheBytes = params.maxVolatileCacheBytes ?? 32 * 1024 * 1024;
  // Bounded volatile in-memory LRU cache (never persisted to disk/SW; respects private no-store)
  const blobLru = new Map<string, { blob: Blob; bytes: number }>();
  let cachedBytes = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  // Reference-counted in-flight request deduplication with AbortSignal support
  const inFlightRequests = new Map<
    string,
    {
      promise: Promise<Blob | null>;
      controller: AbortController;
      waiters: number;
    }
  >();

  function getCachedBlob(cacheKey: string): Blob | null {
    const hit = blobLru.get(cacheKey);
    if (!hit) return null;
    // Refresh LRU order
    blobLru.delete(cacheKey);
    blobLru.set(cacheKey, hit);
    cacheHits += 1;
    return hit.blob;
  }

  function putCachedBlob(cacheKey: string, blob: Blob): void {
    // Do not cache huge videos or giant masters that exceed half the volatile cache budget
    if (blob.size <= 0 || blob.size > maxCacheBytes * 0.4) return;
    const prev = blobLru.get(cacheKey);
    if (prev) {
      cachedBytes -= prev.bytes;
      blobLru.delete(cacheKey);
    }
    blobLru.set(cacheKey, { blob, bytes: blob.size });
    cachedBytes += blob.size;
    while (cachedBytes > maxCacheBytes && blobLru.size > 1) {
      const oldestKey = blobLru.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = blobLru.get(oldestKey);
      blobLru.delete(oldestKey);
      if (oldest) cachedBytes -= oldest.bytes;
    }
  }

  async function resolveDescriptor(
    mediaId: string,
    variant: MediaBlobVariantKey,
  ): Promise<SignedMediaDescriptor | null> {
    let desc = activeMap[mediaId]?.[variant] ?? null;
    if (desc) {
      const expMs = Date.parse(desc.expiresAt);
      if (Number.isFinite(expMs) && expMs - Date.now() < 30_000 && params.refreshMediaUrls) {
        if (!refreshInFlight) {
          refreshInFlight = params
            .refreshMediaUrls()
            .then((next) => {
              if (next) activeMap = next;
              return next;
            })
            .finally(() => {
              refreshInFlight = null;
            });
        }
        await refreshInFlight;
        desc = activeMap[mediaId]?.[variant] ?? desc;
      }
    }
    return desc;
  }

  let lastVideoErrorCode: string | null = null;

  async function fetchSignedBlob(
    mediaId: string,
    variant: MediaBlobVariantKey,
    signal?: AbortSignal,
  ): Promise<Blob | null> {
    const cacheKey = `${mediaId}::${variant}`;
    if (variant !== "video") {
      const hit = getCachedBlob(cacheKey);
      if (hit) return hit;
    }

    const desc = await resolveDescriptor(mediaId, variant);
    if (!desc) {
      if (variant === "video") lastVideoErrorCode = "MISSING_DESCRIPTOR";
      return null;
    }
    if (signal?.aborted) return null;

    const runNetworkFetch = async (fetchSignal?: AbortSignal): Promise<Blob | null> => {
      cacheMisses += 1;
      try {
        const res = await fetch(desc.url, {
          method: "GET",
          headers: { "X-Media-Token": desc.token },
          signal: fetchSignal,
        });
        if (!res.ok) {
          if (variant === "video") lastVideoErrorCode = `HTTP_${res.status}`;
          return null;
        }
        const rawBlob = await res.blob();
        if (rawBlob.size === 0) {
          if (variant === "video") lastVideoErrorCode = "EMPTY_BLOB";
          return null;
        }
        const headerMime = res.headers.get("content-type")?.split(";")[0]?.trim();
        const expectedMime = headerMime || desc.mimeType;
        const typedBlob =
          rawBlob.type && rawBlob.type.toLowerCase() === expectedMime.toLowerCase()
            ? rawBlob
            : new Blob([rawBlob], { type: expectedMime });
        if (variant === "video") {
          lastVideoErrorCode = null;
        } else {
          putCachedBlob(cacheKey, typedBlob);
        }
        return typedBlob;
      } catch {
        if (variant === "video" && !fetchSignal?.aborted) {
          lastVideoErrorCode = "NETWORK_ERROR";
        }
        return null;
      }
    };

    if (variant === "video") {
      return runNetworkFetch(signal);
    }

    // Deduplicate concurrent callers for the same image/voice variant while preserving AbortSignal cancellation
    let shared = inFlightRequests.get(cacheKey);
    if (!shared) {
      const controller = new AbortController();
      const entry = {
        controller,
        waiters: 0,
        promise: Promise.resolve<Blob | null>(null),
      };
      entry.promise = runNetworkFetch(controller.signal).finally(() => {
        if (inFlightRequests.get(cacheKey) === entry) {
          inFlightRequests.delete(cacheKey);
        }
      });
      inFlightRequests.set(cacheKey, entry);
      shared = entry;
    }

    shared.waiters += 1;
    let released = false;
    const releaseWaiter = (abortIfLast: boolean) => {
      if (released) return;
      released = true;
      shared!.waiters = Math.max(0, shared!.waiters - 1);
      if (abortIfLast && shared!.waiters === 0) {
        shared!.controller.abort();
      }
    };

    if (!signal) {
      return shared.promise.finally(() => releaseWaiter(false));
    }

    return new Promise<Blob | null>((resolve) => {
      const onAbort = () => {
        releaseWaiter(true);
        resolve(null);
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      void shared!.promise.then((blob) => {
        signal.removeEventListener("abort", onAbort);
        releaseWaiter(false);
        resolve(signal.aborted ? null : blob);
      });
    });
  }

  return {
    getLastVideoErrorCode() {
      return lastVideoErrorCode;
    },

    getCacheStats() {
      return { hits: cacheHits, misses: cacheMisses, bytes: cachedBytes };
    },

    clearVolatileCache() {
      blobLru.clear();
      cachedBytes = 0;
      for (const entry of inFlightRequests.values()) {
        entry.controller.abort();
      }
      inFlightRequests.clear();
    },

    hasVariant(artwork, variant) {
      return Boolean(activeMap[artwork.media.mediaId]?.[variant]);
    },

    async fetchImageBlob(artwork, variant, signal) {
      // Strictly NO silent fallback to thumb when large/master fails — caller preserves last valid texture & retries!
      return fetchSignedBlob(artwork.media.mediaId, variant, signal);
    },

    async loadImageCanvas(artwork, tier, signal) {
      const primary: MediaBlobVariantKey =
        tier === "full1k" ? "large" : tier === "poster" ? "poster" : "thumb";
      const blob = await fetchSignedBlob(artwork.media.mediaId, primary, signal);
      if (!blob || signal?.aborted) return null;
      return blobToCanvas(blob, signal);
    },

    async loadPreviewUrl(artwork, signal) {
      const primary: MediaBlobVariantKey = artwork.media.kind === "video" ? "poster" : "large";
      let blob = await fetchSignedBlob(artwork.media.mediaId, primary, signal);
      if (!blob) {
        blob = await fetchSignedBlob(artwork.media.mediaId, "thumb", signal);
      }
      if (!blob || signal?.aborted) return null;
      return URL.createObjectURL(blob);
    },

    async loadMasterUrl(artwork, signal) {
      if (signal?.aborted) return null;
      if (artwork.media.kind === "video") {
        const desc = activeMap[artwork.media.mediaId]?.poster;
        const blob = await fetchSignedBlob(artwork.media.mediaId, "poster", signal);
        if (!blob || signal?.aborted) return null;
        return {
          url: URL.createObjectURL(blob),
          variant: "poster",
          width: desc?.width,
          height: desc?.height,
          mimeType: desc?.mimeType ?? blob.type,
          sizeBytes: blob.size,
        };
      }
      const order: Array<"master" | "large" | "thumb"> = ["master", "large", "thumb"];
      for (const variant of order) {
        const desc = activeMap[artwork.media.mediaId]?.[variant];
        if (!desc) continue;
        const blob = await fetchSignedBlob(artwork.media.mediaId, variant, signal);
        if (signal?.aborted) return null;
        if (blob && blob.size > 0) {
          return {
            url: URL.createObjectURL(blob),
            variant,
            width: desc.width,
            height: desc.height,
            mimeType: desc.mimeType ?? blob.type,
            sizeBytes: blob.size,
          };
        }
      }
      return null;
    },

    async loadVideoUrl(artwork, signal) {
      const blob = await fetchSignedBlob(artwork.media.mediaId, "video", signal);
      if (!blob || signal?.aborted) return null;
      return URL.createObjectURL(blob);
    },

    async loadVoiceNoteUrl(artwork) {
      if (!artwork.audioNoteId || !params.voiceMediaByNoteId) return null;
      const voiceMediaId = params.voiceMediaByNoteId[artwork.audioNoteId];
      if (!voiceMediaId) return null;
      const blob = await fetchSignedBlob(voiceMediaId, "voice");
      if (!blob) return null;
      return URL.createObjectURL(blob);
    },
  };
}

// ── Phase 6 — Authenticated Realtime & LiveKit Voice Ticket Fetchers ──────────

export interface RealtimeTicketResponse {
  ok: true;
  museumId: string;
  role: "host" | "guest";
  displayName: string;
  characterBase: "female" | "male";
  ticket: string;
  expiresAt: string;
}

export type RealtimeTicketResult =
  | RealtimeTicketResponse
  | { ok: false; code: string; status: number };

export interface VoiceTicketResponse {
  ok: true;
  livekitUrl: string;
  token: string;
  roomName: string;
  identity: "host" | "guest";
  expiresAt: string;
}

export type VoiceTicketResult =
  | VoiceTicketResponse
  | { ok: false; code: string; status: number };

export async function requestOwnerRealtimeTicket(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  prefs?: { characterBase?: "female" | "male"; displayName?: string },
  signal?: AbortSignal,
): Promise<RealtimeTicketResult> {
  try {
    const res = await apiJson<Partial<RealtimeTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/realtime/ticket`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(prefs ?? {}),
        signal,
      },
    );
    if (res.status === 200 && res.data.ok && res.data.ticket && res.data.museumId && res.data.role) {
      return res.data as RealtimeTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "TICKET_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestGuestRealtimeTicket(
  apiBaseUrl: string,
  shareToken: string,
  passcode?: string,
  prefs?: { characterBase?: "female" | "male"; displayName?: string },
  signal?: AbortSignal,
): Promise<RealtimeTicketResult> {
  try {
    const res = await apiJson<Partial<RealtimeTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/share/realtime-ticket`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareToken,
          ...(passcode ? { passcode } : {}),
          ...(prefs?.characterBase ? { characterBase: prefs.characterBase } : {}),
          ...(prefs?.displayName ? { displayName: prefs.displayName } : {}),
        }),
        signal,
      },
    );
    if (res.status === 200 && res.data.ok && res.data.ticket && res.data.museumId && res.data.role) {
      return res.data as RealtimeTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "TICKET_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestOwnerVoiceTicket(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  displayName?: string,
  signal?: AbortSignal,
): Promise<VoiceTicketResult> {
  try {
    const res = await apiJson<Partial<VoiceTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/voice/ticket`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify(displayName ? { displayName } : {}),
        signal,
      },
    );
    if (res.status === 200 && res.data.ok && res.data.token && res.data.livekitUrl) {
      return res.data as VoiceTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "VOICE_UNAVAILABLE", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestGuestVoiceTicket(
  apiBaseUrl: string,
  shareToken: string,
  passcode?: string,
  displayName?: string,
  signal?: AbortSignal,
): Promise<VoiceTicketResult> {
  try {
    const res = await apiJson<Partial<VoiceTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/share/voice-ticket`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareToken,
          ...(passcode ? { passcode } : {}),
          ...(displayName ? { displayName } : {}),
        }),
        signal,
      },
    );
    if (res.status === 200 && res.data.ok && res.data.token && res.data.livekitUrl) {
      return res.data as VoiceTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "VOICE_UNAVAILABLE", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

// ── Phase 7 Persistent Guestbook API Client Helpers ─────────────────────────

export type GuestbookSubmitResult =
  | {
      ok: true;
      entry: GuestbookEntry;
      revision: number;
      guestbookEntries: GuestbookEntry[];
    }
  | { ok: false; code: string; status: number };

export type GuestbookListResult =
  | {
      ok: true;
      revision: number;
      allowGuestbook: boolean;
      guestbookEntries: GuestbookEntry[];
    }
  | { ok: false; code: string; status: number };

export type GuestbookDeleteResult =
  | { ok: true; entryId: string; revision: number; guestbookEntries: GuestbookEntry[] }
  | { ok: false; code: string; status: number };

export async function submitGuestGuestbookEntry(
  apiBaseUrl: string,
  shareToken: string,
  slotId: string,
  text: string,
  options: { passcode?: string; color?: string } = {},
): Promise<GuestbookSubmitResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      entry?: GuestbookEntry;
      revision?: number;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(`${apiBaseUrl.replace(/\/+$/, "")}/api/share/guestbook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shareToken,
        ...(options.passcode ? { passcode: options.passcode } : {}),
        slotId,
        text,
        ...(options.color ? { color: options.color } : {}),
      }),
    });
    if ((res.status === 201 || res.status === 200) && res.data.ok && res.data.entry) {
      return {
        ok: true,
        entry: res.data.entry,
        revision: res.data.revision ?? 1,
        guestbookEntries: res.data.guestbookEntries ?? [res.data.entry],
      };
    }
    return { ok: false, code: res.data.code ?? "GUESTBOOK_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function fetchGuestGuestbookEntries(
  apiBaseUrl: string,
  shareToken: string,
  passcode?: string,
): Promise<GuestbookListResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      revision?: number;
      allowGuestbook?: boolean;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(`${apiBaseUrl.replace(/\/+$/, "")}/api/share/guestbook/list`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shareToken,
        ...(passcode ? { passcode } : {}),
      }),
    });
    if (res.status === 200 && res.data.ok) {
      return {
        ok: true,
        revision: res.data.revision ?? 1,
        allowGuestbook: Boolean(res.data.allowGuestbook),
        guestbookEntries: res.data.guestbookEntries ?? [],
      };
    }
    return { ok: false, code: res.data.code ?? "GUESTBOOK_LIST_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function submitOwnerGuestbookEntry(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  slotId: string,
  text: string,
  color?: string,
): Promise<GuestbookSubmitResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      entry?: GuestbookEntry;
      revision?: number;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(`${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/guestbook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        slotId,
        text,
        ...(color ? { color } : {}),
      }),
    });
    if ((res.status === 201 || res.status === 200) && res.data.ok && res.data.entry) {
      return {
        ok: true,
        entry: res.data.entry,
        revision: res.data.revision ?? 1,
        guestbookEntries: res.data.guestbookEntries ?? [res.data.entry],
      };
    }
    return { ok: false, code: res.data.code ?? "GUESTBOOK_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function fetchOwnerGuestbookEntries(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
): Promise<GuestbookListResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      revision?: number;
      allowGuestbook?: boolean;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(`${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/guestbook`, {
      method: "GET",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    if (res.status === 200 && res.data.ok) {
      return {
        ok: true,
        revision: res.data.revision ?? 1,
        allowGuestbook: Boolean(res.data.allowGuestbook),
        guestbookEntries: res.data.guestbookEntries ?? [],
      };
    }
    return { ok: false, code: res.data.code ?? "GUESTBOOK_LIST_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function deleteOwnerGuestbookEntry(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  entryId: string,
): Promise<GuestbookDeleteResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      entryId?: string;
      revision?: number;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/guestbook/${encodeURIComponent(entryId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    if (res.status === 200 && res.data.ok) {
      return {
        ok: true,
        entryId: res.data.entryId ?? entryId,
        revision: res.data.revision ?? 1,
        guestbookEntries: res.data.guestbookEntries ?? [],
      };
    }
    return { ok: false, code: res.data.code ?? "DELETE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function updateOwnerAllowGuestbook(
  apiBaseUrl: string,
  museumId: string,
  ownerToken: string,
  allowGuestbook: boolean,
): Promise<{ ok: true; allowGuestbook: boolean } | { ok: false; code: string }> {
  try {
    const res = await apiJson<{ ok?: boolean; allowGuestbook?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/settings`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ allowGuestbook }),
      },
    );
    if (res.status === 200 && res.data.ok) {
      return { ok: true, allowGuestbook: Boolean(res.data.allowGuestbook) };
    }
    return { ok: false, code: res.data.code ?? "SETTINGS_FAILED" };
  } catch {
    return { ok: false, code: "OFFLINE" };
  }
}

export interface RequestAiRecommendationsInput {
  text: string;
  locale: Locale;
  occasion?: Occasion | undefined;
  forceFallback?: boolean | undefined;
  signal?: AbortSignal | undefined;
}

export type RequestAiRecommendationsResult =
  | {
      ok: true;
      data: AiRecommendResponse;
      offlineFallback: boolean;
    }
  | {
      ok: false;
      code: "AI_RATE_LIMITED" | "INVALID_AI_REQUEST";
      retryAfterSec?: number;
    };

/**
 * Phase 8 — Text-only museum recommendation client (`POST /api/ai/recommend`).
 *
 * Privacy guarantees:
 * - Strictly sends text + locale + occasion + registry IDs ONLY.
 * - NEVER transmits photos, thumbnails, posters, media IDs, or EXIF metadata (`photoAiConsent: false`).
 * - Enforces a bounded 7.8 s client timeout so the UX stays under the 8 s budget even offline.
 */
export async function requestMuseumRecommendations(
  apiBaseUrl: string | null,
  input: RequestAiRecommendationsInput,
): Promise<RequestAiRecommendationsResult> {
  const cleanText = input.text.trim();
  if (cleanText.length < 4) {
    return { ok: false, code: "INVALID_AI_REQUEST" };
  }

  const requestBody = {
    text: cleanText.slice(0, 1000),
    locale: input.locale,
    ...(input.occasion ? { occasion: input.occasion } : {}),
    availableThemeIds: [...AVAILABLE_THEME_IDS],
    availableWallStyles: [...WALL_TEXT_STYLE_IDS],
    availableFontIds: [...WALL_TEXT_FONT_IDS],
    photoAiConsent: false as const,
    ...(input.forceFallback ? { forceFallback: true } : {}),
  };

  const makeLocalFallback = (reason: "disabled" | "provider_error" | "timeout") => {
    const localData = generateRuleBasedRecommendations(
      {
        text: requestBody.text,
        locale: requestBody.locale,
        occasion: requestBody.occasion,
        availableThemeIds: requestBody.availableThemeIds,
        availableWallStyles: requestBody.availableWallStyles,
        availableFontIds: requestBody.availableFontIds,
        photoAiConsent: false,
      },
      reason,
      0,
    );
    return { ok: true as const, data: localData, offlineFallback: true };
  };

  if (!apiBaseUrl) {
    return makeLocalFallback("provider_error");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7_800);
  const onExternalAbort = () => controller.abort();
  input.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/api/ai/recommend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    if (res.status === 429) {
      const errJson = (await res.json().catch(() => ({}))) as { retryAfterSec?: number };
      return {
        ok: false,
        code: "AI_RATE_LIMITED",
        ...(typeof errJson.retryAfterSec === "number" ? { retryAfterSec: errJson.retryAfterSec } : {}),
      };
    }

    if (res.status === 400) {
      return { ok: false, code: "INVALID_AI_REQUEST" };
    }

    if (!res.ok) {
      return makeLocalFallback("provider_error");
    }

    const raw = (await res.json().catch(() => null)) as unknown;
    const parsed = AiRecommendResponseSchema.safeParse(raw);
    if (!parsed.success) {
      return makeLocalFallback("provider_error");
    }
    return { ok: true, data: parsed.data, offlineFallback: false };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError" && !input.signal?.aborted) {
      return makeLocalFallback("timeout");
    }
    return makeLocalFallback("provider_error");
  } finally {
    clearTimeout(timeoutId);
    input.signal?.removeEventListener("abort", onExternalAbort);
  }
}
