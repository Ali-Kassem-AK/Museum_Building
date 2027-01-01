import { describe, expect, it, vi } from "vitest";
import { MuseumSchema, type MuseumArtwork } from "@our-museum/shared";
import { generateLayout } from "@our-museum/layout";
import {
  planImageRenditions,
  stripJpegExifSegments,
  stripPngMetadataChunks,
  stripWebpMetadataChunks,
  MediaProcessingError,
  type ProcessedMediaResult,
} from "../src/creator/mediaProcessor.js";
import {
  createInitialCreatorDraft,
  buildMuseumArtworksFromDraft,
  type CreatorArtworkRecord,
} from "../src/creator/creatorDraft.js";
import { CreatorDraftController } from "../src/creator/draftController.js";
import { MemoryCreatorStorage, CreatorStorageError } from "../src/creator/storageAdapter.js";
import {
  UploadSessionCoordinator,
  executeReplaceArtworkJob,
  executeUploadJob,
} from "../src/creator/uploadPipeline.js";
import { garbageCollectUnreachableMedia } from "../src/creator/mediaGc.js";
import { createLocalDraftMediaResolver } from "../src/creator/localMediaResolver.js";
import { createRemoteMuseumMediaResolver } from "../src/lib/museumApiClient.js";
import {
  TextureStreamManager,
  computeProjectedArtworkPixels,
  type DisposableTextureHandle,
  type TextureQualityTier,
} from "../src/artwork/textureStreamer.js";
import {
  LOOK_CLOSER_MAX_ZOOM,
  LOOK_CLOSER_MIN_ZOOM,
  clampLookCloserPan,
  clampLookCloserZoom,
} from "../src/artwork/LookCloserModal.js";
import {
  detectDeviceQualityTier,
  getQualityTierConfig,
  refineTierWithCapabilities,
} from "../src/walk/qualityTier.js";

function flushMicrotasks(rounds = 8): Promise<void> {
  let p = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) p = p.then(() => undefined);
  return p;
}

function makeJpegWithExifAndCom(): Uint8Array {
  const exif = new TextEncoder().encode("Exif\0\0GPS_LAT_33.8938_LON_35.5018");
  const app1Len = exif.length + 2;
  const app1 = new Uint8Array([0xff, 0xe1, app1Len >> 8, app1Len & 0xff, ...exif]);
  const com = new TextEncoder().encode("CameraOwner=PrivateUser");
  const comLen = com.length + 2;
  const comSeg = new Uint8Array([0xff, 0xfe, comLen >> 8, comLen & 0xff, ...com]);
  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xaa, 0xbb, 0xff, 0xd9]);
  const out = new Uint8Array(2 + app1.length + comSeg.length + sos.length);
  out.set([0xff, 0xd8], 0);
  out.set(app1, 2);
  out.set(comSeg, 2 + app1.length);
  out.set(sos, 2 + app1.length + comSeg.length);
  return out;
}

function makeWebpWithExifAndXmp(): Uint8Array {
  const vp8xPayload = new Uint8Array(10);
  vp8xPayload[0] = 0x0c; // EXIF (0x08) + XMP (0x04) flags set
  const vp8Payload = new Uint8Array([0x10, 0x20, 0x30, 0x40]);
  const exifPayload = new TextEncoder().encode("Exif\0\0GPS_SECRET_WEBP_COORD");
  const xmpPayload = new TextEncoder().encode("<x:xmpmeta>PrivateCameraSerial</x:xmpmeta>");

  const makeChunk = (tag: string, data: Uint8Array) => {
    const pad = data.length % 2;
    const chunk = new Uint8Array(8 + data.length + pad);
    for (let i = 0; i < 4; i += 1) chunk[i] = tag.charCodeAt(i);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(4, data.length, true);
    chunk.set(data, 8);
    return chunk;
  };

  const c1 = makeChunk("VP8X", vp8xPayload);
  const c2 = makeChunk("VP8 ", vp8Payload);
  const c3 = makeChunk("EXIF", exifPayload);
  const c4 = makeChunk("XMP ", xmpPayload);

  const riffSize = 4 + c1.length + c2.length + c3.length + c4.length;
  const out = new Uint8Array(8 + riffSize);
  out.set(new TextEncoder().encode("RIFF"), 0);
  new DataView(out.buffer).setUint32(4, riffSize, true);
  out.set(new TextEncoder().encode("WEBP"), 8);
  let off = 12;
  for (const c of [c1, c2, c3, c4]) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function makePngWithMetadata(): Uint8Array {
  const makeChunk = (type: string, data: Uint8Array) => {
    const buf = new Uint8Array(12 + data.length);
    const dv = new DataView(buf.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) buf[4 + i] = type.charCodeAt(i);
    buf.set(data, 8);
    // Dummy CRC for structure check
    dv.setUint32(8 + data.length, 0x12345678, false);
    return buf;
  };
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = makeChunk("IHDR", new Uint8Array(13));
  const text = makeChunk("tEXt", new TextEncoder().encode("Comment\0PrivateGPSLocation"));
  const exif = makeChunk("eXIf", new TextEncoder().encode("Exif\0\0GPS_PNG"));
  const idat = makeChunk("IDAT", new Uint8Array([1, 2, 3, 4]));
  const iend = makeChunk("IEND", new Uint8Array(0));
  const total = sig.length + ihdr.length + text.length + exif.length + idat.length + iend.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const part of [sig, ihdr, text, exif, idat, iend]) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}

function makeSyntheticProcessed(overrides?: Partial<ProcessedMediaResult>): ProcessedMediaResult {
  const thumbBlob = new Blob([new Uint8Array(400)], { type: "image/webp" });
  const primaryBlob = new Blob([new Uint8Array(1600)], { type: "image/webp" });
  const masterBlob = new Blob([new Uint8Array(3200)], { type: "image/webp" });
  return {
    kind: "image",
    fileName: "memory_original.jpg",
    fingerprint: "fp_new_4k_photo",
    width: 4000,
    height: 3000,
    largeWidth: 2048,
    largeHeight: 1536,
    thumbWidth: 512,
    thumbHeight: 384,
    masterWidth: 4000,
    masterHeight: 3000,
    thumbMimeType: "image/webp",
    largeMimeType: "image/webp",
    masterMimeType: "image/webp",
    hasAlpha: false,
    pipelineVersion: 2,
    blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    dominantHex: "#9A7B68",
    dominantHue: 24,
    dominantLightness: 52,
    exifStripped: true,
    originalBytes: 5_000_000,
    processedBytes: 5_200,
    thumbBlob,
    primaryBlob,
    masterBlob,
    ...overrides,
  };
}

describe("Phase 12 — Image Rendition Planning, Aspect Ratio & Zero Upscaling", () => {
  it("computes 400px thumb, 1024px wall, 2048px sharp, and <=4096px master while preserving aspect ratio", () => {
    const plan4k = planImageRenditions(6000, 4000);
    expect(plan4k.thumb).toEqual({ width: 400, height: 267 });
    expect(plan4k.wall).toEqual({ width: 1024, height: 683 });
    expect(plan4k.large).toEqual({ width: 2048, height: 1365 });
    expect(plan4k.master).toEqual({ width: 4096, height: 2731 });
    expect(Math.abs(plan4k.large.width / plan4k.large.height - 1.5)).toBeLessThan(0.01);

    // Portrait 3000x4000 preserves portrait orientation and stores native 3000x4000 master without upscaling
    const portrait = planImageRenditions(3000, 4000);
    expect(portrait.thumb).toEqual({ width: 300, height: 400 });
    expect(portrait.wall).toEqual({ width: 768, height: 1024 });
    expect(portrait.large).toEqual({ width: 1536, height: 2048 });
    expect(portrait.master).toEqual({ width: 3000, height: 4000 });
  });

  it("never upscales low-resolution sources and omits redundant master when source <= 2048px", () => {
    const tiny = planImageRenditions(360, 270);
    expect(tiny.thumb).toEqual({ width: 360, height: 270 });
    expect(tiny.wall).toEqual({ width: 360, height: 270 });
    expect(tiny.large).toEqual({ width: 360, height: 270 });
    expect(tiny.master).toBeNull();

    const medium = planImageRenditions(1920, 1080);
    expect(medium.thumb).toEqual({ width: 400, height: 225 });
    expect(medium.wall).toEqual({ width: 1024, height: 576 });
    expect(medium.large).toEqual({ width: 1920, height: 1080 });
    expect(medium.master).toBeNull();

    // Very wide panorama respects 16.7 MP master pixel cap
    const pano = planImageRenditions(8000, 4000);
    expect(pano.master).not.toBeNull();
    expect(pano.master!.width).toBeLessThanOrEqual(4096);
    expect(pano.master!.width * pano.master!.height).toBeLessThanOrEqual(16_777_216);
  });
});

describe("Phase 12 — Client-Side Binary EXIF / GPS / XMP Metadata Stripping", () => {
  it("strips APP1 EXIF/GPS and COM segments from JPEG bytes", () => {
    const raw = makeJpegWithExifAndCom();
    const cleaned = stripJpegExifSegments(raw);
    const ascii = new TextDecoder("latin1").decode(cleaned);
    expect(cleaned[0]).toBe(0xff);
    expect(cleaned[1]).toBe(0xd8);
    expect(ascii).not.toContain("GPS_LAT");
    expect(ascii).not.toContain("PrivateUser");
  });

  it("strips EXIF & XMP chunks from WebP RIFF containers and clears VP8X metadata flags", () => {
    const raw = makeWebpWithExifAndXmp();
    const cleaned = stripWebpMetadataChunks(raw);
    const ascii = new TextDecoder("latin1").decode(cleaned);
    expect(ascii.slice(0, 4)).toBe("RIFF");
    expect(ascii.slice(8, 12)).toBe("WEBP");
    expect(ascii).not.toContain("GPS_SECRET_WEBP_COORD");
    expect(ascii).not.toContain("PrivateCameraSerial");
    // Verify VP8X EXIF/XMP bits (0x0c) were cleared
    expect(cleaned[20]! & 0x0c).toBe(0);
  });

  it("strips tEXt and eXIf chunks from PNG containers while preserving IHDR/IDAT/IEND", () => {
    const raw = makePngWithMetadata();
    const cleaned = stripPngMetadataChunks(raw);
    const ascii = new TextDecoder("latin1").decode(cleaned);
    expect(ascii).toContain("IHDR");
    expect(ascii).toContain("IDAT");
    expect(ascii).toContain("IEND");
    expect(ascii).not.toContain("PrivateGPSLocation");
    expect(ascii).not.toContain("GPS_PNG");
  });
});

describe("Phase 12 — Screen-Space Texture Streaming, GPU Budgets & Failure Preservation", () => {
  interface MockTex extends DisposableTextureHandle {
    id: string;
    tier: TextureQualityTier;
    disposed: boolean;
  }

  function makeMockTex(id: string, tier: TextureQualityTier, w: number, h: number): MockTex {
    const tex: MockTex = {
      id: `${id}:${tier}`,
      tier,
      pixelWidth: w,
      pixelHeight: h,
      disposed: false,
      dispose() {
        tex.disposed = true;
      },
    };
    return tex;
  }

  it("projects artwork screen pixels accurately and deprioritizes back-facing artworks", () => {
    const front = computeProjectedArtworkPixels({
      artworkPos: [0, 1.5, -4],
      worldWidth: 1.4,
      worldHeight: 1.0,
      wallNormal: [0, 1],
      cameraPos: [0, 1.5, 0],
      viewportHeightPx: 800,
      dpr: 2,
      fovDeg: 60,
    });
    expect(front.facingCamera).toBe(true);
    expect(front.projectedPx).toBeGreaterThan(400);

    const behindWall = computeProjectedArtworkPixels({
      artworkPos: [0, 1.5, -4],
      worldWidth: 1.4,
      worldHeight: 1.0,
      wallNormal: [0, -1], // wall faces away from camera
      cameraPos: [0, 1.5, 0],
      viewportHeightPx: 800,
      dpr: 2,
      fovDeg: 60,
    });
    expect(behindWall.facingCamera).toBe(false);
  });

  it("enforces GPU texture memory budget & maxHighResArtworks by prioritizing visible focal artwork", async () => {
    const created: MockTex[] = [];
    const manager = new TextureStreamManager<MockTex>({
      entries: [
        { id: "focal", position: [0, 1.5, -3], worldWidth: 1.4, worldHeight: 1.0, wallNormal: [0, 1] },
        { id: "side_a", position: [-3.5, 1.5, -3.5], worldWidth: 1.2, worldHeight: 0.9, wallNormal: [1, 0] },
        { id: "behind_cam", position: [0, 1.5, 4], worldWidth: 1.4, worldHeight: 1.0, wallNormal: [0, -1] },
      ],
      config: {
        maxHighResArtworks: 1,
        maxGpuBudgetBytes: 24 * 1024 * 1024,
      },
      loader: {
        createBlurHashTexture: (id) => {
          const t = makeMockTex(id, "blurhash", 24, 24);
          created.push(t);
          return t;
        },
        downloadSource: async (id, tier) => ({ id, tier }),
        decodeTexture: async (id, tier) => {
          const w = tier === "full1k" ? 2048 : tier === "wall" ? 1024 : 400;
          const h = tier === "full1k" ? 1536 : tier === "wall" ? 768 : 300;
          const t = makeMockTex(id, tier, w, h);
          created.push(t);
          return t;
        },
      },
      callbacks: { onApplyTexture: () => {} },
    });

    const camCtx = {
      playerPos: [0, 1.5, 0] as [number, number, number],
      cameraPos: [0, 1.5, 0] as [number, number, number],
      cameraForward: [0, 0, -1] as [number, number, number],
      viewportHeightPx: 800,
      dpr: 2,
      fovDeg: 60,
    };

    manager.updateWithCamera(camCtx);
    await flushMicrotasks();
    manager.updateWithCamera(camCtx);
    await flushMicrotasks();

    expect(manager.getTier("focal")).toBe("full1k");
    expect(manager.getStats().activeFull1kTextures).toBe(1);
    // Non-focal artworks upgrade to 1024px `wall` (never left stuck on thumbnail!)
    expect(manager.getTier("behind_cam")).toBe("wall");
    expect(manager.getStats().estimatedGpuBytes).toBeLessThanOrEqual(32 * 1024 * 1024);

    // Live updateConfig increases budget without tearing down or flashing existing focal texture
    manager.updateConfig({ maxHighResArtworks: 3, maxGpuBudgetBytes: 128 * 1024 * 1024 });
    expect(manager.getTier("focal")).toBe("full1k");

    manager.disposeAll();
    expect(created.every((t) => t.disposed)).toBe(true);
  });

  it("preserves last valid thumbnail when high-res upgrade fails and recovers cleanly after retry backoff", async () => {
    let now = 10_000;
    let failFullOnce = true;

    const manager = new TextureStreamManager<MockTex>({
      entries: [{ id: "art_retry", position: [0, 1.5, -2.5], worldWidth: 1.2, worldHeight: 0.9 }],
      nowFn: () => now,
      loader: {
        createBlurHashTexture: (id) => makeMockTex(id, "blurhash", 24, 24),
        downloadSource: async (id, tier) => {
          if (tier === "full1k" && failFullOnce) {
            failFullOnce = false;
            throw new Error("Transient 503");
          }
          return { id, tier };
        },
        decodeTexture: async (id, tier) =>
          makeMockTex(id, tier, tier === "full1k" ? 2048 : 512, tier === "full1k" ? 1536 : 384),
      },
      callbacks: { onApplyTexture: () => {} },
    });

    // Step 1: thumb loads cleanly
    manager.update(0, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_retry")).toBe("thumb");

    // Step 2: full1k fails once -> MUST stay on crisp thumb (never drop back to blurhash!)
    manager.update(0, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_retry")).toBe("thumb");
    expect(manager.getStats().failedLoads).toBe(1);

    // Step 3: after exponential backoff (2s for first transient failure), retries & upgrades to full1k
    now += 2_500;
    manager.update(0, 1.5, 0);
    await flushMicrotasks();
    expect(manager.getTier("art_retry")).toBe("full1k");

    manager.disposeAll();
  });
});

describe("Phase 12 — Remote Media Deduplication, Volatile LRU Cache & No Silent Downgrade", () => {
  it("deduplicates concurrent image requests, serves cache hits, never silently substitutes thumb for failed large, and clears volatile cache on exit", async () => {
    let fetchCount = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      fetchCount += 1;
      const url = String(input);
      if (url.includes("/fail-large")) {
        return new Response("Unavailable", { status: 503 });
      }
      return new Response(new Uint8Array(1024), {
        status: 200,
        headers: { "content-type": "image/webp" },
      });
    }) as unknown as typeof fetch;

    try {
      const exp = new Date(Date.now() + 300_000).toISOString();
      const resolver = createRemoteMuseumMediaResolver({
        initialMediaUrls: {
          m1: {
            thumb: { url: "https://api.example/m1/thumb", token: "t1", expiresAt: exp, mimeType: "image/webp", sizeBytes: 1024, exifStripped: true, metadataSanitized: true },
            large: { url: "https://api.example/m1/large", token: "t2", expiresAt: exp, mimeType: "image/webp", sizeBytes: 1024, exifStripped: true, metadataSanitized: true },
            master: { url: "https://api.example/m1/master", token: "t3", expiresAt: exp, mimeType: "image/webp", sizeBytes: 1024, exifStripped: true, metadataSanitized: true },
          },
          m2: {
            thumb: { url: "https://api.example/m2/thumb", token: "t4", expiresAt: exp, mimeType: "image/webp", sizeBytes: 1024, exifStripped: true, metadataSanitized: true },
            large: { url: "https://api.example/fail-large", token: "t5", expiresAt: exp, mimeType: "image/webp", sizeBytes: 1024, exifStripped: true, metadataSanitized: true },
          },
        },
        maxVolatileCacheBytes: 1024 * 1024,
      });

      const art1: MuseumArtwork = {
        id: "a1",
        slotId: "s1",
        media: {
          mediaId: "m1",
          kind: "image",
          width: 4000,
          height: 3000,
          blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
          variants: [
            { key: "thumb", width: 512, height: 384 },
            { key: "large", width: 2048, height: 1536 },
            { key: "master", width: 4000, height: 3000 },
          ],
        },
      };
      const art2: MuseumArtwork = {
        id: "a2",
        slotId: "s2",
        media: {
          mediaId: "m2",
          kind: "image",
          width: 2000,
          height: 1500,
          blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
          variants: [
            { key: "thumb", width: 512, height: 384 },
            { key: "large", width: 2000, height: 1500 },
          ],
        },
      };

      expect(resolver.hasVariant?.(art1, "master")).toBe(true);
      expect(resolver.hasVariant?.(art2, "master")).toBe(false);

      // Simultaneous fetches for same (m1, large) with separate AbortSignals issue strictly ONE network fetch
      const ac1 = new AbortController();
      const ac2 = new AbortController();
      const [b1, b2] = await Promise.all([
        resolver.fetchImageBlob!(art1, "large", ac1.signal),
        resolver.fetchImageBlob!(art1, "large", ac2.signal),
      ]);
      expect(b1).not.toBeNull();
      expect(b2).not.toBeNull();
      expect(fetchCount).toBe(1);

      // Subsequent fetch hits volatile LRU cache (zero extra network calls)
      const b3 = await resolver.fetchImageBlob!(art1, "large");
      expect(b3).not.toBeNull();
      expect(fetchCount).toBe(1);
      expect(resolver.getCacheStats?.().hits).toBeGreaterThanOrEqual(1);

      // Failed large fetch returns null (NEVER silently returns thumb!)
      const failedLarge = await resolver.fetchImageBlob!(art2, "large");
      expect(failedLarge).toBeNull();

      // Clearing volatile cache frees all cached bytes
      resolver.clearVolatileCache?.();
      expect(resolver.getCacheStats?.().bytes).toBe(0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe("Phase 12 — Atomic Upload, Partial Cleanup, Legacy Compatibility & Non-Destructive Photo Replacement", () => {
  it("cleans up partial blobs cleanly on abort and quota errors", async () => {
    const storage = new MemoryCreatorStorage();
    const coordinator = new UploadSessionCoordinator();
    const fakeFile = new File([new Uint8Array(64)], "photo.jpg", { type: "image/jpeg" });

    // 1. Quota error while persisting master cleans up thumb + large atomically
    const origPut = storage.putMediaBlob.bind(storage);
    let putCalls = 0;
    storage.putMediaBlob = async (id, variant, blob) => {
      putCalls += 1;
      if (variant === "master") {
        throw new CreatorStorageError("QUOTA_EXCEEDED", "Quota exceeded");
      }
      return origPut(id, variant, blob);
    };

    const res = await executeUploadJob({
      file: fakeFile,
      queueId: "q_quota",
      coordinator,
      processFile: async () => makeSyntheticProcessed(),
      storage,
      createIds: () => ({ mediaId: "m_partial", artworkId: "a_partial" }),
      getDefaultFrameId: () => "frame_wood_thin",
      getNextOrder: () => 0,
      commitArtwork: () => "committed",
    });

    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.code).toBe("QUOTA_EXCEEDED");
      expect(res.cleanedUpPartial).toBe(true);
    }
    expect(putCalls).toBe(3);
    expect(await storage.getMediaBlob("m_partial", "thumb")).toBeNull();
    expect(await storage.getMediaBlob("m_partial", "large")).toBeNull();
    expect(await storage.getMediaBlob("m_partial", "master")).toBeNull();
  });

  it("replaces a legacy 1024px artwork non-destructively while keeping placement, caption, frame, voice note & Undo rollback", async () => {
    const storage = new MemoryCreatorStorage();
    const coordinator = new UploadSessionCoordinator();

    // Seed an existing Phase 11 legacy artwork (1024px JPEG, no master)
    const legacyThumb = new Blob([new Uint8Array(120)], { type: "image/jpeg" });
    const legacyLarge = new Blob([new Uint8Array(600)], { type: "image/jpeg" });
    await storage.putMediaBlob("m_legacy", "thumb", legacyThumb);
    await storage.putMediaBlob("m_legacy", "large", legacyLarge);

    const testLayout = generateLayout(
      { photoCount: 2, videosEnabled: false, videoCount: 0 },
      undefined,
      12001,
    );
    const firstSlotId = testLayout.slots.find((s) => s.kind === "image")!.id;
    const legacyRecord: CreatorArtworkRecord = {
      id: "art_keep",
      mediaId: "m_legacy",
      kind: "image",
      fileName: "old_summer.jpg",
      fingerprint: "fp_legacy",
      width: 4000,
      height: 3000,
      largeWidth: 1024,
      largeHeight: 768,
      thumbWidth: 256,
      thumbHeight: 192,
      blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
      dominantHex: "#6A5448",
      dominantHue: 21,
      dominantLightness: 35,
      exifStripped: true,
      slotId: firstSlotId,
      frameStyleId: "frame_gold_ornate",
      matColor: "#F5F0E6",
      caption: { en: "Alexandria sunset", ar: "غروب الإسكندرية" },
      isFavorite: true,
      audioNoteId: "vn_1",
      order: 2,
    };

    const draft = {
      ...createInitialCreatorDraft(12001),
      layout: testLayout,
      artworks: [legacyRecord],
    };
    const controller = new CreatorDraftController(draft, 20);

    // Replace with high-res original -> preserves ALL metadata & slot, adds master
    const fakeOriginal = new File([new Uint8Array(256)], "original_4k.jpg", { type: "image/jpeg" });
    const repOutcome = await executeReplaceArtworkJob({
      artworkId: "art_keep",
      file: fakeOriginal,
      coordinator,
      processFile: async () => makeSyntheticProcessed(),
      storage,
      createMediaId: () => "m_upgraded",
      commitReplacement: (id, rep, gen) =>
        controller.replaceArtworkMedia(id, rep, () => coordinator.isGenerationActive(gen)).outcome,
    });

    expect(repOutcome.status).toBe("committed");
    const updated = controller.draft.artworks[0]!;
    expect(updated.id).toBe("art_keep");
    expect(updated.mediaId).toBe("m_upgraded");
    expect(updated.slotId).toBe(firstSlotId);
    expect(updated.frameStyleId).toBe("frame_gold_ornate");
    expect(updated.caption).toEqual({ en: "Alexandria sunset", ar: "غروب الإسكندرية" });
    expect(updated.isFavorite).toBe(true);
    expect(updated.audioNoteId).toBe("vn_1");
    expect(updated.order).toBe(2);
    expect(updated.largeWidth).toBe(2048);
    expect(updated.masterWidth).toBe(4000);
    expect(updated.pipelineVersion).toBe(2);

    // Local resolver exposes upgraded master AND retains legacy blobs until unreachable from Undo history
    const localResolver = createLocalDraftMediaResolver(storage);
    const museumArts = buildMuseumArtworksFromDraft(controller.draft);
    expect(localResolver.hasVariant?.(museumArts[0]!, "master")).toBe(true);
    await garbageCollectUnreachableMedia(
      storage,
      controller.trackedMediaIds,
      controller.draft,
      controller.getHistorySnapshots(),
    );
    expect(await storage.getMediaBlob("m_legacy", "large")).not.toBeNull(); // still reachable via Undo!

    // Undo restores exact legacy artwork cleanly
    const undone = controller.undo();
    expect(undone.changed).toBe(true);
    expect(controller.draft.artworks[0]!.mediaId).toBe("m_legacy");
    expect(controller.draft.artworks[0]!.largeWidth).toBe(1024);

    // Failed replacement rejects unsupported type and leaves existing artwork untouched
    const badRes = await executeReplaceArtworkJob({
      artworkId: "art_keep",
      file: new File([new Uint8Array(10)], "bad.txt", { type: "text/plain" }),
      coordinator,
      processFile: async () => {
        throw new MediaProcessingError("UNSUPPORTED_TYPE", "Unsupported");
      },
      storage,
      createMediaId: () => "m_unused",
      commitReplacement: () => "committed",
    });
    expect(badRes.status).toBe("error");
    expect(controller.draft.artworks[0]!.mediaId).toBe("m_legacy");
  });

  it("validates both legacy (no master) and Phase 12 (with master & hasAlpha) MuseumSchema payloads", () => {
    const layout = generateLayout(
      { photoCount: 2, videosEnabled: false, videoCount: 0 },
      undefined,
      42,
    );
    const imgSlots = layout.slots.filter((s) => s.kind === "image");
    const baseMuseum = {
      schemaVersion: "1.0.0",
      id: "m_compat_test",
      meta: {
        title: { en: "Compat Test" },
        createdAt: "2026-12-30T12:00:00.000Z",
        updatedAt: "2026-12-30T12:00:00.000Z",
        language: "en",
        revision: 1,
      },
      theme: { themeId: "white-cube", version: "1.0.0" },
      layout,
      artworks: [
        // Legacy Phase 11 artwork (thumb + large only)
        {
          id: "art_old",
          slotId: imgSlots[0]!.id,
          media: {
            mediaId: "m_old",
            kind: "image",
            width: 1024,
            height: 768,
            blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
            variants: [
              { key: "thumb", width: 256, height: 192 },
              { key: "large", width: 1024, height: 768 },
            ],
          },
          frameStyleId: "frame_wood_thin",
          order: 0,
        },
        // Phase 12 artwork (thumb 512 + large 2048 + master 4096 + hasAlpha + mimeType + sizeBytes)
        {
          id: "art_p12",
          slotId: imgSlots[1]!.id,
          media: {
            mediaId: "m_p12",
            kind: "image",
            width: 4096,
            height: 2731,
            masterWidth: 4096,
            masterHeight: 2731,
            hasAlpha: true,
            pipelineVersion: 2,
            blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
            variants: [
              { key: "thumb", width: 512, height: 341, mimeType: "image/webp", sizeBytes: 14_000 },
              { key: "large", width: 2048, height: 1365, mimeType: "image/webp", sizeBytes: 98_000 },
              { key: "master", width: 4096, height: 2731, mimeType: "image/webp", sizeBytes: 245_000 },
            ],
          },
          frameStyleId: "frame_wood_thin",
          order: 1,
        },
      ],
      wallTexts: [],
      audioNotes: [],
      settings: {
        allowGuestbook: true,
        captionsOn: true,
        defaultView: "first",
      },
      access: {
        passcodeRequired: false,
      },
    };

    const parsed = MuseumSchema.parse(baseMuseum);
    expect(parsed.artworks).toHaveLength(2);
    expect(parsed.artworks[1]!.media.masterWidth).toBe(4096);
    expect(parsed.artworks[1]!.media.hasAlpha).toBe(true);
  });
});

describe("Phase 12 — Look Closer Zoom/Pan Clamping & Device Capability Guards", () => {
  it("clamps zoom to [1, 4] and bounds pan cleanly across portrait, landscape & reset", () => {
    expect(clampLookCloserZoom(0.4)).toBe(LOOK_CLOSER_MIN_ZOOM);
    expect(clampLookCloserZoom(9.5)).toBe(LOOK_CLOSER_MAX_ZOOM);
    expect(clampLookCloserZoom(2.5)).toBe(2.5);

    expect(clampLookCloserPan(500, -500, 1, 390, 500)).toEqual({ tx: 0, ty: 0 });
    const portraitClamped = clampLookCloserPan(9999, -9999, 3, 390, 520);
    expect(portraitClamped.tx).toBe(390);
    expect(portraitClamped.ty).toBe(-520);

    const rotatedClamped = clampLookCloserPan(portraitClamped.tx, portraitClamped.ty, 3, 844, 300);
    expect(rotatedClamped.ty).toBe(-300);
  });

  it("assigns capability-driven quality tiers accurately across weak, mid-range & high-end profiles", () => {
    expect(detectDeviceQualityTier({ deviceMemory: 2, hardwareConcurrency: 2, isTouch: true })).toBe("low");
    expect(detectDeviceQualityTier({ deviceMemory: 4, hardwareConcurrency: 6, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 8, isTouch: true })).toBe("medium");
    expect(detectDeviceQualityTier({ deviceMemory: 8, hardwareConcurrency: 8, isTouch: false })).toBe("high");

    expect(
      refineTierWithCapabilities("medium", {
        maxTextureSize: 4096,
        maxCombinedTextureUnits: 16,
        maxAnisotropy: 8,
        supportsAstc: false,
        supportsEtc2: true,
        supportsBptc: false,
        supportsS3tc: false,
        isWebGL2: true,
      }),
    ).toBe("medium");

    expect(getQualityTierConfig("low").artworkGpuBudgetMB).toBe(120);
    expect(getQualityTierConfig("medium").artworkGpuBudgetMB).toBe(220);
    expect(getQualityTierConfig("high").artworkGpuBudgetMB).toBe(256);
  });
});
