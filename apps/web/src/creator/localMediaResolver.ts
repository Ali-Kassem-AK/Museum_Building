import type { MuseumArtwork } from "@our-museum/shared";
import type { CreatorStorageAdapter, MediaBlobVariantKey } from "./storageAdapter.js";

/**
 * Runtime media resolver bridging local IndexedDB Blobs (Phase 4) and signed remote URLs (Phase 5+)
 * into ArtworkLayer's screen-space texture streamer, VideoPlaybackManager, and LookCloserModal.
 */
export interface ResolvedPreviewAsset {
  url: string;
  variant: "master" | "large" | "thumb" | "poster";
  width?: number;
  height?: number;
  mimeType?: string;
  sizeBytes?: number;
}

export interface ArtworkMediaResolver {
  loadImageCanvas: (
    artwork: MuseumArtwork,
    tier: "thumb" | "wall" | "full1k" | "poster",
    signal?: AbortSignal,
  ) => Promise<HTMLCanvasElement | null>;
  /**
   * Direct variant Blob fetch with ZERO silent downgrade to a lower tier on failure.
   * Allows the screen-space streamer and Look Closer to preserve the last valid visible
   * rendition on failure and retry cleanly instead of mistaking a 400px thumb for 2K.
   */
  fetchImageBlob?: (
    artwork: MuseumArtwork,
    variant: "thumb" | "wall" | "large" | "master" | "poster",
    signal?: AbortSignal,
  ) => Promise<Blob | null>;
  /** Honest synchronous check for whether a higher-resolution variant exists for this artwork. */
  hasVariant?: (
    artwork: MuseumArtwork,
    variant: "thumb" | "wall" | "large" | "master" | "poster",
  ) => boolean;
  loadPreviewUrl: (
    artwork: MuseumArtwork,
    signal?: AbortSignal,
  ) => Promise<string | null>;
  /**
   * Loads the highest available authorized master/large preview for Look Closer progressive upgrade.
   * Caller owns and must revoke the returned object URL.
   */
  loadMasterUrl?: (
    artwork: MuseumArtwork,
    signal?: AbortSignal,
  ) => Promise<ResolvedPreviewAsset | null>;
  loadVideoUrl: (
    artwork: MuseumArtwork,
    signal?: AbortSignal,
  ) => Promise<string | null>;
  loadVoiceNoteUrl?: (artwork: MuseumArtwork) => Promise<string | null>;
  /** Optional non-sensitive diagnostic code for the most recent video fetch failure (never contains tokens or filenames). */
  getLastVideoErrorCode?: () => string | null;
  /** Optional cleanup hook called when exiting a museum walkthrough to clear volatile in-memory caches. */
  clearVolatileCache?: () => void;
  /** Optional volatile in-memory cache hit/miss telemetry for development diagnostics & benchmarking. */
  getCacheStats?: () => { hits: number; misses: number; bytes: number };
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

function variantDimsFromArtwork(
  artwork: MuseumArtwork,
  variant: "thumb" | "large" | "master" | "poster",
): { width?: number; height?: number } {
  const entry = artwork.media.variants?.find((v) => v.key === variant);
  if (entry) return { width: entry.width, height: entry.height };
  if (variant === "master" && artwork.media.masterWidth && artwork.media.masterHeight) {
    return { width: artwork.media.masterWidth, height: artwork.media.masterHeight };
  }
  return {};
}

/**
 * Creates a local-storage ArtworkMediaResolver backed by IndexedDB / MemoryCreatorStorage.
 * Every Blob URL returned by `loadVideoUrl`, `loadPreviewUrl`, `loadMasterUrl`, or
 * `loadVoiceNoteUrl` is owned by the caller and revoked when disposed/closed.
 */
export function createLocalDraftMediaResolver(
  storage: CreatorStorageAdapter,
  voiceMediaByNoteId?: Readonly<Record<string, string>>,
): ArtworkMediaResolver {
  return {
    hasVariant(artwork, variant) {
      if (variant === "master") {
        return Boolean(
          artwork.media.variants?.some((v) => v.key === "master") ||
            (artwork.media.masterWidth && artwork.media.masterHeight),
        );
      }
      if (variant === "poster") return artwork.media.kind === "video";
      return artwork.media.kind === "image";
    },

    async fetchImageBlob(artwork, variant, signal) {
      if (signal?.aborted) return null;
      const key: MediaBlobVariantKey = variant;
      let blob = await storage.getMediaBlob(artwork.media.mediaId, key);
      // Graceful fallback for pre-existing drafts without a dedicated 1024px `wall` blob:
      // use the higher-resolution `large` blob (never downgrade to thumb!).
      if ((!blob || blob.size === 0) && variant === "wall") {
        blob = await storage.getMediaBlob(artwork.media.mediaId, "large");
      }
      if (!blob || blob.size === 0 || signal?.aborted) return null;
      return blob;
    },

    async loadImageCanvas(artwork, tier, signal) {
      const variant: MediaBlobVariantKey =
        tier === "full1k" ? "large" : tier === "wall" ? "wall" : tier === "poster" ? "poster" : "thumb";
      let blob = await storage.getMediaBlob(artwork.media.mediaId, variant);
      if (!blob && variant === "wall") {
        blob = await storage.getMediaBlob(artwork.media.mediaId, "large");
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

    async loadMasterUrl(artwork, signal) {
      if (signal?.aborted) return null;
      if (artwork.media.kind === "video") {
        const poster = await storage.getMediaBlob(artwork.media.mediaId, "poster");
        if (!poster || signal?.aborted) return null;
        return {
          url: URL.createObjectURL(poster),
          variant: "poster",
          ...variantDimsFromArtwork(artwork, "poster"),
          mimeType: poster.type || "image/jpeg",
          sizeBytes: poster.size,
        };
      }
      const order: Array<"master" | "large" | "thumb"> = ["master", "large", "thumb"];
      for (const variant of order) {
        const blob = await storage.getMediaBlob(artwork.media.mediaId, variant);
        if (signal?.aborted) return null;
        if (blob && blob.size > 0) {
          return {
            url: URL.createObjectURL(blob),
            variant,
            ...variantDimsFromArtwork(artwork, variant),
            mimeType: blob.type || undefined,
            sizeBytes: blob.size,
          };
        }
      }
      return null;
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

/**
 * Combines a local IndexedDB media resolver with a remote signed-URL fallback so editing an
 * existing cloud museum works seamlessly even when older artworks are not cached locally.
 */
export function createHybridMediaResolver(
  local: ArtworkMediaResolver,
  remote: ArtworkMediaResolver | null,
): ArtworkMediaResolver {
  if (!remote) return local;
  return {
    hasVariant(artwork, variant) {
      return Boolean(local.hasVariant?.(artwork, variant) || remote.hasVariant?.(artwork, variant));
    },
    async fetchImageBlob(artwork, variant, signal) {
      const hit = await local.fetchImageBlob?.(artwork, variant, signal);
      if (hit) return hit;
      return (await remote.fetchImageBlob?.(artwork, variant, signal)) ?? null;
    },
    async loadImageCanvas(artwork, tier, signal) {
      const hit = await local.loadImageCanvas(artwork, tier, signal);
      if (hit) return hit;
      return remote.loadImageCanvas(artwork, tier, signal);
    },
    async loadPreviewUrl(artwork, signal) {
      const hit = await local.loadPreviewUrl(artwork, signal);
      if (hit) return hit;
      return remote.loadPreviewUrl(artwork, signal);
    },
    async loadMasterUrl(artwork, signal) {
      const hit = await local.loadMasterUrl?.(artwork, signal);
      if (hit) return hit;
      return (await remote.loadMasterUrl?.(artwork, signal)) ?? null;
    },
    async loadVideoUrl(artwork, signal) {
      const hit = await local.loadVideoUrl(artwork, signal);
      if (hit) return hit;
      return remote.loadVideoUrl(artwork, signal);
    },
    async loadVoiceNoteUrl(artwork) {
      const hit = await local.loadVoiceNoteUrl?.(artwork);
      if (hit) return hit;
      return (await remote.loadVoiceNoteUrl?.(artwork)) ?? null;
    },
    clearVolatileCache() {
      local.clearVolatileCache?.();
      remote.clearVolatileCache?.();
    },
  };
}
