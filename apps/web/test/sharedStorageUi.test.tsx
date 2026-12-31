import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { formatUploadMb } from "@our-museum/shared";
import {
  PublishUploadProgressList,
  StepShare,
} from "../src/creator/components/StepShare.js";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
  type CreatorDraft,
} from "../src/creator/creatorDraft.js";
import type {
  CreatorStorageAdapter,
  MediaBlobVariantKey,
} from "../src/creator/storageAdapter.js";
import {
  MuseumApiError,
  publishCreatorMuseum,
  type PublishUploadItemState,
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
    title: "Hidden Capacity Test",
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

describe("Hidden Storage Capacity & Per-File Real-Byte Upload Progress", () => {
  it("never renders storage capacity, budget, available space, meter, or backend notes on StepShare (EN & AR)", () => {
    const { draft } = makeDraftWithPhoto();
    const forbidden = [
      "private-storage-panel",
      "Project budget",
      "safe free limit",
      "shared target",
      "available",
      "0 B used",
      "94.73 GB",
      "private bucket",
      "hf-bucket",
      "سعة المشروع",
      "الحد المجاني الآمن",
      "تخزين المتحف الخاص",
      "مستخدم",
    ];

    for (const locale of ["en", "ar"] as const) {
      const html = renderToStaticMarkup(
        <StepShare
          locale={locale}
          draft={draft}
          layout={draft.layout!}
          apiAvailable
          onWalkIn3D={() => {}}
          onPublishSave={() => {}}
        />,
      );
      for (const bad of forbidden) {
        expect(html.toLowerCase(), `${locale} must not contain "${bad}"`).not.toContain(
          bad.toLowerCase(),
        );
      }
      // Idle state has no upload list or empty storage box
      expect(html).not.toContain("publish-upload-list");
    }
  });

  it("renders per-file upload states (uploading with MB + %, processing, done, failed with exact storage-full copy + Retry) in EN & AR", () => {
    expect(formatUploadMb(12_400_000, 38_000_000)).toBe("12.4 MB");
    expect(formatUploadMb(38_000_000, 38_000_000)).toBe("38.0 MB");

    const items: PublishUploadItemState[] = [
      {
        mediaId: "m_vid",
        fileName: "anniversary-walk.mp4",
        kind: "video",
        bytesSent: 12_400_000,
        totalBytes: 38_000_000,
        percent: 33,
        status: "uploading",
      },
      {
        mediaId: "m_proc",
        fileName: "paris-sunset.jpg",
        kind: "image",
        bytesSent: 2_600_000,
        totalBytes: 2_600_000,
        percent: 100,
        status: "processing",
      },
      {
        mediaId: "m_done",
        fileName: "kyoto-garden.jpg",
        kind: "image",
        bytesSent: 1_800_000,
        totalBytes: 1_800_000,
        percent: 100,
        status: "done",
      },
      {
        mediaId: "m_fail",
        fileName: "concert-clip.mp4",
        kind: "video",
        bytesSent: 0,
        totalBytes: 24_500_000,
        percent: 0,
        status: "failed",
        errorCode: "PROJECT_STORAGE_EXHAUSTED",
      },
    ];

    const enHtml = renderToStaticMarkup(
      <PublishUploadProgressList locale="en" items={items} onRetry={() => {}} />,
    );
    expect(enHtml).toContain("anniversary-walk.mp4");
    expect(enHtml.replace(/<[^>]+>/g, "")).toContain("12.4 MB of 38.0 MB");
    expect(enHtml).toContain("33%");
    expect(enHtml).toContain("Uploading");
    expect(enHtml).toContain("Processing");
    expect(enHtml).toContain("Done");
    expect(enHtml).toContain("Failed");
    expect(enHtml).toContain("This file couldn&#x27;t be uploaded. Storage is full.");
    expect(enHtml).toContain("Retry");
    expect(enHtml).not.toContain("Project budget");
    expect(enHtml).not.toContain("available");

    const arHtml = renderToStaticMarkup(
      <PublishUploadProgressList locale="ar" items={items} onRetry={() => {}} />,
    );
    expect(arHtml).toContain("anniversary-walk.mp4");
    expect(arHtml.replace(/<[^>]+>/g, "")).toContain("12.4 MB من 38.0 MB");
    expect(arHtml).toContain("33%");
    expect(arHtml).toContain("جارٍ الرفع");
    expect(arHtml).toContain("جارٍ المعالجة");
    expect(arHtml).toContain("تم");
    expect(arHtml).toContain("فشل الرفع");
    expect(arHtml).toContain("تعذّر رفع هذا الملف. مساحة التخزين ممتلئة.");
    expect(arHtml).toContain("إعادة المحاولة");
  });

  it("reports real incremental bytes sent via XMLHttpRequest upload.progress and transitions uploading -> processing -> done", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_xhr_1");
    await storage.putMediaBlob("med_xhr_1", "thumb", new Blob([new Uint8Array(200_000)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_xhr_1", "large", new Blob([new Uint8Array(800_000)], { type: "image/jpeg" }));

    // Use a real non-mocked wrapper around fetch so putBinaryWithRealProgress takes the XMLHttpRequest path
    const rawFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "POST" && url.endsWith("/api/museums")) {
        return new Response(JSON.stringify({ ok: true, museumId: "mus_xhr" }), { status: 201 });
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
      if (method === "PUT" && url.endsWith("/api/museums/mus_xhr")) {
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
        const half = Math.round(total * 0.5);
        for (const cb of this.uploadListeners.get("progress") ?? []) {
          cb({ lengthComputable: true, loaded: half, total });
        }
        for (const cb of this.uploadListeners.get("progress") ?? []) {
          cb({ lengthComputable: true, loaded: total, total });
        }
        for (const cb of this.listeners.get("load") ?? []) {
          cb({});
        }
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeProgressXhr);

    const history: PublishUploadItemState[] = [];
    await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
      maxConcurrency: 1,
      onUploadItemsChange: (items) => {
        if (items[0]) history.push({ ...items[0] });
      },
    });

    // Must observe intermediate partial real bytes (e.g. 100 KB of 1,000 KB = 10%, 600 KB = 60%), processing, and done!
    expect(history.some((h) => h.status === "uploading" && h.bytesSent > 0 && h.bytesSent < h.totalBytes)).toBe(true);
    expect(history.some((h) => h.status === "processing" && h.percent === 100)).toBe(true);
    expect(history[history.length - 1]).toMatchObject({
      mediaId: "med_xhr_1",
      fileName: "sunny.jpg",
      bytesSent: 1_000_000,
      totalBytes: 1_000_000,
      percent: 100,
      status: "done",
    });
  });

  it("resumes already-uploaded parts after browser refresh without duplicate PUT uploads", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_resume_1");
    const thumbBlob = new Blob([new Uint8Array(100)], { type: "image/jpeg" });
    const largeBlob = new Blob([new Uint8Array(250)], { type: "image/jpeg" });
    await storage.putMediaBlob("med_resume_1", "thumb" as MediaBlobVariantKey, thumbBlob);
    await storage.putMediaBlob("med_resume_1", "large" as MediaBlobVariantKey, largeBlob);

    const putUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && url.endsWith("/api/museums/mus_existing")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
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
    });
    vi.stubGlobal("fetch", fetchMock);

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

  it("marks failed upload item on PROJECT_STORAGE_EXHAUSTED without exposing capacity details and blocks commit", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_full_1");
    await storage.putMediaBlob("med_full_1", "thumb", new Blob([new Uint8Array(64)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_full_1", "large", new Blob([new Uint8Array(128)], { type: "image/jpeg" }));

    let committedDocument = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(JSON.stringify({ ok: true, museumId: "mus_new_full" }), { status: 201 });
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: "PROJECT_STORAGE_EXHAUSTED",
              message: "This file couldn't be uploaded. Storage is full.",
            }),
            { status: 413 },
          );
        }
        if (method === "PUT" && url.includes("/api/museums/mus_new_full")) {
          committedDocument = true;
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      }),
    );

    let lastItems: readonly PublishUploadItemState[] = [];
    let caught: unknown;
    try {
      await publishCreatorMuseum({
        apiBaseUrl: "https://api.example",
        draft,
        locale: "en",
        storage,
        onUploadItemsChange: (items) => {
          lastItems = items;
        },
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(MuseumApiError);
    expect((caught as MuseumApiError).code).toBe("PROJECT_STORAGE_EXHAUSTED");
    expect((caught as MuseumApiError).message).toBe("This file couldn't be uploaded. Storage is full.");
    expect(lastItems[0]).toMatchObject({
      mediaId: "med_full_1",
      fileName: "sunny.jpg",
      status: "failed",
      errorCode: "PROJECT_STORAGE_EXHAUSTED",
    });
    expect(committedDocument).toBe(false);
  });

  it("rolls back pending upload reservation when cancelled via AbortController", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_cancel_1");
    await storage.putMediaBlob("med_cancel_1", "thumb", new Blob([new Uint8Array(64)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_cancel_1", "large", new Blob([new Uint8Array(128)], { type: "image/jpeg" }));

    const controller = new AbortController();
    const cancelledUploadIds: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(JSON.stringify({ ok: true, museumId: "mus_cancel" }), { status: 201 });
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          return new Response(
            JSON.stringify({
              ok: true,
              uploadId: "upl_in_flight",
              uploadUrl: "https://api.example/api/media/upload/upl_in_flight",
              uploadToken: "tok_in_flight",
            }),
            { status: 201 },
          );
        }
        if (method === "PUT" && url.includes("/api/media/upload/upl_in_flight")) {
          controller.abort();
          throw new DOMException("Aborted", "AbortError");
        }
        if (method === "DELETE" && url.includes("/media/upload/")) {
          cancelledUploadIds.push(url.split("/").pop()!);
          return new Response(JSON.stringify({ ok: true, cancelled: true }), { status: 200 });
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
        maxConcurrency: 1,
        signal: controller.signal,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(MuseumApiError);
    expect((caught as MuseumApiError).code).toBe("CANCELLED");
    expect(cancelledUploadIds).toContain("upl_in_flight");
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
      maxConcurrency: 2,
    });
    expect(published.museumId).toBe("mus_600mb");
    expect(transientTriggered).toBe(true);
  });
});
