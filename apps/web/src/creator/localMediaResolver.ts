import type { MuseumArtwork } from "@our-museum/shared";
import type { CreatorStorageAdapter } from "./storageAdapter.js";

/**
 * Runtime media resolver bridging local IndexedDB Blobs (Phase 4) — and future signed URLs (Phase 5) —
 * directly into Phase 3's ArtworkLayer progressive texture streamer, VideoPlaybackManager, and LookCloserModal.
 */
export interface ArtworkMediaResolver {
  loadImageCanvas: (
    artwork: MuseumArtwork,
    tier: "thumb" | "full1k" | "poster",
    signal?: AbortSignal,
  ) => Promise<HTMLCanvasElement | null>;
  loadPreviewUrl: (
    artwork: MuseumArtwork,
    signal?: AbortSignal,
  ) => Promise<string | null>;
  loadVideoUrl: (
    artwork: MuseumArtwork,
    signal?: AbortSignal,
  ) => Promise<string | null>;
  loadVoiceNoteUrl?: (artwork: MuseumArtwork) => Promise<string | null>;
  /** Optional non-sensitive diagnostic code for the most recent video fetch failure (never contains tokens or filenames). */
  getLastVideoErrorCode?: () => string | null;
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
 * Creates a Phase 4 local-storage ArtworkMediaResolver backed by IndexedDB / MemoryCreatorStorage.
 * Every Blob URL returned by `loadVideoUrl`, `loadPreviewUrl`, or `loadVoiceNoteUrl` is owned
 * by the caller and revoked when disposed/closed.
 */
export function createLocalDraftMediaResolver(
  storage: CreatorStorageAdapter,
  voiceMediaByNoteId?: Readonly<Record<string, string>>,
): ArtworkMediaResolver {
  return {
    async loadImageCanvas(artwork, tier, signal) {
      const variant = tier === "full1k" ? "large" : tier === "poster" ? "poster" : "thumb";
      let blob = await storage.getMediaBlob(artwork.media.mediaId, variant);
      if (!blob && variant === "large") {
        blob = await storage.getMediaBlob(artwork.media.mediaId, "thumb");
      }
      if (!blob && variant === "poster") {
        blob = await storage.getMediaBlob(artwork.media.mediaId, "thumb");
      }
      if (!blob || signal?.aborted) return null;
      return blobToCanvas(blob, signal);
    },

    async loadPreviewUrl(artwork, signal) {
      const variant = artwork.media.kind === "video" ? "poster" : "large";
      let blob = await storage.getMediaBlob(artwork.media.mediaId, variant);
      if (!blob) {
        blob = await storage.getMediaBlob(artwork.media.mediaId, "thumb");
      }
      if (!blob || signal?.aborted) return null;
      return URL.createObjectURL(blob);
    },

    async loadVideoUrl(artwork, signal) {
      const blob = await storage.getMediaBlob(artwork.media.mediaId, "video");
      if (!blob || signal?.aborted) return null;
      return URL.createObjectURL(blob);
    },

    async loadVoiceNoteUrl(artwork) {
      if (!artwork.audioNoteId || !voiceMediaByNoteId) return null;
      const voiceMediaId = voiceMediaByNoteId[artwork.audioNoteId];
      if (!voiceMediaId) return null;
      const blob = await storage.getMediaBlob(voiceMediaId, "voice");
      if (!blob) return null;
      return URL.createObjectURL(blob);
    },
  };
}
