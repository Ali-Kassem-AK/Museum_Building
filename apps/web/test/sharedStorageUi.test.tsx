import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProjectStorageSummary } from "@our-museum/shared";
import { PrivateStoragePanel } from "../src/creator/components/PrivateStoragePanel.js";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
  type CreatorDraft,
} from "../src/creator/creatorDraft.js";
import type {
  CreatorStorageAdapter,
  MediaBlobVariantKey,
} from "../src/creator/storageAdapter.js";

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
import {
  MuseumApiError,
  publishCreatorMuseum,
  type RemotePublishRecord,
} from "../src/lib/museumApiClient.js";

afterEach(() => {
  vi.restoreAllMocks();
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
    title: "Shared Budget Test",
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

describe("PrivateStoragePanel & Resumable Client Publish", () => {
  it("renders authoritative backend usage and available capacity with zero 500 MB copy (EN & AR)", () => {
    const summary: ProjectStorageSummary = {
      backend: "r2",
      requestedTargetBytes: 9_500_000_000,
      accountFreeAllowanceBytes: 10_000_000_000,
      otherAccountUsageBytes: 0,
      safetyHeadroomBytes: 500_000_000,
      safeAvailableFreeBytes: 9_500_000_000,
      effectiveBudgetBytes: 9_500_000_000,
      clampedByFreeTier: false,
      clampedReason: null,
      projectStoredBytes: 2_400_000_000,
      projectPendingBytes: 0,
      projectPendingDeletionBytes: 0,
      projectUsedBytes: 2_400_000_000,
      projectRemainingBytes: 7_100_000_000,
      museumUsedBytes: 620_000_000,
      otherMuseumsUsedBytes: 1_780_000_000,
      museumCount: 3,
    };

    const enHtml = renderToStaticMarkup(<PrivateStoragePanel locale="en" summary={summary} />);
    expect(enHtml).toContain("Private museum storage");
    expect(enHtml).toContain("2.4 GB used");
    expect(enHtml).toContain("7.1 GB available");
    expect(enHtml).toContain("9.5 GB");
    expect(enHtml).toContain("620 MB");
    expect(enHtml).not.toContain("500 MB");

    // Arabic RTL rendering + exhausted state
    const fullSummary: ProjectStorageSummary = {
      ...summary,
      projectStoredBytes: 9_500_000_000,
      projectUsedBytes: 9_500_000_000,
      projectRemainingBytes: 0,
    };
    const arHtml = renderToStaticMarkup(
      <PrivateStoragePanel locale="ar" summary={fullSummary} exhausted />,
    );
    expect(arHtml).toContain("تخزين المتحف الخاص");
    expect(arHtml).toContain("9.5 GB");
    expect(arHtml).not.toContain("500 MB");

    // 100 GB Hugging Face Storage Buckets backend (94.7 GB safe ceiling after AliiiS other usage + 5 GB headroom)
    const hfSummary: ProjectStorageSummary = {
      backend: "hf-bucket",
      requestedTargetBytes: 100_000_000_000,
      accountFreeAllowanceBytes: 100_000_000_000,
      otherAccountUsageBytes: 265_671_163,
      safetyHeadroomBytes: 5_000_000_000,
      safeAvailableFreeBytes: 94_734_328_837,
      effectiveBudgetBytes: 94_734_328_837,
      clampedByFreeTier: true,
      clampedReason: "Configured within verified Hugging Face 100 GB free private storage minus existing account usage and safety headroom.",
      projectStoredBytes: 2_400_000_000,
      projectPendingBytes: 0,
      projectPendingDeletionBytes: 0,
      projectUsedBytes: 2_400_000_000,
      projectRemainingBytes: 92_334_328_837,
      museumUsedBytes: 1_200_000_000,
      otherMuseumsUsedBytes: 1_200_000_000,
      museumCount: 2,
    };
    const hfEnHtml = renderToStaticMarkup(<PrivateStoragePanel locale="en" summary={hfSummary} />);
    expect(hfEnHtml).toContain("2.4 GB used");
    expect(hfEnHtml).toContain("92.33 GB available");
    expect(hfEnHtml).toContain("94.73 GB");
    expect(hfEnHtml).toContain("100 GB");
    expect(hfEnHtml).not.toContain("500 MB");
    expect(hfEnHtml).not.toContain("950 MB");

    const hfArHtml = renderToStaticMarkup(<PrivateStoragePanel locale="ar" summary={hfSummary} />);
    expect(hfArHtml).toContain("94.73 GB");
    expect(hfArHtml).toContain("100 GB");
    expect(hfArHtml).not.toContain("500 MB");
    expect(hfArHtml).not.toContain("950 MB");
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
        // Thumb was already uploaded before refresh; large still needs upload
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
                r2Multipart: false,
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
      if (method === "POST" && url.endsWith("/share")) {
        return new Response(
          JSON.stringify({
            ok: true,
            shareToken: "shr_test_token_1234567890",
            passcodeRequired: false,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const existingPublish: RemotePublishRecord = {
      museumId: "mus_existing",
      ownerToken: "om_own_existing_token",
      shareUrl: "",
      passcodeRequired: false,
      expiresAt: null,
      active: false,
      publishedAt: "2026-12-30T09:00:00.000Z",
    };

    const result = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example",
      draft,
      locale: "en",
      storage,
      existingPublish,
    });

    expect(result.museumId).toBe("mus_existing");
    expect(result.active).toBe(true);
    // Strictly ONLY `large` was PUT; `thumb` was resumed from remote status without re-uploading!
    expect(putUrls).toEqual(["https://api.example/api/media/upload/upl_new_large"]);
  });

  it("propagates PROJECT_STORAGE_EXHAUSTED with authoritative backend summary and blocks publish", async () => {
    const { draft, storage } = makeDraftWithPhoto("med_full_1");
    await storage.putMediaBlob("med_full_1", "thumb", new Blob([new Uint8Array(64)], { type: "image/jpeg" }));
    await storage.putMediaBlob("med_full_1", "large", new Blob([new Uint8Array(128)], { type: "image/jpeg" }));

    const exhaustedSummary: ProjectStorageSummary = {
      backend: "r2",
      requestedTargetBytes: 9_500_000_000,
      accountFreeAllowanceBytes: 10_000_000_000,
      otherAccountUsageBytes: 0,
      safetyHeadroomBytes: 500_000_000,
      safeAvailableFreeBytes: 9_500_000_000,
      effectiveBudgetBytes: 9_500_000_000,
      clampedByFreeTier: false,
      clampedReason: null,
      projectStoredBytes: 9_499_999_950,
      projectPendingBytes: 0,
      projectPendingDeletionBytes: 0,
      projectUsedBytes: 9_499_999_950,
      projectRemainingBytes: 50,
      museumUsedBytes: 0,
      otherMuseumsUsedBytes: 9_499_999_950,
      museumCount: 4,
    };

    let committedDocument = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(
            JSON.stringify({ ok: true, museumId: "mus_new_full", ownerToken: "om_own_full" }),
            { status: 201 },
          );
        }
        if (method === "POST" && url.endsWith("/media/upload-url")) {
          return new Response(
            JSON.stringify({
              ok: false,
              code: "PROJECT_STORAGE_EXHAUSTED",
              message: "Shared project storage budget is full.",
              storage: exhaustedSummary,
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

    let caught: unknown;
    try {
      await publishCreatorMuseum({
        apiBaseUrl: "https://api.example",
        draft,
        locale: "en",
        storage,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(MuseumApiError);
    const apiErr = caught as MuseumApiError;
    expect(apiErr.code).toBe("PROJECT_STORAGE_EXHAUSTED");
    expect(apiErr.storage?.projectUsedBytes).toBe(9_499_999_950);
    expect(apiErr.storage?.projectRemainingBytes).toBe(50);
    // Never allows committing museum document when media upload failed!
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
          return new Response(
            JSON.stringify({ ok: true, museumId: "mus_cancel", ownerToken: "om_own_cancel" }),
            { status: 201 },
          );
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
    // 2 videos of 300 MB each = 600 MB total in ONE museum (> old 500 MB cap!)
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

    // Create lightweight mocked 300 MB video blobs (10-byte backing buffer with virtual size + slice)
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
          return new Response(
            JSON.stringify({ ok: true, museumId: "mus_600mb", ownerToken: "om_own_600mb" }),
            { status: 201 },
          );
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
        if (method === "POST" && url.endsWith("/share")) {
          return new Response(
            JSON.stringify({ ok: true, shareToken: "shr_600mb_token_1234567890", passcodeRequired: false }),
            { status: 200 },
          );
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
    expect(published.active).toBe(true);
    expect(transientTriggered).toBe(true);
  });
});
