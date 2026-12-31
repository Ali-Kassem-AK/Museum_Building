import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { formatUploadMb } from "@our-museum/shared";
import {
  CompactUploadPanel,
  StepShare,
  formatAllUploadedText,
  formatNotSavedText,
  formatToggleFailedFilesText,
} from "../src/creator/components/StepShare.js";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
  type CreatorArtworkRecord,
  type CreatorDraft,
  type CreatorVoiceNoteRecord,
} from "../src/creator/creatorDraft.js";
import type {
  CreatorStorageAdapter,
  MediaBlobVariantKey,
} from "../src/creator/storageAdapter.js";
import {
  MuseumApiError,
  UploadPartialFailureError,
  publishCreatorMuseum,
  type PublishUploadProgress,
} from "../src/lib/museumApiClient.js";

function createTestStorage(): CreatorStorageAdapter {
  const drafts = new Map<string, unknown>();
  const blobs = new Map<string, Blob>();
  return {
    persistenceMode: "persistent",
    async loadDraft<T>(id: string) {
      return (drafts.get(id) as T) ?? null;
    },
    async saveDraft<T>(id: string, draft: T) {
      drafts.set(id, draft);
    },
    async deleteDraft(id: string) {
      drafts.delete(id);
    },
    async putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob) {
      blobs.set(`${mediaId}:${variant}`, blob);
    },
    async getMediaBlob(mediaId: string, variant: MediaBlobVariantKey) {
      return blobs.get(`${mediaId}:${variant}`) ?? null;
    },
    async deleteMediaBlobs(mediaId: string) {
      for (const k of Array.from(blobs.keys())) {
        if (k.startsWith(`${mediaId}:`)) blobs.delete(k);
      }
    },
    async listMediaIds() {
      return Array.from(new Set(Array.from(blobs.keys()).map((k) => k.split(":")[0]!)));
    },
    async clearAll() {
      drafts.clear();
      blobs.clear();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function makeDraftWithPhoto(mediaId = "med_photo_1"): {
  draft: CreatorDraft;
  storage: CreatorStorageAdapter;
} {
  const lres = validateAndGenerateDraftLayout("1", false, "0", "grand-gallery", 42);
  if (!lres.ok) throw new Error("Layout failed");
  const layout = lres.layout;
  const slotId = layout.slots.find((s) => s.kind === "image" || s.kind === "any")!.id;
  const draft: CreatorDraft = {
    ...createInitialCreatorDraft(42),
    title: "Compact Panel Test",
    layout,
    artworks: [
      {
        id: "art_1",
        mediaId,
        kind: "image",
        fileName: "sunny.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 400_000,
        width: 1600,
        height: 1200,
        aspect: 4 / 3,
        thumbWidth: 512,
        thumbHeight: 384,
        largeWidth: 1600,
        largeHeight: 1200,
        blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
        dominantHex: "#e67397",
        dominantHue: 340,
        dominantLightness: 68,
        exifStripped: true,
        caption: "Sunny walk",
        frameStyleId: "frame_gold_ornate",
        slotId,
        favorite: false,
        order: 0,
        addedAt: "2026-12-30T10:00:00.000Z",
      },
    ],
  };
  const storage = createTestStorage();
  return { draft, storage };
}

/**
 * Builds a valid MuseumSchema-compliant draft with 900 total media files:
 * 500 artworks + 400 attached audioNotes = 900 distinct uploadable files!
 */
async function makeDraftWith900Files(): Promise<{
  draft: CreatorDraft;
  storage: CreatorStorageAdapter;
}> {
  const lres = validateAndGenerateDraftLayout("500", false, "0", "grand-gallery", 77);
  if (!lres.ok) throw new Error("500-photo layout failed");
  const layout = lres.layout;
  const imageSlots = layout.slots.filter((s) => s.kind === "image" || s.kind === "any");
  expect(imageSlots.length).toBeGreaterThanOrEqual(500);

  const storage = createTestStorage();
  const smallThumb = new Blob([new Uint8Array(500)], { type: "image/jpeg" });
  const smallLarge = new Blob([new Uint8Array(1500)], { type: "image/jpeg" });
  const smallVoice = new Blob([new Uint8Array(1000)], { type: "audio/webm" });

  const artworks: CreatorArtworkRecord[] = [];
  const voiceNotes: Record<string, CreatorVoiceNoteRecord> = {};

  for (let i = 0; i < 500; i += 1) {
    const mediaId = `m_img_${String(i).padStart(3, "0")}`;
    const artId = `art_${String(i).padStart(3, "0")}`;
    artworks.push({
      id: artId,
      mediaId,
      kind: "image",
      fileName: `photo-${String(i + 1).padStart(3, "0")}.jpg`,
      mimeType: "image/jpeg",
      sizeBytes: 2000,
      width: 640,
      height: 480,
      aspect: 4 / 3,
      thumbWidth: 256,
      thumbHeight: 192,
      largeWidth: 640,
      largeHeight: 480,
      blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
      dominantHex: "#8e2f2f",
      dominantHue: 0,
      dominantLightness: 40,
      exifStripped: true,
      caption: "",
      frameStyleId: "frame_wood_thin",
      slotId: imageSlots[i]!.id,
      favorite: false,
      order: i,
      addedAt: "2026-12-31T10:00:00.000Z",
    });
    await storage.putMediaBlob(mediaId, "thumb", smallThumb);
    await storage.putMediaBlob(mediaId, "large", smallLarge);

    if (i < 400) {
      const noteId = `vn_${String(i).padStart(3, "0")}`;
      const voiceMediaId = `m_aud_${String(i).padStart(3, "0")}`;
      voiceNotes[noteId] = {
        id: noteId,
        artworkId: artId,
        mediaId: voiceMediaId,
        durationSec: 8,
        createdAt: "2026-12-31T10:00:00.000Z",
      };
      await storage.putMediaBlob(voiceMediaId, "voice", smallVoice);
    }
  }

  const draft: CreatorDraft = {
    ...createInitialCreatorDraft(77),
    title: "900 Files Museum",
    layout,
    artworks,
    voiceNotes,
  };
  return { draft, storage };
}

describe("Compact Upload Panel, 1-File & 900-File Concurrency, Failures, Retry & Cancel", () => {
  it("renders ONE compact panel with zero filenames/per-file bars while uploading, proper singular/plural in EN & AR, and zero storage capacity copy", () => {
    expect(formatUploadMb(34_200_000, 540_000_000)).toBe("34.2 MB");
    expect(formatUploadMb(540_000_000, 540_000_000)).toBe("540.0 MB");

    // Plural forms check across EN & AR (1, 2, 3, 12, 200, 900)
    expect(formatAllUploadedText("en", 1)).toBe("1 file uploaded");
    expect(formatAllUploadedText("en", 200)).toBe("All 200 files uploaded");
    expect(formatAllUploadedText("en", 900)).toBe("All 900 files uploaded");
    expect(formatAllUploadedText("ar", 1)).toBe("تم رفع ملف واحد");
    expect(formatAllUploadedText("ar", 2)).toBe("تم رفع ملفَين");
    expect(formatAllUploadedText("ar", 3)).toBe("تم رفع 3 ملفات بالكامل");
    expect(formatAllUploadedText("ar", 12)).toBe("تم رفع 12 ملفًا بالكامل");
    expect(formatAllUploadedText("ar", 200)).toBe("تم رفع 200 ملف بالكامل");

    expect(formatNotSavedText("en", 1)).toBe(
      "Your museum wasn't saved yet because 1 file failed to upload.",
    );
    expect(formatNotSavedText("en", 3)).toBe(
      "Your museum wasn't saved yet because 3 files failed to upload.",
    );
    expect(formatNotSavedText("ar", 1)).toBe("لم يُحفظ متحفك بعد لأن رفع ملف واحد فشل.");
    expect(formatNotSavedText("ar", 3)).toBe("لم يُحفظ متحفك بعد لأن رفع 3 ملفات فشل.");

    expect(formatToggleFailedFilesText("en", 1, false)).toBe("Show failed file");
    expect(formatToggleFailedFilesText("en", 3, false)).toBe("Show failed files");
    expect(formatToggleFailedFilesText("ar", 1, false)).toBe("عرض الملف الفاشل");
    expect(formatToggleFailedFilesText("ar", 2, false)).toBe("عرض الملفَين الفاشلَين");
    expect(formatToggleFailedFilesText("ar", 3, false)).toBe("عرض الملفات الفاشلة");

    // Uploading state: ONE bar, exact labels, ZERO filenames, ZERO storage capacity words
    const uploadingProgress: PublishUploadProgress = {
      phase: "uploading",
      uploadedFiles: 12,
      totalFiles: 200,
      failedCount: 0,
      bytesSent: 34_200_000,
      totalBytes: 540_000_000,
      percent: 6,
      failedFiles: [],
    };

    const enUploading = renderToStaticMarkup(
      <CompactUploadPanel locale="en" progress={uploadingProgress} onCancel={() => {}} />,
    );
    expect(enUploading).toContain("Uploading your files");
    expect(enUploading).toContain("12 of 200 uploaded");
    expect(enUploading).toContain("6%");
    expect(enUploading.replace(/<[^>]+>/g, "")).toContain("34.2 MB of 540.0 MB");
    expect(enUploading).toContain("Cancel upload");
    expect(enUploading).not.toContain("sunny.jpg");
    expect(enUploading).not.toContain("Project budget");
    expect(enUploading).not.toContain("available");
    // Only ONE progress bar element in the panel
    expect((enUploading.match(/role="progressbar"/g) ?? []).length).toBe(1);
    // Dedicated SR live region exists; visual percent does NOT have aria-live
    expect(enUploading).toContain('data-testid="upload-sr-status"');

    // Processing state: does NOT show finished yet
    const processingHtml = renderToStaticMarkup(
      <CompactUploadPanel
        locale="en"
        progress={{
          ...uploadingProgress,
          phase: "processing",
          uploadedFiles: 200,
          bytesSent: 540_000_000,
          percent: 100,
        }}
        onCancel={() => {}}
      />,
    );
    expect(processingHtml).toContain("Processing your files…");
    expect(processingHtml).not.toContain("All 200 files uploaded");

    // Done state
    const doneHtml = renderToStaticMarkup(
      <CompactUploadPanel
        locale="en"
        progress={{
          ...uploadingProgress,
          phase: "done",
          uploadedFiles: 200,
          bytesSent: 540_000_000,
          percent: 100,
        }}
      />,
    );
    expect(doneHtml).toContain("All 200 files uploaded");

    // Partial failure state: summary + Retry failed + collapsed Show failed files (hidden by default!)
    const partialHtml = renderToStaticMarkup(
      <CompactUploadPanel
        locale="en"
        progress={{
          phase: "partial_failure",
          uploadedFiles: 197,
          totalFiles: 200,
          failedCount: 3,
          bytesSent: 530_000_000,
          totalBytes: 540_000_000,
          percent: 98,
          failedFiles: [
            { mediaId: "m1", fileName: "broken-1.jpg", errorCode: "PROJECT_STORAGE_EXHAUSTED" },
            { mediaId: "m2", fileName: "broken-2.jpg", errorCode: "MEDIA_UPLOAD_FAILED" },
            { mediaId: "m3", fileName: "broken-3.mp4", errorCode: "FILE_TOO_LARGE" },
          ],
        }}
        onRetryFailed={() => {}}
      />,
    );
    expect(partialHtml).toContain("197 uploaded, 3 failed");
    expect(partialHtml).toContain("Retry failed");
    expect(partialHtml).toContain("Show failed files");
    expect(partialHtml).toContain('aria-expanded="false"');
    // Collapsed by default -> failed filenames NOT rendered until toggled open
    expect(partialHtml).not.toContain("broken-1.jpg");

    // Main button reads "Saving…" and is disabled during upload
    const { draft } = makeDraftWithPhoto();
    const shareBusy = renderToStaticMarkup(
      <StepShare
        locale="en"
        draft={draft}
        layout={draft.layout!}
        apiAvailable
        publishState={{ status: "publishing", progress: uploadingProgress }}
        onWalkIn3D={() => {}}
        onPublishSave={() => {}}
        onCancelPublish={() => {}}
      />,
    );
    expect(shareBusy).toContain("Saving…");
    expect(shareBusy).toContain("disabled");
    expect(shareBusy).not.toContain("sunny.jpg");
  });

  it("uploads 1 file with real XHR progress, shows Processing before commit, then 1 file uploaded", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_one_1");
    await storage.putMediaBlob("med_one_1", "thumb", new Blob([new Uint8Array(200_000)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_one_1", "large", new Blob([new Uint8Array(800_000)], { type: "image/jpeg" }));

    const rawFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "POST" && url.endsWith("/api/museums")) {
        return new Response(JSON.stringify({ ok: true, museumId: "mus_one" }), { status: 201 });
      }
      if (method === "POST" && url.endsWith("/media/upload-url")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { variant: string };
        return new Response(
          JSON.stringify({
            ok: true,
            uploadId: `upl_${body.variant}`,
            uploadUrl: `https://api.example/api/media/upload/upl_${body.variant}`,
            uploadToken: `tok_${body.variant}`,
          }),
          { status: 201 },
        );
      }
      if (method === "POST" && url.endsWith("/finalize")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === "PUT" && url.endsWith("/api/museums/mus_one")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    };
    vi.stubGlobal("fetch", rawFetch);

    class FakeProgressXhr {
      public withCredentials = false;
      public status = 200;
      public responseText = JSON.stringify({ ok: true });
      private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();
      private readonly uploadListeners = new Map<string, Array<(ev: unknown) => void>>();
      public readonly upload = {
        addEventListener: (type: string, cb: (ev: unknown) => void) => {
          const list = this.uploadListeners.get(type) ?? [];
          list.push(cb);
          this.uploadListeners.set(type, list);
        },
      };
      public addEventListener(type: string, cb: (ev: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }
      public open() {}
      public setRequestHeader() {}
      public abort() {}
      public send(body: Blob) {
        const total = body.size;
        for (const frac of [0.25, 0.5, 0.75, 1]) {
          for (const cb of this.uploadListeners.get("progress") ?? []) {
            cb({ lengthComputable: true, loaded: Math.round(total * frac), total });
          }
        }
        for (const cb of this.listeners.get("load") ?? []) {
          cb({});
        }
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeProgressXhr);

    const events: PublishUploadProgress[] = [];
    const rec = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
      onBatchProgress: (p) => events.push({ ...p }),
    });

    expect(rec.museumId).toBe("mus_one");
    expect(events[0]?.phase).toBe("uploading");
    expect(events.some((e) => e.phase === "uploading" && e.bytesSent > 0 && e.bytesSent < e.totalBytes)).toBe(true);
    expect(events.some((e) => e.phase === "processing" && e.percent === 100)).toBe(true);
    expect(events[events.length - 1]).toMatchObject({
      phase: "done",
      uploadedFiles: 1,
      totalFiles: 1,
      failedCount: 0,
      bytesSent: 1_000_000,
      totalBytes: 1_000_000,
      percent: 100,
    });
    // Monotonicity check: bytesSent and percent NEVER jump backwards
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i]!.bytesSent).toBeGreaterThanOrEqual(events[i - 1]!.bytesSent);
      expect(events[i]!.percent).toBeGreaterThanOrEqual(events[i - 1]!.percent);
    }
  });

  it("uploads 900 small files at <= 3 concurrency, continues past 3 failures without committing, then retries ONLY those 3 with zero backwards jumps", async () => {
    const { draft, storage } = await makeDraftWith900Files();
    const failOnceIds = new Set(["m_img_016", "m_img_411", "m_aud_399"]);

    let activeFiles = 0;
    let peakActiveFiles = 0;
    const activeByMedia = new Set<string>();
    const uploadedOnPass2 = new Set<string>();
    let passNumber = 1;
    let committedDocument = false;
    let uploadSeq = 0;
    const uploadIdToMedia = new Map<string, string>();
    const readyItems: Array<{
      uploadId: string;
      mediaId: string;
      variant: string;
      status: string;
      sizeBytes: number;
      chunkIndex: number;
      totalChunks: number;
      totalSizeBytes: number;
      sha256: null;
    }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (method === "POST" && url.endsWith("/api/museums")) {
        return new Response(JSON.stringify({ ok: true, museumId: "mus_900" }), { status: 201 });
      }
      if (method === "GET" && url.endsWith("/api/museums/mus_900/media/status")) {
        return new Response(JSON.stringify({ ok: true, items: readyItems }), { status: 200 });
      }
      if (method === "POST" && url.endsWith("/media/upload-url")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          mediaId: string;
          variant: string;
          sizeBytes: number;
        };
        if (passNumber === 2) uploadedOnPass2.add(body.mediaId);
        if (!activeByMedia.has(body.mediaId)) {
          activeByMedia.add(body.mediaId);
          activeFiles = activeByMedia.size;
          if (activeFiles > peakActiveFiles) peakActiveFiles = activeFiles;
        }
        // Fail the 3 targeted files during pass 1 with non-retryable storage-full error
        if (passNumber === 1 && failOnceIds.has(body.mediaId)) {
          activeByMedia.delete(body.mediaId);
          return new Response(
            JSON.stringify({
              ok: false,
              code: "PROJECT_STORAGE_EXHAUSTED",
              message: "This file couldn't be uploaded. Storage is full.",
            }),
            { status: 413 },
          );
        }
        uploadSeq += 1;
        const uploadId = `upl_${uploadSeq}`;
        uploadIdToMedia.set(uploadId, `${body.mediaId}:${body.variant}:${body.sizeBytes}`);
        return new Response(
          JSON.stringify({
            ok: true,
            uploadId,
            uploadUrl: `https://api.example/api/media/upload/${uploadId}`,
            uploadToken: "tok",
          }),
          { status: 201 },
        );
      }
      if (method === "PUT" && url.includes("/api/media/upload/")) {
        // Yield a microtask so concurrent workers genuinely overlap
        await Promise.resolve();
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === "POST" && url.endsWith("/finalize")) {
        const mediaId = url.split("/media/")[1]!.split("/finalize")[0]!;
        const body = JSON.parse(String(init?.body ?? "{}")) as { uploadIds: string[] };
        for (const uid of body.uploadIds) {
          const info = uploadIdToMedia.get(uid);
          if (info) {
            const [mid, variant, sz] = info.split(":");
            readyItems.push({
              uploadId: uid,
              mediaId: mid!,
              variant: variant!,
              status: "ready",
              sizeBytes: Number(sz),
              chunkIndex: 0,
              totalChunks: 1,
              totalSizeBytes: Number(sz),
              sha256: null,
            });
          }
        }
        activeByMedia.delete(mediaId);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === "PUT" && url.endsWith("/api/museums/mus_900")) {
        committedDocument = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const allEvents: PublishUploadProgress[] = [];

    // Pass 1: 900 files -> 897 succeed, 3 fail -> MUST NOT commit!
    let caught: unknown;
    try {
      await publishCreatorMuseum({
        apiBaseUrl: "https://api.example",
        draft,
        locale: "en",
        storage,
        maxConcurrency: 8, // Requesting >3 MUST still be clamped to <= 3!
        maxPartRetries: 1,
        onBatchProgress: (p) => allEvents.push({ ...p }),
      });
    } catch (err) {
      caught = err;
    }

    expect(peakActiveFiles).toBeLessThanOrEqual(3);
    expect(peakActiveFiles).toBeGreaterThanOrEqual(2);
    expect(committedDocument).toBe(false);
    expect(caught).toBeInstanceOf(UploadPartialFailureError);
    const partial = caught as UploadPartialFailureError;
    expect(partial.progress.phase).toBe("partial_failure");
    expect(partial.progress.totalFiles).toBe(900);
    expect(partial.progress.uploadedFiles).toBe(897);
    expect(partial.progress.failedCount).toBe(3);
    expect(partial.progress.failedFiles.map((f) => f.mediaId).sort()).toEqual([
      "m_aud_399",
      "m_img_016",
      "m_img_411",
    ]);

    // Pass 2 ("Retry failed"): pass carryover -> retries ONLY those 3, never jumps backwards, commits at end!
    passNumber = 2;
    const saved = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
      carryover: partial.carryover,
      maxPartRetries: 1,
      onBatchProgress: (p) => allEvents.push({ ...p }),
    });

    expect(saved.museumId).toBe("mus_900");
    expect(committedDocument).toBe(true);
    expect(Array.from(uploadedOnPass2).sort()).toEqual(["m_aud_399", "m_img_016", "m_img_411"]);
    expect(allEvents[allEvents.length - 1]).toMatchObject({
      phase: "done",
      uploadedFiles: 900,
      totalFiles: 900,
      failedCount: 0,
      percent: 100,
    });

    // Strict monotonicity across BOTH pass 1 and pass 2 (including retry transition!)
    for (let i = 1; i < allEvents.length; i += 1) {
      expect(allEvents[i]!.totalFiles).toBe(900);
      expect(allEvents[i]!.uploadedFiles).toBeGreaterThanOrEqual(allEvents[i - 1]!.uploadedFiles);
      expect(allEvents[i]!.bytesSent).toBeGreaterThanOrEqual(allEvents[i - 1]!.bytesSent);
      expect(allEvents[i]!.percent).toBeGreaterThanOrEqual(allEvents[i - 1]!.percent);
    }
  }, 30_000);

  it("cancels cleanly midway through a 900-file upload, rolls back in-flight reservations, and never commits", async () => {
    const { draft, storage } = await makeDraftWith900Files();
    const controller = new AbortController();
    const cancelledUploadIds: string[] = [];
    let uploadRequests = 0;
    let committedDocument = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(JSON.stringify({ ok: true, museumId: "mus_cancel_900" }), { status: 201 });
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          uploadRequests += 1;
          const uid = `upl_c_${uploadRequests}`;
          return new Response(
            JSON.stringify({
              ok: true,
              uploadId: uid,
              uploadUrl: `https://api.example/api/media/upload/${uid}`,
              uploadToken: "tok",
            }),
            { status: 201 },
          );
        }
        if (method === "PUT" && url.includes("/api/media/upload/")) {
          if (uploadRequests >= 6) {
            controller.abort();
            throw new DOMException("Aborted", "AbortError");
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.endsWith("/finalize")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "DELETE" && url.includes("/media/upload/")) {
          cancelledUploadIds.push(url.split("/").pop()!);
          return new Response(JSON.stringify({ ok: true, cancelled: true }), { status: 200 });
        }
        if (method === "PUT" && url.endsWith("/api/museums/mus_cancel_900")) {
          committedDocument = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    let caught: unknown;
    try {
      await publishCreatorMuseum({
        apiBaseUrl: "https://api.example",
        draft,
        locale: "en",
        storage,
        signal: controller.signal,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(MuseumApiError);
    expect((caught as MuseumApiError).code).toBe("CANCELLED");
    expect(uploadRequests).toBeLessThan(20);
    expect(cancelledUploadIds.length).toBeGreaterThan(0);
    expect(committedDocument).toBe(false);
  }, 20_000);

  it("resumes already-uploaded parts after browser refresh without duplicate PUT uploads", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_resume_1");
    await storage.putMediaBlob("med_resume_1", "thumb", new Blob([new Uint8Array(100)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_resume_1", "large", new Blob([new Uint8Array(250)], { type: "image/jpeg" }));

    const putUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "GET" && url.endsWith("/api/museums/mus_existing/media/status")) {
          return new Response(
            JSON.stringify({
              ok: true,
              items: [
                {
                  uploadId: "upl_already_thumb",
                  mediaId: "med_resume_1",
                  variant: "thumb",
                  status: "uploaded",
                  sizeBytes: 100,
                  chunkIndex: 0,
                  totalChunks: 1,
                  totalSizeBytes: 100,
                  sha256: null,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          return new Response(
            JSON.stringify({
              ok: true,
              uploadId: "upl_new_large",
              uploadUrl: "https://api.example/api/media/upload/upl_new_large",
              uploadToken: "tok_large",
            }),
            { status: 201 },
          );
        }
        if (method === "PUT" && url.includes("/api/media/upload/")) {
          putUrls.push(url);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.endsWith("/finalize")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { uploadIds: string[] };
          expect(body.uploadIds).toEqual(["upl_already_thumb", "upl_new_large"]);
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "PUT" && url.endsWith("/api/museums/mus_existing")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    const result = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
      existingMuseumId: "mus_existing",
    });

    expect(result.museumId).toBe("mus_existing");
    expect(putUrls).toEqual(["https://api.example/api/media/upload/upl_new_large"]);
  });

  it("allows single museums exceeding 500 MB (no local 500 MB cap) and retries transient upload errors", async () => {
    const lres = validateAndGenerateDraftLayout("0", true, "2", "grand-gallery", 99);
    if (!lres.ok) throw new Error("Layout failed");
    const layout = lres.layout;
    const videoSlots = layout.slots.filter((s) => s.kind === "video" || s.kind === "any");
    const draft: CreatorDraft = {
      ...createInitialCreatorDraft(99),
      title: "600 MB Museum",
      layout,
      artworks: [
        {
          id: "art_v1",
          mediaId: "med_v1",
          kind: "video",
          fileName: "clip1.mp4",
          mimeType: "video/mp4",
          sizeBytes: 300_000_000,
          width: 1280,
          height: 720,
          aspect: 16 / 9,
          thumbWidth: 512,
          thumbHeight: 288,
          largeWidth: 1280,
          largeHeight: 720,
          durationSec: 45,
          blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
          dominantHex: "#445566",
          dominantHue: 210,
          dominantLightness: 45,
          exifStripped: false,
          caption: "Clip 1",
          frameStyleId: "frame_gold_ornate",
          slotId: videoSlots[0]!.id,
          favorite: false,
          order: 0,
          addedAt: "2026-12-30T10:00:00.000Z",
        },
        {
          id: "art_v2",
          mediaId: "med_v2",
          kind: "video",
          fileName: "clip2.mp4",
          mimeType: "video/mp4",
          sizeBytes: 300_000_000,
          width: 1280,
          height: 720,
          aspect: 16 / 9,
          thumbWidth: 512,
          thumbHeight: 288,
          largeWidth: 1280,
          largeHeight: 720,
          durationSec: 50,
          blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
          dominantHex: "#445566",
          dominantHue: 210,
          dominantLightness: 45,
          exifStripped: false,
          caption: "Clip 2",
          frameStyleId: "frame_gold_ornate",
          slotId: videoSlots[1]!.id,
          favorite: false,
          order: 1,
          addedAt: "2026-12-30T10:01:00.000Z",
        },
      ],
    };
    const storage = createTestStorage();

    const makeVirtualVideoBlob = (virtualSize: number) => {
      const b = new Blob([new Uint8Array(16)], { type: "video/mp4" });
      Object.defineProperty(b, "size", { value: virtualSize });
      b.slice = () => new Blob([new Uint8Array(16)], { type: "video/mp4" });
      return b;
    };
    for (const mid of ["med_v1", "med_v2"]) {
      await storage.putMediaBlob(mid, "poster", new Blob([new Uint8Array(64)], { type: "image/jpeg" }));
      await storage.putMediaBlob(mid, "video", makeVirtualVideoBlob(300_000_000));
    }

    let putAttempts = 0;
    let transientTriggered = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(JSON.stringify({ ok: true, museumId: "mus_600mb" }), { status: 201 });
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          const id = `upl_${Math.random().toString(36).slice(2, 8)}`;
          return new Response(
            JSON.stringify({
              ok: true,
              uploadId: id,
              uploadUrl: `https://api.example/api/media/upload/${id}`,
              uploadToken: "tok",
            }),
            { status: 201 },
          );
        }
        if (method === "PUT" && url.includes("/api/media/upload/")) {
          putAttempts += 1;
          if (!transientTriggered && putAttempts === 2) {
            transientTriggered = true;
            return new Response(JSON.stringify({ ok: false, code: "TEMP_ERROR" }), { status: 503 });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.endsWith("/finalize")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "PUT" && url.endsWith("/api/museums/mus_600mb")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    const published = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
    });
    expect(published.museumId).toBe("mus_600mb");
    expect(transientTriggered).toBe(true);
  });
});
