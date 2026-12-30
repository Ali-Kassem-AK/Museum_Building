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
  buildMuseumDocumentFromDraft,
  publishCreatorMuseum,
  type RemotePublishRecord,
} from "../src/lib/museumApiClient.js";
import { parseVisitTokenFromHash } from "../src/lib/viewport.js";
import { resolveViewFromHash, useAppStore } from "../src/store.js";

describe("Phase 5 — Frontend Share, Fragment Routing & Guest Flow", () => {
  it("routes #visit/<token> strictly via URL fragment without leaking tokens into query strings", () => {
    const token = "om_sh_0123456789abcdef0123456789abcdef01234567";
    const shareUrl = buildGuestShareUrl(token, "https://aliiis-museum-web.static.hf.space", "/");
    expect(shareUrl).toBe(`https://aliiis-museum-web.static.hf.space/#visit/${token}`);
    expect(shareUrl).not.toContain("?");

    const hash = `#visit/${token}`;
    expect(resolveViewFromHash(hash, false)).toBe("visit");
    expect(parseVisitTokenFromHash(hash)).toBe(token);
    expect(parseVisitTokenFromHash("#visit/short")).toBeNull();
    expect(parseVisitTokenFromHash("#create")).toBeNull();

    // Entering guest museum and receiving async hashchange("#walk") MUST preserve walkSession
    const draft = createInitialCreatorDraft(202659);
    const lres = validateAndGenerateDraftLayout("3", false, "0", "grand-gallery", draft.seed);
    expect(lres.ok).toBe(true);
    if (!lres.ok) return;
    useAppStore.getState().syncViewFromHash(hash);
    useAppStore.getState().enterGuestMuseum(lres.layout, { x: 0, z: 0, yawRad: 0 }, { initialCharacter: "female" });
    useAppStore.getState().syncViewFromHash("#walk");
    expect(useAppStore.getState().walkSession).not.toBeNull();
    expect(useAppStore.getState().walkSession?.initialCharacter).toBe("female");
    useAppStore.getState().exitWalk();
    expect(useAppStore.getState().view).toBe("visit");
  });

  it("normalizes API base URL cleanly with localhost-only dev fallback", () => {
    expect(
      normalizeApiBaseUrl("https://our-museum-api.our-museum-realtime-edge.workers.dev/"),
    ).toBe("https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(normalizeApiBaseUrl(undefined, "localhost")).toBe("http://127.0.0.1:8788");
    expect(normalizeApiBaseUrl(undefined, "aliiis-museum-web.static.hf.space")).toBeNull();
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

  it("renders StepPreview share controls and GuestVisitView waking screen in EN and AR RTL", () => {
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
        onPublishShare: () => {},
        onStopSharing: () => {},
        onDeleteEverything: () => {},
      }),
    );
    expect(previewHtml).toContain('data-testid="share-publish-card"');
    expect(previewHtml).toContain('data-testid="share-publish-btn"');
    expect(previewHtml).toContain('data-testid="share-passcode-switch"');
    expect(previewHtml).toContain('data-testid="share-expiry-switch"');

    const guestHtml = renderToStaticMarkup(createElement(GuestVisitView));
    expect(guestHtml).toContain('data-testid="guest-visit-view"');
    expect(guestHtml).toContain('data-testid="guest-waking-card"');

    // Verify all Phase 5 EN & AR i18n keys exist and are non-empty
    const keys = [
      "share.cardTitle",
      "share.publishBtn",
      "share.copyBtn",
      "share.stopBtn",
      "share.deleteBtn",
      "share.errGeneric",
      "guest.wakingTitle",
      "guest.passcodeTitle",
      "guest.passcodeWrong",
      "guest.passcodeRateLimited",
      "guest.giftTitle",
      "guest.pickCharacterTitle",
      "guest.enterMuseumBtn",
      "guest.errInvalidTitle",
      "guest.errExpiredTitle",
      "guest.errRevokedTitle",
      "guest.errOfflineTitle",
    ] as const;
    for (const k of keys) {
      expect(t("en", k)).not.toBe(k);
      expect(t("ar", k)).not.toBe(k);
    }
    for (const k of [
      "share.errMissingMedia",
      "share.errRecoveryFailed",
      "share.errStorageRequired",
      "creator.startFreshRemoteTitle",
      "creator.startFreshRemoteBody",
      "creator.startFreshRemoteConfirm",
    ] as const) {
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

describe("Phase 5 Hardening — Publish Integrity & Owner Recovery Persistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks publish with MISSING_LOCAL_MEDIA before any network call when thumb, large, poster, video, or voice Blobs are missing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 1. Missing thumb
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

    // 2. Missing large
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

    // 3. Missing video poster
    const s3 = createTestStorage("persistent");
    await s3.putMediaBlob("cm_h1", "video", new Blob([new Uint8Array([1, 2, 3])], { type: "video/mp4" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("video"),
        locale: "en",
        storage: s3,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    // 4. Missing video bytes
    const s4 = createTestStorage("persistent");
    await s4.putMediaBlob("cm_h1", "poster", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("video"),
        locale: "en",
        storage: s4,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    // 5. Missing attached voice note Blob
    const s5 = createTestStorage("persistent");
    await s5.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await s5.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image", true),
        locale: "en",
        storage: s5,
      }),
    ).rejects.toMatchObject({ code: "MISSING_LOCAL_MEDIA" });

    // ZERO network calls were made for any incomplete draft
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses silent unrecoverable publish when storage is memory-fallback", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const memStorage = createTestStorage("memory-fallback");
    await memStorage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await memStorage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage: memStorage,
      }),
    ).rejects.toMatchObject({ code: "RECOVERY_STORAGE_UNAVAILABLE" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("cleans up empty staging museum if persisting recovery credentials fails right after creation", async () => {
    const storage = createTestStorage("persistent", {
      failSaveDraft: (id) => id === REMOTE_PUBLISH_STATE_ID,
    });
    await storage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    const calls: Array<{ method: string; url: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (method === "POST" && url.endsWith("/api/museums")) {
        return jsonRes(201, {
          ok: true,
          museumId: "mus_cleanup_me",
          ownerToken: "om_own_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        });
      }
      if (method === "DELETE" && url.endsWith("/api/museums/mus_cleanup_me")) {
        return jsonRes(200, { ok: true, museumId: "mus_cleanup_me", deletedObjectsCount: 0 });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
      }),
    ).rejects.toMatchObject({ code: "RECOVERY_SAVE_FAILED" });

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://api.example.test/api/museums",
      "DELETE https://api.example.test/api/museums/mus_cleanup_me",
    ]);
  });

  it("saves recovery credentials before uploads and resumes same museumId across upload, finalize, and share failures", async () => {
    const storage = createTestStorage("persistent");
    await storage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    let createCalls = 0;
    let putUploadCount = 0;
    let failStage: "second-upload" | "finalize" | "share" | "none" = "second-upload";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "POST" && url.endsWith("/api/museums")) {
        createCalls += 1;
        return jsonRes(201, {
          ok: true,
          museumId: "mus_resume_1",
          ownerToken: "om_own_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        });
      }
      if (method === "GET" && url.endsWith("/api/museums/mus_resume_1")) {
        return jsonRes(200, { ok: true });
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
        return jsonRes(200, { ok: true, revision: 2 });
      }
      if (method === "POST" && url.endsWith("/api/museums/mus_resume_1/share")) {
        if (failStage === "share") {
          return jsonRes(500, { ok: false, code: "SHARE_ERR", message: "Share failed" });
        }
        return jsonRes(201, {
          ok: true,
          shareToken: "om_sh_1111111111222222222233333333334444444444",
          passcodeRequired: false,
          expiresAt: null,
        });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    const savedCallbacks: RemotePublishRecord[] = [];
    // Attempt 1: fails on 2nd upload (with retries disabled to test cross-attempt recovery) -> recovery record MUST already be persisted!
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        maxPartRetries: 1,
        maxConcurrency: 1,
        onRecoverySaved: (r) => savedCallbacks.push(r),
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);

    expect(createCalls).toBe(1);
    expect(savedCallbacks).toHaveLength(1);
    const persisted = await storage.loadDraft<RemotePublishRecord>(REMOTE_PUBLISH_STATE_ID);
    expect(persisted?.museumId).toBe("mus_resume_1");
    expect(persisted?.active).toBe(false);

    // Attempt 2: fails during finalize -> reuses mus_resume_1 (still only 1 POST /api/museums!)
    failStage = "finalize";
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        existingPublish: persisted,
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);
    expect(createCalls).toBe(1);

    // Attempt 3: fails during share -> reuses mus_resume_1
    failStage = "share";
    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        existingPublish: persisted,
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);
    expect(createCalls).toBe(1);

    // Attempt 4: succeeds -> STILL zero duplicate museums created!
    failStage = "none";
    const finalRecord = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example.test",
      draft: makeReadyDraft("image"),
      locale: "en",
      storage,
      existingPublish: persisted,
    });
    expect(createCalls).toBe(1);
    expect(finalRecord.museumId).toBe("mus_resume_1");
    expect(finalRecord.active).toBe(true);
    expect(finalRecord.shareUrl).toContain("#visit/om_sh_");
  });

  it("never overwrites a live shared museum document when replacement media upload fails during republish", async () => {
    const storage = createTestStorage("persistent");
    await storage.putMediaBlob("cm_h1", "thumb", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "large", new Blob([new Uint8Array([3, 4])], { type: "image/jpeg" }));

    const existingPublish: RemotePublishRecord = {
      museumId: "mus_live_shared",
      ownerToken: "om_own_cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      shareUrl: "https://aliiis-museum-web.static.hf.space/#visit/om_sh_existing",
      passcodeRequired: false,
      expiresAt: null,
      active: true,
      publishedAt: "2026-12-18T12:00:00Z",
    };

    const methodsCalled: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      methodsCalled.push(`${method} ${url}`);

      if (method === "GET" && url.endsWith("/api/museums/mus_live_shared")) {
        return jsonRes(200, { ok: true });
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
      throw new Error(`Must not be called on failed republish: ${method} ${url}`);
    });

    await expect(
      publishCreatorMuseum({
        apiBaseUrl: "https://api.example.test",
        draft: makeReadyDraft("image"),
        locale: "en",
        storage,
        existingPublish,
      }),
    ).rejects.toBeInstanceOf(MuseumApiError);

    // PUT /api/museums/mus_live_shared and POST .../share were NEVER called!
    expect(methodsCalled.some((m) => m.startsWith("PUT https://api.example.test/api/museums/"))).toBe(false);
    expect(methodsCalled.some((m) => m.endsWith("/share"))).toBe(false);
  });

  it("splits >10 MiB videos into ordered private chunks on publish and rejects over-limit files pre-flight", async () => {
    const storage = createTestStorage("persistent");
    // 11 MiB synthetic video (> VIDEO_CHUNK_BYTES = 10 MiB -> MUST split into 2 chunks!)
    const videoSize = 11 * 1024 * 1024;
    await storage.putMediaBlob("cm_h1", "poster", new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }));
    await storage.putMediaBlob("cm_h1", "video", new Blob([new Uint8Array(videoSize)], { type: "video/mp4" }));

    const uploadUrlBodies: Array<Record<string, unknown>> = [];
    const finalizedUploadIds: string[][] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (method === "POST" && url.endsWith("/api/museums")) {
        return jsonRes(201, {
          ok: true,
          museumId: "mus_chunked_pub",
          ownerToken: "om_own_dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        });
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
      if (method === "POST" && url.endsWith("/api/museums/mus_chunked_pub/share")) {
        return jsonRes(201, {
          ok: true,
          shareToken: "om_sh_9999999999888888888877777777776666666666",
          passcodeRequired: false,
          expiresAt: null,
        });
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });

    const published = await publishCreatorMuseum({
      apiBaseUrl: "https://api.example.test",
      draft: makeReadyDraft("video"),
      locale: "en",
      storage,
    });
    expect(published.active).toBe(true);

    // 1 poster + 2 video chunks = 3 upload-url calls
    expect(uploadUrlBodies).toHaveLength(3);
    const vidCalls = uploadUrlBodies.filter((b) => b.variant === "video");
    expect(vidCalls).toHaveLength(2);
    expect(vidCalls[0]).toMatchObject({ chunkIndex: 0, totalChunks: 2, totalSizeBytes: videoSize });
    expect(vidCalls[1]).toMatchObject({ chunkIndex: 1, totalChunks: 2, totalSizeBytes: videoSize });
    expect(finalizedUploadIds[0]).toEqual(["upl_poster_0", "upl_video_0", "upl_video_1"]);

    // Pre-flight check rejects >MAX_VIDEO_TOTAL_BYTES (500 MiB) video BEFORE any network call!
    const oversizedStorage = createTestStorage("persistent");
    await oversizedStorage.putMediaBlob("cm_h1", "poster", new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }));
    // Fake Blob exceeding MAX_VIDEO_TOTAL_BYTES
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
