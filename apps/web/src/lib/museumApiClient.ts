import {
  AVAILABLE_THEME_IDS,
  AiRecommendResponseSchema,
  AvatarAppearanceSchema,
  MAX_SONG_BYTES,
  MAX_VIDEO_TOTAL_BYTES,
  MuseumMusicLibrarySchema,
  MuseumSchema,
  VARIANT_MAX_BYTES,
  VIDEO_CHUNK_BYTES,
  WALL_TEXT_FONT_IDS,
  WALL_TEXT_STYLE_IDS,
  createDefaultMusicSettings,
  formatMiB,
  generateRuleBasedRecommendations,
  getOccasionTemplate,
  type AiRecommendResponse,
  type GuestbookEntry,
  type Locale,
  type Museum,
  type MuseumMusicLibrary,
  type Occasion,
} from "@our-museum/shared";
import { useAuthStore } from "../auth/authStore.js";
import {
  buildMuseumArtworksFromDraft,
  buildMuseumWallTextsFromDraft,
  type CreatorDraft,
  type CreatorDraftSongRecord,
} from "../creator/creatorDraft.js";
import type { ArtworkMediaResolver } from "../creator/localMediaResolver.js";
import type {
  CreatorStorageAdapter,
  MediaBlobVariantKey,
} from "../creator/storageAdapter.js";
import { getThemePackById } from "../creator/themeCatalog.js";

/**
 * Museum API Client — Session-Authenticated, CSRF-Protected, Server-Enforced Isolation.
 *
 * Security & privacy invariants:
 * - Zero legacy `ownerToken` or passcode authentication.
 * - Authenticated requests rely strictly on HttpOnly Better Auth session cookies (`credentials: "include"`)
 *   plus session-bound `X-CSRF-Token` and `X-Requested-With: our-museum` headers on all mutations.
 * - Invitation and share tokens live strictly in URL fragments (`/invite#<token>`, `/visit#<token>`)
 *   and are transmitted in POST request bodies, never query strings or logged URLs.
 * - Private media downloads use server-checked `/api/media/object/...` with session cookies and/or
 *   short-lived `X-Media-Token` headers. The private Hugging Face bucket token never reaches the browser.
 */

export const REMOTE_PUBLISH_STATE_ID = "creator-remote-publish-v2";

export interface RemotePublishRecord {
  museumId: string;
  title: string;
  publishedAt: string;
  updatedAt: string;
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

export interface OwnedMuseumListItem {
  id: string;
  title: string;
  updatedAt: string;
  themeId: string;
  coverUrl: string | null;
}

export interface SharedMuseumListItem {
  id: string;
  title: string;
  updatedAt: string;
  themeId: string;
  ownerName: string;
  coverUrl: string | null;
}

export interface MuseumPersonItem {
  id: string;
  kind: "invitation" | "member";
  label: string;
  name: string | null;
  email: string | null;
  status: "pending" | "accepted" | "expired";
  userId: string | null;
  createdAt: string;
  expiresAt: string | null;
  acceptedAt: string | null;
}

export interface ActiveShareLinkItem {
  id: string;
  createdAt: string;
  expiresAt: string | null;
}

export type ShareExpiryChoice = "1d" | "7d" | "30d" | "never";

export interface AccountSessionItem {
  id: string;
  isCurrent: boolean;
  browser: string;
  os: string;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
}

export type ShareOpenResult =
  | {
      ok: true;
      museum: Museum;
      mediaUrls: SignedMediaMap;
      expiresAt: string | null;
      music?: MuseumMusicLibrary;
    }
  | {
      ok: false;
      code: "SHARE_INVALID" | "SHARE_EXPIRED" | "SHARE_REVOKED" | "RATE_LIMITED" | "OFFLINE";
      retryAfterSec?: number;
    };

export type UserMuseumReadResult =
  | {
      ok: true;
      role: "owner" | "viewer";
      title: string;
      museum: Museum;
      revision: number;
      updatedAt: string;
      mediaUrls: SignedMediaMap;
      music?: MuseumMusicLibrary;
    }
  | {
      ok: false;
      code: "NOT_FOUND" | "UNAUTHORIZED" | "OFFLINE" | "ERROR";
      status: number;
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
}

export const MAX_CONCURRENT_FILE_UPLOADS = 3;

export interface FailedUploadFile {
  mediaId: string;
  fileName: string;
  errorCode: string;
}

export type UploadBatchPhase = "uploading" | "processing" | "done" | "partial_failure";

export interface PublishUploadProgress {
  phase: UploadBatchPhase;
  uploadedFiles: number;
  totalFiles: number;
  failedCount: number;
  bytesSent: number;
  totalBytes: number;
  percent: number;
  failedFiles: readonly FailedUploadFile[];
}

export interface PublishUploadCarryover {
  museumId: string;
  totalFiles: number;
  totalBytes: number;
  completedMediaIds: ReadonlySet<string>;
  completedBytes: number;
  highWaterBytesSent: number;
  highWaterPercent: number;
  retryOnlyMediaIds?: ReadonlySet<string>;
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

  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = "MuseumApiError";
    this.code = code;
    this.status = status;
  }
}

export class UploadPartialFailureError extends MuseumApiError {
  public readonly progress: PublishUploadProgress;
  public readonly carryover: PublishUploadCarryover;

  constructor(progress: PublishUploadProgress, carryover: PublishUploadCarryover) {
    super(
      "PARTIAL_UPLOAD_FAILURE",
      `${progress.uploadedFiles} uploaded, ${progress.failedCount} failed`,
      0,
    );
    this.name = "UploadPartialFailureError";
    this.progress = progress;
    this.carryover = carryover;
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
 * Checks backend `/health` with exponential backoff for cold starts.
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
 * Converts a local `CreatorDraft` into a schema-validated `@our-museum/shared` `Museum` document.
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
      defaultView: "third",
      allowGuestbook: draft.allowGuestbook,
    },
  };

  return MuseumSchema.parse(candidate);
}

/**
 * Builds the fragment-based share URL (`/visit#<token>`) so tokens stay strictly out of server logs.
 */
export function buildGuestShareUrl(shareToken: string, locationOrigin?: string): string {
  const origin =
    (locationOrigin ??
      (typeof window !== "undefined"
        ? window.location.origin
        : "https://our-museum-api.our-museum-realtime-edge.workers.dev")).replace(/\/+$/, "");
  return `${origin}/visit#${encodeURIComponent(shareToken)}`;
}

/**
 * Builds the fragment-based invitation URL (`/invite#<token>`).
 */
export function buildInviteUrl(inviteToken: string, locationOrigin?: string): string {
  const origin =
    (locationOrigin ??
      (typeof window !== "undefined"
        ? window.location.origin
        : "https://our-museum-api.our-museum-realtime-edge.workers.dev")).replace(/\/+$/, "");
  return `${origin}/invite#${encodeURIComponent(inviteToken)}`;
}

function isMutating(method?: string): boolean {
  const m = (method ?? "GET").toUpperCase();
  return m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE";
}

interface ApiJsonOptions {
  /** Whether to attach session CSRF token automatically on mutating methods. Defaults to true. */
  withCsrf?: boolean;
  /** Whether to redirect to /sign-in?expired=1 on 401. Defaults to true. */
  handleSessionExpired?: boolean;
}

async function apiJson<T>(
  url: string,
  init: RequestInit,
  options: ApiJsonOptions = {},
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init.headers ?? {});
  if (isMutating(init.method)) {
    if (!headers.has("X-Requested-With")) {
      headers.set("X-Requested-With", "our-museum");
    }
    if (options.withCsrf !== false && !headers.has("X-CSRF-Token")) {
      const csrf = useAuthStore.getState().csrfToken;
      if (csrf) headers.set("X-CSRF-Token", csrf);
    }
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
      credentials: "include",
      cache: "no-store",
    });
  } catch (err) {
    if (init.signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
      throw new MuseumApiError("CANCELLED", "Request cancelled.", 0);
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

  if (res.status === 401 && options.handleSessionExpired !== false) {
    useAuthStore.getState().handleUnauthorized();
  }

  return { status: res.status, data: parsed as T };
}

// ── Owned & Shared Museum CRUD (Sections 8.2, 8.3, 8.5) ────────────────────

export async function listOwnedMuseums(
  apiBaseUrl: string,
  signal?: AbortSignal,
): Promise<{ ok: true; museums: OwnedMuseumListItem[] } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; museums?: OwnedMuseumListItem[] }>(
      `${cleanBase}/api/museums`,
      { method: "GET", signal },
    );
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.museums)) {
      return { ok: true, museums: res.data.museums };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function listSharedMuseums(
  apiBaseUrl: string,
  signal?: AbortSignal,
): Promise<{ ok: true; museums: SharedMuseumListItem[] } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; museums?: SharedMuseumListItem[] }>(
      `${cleanBase}/api/shared-museums`,
      { method: "GET", signal },
    );
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.museums)) {
      return { ok: true, museums: res.data.museums };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function leaveSharedMuseum(
  apiBaseUrl: string,
  museumId: string,
): Promise<{ ok: true } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean }>(
      `${cleanBase}/api/shared-museums/${encodeURIComponent(museumId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) return { ok: true };
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function getMuseumForUser(
  apiBaseUrl: string,
  museumId: string,
  signal?: AbortSignal,
): Promise<UserMuseumReadResult> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      role?: "owner" | "viewer";
      title?: string;
      museum?: unknown;
      revision?: number;
      updatedAt?: string;
      mediaUrls?: SignedMediaMap;
      music?: unknown;
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}`, {
      method: "GET",
      signal,
    });
    if (res.status === 401) return { ok: false, code: "UNAUTHORIZED", status: 401 };
    if (res.status === 404) return { ok: false, code: "NOT_FOUND", status: 404 };
    if (res.status === 200 && res.data.ok && res.data.museum && res.data.role) {
      const parsed = MuseumSchema.safeParse(res.data.museum);
      if (!parsed.success) return { ok: false, code: "ERROR", status: 500 };
      const parsedMusic = res.data.music
        ? MuseumMusicLibrarySchema.safeParse(res.data.music)
        : null;
      return {
        ok: true,
        role: res.data.role,
        title: res.data.title ?? "",
        museum: parsed.data,
        revision: res.data.revision ?? 1,
        updatedAt: res.data.updatedAt ?? parsed.data.meta.updatedAt,
        mediaUrls: res.data.mediaUrls ?? {},
        ...(parsedMusic?.success ? { music: parsedMusic.data } : {}),
      };
    }
    return { ok: false, code: "ERROR", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function renameMuseum(
  apiBaseUrl: string,
  museumId: string,
  name: string,
): Promise<
  { ok: true; title: string; updatedAt: string } | { ok: false; code: string; status: number }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      title?: string;
      updatedAt?: string;
      code?: string;
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.status === 200 && res.data.ok && res.data.title) {
      return {
        ok: true,
        title: res.data.title,
        updatedAt: res.data.updatedAt ?? new Date().toISOString(),
      };
    }
    return { ok: false, code: res.data.code ?? "RENAME_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function deleteMuseum(
  apiBaseUrl: string,
  museumId: string,
): Promise<{ ok: true } | { ok: false; code: string; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; code?: string }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) return { ok: true };
    return { ok: false, code: res.data.code ?? "DELETE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

// ── People & Invitations (Sections 8.4 & 8.6) ──────────────────────────────

export async function listMuseumPeople(
  apiBaseUrl: string,
  museumId: string,
): Promise<{ ok: true; items: MuseumPersonItem[] } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; items?: MuseumPersonItem[] }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/people`,
      { method: "GET" },
    );
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.items)) {
      return { ok: true, items: res.data.items };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function createMuseumInvitation(
  apiBaseUrl: string,
  museumId: string,
  label: string,
): Promise<
  | { ok: true; inviteUrl: string; id: string; expiresAt: string }
  | { ok: false; code: string; status: number }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      inviteUrl?: string;
      token?: string;
      invitation?: { id: string; expiresAt: string };
      code?: string;
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/invitations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    });
    if (res.status === 201 && res.data.ok && res.data.invitation) {
      const url = res.data.token
        ? buildInviteUrl(res.data.token)
        : (res.data.inviteUrl ?? "");
      return {
        ok: true,
        inviteUrl: url,
        id: res.data.invitation.id,
        expiresAt: res.data.invitation.expiresAt,
      };
    }
    return { ok: false, code: res.data.code ?? "INVITE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function revokeMuseumInvitation(
  apiBaseUrl: string,
  museumId: string,
  invitationId: string,
): Promise<{ ok: true } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) return { ok: true };
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function removeMuseumViewer(
  apiBaseUrl: string,
  museumId: string,
  userId: string,
): Promise<{ ok: true } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) return { ok: true };
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function inspectInvitation(
  apiBaseUrl: string,
  token: string,
  signal?: AbortSignal,
): Promise<
  | { ok: true; museumTitle: string; ownerName: string }
  | { ok: false; status: "unavailable" | "rate_limited" | "offline" }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      status?: string;
      museumTitle?: string;
      ownerName?: string;
    }>(
      `${cleanBase}/api/invitations/inspect`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal,
      },
      { withCsrf: false, handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok && res.data.museumTitle && res.data.ownerName) {
      return {
        ok: true,
        museumTitle: res.data.museumTitle,
        ownerName: res.data.ownerName,
      };
    }
    if (res.status === 429) return { ok: false, status: "rate_limited" };
    return { ok: false, status: "unavailable" };
  } catch {
    return { ok: false, status: "offline" };
  }
}

export async function acceptInvitation(
  apiBaseUrl: string,
  token: string,
): Promise<
  | { ok: true; museumId: string; alreadyOwner?: boolean }
  | { ok: false; code: "INVITATION_UNAVAILABLE" | "RATE_LIMITED" | "OFFLINE" | "ERROR" }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      museumId?: string;
      alreadyOwner?: boolean;
      code?: string;
    }>(`${cleanBase}/api/invitations/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (res.status === 200 && res.data.ok && res.data.museumId) {
      return {
        ok: true,
        museumId: res.data.museumId,
        alreadyOwner: res.data.alreadyOwner,
      };
    }
    if (res.status === 429) return { ok: false, code: "RATE_LIMITED" };
    if (res.status === 404 || res.data.code === "INVITATION_UNAVAILABLE") {
      return { ok: false, code: "INVITATION_UNAVAILABLE" };
    }
    return { ok: false, code: "ERROR" };
  } catch {
    return { ok: false, code: "OFFLINE" };
  }
}

// ── Multi-Link View-Only Share Links (Section 8.4) ─────────────────────────

export async function listShareLinks(
  apiBaseUrl: string,
  museumId: string,
): Promise<
  { ok: true; links: ActiveShareLinkItem[]; maxActive: number } | { ok: false; status: number }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      links?: ActiveShareLinkItem[];
      maxActive?: number;
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/share-links`, {
      method: "GET",
    });
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.links)) {
      return {
        ok: true,
        links: res.data.links,
        maxActive: res.data.maxActive ?? 5,
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function createShareLink(
  apiBaseUrl: string,
  museumId: string,
  expiresIn: ShareExpiryChoice,
): Promise<
  | { ok: true; shareUrl: string; link: ActiveShareLinkItem }
  | { ok: false; code: string; status: number }
> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok?: boolean;
      shareUrl?: string;
      shareToken?: string;
      link?: ActiveShareLinkItem;
      code?: string;
    }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/share-links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn }),
    });
    if (res.status === 201 && res.data.ok && res.data.link) {
      const shareUrl = res.data.shareToken
        ? buildGuestShareUrl(res.data.shareToken)
        : (res.data.shareUrl ?? "");
      return { ok: true, shareUrl, link: res.data.link };
    }
    return { ok: false, code: res.data.code ?? "SHARE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function revokeShareLink(
  apiBaseUrl: string,
  museumId: string,
  linkId: string,
): Promise<{ ok: true } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/share-links/${encodeURIComponent(linkId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) return { ok: true };
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Account Settings API (Section 8.7) ─────────────────────────────────────

export async function updateAccountProfile(
  apiBaseUrl: string,
  name: string,
): Promise<{ ok: true; name: string } | { ok: false; code: string; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; name?: string; code?: string }>(
      `${cleanBase}/api/account/profile`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      },
    );
    if (res.status === 200 && res.data.ok && res.data.name) {
      return { ok: true, name: res.data.name };
    }
    return { ok: false, code: res.data.code ?? "UPDATE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function listAccountSessions(
  apiBaseUrl: string,
): Promise<{ ok: true; sessions: AccountSessionItem[] } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; sessions?: AccountSessionItem[] }>(
      `${cleanBase}/api/account/sessions`,
      { method: "GET" },
    );
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.sessions)) {
      return { ok: true, sessions: res.data.sessions };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function revokeAccountSession(
  apiBaseUrl: string,
  sessionId: string,
): Promise<{ ok: true; revokedCurrent: boolean } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; revokedCurrent?: boolean }>(
      `${cleanBase}/api/account/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok) {
      return { ok: true, revokedCurrent: Boolean(res.data.revokedCurrent) };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function revokeOtherAccountSessions(
  apiBaseUrl: string,
): Promise<{ ok: true; revokedCount: number } | { ok: false; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; revokedCount?: number }>(
      `${cleanBase}/api/account/sessions/revoke-others`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
    );
    if (res.status === 200 && res.data.ok) {
      return { ok: true, revokedCount: res.data.revokedCount ?? 0 };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deleteUserAccount(
  apiBaseUrl: string,
  confirmation: string,
): Promise<{ ok: true } | { ok: false; code: string; status: number }> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok?: boolean; code?: string }>(
      `${cleanBase}/api/account`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      },
    );
    if (res.status === 200 && res.data.ok) {
      return { ok: true };
    }
    return { ok: false, code: res.data.code ?? "DELETE_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

// ── Resumable Media Upload Pipeline ────────────────────────────────────────

export async function fetchOwnerMuseumMediaStatus(
  apiBaseUrl: string,
  museumId: string,
  signal?: AbortSignal,
): Promise<{ items: RemoteMediaStatusItem[] } | null> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok: boolean;
      items?: RemoteMediaStatusItem[];
    }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/status`,
      { method: "GET", signal },
      { handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok) {
      return {
        items: Array.isArray(res.data.items) ? res.data.items : [],
      };
    }
  } catch {
    // Fallback
  }
  return null;
}

export async function cancelRemoteUploadReservation(
  apiBaseUrl: string,
  museumId: string,
  uploadId: string,
): Promise<boolean> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{ ok: boolean; cancelled?: boolean }>(
      `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/upload/${encodeURIComponent(uploadId)}`,
      { method: "DELETE" },
      { handleSessionExpired: false },
    );
    return res.status === 200 && Boolean(res.data.ok);
  } catch {
    // Best-effort cancellation
  }
  return false;
}

function isFetchMocked(): boolean {
  const fn = globalThis.fetch as unknown as { mock?: unknown; _isMockFunction?: boolean } | undefined;
  return Boolean(fn && (typeof fn.mock === "object" || fn._isMockFunction === true));
}

/**
 * Uploads binary part bytes via `XMLHttpRequest` in browsers so `xhr.upload.onprogress`
 * reports real bytes transmitted over the wire. Falls back cleanly to `fetch` in
 * non-XHR environments or unit tests that stub `globalThis.fetch`.
 */
async function putBinaryWithRealProgress<T>(
  url: string,
  params: {
    mimeType: string;
    uploadToken: string;
    blob: Blob;
    signal?: AbortSignal;
    onBytesSent: (loadedBytes: number) => void;
  },
): Promise<{ status: number; data: T }> {
  const { mimeType, uploadToken, blob, signal, onBytesSent } = params;
  const totalBytes = blob.size;

  if (typeof XMLHttpRequest === "function" && !isFetchMocked()) {
    return new Promise<{ status: number; data: T }>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new MuseumApiError("CANCELLED", "Upload cancelled.", 0));
        return;
      }
      const xhr = new XMLHttpRequest();
      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        try {
          xhr.abort();
        } catch {
          // Ignore abort race
        }
        cleanup();
        reject(new MuseumApiError("CANCELLED", "Upload cancelled.", 0));
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      xhr.open("PUT", url, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader("Content-Type", mimeType);
      xhr.setRequestHeader("X-Upload-Token", uploadToken);

      xhr.upload.addEventListener("progress", (ev: ProgressEvent) => {
        const cap = ev.lengthComputable && ev.total > 0 ? ev.total : totalBytes;
        const clamped = Math.max(0, Math.min(totalBytes, Math.round((ev.loaded / Math.max(1, cap)) * totalBytes)));
        onBytesSent(clamped);
      });

      xhr.addEventListener("load", () => {
        cleanup();
        onBytesSent(totalBytes);
        let parsed: unknown = {};
        if (xhr.responseText && xhr.responseText.trim()) {
          try {
            parsed = JSON.parse(xhr.responseText);
          } catch {
            parsed = {};
          }
        }
        resolve({ status: xhr.status, data: parsed as T });
      });

      xhr.addEventListener("error", () => {
        cleanup();
        reject(new MuseumApiError("OFFLINE", "Could not reach the museum backend.", 0));
      });

      xhr.addEventListener("abort", () => {
        cleanup();
        reject(new MuseumApiError("CANCELLED", "Upload cancelled.", 0));
      });

      xhr.send(blob);
    });
  }

  const bytes = await blob.arrayBuffer();
  const res = await apiJson<T>(
    url,
    {
      method: "PUT",
      headers: {
        "Content-Type": mimeType,
        "X-Upload-Token": uploadToken,
      },
      body: bytes,
      signal,
    },
    { withCsrf: false, handleSessionExpired: false },
  );
  if (res.status < 400) {
    onBytesSent(totalBytes);
  }
  return res;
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
  existingMuseumId?: string | null;
  /** Maximum concurrent files uploaded at once (clamped to 1..3). */
  maxConcurrency?: number;
  maxPartRetries?: number;
  /** Preserves monotonic total/percent and skips already-uploaded files when retrying failures. */
  carryover?: PublishUploadCarryover | null;
  onProgress?: (done: number, total: number) => void;
  onUploadDetail?: (detail: PublishUploadDetail) => void;
  onBatchProgress?: (progress: PublishUploadProgress) => void;
  onMuseumCreated?: (record: RemotePublishRecord) => void;
  signal?: AbortSignal;
}

/**
 * End-to-end session-authenticated museum save/publish pipeline:
 * 1. Verifies existing museum (if editing) OR creates an empty staging container (`POST /api/museums`).
 * 2. Checks `GET /api/museums/:id/media/status` so already-ready remote media does not re-upload.
 * 3. Uploads up to 3 files concurrently with real wire-byte progress (`xhr.upload.onprogress`),
 *    strictly monotonic totals/percentages (even across retries), and non-halting failure collection.
 * 4. Transitions cleanly to `"processing"` once all bytes are sent while finalizing and committing.
 * 5. Never commits (`PUT /api/museums/:id`) if any file failed — throws `UploadPartialFailureError`
 *    with exact `carryover` so `"Retry failed"` retries ONLY the failed files without backwards jumps.
 */
export async function publishCreatorMuseum(
  params: PublishMuseumParams,
): Promise<RemotePublishRecord> {
  const {
    apiBaseUrl,
    draft,
    locale,
    storage,
    existingMuseumId,
    maxConcurrency,
    maxPartRetries = 3,
    carryover = null,
    onProgress,
    onUploadDetail,
    onBatchProgress,
    onMuseumCreated,
    signal,
  } = params;
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");

  const effectiveExistingId = carryover?.museumId || existingMuseumId?.trim() || "";
  const museumDoc = buildMuseumDocumentFromDraft(
    draft,
    locale,
    effectiveExistingId || "mus_new",
  );

  // Step 1: Verify existing remote museum OR inspect its ready media before checking local Blobs
  let museumId = effectiveExistingId;
  const remoteStatusByPartKey = new Map<string, RemoteMediaStatusItem>();
  const readyRemoteVariants = new Set<string>();

  if (museumId) {
    const remoteStatus = await fetchOwnerMuseumMediaStatus(cleanBase, museumId, signal);
    if (remoteStatus) {
      for (const item of remoteStatus.items) {
        const partKey = `${item.mediaId}:${item.variant}:${item.chunkIndex}:${item.totalChunks}`;
        const prev = remoteStatusByPartKey.get(partKey);
        if (!prev || item.status === "ready" || (item.status === "uploaded" && prev.status !== "ready")) {
          remoteStatusByPartKey.set(partKey, item);
        }
        if (item.status === "ready") {
          readyRemoteVariants.add(`${item.mediaId}:${item.variant}`);
        }
      }
    } else {
      const check = await apiJson<{ ok: boolean; code?: string }>(
        `${cleanBase}/api/museums/${encodeURIComponent(museumId)}`,
        { method: "GET", signal },
      );
      if (check.status === 404) {
        museumId = "";
      } else if (check.status >= 400 || !check.data.ok) {
        throw new MuseumApiError(
          check.data.code ?? "VERIFY_FAILED",
          "Could not reach existing museum.",
          check.status,
        );
      }
    }
  }

  // Step 2: Gather required local Blobs (skipping already-completed or remotely-ready items)
  const draftFileNameByMediaId = new Map<string, string>();
  for (const a of draft.artworks) {
    if (a.fileName?.trim()) draftFileNameByMediaId.set(a.mediaId, a.fileName.trim());
  }

  interface UploadTask {
    mediaId: string;
    fileName: string;
    kind: "image" | "video" | "audio" | "music_song";
    variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }>;
    totalBytes: number;
    draftSong?: CreatorDraftSongRecord;
    hasCoverBlob?: boolean;
  }
  const uploadTasks: UploadTask[] = [];
  const missingMedia: string[] = [];
  const createdSongIdByDraftId = new Map<string, string>();

  const completedMediaIds = new Set<string>(carryover?.completedMediaIds ?? []);
  const retryOnly = carryover?.retryOnlyMediaIds ?? null;

  for (const art of museumDoc.artworks) {
    if (completedMediaIds.has(art.media.mediaId)) continue;
    if (retryOnly && !retryOnly.has(art.media.mediaId)) continue;

    const fileName =
      draftFileNameByMediaId.get(art.media.mediaId) ||
      (art.media.kind === "video" ? `${art.id}.mp4` : `${art.id}.jpg`);
    if (art.media.kind === "image") {
      const thumbReady = readyRemoteVariants.has(`${art.media.mediaId}:thumb`);
      const wantsWall = Boolean(art.media.variants?.some((v) => v.key === "wall"));
      const wallReady = readyRemoteVariants.has(`${art.media.mediaId}:wall`);
      const largeReady = readyRemoteVariants.has(`${art.media.mediaId}:large`);
      const wantsMaster = Boolean(art.media.variants?.some((v) => v.key === "master"));
      const masterReady = readyRemoteVariants.has(`${art.media.mediaId}:master`);

      const variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }> = [];
      if (!thumbReady) {
        const thumb = await storage.getMediaBlob(art.media.mediaId, "thumb");
        if (!thumb || thumb.size === 0) missingMedia.push(`${art.media.mediaId}:thumb`);
        else variants.push({ variant: "thumb", blob: thumb });
      }
      if (wantsWall && !wallReady) {
        const wall = await storage.getMediaBlob(art.media.mediaId, "wall");
        if (wall && wall.size > 0) {
          variants.push({ variant: "wall", blob: wall });
        } else if (art.media.variants) {
          art.media.variants = art.media.variants.filter((v) => v.key !== "wall");
        }
      }
      if (!largeReady) {
        const large = await storage.getMediaBlob(art.media.mediaId, "large");
        if (!large || large.size === 0) missingMedia.push(`${art.media.mediaId}:large`);
        else variants.push({ variant: "large", blob: large });
      }
      if (wantsMaster && !masterReady) {
        const master = await storage.getMediaBlob(art.media.mediaId, "master");
        if (master && master.size > 0) {
          variants.push({ variant: "master", blob: master });
        } else if (art.media.variants) {
          art.media.variants = art.media.variants.filter((v) => v.key !== "master");
          delete art.media.masterWidth;
          delete art.media.masterHeight;
        }
      }
      if (variants.length > 0) {
        const totalBytes = variants.reduce((sum, v) => sum + v.blob.size, 0);
        uploadTasks.push({ mediaId: art.media.mediaId, fileName, kind: "image", variants, totalBytes });
      }
    } else {
      const posterReady = readyRemoteVariants.has(`${art.media.mediaId}:poster`);
      const videoReady = readyRemoteVariants.has(`${art.media.mediaId}:video`);
      const variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }> = [];
      if (!posterReady) {
        const poster = await storage.getMediaBlob(art.media.mediaId, "poster");
        if (!poster || poster.size === 0) missingMedia.push(`${art.media.mediaId}:poster`);
        else variants.push({ variant: "poster", blob: poster });
      }
      if (!videoReady) {
        const video = await storage.getMediaBlob(art.media.mediaId, "video");
        if (!video || video.size === 0) missingMedia.push(`${art.media.mediaId}:video`);
        else variants.push({ variant: "video", blob: video });
      }
      if (variants.length > 0) {
        const totalBytes = variants.reduce((sum, v) => sum + v.blob.size, 0);
        uploadTasks.push({ mediaId: art.media.mediaId, fileName, kind: "video", variants, totalBytes });
      }
    }
  }

  for (const note of museumDoc.audioNotes ?? []) {
    if (completedMediaIds.has(note.mediaId)) continue;
    if (retryOnly && !retryOnly.has(note.mediaId)) continue;
    if (readyRemoteVariants.has(`${note.mediaId}:voice`)) continue;
    const voice = await storage.getMediaBlob(note.mediaId, "voice");
    if (!voice || voice.size === 0) {
      missingMedia.push(`${note.mediaId}:voice`);
    } else {
      uploadTasks.push({
        mediaId: note.mediaId,
        fileName: locale === "ar" ? `ملاحظة صوتية (${note.id})` : `Voice note (${note.id})`,
        kind: "audio",
        variants: [{ variant: "voice", blob: voice }],
        totalBytes: voice.size,
      });
    }
  }

  // Shared Music: include unsaved draft songs under the exact same single publish batch & progress bar
  const orderedDraftSongs = [...(draft.draftSongs ?? [])].sort((a, b) => a.position - b.position);
  for (const song of orderedDraftSongs) {
    if (completedMediaIds.has(song.mediaId)) continue;
    if (retryOnly && !retryOnly.has(song.mediaId)) continue;
    const variants: Array<{ variant: MediaBlobVariantKey; blob: Blob }> = [];
    const audioReady = readyRemoteVariants.has(`${song.mediaId}:audio`);
    if (!audioReady) {
      const audioBlob = await storage.getMediaBlob(song.mediaId, "audio");
      if (!audioBlob || audioBlob.size === 0) {
        missingMedia.push(`${song.mediaId}:audio`);
      } else {
        variants.push({ variant: "audio", blob: audioBlob });
      }
    }
    let hasCoverBlob = false;
    if (song.hasCover) {
      const coverReady = readyRemoteVariants.has(`${song.mediaId}:audio_cover`);
      if (coverReady) {
        hasCoverBlob = true;
      } else {
        const coverBlob = await storage.getMediaBlob(song.mediaId, "audio_cover");
        if (coverBlob && coverBlob.size > 0) {
          variants.push({ variant: "audio_cover", blob: coverBlob });
          hasCoverBlob = true;
        }
      }
    }
    const totalBytes = variants.reduce((sum, v) => sum + v.blob.size, 0);
    uploadTasks.push({
      mediaId: song.mediaId,
      fileName: song.title || `${song.id}.mp3`,
      kind: "music_song",
      variants,
      totalBytes,
      draftSong: song,
      hasCoverBlob,
    });
  }

  if (missingMedia.length > 0) {
    throw new MuseumApiError(
      "MISSING_LOCAL_MEDIA",
      `Required local media variants are missing before save: ${missingMedia.join(", ")}`,
      0,
    );
  }

  // Per-file size validation
  let runPlannedBytes = 0;
  let totalUploadUnits = 0;
  for (const task of uploadTasks) {
    for (const item of task.variants) {
      runPlannedBytes += item.blob.size;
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
      } else if (item.variant === "audio") {
        if (item.blob.size > MAX_SONG_BYTES) {
          throw new MuseumApiError(
            "FILE_TOO_LARGE",
            `Audio exceeds maximum allowed size (${formatMiB(MAX_SONG_BYTES)}).`,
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

  // Authoritative session totals & monotonic watermarks (never jump backwards, even on retry!)
  const sessionTotalFiles = carryover
    ? Math.max(carryover.totalFiles, completedMediaIds.size + uploadTasks.length)
    : uploadTasks.length;
  const sessionTotalBytes = carryover
    ? Math.max(carryover.totalBytes, carryover.completedBytes + runPlannedBytes)
    : runPlannedBytes;
  let completedBytes = carryover?.completedBytes ?? 0;
  let highWaterBytesSent = Math.min(sessionTotalBytes, carryover?.highWaterBytesSent ?? completedBytes);
  let highWaterPercent = Math.min(100, carryover?.highWaterPercent ?? 0);

  const taskBytesSent = new Map<string, number>();
  const failedFiles: FailedUploadFile[] = [];
  let bytesFinishedTasks = 0;
  let currentPhase: UploadBatchPhase = "uploading";

  let lastEmitMs = 0;
  let lastEmittedPercent = -1;
  let lastEmittedUploaded = -1;
  let lastEmittedPhase: UploadBatchPhase | null = null;

  const computeCurrentBytes = (): number => {
    let inFlight = 0;
    for (const v of taskBytesSent.values()) inFlight += v;
    return Math.min(sessionTotalBytes, completedBytes + inFlight);
  };

  const buildProgressSnapshot = (phaseOverride?: UploadBatchPhase): PublishUploadProgress => {
    const rawBytes = computeCurrentBytes();
    if (rawBytes > highWaterBytesSent) {
      highWaterBytesSent = Math.min(sessionTotalBytes, rawBytes);
    }
    let computedPct = 100;
    if (sessionTotalBytes > 0) {
      if (highWaterBytesSent >= sessionTotalBytes) {
        computedPct = 100;
      } else {
        computedPct = Math.min(99, Math.floor((highWaterBytesSent / sessionTotalBytes) * 100));
      }
    }
    if (computedPct > highWaterPercent) {
      highWaterPercent = computedPct;
    }
    const phase = phaseOverride ?? currentPhase;
    return {
      phase,
      uploadedFiles: completedMediaIds.size,
      totalFiles: sessionTotalFiles,
      failedCount: failedFiles.length,
      bytesSent: highWaterBytesSent,
      totalBytes: sessionTotalBytes,
      percent: highWaterPercent,
      failedFiles: failedFiles.map((f) => ({ ...f })),
    };
  };

  const emitBatchProgress = (force = false, phaseOverride?: UploadBatchPhase) => {
    if (sessionTotalFiles === 0) return;
    const snap = buildProgressSnapshot(phaseOverride);
    const now = Date.now();
    if (
      !force &&
      snap.phase === lastEmittedPhase &&
      snap.percent === lastEmittedPercent &&
      snap.uploadedFiles === lastEmittedUploaded &&
      now - lastEmitMs < 60
    ) {
      return;
    }
    lastEmitMs = now;
    lastEmittedPercent = snap.percent;
    lastEmittedUploaded = snap.uploadedFiles;
    lastEmittedPhase = snap.phase;
    onBatchProgress?.(snap);
  };

  emitBatchProgress(true, "uploading");

  const totalSteps = 2 + totalUploadUnits + uploadTasks.length;
  let completedSteps = 0;
  let resumedParts = 0;
  let retriedParts = 0;
  const report = (incrementStep = true) => {
    if (incrementStep) completedSteps += 1;
    onProgress?.(completedSteps, totalSteps);
    onUploadDetail?.({
      done: completedSteps,
      total: totalSteps,
      bytesUploaded: highWaterBytesSent,
      totalBytes: sessionTotalBytes,
      resumedParts,
      retriedParts,
    });
  };

  // Step 3: Create empty staging museum container if this is a brand-new museum
  let museumTitle = draft.title.trim() || "Our Museum";
  if (!museumId) {
    const stagingDoc: Museum = {
      ...museumDoc,
      artworks: [],
      audioNotes: undefined,
    };
    const created = await apiJson<{
      ok: boolean;
      museumId?: string;
      title?: string;
      createdAt?: string;
      updatedAt?: string;
      code?: string;
      message?: string;
    }>(`${cleanBase}/api/museums`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stagingDoc),
      signal,
    });
    if (created.status >= 400 || !created.data.ok || !created.data.museumId) {
      throw new MuseumApiError(
        created.data.code ?? "CREATE_FAILED",
        created.data.message ?? "Could not create museum.",
        created.status,
      );
    }
    museumId = created.data.museumId;
    museumTitle = created.data.title ?? museumTitle;
    const partialRecord: RemotePublishRecord = {
      museumId,
      title: museumTitle,
      publishedAt: created.data.createdAt ?? new Date().toISOString(),
      updatedAt: created.data.updatedAt ?? new Date().toISOString(),
    };
    try {
      await storage.saveDraft(REMOTE_PUBLISH_STATE_ID, partialRecord);
    } catch {
      // Non-fatal: museum is already tied to the user's account in D1
    }
    onMuseumCreated?.(partialRecord);
  }
  report(true);

  // Step 4: Upload at most 3 files concurrently; one failed file NEVER stops the others!
  const fileConcurrency = Math.min(
    MAX_CONCURRENT_FILE_UPLOADS,
    Math.max(1, maxConcurrency ?? chooseSafeUploadConcurrency()),
  );
  const activeReservations = new Set<string>();
  const retryDelaysMs = [500, 1400, 3000];

  const cancelActiveReservations = async () => {
    if (activeReservations.size === 0) return;
    const ids = Array.from(activeReservations);
    activeReservations.clear();
    await Promise.all(ids.map((uid) => cancelRemoteUploadReservation(cleanBase, museumId, uid)));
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

  const uploadSinglePart = async (
    mediaId: string,
    part: PartWorkItem,
    onPartBytes: (sent: number) => void,
  ): Promise<string> => {
    const partKey = `${mediaId}:${part.variant}:${part.chunkIndex}:${part.totalChunks}`;
    const existing = remoteStatusByPartKey.get(partKey);
    if (
      existing &&
      (existing.status === "uploaded" || existing.status === "ready") &&
      existing.sizeBytes === part.partSize
    ) {
      resumedParts += 1;
      onPartBytes(part.partSize);
      report(true);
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
          code?: string;
          message?: string;
        }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/upload-url`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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

        if (reqUrl.status >= 400 || !reqUrl.data.ok) {
          throw new MuseumApiError(
            reqUrl.data.code ?? "UPLOAD_URL_FAILED",
            reqUrl.data.message ?? "Could not start media upload.",
            reqUrl.status,
          );
        }

        if (reqUrl.data.alreadyUploaded && reqUrl.data.uploadId) {
          resumedParts += 1;
          onPartBytes(chunkBlob.size);
          report(true);
          return reqUrl.data.uploadId;
        }

        if (!reqUrl.data.uploadId || !reqUrl.data.uploadUrl || !reqUrl.data.uploadToken) {
          throw new MuseumApiError(
            reqUrl.data.code ?? "UPLOAD_URL_FAILED",
            reqUrl.data.message ?? "Could not start media upload.",
            reqUrl.status,
          );
        }

        reservedUploadId = reqUrl.data.uploadId;
        activeReservations.add(reservedUploadId);

        const putRes = await putBinaryWithRealProgress<{
          ok: boolean;
          code?: string;
          message?: string;
        }>(reqUrl.data.uploadUrl, {
          mimeType: part.mimeType,
          uploadToken: reqUrl.data.uploadToken,
          blob: chunkBlob,
          signal,
          onBytesSent: (loaded) => {
            onPartBytes(loaded);
          },
        });
        activeReservations.delete(reservedUploadId);
        reservedUploadId = null;

        if (putRes.status >= 400 || !putRes.data.ok) {
          throw new MuseumApiError(
            putRes.data.code ?? "MEDIA_UPLOAD_FAILED",
            putRes.data.message ?? "Could not upload media file.",
            putRes.status,
          );
        }

        onPartBytes(chunkBlob.size);
        report(true);
        return reqUrl.data.uploadId;
      } catch (err) {
        if (reservedUploadId) {
          activeReservations.delete(reservedUploadId);
          if (signal?.aborted || !isTransientUploadError(err) || attempt >= maxPartRetries) {
            await cancelRemoteUploadReservation(cleanBase, museumId, reservedUploadId);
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

  const runSingleFileTask = async (task: UploadTask): Promise<void> => {
    if (signal?.aborted) {
      throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
    }

    const parts: PartWorkItem[] = [];
    let allPartsAlreadyReady = true;
    for (const item of task.variants) {
      const mimeType =
        (item.blob.type || "").split(";")[0]?.trim() ||
        (item.variant === "video"
          ? "video/mp4"
          : item.variant === "audio"
            ? (task.draftSong?.mimeType ?? "audio/mpeg")
            : item.variant === "audio_cover"
              ? "image/jpeg"
              : "application/octet-stream");
      const useChunked =
        (item.variant === "video" || item.variant === "audio") &&
        item.blob.size > VIDEO_CHUNK_BYTES;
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
      completedMediaIds.add(task.mediaId);
      completedBytes += task.totalBytes;
      bytesFinishedTasks += 1;
      for (let i = 0; i < parts.length; i += 1) {
        resumedParts += 1;
        report(true);
      }
      if (bytesFinishedTasks >= uploadTasks.length && failedFiles.length === 0) {
        currentPhase = "processing";
      }
      emitBatchProgress(true);
      report(true);
      return;
    }

    const partBytesSent = new Array<number>(parts.length).fill(0);
    const updateTaskBytes = (partIdx: number, sent: number) => {
      const prev = partBytesSent[partIdx] ?? 0;
      const next = Math.max(prev, Math.min(parts[partIdx]!.partSize, sent));
      partBytesSent[partIdx] = next;
      const totalForTask = Math.min(
        task.totalBytes,
        partBytesSent.reduce((sum, n) => sum + n, 0),
      );
      taskBytesSent.set(task.mediaId, totalForTask);
      emitBatchProgress(false);
      report(false);
    };

    let countedBytesFinished = false;
    try {
      const uploadedIds: string[] = new Array<string>(parts.length);
      for (let idx = 0; idx < parts.length; idx += 1) {
        if (signal?.aborted) {
          throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
        }
        const part = parts[idx]!;
        uploadedIds[idx] = await uploadSinglePart(task.mediaId, part, (sent) =>
          updateTaskBytes(idx, sent),
        );
      }

      // All wire bytes for this file have been sent!
      taskBytesSent.set(task.mediaId, task.totalBytes);
      bytesFinishedTasks += 1;
      countedBytesFinished = true;
      if (bytesFinishedTasks >= uploadTasks.length && failedFiles.length === 0) {
        currentPhase = "processing";
        emitBatchProgress(true, "processing");
      } else {
        emitBatchProgress(false);
      }

      if (uploadedIds.length > 0) {
        const finRes = await apiJson<{
          ok: boolean;
          code?: string;
          message?: string;
        }>(
          `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/media/${encodeURIComponent(task.mediaId)}/finalize`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uploadIds: uploadedIds }),
            signal,
          },
        );
        if (finRes.status >= 400 || !finRes.data.ok) {
          throw new MuseumApiError(
            finRes.data.code ?? "MEDIA_FINALIZE_FAILED",
            finRes.data.message ?? "Could not verify uploaded media.",
            finRes.status,
          );
        }
      }

      if (task.kind === "music_song" && task.draftSong) {
        const songRes = await apiJson<{
          ok?: boolean;
          song?: { id: string };
          code?: string;
          message?: string;
        }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/music/songs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mediaId: task.draftSong.mediaId,
            title: task.draftSong.title,
            artist: task.draftSong.artist,
            durationSec: task.draftSong.durationSec,
            sha256: task.draftSong.sha256,
            hasCover: Boolean(task.hasCoverBlob),
          }),
          signal,
        });
        if (songRes.status === 201 && songRes.data.ok && songRes.data.song) {
          createdSongIdByDraftId.set(task.draftSong.id, songRes.data.song.id);
        } else if (songRes.data.code !== "DUPLICATE_SONG") {
          throw new MuseumApiError(
            songRes.data.code ?? "SONG_CREATE_FAILED",
            songRes.data.message ?? "Could not save song.",
            songRes.status,
          );
        }
      }

      taskBytesSent.delete(task.mediaId);
      completedMediaIds.add(task.mediaId);
      completedBytes += task.totalBytes;
      emitBatchProgress(true);
      report(true);
    } catch (err) {
      if (signal?.aborted || (err instanceof MuseumApiError && err.code === "CANCELLED")) {
        throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
      }
      // Record this file's failure without stopping any other file or lowering monotonic totals!
      taskBytesSent.delete(task.mediaId);
      if (!countedBytesFinished) {
        bytesFinishedTasks = Math.min(uploadTasks.length, bytesFinishedTasks + 1);
      }
      failedFiles.push({
        mediaId: task.mediaId,
        fileName: task.fileName,
        errorCode: err instanceof MuseumApiError ? err.code : "MEDIA_UPLOAD_FAILED",
      });
      emitBatchProgress(true);
    }
  };

  try {
    let nextTaskIdx = 0;
    let cancelledErr: MuseumApiError | null = null;
    const workerCount = Math.min(fileConcurrency, Math.max(1, uploadTasks.length));
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextTaskIdx < uploadTasks.length && !cancelledErr) {
          if (signal?.aborted) {
            cancelledErr = new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
            return;
          }
          const idx = nextTaskIdx;
          nextTaskIdx += 1;
          const task = uploadTasks[idx]!;
          try {
            await runSingleFileTask(task);
          } catch (err) {
            if (signal?.aborted || (err instanceof MuseumApiError && err.code === "CANCELLED")) {
              cancelledErr = new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
              return;
            }
            failedFiles.push({
              mediaId: task.mediaId,
              fileName: task.fileName,
              errorCode: err instanceof MuseumApiError ? err.code : "MEDIA_UPLOAD_FAILED",
            });
            emitBatchProgress(true);
          }
        }
      }),
    );

    if (cancelledErr || signal?.aborted) {
      await cancelActiveReservations();
      throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
    }
  } catch (err) {
    if (signal?.aborted || (err instanceof MuseumApiError && err.code === "CANCELLED")) {
      await cancelActiveReservations();
      throw new MuseumApiError("CANCELLED", "Upload cancelled.", 0);
    }
    throw err;
  }

  // Never save/publish a museum with missing files!
  if (failedFiles.length > 0) {
    currentPhase = "partial_failure";
    const finalPartial = buildProgressSnapshot("partial_failure");
    onBatchProgress?.(finalPartial);
    throw new UploadPartialFailureError(finalPartial, {
      museumId,
      totalFiles: sessionTotalFiles,
      totalBytes: sessionTotalBytes,
      completedMediaIds: new Set(completedMediaIds),
      completedBytes,
      highWaterBytesSent: finalPartial.bytesSent,
      highWaterPercent: finalPartial.percent,
      retryOnlyMediaIds: new Set(failedFiles.map((f) => f.mediaId)),
    });
  }

  // All file bytes sent & finalized -> show "Processing your files…" while committing museum document
  if (sessionTotalFiles > 0) {
    currentPhase = "processing";
    emitBatchProgress(true, "processing");
  }

  // Step 5: Atomically commit the full museum document via PUT /api/museums/:id
  const finalMuseumDoc: Museum = { ...museumDoc, id: museumId };
  const commitRes = await apiJson<{
    ok: boolean;
    updatedAt?: string;
    code?: string;
    message?: string;
  }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(finalMuseumDoc),
    signal,
  });
  if (commitRes.status >= 400 || !commitRes.data.ok) {
    throw new MuseumApiError(
      commitRes.data.code ?? "SAVE_FAILED",
      commitRes.data.message ?? "Could not commit museum document.",
      commitRes.status,
    );
  }

  // Step 5b: Preserve exact draft song playlist order and music settings on first save
  if (orderedDraftSongs.length > 0 || draft.musicSettings) {
    const serverIdByDraftId = new Map(createdSongIdByDraftId);
    if (orderedDraftSongs.length > 0 && serverIdByDraftId.size < orderedDraftSongs.length) {
      try {
        const musicRes = await apiJson<{
          ok?: boolean;
          songs?: Array<{ id: string; sha256: string }>;
        }>(`${cleanBase}/api/museums/${encodeURIComponent(museumId)}/music`, {
          method: "GET",
          signal,
        });
        if (musicRes.status === 200 && musicRes.data.ok && Array.isArray(musicRes.data.songs)) {
          for (const ds of orderedDraftSongs) {
            if (!serverIdByDraftId.has(ds.id)) {
              const matched = musicRes.data.songs.find(
                (ss) => ss.sha256.toLowerCase() === ds.sha256.toLowerCase(),
              );
              if (matched) serverIdByDraftId.set(ds.id, matched.id);
            }
          }
        }
      } catch {
        // Non-fatal: order still preserved for newly created songs
      }
    }

    if (orderedDraftSongs.length > 1) {
      const orderedServerIds = orderedDraftSongs
        .map((ds) => serverIdByDraftId.get(ds.id))
        .filter((id): id is string => Boolean(id));
      if (orderedServerIds.length === orderedDraftSongs.length) {
        await apiJson(
          `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/music/reorder`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ songIds: orderedServerIds }),
            signal,
          },
        ).catch(() => {});
      }
    }

    if (draft.musicSettings) {
      const defaults = createDefaultMusicSettings();
      const mappedFirstSongId = draft.musicSettings.firstSongId
        ? (serverIdByDraftId.get(draft.musicSettings.firstSongId) ?? null)
        : null;
      const differsFromDefault =
        draft.musicSettings.startOnEnter !== defaults.startOnEnter ||
        draft.musicSettings.allowVisitorControl !== defaults.allowVisitorControl ||
        draft.musicSettings.defaultVisitorVolume !== defaults.defaultVisitorVolume ||
        mappedFirstSongId !== null;
      if (differsFromDefault) {
        await apiJson(
          `${cleanBase}/api/museums/${encodeURIComponent(museumId)}/music/settings`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              startOnEnter: draft.musicSettings.startOnEnter,
              allowVisitorControl: draft.musicSettings.allowVisitorControl,
              defaultVisitorVolume: draft.musicSettings.defaultVisitorVolume,
              firstSongId: mappedFirstSongId,
            }),
            signal,
          },
        ).catch(() => {});
      }
    }
  }
  if (sessionTotalFiles > 0) {
    currentPhase = "done";
    highWaterBytesSent = sessionTotalBytes;
    highWaterPercent = 100;
    emitBatchProgress(true, "done");
  }
  report(true);

  const nowIso = commitRes.data.updatedAt ?? new Date().toISOString();
  const record: RemotePublishRecord = {
    museumId,
    title: draft.title.trim() || museumTitle,
    publishedAt: nowIso,
    updatedAt: nowIso,
  };
  try {
    await storage.saveDraft(REMOTE_PUBLISH_STATE_ID, record);
  } catch {
    // Non-fatal
  }
  return record;
}

// ── Public Share-Link Visitor Opening (No Passcodes) ───────────────────────

export async function openShareLink(
  apiBaseUrl: string,
  shareToken: string,
  signal?: AbortSignal,
): Promise<ShareOpenResult> {
  const cleanBase = apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await apiJson<{
      ok: boolean;
      museum?: unknown;
      mediaUrls?: SignedMediaMap;
      expiresAt?: string | null;
      music?: unknown;
      code?: string;
      retryAfterSec?: number;
    }>(
      `${cleanBase}/api/share/open`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareToken }),
        signal,
      },
      { withCsrf: false, handleSessionExpired: false },
    );

    if (res.status === 200 && res.data.ok && res.data.museum) {
      const parsed = MuseumSchema.safeParse(res.data.museum);
      if (!parsed.success) return { ok: false, code: "SHARE_INVALID" };
      const parsedMusic = res.data.music
        ? MuseumMusicLibrarySchema.safeParse(res.data.music)
        : null;
      return {
        ok: true,
        museum: parsed.data,
        mediaUrls: res.data.mediaUrls ?? {},
        expiresAt: res.data.expiresAt ?? null,
        ...(parsedMusic?.success ? { music: parsedMusic.data } : {}),
      };
    }

    if (res.status === 429) {
      return { ok: false, code: "RATE_LIMITED", retryAfterSec: res.data.retryAfterSec };
    }
    const code = res.data.code;
    if (code === "SHARE_EXPIRED" || code === "SHARE_REVOKED") {
      return { ok: false, code };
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
 * Remote server-checked `ArtworkMediaResolver`.
 * Sends `credentials: "include"` AND `X-Media-Token` so both session-backed users (owner/viewer)
 * and anonymous share-link visitors authorize cleanly through `/api/media/object/...`.
 */
export function createRemoteMuseumMediaResolver(params: {
  initialMediaUrls: SignedMediaMap;
  voiceMediaByNoteId?: Readonly<Record<string, string>>;
  refreshMediaUrls?: () => Promise<SignedMediaMap | null>;
  maxVolatileCacheBytes?: number;
}): ArtworkMediaResolver {
  let activeMap: SignedMediaMap = params.initialMediaUrls;
  let refreshInFlight: Promise<SignedMediaMap | null> | null = null;
  const maxCacheBytes = params.maxVolatileCacheBytes ?? 32 * 1024 * 1024;
  const blobLru = new Map<string, { blob: Blob; bytes: number }>();
  let cachedBytes = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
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
    blobLru.delete(cacheKey);
    blobLru.set(cacheKey, hit);
    cacheHits += 1;
    return hit.blob;
  }

  function putCachedBlob(cacheKey: string, blob: Blob): void {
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
          credentials: "include",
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
      if (variant === "wall") {
        return Boolean(
          activeMap[artwork.media.mediaId]?.wall || activeMap[artwork.media.mediaId]?.large,
        );
      }
      return Boolean(activeMap[artwork.media.mediaId]?.[variant]);
    },
    async fetchImageBlob(artwork, variant, signal) {
      if (variant === "wall" && !activeMap[artwork.media.mediaId]?.wall) {
        // Legacy museums without a stored 1024px `wall` file fall back to sharp `large`
        // (decoded at <= 1024px in ArtworkLayer) — NEVER silently downgrading to `thumb`.
        return fetchSignedBlob(artwork.media.mediaId, "large", signal);
      }
      return fetchSignedBlob(artwork.media.mediaId, variant, signal);
    },
    async loadImageCanvas(artwork, tier, signal) {
      const primary: MediaBlobVariantKey =
        tier === "full1k"
          ? "large"
          : tier === "wall"
            ? activeMap[artwork.media.mediaId]?.wall
              ? "wall"
              : "large"
            : tier === "poster"
              ? "poster"
              : "thumb";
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

// ── Authenticated Realtime & LiveKit Voice Ticket Fetchers ─────────────────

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
  identity: string;
  expiresAt: string;
}

export type VoiceTicketResult =
  | VoiceTicketResponse
  | { ok: false; code: string; status: number };

export async function requestUserRealtimeTicket(
  apiBaseUrl: string,
  museumId: string,
  prefs?: { characterBase?: "female" | "male"; displayName?: string },
  signal?: AbortSignal,
): Promise<RealtimeTicketResult> {
  try {
    const res = await apiJson<Partial<RealtimeTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/realtime/ticket`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs ?? {}),
        signal,
      },
      { handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok && res.data.ticket && res.data.museumId && res.data.role) {
      return res.data as RealtimeTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "TICKET_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestShareRealtimeTicket(
  apiBaseUrl: string,
  shareToken: string,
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
          ...(prefs?.characterBase ? { characterBase: prefs.characterBase } : {}),
          ...(prefs?.displayName ? { displayName: prefs.displayName } : {}),
        }),
        signal,
      },
      { withCsrf: false, handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok && res.data.ticket && res.data.museumId && res.data.role) {
      return res.data as RealtimeTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "TICKET_FAILED", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestUserVoiceTicket(
  apiBaseUrl: string,
  museumId: string,
  displayName?: string,
  signal?: AbortSignal,
): Promise<VoiceTicketResult> {
  try {
    const res = await apiJson<Partial<VoiceTicketResponse> & { ok?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/voice/ticket`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(displayName ? { displayName } : {}),
        signal,
      },
      { handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok && res.data.token && res.data.livekitUrl) {
      return res.data as VoiceTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "VOICE_UNAVAILABLE", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

export async function requestShareVoiceTicket(
  apiBaseUrl: string,
  shareToken: string,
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
          ...(displayName ? { displayName } : {}),
        }),
        signal,
      },
      { withCsrf: false, handleSessionExpired: false },
    );
    if (res.status === 200 && res.data.ok && res.data.token && res.data.livekitUrl) {
      return res.data as VoiceTicketResponse;
    }
    return { ok: false, code: res.data.code ?? "VOICE_UNAVAILABLE", status: res.status };
  } catch {
    return { ok: false, code: "OFFLINE", status: 0 };
  }
}

// ── Persistent Guestbook API Client Helpers ────────────────────────────────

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

export async function submitShareGuestbookEntry(
  apiBaseUrl: string,
  shareToken: string,
  slotId: string,
  text: string,
  options: { color?: string } = {},
): Promise<GuestbookSubmitResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      entry?: GuestbookEntry;
      revision?: number;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/share/guestbook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shareToken,
          slotId,
          text,
          ...(options.color ? { color: options.color } : {}),
        }),
      },
      { withCsrf: false, handleSessionExpired: false },
    );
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

export async function fetchShareGuestbookEntries(
  apiBaseUrl: string,
  shareToken: string,
): Promise<GuestbookListResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      revision?: number;
      allowGuestbook?: boolean;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/share/guestbook/list`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareToken }),
      },
      { withCsrf: false, handleSessionExpired: false },
    );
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

export async function submitUserGuestbookEntry(
  apiBaseUrl: string,
  museumId: string,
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
      headers: { "Content-Type": "application/json" },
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

export async function fetchUserGuestbookEntries(
  apiBaseUrl: string,
  museumId: string,
): Promise<GuestbookListResult> {
  try {
    const res = await apiJson<{
      ok?: boolean;
      revision?: number;
      allowGuestbook?: boolean;
      guestbookEntries?: GuestbookEntry[];
      code?: string;
    }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/guestbook`,
      { method: "GET" },
      { handleSessionExpired: false },
    );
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
      { method: "DELETE" },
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
  allowGuestbook: boolean,
): Promise<{ ok: true; allowGuestbook: boolean } | { ok: false; code: string }> {
  try {
    const res = await apiJson<{ ok?: boolean; allowGuestbook?: boolean; code?: string }>(
      `${apiBaseUrl.replace(/\/+$/, "")}/api/museums/${encodeURIComponent(museumId)}/settings`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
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

// ── Text-Only AI Recommendations (Session Authenticated) ───────────────────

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
    const csrf = useAuthStore.getState().csrfToken;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Requested-With": "our-museum",
    };
    if (csrf) headers["X-CSRF-Token"] = csrf;

    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/api/ai/recommend`, {
      method: "POST",
      credentials: "include",
      headers,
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
