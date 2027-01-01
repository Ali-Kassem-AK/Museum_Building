import {
  MAX_STORED_IMAGE_DIM_PX,
  VARIANT_MAX_BYTES,
  VIDEO_CHUNK_BYTES,
  type MediaVariantName,
} from "@our-museum/shared";
import { sha256Hex } from "./crypto.js";

export { VARIANT_MAX_BYTES, VIDEO_CHUNK_BYTES, type MediaVariantName };

/**
 * Server-side binary media validation, dimension parsing, codec/brand screening, and EXIF/GPS stripping.
 *
 * Pure Web-Standard Uint8Array processing (< 1 ms CPU on Cloudflare Workers Free):
 * - Imports authoritative per-variant limits from `@our-museum/shared`.
 * - Detects real file type from magic bytes (never trusts client MIME headers blindly).
 * - Rejects QuickTime `.mov` (`ftypqt  `) and known non-universal HEVC (`hvc1`/`hev1`) video atoms
 *   instead of silently storing unplayable videos.
 * - Parses exact image dimensions from JPEG SOF, PNG IHDR, and WebP VP8/VP8L/VP8X headers.
 * - Strips EXIF/GPS/XMP/IPTC/comment segments on JPEG, PNG, and WebP images server-side.
 * - Reports video & audio container metadata HONESTLY (`exifStripped: false, metadataSanitized: false`)
 *   when raw containers are stored without server-side re-muxing/transcoding.
 */

export const MAX_IMAGE_DIMENSION = MAX_STORED_IMAGE_DIM_PX;
/** Maximum total pixel count per image (25 MP = ~100 MB RGBA) to defeat decompression bombs (e.g. 8192x8192 = 67 MP). */
export const MAX_IMAGE_PIXELS = 25_000_000;
/** Tighter dimension ceilings per thumbnail/poster variant. */
export const MAX_THUMB_DIMENSION = 2048;
export const MAX_POSTER_DIMENSION = 4096;

export type DetectedMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "video/mp4"
  | "video/webm"
  | "audio/webm"
  | "audio/ogg"
  | "audio/mp4"
  | "audio/mpeg"
  | "audio/aac"
  | "audio/wav";

export type MediaValidationErrorCode =
  | "EMPTY_PAYLOAD"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "UNSUPPORTED_VIDEO_CODEC"
  | "VARIANT_TYPE_MISMATCH"
  | "INVALID_IMAGE_DIMENSIONS"
  | "CORRUPT_MEDIA";

export type SanitizeMediaResult =
  | {
      ok: true;
      bytes: Uint8Array;
      mimeType: DetectedMimeType;
      sizeBytes: number;
      sha256: string;
      width?: number;
      height?: number;
      exifStripped: boolean;
      metadataSanitized: boolean;
    }
  | {
      ok: false;
      code: MediaValidationErrorCode;
      message: string;
    };

function readUint16BE(buf: Uint8Array, offset: number): number {
  return ((buf[offset]! << 8) | buf[offset + 1]!) >>> 0;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) |
      (buf[offset + 1]! << 16) |
      (buf[offset + 2]! << 8) |
      buf[offset + 3]!) >>>
    0
  );
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset]! |
      (buf[offset + 1]! << 8) |
      (buf[offset + 2]! << 16) |
      (buf[offset + 3]! << 24)) >>>
    0
  );
}

function writeUint32LE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
  buf[offset + 3] = (value >>> 24) & 0xff;
}

function asciiAt(buf: Uint8Array, offset: number, len: number): string {
  let s = "";
  for (let i = 0; i < len && offset + i < buf.length; i += 1) {
    s += String.fromCharCode(buf[offset + i]!);
  }
  return s;
}

/**
 * Inspects binary magic bytes to determine true media MIME type.
 */
export function detectMagicMime(
  bytes: Uint8Array,
  declaredMime?: string,
): DetectedMimeType | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // RIFF containers: WebP or WAV
  if (asciiAt(bytes, 0, 4) === "RIFF") {
    const fourcc = asciiAt(bytes, 8, 4);
    if (fourcc === "WEBP") return "image/webp";
    if (fourcc === "WAVE") return "audio/wav";
  }

  // ISO Base Media (MP4 / M4A): bytes[4..8] === "ftyp"
  // Explicitly reject QuickTime MOV (`ftypqt  `) — it is NOT cross-browser MP4!
  if (asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4).toLowerCase();
    if (brand === "qt  ") {
      return null;
    }
    if (declaredMime?.startsWith("audio/") || brand === "m4a " || brand === "m4b ") {
      return "audio/mp4";
    }
    return "video/mp4";
  }

  // EBML / Matroska / WebM: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    if (declaredMime?.startsWith("audio/")) {
      return "audio/webm";
    }
    return "video/webm";
  }

  // Ogg: "OggS"
  if (asciiAt(bytes, 0, 4) === "OggS") {
    return "audio/ogg";
  }

  // ADIF raw AAC header
  if (asciiAt(bytes, 0, 4) === "ADIF") {
    return "audio/aac";
  }

  // ID3v2 tag (standard for MP3, occasionally wraps raw ADTS AAC)
  if (
    asciiAt(bytes, 0, 3) === "ID3" &&
    bytes[3]! <= 4 &&
    bytes[4]! < 0xff &&
    (bytes[6]! & 0x80) === 0 &&
    (bytes[7]! & 0x80) === 0 &&
    (bytes[8]! & 0x80) === 0 &&
    (bytes[9]! & 0x80) === 0
  ) {
    if (declaredMime === "audio/aac") {
      const id3Size =
        10 +
        ((bytes[6]! << 21) | (bytes[7]! << 14) | (bytes[8]! << 7) | bytes[9]!);
      if (
        id3Size + 4 <= bytes.length &&
        bytes[id3Size] === 0xff &&
        (bytes[id3Size + 1]! & 0xf6) === 0xf0
      ) {
        return "audio/aac";
      }
    }
    return "audio/mpeg";
  }

  // Raw ADTS AAC sync word: 12-bit sync 0xFFF, layer bits (bits 1-2 of byte 1) === 00
  if (bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0) {
    const sampleRateIdx = (bytes[2]! >> 2) & 0x0f;
    if (sampleRateIdx <= 12) {
      return "audio/aac";
    }
  }

  // Raw MP3 MPEG-1 / MPEG-2 / MPEG-2.5 Layer III frame sync
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    const versionBits = (bytes[1]! >> 3) & 0x03;
    const layerBits = (bytes[1]! >> 1) & 0x03;
    const bitrateIdx = (bytes[2]! >> 4) & 0x0f;
    const sampleRateIdx = (bytes[2]! >> 2) & 0x03;
    if (versionBits !== 1 && layerBits === 1 && bitrateIdx !== 0x0f && sampleRateIdx !== 0x03) {
      return "audio/mpeg";
    }
  }

  return null;
}

/**
 * Strips JPEG APP1 (EXIF/GPS/XMP), APP2 (ICC/MPF), APP13 (IPTC), and COM (comment) segments.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  const chunks: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset]!;
    const markerStart = offset - 1;
    offset += 1;

    // EOI
    if (marker === 0xd9) {
      chunks.push(bytes.subarray(markerStart, offset));
      break;
    }
    // Standalone markers (RST0..RST7, SOI, TEM)
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      chunks.push(bytes.subarray(markerStart, offset));
      continue;
    }
    // SOS: scan data continues through EOI
    if (marker === 0xda) {
      chunks.push(bytes.subarray(markerStart));
      break;
    }
    if (offset + 2 > bytes.length) return null;
    const segLen = readUint16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.length) return null;
    const segEnd = offset + segLen;

    // Drop APP1 (EXIF/GPS/XMP), APP2, APP13 (IPTC), and COM (0xFE)
    const isPrivacyMetadata =
      marker === 0xe1 || marker === 0xe2 || marker === 0xed || marker === 0xfe;
    if (!isPrivacyMetadata) {
      chunks.push(bytes.subarray(markerStart, segEnd));
    }
    offset = segEnd;
  }

  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

export function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) return null;
    const marker = bytes[offset]!;
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > bytes.length) return null;
    const segLen = readUint16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.length) return null;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      return { width, height };
    }
    offset += segLen;
  }
  return null;
}

/**
 * Strips PNG metadata chunks (`eXIf`, `tEXt`, `iTXt`, `zTXt`, `tIME`) while preserving image chunks.
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 24) return null;
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let sawIend = false;

  while (offset + 12 <= bytes.length) {
    const dataLen = readUint32BE(bytes, offset);
    const chunkType = asciiAt(bytes, offset + 4, 4);
    const totalChunkLen = 12 + dataLen;
    if (offset + totalChunkLen > bytes.length) return null;

    const isPrivacyChunk =
      chunkType === "eXIf" ||
      chunkType === "tEXt" ||
      chunkType === "iTXt" ||
      chunkType === "zTXt" ||
      chunkType === "tIME";

    if (!isPrivacyChunk) {
      chunks.push(bytes.subarray(offset, offset + totalChunkLen));
    }
    offset += totalChunkLen;
    if (chunkType === "IEND") {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) return null;
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

export function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (asciiAt(bytes, 12, 4) !== "IHDR") return null;
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  return { width, height };
}

/**
 * Strips WebP `EXIF` and `XMP ` RIFF chunks and updates RIFF header length & VP8X flags.
 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 20 || asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") {
    return null;
  }
  const kept: Uint8Array[] = [];
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const fourcc = asciiAt(bytes, offset, 4);
    const chunkSize = readUint32LE(bytes, offset + 4);
    const padded = chunkSize + (chunkSize % 2);
    if (offset + 8 + padded > bytes.length) return null;

    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      const slice = new Uint8Array(bytes.subarray(offset, offset + 8 + padded));
      // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) flags in VP8X header if present
      if (fourcc === "VP8X" && slice.length >= 12) {
        slice[8] = slice[8]! & ~(0x04 | 0x08);
      }
      kept.push(slice);
    }
    offset += 8 + padded;
  }

  let payloadLen = 4; // "WEBP"
  for (const c of kept) payloadLen += c.length;
  const out = new Uint8Array(8 + payloadLen);
  out.set(bytes.subarray(0, 12), 0);
  writeUint32LE(out, 4, payloadLen);
  let cursor = 12;
  for (const c of kept) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

export function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 28 || asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") {
    return null;
  }
  const chunk = asciiAt(bytes, 12, 4);
  if (chunk === "VP8X" && bytes.length >= 30) {
    const width = 1 + (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16));
    const height = 1 + (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16));
    return { width, height };
  }
  if (chunk === "VP8 " && bytes.length >= 30) {
    const width = (bytes[26]! | (bytes[27]! << 8)) & 0x3fff;
    const height = (bytes[28]! | (bytes[29]! << 8)) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && bytes.length >= 25) {
    const bits = readUint32LE(bytes, 21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

export function isVariantCompatibleWithMime(
  variant: MediaVariantName,
  mime: DetectedMimeType,
): boolean {
  if (
    variant === "thumb" ||
    variant === "wall" ||
    variant === "large" ||
    variant === "master" ||
    variant === "poster" ||
    variant === "audio_cover"
  ) {
    return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
  }
  if (variant === "video") {
    return mime === "video/mp4" || mime === "video/webm";
  }
  if (variant === "audio") {
    return mime === "audio/mpeg" || mime === "audio/mp4" || mime === "audio/aac";
  }
  if (variant === "voice") {
    return (
      mime === "audio/webm" ||
      mime === "audio/ogg" ||
      mime === "audio/mp4" ||
      mime === "audio/mpeg" ||
      mime === "audio/aac" ||
      mime === "audio/wav" ||
      mime === "video/webm" ||
      mime === "video/mp4"
    );
  }
  return false;
}

/**
 * Lightweight scan of MP4 sample-description (`stsd`) codec FourCC atoms when present in the
 * uploaded buffer. Rejects non-universal HEVC/H.265 (`hvc1`/`hev1`) video streams that fail on
 * many desktop browsers while allowing H.264 (`avc1`/`avc3`) and standard MP4 streams.
 */
export function detectUnsupportedMp4VideoCodec(bytes: Uint8Array): string | null {
  // Scan bounded header window (up to 512 KiB) for `stsd` sample entry FourCCs
  const scanEnd = Math.min(bytes.length, 512 * 1024);
  for (let i = 0; i + 20 <= scanEnd; i += 1) {
    if (
      bytes[i] === 0x73 && // 's'
      bytes[i + 1] === 0x74 && // 't'
      bytes[i + 2] === 0x73 && // 's'
      bytes[i + 3] === 0x64 // 'd'
    ) {
      // stsd layout: [4B type 'stsd'][4B version/flags][4B entry_count][4B entry_size][4B codec FourCC]
      const codec = asciiAt(bytes, i + 16, 4).toLowerCase();
      if (codec === "hvc1" || codec === "hev1" || codec === "dvh1" || codec === "dvhe") {
        return codec;
      }
    }
  }
  return null;
}

/**
 * Validates a continuation chunk (`chunkIndex > 0`) of a chunked private video or music audio upload.
 */
export async function validateVideoContinuationChunk(
  rawBytes: Uint8Array,
  declaredMime: "video/mp4" | "video/webm" | "audio/mpeg" | "audio/mp4" | "audio/aac",
  maxChunkBytes = VIDEO_CHUNK_BYTES,
): Promise<SanitizeMediaResult> {
  if (rawBytes.length === 0) {
    return { ok: false, code: "EMPTY_PAYLOAD", message: "Uploaded media chunk is empty." };
  }
  if (rawBytes.length > maxChunkBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `Media chunk exceeds limit (${Math.round(maxChunkBytes / (1024 * 1024))} MiB).`,
    };
  }
  const sha256 = await sha256Hex(rawBytes);
  return {
    ok: true,
    bytes: rawBytes,
    mimeType: declaredMime,
    sizeBytes: rawBytes.length,
    sha256,
    exifStripped: false,
    metadataSanitized: false,
  };
}

/**
 * Full server-side media validation + metadata stripping pipeline.
 */
export async function validateAndSanitizeMediaBytes(
  rawBytes: Uint8Array,
  variant: MediaVariantName,
  declaredMime?: string,
  maxBytesOverride?: number,
): Promise<SanitizeMediaResult> {
  if (rawBytes.length === 0) {
    return { ok: false, code: "EMPTY_PAYLOAD", message: "Uploaded file is empty." };
  }
  const maxBytes = maxBytesOverride ?? VARIANT_MAX_BYTES[variant];
  if (rawBytes.length > maxBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: `File exceeds server limit for ${variant} (${Math.round(maxBytes / (1024 * 1024))} MiB).`,
    };
  }

  // Explicitly detect QuickTime (.mov) containers for videos and emit UNSUPPORTED_VIDEO_CODEC
  if (
    variant === "video" &&
    rawBytes.length >= 12 &&
    asciiAt(rawBytes, 4, 4) === "ftyp" &&
    asciiAt(rawBytes, 8, 4).toLowerCase() === "qt  "
  ) {
    return {
      ok: false,
      code: "UNSUPPORTED_VIDEO_CODEC",
      message:
        "QuickTime (.mov) videos are not universally playable across browsers. Please export as MP4 (H.264/AAC) or WebM.",
    };
  }

  const detected = detectMagicMime(rawBytes, declaredMime);
  if (!detected) {
    return {
      ok: false,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "Unsupported or unrecognized binary file signature. Use JPG/PNG/WebP images or MP4 (H.264)/WebM videos.",
    };
  }

  if (!isVariantCompatibleWithMime(variant, detected)) {
    return {
      ok: false,
      code: "VARIANT_TYPE_MISMATCH",
      message: `Detected ${detected} is not allowed for variant ${variant}.`,
    };
  }

  if (variant === "video" && detected === "video/mp4") {
    const unsupportedCodec = detectUnsupportedMp4VideoCodec(rawBytes);
    if (unsupportedCodec) {
      return {
        ok: false,
        code: "UNSUPPORTED_VIDEO_CODEC",
        message: `Unsupported MP4 video codec (${unsupportedCodec}). Please export as MP4 (H.264 / AAC) or WebM.`,
      };
    }
  }

  // Image variants: parse dimensions AND strip EXIF/GPS/XMP/IPTC/comment metadata server-side
  if (detected === "image/jpeg" || detected === "image/png" || detected === "image/webp") {
    const stripped =
      detected === "image/jpeg"
        ? stripJpegMetadata(rawBytes)
        : detected === "image/png"
          ? stripPngMetadata(rawBytes)
          : stripWebpMetadata(rawBytes);

    if (!stripped) {
      return {
        ok: false,
        code: "CORRUPT_MEDIA",
        message: "Image container could not be parsed safely.",
      };
    }

    const dims =
      detected === "image/jpeg"
        ? parseJpegDimensions(stripped)
        : detected === "image/png"
          ? parsePngDimensions(stripped)
          : parseWebpDimensions(stripped);

    const maxVariantDim =
      variant === "audio_cover"
        ? 512
        : variant === "thumb" || variant === "wall"
          ? MAX_THUMB_DIMENSION
          : variant === "poster"
            ? MAX_POSTER_DIMENSION
            : MAX_IMAGE_DIMENSION;

    if (
      !dims ||
      dims.width < 1 ||
      dims.height < 1 ||
      dims.width > maxVariantDim ||
      dims.height > maxVariantDim ||
      dims.width * dims.height > MAX_IMAGE_PIXELS
    ) {
      return {
        ok: false,
        code: "INVALID_IMAGE_DIMENSIONS",
        message: "Image dimensions are invalid or exceed safe server limits.",
      };
    }

    const sha256 = await sha256Hex(stripped);
    return {
      ok: true,
      bytes: stripped,
      mimeType: detected,
      sizeBytes: stripped.length,
      sha256,
      width: dims.width,
      height: dims.height,
      exifStripped: true,
      metadataSanitized: true,
    };
  }

  // Video & audio: container signature validated; honestly mark metadataSanitized = false
  // because raw container is preserved without server-side ffmpeg re-muxing.
  const finalMime: DetectedMimeType =
    variant === "voice" && detected === "video/webm"
      ? "audio/webm"
      : variant === "voice" && detected === "video/mp4"
        ? "audio/mp4"
        : detected;

  const sha256 = await sha256Hex(rawBytes);
  return {
    ok: true,
    bytes: rawBytes,
    mimeType: finalMime,
    sizeBytes: rawBytes.length,
    sha256,
    exifStripped: false,
    metadataSanitized: false,
  };
}
