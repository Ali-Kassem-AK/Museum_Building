/**
 * Centralized Phase 4/5 media size limits, chunked video constants, storage quotas,
 * and cross-browser supported format/codec policy.
 *
 * Single source of truth imported by:
 * - `apps/web` (Creator file validation, mediaProcessor, museumApiClient, error copy)
 * - `apps/api` (UploadUrlRequestSchema, mediaSanitizer, MuseumApiService)
 * - `apps/api-edge` (Cloudflare Worker streaming caps, D1 quota & chunk persistence)
 *
 * Free-tier alignment ($0/month, no credit card):
 * - Cloudflare KV Free hard per-value cap = 25 MiB; total free namespace storage = 1 GB.
 * - Every single stored KV value is strictly <= 20 MiB (`MAX_SINGLE_KV_OBJECT_BYTES`).
 * - Videos > 10 MiB are stored as ordered 10 MiB chunks (up to 15 chunks = 150 MiB max),
 *   so Worker RAM (~128 MiB) only buffers one 10 MiB chunk at a time during upload or streaming.
 */

export const MIB = 1024 * 1024;

export type MediaVariantName = "thumb" | "large" | "master" | "poster" | "video" | "voice";

/** Strict safety margin below Cloudflare KV Free 25 MiB per-value cap. */
export const MAX_SINGLE_KV_OBJECT_BYTES = 20 * MIB;

/** Chunk size for multi-chunk private video uploads & streaming (10 MiB). */
export const VIDEO_CHUNK_BYTES = 10 * MIB;

/** Maximum total size of a single video file across all chunks (150 MiB = 15 × 10 MiB). */
export const MAX_VIDEO_TOTAL_BYTES = 150 * MIB;

/** Maximum number of chunks permitted for a single video item. */
export const MAX_VIDEO_CHUNKS = Math.ceil(MAX_VIDEO_TOTAL_BYTES / VIDEO_CHUNK_BYTES); // 15

/** Maximum video duration in seconds (3 minutes). */
export const MAX_VIDEO_DURATION_SEC = 180;

/** Maximum original image file size accepted from the user's device before 1K compression. */
export const MAX_ORIGINAL_IMAGE_BYTES = 25 * MIB;

/** Minimum/maximum image pixel dimensions. */
export const MIN_IMAGE_DIM_PX = 32;
export const MAX_ORIGINAL_IMAGE_DIM_PX = 16_000;
export const MAX_STORED_IMAGE_DIM_PX = 8_192;

/** Phase 12 rendition target ceilings (never upscaled beyond source dimensions). */
export const RENDITION_THUMB_MAX_DIM = 512;
export const RENDITION_WALL_MAX_DIM = 2048;
export const RENDITION_MASTER_MAX_DIM = 4096;
/** Maximum total pixel count permitted for a stored private master (safely inside 25 MP server bomb cap). */
export const RENDITION_MASTER_MAX_PIXELS = 16_777_216; // 4096 × 4096

/**
 * Authoritative per-variant maximum size for a SINGLE uploaded object/chunk.
 * - `thumb` / `poster`: 2 MiB
 * - `voice`: 5 MiB
 * - `large` (2K high-detail wall display image): 20 MiB (safe single-KV-object maximum)
 * - `master` (up to 4K sanitized private master for close inspection): 20 MiB
 * - `video` (single-object upload): 20 MiB; chunked uploads enforce `VIDEO_CHUNK_BYTES` (10 MiB) per chunk
 *   up to `MAX_VIDEO_TOTAL_BYTES` (150 MiB) total.
 */
export const VARIANT_MAX_BYTES: Readonly<Record<MediaVariantName, number>> = {
  thumb: 2 * MIB,
  poster: 2 * MIB,
  voice: 5 * MIB,
  large: MAX_SINGLE_KV_OBJECT_BYTES,
  master: MAX_SINGLE_KV_OBJECT_BYTES,
  video: MAX_SINGLE_KV_OBJECT_BYTES,
};

/**
 * Total remote private storage quota per museum (500 MiB).
 * Keeps individual museums safely within Cloudflare KV Free's 1 GB namespace allowance.
 */
export const MAX_MUSEUM_STORAGE_BYTES = 500 * MIB;

/** Supported image MIME types for Creator selection (re-encoded to sanitized WebP/JPEG/PNG on client). */
export const SUPPORTED_IMAGE_INPUT_MIMES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
] as const;

/**
 * Formats decoded opportunistically when the user's browser natively supports them (e.g., HEIC/HEIF on Safari/iOS).
 * Browsers that cannot decode them receive a clear, honest unsupported-format message.
 */
export const OPTIONAL_DECODE_IMAGE_MIMES = [
  "image/heic",
  "image/heif",
] as const;

/**
 * Cross-browser supported video MIME types:
 * - `video/mp4` (recommended: H.264 / `avc1` video + AAC / `mp4a` audio — universal across Desktop, Android, iOS)
 * - `video/webm` (VP8/VP9 + Opus/Vorbis — Desktop Chrome/Edge/Firefox & Android Chrome; limited on older iOS Safari)
 *
 * QuickTime `.mov` (`video/quicktime`) is intentionally NOT accepted because iOS/macOS MOV files
 * frequently use HEVC/ProRes codecs or QuickTime container atoms that fail playback across browsers.
 */
export const SUPPORTED_VIDEO_MIMES = ["video/mp4", "video/webm"] as const;

export function formatMiB(bytes: number): string {
  const mib = bytes / MIB;
  return Number.isInteger(mib) ? `${mib} MB` : `${mib.toFixed(1)} MB`;
}
