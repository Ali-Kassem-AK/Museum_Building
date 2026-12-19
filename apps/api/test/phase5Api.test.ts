import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "../src/app.js";
import {
  MemoryMuseumRepository,
  MemoryPrivateObjectStore,
} from "../src/core/ports.js";
import { validateAndSanitizeMediaBytes } from "../src/core/mediaSanitizer.js";

function loadFixtureMuseum(): Record<string, unknown> {
  const fixturePath = resolve(
    process.cwd(),
    "../../packages/shared/examples/museum.example.json",
  );
  return JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
}

/**
 * Minimal valid JPEG with an embedded APP1 EXIF/GPS segment containing a secret GPS marker.
 */
function makeJpegWithExif(width = 320, height = 240): Uint8Array {
  const exifText = new TextEncoder().encode("Exif\0\0GPS_COORDS_33.89_35.50");
  const app1Len = exifText.length + 2;
  const app1 = new Uint8Array(2 + app1Len);
  app1[0] = 0xff;
  app1[1] = 0xe1;
  app1[2] = (app1Len >>> 8) & 0xff;
  app1[3] = app1Len & 0xff;
  app1.set(exifText, 4);

  // SOF0 segment with exact dimensions
  const sofBody = new Uint8Array([
    8,
    (height >>> 8) & 0xff,
    height & 0xff,
    (width >>> 8) & 0xff,
    width & 0xff,
    3,
    1,
    0x11,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ]);
  const sofLen = sofBody.length + 2;
  const sof0 = new Uint8Array(2 + sofLen);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0[2] = (sofLen >>> 8) & 0xff;
  sof0[3] = sofLen & 0xff;
  sof0.set(sofBody, 4);

  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xff, 0xd9]);
  const out = new Uint8Array(2 + app1.length + sof0.length + sos.length);
  out[0] = 0xff;
  out[1] = 0xd8;
  out.set(app1, 2);
  out.set(sof0, 2 + app1.length);
  out.set(sos, 2 + app1.length + sof0.length);
  return out;
}

function makeFakeMp4(): Uint8Array {
  return new Uint8Array([
    0x00, 0x00, 0x00, 0x18,
    0x66, 0x74, 0x79, 0x70, // "ftyp"
    0x69, 0x73, 0x6f, 0x6d, // "isom"
    0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d,
    0x69, 0x73, 0x6f, 0x32,
  ]);
}

describe("Phase 5 — Museum API, Private Media, Sharing & Security", () => {
  it("validates MuseumSchema on create/update and rejects invalid payloads", async () => {
    const app = await buildApp({ signingSecret: "test-secret-phase5-0123456789" });

    const invalid = await app.inject({
      method: "POST",
      url: "/api/museums",
      payload: { broken: true },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe("INVALID_MUSEUM_SCHEMA");

    // No public museum listing endpoint exists
    const listAttempt = await app.inject({ method: "GET", url: "/api/museums" });
    expect(listAttempt.statusCode).toBe(404);

    const museum = loadFixtureMuseum();
    // Create an empty staging museum container first, then update it cleanly
    const emptyMuseum = { ...museum, artworks: [], audioNotes: [] };
    const created = await app.inject({
      method: "POST",
      url: "/api/museums",
      payload: emptyMuseum,
    });
    expect(created.statusCode).toBe(201);
    expect(created.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(created.headers["referrer-policy"]).toBe("no-referrer");
    expect(created.headers["x-content-type-options"]).toBe("nosniff");
    expect(created.headers["cache-control"]).toBe("no-store");

    const { museumId, ownerToken } = created.json();
    expect(ownerToken).toMatch(/^om_own_[0-9a-f]{64}$/); // 256-bit owner token

    // Update requires valid owner token
    const unauthUpdate = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      payload: emptyMuseum,
    });
    expect(unauthUpdate.statusCode).toBe(401);

    // Updating with artworks whose media has NOT been uploaded/finalized must be rejected (400 MEDIA_NOT_READY)
    const missingMediaUpdate = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: museum,
    });
    expect(missingMediaUpdate.statusCode).toBe(400);
    expect(missingMediaUpdate.json().code).toBe("MEDIA_NOT_READY");

    const updated = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: emptyMuseum,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().revision).toBe(2);

    await app.close();
  });

  it("enforces server-side EXIF/GPS stripping, signed single-use upload URLs, expiry, and honest video metadata", async () => {
    let now = 1_750_000_000_000;
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const app = await buildApp({
      repo,
      objects,
      signingSecret: "test-secret-phase5-media-0123456789",
      nowFn: () => now,
    });

    const museum = loadFixtureMuseum();
    const created = await app.inject({ method: "POST", url: "/api/museums", payload: museum });
    const { museumId, ownerToken } = created.json();

    // 1. Request signed upload URL for a JPEG with embedded GPS EXIF
    const jpegWithExif = makeJpegWithExif(640, 480);
    const reqUp = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/upload-url`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {
        mediaId: "m_photo_1",
        variant: "large",
        mimeType: "image/jpeg",
        sizeBytes: jpegWithExif.length,
      },
    });
    expect(reqUp.statusCode).toBe(201);
    const { uploadId, uploadToken, objectKey } = reqUp.json();
    expect(objectKey).toMatch(/^obj_/);

    // 2. Spoofed payload (HTML pretending to be JPEG) is rejected server-side
    const spoofed = await app.inject({
      method: "PUT",
      url: `/api/media/upload/${uploadId}`,
      headers: {
        "Content-Type": "image/jpeg",
        "X-Upload-Token": uploadToken,
      },
      payload: Buffer.from("<html><script>evil()</script></html>"),
    });
    expect(spoofed.statusCode).toBe(400);
    expect(spoofed.json().code).toBe("UNSUPPORTED_MEDIA_TYPE");

    // 3. Real JPEG upload succeeds, strips GPS EXIF server-side, and verifies dimensions
    const upOk = await app.inject({
      method: "PUT",
      url: `/api/media/upload/${uploadId}`,
      headers: {
        "Content-Type": "image/jpeg",
        "X-Upload-Token": uploadToken,
      },
      payload: Buffer.from(jpegWithExif),
    });
    expect(upOk.statusCode).toBe(200);
    const upBody = upOk.json();
    expect(upBody.exifStripped).toBe(true);
    expect(upBody.metadataSanitized).toBe(true);
    expect(upBody.width).toBe(640);
    expect(upBody.height).toBe(480);

    // Confirm private object bytes in storage do NOT contain the GPS string!
    const stored = await objects.getObject(upBody.objectKey as string);
    expect(stored).not.toBeNull();
    const storedText = new TextDecoder("latin1").decode(stored!.bytes);
    expect(storedText).not.toContain("GPS_COORDS");

    // 4. Reusing a single-use upload URL fails with 409
    const replay = await app.inject({
      method: "PUT",
      url: `/api/media/upload/${uploadId}`,
      headers: {
        "Content-Type": "image/jpeg",
        "X-Upload-Token": uploadToken,
      },
      payload: Buffer.from(jpegWithExif),
    });
    expect(replay.statusCode).toBe(409);

    // 5. Finalize promotes media to ready
    const fin = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/m_photo_1/finalize`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { uploadIds: [uploadId] },
    });
    expect(fin.statusCode).toBe(200);
    expect(fin.json().variants[0].exifStripped).toBe(true);

    // 6. Video upload honestly reports exifStripped: false, metadataSanitized: false
    const videoSan = await validateAndSanitizeMediaBytes(makeFakeMp4(), "video", "video/mp4");
    expect(videoSan.ok).toBe(true);
    if (videoSan.ok) {
      expect(videoSan.exifStripped).toBe(false);
      expect(videoSan.metadataSanitized).toBe(false);
    }

    // 7. Incomplete upload past TTL is expired & cleaned up automatically
    const pendingReq = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/upload-url`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {
        mediaId: "m_abandoned",
        variant: "thumb",
        mimeType: "image/jpeg",
        sizeBytes: jpegWithExif.length,
      },
    });
    const abandoned = pendingReq.json();
    // Advance clock past 5-minute TTL
    now += 6 * 60 * 1000;
    const expiredPut = await app.inject({
      method: "PUT",
      url: `/api/media/upload/${abandoned.uploadId}`,
      headers: {
        "Content-Type": "image/jpeg",
        "X-Upload-Token": abandoned.uploadToken,
      },
      payload: Buffer.from(jpegWithExif),
    });
    expect(expiredPut.statusCode).toBe(410);
    expect(expiredPut.json().code).toBe("UPLOAD_URL_EXPIRED");

    // Trigger opportunistic cleanup by requesting another upload URL
    await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/upload-url`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {
        mediaId: "m_photo_2",
        variant: "thumb",
        mimeType: "image/jpeg",
        sizeBytes: jpegWithExif.length,
      },
    });
    expect(await repo.getMediaObjectByUploadId(abandoned.uploadId)).toBeNull();

    await app.close();
  });

  it("enforces >=128-bit guest tokens, creator/guest auth separation, passcodes, rate limiting, expiry, revocation, and delete-everything", async () => {
    let now = 1_750_000_000_000;
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const app = await buildApp({
      repo,
      objects,
      signingSecret: "test-secret-phase5-share-0123456789",
      nowFn: () => now,
    });

    const museum = loadFixtureMuseum();
    const firstArt = (museum.artworks as Array<Record<string, unknown>>)[0]!;
    const singleArtworkMuseum = {
      ...museum,
      artworks: [
        {
          ...firstArt,
          id: "art_shared_1",
          audioNoteId: undefined,
          media: {
            ...(firstArt.media as Record<string, unknown>),
            mediaId: "m_shared",
          },
        },
      ],
      audioNotes: [],
    };
    const stagingMuseum = { ...singleArtworkMuseum, artworks: [], audioNotes: [] };
    const created = await app.inject({ method: "POST", url: "/api/museums", payload: stagingMuseum });
    const { museumId, ownerToken } = created.json();

    // Upload and finalize BOTH required variants (thumb + large) for m_shared
    const jpeg = makeJpegWithExif(400, 300);
    const upReqThumb = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/upload-url`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { mediaId: "m_shared", variant: "thumb", mimeType: "image/jpeg", sizeBytes: jpeg.length },
    });
    const thumbUp = upReqThumb.json();
    await app.inject({
      method: "PUT",
      url: `/api/media/upload/${thumbUp.uploadId}`,
      headers: { "Content-Type": "image/jpeg", "X-Upload-Token": thumbUp.uploadToken },
      payload: Buffer.from(jpeg),
    });

    const upReq = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/upload-url`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { mediaId: "m_shared", variant: "large", mimeType: "image/jpeg", sizeBytes: jpeg.length },
    });
    const { uploadId, uploadToken } = upReq.json();
    const putLargeRes = await app.inject({
      method: "PUT",
      url: `/api/media/upload/${uploadId}`,
      headers: { "Content-Type": "image/jpeg", "X-Upload-Token": uploadToken },
      payload: Buffer.from(jpeg),
    });
    expect(putLargeRes.statusCode).toBe(200);
    const committedObjectKey = (putLargeRes.json() as { objectKey: string }).objectKey;
    await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/m_shared/finalize`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { uploadIds: [thumbUp.uploadId, uploadId] },
    });

    // Commit museum referencing m_shared now that both variants are ready
    const commitRes = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: singleArtworkMuseum,
    });
    expect(commitRes.statusCode).toBe(200);

    // Create passcode-protected share link expiring in 2 hours
    const shareRes = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { passcode: "roses-2026", expiresInHours: 2 },
    });
    expect(shareRes.statusCode).toBe(201);
    const { shareToken } = shareRes.json();
    // 160-bit token (`om_sh_` + 40 hex chars >= 128 bits)
    expect(shareToken).toMatch(/^om_sh_[0-9a-f]{40}$/);

    // Guest share token MUST NEVER grant creator edit/delete authority!
    const guestAsOwnerPut = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${shareToken}` },
      payload: museum,
    });
    expect(guestAsOwnerPut.statusCode).toBe(401);

    const guestAsOwnerDel = await app.inject({
      method: "DELETE",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${shareToken}` },
    });
    expect(guestAsOwnerDel.statusCode).toBe(401);

    // Inspect reports passcode_required without leaking artworks or mediaUrls
    const inspect = await app.inject({
      method: "POST",
      url: "/api/share/inspect",
      payload: { shareToken },
    });
    expect(inspect.statusCode).toBe(200);
    expect(inspect.json().status).toBe("passcode_required");
    expect(inspect.json().mediaUrls).toBeUndefined();

    // Wrong passcode rate limiting (5 failures -> 429 lockout)
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const bad = await app.inject({
        method: "POST",
        url: "/api/share/unlock",
        payload: { shareToken, passcode: "wrong-code" },
      });
      expect(bad.statusCode).toBe(401);
      expect(bad.json().code).toBe("WRONG_PASSCODE");
    }
    const fifthBad = await app.inject({
      method: "POST",
      url: "/api/share/unlock",
      payload: { shareToken, passcode: "wrong-code" },
    });
    expect(fifthBad.statusCode).toBe(429);
    expect(fifthBad.json().code).toBe("PASSCODE_RATE_LIMITED");

    // Advance past 15-min lockout window -> correct passcode succeeds!
    now += 16 * 60 * 1000;
    const unlock = await app.inject({
      method: "POST",
      url: "/api/share/unlock",
      payload: { shareToken, passcode: "roses-2026" },
    });
    expect(unlock.statusCode).toBe(200);
    const unlockBody = unlock.json();
    expect(unlockBody.museum.id).toBe(museumId);
    const signedDesc = unlockBody.mediaUrls.m_shared.large;
    expect(signedDesc).toBeDefined();

    // Private media download without token -> 401
    const dlUrlPath = new URL(signedDesc.url as string).pathname;
    const noTok = await app.inject({
      method: "GET",
      url: dlUrlPath,
    });
    expect(noTok.statusCode).toBe(401);

    // Private media download WITH valid signed header -> 200 sanitized image bytes
    const dlOk = await app.inject({
      method: "GET",
      url: dlUrlPath,
      headers: { "X-Media-Token": signedDesc.token },
    });
    expect(dlOk.statusCode).toBe(200);
    expect(dlOk.headers["content-type"]).toContain("image/jpeg");

    // Stop sharing (revoke) IMMEDIATELY blocks both share unlock AND already-issued guest media URLs!
    const rev = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share/revoke`,
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(rev.statusCode).toBe(200);
    expect(rev.json().revoked).toBe(true);

    const afterRevInspect = await app.inject({
      method: "POST",
      url: "/api/share/inspect",
      payload: { shareToken },
    });
    expect(afterRevInspect.statusCode).toBe(410);
    expect(afterRevInspect.json().code).toBe("SHARE_REVOKED");

    const afterRevMedia = await app.inject({
      method: "GET",
      url: dlUrlPath,
      headers: { "X-Media-Token": signedDesc.token },
    });
    expect(afterRevMedia.statusCode).toBe(410);

    // Re-share with short 1-hour expiry and verify expiry enforcement
    const share2 = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { expiresInHours: 1 },
    });
    const token2 = share2.json().shareToken;
    now += 61 * 60 * 1000;
    const expiredInspect = await app.inject({
      method: "POST",
      url: "/api/share/inspect",
      payload: { shareToken: token2 },
    });
    expect(expiredInspect.statusCode).toBe(410);
    expect(expiredInspect.json().code).toBe("SHARE_EXPIRED");

    // Delete Everything removes BOTH museum metadata AND private object storage!
    expect(objects.listKeys()).toContain(committedObjectKey);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().deletedObjectsCount).toBe(2);
    expect(objects.listKeys()).toHaveLength(0);
    expect(await repo.getMuseum(museumId)).toBeNull();

    await app.close();
  });

  it("enforces tight CORS allow-list and rejects arbitrary origins", async () => {
    const app = await buildApp({
      signingSecret: "test-secret-cors-0123456789",
      allowedOrigins: ["https://aliiis-museum-web.static.hf.space"],
    });

    const allowed = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: {
        Origin: "https://aliiis-museum-web.static.hf.space",
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );

    const blocked = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: {
        Origin: "https://evil.example.com",
        "Access-Control-Request-Method": "GET",
      },
    });
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();

    await app.close();
  });

  it("prunes obsolete remote media objects atomically when artworks are replaced on republish", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const app = await buildApp({
      repo,
      objects,
      signingSecret: "test-secret-prune-0123456789",
    });

    const base = loadFixtureMuseum();
    const templateArt = (base.artworks as Array<Record<string, unknown>>)[0]!;
    const makeDocWithMedia = (mediaId: string) => ({
      ...base,
      artworks: [
        {
          ...templateArt,
          id: `art_${mediaId}`,
          audioNoteId: undefined,
          media: {
            ...(templateArt.media as Record<string, unknown>),
            mediaId,
          },
        },
      ],
      audioNotes: [],
    });

    const created = await app.inject({
      method: "POST",
      url: "/api/museums",
      payload: { ...base, artworks: [], audioNotes: [] },
    });
    const { museumId, ownerToken } = created.json();
    const jpeg = makeJpegWithExif(320, 240);

    const uploadPair = async (mediaId: string): Promise<string[]> => {
      const keys: string[] = [];
      const uploadIds: string[] = [];
      for (const variant of ["thumb", "large"] as const) {
        const req = await app.inject({
          method: "POST",
          url: `/api/museums/${museumId}/media/upload-url`,
          headers: { Authorization: `Bearer ${ownerToken}` },
          payload: { mediaId, variant, mimeType: "image/jpeg", sizeBytes: jpeg.length },
        });
        const data = req.json();
        uploadIds.push(data.uploadId);
        const putMediaRes = await app.inject({
          method: "PUT",
          url: `/api/media/upload/${data.uploadId}`,
          headers: { "Content-Type": "image/jpeg", "X-Upload-Token": data.uploadToken },
          payload: Buffer.from(jpeg),
        });
        expect(putMediaRes.statusCode).toBe(200);
        keys.push((putMediaRes.json() as { objectKey: string }).objectKey);
      }
      await app.inject({
        method: "POST",
        url: `/api/museums/${museumId}/media/${mediaId}/finalize`,
        headers: { Authorization: `Bearer ${ownerToken}` },
        payload: { uploadIds },
      });
      return keys;
    };

    const keysA = await uploadPair("m_old_a");
    const putA = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: makeDocWithMedia("m_old_a"),
    });
    expect(putA.statusCode).toBe(200);
    expect(objects.listKeys()).toHaveLength(2);

    // Attempting to overwrite with m_new_b BEFORE m_new_b is uploaded fails and leaves m_old_a intact
    const prematurePut = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: makeDocWithMedia("m_new_b"),
    });
    expect(prematurePut.statusCode).toBe(400);
    expect(prematurePut.json().code).toBe("MEDIA_NOT_READY");
    expect((await repo.getMuseum(museumId))?.document.artworks[0]?.media.mediaId).toBe("m_old_a");

    // Now upload & finalize m_new_b, then commit -> obsolete keysA are pruned automatically!
    const keysB = await uploadPair("m_new_b");
    const putB = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: makeDocWithMedia("m_new_b"),
    });
    expect(putB.statusCode).toBe(200);
    expect(putB.json().prunedMediaCount).toBe(2);

    const remainingKeys = objects.listKeys();
    expect(remainingKeys).toHaveLength(2);
    for (const k of keysA) expect(remainingKeys).not.toContain(k);
    for (const k of keysB) expect(remainingKeys).toContain(k);

    await app.close();
  });
});
