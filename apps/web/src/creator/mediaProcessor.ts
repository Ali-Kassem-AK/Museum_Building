import {
  MAX_ORIGINAL_IMAGE_BYTES,
  MAX_ORIGINAL_IMAGE_DIM_PX,
  MAX_VIDEO_DURATION_SEC,
  MAX_VIDEO_TOTAL_BYTES,
  MIN_IMAGE_DIM_PX,
  SUPPORTED_IMAGE_INPUT_MIMES,
  SUPPORTED_VIDEO_MIMES,
  formatMiB,
} from "@our-museum/shared";
import { encodeBlurHash } from "../artwork/blurhash.js";

/**
 * Client-side media validation, compression, thumbnail generation, BlurHash + dominant color
 * extraction, codec verification, and EXIF/GPS metadata stripping for Phase 4/5.
 *
 * All size and format limits are imported from `@our-museum/shared` so client validation
 * matches the server and Cloudflare KV chunked storage architecture exactly.
 */

export const MAX_IMAGE_FILE_BYTES = MAX_ORIGINAL_IMAGE_BYTES;
export const MAX_VIDEO_FILE_BYTES = MAX_VIDEO_TOTAL_BYTES;
export { MAX_VIDEO_DURATION_SEC, MIN_IMAGE_DIM_PX };
export const MAX_IMAGE_DIM_PX = MAX_ORIGINAL_IMAGE_DIM_PX;
export const TARGET_LARGE_MAX_DIM = 1024;
export const TARGET_THUMB_MAX_DIM = 256;
export const TARGET_POSTER_MAX_DIM = 512;

export const ALLOWED_IMAGE_MIMES = new Set<string>(SUPPORTED_IMAGE_INPUT_MIMES);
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
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
  largeWidth: number;
  largeHeight: number;
  blurhash: string;
  dominantHex: string;
  dominantHue: number;
  dominantLightness: number;
  takenAt?: string;
  durationSec?: number;
  /** Stripped & compressed display Blob (1K JPEG/WebP for images, or original video Blob). */
  primaryBlob: Blob;
  /** Lightweight thumbnail/poster Blob (256px for images, 512px for videos). */
  thumbBlob: Blob;
  /** Guaranteed true for all images after canvas re-encoding or binary segment stripping. */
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
    // Start of Scan (SOS) or End of Image (EOI) -> image entropy payload starts
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
    // APP1 (EXIF/GPS/XMP = 0xE1), APP2 (ICC/FPXR = 0xE2), APP13 (IPTC = 0xED), COM (0xFE)
    if (marker === 0xe1 || marker === 0xe2 || marker === 0xed || marker === 0xfe) {
      return true;
    }
    offset += 2 + segLen;
  }
  return false;
}

/**
 * Pure binary JPEG metadata stripper that removes APP1 (EXIF/GPS/XMP), APP2, APP13 (IPTC),
 * and COM segments while keeping SOF/DHT/DQT/SOS image data byte-intact.
 */
export function stripJpegExifSegments(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    const copy = new Uint8Array(new ArrayBuffer(bytes.length));
    copy.set(bytes);
    return copy;
  }

  const kept: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI 0xFF 0xD8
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

    // SOS (0xDA) or EOI (0xD9): keep rest of stream verbatim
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

    // Drop APP1 (EXIF/GPS/XMP), APP2, APP13 (IPTC), COM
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

  // Explicitly reject QuickTime (.mov) with clear codec guidance instead of silently storing unplayable files
  if (mime === "video/quicktime" || ext === "mov") {
    throw new MediaProcessingError(
      "UNSUPPORTED_VIDEO_CODEC",
      "QuickTime (.mov) videos are not supported across browsers. Please export as MP4 (H.264 / AAC) or WebM.",
    );
  }

  const isImage =
    ALLOWED_IMAGE_MIMES.has(mime) ||
    (!mime && ["jpg", "jpeg", "png", "webp", "gif"].includes(ext));
  const isVideo =
    ALLOWED_VIDEO_MIMES.has(mime) ||
    (!mime && ["mp4", "webm"].includes(ext));

  if (!isImage && !isVideo) {
    throw new MediaProcessingError(
      "UNSUPPORTED_TYPE",
      "Unsupported file type. Please choose JPG, PNG, WebP images or MP4 (H.264) / WebM videos.",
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
 * Computes scaled target dimensions preserving aspect ratio with no upscaling.
 */
export function computeFittedDimensions(
  width: number,
  height: number,
  maxDim: number,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const longest = Math.max(w, h);
  if (longest <= maxDim) return { width: w, height: h };
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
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

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new MediaProcessingError("DECODE_FAILED", "Could not encode image."));
      },
      mimeType,
      quality,
    );
  });
}

function loadImageElementFromBlob(blob: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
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
      resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new MediaProcessingError("DECODE_FAILED", "Could not read this photo."));
    };
    img.src = url;
  });
}

function extractColorAndBlurHashFromCanvas(sourceCanvas: HTMLCanvasElement): {
  blurhash: string;
  dominantHex: string;
  dominantHue: number;
  dominantLightness: number;
} {
  const sampleW = 16;
  const sampleH = Math.max(8, Math.min(16, Math.round((sampleW * sourceCanvas.height) / Math.max(1, sourceCanvas.width))));
  const sample = document.createElement("canvas");
  sample.width = sampleW;
  sample.height = sampleH;
  const ctx = sample.getContext("2d");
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
}

/**
 * Processes an uploaded image file strictly on the client:
 * validates type/size/dimensions, strips EXIF/GPS by clean canvas redraw + JPEG segment strip,
 * produces compressed 1K (`large`) and 256px (`thumb`) Blobs, and computes BlurHash + dominant color.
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

  const img = await loadImageElementFromBlob(file, signal);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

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

  const largeDims = computeFittedDimensions(natW, natH, TARGET_LARGE_MAX_DIM);
  const thumbDims = computeFittedDimensions(natW, natH, TARGET_THUMB_MAX_DIM);

  // Draw onto fresh canvases -> 100% strips all EXIF, GPS, XMP, and camera metadata
  const largeCanvas = document.createElement("canvas");
  largeCanvas.width = largeDims.width;
  largeCanvas.height = largeDims.height;
  const largeCtx = largeCanvas.getContext("2d");
  if (!largeCtx) {
    throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
  }
  largeCtx.imageSmoothingEnabled = true;
  largeCtx.imageSmoothingQuality = "high";
  largeCtx.drawImage(img, 0, 0, largeDims.width, largeDims.height);

  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = thumbDims.width;
  thumbCanvas.height = thumbDims.height;
  const thumbCtx = thumbCanvas.getContext("2d");
  if (!thumbCtx) {
    throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
  }
  thumbCtx.imageSmoothingEnabled = true;
  thumbCtx.imageSmoothingQuality = "high";
  thumbCtx.drawImage(largeCanvas, 0, 0, thumbDims.width, thumbDims.height);

  const colorInfo = extractColorAndBlurHashFromCanvas(thumbCanvas);

  if (signal?.aborted) {
    throw new MediaProcessingError("CANCELLED", "Processing cancelled.");
  }

  const rawLargeBlob = await canvasToBlob(largeCanvas, "image/jpeg", 0.84);
  const rawThumbBlob = await canvasToBlob(thumbCanvas, "image/jpeg", 0.76);

  // Belt-and-suspenders: also run binary JPEG segment stripper on encoded bytes
  const largeBytes = stripJpegExifSegments(new Uint8Array(await rawLargeBlob.arrayBuffer()));
  const thumbBytes = stripJpegExifSegments(new Uint8Array(await rawThumbBlob.arrayBuffer()));
  const primaryBlob = new Blob([largeBytes], { type: "image/jpeg" });
  const thumbBlob = new Blob([thumbBytes], { type: "image/jpeg" });

  return {
    kind: "image",
    fileName: file.name,
    fingerprint: computeFileFingerprint(file),
    width: natW,
    height: natH,
    thumbWidth: thumbDims.width,
    thumbHeight: thumbDims.height,
    largeWidth: largeDims.width,
    largeHeight: largeDims.height,
    blurhash: colorInfo.blurhash,
    dominantHex: colorInfo.dominantHex,
    dominantHue: colorInfo.dominantHue,
    dominantLightness: colorInfo.dominantLightness,
    takenAt: formatDateFromEpochMs(file.lastModified),
    primaryBlob,
    thumbBlob,
    exifStripped: true,
    originalBytes: file.size,
    processedBytes: primaryBlob.size + thumbBlob.size,
  };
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
      // Generous 15s readiness window for larger files; never accept undecodable streams silently!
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
    const ctx = posterCanvas.getContext("2d");
    if (!ctx) {
      throw new MediaProcessingError("DECODE_FAILED", "Canvas 2D context unavailable.");
    }
    ctx.fillStyle = "#1E182B";
    ctx.fillRect(0, 0, posterDims.width, posterDims.height);
    if (video.readyState >= 2 && video.videoWidth > 0) {
      ctx.drawImage(video, 0, 0, posterDims.width, posterDims.height);
    }

    const colorInfo = extractColorAndBlurHashFromCanvas(posterCanvas);
    const rawPoster = await canvasToBlob(posterCanvas, "image/jpeg", 0.8);
    const posterBytes = stripJpegExifSegments(new Uint8Array(await rawPoster.arrayBuffer()));
    const thumbBlob = new Blob([posterBytes], { type: "image/jpeg" });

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
      blurhash: colorInfo.blurhash,
      dominantHex: colorInfo.dominantHex,
      dominantHue: colorInfo.dominantHue,
      dominantLightness: colorInfo.dominantLightness,
      takenAt: formatDateFromEpochMs(file.lastModified),
      durationSec: duration,
      primaryBlob: file,
      thumbBlob,
      // Only the generated JPEG poster is EXIF-stripped; raw video containers are not re-muxed client-side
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
