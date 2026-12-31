import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_VIDEO_TOTAL_BYTES, MuseumSchema } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
  type CreatorDraft,
} from "../src/creator/creatorDraft.js";
import { StepPreview } from "../src/creator/components/StepPreview.js";
import type { CreatorStorageAdapter, MediaBlobVariantKey } from "../src/creator/storageAdapter.js";
import { GuestVisitView } from "../src/guest/GuestVisitView.js";
import { normalizeApiBaseUrl } from "../src/lib/endpoints.js";
import {
  MuseumApiError,
  REMOTE_PUBLISH_STATE_ID,
  buildGuestShareUrl,
  buildInviteUrl,
  buildMuseumDocumentFromDraft,
  publishCreatorMuseum,
  type RemotePublishRecord,
} from "../src/lib/museumApiClient.js";
import { parseVisitTokenFromHash } from "../src/lib/viewport.js";
import { extractFragmentToken, parseAppRoute } from "../src/router.js";
import { resolveViewFromHash, useAppStore } from "../src/store.js";

describe("Frontend Share, Fragment Routing & Guest Flow (No Passcodes)", () => {
  it("routes /visit#<token> and /invite#<token> strictly via URL fragment without query strings", () => {
    const token = "om_sh_0123456789abcdef0123456789abcdef01234567";
    const shareUrl = buildGuestShareUrl(token, "https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(shareUrl).toBe(`https://our-museum-api.our-museum-realtime-edge.workers.dev/visit#${token}`);
    expect(shareUrl).not.toContain("?");

    const inviteUrl = buildInviteUrl(token, "https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(inviteUrl).toBe(`https://our-museum-api.our-museum-realtime-edge.workers.dev/invite#${token}`);
    expect(inviteUrl).not.toContain("?");

    expect(parseAppRoute("/visit", "", `#${token}`)).toEqual({ kind: "visit", token });
    expect(parseAppRoute("/invite", "", `#${token}`)).toEqual({ kind: "invite", token });
    expect(extractFragmentToken(`#${token}`)).toBe(token);
    expect(extractFragmentToken("#short")).toBeNull();

    // Legacy #visit/<token> still extracts cleanly
    const legacyHash = `#visit/${token}`;
    expect(resolveViewFromHash(legacyHash, false)).toBe("visit");
    expect(parseVisitTokenFromHash(legacyHash)).toBe(token);

    // Entering guest museum sets share_link exit to `/` and preserves walkSession on #walk sync
    const draft = createInitialCreatorDraft(202659);
    const lres = validateAndGenerateDraftLayout("3", false, "0", "grand-gallery", draft.seed);
    expect(lres.ok).toBe(true);
    if (!lres.ok) return;
    useAppStore.getState().enterGuestMuseum(
      lres.layout,
      { x: 0, z: 0, yawRad: 0 },
      { initialCharacter: "female" },
    );
    useAppStore.getState().syncViewFromHash("#walk");
    expect(useAppStore.getState().walkSession).not.toBeNull();
    expect(useAppStore.getState().walkSession?.viewerAccessRole).toBe("share_link");
    expect(useAppStore.getState().walkSession?.initialCharacter).toBe("female");
    useAppStore.getState().exitWalk();
    expect(useAppStore.getState().view).toBe("home");
  });

  it("normalizes API base URL cleanly with same-origin and localhost fallbacks", () => {
    expect(
      normalizeApiBaseUrl("https://our-museum-api.our-museum-realtime-edge.workers.dev/"),
    ).toBe("https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(
      normalizeApiBaseUrl(undefined, "our-museum-api.our-museum-realtime-edge.workers.dev", "https://our-museum-api.our-museum-realtime-edge.workers.dev"),
    ).toBe("https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(normalizeApiBaseUrl(undefined, "localhost")).toBe("http://127.0.0.1:8788");
    expect(normalizeApiBaseUrl(undefined, "example.test")).toBeNull();
  });

  it("builds a valid @our-museum/shared MuseumSchema document from a CreatorDraft", () => {
    const draft = createInitialCreatorDraft(202650);
    const res = validateAndGenerateDraftLayout("5", false, "0", "cherry-blossom-garden", draft.seed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const slot = res.layout.slots.find((s) => s.kind === "image")!;
    const readyDraft = {
      ...draft,
      title: "Our Private Museum",
      purposeText: "Anniversary memories",
      layout: res.layout,
      artworks: [
        {
          id: "ca_p5_1",
          slotId: slot.id,
          mediaId: "cm_p5_1",
          kind: "image" as const,
          fileName: "sunset.jpg",
          fingerprint: "fp_sunset",
          width: 1200,
          height: 900,
          thumbWidth: 256,
          thumbHeight: 192,
          largeWidth: 1024,
          largeHeight: 768,
          blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
          dominantHex: "#e67397",
          dominantHue: 340,
          dominantLightness: 68,
          exifStripped: true,
          frameStyleId: "frame_gold_ornate",
          caption: { en: "Sunset by the sea" },
          order: 0,
        },
      ],
    };

    const museum = buildMuseumDocumentFromDraft(readyDraft, "en", "mus_test_123");
    const parsed = MuseumSchema.safeParse(museum);
    expect(parsed.success).toBe(true);
    expect(museum.artworks).toHaveLength(1);
    expect(museum.artworks[0]?.caption?.en).toBe("Sunset by the sea");
  });

  it("renders passcode-free StepPreview and GuestVisitView waking screen in EN and AR RTL", () => {
    const draft = createInitialCreatorDraft(202651);
    const res = validateAndGenerateDraftLayout("4", false, "0", "grand-gallery", draft.seed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const previewHtml = renderToStaticMarkup(
      createElement(StepPreview, {
        locale: "en",
        draft,
        layout: res.layout,
        apiAvailable: true,
        onWalkIn3D: () => {},
        onPublishSave: () => {},
        onOpenShareDialog: () => {},
        onOpenDeleteDialog: () => {},
      }),
    );
    expect(previewHtml).toContain('data-testid="share-publish-card"');
    expect(previewHtml).toContain('data-testid="share-publish-btn"');
    // Passcode controls MUST be completely removed
    expect(previewHtml).not.toContain("share-passcode-switch");
    expect(previewHtml).not.toContain("share-passcode-input");

    const guestHtml = renderToStaticMarkup(createElement(GuestVisitView));
    expect(guestHtml).toContain('data-testid="guest-visit-view"');
    expect(guestHtml).toContain('data-testid="guest-waking-card"');

    const keys = [
      "share.cardTitle",
      "creator.saveMuseumBtn",
      "creator.openShareDialog",
      "shareDlg.title",
      "guest.wakingTitle",
      "guest.giftTitle",
      "guest.errInvalidTitle",
      "guest.errExpiredTitle",
      "guest.errRevokedTitle",
      "guest.errOfflineTitle",
    ] as const;
    for (const k of keys) {
      expect(t("en", k)).not.toBe(k);
      expect(t("ar", k)).not.toBe(k);
    }
  });
});

function createTestStorage(
  mode: "persistent" | "memory-fallback" = "persistent",
  options: { failSaveDraft?: (id: string) => boolean } = {},
): CreatorStorageAdapter & {
  drafts: Map<string, unknown>;
  blobs: Map<string, Blob>;
} {
  const drafts = new Map<string, unknown>();
  const blobs = new Map<string, Blob>();
  return {
    drafts,
    blobs,
    get backendName() {
      return mode === "persistent" ? ("indexeddb" as const) : ("memory" as const);
    },
    get persistenceMode() {
      return mode;
    },
    get fallbackReason() {
      return mode === "memory-fallback" ? ("open_failed" as const) : null;
    },
    async loadDraft<T>(id: string): Promise<T | null> {
      return (drafts.get(id) as T | undefined) ?? null;
    },
    async saveDraft<T>(id: string, data: T): Promise<void> {
      if (options.failSaveDraft?.(id)) {
        throw new Error("QuotaExceededError");
      }
      drafts.set(id, data);
    },
    async deleteDraft(id: string): Promise<void> {
      drafts.delete(id);
    },
    async putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void> {
      blobs.set(`${mediaId}:${variant}`, blob);
    },
    async getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
      return blobs.get(`${mediaId}:${variant}`) ?? null;
    },
    async deleteMediaBlobs(mediaId: string): Promise<void> {
      for (const k of Array.from(blobs.keys())) {
        if (k.startsWith(`${mediaId}:`)) blobs.delete(k);
      }
    },
    async clearAll(): Promise<void> {
      drafts.clear();
      blobs.clear();
    },
  };
}

function makeReadyDraft(kind: "image" | "video" = "image", withVoice = false): CreatorDraft {
  const base = createInitialCreatorDraft(202688);
  const res = validateAndGenerateDraftLayout(
    kind === "video" ? "1" : "3",
    kind === "video",
    kind === "video" ? "1" : "0",
    "cherry-blossom-garden",
    base.seed,
  );
  if (!res.ok) throw new Error("Failed to build test layout");
  const slot = res.layout.slots.find((s) => s.kind === (kind === "video" ? "video" : "image"))!;
  const noteId = "vn_test_1";
  return {
    ...base,
    title: "Hardening Museum",
    layout: res.layout,
    artworks: [
      {
        id: "ca_h1",
        slotId: slot.id,
        mediaId: "cm_h1",
        kind,
        fileName: kind === "video" ? "clip.mp4" : "photo.jpg",
        fingerprint: "fp_h1",
        width: 800,
        height: 600,
        thumbWidth: 256,
        thumbHeight: 192,
        largeWidth: 800,
        largeHeight: 600,
        blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
        dominantHex: "#e67397",
        dominantHue: 340,
        dominantLightness: 68,
        exifStripped: kind === "image",
        frameStyleId: "frame_gold_ornate",
        ...(withVoice ? { audioNoteId: noteId } : {}),
        order: 0,
      },
    ],
    voiceNotes: withVoice
      ? {
          [noteId]: {
            id: noteId,
            artworkId: "ca_h1",
            mediaId: "cm_voice_1",
            durationSec: 5,
            mimeType: "audio/webm",
            createdAt: "2026-12-18T12:00:00Z",
          },
        }
      : {},
  };
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Session-Authenticated Publish Integrity & Multi-Device Edit Resilience", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks publish with MISSING_LOCAL_MEDIA before any network call when new artwork Blobs are missing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const s1 = createTestStorage("persistent");
    await s1.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage: s1,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    const s2 = createTestStorage("persistent");
    await s2.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage: s2,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    const s3 = createTestStorage("persistent");
    await s3.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await s3.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image", true),
        locale: "en",
        storage: s3,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resumes same museumId across upload and finalize failures without creating duplicate museums or using ownerToken", async () => {
    const storage = createTestStorage("persistent");
    await storage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    let createCalls = 0;
    let putUploadCount = 0;
    let failStage: "second-upload" | "finalize" | "none" = "second-upload";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      // Assert zero Authorization: Bearer ownerToken headers
      const headers = new Headers(init?.headers ?? {});
      expect(headers.get("Authorization")).toBeNull();

      if (method === "POST" && url.endsWith("/api/museums")) {
        createCalls += 1;
        return jsonRes(201, { ok: true, museumId: "mus_resume_1", title: "Hardening Museum" });
      }
      if (method === "GET" && url.endsWith("/api/museums/mus_resume_1/media/status")) {
        return jsonRes(200, { ok: true, items: [] });
      }
      if (method === "DELETE" && url.includes("/media/upload/")) {
        return jsonRes(200, { ok: true, cancelled: true });
      }
      if (method === "POST" && url.endsWith("/media/upload-url")) {
        const body = JSON.parse(String(init?.body)) as { variant: string };
        return jsonRes(201, {
          ok: true,
          uploadId: `upl_${body.variant}`,
          uploadUrl: `https://api.example.test/api/media/upload/upl_${body.variant}`,
          uploadToken: "signed_tok",
        });
      }
      if (method === "PUT" && url.includes("/api/media/upload/")) {
        putUploadCount += 1;
        if (failStage === "second-upload" && putUploadCount === 2) {
          return jsonRes(500, { ok: false, code: "TRANSIENT_ERR", message: "Upload failed" });
        }
        return jsonRes(200, { ok: true });
      }
      if (method === "POST" && url.endsWith("/finalize")) {
        if (failStage === "finalize") {
          return jsonRes(500, { ok: false, code: "FINALIZE_ERR", message: "Finalize failed" });
        }
        return jsonRes(200, { ok: true });
      }
      if (method === "PUT" && url.endsWith("/api/museums/mus_resume_1")) {
        return jsonRes(200, { ok: true, revision: 2, updatedAt: "2026-12-31T00:00:00Z" });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    const createdCallbacks: RemotePublishRecord[] = [];
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        maxPartRetries: 1,
        maxConcurrency: 1,
        onMuseumCreated: (r) => createdCallbacks.push(r),
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);

    expect(createCalls).toBe(1);
    expect(createdCallbacks).toHaveLength(1);
    const persisted = await storage.loadDraft<RemotePublishRecord>(REMOTE_PUBLISH_STATE_ID);
    expect(persisted?.museumId).toBe("mus_resume_1");

    failStage = "finalize";
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        existingMuseumId: persisted?.museumId,
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);
    expect(createCalls).toBe(1);

    failStage = "none";
    const finalRecord = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example.test",
      draft: makeReadyDraft("image"),
      locale: "en",
      storage,
      existingMuseumId: persisted?.museumId,
    });
    expect(createCalls).toBe(1);
    expect(finalRecord.museumId).toBe("mus_resume_1");
  });

  it("allows editing an existing museum without local Blobs when variants are already ready remotely", async () => {
    const emptyStorage = createTestStorage("persistent");
    let committed = false;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "GET" && url.endsWith("/api/museums/mus_remote_edit/media/status")) {
        return jsonRes(200, {
          ok: true,
          items: [
            { uploadId: "u1", mediaId: "cm_h1", variant: "thumb", status: "ready", sizeBytes: 100, chunkIndex: 0, totalChunks: 1, totalSizeBytes: 100, sha256: null, r2Multipart: false },
            { uploadId: "u2", mediaId: "cm_h1", variant: "large", status: "ready", sizeBytes: 200, chunkIndex: 0, totalChunks: 1, totalSizeBytes: 200, sha256: null, r2Multipart: false },
          ],
        });
      }
      if (method === "PUT" && url.endsWith("/api/museums/mus_remote_edit")) {
        committed = true;
        return jsonRes(200, { ok: true, revision: 3, updatedAt: "2026-12-31T01:00:00Z" });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    const saved = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example.test",
      draft: makeReadyDraft("image"),
      locale: "en",
      storage: emptyStorage,
      existingMuseumId: "mus_remote_edit",
    });
    expect(saved.museumId).toBe("mus_remote_edit");
    expect(committed).toBe(true);
  });

  it("never overwrites a live museum document when replacement media upload fails", async () => {
    const storage = createTestStorage("persistent");
    await storage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    const methodsCalled: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      methodsCalled.push(`${method} ${url}`);

      if (method === "GET" && url.endsWith("/api/museums/mus_live_shared/media/status")) {
        return jsonRes(200, { ok: true, items: [] });
      }
      if (method === "POST" && url.endsWith("/media/upload-url")) {
        return jsonRes(201, {
          ok: true,
          uploadId: "upl_fail",
          uploadUrl: "https://api.example.test/api/media/upload/upl_fail",
          uploadToken: "tok",
        });
      }
      if (method === "PUT" && url.endsWith("/api/media/upload/upl_fail")) {
        return jsonRes(502, { ok: false, code: "UPLOAD_INTERRUPTED", message: "Interrupted" });
      }
      if (method === "DELETE" && url.includes("/media/upload/upl_fail")) {
        return jsonRes(200, { ok: true, cancelled: true });
      }
      throw new Error(`Must not be called on failed republish: ${method} ${url}`);
    });

    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        existingMuseumId: "mus_live_shared",
        maxPartRetries: 1,
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);

    expect(methodsCalled.some((m) => m.startsWith("PUT https://api.example.test/api/museums/"))).toBe(false);
  });

  it("splits >10 MiB videos into ordered private chunks on publish and rejects over-limit files pre-flight", async () => {
    const storage = createTestStorage("persistent");
    const videoSize = 11 * 1024 * 1024;
    await storage.putMediaBlob("cm_h1", "poster", new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "video", new Blob([new Uint8Array(videoSize)], { type: "video/mp4" }));

    const uploadUrlBodies: Array<Record<string, unknown>> = [];
    const finalizedUploadIds: string[][] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "POST" && url.endsWith("/api/museums")) {
        return jsonRes(201, { ok: true, museumId: "mus_chunked_pub" });
      }
      if (method === "POST" && url.endsWith("/media/upload-url")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        uploadUrlBodies.push(body);
        const idx = body.chunkIndex ?? 0;
        return jsonRes(201, {
          ok: true,
          uploadId: `upl_${String(body.variant)}_${String(idx)}`,
          uploadUrl: `https://api.example.test/api/media/upload/upl_${String(body.variant)}_${String(idx)}`,
          uploadToken: "tok",
        });
      }
      if (method === "PUT" && url.includes("/api/media/upload/")) {
        return jsonRes(200, { ok: true });
      }
      if (method === "POST" && url.endsWith("/finalize")) {
        const body = JSON.parse(String(init?.body)) as { uploadIds: string[] };
        finalizedUploadIds.push(body.uploadIds);
        return jsonRes(200, { ok: true });
      }
      if (method === "PUT" && url.endsWith("/api/museums/mus_chunked_pub")) {
        return jsonRes(200, { ok: true, revision: 2 });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    const published = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example.test",
      draft: makeReadyDraft("video"),
      locale: "en",
      storage,
    });
    expect(published.museumId).toBe("mus_chunked_pub");

    expect(uploadUrlBodies).toHaveLength(3);
    const vidCalls = uploadUrlBodies.filter((b) => b.variant === "video");
    expect(vidCalls).toHaveLength(2);
    expect(vidCalls[0]).toMatchObject({ chunkIndex: 0, totalChunks: 2, totalSizeBytes: videoSize });
    expect(vidCalls[1]).toMatchObject({ chunkIndex: 1, totalChunks: 2, totalSizeBytes: videoSize });
    expect(finalizedUploadIds[0]).toEqual(["upl_poster_0", "upl_video_0", "upl_video_1"]);

    const oversizedStorage = createTestStorage("persistent");
    await oversizedStorage.putMediaBlob("cm_h1", "poster", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    const hugeBlob = new Blob([new Uint8Array([1])], { type: "video/mp4" });
    Object.defineProperty(hugeBlob, "size", { value: MAX_VIDEO_TOTAL_BYTES + 1024 });
    await oversizedStorage.putMediaBlob("cm_h1", "video", hugeBlob);

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockClear();
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("video"),
        locale: "en",
        storage: oversizedStorage,
      }),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
