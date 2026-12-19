import { describe, expect, it } from "vitest";
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_VIDEO_FILE_BYTES,
  MediaProcessingError,
  computeFileFingerprint,
  computeFittedDimensions,
  extractDominantColorFromPixels,
  hasJpegExifOrMetadataSegments,
  stripJpegExifSegments,
  validateMediaFileMeta,
} from "../src/creator/mediaProcessor";
import { MemoryCreatorStorage } from "../src/creator/storageAdapter";
import {
  ACTIVE_CREATOR_DRAFT_ID,
  createInitialCreatorDraft,
  sanitizeLoadedDraft,
} from "../src/creator/creatorDraft";
import { createLocalDraftMediaResolver } from "../src/creator/localMediaResolver";

/**
 * Builds a minimal valid synthetic JPEG byte stream containing SOI, APP0 (JFIF),
 * APP1 (EXIF + GPS coordinates), APP13 (IPTC), COM comment, SOS payload, and EOI.
 */
function buildSyntheticJpegWithExifAndGps(): Uint8Array {
  const ascii = (s: string) => Array.from(s, (ch) => ch.charCodeAt(0));
  const app0Payload = [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const app1Payload = ascii("Exif\0\0GPS_LAT=31.2001N_LON=29.9187E_CAMERA=Phone15");
  const comPayload = ascii("Private GPS comment");
  const sosAndImage = [0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xbb, 0xcc, 0xff, 0xd9];

  const makeSegment = (marker: number, payload: number[]) => {
    const len = payload.length + 2;
    return [0xff, marker, (len >> 8) & 0xff, len & 0xff, ...payload];
  };

  return new Uint8Array([
    0xff,
    0xd8, // SOI
    ...makeSegment(0xe0, app0Payload), // APP0 JFIF (safe, preserved)
    ...makeSegment(0xe1, app1Payload), // APP1 EXIF/GPS (MUST BE STRIPPED)
    ...makeSegment(0xfe, comPayload), // COM metadata (MUST BE STRIPPED)
    ...sosAndImage,
  ]);
}

describe("Phase 4 — Media Validation, Compression Sizing & EXIF/GPS Stripping", () => {
  it("validates image and video types and rejects oversized, empty, or unsupported files", () => {
    expect(validateMediaFileMeta({ name: "photo.jpg", size: 1024, type: "image/jpeg" })).toBe("image");
    expect(validateMediaFileMeta({ name: "pic.webp", size: 5000, type: "image/webp" })).toBe("image");
    expect(validateMediaFileMeta({ name: "clip.mp4", size: 2048, type: "video/mp4" })).toBe("video");
    expect(validateMediaFileMeta({ name: "clip.webm", size: 2048, type: "video/webm" })).toBe("video");

    expect(() =>
      validateMediaFileMeta({ name: "doc.pdf", size: 1024, type: "application/pdf" }),
    ).toThrow(MediaProcessingError);

    // QuickTime .mov is explicitly rejected with UNSUPPORTED_VIDEO_CODEC (never silently accepted!)
    try {
      validateMediaFileMeta({ name: "iphone_clip.mov", size: 2048, type: "video/quicktime" });
      expect.unreachable("Should reject QuickTime .mov");
    } catch (err) {
      expect(err).toBeInstanceOf(MediaProcessingError);
      expect((err as MediaProcessingError).code).toBe("UNSUPPORTED_VIDEO_CODEC");
    }

    try {
      validateMediaFileMeta({ name: "huge.jpg", size: MAX_IMAGE_FILE_BYTES + 1, type: "image/jpeg" });
      expect.unreachable("Should reject oversized image");
    } catch (err) {
      expect(err).toBeInstanceOf(MediaProcessingError);
      expect((err as MediaProcessingError).code).toBe("FILE_TOO_LARGE");
    }

    try {
      validateMediaFileMeta({ name: "huge.mp4", size: MAX_VIDEO_FILE_BYTES + 1, type: "video/mp4" });
      expect.unreachable("Should reject oversized video");
    } catch (err) {
      expect((err as MediaProcessingError).code).toBe("FILE_TOO_LARGE");
    }

    try {
      validateMediaFileMeta({ name: "empty.png", size: 0, type: "image/png" });
      expect.unreachable("Should reject empty file");
    } catch (err) {
      expect((err as MediaProcessingError).code).toBe("DECODE_FAILED");
    }
  });

  it("strips EXIF, GPS coordinates, and COM metadata segments cleanly while preserving JPEG stream", () => {
    const rawWithExif = buildSyntheticJpegWithExifAndGps();
    expect(hasJpegExifOrMetadataSegments(rawWithExif)).toBe(true);

    const rawText = new TextDecoder().decode(rawWithExif);
    expect(rawText).toContain("GPS_LAT=31.2001N");
    expect(rawText).toContain("Private GPS comment");

    const stripped = stripJpegExifSegments(rawWithExif);
    expect(hasJpegExifOrMetadataSegments(stripped)).toBe(false);

    const strippedText = new TextDecoder().decode(stripped);
    expect(strippedText).not.toContain("Exif");
    expect(strippedText).not.toContain("GPS_LAT");
    expect(strippedText).not.toContain("Private GPS comment");

    // SOI (FF D8), JFIF APP0 (FF E0), SOS (FF DA), and EOI (FF D9) remain intact
    expect(stripped[0]).toBe(0xff);
    expect(stripped[1]).toBe(0xd8);
    expect(stripped[2]).toBe(0xff);
    expect(stripped[3]).toBe(0xe0);
    expect(stripped[stripped.length - 2]).toBe(0xff);
    expect(stripped[stripped.length - 1]).toBe(0xd9);
  });

  it("computes fitted thumbnail and 1K dimensions preserving aspect ratio with zero upscaling", () => {
    expect(computeFittedDimensions(4032, 3024, 1024)).toEqual({ width: 1024, height: 768 });
    expect(computeFittedDimensions(3024, 4032, 256)).toEqual({ width: 192, height: 256 });
    expect(computeFittedDimensions(500, 500, 1024)).toEqual({ width: 500, height: 500 });
  });

  it("extracts deterministic dominant hex, hue, and lightness plus duplicate file fingerprints", () => {
    const redPixels = new Uint8ClampedArray([240, 30, 30, 255, 240, 30, 30, 255]);
    const bluePixels = new Uint8ClampedArray([30, 60, 235, 255, 30, 60, 235, 255]);

    const red = extractDominantColorFromPixels(redPixels);
    const blue = extractDominantColorFromPixels(bluePixels);

    expect(red.hex).toBe("#f01e1e");
    expect(red.hue).toBeLessThan(15);
    expect(blue.hue).toBeGreaterThan(200);
    expect(blue.hue).toBeLessThan(260);

    const fp1 = computeFileFingerprint({ name: "IMG_01.JPG", size: 4200, lastModified: 1700000, type: "image/jpeg" });
    const fp2 = computeFileFingerprint({ name: "img_01.jpg", size: 4200, lastModified: 1700000, type: "image/jpeg" });
    const fp3 = computeFileFingerprint({ name: "img_02.jpg", size: 4200, lastModified: 1700000, type: "image/jpeg" });
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);
  });
});

describe("Phase 4 — Local Storage Adapter, Persistence & Draft Recovery", () => {
  it("persists drafts and media Blobs, cleans up deleted media, and recovers safely from corrupt data", async () => {
    const storage = new MemoryCreatorStorage();
    const draft = createInitialCreatorDraft(202655);
    draft.purposeText = "Anniversary museum for us";
    draft.title = "Our Memories";

    await storage.saveDraft(ACTIVE_CREATOR_DRAFT_ID, draft);
    const loaded = sanitizeLoadedDraft(await storage.loadDraft(ACTIVE_CREATOR_DRAFT_ID));
    expect(loaded).not.toBeNull();
    expect(loaded?.purposeText).toBe("Anniversary museum for us");
    expect(loaded?.title).toBe("Our Memories");

    // Store & retrieve media blobs
    const thumbBlob = new Blob(["thumb-bytes"], { type: "image/jpeg" });
    const largeBlob = new Blob(["large-bytes"], { type: "image/jpeg" });
    await storage.putMediaBlob("m_1", "thumb", thumbBlob);
    await storage.putMediaBlob("m_1", "large", largeBlob);
    expect((await storage.getMediaBlob("m_1", "thumb"))?.size).toBe(thumbBlob.size);
    expect((await storage.getMediaBlob("m_1", "large"))?.size).toBe(largeBlob.size);

    // Cleanup removes all variants for m_1
    await storage.deleteMediaBlobs("m_1");
    expect(await storage.getMediaBlob("m_1", "thumb")).toBeNull();
    expect(await storage.getMediaBlob("m_1", "large")).toBeNull();
    expect(storage.getBlobCount()).toBe(0);

    // Corrupt / partial draft payloads return null or safely sanitized defaults without throwing
    expect(sanitizeLoadedDraft(null)).toBeNull();
    expect(sanitizeLoadedDraft("corrupt-string")).toBeNull();
    expect(sanitizeLoadedDraft({ id: "x", draftVersion: 999 })).toBeNull();

    const partial = sanitizeLoadedDraft({
      id: ACTIVE_CREATOR_DRAFT_ID,
      draftVersion: 1,
      currentStep: "invalid-step-name",
      artworks: [null, { broken: true }],
    });
    expect(partial).not.toBeNull();
    expect(partial?.currentStep).toBe("purpose");
    expect(partial?.artworks).toEqual([]);
  });

  it("wires local media resolver cleanly to CreatorStorageAdapter", async () => {
    const storage = new MemoryCreatorStorage();
    const voiceBlob = new Blob(["voice-audio"], { type: "audio/webm" });
    await storage.putMediaBlob("vm_1", "voice", voiceBlob);

    const resolver = createLocalDraftMediaResolver(storage, { vn_1: "vm_1" });
    // In Node without document, loadImageCanvas returns null safely
    const canvas = await resolver.loadImageCanvas(
      {
        id: "a1",
        slotId: "s1",
        media: { mediaId: "m1", kind: "image", width: 800, height: 600 },
      },
      "thumb",
    );
    expect(canvas).toBeNull();

    // Missing video returns null safely
    const vidUrl = await resolver.loadVideoUrl({
      id: "v1",
      slotId: "sv1",
      media: { mediaId: "mv1", kind: "video", width: 1280, height: 720 },
    });
    expect(vidUrl).toBeNull();
  });
});
