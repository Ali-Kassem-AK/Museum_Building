import {
  MAX_ORIGINAL_IMAGE_BYTES,
  MAX_ORIGINAL_IMAGE_DIM_PX,
  MAX_SINGLE_KV_OBJECT_BYTES,
  MAX_VIDEO_DURATION_SEC,
  MAX_VIDEO_TOTAL_BYTES,
  MIN_IMAGE_DIM_PX,
  OPTIONAL_DECODE_IMAGE_MIMES,
  RENDITION_MASTER_MAX_DIM,
  RENDITION_MASTER_MAX_PIXELS,
  RENDITION_THUMB_MAX_DIM,
  RENDITION_WALL_1K_MAX_DIM,
  RENDITION_WALL_MAX_DIM,
  SUPPORTED_IMAGE_INPUT_MIMES,
  SUPPORTED_VIDEO_MIMES,
  formatMiB,
} from "@our-museum/shared";
import { encodeBlurHash } from "../artwork/blurhash.js";

/**
 * Phase 12 — High-Fidelity, Privacy-Preserving Client Media Pipeline.
 *
 * Replaces the legacy 1024px JPEG 0.84 bottleneck with a 3-tier adaptive rendition pipeline:
 *  - `thumb`  (<= 512 px,  WebP q0.84 / JPEG q0.85 fallback / PNG for alpha) -> fast crisp mid-distance wall & UI previews
 *  - `large`  (<= 2048 px, WebP q0.89 / JPEG q0.91 fallback / PNG for alpha) -> sharp nearby 3D wall textures
 *  - `master` (<= 4096 px & <= 16.7 MP, ONLY when source > 2048 px, WebP q0.93 / JPEG q0.93 / PNG) -> Look Closer zoom
 *
 * Guarantees:
 *  - Zero upscaling beyond source dimensions.
 *  - Correct EXIF orientation via `createImageBitmap({ imageOrientation: "from-image" })` + fallback.
 *  - True transparency preservation (transparent PNG/WebP/AVIF never blackened to JPEG!).
 *  - Progressive 2x stepped high-quality downscaling preventing single-pass Canvas2D aliasing on hair/text/eyes.
 *  - 100% EXIF, GPS, XMP, IPTC, tEXt, and COM metadata stripping (fresh canvas redraw + binary chunk stripping).
 *  - Explicit canvas memory teardown & ImageBitmap.close() so mobile RAM stays flat across 50-200 photo batches.
 */

export const MAX_IMAGE_FILE_BYTES = MAX_ORIGINAL_IMAGE_BYTES;
export const MAX_VIDEO_FILE_BYTES = MAX_VIDEO_TOTAL_BYTES;
export { MAX_VIDEO_DURATION_SEC, MIN_IMAGE_DIM_PX };
export const MAX_IMAGE_DIM_PX = MAX_ORIGINAL_IMAGE_DIM_PX;
export const TARGET_THUMB_MAX_DIM = RENDITION_THUMB_MAX_DIM; // 400
export const TARGET_WALL_MAX_DIM = RENDITION_WALL_1K_MAX_DIM; // 1024
export const TARGET_LARGE_MAX_DIM = RENDITION_WALL_MAX_DIM; // 2048
export const TARGET_MASTER_MAX_DIM = RENDITION_MASTER_MAX_DIM; // 4096
export const TARGET_POSTER_MAX_DIM = 768;
export const IMAGE_PIPELINE_VERSION = 3;

export const ALLOWED_IMAGE_MIMES = new Set<string>(SUPPORTED_IMAGE_INPUT_MIMES);
export const OPTIONAL_IMAGE_MIMES = new Set<string>(OPTIONAL_DECODE_IMAGE_MIMES);
export const ALLOWED_VIDEO_MIMES = new Set<string>(SUPPORTED_VIDEO_MIMES);

export type MediaValidationErrorCode =
  | "UNSUPPORTED_TYPE"
  | "UNSUPPORTED_VIDEO_CODEC"
  | "FILE_TOO_LARGE"
  | "DIMENSIONS_INVALID"
  | "VIDEO_TOO_LONG"
  | "DUPLICATE_FILE"
  | "DECODE_FAILED"
  | "CANCELLED";

export class MediaProcessingError extends Error {
  public readonly code: MediaValidationErrorCode;
  constructor(code: MediaValidationErrorCode, message: string) {
    super(message);
    this.name = "MediaProcessingError";
    this.code = code;
  }
}

export interface ProcessedMediaResult {
  kind: "image" | "video";
  fileName: string;
  fingerprint: string;
  /** True oriented source pixel width. */
  width: number;
  /** True oriented source pixel height. */
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  wallWidth?: number;
  wallHeight?: number;
  largeWidth: number;
  largeHeight: number;
  /** Stored high-res master dimensions (present ONLY when source > 2048px and master generated). */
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
  pipelineVersion?: number;
  blurhash: string;
  dominantHex: string;
  dominantHue: number;
  dominantLightness: number;
  takenAt?: string;
  durationSec?: number;
  /** Stripped & high-quality sharp display Blob (<= 2048px WebP/JPEG/PNG for images, or original video Blob). */
  primaryBlob: Blob;
  /** Far/mid-wall display Blob (<= 1024px WebP/JPEG/PNG at quality 88, images only). */
  wallBlob?: Blob;
  /** Placeholder thumbnail/poster Blob (<= 400px for images, <= 768px for videos). */
  thumbBlob: Blob;
  /** Optional sanitized private master Blob (<= 4096px) for close-up inspection when source > 2048px. */
  masterBlob?: Blob;
  /** Guaranteed true for all images after canvas re-encoding + binary segment stripping. */
  exifStripped: boolean;
  originalBytes: number;
  processedBytes: number;
}

/**
 * Pure binary detector checking whether raw JPEG bytes contain EXIF/APP1/GPS/XMP/COM metadata segments.
 */
export function hasJpegExifOrMetadataSegments(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return false;
  }
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    let marker = bytes[offset + 1]!;
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1]!;
    }
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    if (marker === 0xe1 || marker === 0xe2 || marker === 0xed || marker === 0xfe) {
      return true;
    }
    offset += 2 + segLen;
  }
  return false;
}

/**
 * Pure binary JPEG metadata stripper removing APP1 (EXIF/GPS/XMP), APP2, APP13 (IPTC),
 * and COM segments while keeping SOF/DHT/DQT/SOS entropy payload byte-intact.
 */
export function stripJpegExifSegments(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    return copy;
  }

  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      kept.push(bytes.subarray(offset));
      break;
    }
    let markerPos = offset + 1;
    while (markerPos < bytes.length && bytes[markerPos] === 0xff) {
      markerPos += 1;
    }
    if (markerPos >= bytes.length) break;
    const marker = bytes[markerPos]!;

    if (marker === 0xda || marker === 0xd9) {
      kept.push(bytes.subarray(offset));
      break;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(bytes.subarray(offset, markerPos + 1));
      offset = markerPos + 1;
      continue;
    }

    if (markerPos + 2 >= bytes.length) {
      kept.push(bytes.subarray(offset));
      break;
    }
    const segLen = (bytes[markerPos + 1]! << 8) | bytes[markerPos + 2]!;
    const segEnd = markerPos + 1 + segLen;
    if (segLen < 2 || segEnd > bytes.length) {
      kept.push(bytes.subarray(offset));
      break;
    }

    const shouldStrip =
      marker === 0xe1 || marker === 0xe2 || marker === 0xed || marker === 0xfe;
    if (!shouldStrip) {
      kept.push(bytes.subarray(offset, segEnd));
    }
    offset = segEnd;
  }

  let total = 0;
  for (const chunk of kept) total += chunk.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let pos = 0;
  for (const chunk of kept) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function asciiSlice(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  for (let i = 0; i < len && offset + i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[offset + i]!);
  }
  return out;
}

/**
 * Pure binary WebP metadata stripper removing `EXIF` and `XMP ` RIFF chunks
 * and clearing VP8X metadata flags.
 */
export function stripWebpMetadataChunks(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 20 || asciiSlice(bytes, 0, 4) !== "RIFF" || asciiSlice(bytes, 8, 4) !== "WEBP") {
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    return copy;
  }
  const kept: Uint8Array[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = asciiSlice(bytes, offset, 4);
    const chunkSize =
      (bytes[offset + 4]! |
        (bytes[offset + 5]! << 8) |
        (bytes[offset + 6]! << 16) |
        (bytes[offset + 7]! << 24)) >>>
      0;
    const padded = chunkSize + (chunkSize % 2);
    if (offset + 8 + padded > bytes.length) {
      const copy = new Uint8Array(new ArrayBuffer(bytes.length));
      copy.set(bytes);
      return copy;
    }
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      const slice = new Uint8Array(bytes.subarray(offset, offset + 8 + padded));
      if (fourcc === "VP8X" && slice.length >= 12) {
        slice[8] = slice[8]! & ~(0x04 | 0x08);
      }
      kept.push(slice);
    }
    offset += 8 + padded;
  }
  let payloadLen = 4;
  for (const c of kept) payloadLen += c.length;
  const out = new Uint8Array(new ArrayBuffer(8 + payloadLen));
  out.set(bytes.subarray(0, 12), 0);
  out[4] = payloadLen & 0xff;
  out[5] = (payloadLen >>> 8) & 0xff;
  out[6] = (payloadLen >>> 16) & 0xff;
  out[7] = (payloadLen >>> 24) & 0xff;
  let cursor = 12;
  for (const c of kept) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

/**
 * Pure binary PNG metadata stripper removing `eXIf`, `tEXt`, `iTXt`, `zTXt`, and `tIME` chunks.
 */
export function stripPngMetadataChunks(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    return copy;
  }
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const dataLen =
      ((bytes[offset]! << 24) |
        (bytes[offset + 1]! << 16) |
        (bytes[offset + 2]! << 8) |
        bytes[offset + 3]!) >>>
      0;
    const ctype = asciiSlice(bytes, offset + 4, 4);
    const total = 12 + dataLen;
    if (offset + total > bytes.length) break;
    if (ctype !== "eXIf" && ctype !== "tEXt" && ctype !== "iTXt" && ctype !== "zTXt" && ctype !== "tIME") {
      kept.push(bytes.subarray(offset, offset + total));
    }
    offset += total;
    if (ctype === "IEND") break;
  }
  let totalBytes = 0;
  for (const c of kept) totalBytes += c.length;
  const out = new Uint8Array(new ArrayBuffer(totalBytes));
  let cursor = 0;
  for (const c of kept) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

/**
 * Computes a deterministic client-side fingerprint for duplicate file detection.
 */
export function computeFileFingerprint(file: {
  name: string;
  size: number;
  lastModified?: number;
  type?: string;
}): string {
  const safeName = file.name.trim().toLowerCase();
  return `${safeName}|${file.size}|${file.lastModified ?? 0}|${(file.type ?? "").toLowerCase()}`;
}

/**
 * Classifies and validates file MIME type and size before decoding.
 */
export function validateMediaFileMeta(file: {
  name: string;
  size: number;
  type: string;
}): "image" | "video" {
  const mime = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
  const ext = file.name.toLowerCase().split(".").pop() ?? "";

  if (mime === "video/quicktime" || ext === "mov") {
    throw new MediaProcessingError(
      "UNSUPPORTED_VIDEO_CODEC",
      "QuickTime (.mov) videos are not supported across browsers. Please export as MP4 (H.264 / AAC) or WebM.",
    );
  }

  const isImage =
    ALLOWED_IMAGE_MIMES.has(mime) ||
    OPTIONAL_IMAGE_MIMES.has(mime) ||
    (!mime && ["jpg", "jpeg", "png", "webp", "avif", "gif", "heic", "heif"].includes(ext));
  const isVideo =
    ALLOWED_VIDEO_MIMES.has(mime) ||
    (!mime && ["mp4", "webm"].includes(ext));

  if (!isImage && !isVideo) {
    throw new MediaProcessingError(
      "UNSUPPORTED_TYPE",
      "Unsupported file type. Please choose JPG, PNG, WebP, or AVIF images, or MP4 (H.264) / WebM videos.",
    );
  }

  if (isImage && file.size > MAX_IMAGE_FILE_BYTES) {
    throw new MediaProcessingError(
      "FILE_TOO_LARGE",
      `This photo exceeds the maximum allowed size (${formatMiB(MAX_IMAGE_FILE_BYTES)}).`,
    );
  }
  if (isVideo && file.size > MAX_VIDEO_FILE_BYTES) {
    throw new MediaProcessingError(
      "FILE_TOO_LARGE",
      `This video exceeds the maximum allowed size (${formatMiB(MAX_VIDEO_FILE_BYTES)}).`,
    );
  }
  if (file.size <= 0) {
    throw new MediaProcessingError("DECODE_FAILED", "This file appears to be empty.");
  }

  return isImage ? "image" : "video";
}

/**
 * Computes scaled target dimensions preserving aspect ratio with strict ZERO upscaling.
 */
export function computeFittedDimensions(
  width: number,
  height: number,
  maxDim: number,
  maxPixels?: number,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  let scale = 1;
  const longest = Math.max(w, h);
  if (longest > maxDim) {
    scale = Math.min(scale, maxDim / longest);
  }
  if (maxPixels && w * h * scale * scale > maxPixels) {
    scale = Math.min(scale, Math.sqrt(maxPixels / (w * h)));
  }
  if (scale >= 1) return { width: w, height: h };
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * Pure rendition plan calculator (used by pipeline + unit tests).
 * Computes exact non-upscaled dimensions for thumb, large (wall), and optional master.
 */
export interface ImageRenditionPlan {
  sourceWidth: number;
  sourceHeight: number;
  thumb: { width: number; height: number };
  wall: { width: number; height: number };
  large: { width: number; height: number };
  /** Present ONLY when source exceeds `TARGET_LARGE_MAX_DIM` (2048 px) so <= 2K photos never duplicate storage. */
  master: { width: number; height: number } | null;
}

export function planImageRenditions(
  sourceWidth: number,
  sourceHeight: number,
): ImageRenditionPlan {
  const sw = Math.max(1, Math.round(sourceWidth));
  const sh = Math.max(1, Math.round(sourceHeight));
  const thumb = computeFittedDimensions(sw, sh, TARGET_THUMB_MAX_DIM);
  const wall = computeFittedDimensions(sw, sh, TARGET_WALL_MAX_DIM);
  const large = computeFittedDimensions(sw, sh, TARGET_LARGE_MAX_DIM);
  const needsSeparateMaster = Math.max(sw, sh) > TARGET_LARGE_MAX_DIM;
  const master = needsSeparateMaster
    ? computeFittedDimensions(sw, sh, TARGET_MASTER_MAX_DIM, RENDITION_MASTER_MAX_PIXELS)
    : null;
  return {
    sourceWidth: sw,
    sourceHeight: sh,
    thumb,
    wall,
    large,
    master,
  };
}

/**
 * Extracts dominant RGB hex, HSL hue (0..360), and lightness (0..1) from an RGBA pixel buffer.
 */
export function extractDominantColorFromPixels(pixels: Uint8ClampedArray): {
  hex: string;
  hue: number;
  lightness: number;
} {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3]! < 32) continue;
    sumR += pixels[i]!;
    sumG += pixels[i + 1]!;
    sumB += pixels[i + 2]!;
    count += 1;
  }

  const r = count > 0 ? Math.round(sumR / count) : 232;
  const g = count > 0 ? Math.round(sumG / count) : 210;
  const b = count > 0 ? Math.round(sumB / count) : 218;

  const hex =
    "#" +
    r.toString(16).padStart(2, "0") +
    g.toString(16).padStart(2, "0") +
    b.toString(16).padStart(2, "0");

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const lightness = (max + min) / 2;

  let hue = 0;
  if (delta > 1e-4) {
    if (max === rn) {
      hue = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      hue = 60 * ((bn - rn) / delta + 2);
    } else {
      hue = 60 * ((rn - gn) / delta + 4);
    }
    if (hue < 0) hue += 360;
  }

  return {
    hex,
    hue: Math.round(hue * 10) / 10,
    lightness: Math.round(lightness * 1000) / 1000,
  };
}

function formatDateFromEpochMs(ms: number | undefined): string | undefined {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return undefined;
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return undefined;
  const y = dt.getUTCFullYear();
  if (y < 1990 || y > 2100) return undefined;
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

let cachedWebpEncodeSupport: boolean | null = null;

/**
 * Feature-detects whether this browser's `canvas.toBlob("image/webp")` genuinely encodes WebP.
 * Cached once per session; falls back cleanly to JPEG/PNG when unsupported.
 */
async function supportsWebpEncoding(): Promise<boolean> {
  if (cachedWebpEncodeSupport !== null) return cachedWebpEncodeSupport;
  if (typeof document === "undefined") {
    cachedWebpEncodeSupport = false;
    return false;
  }
  try {
    const c = document.createElement("canvas");
    c.width = 4;
    c.height = 4;
    const blob = await new Promise<Blob | null>((resolve) => {
      c.toBlob((b) => resolve(b), "image/webp", 0.85);
    });
    c.width = 0;
    c.height = 0;
    cachedWebpEncodeSupport = Boolean(blob && blob.type === "image/webp" && blob.size > 0);
  } catch {
    cachedWebpEncodeSupport = false;
  }
  return cachedWebpEncodeSupport;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.size > 0) resolve(blob);
        else reject(new MediaProcessingError("DECODE_FAILED", "Could not encode image."));
      },
      mimeType,
      quality,
    );
  });
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

function loadImageElementFromBlob(blob: Blob, signal?: AbortSignal): Promise<DecodedImageSource> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new MediaProcessingError("CANCELLED", "Processing cancelled."));
      return;
    }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      URL.revokeObjectURL(url);
    };
    const onAbort = () => {
      cleanup();
      reject(new MediaProcessingError("CANCELLED", "Processing cancelled."));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    img.onload = () => {
      cleanup();
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      resolve({
        source: img,
        width,
        height,
        close: () => {
          img.src = "";
        },
      });
    };
    img.onerror = () => {
      cleanup();
      reject(new MediaProcessingError("DECODE_FAILED", "Could not read this photo."));
    };
    img.src = url;
  });
}

/**
 * Decodes an image file with EXIF orientation automatically applied (`imageOrientation: "from-image"`).
 * Prefers off-main-thread `createImageBitmap`, with automatic fallback to `HTMLImageElement`.
 */
async function decodeImageWithOrientation(
  file: File,
  signal?: AbortSignal,
): Promise<DecodedImageSource> {
  if (signal?.aborted) {
    throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
  }

  const mime = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const isOptionalFormat = OPTIONAL_IMAGE_MIMES.has(mime) || ext === "heic" || ext === "heif";

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (signal?.aborted) {
        bitmap.close();
        throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
      }
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => {
            try {
              bitmap.close();
            } catch {
              // ignore already closed
            }
          },
        };
      }
      bitmap.close();
    } catch (err) {
      if (err instanceof MediaProcessingError) throw err;
      // Fall through to HTMLImageElement decode attempt
    }
  }

  try {
    return await loadImageElementFromBlob(file, signal);
  } catch (err) {
    if (err instanceof MediaProcessingError && err.code === "CANCELLED") throw err;
    if (isOptionalFormat) {
      throw new MediaProcessingError(
        "UNSUPPORTED_TYPE",
        "This browser cannot decode HEIC/HEIF photos directly. Please convert to JPG, PNG, or WebP.",
      );
    }
    throw new MediaProcessingError("DECODE_FAILED", "Could not read this photo.");
  }
}

/**
 * Progressive 2x stepped high-quality downscaler.
 * Avoids Canvas2D single-pass box-filter aliasing on high-ratio downscales (e.g. 4032 -> 512)
 * while keeping crisp eyes, hair strands, and fine typography.
 */
function renderSteppedDownscale(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): HTMLCanvasElement {
  let curSource: CanvasImageSource = source;
  let curW = srcW;
  let curH = srcH;
  const intermediateCanvases: HTMLCanvasElement[] = [];

  try {
    // Step down by at most 2x per pass until within 2x of target
    while (curW > dstW * 2 || curH > dstH * 2) {
      const nextW = Math.max(dstW, Math.round(curW * 0.5));
      const nextH = Math.max(dstH, Math.round(curH * 0.5));
      const stepCanvas = document.createElement("canvas");
      stepCanvas.width = nextW;
      stepCanvas.height = nextH;
      const stepCtx = stepCanvas.getContext("2d");
      if (!stepCtx) {
        throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
      }
      stepCtx.imageSmoothingEnabled = true;
      stepCtx.imageSmoothingQuality = "high";
      stepCtx.drawImage(curSource, 0, 0, nextW, nextH);
      intermediateCanvases.push(stepCanvas);
      curSource = stepCanvas;
      curW = nextW;
      curH = nextH;
    }

    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = dstW;
    finalCanvas.height = dstH;
    const finalCtx = finalCanvas.getContext("2d");
    if (!finalCtx) {
      throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
    }
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = "high";
    finalCtx.drawImage(curSource, 0, 0, dstW, dstH);
    return finalCanvas;
  } finally {
    for (const c of intermediateCanvases) {
      releaseCanvas(c);
    }
  }
}

/**
 * Checks whether a rendered canvas contains genuine semi-transparent or transparent pixels.
 */
function detectCanvasTransparency(canvas: HTMLCanvasElement): boolean {
  const sampleMax = 128;
  const dims = computeFittedDimensions(canvas.width, canvas.height, sampleMax);
  const probe = document.createElement("canvas");
  probe.width = dims.width;
  probe.height = dims.height;
  try {
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(canvas, 0, 0, dims.width, dims.height);
    const data = ctx.getImageData(0, 0, dims.width, dims.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! < 250) return true;
    }
    return false;
  } finally {
    releaseCanvas(probe);
  }
}

/**
 * Encodes a canvas into a privacy-stripped Blob in the chosen format (WebP, PNG, or JPEG),
 * applying belt-and-suspenders binary metadata stripping AND respecting maxBytes cap.
 */
async function encodeSanitizedCanvasBlob(
  canvas: HTMLCanvasElement,
  format: "image/webp" | "image/jpeg" | "image/png",
  quality: number,
  maxBytes: number,
): Promise<Blob> {
  let q = quality;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rawBlob = await canvasToBlob(
      canvas,
      format,
      format === "image/png" ? undefined : q,
    );
    const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
    const stripped =
      format === "image/jpeg"
        ? stripJpegExifSegments(rawBytes)
        : format === "image/webp"
          ? stripWebpMetadataChunks(rawBytes)
          : stripPngMetadataChunks(rawBytes);

    if (stripped.byteLength <= maxBytes || format === "image/png" || attempt === 2) {
      return new Blob([stripped], { type: format });
    }
    q = Math.max(0.74, q - 0.06);
  }
  throw new MediaProcessingError("DECODE_FAILED", "Could not encode image within size limits.");
}

function extractColorAndBlurHashFromCanvas(sourceCanvas: HTMLCanvasElement): {
  blurhash: string;
  dominantHex: string;
  dominantHue: number;
  dominantLightness: number;
} {
  const sampleW = 16;
  const sampleH = Math.max(
    8,
    Math.min(16, Math.round((sampleW * sourceCanvas.height) / Math.max(1, sourceCanvas.width))),
  );
  const sample = document.createElement("canvas");
  sample.width = sampleW;
  sample.height = sampleH;
  try {
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return {
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        dominantHex: "#E8D2DA",
        dominantHue: 340,
        dominantLightness: 0.85,
      };
    }
    ctx.drawImage(sourceCanvas, 0, 0, sampleW, sampleH);
    const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
    const dom = extractDominantColorFromPixels(imgData.data);
    const blurhash = encodeBlurHash(imgData.data, sampleW, sampleH, 4, 3);
    return {
      blurhash,
      dominantHex: dom.hex,
      dominantHue: dom.hue,
      dominantLightness: dom.lightness,
    };
  } finally {
    releaseCanvas(sample);
  }
}

/**
 * Processes an uploaded image file strictly on the client:
 *  - Validates type/size/dimensions
 *  - Decodes safely with EXIF orientation baked in
 *  - Detects real alpha transparency so transparent PNGs/WebPs are never blackened
 *  - Generates stepped high-quality renditions:
 *      thumb (<= 512px), large (<= 2048px), and conditional master (<= 4096px when source > 2048px)
 *  - Strips 100% of EXIF, GPS, XMP, IPTC, tEXt, and COM metadata
 *  - Computes BlurHash + dominant color and frees all intermediate canvas/ImageBitmap memory
 */
export async function processImageFile(
  file: File,
  signal?: AbortSignal,
): Promise<ProcessedMediaResult> {
  if (signal?.aborted) {
    throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
  }

  const kind = validateMediaFileMeta(file);
  if (kind !== "image") {
    throw new MediaProcessingError("UNSUPPORTED_TYPE", "Expected an image file.");
  }

  const decoded = await decodeImageWithOrientation(file, signal);
  const canvasesToRelease: HTMLCanvasElement[] = [];

  try {
    const natW = decoded.width;
    const natH = decoded.height;

    if (
      natW < MIN_IMAGE_DIM_PX ||
      natH < MIN_IMAGE_DIM_PX ||
      natW > MAX_IMAGE_DIM_PX ||
      natH > MAX_IMAGE_DIM_PX
    ) {
      throw new MediaProcessingError(
        "DIMENSIONS_INVALID",
        "Image dimensions must be between 32px and 16,000px.",
      );
    }

    const plan = planImageRenditions(natW, natH);
    const webpOk = await supportsWebpEncoding();

    if (signal?.aborted) {
      throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
    }

    // 1. Render master canvas first ONLY when source > 2048px (avoids re-reading original)
    let masterCanvas: HTMLCanvasElement | null = null;
    if (plan.master) {
      masterCanvas = renderSteppedDownscale(
        decoded.source,
        natW,
        natH,
        plan.master.width,
        plan.master.height,
      );
      canvasesToRelease.push(masterCanvas);
    }

    // 2. Render 2K wall display canvas (`large`, <= 2048px, never upscaled)
    const largeSource = masterCanvas ?? decoded.source;
    const largeSrcW = masterCanvas ? masterCanvas.width : natW;
    const largeSrcH = masterCanvas ? masterCanvas.height : natH;
    const largeCanvas = renderSteppedDownscale(
      largeSource,
      largeSrcW,
      largeSrcH,
      plan.large.width,
      plan.large.height,
    );
    canvasesToRelease.push(largeCanvas);

    // 3. Render 1024px wall canvas from `largeCanvas` using stepped high-quality filter
    const wallCanvas = renderSteppedDownscale(
      largeCanvas,
      largeCanvas.width,
      largeCanvas.height,
      plan.wall.width,
      plan.wall.height,
    );
    canvasesToRelease.push(wallCanvas);

    // 4. Render 400px placeholder thumbnail canvas from `wallCanvas` using stepped high-quality filter
    const thumbCanvas = renderSteppedDownscale(
      wallCanvas,
      wallCanvas.width,
      wallCanvas.height,
      plan.thumb.width,
      plan.thumb.height,
    );
    canvasesToRelease.push(thumbCanvas);

    const hasAlpha = detectCanvasTransparency(thumbCanvas);
    const colorInfo = extractColorAndBlurHashFromCanvas(thumbCanvas);

    if (signal?.aborted) {
      throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
    }

    // Select optimal lossless/alpha-safe or modern high-efficiency encoding format
    const targetFormat: "image/webp" | "image/jpeg" | "image/png" = webpOk
      ? "image/webp"
      : hasAlpha
        ? "image/png"
        : "image/jpeg";

    const thumbQ = 0.82;
    const wallQ = 0.88;
    const largeQ = 0.88;
    const masterQ = 0.93;

    const primaryBlob = await encodeSanitizedCanvasBlob(
      largeCanvas,
      targetFormat,
      largeQ,
      MAX_SINGLE_KV_OBJECT_BYTES,
    );
    const wallBlob = await encodeSanitizedCanvasBlob(
      wallCanvas,
      targetFormat,
      wallQ,
      10 * 1024 * 1024,
    );
    const thumbBlob = await encodeSanitizedCanvasBlob(
      thumbCanvas,
      targetFormat,
      thumbQ,
      2 * 1024 * 1024,
    );

    let masterBlob: Blob | undefined;
    if (masterCanvas && plan.master) {
      masterBlob = await encodeSanitizedCanvasBlob(
        masterCanvas,
        targetFormat,
        masterQ,
        MAX_SINGLE_KV_OBJECT_BYTES,
      );
    }

    if (signal?.aborted) {
      throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
    }

    const totalProcessedBytes =
      primaryBlob.size + wallBlob.size + thumbBlob.size + (masterBlob?.size ?? 0);

    return {
      kind: "image",
      fileName: file.name,
      fingerprint: computeFileFingerprint(file),
      width: natW,
      height: natH,
      thumbWidth: plan.thumb.width,
      thumbHeight: plan.thumb.height,
      wallWidth: plan.wall.width,
      wallHeight: plan.wall.height,
      largeWidth: plan.large.width,
      largeHeight: plan.large.height,
      ...(plan.master && masterBlob
        ? {
            masterWidth: plan.master.width,
            masterHeight: plan.master.height,
            masterMimeType: masterBlob.type,
            masterBytes: masterBlob.size,
            masterBlob,
          }
        : {}),
      thumbMimeType: thumbBlob.type,
      wallMimeType: wallBlob.type,
      largeMimeType: primaryBlob.type,
      thumbBytes: thumbBlob.size,
      wallBytes: wallBlob.size,
      largeBytes: primaryBlob.size,
      hasAlpha,
      pipelineVersion: IMAGE_PIPELINE_VERSION,
      blurhash: colorInfo.blurhash,
      dominantHex: colorInfo.dominantHex,
      dominantHue: colorInfo.dominantHue,
      dominantLightness: colorInfo.dominantLightness,
      takenAt: formatDateFromEpochMs(file.lastModified),
      primaryBlob,
      wallBlob,
      thumbBlob,
      exifStripped: true,
      originalBytes: file.size,
      processedBytes: totalProcessedBytes,
    };
  } finally {
    decoded.close();
    for (const c of canvasesToRelease) {
      releaseCanvas(c);
    }
  }
}

/**
 * Processes an uploaded video file strictly on the client:
 * validates type, size, dimensions, and duration, captures a clean poster frame,
 * and computes BlurHash + dominant color from the poster.
 */
export async function processVideoFile(
  file: File,
  signal?: AbortSignal,
): Promise<ProcessedMediaResult> {
  if (signal?.aborted) {
    throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
  }

  const kind = validateMediaFileMeta(file);
  if (kind !== "video") {
    throw new MediaProcessingError("UNSUPPORTED_TYPE", "Expected a video file.");
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  const declaredMime = (file.type || "").toLowerCase().split(";")[0]?.trim() || "";
  if (declaredMime && typeof video.canPlayType === "function") {
    const canPlay = video.canPlayType(declaredMime);
    if (canPlay === "") {
      URL.revokeObjectURL(url);
      throw new MediaProcessingError(
        "UNSUPPORTED_VIDEO_CODEC",
        `This browser cannot play ${declaredMime}. Please export as MP4 (H.264 / AAC) or WebM.`,
      );
    }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        video.removeEventListener("loadeddata", onFrameReady);
        video.removeEventListener("canplay", onFrameReady);
        video.removeEventListener("loadedmetadata", onMeta);
        video.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
        window.clearTimeout(timer);
      };
      const onFrameReady = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
          cleanup();
          resolve();
        }
      };
      const onMeta = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
          cleanup();
          resolve();
        }
      };
      const onError = () => {
        cleanup();
        const errCode = video.error?.code;
        if (errCode === 4 || errCode === 3) {
          reject(
            new MediaProcessingError(
              "UNSUPPORTED_VIDEO_CODEC",
              "This video codec cannot play in this browser. Please export as MP4 (H.264 / AAC) or WebM.",
            ),
          );
        } else {
          reject(new MediaProcessingError("DECODE_FAILED", "Could not read this video."));
        }
      };
      const onAbort = () => {
        cleanup();
        reject(new MediaProcessingError("CANCELLED", "Processing cancelled."));
      };
      const timer = window.setTimeout(() => {
        cleanup();
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
          resolve();
        } else {
          reject(
            new MediaProcessingError(
              "UNSUPPORTED_VIDEO_CODEC",
              "Could not decode a video frame. Please export as MP4 (H.264 / AAC) or WebM.",
            ),
          );
        }
      }, 15_000);

      video.addEventListener("loadeddata", onFrameReady);
      video.addEventListener("canplay", onFrameReady);
      video.addEventListener("loadedmetadata", onMeta);
      video.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });
      video.src = url;
      video.load();
    });

    if (video.videoWidth <= 0 || video.videoHeight <= 0 || video.readyState < 2) {
      throw new MediaProcessingError(
        "UNSUPPORTED_VIDEO_CODEC",
        "No playable video track was found. Please export as MP4 (H.264 / AAC) or WebM.",
      );
    }

    const natW = video.videoWidth;
    const natH = video.videoHeight;
    const duration = Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : 0;

    if (duration > MAX_VIDEO_DURATION_SEC) {
      throw new MediaProcessingError(
        "VIDEO_TOO_LONG",
        "Videos must be 3 minutes or shorter.",
      );
    }

    const posterDims = computeFittedDimensions(natW, natH, TARGET_POSTER_MAX_DIM);
    const posterCanvas = document.createElement("canvas");
    posterCanvas.width = posterDims.width;
    posterCanvas.height = posterDims.height;
    let thumbBlob: Blob;
    let colorInfo: ReturnType<typeof extractColorAndBlurHashFromCanvas>;
    try {
      const ctx = posterCanvas.getContext("2d");
      if (!ctx) {
        throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
      }
      ctx.fillStyle = "#1E182B";
      ctx.fillRect(0, 0, posterDims.width, posterDims.height);
      if (video.readyState >= 2 && video.videoWidth > 0) {
        ctx.drawImage(video, 0, 0, posterDims.width, posterDims.height);
      }

      colorInfo = extractColorAndBlurHashFromCanvas(posterCanvas);
      const webpOk = await supportsWebpEncoding();
      thumbBlob = await encodeSanitizedCanvasBlob(
        posterCanvas,
        webpOk ? "image/webp" : "image/jpeg",
        0.85,
        2 * 1024 * 1024,
      );
    } finally {
      releaseCanvas(posterCanvas);
    }

    return {
      kind: "video",
      fileName: file.name,
      fingerprint: computeFileFingerprint(file),
      width: natW,
      height: natH,
      thumbWidth: posterDims.width,
      thumbHeight: posterDims.height,
      largeWidth: natW,
      largeHeight: natH,
      thumbMimeType: thumbBlob.type,
      thumbBytes: thumbBlob.size,
      blurhash: colorInfo.blurhash,
      dominantHex: colorInfo.dominantHex,
      dominantHue: colorInfo.dominantHue,
      dominantLightness: colorInfo.dominantLightness,
      takenAt: formatDateFromEpochMs(file.lastModified),
      durationSec: duration,
      primaryBlob: file,
      thumbBlob,
      exifStripped: false,
      originalBytes: file.size,
      processedBytes: file.size + thumbBlob.size,
    };
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function processMediaFile(
  file: File,
  signal?: AbortSignal,
): Promise<ProcessedMediaResult> {
  const kind = validateMediaFileMeta(file);
  if (kind === "image") {
    return processImageFile(file, signal);
  }
  return processVideoFile(file, signal);
}
