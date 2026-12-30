import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "../src/app.js";
import { MemoryMuseumRepository, MemoryPrivateObjectStore } from "../src/core/ports.js";
import { validateAndSanitizeMediaBytes } from "../src/core/mediaSanitizer.js";

function loadFixtureMuseum(): Record<string, unknown> {
  const fixturePath = resolve(process.cwd(), "../../packages/shared/examples/museum.example.json");
  return JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
}

function makeWebpMasterWithExif(width = 3000, height = 2000): Uint8Array {
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x08; // EXIF flag
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  vp8x[4] = wMinus1 & 0xff;
  vp8x[5] = (wMinus1 >> 8) & 0xff;
  vp8x[6] = (wMinus1 >> 16) & 0xff;
  vp8x[7] = hMinus1 & 0xff;
  vp8x[8] = (hMinus1 >> 8) & 0xff;
  vp8x[9] = (hMinus1 >> 16) & 0xff;

  const vp8 = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
  const exif = new TextEncoder().encode("Exif\0\0GPS_MASTER_SECRET_33.89");

  const chunk = (tag: string, data: Uint8Array) => {
    const pad = data.length % 2;
    const out = new Uint8Array(8 + data.length + pad);
    for (let i = 0; i < 4; i += 1) out[i] = tag.charCodeAt(i);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  };

  const c1 = chunk("VP8X", vp8x);
  const c2 = chunk("VP8 ", vp8);
  const c3 = chunk("EXIF", exif);
  const size = 4 + c1.length + c2.length + c3.length;
  const buf = new Uint8Array(8 + size);
  buf.set(new TextEncoder().encode("RIFF"), 0);
  new DataView(buf.buffer).setUint32(4, size, true);
  buf.set(new TextEncoder().encode("WEBP"), 8);
  let o = 12;
  for (const c of [c1, c2, c3]) {
    buf.set(c, o);
    o += c.length;
  }
  return buf;
}

describe("Phase 12 — Private High-Res Master Storage, Auth, Privacy & Complete Deletion", () => {
  it("sanitizes WebP master metadata server-side and rejects spoofed/bomb master uploads", async () => {
    const rawMaster = makeWebpMasterWithExif(3000, 2000);
    const res = await validateAndSanitizeMediaBytes(rawMaster, "master", "image/webp");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.mimeType).toBe("image/webp");
      expect(res.width).toBe(3000);
      expect(res.height).toBe(2000);
      expect(res.exifStripped).toBe(true);
      const ascii = new TextDecoder("latin1").decode(res.bytes);
      expect(ascii).not.toContain("GPS_MASTER_SECRET");
    }

    // Reject decompression bomb (> 25 MP)
    const bombMaster = makeWebpMasterWithExif(6000, 5000);
    const bombRes = await validateAndSanitizeMediaBytes(bombMaster, "master", "image/webp");
    expect(bombRes.ok).toBe(false);
    if (!bombRes.ok) {
      expect(bombRes.code).toBe("INVALID_IMAGE_DIMENSIONS");
    }

    // Reject non-image spoofed payload as master
    const spoofed = await validateAndSanitizeMediaBytes(
      new TextEncoder().encode("<html><script>alert(1)</script></html>"),
      "master",
      "image/webp",
    );
    expect(spoofed.ok).toBe(false);
  });

  it("uploads private thumb+large+master, authorizes master via signed guest token, denies unauthorized/revoked access, and deletes ALL variants on Delete Everything", async () => {
    const repo = new MemoryMuseumRepository();
    const objects = new MemoryPrivateObjectStore();
    const app = await buildApp({
      signingSecret: "phase12-test-secret-0123456789abcd",
      repo,
      objects,
    });

    const fixture = loadFixtureMuseum();
    const created = await app.inject({
      method: "POST",
      url: "/api/museums",
      payload: { ...fixture, artworks: [], audioNotes: [] },
    });
    expect(created.statusCode).toBe(201);
    const { museumId, ownerToken } = created.json() as { museumId: string; ownerToken: string };

    // Upload thumb (512), large (2048), and master (3000) WebP variants
    const variants: Array<{ key: "thumb" | "large" | "master"; w: number; h: number }> = [
      { key: "thumb", w: 512, h: 341 },
      { key: "large", w: 2048, h: 1365 },
      { key: "master", w: 3000, h: 2000 },
    ];
    const uploadedKeys: string[] = [];
    const uploadIds: string[] = [];

    for (const v of variants) {
      const payloadBytes = makeWebpMasterWithExif(v.w, v.h);
      const urlRes = await app.inject({
        method: "POST",
        url: `/api/museums/${museumId}/media/upload-url`,
        headers: { Authorization: `Bearer ${ownerToken}` },
        payload: {
          mediaId: "m_p12_master",
          variant: v.key,
          mimeType: "image/webp",
          sizeBytes: payloadBytes.length,
        },
      });
      expect(urlRes.statusCode).toBe(201);
      const { uploadId, uploadToken, objectKey } = urlRes.json() as {
        uploadId: string;
        uploadToken: string;
        objectKey: string;
      };
      uploadedKeys.push(objectKey);
      uploadIds.push(uploadId);
      const putRes = await app.inject({
        method: "PUT",
        url: `/api/media/upload/${uploadId}`,
        headers: {
          "Content-Type": "image/webp",
          "X-Upload-Token": uploadToken,
        },
        payload: Buffer.from(payloadBytes),
      });
      expect(putRes.statusCode).toBe(200);
      expect(putRes.json().exifStripped).toBe(true);
    }

    const finRes = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/media/m_p12_master/finalize`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: { uploadIds },
    });
    expect(finRes.statusCode).toBe(200);

    // Attach artwork declaring thumb + large + master to museum
    const slots = (fixture.layout as { slots: Array<{ id: string; kind: string }> }).slots;
    const imgSlot = slots.find((s) => s.kind === "image")!;
    const updated = await app.inject({
      method: "PUT",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {
        ...fixture,
        artworks: [
          {
            id: "art_p12",
            slotId: imgSlot.id,
            media: {
              mediaId: "m_p12_master",
              kind: "image",
              width: 3000,
              height: 2000,
              masterWidth: 3000,
              masterHeight: 2000,
              hasAlpha: false,
              pipelineVersion: 2,
              blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
              variants: [
                { key: "thumb", width: 512, height: 341, mimeType: "image/webp" },
                { key: "large", width: 2048, height: 1365, mimeType: "image/webp" },
                { key: "master", width: 3000, height: 2000, mimeType: "image/webp" },
              ],
            },
            frameStyleId: "frame_wood_thin",
            order: 0,
          },
        ],
        audioNotes: [],
      },
    });
    expect(updated.statusCode).toBe(200);

    // Create private share link
    const shareRes = await app.inject({
      method: "POST",
      url: `/api/museums/${museumId}/share`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      payload: {},
    });
    expect(shareRes.statusCode).toBe(201);
    const { shareToken } = shareRes.json() as { shareToken: string };

    // Guest unlock returns signed descriptors for thumb, large, AND master
    const guestRes = await app.inject({
      method: "POST",
      url: "/api/share/unlock",
      payload: { shareToken },
    });
    expect(guestRes.statusCode).toBe(200);
    const guestBody = guestRes.json() as {
      mediaUrls: Record<string, Record<string, { url: string; token: string }>>;
    };
    const masterDesc = guestBody.mediaUrls["m_p12_master"]?.["master"];
    expect(masterDesc).toBeDefined();
    const masterPath = new URL(masterDesc!.url).pathname;

    // Unauthenticated request to master MUST be denied (401/403)
    const unauth = await app.inject({ method: "GET", url: masterPath });
    expect([401, 403]).toContain(unauth.statusCode);

    // Authorized guest receives sanitized master with strict noindex & private no-store headers
    const okMaster = await app.inject({
      method: "GET",
      url: masterPath,
      headers: { "X-Media-Token": masterDesc!.token },
    });
    expect(okMaster.statusCode).toBe(200);
    expect(okMaster.headers["x-robots-tag"]).toContain("noindex");
    expect(okMaster.headers["cache-control"]).toContain("no-store");
    expect(okMaster.rawPayload.toString("latin1")).not.toContain("GPS_MASTER_SECRET");

    // Delete Everything MUST purge thumb, large, AND master completely (zero orphaned objects)
    const delRes = await app.inject({
      method: "DELETE",
      url: `/api/museums/${museumId}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    const afterDelete = await app.inject({
      method: "GET",
      url: masterPath,
      headers: { "X-Media-Token": masterDesc!.token },
    });
    expect([401, 403, 404]).toContain(afterDelete.statusCode);
    for (const k of uploadedKeys) {
      expect(await objects.getObject(k)).toBeNull();
    }

    await app.close();
  });
});
