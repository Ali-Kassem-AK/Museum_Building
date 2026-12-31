import {
  AUDIO_COVER_SIZE_PX,
  MAX_AUDIO_COVER_BYTES,
  MAX_SONG_BYTES,
  sanitizeSongArtist,
  sanitizeSongTitle,
  type MusicMimeType,
} from "@our-museum/shared";

/**
 * Pure browser-side audio metadata, SHA-256, duration, and cover-art extractor.
 * Zero external dependencies: parses ID3v2.2/2.3/2.4 + ID3v1 (MP3) and ISO BMFF `ilst` (M4A/MP4),
 * measures duration via `<audio preload="metadata">`, and resizes embedded cover art to
 * 256×256 JPEG (center-cropped).
 */

export type SongFileValidationError =
  | "TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "READ_FAILED";

export interface ExtractedSongMetadata {
  title: string;
  artist: string;
  durationSec: number;
  sizeBytes: number;
  mimeType: MusicMimeType;
  sha256: string;
  coverBlob: Blob | null;
}

function asciiAt(bytes: Uint8Array, offset: number, len: number): string {
  let out = "";
  const end = Math.min(bytes.length, offset + len);
  for (let i = offset; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function readSynchsafe32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! & 0x7f) << 21) |
    ((bytes[offset + 1]! & 0x7f) << 14) |
    ((bytes[offset + 2]! & 0x7f) << 7) |
    (bytes[offset + 3]! & 0x7f)
  );
}

/**
 * Detects real audio MIME type from binary magic bytes (MP3, M4A/MP4 audio, raw ADTS/ADIF AAC).
 */
export function detectAudioFileMime(
  bytes: Uint8Array,
  declaredMime?: string,
  fileName?: string,
): MusicMimeType | null {
  if (bytes.length < 12) return null;
  const lowerName = (fileName ?? "").toLowerCase();
  const lowerMime = (declaredMime ?? "").toLowerCase();

  // ISO BMFF (M4A / MP4 audio): bytes[4..8] === "ftyp"
  if (asciiAt(bytes, 4, 4) === "ftyp") {
    const brand = asciiAt(bytes, 8, 4).toLowerCase();
    if (brand === "qt  ") return null;
    if (
      brand === "m4a " ||
      brand === "m4b " ||
      lowerMime.includes("mp4") ||
      lowerMime.includes("m4a") ||
      lowerName.endsWith(".m4a")
    ) {
      return "audio/mp4";
    }
    return "audio/mp4";
  }

  // ADIF raw AAC
  if (asciiAt(bytes, 0, 4) === "ADIF") {
    return "audio/aac";
  }

  // ID3v2 header
  if (
    asciiAt(bytes, 0, 3) === "ID3" &&
    bytes[3]! <= 4 &&
    (bytes[6]! & 0x80) === 0 &&
    (bytes[7]! & 0x80) === 0 &&
    (bytes[8]! & 0x80) === 0 &&
    (bytes[9]! & 0x80) === 0
  ) {
    if (lowerMime === "audio/aac" || lowerName.endsWith(".aac")) {
      const id3End = 10 + readSynchsafe32(bytes, 6);
      if (
        id3End + 4 <= bytes.length &&
        bytes[id3End] === 0xff &&
        (bytes[id3End + 1]! & 0xf6) === 0xf0
      ) {
        return "audio/aac";
      }
    }
    return "audio/mpeg";
  }

  // Raw ADTS AAC sync
  if (bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0) {
    const srIdx = (bytes[2]! >> 2) & 0x0f;
    if (srIdx <= 12) {
      return "audio/aac";
    }
  }

  // Raw MP3 frame sync (MPEG 1/2/2.5 Layer III)
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    const ver = (bytes[1]! >> 3) & 0x03;
    const layer = (bytes[1]! >> 1) & 0x03;
    const br = (bytes[2]! >> 4) & 0x0f;
    const sr = (bytes[2]! >> 2) & 0x03;
    if (ver !== 1 && layer === 1 && br !== 0x0f && sr !== 0x03) {
      return "audio/mpeg";
    }
  }

  return null;
}

function decodeTextFrame(encoding: number, payload: Uint8Array): string {
  if (payload.length === 0) return "";
  try {
    if (encoding === 0) {
      // ISO-8859-1
      let s = "";
      for (let i = 0; i < payload.length; i += 1) {
        const b = payload[i]!;
        if (b === 0) break;
        s += String.fromCharCode(b);
      }
      return s.trim();
    }
    if (encoding === 1) {
      // UTF-16 with BOM
      let isBe = false;
      let start = 0;
      if (payload.length >= 2 && payload[0] === 0xfe && payload[1] === 0xff) {
        isBe = true;
        start = 2;
      } else if (payload.length >= 2 && payload[0] === 0xff && payload[1] === 0xfe) {
        isBe = false;
        start = 2;
      }
      const decoder = new TextDecoder(isBe ? "utf-16be" : "utf-16le");
      return decoder.decode(payload.subarray(start)).replace(/\0+$/g, "").trim();
    }
    if (encoding === 2) {
      return new TextDecoder("utf-16be").decode(payload).replace(/\0+$/g, "").trim();
    }
    // UTF-8
    return new TextDecoder("utf-8").decode(payload).replace(/\0+$/g, "").trim();
  } catch {
    return "";
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, doubleZero: boolean): number {
  if (doubleZero) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i += 1) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

function removeUnsync(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let w = 0;
  for (let r = 0; r < bytes.length; r += 1) {
    out[w++] = bytes[r]!;
    if (bytes[r] === 0xff && r + 1 < bytes.length && bytes[r + 1] === 0x00) {
      r += 1;
    }
  }
  return out.subarray(0, w);
}

interface ParsedTags {
  title?: string;
  artist?: string;
  coverBytes?: Uint8Array;
  coverMime?: string;
}

/**
 * Parses ID3v2.2 / ID3v2.3 / ID3v2.4 tags and ID3v1 fallback from an MP3 buffer.
 */
export function parseId3Tags(bytes: Uint8Array): ParsedTags {
  const out: ParsedTags = {};

  if (bytes.length >= 10 && asciiAt(bytes, 0, 3) === "ID3") {
    const major = bytes[3]!;
    const flags = bytes[5]!;
    const tagSize = readSynchsafe32(bytes, 6);
    const unsyncAll = (flags & 0x80) !== 0;
    let body = bytes.subarray(10, Math.min(bytes.length, 10 + tagSize));
    if (unsyncAll && major < 4) {
      body = removeUnsync(body);
    }

    let pos = 0;
    // Skip extended header if present (bit 6 = 0x40)
    if ((flags & 0x40) !== 0 && body.length >= 4) {
      const extSize = major >= 4 ? readSynchsafe32(body, 0) : readUint32BE(body, 0) + 4;
      if (extSize > 0 && extSize < body.length) {
        pos = extSize;
      }
    }

    if (major === 2) {
      // ID3v2.2: 3-byte ID + 3-byte big-endian size
      while (pos + 6 <= body.length) {
        if (body[pos] === 0) break;
        const id = asciiAt(body, pos, 3);
        const frameSize = (body[pos + 3]! << 16) | (body[pos + 4]! << 8) | body[pos + 5]!;
        pos += 6;
        if (frameSize <= 0 || pos + frameSize > body.length) break;
        const frame = body.subarray(pos, pos + frameSize);
        pos += frameSize;

        if (id === "TT2" && !out.title && frame.length > 1) {
          out.title = decodeTextFrame(frame[0]!, frame.subarray(1));
        } else if (id === "TP1" && !out.artist && frame.length > 1) {
          out.artist = decodeTextFrame(frame[0]!, frame.subarray(1));
        } else if (id === "PIC" && !out.coverBytes && frame.length > 6) {
          const enc = frame[0]!;
          const fmt = asciiAt(frame, 1, 3).toUpperCase();
          const doubleZero = enc === 1 || enc === 2;
          const descEnd = findNullTerminator(frame, 5, doubleZero);
          const imgStart = descEnd + (doubleZero ? 2 : 1);
          if (imgStart < frame.length) {
            out.coverBytes = frame.subarray(imgStart);
            out.coverMime = fmt === "PNG" ? "image/png" : "image/jpeg";
          }
        }
      }
    } else if (major === 3 || major === 4) {
      // ID3v2.3 / ID3v2.4: 4-byte ID + 4-byte size + 2-byte flags
      while (pos + 10 <= body.length) {
        if (body[pos] === 0) break;
        const id = asciiAt(body, pos, 4);
        const frameSize = major === 4 ? readSynchsafe32(body, pos + 4) : readUint32BE(body, pos + 4);
        const frameFlags2 = body[pos + 9]!;
        pos += 10;
        if (frameSize <= 0 || pos + frameSize > body.length) break;
        let frame = body.subarray(pos, pos + frameSize);
        pos += frameSize;
        if (major === 4 && (frameFlags2 & 0x02) !== 0) {
          frame = removeUnsync(frame);
        }
        if (major === 4 && (frameFlags2 & 0x01) !== 0 && frame.length > 4) {
          frame = frame.subarray(4); // skip data length indicator
        }

        if (id === "TIT2" && !out.title && frame.length > 1) {
          out.title = decodeTextFrame(frame[0]!, frame.subarray(1));
        } else if (id === "TPE1" && !out.artist && frame.length > 1) {
          out.artist = decodeTextFrame(frame[0]!, frame.subarray(1));
        } else if (id === "APIC" && !out.coverBytes && frame.length > 4) {
          const enc = frame[0]!;
          const mimeEnd = findNullTerminator(frame, 1, false);
          const mime = asciiAt(frame, 1, mimeEnd - 1).trim().toLowerCase() || "image/jpeg";
          const doubleZero = enc === 1 || enc === 2;
          const descStart = mimeEnd + 2; // skip null + picture type byte
          if (descStart < frame.length) {
            const descEnd = findNullTerminator(frame, descStart, doubleZero);
            const imgStart = descEnd + (doubleZero ? 2 : 1);
            if (imgStart < frame.length) {
              out.coverBytes = frame.subarray(imgStart);
              out.coverMime = mime.includes("png") ? "image/png" : "image/jpeg";
            }
          }
        }
      }
    }
  }

  // ID3v1 fallback at last 128 bytes
  if ((!out.title || !out.artist) && bytes.length >= 128) {
    const start = bytes.length - 128;
    if (asciiAt(bytes, start, 3) === "TAG") {
      if (!out.title) {
        const rawTitle = decodeTextFrame(0, bytes.subarray(start + 3, start + 33));
        if (rawTitle) out.title = rawTitle;
      }
      if (!out.artist) {
        const rawArtist = decodeTextFrame(0, bytes.subarray(start + 33, start + 63));
        if (rawArtist) out.artist = rawArtist;
      }
    }
  }

  return out;
}

/**
 * Parses M4A / MP4 ISO BMFF metadata (`moov -> udta -> meta -> ilst`: `©nam`, `©ART`, `covr`).
 */
export function parseMp4Tags(bytes: Uint8Array): ParsedTags {
  const out: ParsedTags = {};

  const walkBoxes = (start: number, end: number, path: string[]) => {
    let offset = start;
    while (offset + 8 <= end) {
      let boxSize = readUint32BE(bytes, offset);
      const boxType = asciiAt(bytes, offset + 4, 4);
      let headerLen = 8;
      if (boxSize === 1 && offset + 16 <= end) {
        // 64-bit extended size (low 32 bits sufficient for <= 30 MB files)
        const hi = readUint32BE(bytes, offset + 8);
        const lo = readUint32BE(bytes, offset + 12);
        boxSize = hi * 4294967296 + lo;
        headerLen = 16;
      } else if (boxSize === 0) {
        boxSize = end - offset;
      }
      if (boxSize < headerLen || offset + boxSize > end) break;

      const contentStart = offset + headerLen;
      const contentEnd = offset + boxSize;

      if (boxType === "moov" || boxType === "udta" || boxType === "ilst") {
        walkBoxes(contentStart, contentEnd, [...path, boxType]);
      } else if (boxType === "meta" && contentStart + 4 <= contentEnd) {
        // FullBox: 4-byte version+flags before child atoms
        walkBoxes(contentStart + 4, contentEnd, [...path, boxType]);
      } else if (path[path.length - 1] === "ilst") {
        // Inside ilst: look for `data` child atom (16-byte header: 4 size, 4 'data', 4 type, 4 locale)
        let childOff = contentStart;
        while (childOff + 16 <= contentEnd) {
          const cSize = readUint32BE(bytes, childOff);
          const cType = asciiAt(bytes, childOff + 4, 4);
          if (cSize < 16 || childOff + cSize > contentEnd) break;
          if (cType === "data") {
            const dataIndicator = readUint32BE(bytes, childOff + 8);
            const payload = bytes.subarray(childOff + 16, childOff + cSize);
            if (boxType === "\xa9nam" && !out.title) {
              out.title = new TextDecoder("utf-8").decode(payload).trim();
            } else if (boxType === "\xa9ART" && !out.artist) {
              out.artist = new TextDecoder("utf-8").decode(payload).trim();
            } else if (boxType === "covr" && !out.coverBytes && payload.length > 16) {
              out.coverBytes = payload;
              out.coverMime = dataIndicator === 14 ? "image/png" : "image/jpeg";
            }
          }
          childOff += cSize;
        }
      }

      offset = contentEnd;
    }
  };

  walkBoxes(0, bytes.length, []);
  return out;
}

/**
 * Computes lowercase hex SHA-256 of raw bytes using Web Crypto.
 */
export async function computeFileSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Resizes embedded cover image bytes to a 256×256 JPEG Blob (center-cropped cover fit).
 */
export async function resizeCoverTo256Jpeg(
  coverBytes: Uint8Array,
  coverMime = "image/jpeg",
): Promise<Blob | null> {
  if (typeof document === "undefined" || coverBytes.length < 16) return null;
  const copy = new Uint8Array(coverBytes.byteLength);
  copy.set(coverBytes);
  const srcBlob = new Blob([copy.buffer], { type: coverMime });
  const url = URL.createObjectURL(srcBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("cover_decode_failed"));
      el.src = url;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < 1 || h < 1) return null;

    const canvas = document.createElement("canvas");
    canvas.width = AUDIO_COVER_SIZE_PX;
    canvas.height = AUDIO_COVER_SIZE_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Center-crop square cover fit
    const side = Math.min(w, h);
    const sx = Math.floor((w - side) / 2);
    const sy = Math.floor((h - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AUDIO_COVER_SIZE_PX, AUDIO_COVER_SIZE_PX);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.86);
    });
    if (!blob || blob.size === 0 || blob.size > MAX_AUDIO_COVER_BYTES) return null;
    return blob;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Probes audio duration in seconds via a temporary detached `<audio preload="metadata">` element.
 */
export async function probeAudioDurationSec(file: Blob): Promise<number> {
  if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    return 0;
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve) => {
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      let settled = false;
      const done = (sec: number) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        audio.removeAttribute("src");
        try {
          audio.load();
        } catch {
          // Ignore
        }
        resolve(Number.isFinite(sec) && sec > 0 ? Number(sec.toFixed(2)) : 0);
      };
      const timer = window.setTimeout(() => done(0), 6_000);
      audio.onloadedmetadata = () => done(audio.duration);
      audio.onerror = () => done(0);
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Validates an audio `File`, hashes it (SHA-256), reads ID3/MP4 title/artist/cover,
 * resizes embedded cover art to 256×256 JPEG, and measures duration.
 */
export async function extractSongMetadata(
  file: File,
): Promise<
  | { ok: true; metadata: ExtractedSongMetadata }
  | { ok: false; error: SongFileValidationError }
> {
  if (file.size <= 0) {
    return { ok: false, error: "UNSUPPORTED_FORMAT" };
  }
  if (file.size > MAX_SONG_BYTES) {
    return { ok: false, error: "TOO_LARGE" };
  }

  let buf: ArrayBuffer;
  try {
    buf = await file.arrayBuffer();
  } catch {
    return { ok: false, error: "READ_FAILED" };
  }
  const bytes = new Uint8Array(buf);
  const mimeType = detectAudioFileMime(bytes, file.type, file.name);
  if (!mimeType) {
    return { ok: false, error: "UNSUPPORTED_FORMAT" };
  }

  const tags: ParsedTags =
    mimeType === "audio/mp4" ? parseMp4Tags(bytes) : parseId3Tags(bytes);

  const [sha256, durationSec, coverBlob] = await Promise.all([
    computeFileSha256Hex(bytes),
    probeAudioDurationSec(file),
    tags.coverBytes ? resizeCoverTo256Jpeg(tags.coverBytes, tags.coverMime) : Promise.resolve(null),
  ]);

  return {
    ok: true,
    metadata: {
      title: sanitizeSongTitle(tags.title, file.name),
      artist: sanitizeSongArtist(tags.artist),
      durationSec,
      sizeBytes: file.size,
      mimeType,
      sha256,
      coverBlob,
    },
  };
}
