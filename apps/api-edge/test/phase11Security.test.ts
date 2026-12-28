import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MuseumSchema } from "@our-museum/shared";
import { validateAndSanitizeMediaBytes } from "../../api/src/core/mediaSanitizer.js";
import { MuseumApiService } from "../../api/src/core/service.js";
import { D1MuseumRepository, KvPrivateObjectStore } from "../src/d1Repo.js";
import worker, { type Env } from "../src/index.js";

const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");
const ORIGIN = "https://aliiis-museum-web.static.hf.space";
const SECRET = "phase11-hardening-secret-key-0123456789abcdef";

function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  raw.exec(SCHEMA_SQL);
  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
    ({
      bind(...values: unknown[]) {
        return makeStmt(sql, values);
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const row = raw.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        return (col ? (row[col] ?? null) : row) as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const rows = raw.prepare(sql).all(...(params as never[])) as T[];
        return {
          results: rows,
          success: true,
          meta: { duration: 0, size_after: 0, rows_read: rows.length, rows_written: 0, last_row_id: 0, changed_db: false, changes: 0 },
        };
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = raw.prepare(sql).run(...(params as never[]));
        return {
          results: [] as T[],
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes ?? 0),
            last_row_id: Number(info.lastInsertRowid ?? 0),
            changed_db: Number(info.changes ?? 0) > 0,
            changes: Number(info.changes ?? 0),
          },
        };
      },
      async raw(): Promise<unknown[]> {
        throw new Error("not implemented");
      },
    }) as unknown as D1PreparedStatement;

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    async batch<T = unknown>(stmts: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const out: D1Result<T>[] = [];
      raw.exec("BEGIN");
      try {
        for (const s of stmts) out.push(await s.run<T>());
        raw.exec("COMMIT");
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
      return out;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
  return { db, raw };
}

function createKv() {
  const entries = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  let failDeletes = false;
  let staleCacheMode = false;
  const kv = {
    async put(key: string, value: ArrayBuffer | string, opts?: { metadata?: unknown }) {
      const buf =
        typeof value === "string"
          ? new Uint8Array(new TextEncoder().encode(value)).buffer
          : value.slice(0);
      entries.set(key, { value: buf, metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const hit = entries.get(key);
      if (!hit) return { value: null, metadata: null, cacheStatus: null };
      return { value: hit.value.slice(0), metadata: hit.metadata ?? null, cacheStatus: null };
    },
    async delete(key: string) {
      if (failDeletes) throw new Error("Simulated KV delete failure");
      if (!staleCacheMode) entries.delete(key);
    },
  } as unknown as KVNamespace;
  return {
    kv,
    entries,
    setFailDeletes: (v: boolean) => {
      failDeletes = v;
    },
    setStaleCacheMode: (v: boolean) => {
      staleCacheMode = v;
    },
  };
}

/** Build a valid minimal PNG with custom IHDR width/height and optional tEXt/eXIf chunk. */
function makePng(width: number, height: number, withExif = false): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    // dummy CRC (server validates structure & dimensions)
    dv.setUint32(8 + data.length, 0x12345678, false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts: Uint8Array[] = [sig, makeChunk("IHDR", ihdr)];
  if (withExif) {
    parts.push(makeChunk("tEXt", new TextEncoder().encode("GPSPosition\x0031.2001N,29.9187E")));
  }
  parts.push(makeChunk("IDAT", new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x02, 0x00, 0x01])));
  parts.push(makeChunk("IEND", new Uint8Array(0)));
  const total = parts.reduce((a, b) => a + b.length, 0);
  const res = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    res.set(p, off);
    off += p.length;
  }
  return res;
}

function makeMp4HeaderBytes(size = 1024): Uint8Array {
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 24, false);
  out.set(new TextEncoder().encode("ftypisom"), 4);
  out.set(new TextEncoder().encode("avc1"), 16);
  return out;
}

function makeMuseumDoc(title: string) {
  const fixturePath = resolve(process.cwd(), "../../packages/shared/examples/museum.example.json");
  const base = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
  const layout = base.layout as { slots: Array<{ id: string; kind: string; special?: string }> };
  const imgSlots = layout.slots.filter((s) => s.kind === "image" || s.kind === "any");
  const slot1 = imgSlots[0]!;
  const slot2 = imgSlots[1]!;
  // Ensure there is a guestbook slot
  const gbSlot = layout.slots.find((s) => s.special === "guestbook") ?? {
    id: "slot_guestbook_p11",
    roomId: "lobby",
    kind: "text",
    special: "guestbook",
    position: [0.15, 1.5, 3],
    normal: [1, 0, 0],
    maxWidth: 1.8,
    maxHeight: 1.2,
    rotationY: 90,
  };
  if (!layout.slots.some((s) => s.special === "guestbook")) {
    layout.slots.push(gbSlot as never);
  }
  return MuseumSchema.parse({
    ...base,
    meta: {
      ...(base.meta as Record<string, unknown>),
      title: { en: title, ar: title },
    },
    artworks: [
      {
        id: "art_photo_1",
        slotId: slot1.id,
        caption: { en: "Alexandria shore" },
        media: {
          kind: "image",
          mediaId: "med_photo_1",
          width: 640,
          height: 480,
        },
      },
      {
        id: "art_video_1",
        slotId: slot2.id,
        caption: { en: "Short clip" },
        media: {
          kind: "video",
          mediaId: "med_video_1",
          width: 640,
          height: 360,
          durationSec: 4,
        },
      },
    ],
    audioNotes: [],
    settings: {
      allowGuestbook: true,
    },
  });
}

describe("Phase 11 P0 — Security Hardening, KV Consistency & Delete Everything", () => {
  it("rejects decompression bomb PNG (8192x8192 = 67 MP) and oversized thumb (> 2048px) while accepting valid images and stripping metadata", async () => {
    const bombPng = makePng(8192, 8192);
    const bombRes = await validateAndSanitizeMediaBytes(bombPng, "large", "image/png");
    expect(bombRes.ok).toBe(false);
    if (!bombRes.ok) expect(bombRes.code).toBe("INVALID_IMAGE_DIMENSIONS");

    const bigThumb = makePng(3000, 2000);
    const thumbRes = await validateAndSanitizeMediaBytes(bigThumb, "thumb", "image/png");
    expect(thumbRes.ok).toBe(false);
    if (!thumbRes.ok) expect(thumbRes.code).toBe("INVALID_IMAGE_DIMENSIONS");

    const validWithGps = makePng(1200, 900, true);
    const okRes = await validateAndSanitizeMediaBytes(validWithGps, "large", "image/png");
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.exifStripped).toBe(true);
      expect(okRes.metadataSanitized).toBe(true);
      expect(new TextDecoder("latin1").decode(okRes.bytes)).not.toContain("GPSPosition");
    }
  });

  it("enforces complete security headers on API responses, HEAD /health, and strict no-store on private media", async () => {
    const { db } = createSqliteD1();
    const { kv } = createKv();
    const env: Env = {
      MUSEUM_DB: db,
      MUSEUM_MEDIA_KV: kv,
      API_SIGNING_SECRET: SECRET,
      REALTIME_TICKET_SECRET: SECRET,
      CORS_ORIGINS: ORIGIN,
    };

    const headHealth = await worker.fetch(new Request("https://api.test/health", { method: "HEAD", headers: { Origin: ORIGIN } }), env);
    expect(headHealth.status).toBe(200);
    expect(headHealth.headers.get("X-Frame-Options")).toBe("DENY");
    expect(headHealth.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headHealth.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(headHealth.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(headHealth.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(headHealth.headers.get("Cache-Control")).toBe("no-store");
    expect(headHealth.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);

    // Disallowed origin gets 403 and no ACAO
    const badOrigin = await worker.fetch(
      new Request("https://api.test/health", { method: "GET", headers: { Origin: "https://evil.example" } }),
      env,
    );
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("enforces Delete Everything end-to-end across D1, KV outbox retry, realtime/voice closure, KV eventual consistency, and sibling isolation", async () => {
    const { db, raw } = createSqliteD1();
    const { kv, entries, setFailDeletes, setStaleCacheMode } = createKv();
    const rtCalls: string[] = [];
    const lkCalls: string[] = [];

    const service = new MuseumApiService({
      repo: new D1MuseumRepository(db),
      objects: new KvPrivateObjectStore(kv),
      signingSecret: SECRET,
      realtimeTicketSecret: SECRET,
      realtimeAdmin: {
        evictGuest: async (id) => {
          rtCalls.push(`evict:${id}`);
          return true;
        },
        closeRoom: async (id) => {
          rtCalls.push(`close:${id}`);
          return true;
        },
      },
      livekit: {
        isConfigured: () => true,
        issueParticipantToken: async () => ({
          ok: true,
          livekitUrl: "wss://lk.test",
          token: "tok",
          roomName: "r",
          identity: "host",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
        removeParticipant: async (id, role) => {
          lkCalls.push(`remove:${id}:${role}`);
          return true;
        },
        deleteRoom: async (id) => {
          lkCalls.push(`delete:${id}`);
          return true;
        },
      },
    });

    // Create two museums (A = disposable target, B = unrelated bystander that must remain untouched)
    const docA = makeMuseumDoc("Target Museum A");
    const docB = { ...makeMuseumDoc("Sibling Museum B"), artworks: [] };
    const createdA = await service.createMuseum(docA, "10.0.0.1");
    const createdB = await service.createMuseum(docB, "10.0.0.2");
    expect(createdA.status).toBe(201);
    expect(createdB.status).toBe(201);
    const { museumId: idA, ownerToken: tokA } = createdA.body as { museumId: string; ownerToken: string };
    const { museumId: idB, ownerToken: tokB } = createdB.body as { museumId: string; ownerToken: string };

    // Upload photo (thumb + large) + 2-chunk video (poster + 2 chunks) to Museum A
    const pngBytes = makePng(800, 600, true);
    const mp4Chunk0 = makeMp4HeaderBytes(1024);
    const mp4Chunk1 = new Uint8Array(512).fill(0x42);

    const uploadVariant = async (
      mediaId: string,
      variant: "thumb" | "large" | "poster" | "video",
      bytes: Uint8Array,
      mime: string,
      chunkIndex = 0,
      totalChunks = 1,
      totalSizeBytes?: number,
    ) => {
      const req = await service.requestUploadUrl(
        idA,
        `Bearer ${tokA}`,
        {
          mediaId,
          variant,
          mimeType: mime,
          sizeBytes: bytes.byteLength,
          ...(totalChunks > 1 ? { chunkIndex, totalChunks, totalSizeBytes } : {}),
        },
        "10.0.0.1",
        "https://api.test",
      );
      expect(req.status).toBe(201);
      const { uploadId, uploadToken } = req.body as { uploadId: string; uploadToken: string };
      const put = await service.handleSignedUpload(uploadId, uploadToken, bytes, mime, "10.0.0.1");
      expect(put.status).toBe(200);
      return uploadId;
    };

    const pThumb = await uploadVariant("med_photo_1", "thumb", pngBytes, "image/png");
    const pLarge = await uploadVariant("med_photo_1", "large", pngBytes, "image/png");
    expect((await service.finalizeMedia(idA, "med_photo_1", `Bearer ${tokA}`, { uploadIds: [pThumb, pLarge] })).status).toBe(200);

    const vPoster = await uploadVariant("med_video_1", "poster", pngBytes, "image/png");
    const vC0 = await uploadVariant("med_video_1", "video", mp4Chunk0, "video/mp4", 0, 2, 1536);
    const vC1 = await uploadVariant("med_video_1", "video", mp4Chunk1, "video/mp4", 1, 2, 1536);
    expect((await service.finalizeMedia(idA, "med_video_1", `Bearer ${tokA}`, { uploadIds: [vPoster, vC0, vC1] })).status).toBe(200);

    // Commit museum A, create passcode share link, submit guestbook entry, unlock guest signed URL
    expect((await service.updateMuseum(idA, `Bearer ${tokA}`, docA)).status).toBe(200);
    const shareRes = await service.upsertShareLink(idA, `Bearer ${tokA}`, { passcode: "2026" }, "10.0.0.1");
    expect(shareRes.status).toBe(201);
    const { shareToken } = shareRes.body as { shareToken: string };

    const gbSlot = docA.layout.slots.find((s) => s.special === "guestbook")!;
    const gbRes = await service.submitGuestGuestbookEntry(
      { shareToken, passcode: "2026", slotId: gbSlot.id, text: "Hello from guest" },
      "10.0.0.9",
    );
    expect(gbRes.status).toBe(201);

    const unlockRes = await service.unlockShare({ shareToken, passcode: "2026" }, "10.0.0.9", "https://api.test");
    expect(unlockRes.status).toBe(200);
    const mediaUrls = (unlockRes.body as { mediaUrls: Record<string, Record<string, { url: string; token: string }>> }).mediaUrls;
    const photoDesc = mediaUrls.med_photo_1!.large!;
    const photoKey = decodeURIComponent(photoDesc.url.split("/").pop()!);

    // Verify private download uses strict no-store before delete
    const dlOk = await service.downloadSignedMedia(photoKey, photoDesc.token, "10.0.0.9");
    expect(dlOk.status).toBe(200);
    expect(dlOk.headers?.["Cache-Control"]).toBe("private, no-store, no-transform");

    // Non-owner / guest / wrong-owner DELETE must fail
    expect((await service.deleteMuseum(idA, null)).status).toBe(401);
    expect((await service.deleteMuseum(idA, `Bearer ${shareToken}`)).status).toBe(401);
    expect((await service.deleteMuseum(idA, `Bearer ${tokB}`)).status).toBe(403);

    // Simulate KV delete failure on first Delete Everything -> must return 503 AND immediately block access!
    setFailDeletes(true);
    const delFail = await service.deleteMuseum(idA, `Bearer ${tokA}`);
    expect(delFail.status).toBe(503);
    expect((delFail.body as { code: string }).code).toBe("DELETION_INCOMPLETE");
    expect(rtCalls).toContain(`close:${idA}`);
    expect(lkCalls).toContain(`delete:${idA}`);

    // Strongly consistent D1 immediately ends share & signed media access EVEN WHILE KV still holds old bytes!
    expect((await service.inspectShare({ shareToken }, "10.0.0.9")).status).toBe(404);
    expect((await service.unlockShare({ shareToken, passcode: "2026" }, "10.0.0.9", "https://api.test")).status).toBe(404);
    expect((await service.downloadSignedMedia(photoKey, photoDesc.token, "10.0.0.9")).status).toBe(404);
    expect((await service.getOwnerMuseum(idA, `Bearer ${tokA}`, "https://api.test")).status).toBe(404);

    // Verify pending_object_deletions outbox retained all 5 KV objects
    const pendingRows = raw.prepare("SELECT COUNT(*) AS c FROM pending_object_deletions WHERE museum_id = ?").get(idA) as { c: number };
    expect(pendingRows.c).toBe(5);

    // KV recovers -> retry Delete Everything completes cleanly and removes tombstone + KV keys
    setFailDeletes(false);
    const delOk = await service.deleteMuseum(idA, `Bearer ${tokA}`);
    expect(delOk.status).toBe(200);
    expect((delOk.body as { deletedObjectsCount: number }).deletedObjectsCount).toBe(5);

    // Inspect D1 & KV directly: ZERO rows and ZERO KV keys remain for museum A
    expect((raw.prepare("SELECT COUNT(*) AS c FROM museums WHERE id = ?").get(idA) as { c: number }).c).toBe(0);
    expect((raw.prepare("SELECT COUNT(*) AS c FROM media_objects WHERE museum_id = ?").get(idA) as { c: number }).c).toBe(0);
    expect((raw.prepare("SELECT COUNT(*) AS c FROM share_links WHERE museum_id = ?").get(idA) as { c: number }).c).toBe(0);
    expect((raw.prepare("SELECT COUNT(*) AS c FROM pending_object_deletions WHERE museum_id = ?").get(idA) as { c: number }).c).toBe(0);
    expect(entries.size).toBe(0);

    // Repeat DELETE is safe (idempotent 404)
    expect((await service.deleteMuseum(idA, `Bearer ${tokA}`)).status).toBe(404);

    // Sibling museum B is completely unaffected!
    const getB = await service.getOwnerMuseum(idB, `Bearer ${tokB}`, "https://api.test");
    expect(getB.status).toBe(200);
    expect((getB.body as { museum: { meta: { title: { en?: string } } } }).museum.meta.title.en).toBe("Sibling Museum B");

    // Extra KV eventual-consistency check on Stop Sharing (revoke): even if KV keeps cached object, guest token is blocked immediately
    setStaleCacheMode(true);
    const shareB = await service.upsertShareLink(idB, `Bearer ${tokB}`, {}, "10.0.0.2");
    expect(shareB.status).toBe(201);
    expect((await service.revokeShareLink(idB, `Bearer ${tokB}`)).status).toBe(200);
    expect(rtCalls).toContain(`evict:${idB}`);
    expect(lkCalls).toContain(`remove:${idB}:guest`);
    expect((await service.inspectShare({ shareToken: (shareB.body as { shareToken: string }).shareToken }, "10.0.0.9")).status).toBe(410);
  });
});
