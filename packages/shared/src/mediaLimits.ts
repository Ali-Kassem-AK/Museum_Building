/**
 * Centralized media size limits, resumable multipart/chunked upload constants,
 * project-wide shared storage budget policy, and cross-browser codec policy.
 *
 * Single source of truth imported by:
 * - `apps/web` (Creator file validation, mediaProcessor, museumApiClient, Storage Panel)
 * - `apps/api` (UploadUrlRequestSchema, mediaSanitizer, MuseumApiService, StorageBudget)
 * - `apps/api-edge` (Cloudflare Worker R2/KV adapters, streaming caps, D1 atomic reservations)
 *
 * Storage architecture ($0/month strict, zero paid overages, zero credit-card surprise):
 * - Requested project-wide shared storage target across ALL museums:
 *     `PROJECT_STORAGE_TARGET_BYTES = 9,500,000,000` bytes (9.5 GB).
 * - There is NO arbitrary 500 MB per-museum restriction. A single museum may use up to the
 *   entire available shared project budget when other museums are not using it.
 * - The authoritative backend computes the live effective storage ceiling dynamically as:
 *     `min(min(configuredTargetBytes, 9.5 GB), max(0, backendFreeAllowance - otherAccountUsage - safetyHeadroom))`
 *   so the application NEVER exceeds either the requested 9.5 GB project cap OR the active
 *   backend's safely available free-tier capacity (10 GB-month on Cloudflare R2 Standard Free
 *   -> 9.5 GB effective with 0.5 GB headroom; 1 GB on Cloudflare Workers KV Free when R2 is
 *   not enabled -> 950 MB effective with 50 MB headroom).
 */

export const MIB = 1024 * 1024;
export const MB_DECIMAL = 1_000_000;
export const GB_DECIMAL = 1_000_000_000;

export type MediaVariantName =
  | "thumb"
  | "wall"
  | "large"
  | "master"
  | "poster"
  | "video"
  | "voice"
  | "audio"
  | "audio_cover";
export type StorageBackendKind = "hf-bucket" | "r2" | "kv" | "memory";

/**
 * Requested project-wide shared storage target across ALL museums: 100 GB (100,000,000,000 bytes)
 * when backed by Hugging Face Storage Buckets Free (100 GB free private allowance).
 * Hard ceiling: configuration may lower this target, never silently raise it above 100 GB.
 */
export const PROJECT_STORAGE_TARGET_BYTES = 100_000_000_000;

/** Official Hugging Face Free account private storage allowance: 100 GB across private repos & buckets. */
export const HF_BUCKET_FREE_ALLOWANCE_BYTES = 100_000_000_000;
/** Conservative HF Bucket safety headroom (5 GB) protecting shared account resources & free-tier ceiling. */
export const HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES = 5_000_000_000;

/** Official Cloudflare R2 always-free Standard storage allowance: 10 GB-month. */
export const R2_FREE_ALLOWANCE_BYTES = 10_000_000_000;
/** Default R2 safety headroom (~0.5 GB) keeping account usage below the 10 GB free ceiling. */
export const R2_DEFAULT_SAFETY_HEADROOM_BYTES = 500_000_000;
/** Maximum safe target on Cloudflare R2 Free (9.5 GB). */
export const R2_MAX_SAFE_TARGET_BYTES = 9_500_000_000;

/** Official Cloudflare Workers KV Free account-wide storage allowance: 1 GB. */
export const KV_FREE_ALLOWANCE_BYTES = 1_000_000_000;
/** Default KV safety headroom (50 MB = 5%) keeping account usage safely below the 1 GB free ceiling. */
export const KV_DEFAULT_SAFETY_HEADROOM_BYTES = 50_000_000;

/** Strict safety margin below Cloudflare KV Free 25 MiB per-value cap (also safe inside Worker 128 MiB RAM). */
export const MAX_SINGLE_KV_OBJECT_BYTES = 20 * MIB;

/** Cloudflare R2 minimum multipart part size (5 MiB) for all non-final parts. */
export const R2_MIN_MULTIPART_PART_BYTES = 5 * MIB;
/** Cloudflare R2 maximum parts per multipart upload (official limit: 10,000). */
export const R2_MAX_MULTIPART_PARTS = 10_000;

/**
 * Resumable multipart / chunk size for large video uploads & Range streaming (10 MiB).
 * Satisfies EVERY platform constraint simultaneously:
 * - >= 5 MiB Cloudflare R2 minimum multipart part size
 * - <= 25 MiB Cloudflare KV per-value cap (when KV fallback is active)
 * - <= 100 MiB Cloudflare Workers Free request body limit
 * - Small 10 MiB RAM footprint on weak smartphones and 128 MiB Workers
 */
export const VIDEO_CHUNK_BYTES = 10 * MIB;

/**
 * Maximum total size of a single video file across resumable 10 MiB parts (500 MiB = 50 × 10 MiB).
 * Individual museum total storage is bounded ONLY by the shared project storage budget (no 500 MB cap).
 */
export const MAX_VIDEO_TOTAL_BYTES = 500 * MIB;

/** Maximum number of resumable parts permitted for a single video item (50 << R2's 10,000 limit). */
export const MAX_VIDEO_CHUNKS = Math.ceil(MAX_VIDEO_TOTAL_BYTES / VIDEO_CHUNK_BYTES); // 50

/** Maximum video duration in seconds (10 minutes). */
export const MAX_VIDEO_DURATION_SEC = 600;

/** Maximum size of a single uploaded museum music song (30 MiB). */
export const MAX_SONG_BYTES = 30 * MIB;

/** Maximum number of songs per museum. */
export const MAX_SONGS_PER_MUSEUM = 50;

/** Maximum number of 10 MiB multipart parts for a single music song (3 × 10 MiB = 30 MiB). */
export const MAX_AUDIO_CHUNKS = Math.ceil(MAX_SONG_BYTES / VIDEO_CHUNK_BYTES);

/** Maximum size of a resized 256×256 JPEG cover art thumbnail for a song. */
export const MAX_AUDIO_COVER_BYTES = 512 * 1024;

/** Exact cover art square output size in pixels. */
export const AUDIO_COVER_SIZE_PX = 256;

/** Supported museum music MIME types. */
export const SUPPORTED_MUSIC_MIMES = ["audio/mpeg", "audio/mp4", "audio/aac"] as const;

/** Maximum original image file size accepted from the user's device before client rendition processing. */
export const MAX_ORIGINAL_IMAGE_BYTES = 30 * MIB;

/** Minimum/maximum image pixel dimensions. */
export const MIN_IMAGE_DIM_PX = 32;
export const MAX_ORIGINAL_IMAGE_DIM_PX = 16_000;
export const MAX_STORED_IMAGE_DIM_PX = 8_192;

/** Rendition target ceilings (never upscaled beyond source dimensions). */
export const RENDITION_THUMB_MAX_DIM = 400;
export const RENDITION_WALL_1K_MAX_DIM = 1024;
export const RENDITION_WALL_MAX_DIM = 2048;
export const RENDITION_MASTER_MAX_DIM = 4096;
/** Maximum total pixel count permitted for a stored private master (safely inside 25 MP server bomb cap). */
export const RENDITION_MASTER_MAX_PIXELS = 16_777_216; // 4096 × 4096

/**
 * Authoritative per-variant maximum size for a SINGLE uploaded object/part.
 * - `thumb` / `poster`: 2 MiB
 * - `voice`: 5 MiB
 * - `large` (2K high-detail wall display image): 20 MiB
 * - `master` (up to 4K sanitized private master for close inspection): 20 MiB
 * - `video` (single-object upload): 20 MiB; resumable multipart/chunked uploads enforce
 *   `VIDEO_CHUNK_BYTES` (10 MiB) per part up to `MAX_VIDEO_TOTAL_BYTES` (500 MiB) total.
 */
export const VARIANT_MAX_BYTES: Readonly<Record<MediaVariantName, number>> = {
  thumb: 2 * MIB,
  wall: 10 * MIB,
  poster: 2 * MIB,
  voice: 5 * MIB,
  large: MAX_SINGLE_KV_OBJECT_BYTES,
  master: MAX_SINGLE_KV_OBJECT_BYTES,
  video: MAX_SINGLE_KV_OBJECT_BYTES,
  audio: MAX_SINGLE_KV_OBJECT_BYTES,
  audio_cover: MAX_AUDIO_COVER_BYTES,
};

export interface StorageBudgetPolicyInput {
  backend: StorageBackendKind;
  /** Desired project-wide shared budget (defaults to 9,500,000,000 B; hard-clamped <= 9.5 GB). */
  requestedTargetBytes?: number;
  /** Account-wide free allowance for the active backend (10 GB R2 / 1 GB KV). */
  accountFreeAllowanceBytes?: number;
  /** Verified usage outside Our Museum's tracked D1 objects (other buckets/namespaces/orphans). */
  otherAccountUsageBytes?: number;
  /** Safety headroom reserved below the free allowance to prevent paid overages. */
  safetyHeadroomBytes?: number;
  /** Optional explicit human explanation when backend free allowance clamps below requested target. */
  clampedReason?: string | null;
}

export interface EffectiveStorageBudgetPolicy {
  backend: StorageBackendKind;
  requestedTargetBytes: number;
  accountFreeAllowanceBytes: number;
  otherAccountUsageBytes: number;
  safetyHeadroomBytes: number;
  safeAvailableFreeBytes: number;
  effectiveBudgetBytes: number;
  clampedByFreeTier: boolean;
  clampedReason: string | null;
}

export interface ProjectStorageSummary {
  backend: StorageBackendKind;
  requestedTargetBytes: number;
  accountFreeAllowanceBytes: number;
  otherAccountUsageBytes: number;
  safetyHeadroomBytes: number;
  safeAvailableFreeBytes: number;
  effectiveBudgetBytes: number;
  clampedByFreeTier: boolean;
  clampedReason: string | null;
  /** Ready stored bytes across ALL museums in Our Museum. */
  projectStoredBytes: number;
  /** Active non-expired upload reservations across ALL museums. */
  projectPendingBytes: number;
  /** Bytes still awaiting physical deletion in storage (not freed until actually deleted). */
  projectPendingDeletionBytes: number;
  /** Total committed + reserved + pending-deletion bytes across ALL museums. */
  projectUsedBytes: number;
  /** Remaining available bytes in the shared project pool (`max(0, effectiveBudgetBytes - projectUsedBytes)`). */
  projectRemainingBytes: number;
  /** Total active museums currently holding media or metadata. */
  museumCount: number;
  /** Stored + reserved bytes for the queried museum (when museumId is specified). */
  museumUsedBytes?: number;
  /** Stored + reserved bytes used by all OTHER museums (`projectUsedBytes - museumUsedBytes`). */
  otherMuseumsUsedBytes?: number;
  /** Last reconciliation orphan counters (if available). */
  orphanObjectCount?: number;
  orphanBytes?: number;
}

function clampNonNegativeInt(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
}

/**
 * Computes the authoritative effective project-wide storage ceiling without ever exceeding:
 *  1) `PROJECT_STORAGE_TARGET_BYTES` (9,500,000,000 bytes = 9.5 GB), OR
 *  2) The safely available free allowance of the active backend after subtracting other
 *     account usage and safety headroom.
 */
export function resolveEffectiveStoragePolicy(
  input: StorageBudgetPolicyInput,
): EffectiveStorageBudgetPolicy {
  const defaultFreeAllowance =
    input.backend === "hf-bucket"
      ? HF_BUCKET_FREE_ALLOWANCE_BYTES
      : input.backend === "kv"
        ? KV_FREE_ALLOWANCE_BYTES
        : R2_FREE_ALLOWANCE_BYTES;
  const defaultHeadroom =
    input.backend === "hf-bucket"
      ? HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES
      : input.backend === "kv"
        ? KV_DEFAULT_SAFETY_HEADROOM_BYTES
        : R2_DEFAULT_SAFETY_HEADROOM_BYTES;
  const backendTargetCap =
    input.backend === "r2" ? R2_MAX_SAFE_TARGET_BYTES : PROJECT_STORAGE_TARGET_BYTES;
  const defaultTarget =
    input.backend === "r2" ? R2_MAX_SAFE_TARGET_BYTES : PROJECT_STORAGE_TARGET_BYTES;

  const requestedTargetBytes = Math.min(
    backendTargetCap,
    clampNonNegativeInt(input.requestedTargetBytes, defaultTarget),
  );
  const accountFreeAllowanceBytes = clampNonNegativeInt(
    input.accountFreeAllowanceBytes,
    defaultFreeAllowance,
  );
  const otherAccountUsageBytes = clampNonNegativeInt(input.otherAccountUsageBytes, 0);
  const safetyHeadroomBytes = clampNonNegativeInt(input.safetyHeadroomBytes, defaultHeadroom);

  const safeAvailableFreeBytes = Math.max(
    0,
    accountFreeAllowanceBytes - otherAccountUsageBytes - safetyHeadroomBytes,
  );
  const effectiveBudgetBytes = Math.min(requestedTargetBytes, safeAvailableFreeBytes);
  const clampedByFreeTier = effectiveBudgetBytes < requestedTargetBytes;

  let clampedReason = input.clampedReason ?? null;
  if (clampedByFreeTier && !clampedReason) {
    if (input.backend === "kv") {
      clampedReason =
        "Active free storage backend is Cloudflare Workers KV Free (1.0 GB allowance minus 50 MB safety headroom). Connect Hugging Face Storage Bucket S3 credentials to unlock up to 100 GB free private storage.";
    } else if (input.backend === "hf-bucket") {
      clampedReason =
        "Effective Hugging Face Storage Bucket budget reserves headroom for existing private account storage and free-tier safety within the 100 GB free allowance.";
    } else if (otherAccountUsageBytes > 0) {
      clampedReason =
        "Effective storage budget is reduced to preserve free-tier headroom alongside other account storage usage.";
    } else {
      clampedReason =
        "Effective storage budget is capped to remain safely within the active account free storage allowance.";
    }
  }

  return {
    backend: input.backend,
    requestedTargetBytes,
    accountFreeAllowanceBytes,
    otherAccountUsageBytes,
    safetyHeadroomBytes,
    safeAvailableFreeBytes,
    effectiveBudgetBytes,
    clampedByFreeTier,
    clampedReason,
  };
}

/**
 * Parses an optional integer byte string from environment variables (`wrangler.jsonc` / `process.env`).
 */
export function parseOptionalByteEnv(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.floor(parsed);
}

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
export const OPTIONAL_DECODE_IMAGE_MIMES = ["image/heic", "image/heif"] as const;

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

/**
 * Formats transferred or total upload bytes in decimal MB for per-file upload progress
 * (e.g., `12.4 MB` of `38.0 MB`). Uses 2 decimal places only when the file itself is
 * smaller than `0.1 MB` so small photos do not display ambiguously as `0.0 MB of 0.0 MB`.
 */
export function formatUploadMb(bytes: number, totalBytes?: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  const mb = safe / MB_DECIMAL;
  const ref = totalBytes !== undefined && Number.isFinite(totalBytes) ? totalBytes : safe;
  const decimals = ref > 0 && ref < 100_000 ? 2 : 1;
  return `${mb.toFixed(decimals)} MB`;
}

/**
 * Formats byte counts in clean SI units (`B`, `KB`, `MB`, `GB`) so `9,500,000,000` bytes
 * renders accurately as `9.5 GB` and `950,000,000` bytes renders as `950 MB`.
 */
export function formatStorageSize(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe >= GB_DECIMAL) {
    const gb = safe / GB_DECIMAL;
    const rounded = Math.round(gb * 100) / 100;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : Number(rounded.toFixed(2))} GB`;
  }
  if (safe >= MB_DECIMAL) {
    const mb = safe / MB_DECIMAL;
    const rounded = Math.round(mb * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)} MB`;
  }
  if (safe >= 1000) {
    return `${Math.round(safe / 1000)} KB`;
  }
  return `${Math.round(safe)} B`;
}
