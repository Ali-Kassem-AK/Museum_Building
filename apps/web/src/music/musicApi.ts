import {
  MAX_SONGS_PER_MUSEUM,
  MUSIC_UPLOAD_CONCURRENCY,
  VIDEO_CHUNK_BYTES,
  type MuseumMusicLibrary,
  type MuseumMusicSettings,
  type MuseumMusicSettingsPatch,
  type MuseumSong,
} from "@our-museum/shared";
import { useAuthStore } from "../auth/authStore.js";
import { extractSongMetadata, type ExtractedSongMetadata } from "./audioMetadata.js";

/**
 * Museum Music HTTP API client + 3-concurrent batch uploader.
 * Reuses existing `/api/museums/:id/media/upload-url`, `/api/media/upload/:uploadId`,
 * and `/api/museums/:id/media/:mediaId/finalize` endpoints (10 MiB multipart parts when > 10 MiB).
 */

export type MusicUploadFailureReason =
  | "TOO_LARGE"
  | "LIMIT_REACHED"
  | "UNSUPPORTED"
  | "STORAGE_FULL"
  | "GENERIC";

export interface MusicUploadFailedItem {
  file: File;
  fileName: string;
  reason: MusicUploadFailureReason;
}

export interface MusicUploadBatchProgress {
  phase: "uploading" | "done" | "partial_failure";
  uploadedCount: number;
  totalCount: number;
  bytesSent: number;
  totalBytes: number;
  percent: number;
  duplicateCount: number;
  failedItems: MusicUploadFailedItem[];
}

function cleanBase(apiBaseUrl: string): string {
  return apiBaseUrl.replace(/\/+$/, "");
}

function authHeaders(withCsrf: boolean, extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Requested-With": "our-museum",
    ...extra,
  };
  if (withCsrf) {
    const csrf = useAuthStore.getState().csrfToken;
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  return headers;
}

async function musicApiJson<T>(
  url: string,
  init: RequestInit,
  options: { withCsrf?: boolean } = {},
): Promise<{ status: number; data: T }> {
  const method = (init.method ?? "GET").toUpperCase();
  const isMutation = method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
  const withCsrf = options.withCsrf ?? isMutation;
  const headers = new Headers(init.headers);
  const extra = authHeaders(withCsrf);
  for (const [k, v] of Object.entries(extra)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });
  let data: unknown = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { status: res.status, data: data as T };
}

function putBlobWithProgress(
  url: string,
  uploadToken: string,
  blob: Blob,
  contentType: string,
  onProgress?: (loaded: number) => void,
  signal?: AbortSignal,
): Promise<{ status: number; data: { ok?: boolean; code?: string } }> {
  if (typeof XMLHttpRequest === "undefined") {
    return fetch(url, {
      method: "PUT",
      credentials: "include",
      headers: {
        "Content-Type": contentType,
        "X-Upload-Token": uploadToken,
      },
      body: blob,
      signal,
    }).then(async (res) => {
      onProgress?.(blob.size);
      let data: { ok?: boolean; code?: string } = {};
      try {
        data = (await res.json()) as { ok?: boolean; code?: string };
      } catch {
        // Ignore
      }
      return { status: res.status, data };
    });
  }

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.setRequestHeader("X-Upload-Token", uploadToken);

    const onAbort = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore
      }
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress?.(Math.min(blob.size, ev.loaded));
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      onProgress?.(blob.size);
      let data: { ok?: boolean; code?: string } = {};
      try {
        data = JSON.parse(xhr.responseText || "{}") as { ok?: boolean; code?: string };
      } catch {
        // Ignore
      }
      resolve({ status: xhr.status, data });
    };

    xhr.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new Error("NETWORK_ERROR"));
    };

    xhr.onabort = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };

    xhr.send(blob);
  });
}

function makeMusicMediaId(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `mus_aud_${Date.now().toString(36)}_${hex}`;
}

export async function fetchUserMuseumMusic(
  apiBaseUrl: string,
  museumId: string,
  signal?: AbortSignal,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(`${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music`, {
      method: "GET",
      signal,
    });
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.songs) && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function fetchShareMuseumMusic(
  apiBaseUrl: string,
  shareToken: string,
  signal?: AbortSignal,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(
      `${cleanBase(apiBaseUrl)}/api/share/music`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareToken }),
        signal,
      },
      { withCsrf: false },
    );
    if (res.status === 200 && res.data.ok && Array.isArray(res.data.songs) && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function renewShareMediaCookieApi(
  apiBaseUrl: string,
  shareToken: string,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    const res = await musicApiJson<{ ok?: boolean }>(
      `${cleanBase(apiBaseUrl)}/api/share/media-cookie/renew`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareToken }),
        signal,
      },
      { withCsrf: false },
    );
    return res.status === 200 && Boolean(res.data.ok);
  } catch {
    return false;
  }
}

/**
 * Uploads one validated song (audio in 10 MiB multipart parts if > 10 MiB, plus optional 256×256 JPEG cover),
 * finalizes its media variants, and registers the song row in `museum_songs`.
 */
export async function uploadSingleSongToMuseum(params: {
  apiBaseUrl: string;
  museumId: string;
  audioBlob: Blob;
  metadata: ExtractedSongMetadata;
  mediaId?: string;
  onBytesSent?: (loadedBytes: number) => void;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; song: MuseumSong; library: MuseumMusicLibrary }
  | { ok: false; reason: MusicUploadFailureReason | "DUPLICATE" | "CANCELLED" }
> {
  const { apiBaseUrl, museumId, audioBlob, metadata, onBytesSent, signal } = params;
  const base = cleanBase(apiBaseUrl);
  const mediaId = params.mediaId ?? makeMusicMediaId();

  try {
    const uploadIds: string[] = [];
    const totalAudioBytes = audioBlob.size;
    const totalChunks = Math.max(1, Math.ceil(totalAudioBytes / VIDEO_CHUNK_BYTES));
    const coverBytes = metadata.coverBlob ? metadata.coverBlob.size : 0;
    let completedBytes = 0;

    // 1. Upload audio parts sequentially per file (so 3 concurrent files stay <= 30 MiB peak RAM)
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      if (signal?.aborted) return { ok: false, reason: "CANCELLED" };
      const start = chunkIndex * VIDEO_CHUNK_BYTES;
      const end = Math.min(totalAudioBytes, start + VIDEO_CHUNK_BYTES);
      const partBlob = totalChunks > 1 ? audioBlob.slice(start, end, metadata.mimeType) : audioBlob;

      const reqUrlRes = await musicApiJson<{
        ok?: boolean;
        alreadyUploaded?: boolean;
        uploadId?: string;
        uploadUrl?: string;
        uploadToken?: string;
        code?: string;
      }>(`${base}/api/museums/${encodeURIComponent(museumId)}/media/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId,
          variant: "audio",
          mimeType: metadata.mimeType,
          sizeBytes: partBlob.size,
          ...(totalChunks > 1
            ? { chunkIndex, totalChunks, totalSizeBytes: totalAudioBytes }
            : {}),
          ...(totalChunks === 1 ? { sha256: metadata.sha256 } : {}),
        }),
        signal,
      });

      if (!reqUrlRes.data.ok) {
        if (reqUrlRes.data.code === "PROJECT_STORAGE_EXHAUSTED") {
          return { ok: false, reason: "STORAGE_FULL" };
        }
        if (reqUrlRes.data.code === "FILE_TOO_LARGE" || reqUrlRes.status === 413) {
          return { ok: false, reason: "TOO_LARGE" };
        }
        return { ok: false, reason: "GENERIC" };
      }

      if (reqUrlRes.data.uploadId) {
        uploadIds.push(reqUrlRes.data.uploadId);
      }

      if (!reqUrlRes.data.alreadyUploaded) {
        if (!reqUrlRes.data.uploadUrl || !reqUrlRes.data.uploadToken) {
          return { ok: false, reason: "GENERIC" };
        }
        const putRes = await putBlobWithProgress(
          reqUrlRes.data.uploadUrl,
          reqUrlRes.data.uploadToken,
          partBlob,
          metadata.mimeType,
          (loaded) => onBytesSent?.(completedBytes + loaded),
          signal,
        );
        if (putRes.status !== 200 || !putRes.data.ok) {
          if (putRes.data.code === "FILE_TOO_LARGE" || putRes.status === 413) {
            return { ok: false, reason: "TOO_LARGE" };
          }
          if (
            putRes.data.code === "UNSUPPORTED_MEDIA_TYPE" ||
            putRes.data.code === "VARIANT_TYPE_MISMATCH"
          ) {
            return { ok: false, reason: "UNSUPPORTED" };
          }
          return { ok: false, reason: "GENERIC" };
        }
      }
      completedBytes += partBlob.size;
      onBytesSent?.(completedBytes);
    }

    // 2. Upload optional 256×256 JPEG cover art
    let uploadedCover = false;
    if (metadata.coverBlob && coverBytes > 0) {
      if (signal?.aborted) return { ok: false, reason: "CANCELLED" };
      const coverUrlRes = await musicApiJson<{
        ok?: boolean;
        alreadyUploaded?: boolean;
        uploadId?: string;
        uploadUrl?: string;
        uploadToken?: string;
      }>(`${base}/api/museums/${encodeURIComponent(museumId)}/media/upload-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId,
          variant: "audio_cover",
          mimeType: "image/jpeg",
          sizeBytes: coverBytes,
        }),
        signal,
      });
      if (coverUrlRes.data.ok && coverUrlRes.data.uploadId) {
        if (coverUrlRes.data.alreadyUploaded) {
          uploadIds.push(coverUrlRes.data.uploadId);
          uploadedCover = true;
        } else if (coverUrlRes.data.uploadUrl && coverUrlRes.data.uploadToken) {
          const coverPut = await putBlobWithProgress(
            coverUrlRes.data.uploadUrl,
            coverUrlRes.data.uploadToken,
            metadata.coverBlob,
            "image/jpeg",
            (loaded) => onBytesSent?.(completedBytes + loaded),
            signal,
          );
          if (coverPut.status === 200 && coverPut.data.ok) {
            uploadIds.push(coverUrlRes.data.uploadId);
            uploadedCover = true;
          }
        }
      }
      completedBytes += coverBytes;
      onBytesSent?.(completedBytes);
    }

    // 3. Finalize media variants
    if (signal?.aborted) return { ok: false, reason: "CANCELLED" };
    const finRes = await musicApiJson<{ ok?: boolean; code?: string }>(
      `${base}/api/museums/${encodeURIComponent(museumId)}/media/${encodeURIComponent(mediaId)}/finalize`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadIds }),
        signal,
      },
    );
    if (finRes.status !== 200 || !finRes.data.ok) {
      return { ok: false, reason: "GENERIC" };
    }

    // 4. Register song row in D1
    if (signal?.aborted) return { ok: false, reason: "CANCELLED" };
    const createRes = await musicApiJson<{
      ok?: boolean;
      code?: string;
      song?: MuseumSong;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(`${base}/api/museums/${encodeURIComponent(museumId)}/music/songs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId,
        title: metadata.title,
        artist: metadata.artist,
        durationSec: metadata.durationSec,
        sha256: metadata.sha256,
        hasCover: uploadedCover,
      }),
      signal,
    });

    if (createRes.status === 201 && createRes.data.ok && createRes.data.song && createRes.data.songs && createRes.data.settings) {
      return {
        ok: true,
        song: createRes.data.song,
        library: {
          songs: createRes.data.songs,
          settings: createRes.data.settings,
          revision: createRes.data.revision ?? 0,
        },
      };
    }
    if (createRes.data.code === "DUPLICATE_SONG") {
      return { ok: false, reason: "DUPLICATE" };
    }
    if (createRes.data.code === "SONG_LIMIT_REACHED") {
      return { ok: false, reason: "LIMIT_REACHED" };
    }
    if (createRes.data.code === "FILE_TOO_LARGE") {
      return { ok: false, reason: "TOO_LARGE" };
    }
    if (createRes.data.code === "UNSUPPORTED_MEDIA_TYPE") {
      return { ok: false, reason: "UNSUPPORTED" };
    }
    return { ok: false, reason: "GENERIC" };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, reason: "CANCELLED" };
    }
    return { ok: false, reason: "GENERIC" };
  }
}

/**
 * Runs a batch upload of selected audio files to an already-saved museum:
 * - At most 3 concurrent uploads (`MUSIC_UPLOAD_CONCURRENCY = 3`).
 * - Exact SHA-256 duplicates skipped cleanly.
 * - Single rolled-up batch progress panel (no per-file bars).
 * - Each finished song invokes `onSongUploaded` immediately.
 * - Failures never stop remaining files.
 */
export async function runServerMusicUploadBatch(params: {
  apiBaseUrl: string;
  museumId: string;
  files: readonly File[];
  existingSongs: readonly MuseumSong[];
  onProgress: (progress: MusicUploadBatchProgress) => void;
  onSongUploaded: (song: MuseumSong, library: MuseumMusicLibrary) => void;
  signal: AbortSignal;
}): Promise<MusicUploadBatchProgress> {
  const { apiBaseUrl, museumId, files, existingSongs, onProgress, onSongUploaded, signal } = params;

  const seenHashes = new Set(existingSongs.map((s) => s.sha256.toLowerCase()));
  let activeCount = existingSongs.length;
  let duplicateCount = 0;
  const failedItems: MusicUploadFailedItem[] = [];
  const candidates: Array<{ file: File; metadata: ExtractedSongMetadata }> = [];

  for (const file of files) {
    if (signal.aborted) break;
    const extracted = await extractSongMetadata(file);
    if (!extracted.ok) {
      failedItems.push({
        file,
        fileName: file.name,
        reason: extracted.error === "TOO_LARGE" ? "TOO_LARGE" : "UNSUPPORTED",
      });
      continue;
    }
    const hash = extracted.metadata.sha256.toLowerCase();
    if (seenHashes.has(hash)) {
      duplicateCount += 1;
      continue;
    }
    if (activeCount + candidates.length >= MAX_SONGS_PER_MUSEUM) {
      failedItems.push({
        file,
        fileName: file.name,
        reason: "LIMIT_REACHED",
      });
      continue;
    }
    seenHashes.add(hash);
    candidates.push({ file, metadata: extracted.metadata });
  }

  const totalCount = candidates.length;
  const totalBytes = candidates.reduce(
    (sum, c) => sum + c.file.size + (c.metadata.coverBlob?.size ?? 0),
    0,
  );
  const perFileLoaded = new Array<number>(candidates.length).fill(0);
  let uploadedCount = 0;

  const emitProgress = (phase: MusicUploadBatchProgress["phase"]): MusicUploadBatchProgress => {
    const bytesSent = perFileLoaded.reduce((a, b) => a + b, 0);
    const percent =
      totalBytes > 0
        ? Math.min(phase === "done" ? 100 : 99, Math.round((bytesSent / totalBytes) * 100))
        : 100;
    const snap: MusicUploadBatchProgress = {
      phase,
      uploadedCount,
      totalCount,
      bytesSent,
      totalBytes,
      percent,
      duplicateCount,
      failedItems: [...failedItems],
    };
    onProgress(snap);
    return snap;
  };

  if (totalCount === 0) {
    return emitProgress(failedItems.length > 0 ? "partial_failure" : "done");
  }

  emitProgress("uploading");

  let nextIdx = 0;
  const worker = async () => {
    while (!signal.aborted) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= candidates.length) break;
      const item = candidates[idx]!;
      const res = await uploadSingleSongToMuseum({
        apiBaseUrl,
        museumId,
        audioBlob: item.file,
        metadata: item.metadata,
        onBytesSent: (loaded) => {
          perFileLoaded[idx] = loaded;
          emitProgress("uploading");
        },
        signal,
      });
      if (signal.aborted) break;
      if (res.ok) {
        uploadedCount += 1;
        activeCount += 1;
        perFileLoaded[idx] = item.file.size + (item.metadata.coverBlob?.size ?? 0);
        onSongUploaded(res.song, res.library);
        emitProgress("uploading");
      } else if (res.reason === "DUPLICATE") {
        duplicateCount += 1;
        emitProgress("uploading");
      } else if (res.reason !== "CANCELLED") {
        failedItems.push({
          file: item.file,
          fileName: item.file.name,
          reason: res.reason,
        });
        emitProgress("uploading");
      }
    }
  };

  const workerCount = Math.min(MUSIC_UPLOAD_CONCURRENCY, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const finalPhase: MusicUploadBatchProgress["phase"] =
    failedItems.length > 0 ? "partial_failure" : "done";
  return emitProgress(finalPhase);
}

export async function renameMuseumSongApi(
  apiBaseUrl: string,
  museumId: string,
  songId: string,
  title: string,
  artist: string,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(
      `${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/songs/${encodeURIComponent(songId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, artist }),
      },
    );
    if (res.status === 200 && res.data.ok && res.data.songs && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function reorderMuseumSongsApi(
  apiBaseUrl: string,
  museumId: string,
  songIds: readonly string[],
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(`${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/reorder`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ songIds: [...songIds] }),
    });
    if (res.status === 200 && res.data.ok && res.data.songs && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function softDeleteMuseumSongApi(
  apiBaseUrl: string,
  museumId: string,
  songId: string,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(
      `${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/songs/${encodeURIComponent(songId)}`,
      { method: "DELETE" },
    );
    if (res.status === 200 && res.data.ok && res.data.songs && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function restoreMuseumSongApi(
  apiBaseUrl: string,
  museumId: string,
  songId: string,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(
      `${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/songs/${encodeURIComponent(songId)}/restore`,
      { method: "POST" },
    );
    if (res.status === 200 && res.data.ok && res.data.songs && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function purgeMuseumSongApi(
  apiBaseUrl: string,
  museumId: string,
  songId: string,
): Promise<boolean> {
  try {
    const res = await musicApiJson<{ ok?: boolean }>(
      `${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/songs/${encodeURIComponent(songId)}/purge`,
      { method: "DELETE" },
    );
    return res.status === 200 && Boolean(res.data.ok);
  } catch {
    return false;
  }
}

export async function updateMuseumMusicSettingsApi(
  apiBaseUrl: string,
  museumId: string,
  patch: MuseumMusicSettingsPatch,
): Promise<{ ok: true; library: MuseumMusicLibrary } | { ok: false; status: number }> {
  try {
    const res = await musicApiJson<{
      ok?: boolean;
      songs?: MuseumSong[];
      settings?: MuseumMusicSettings;
      revision?: number;
    }>(`${cleanBase(apiBaseUrl)}/api/museums/${encodeURIComponent(museumId)}/music/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.status === 200 && res.data.ok && res.data.songs && res.data.settings) {
      return {
        ok: true,
        library: {
          songs: res.data.songs,
          settings: res.data.settings,
          revision: res.data.revision ?? 0,
        },
      };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
