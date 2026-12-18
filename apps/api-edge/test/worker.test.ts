import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { VARIANT_MAX_BYTES } from "../../api/src/core/mediaSanitizer.js";
import { MuseumApiService } from "../../api/src/core/service.js";
import { D1MuseumRepository, KvPrivateObjectStore } from "../src/d1Repo.js";
import worker, { MAX_CONTROL_JSON_BYTES, type Env } from "../src/index.js";

const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");

/**
 * Lightweight real-SQLite D1Database shim using Node 22 built-in `node:sqlite` (`DatabaseSync`),
 * initialized from the exact production `apps/api-edge/schema.sql`.
 */
function createSqliteD1Shim(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  raw.exec(SCHEMA_SQL);

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement => {
    const stmt = {
      bind(...values: unknown[]) {
        return makeStmt(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const prepared = raw.prepare(sql);
        const row = prepared.get(...(params as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] ?? null) as T;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const prepared = raw.prepare(sql);
        const rows = prepared.all(...(params as never[])) as T[];
        return {
          results: rows,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: rows.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        };
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const prepared = raw.prepare(sql);
        const info = prepared.run(...(params as never[]));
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
        throw new Error("raw() not implemented in test shim");
      },
    };
    return stmt as unknown as D1PreparedStatement;
  };

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const results: D1Result<T>[] = [];
      raw.exec("BEGIN");
      try {
        for (const s of statements) {
          results.push(await s.run<T>());
        }
        raw.exec("COMMIT");
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
      return results;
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

function createMockKv(): {
  kv: KVNamespace;
  entries: Map<string, { value: ArrayBuffer; metadata?: unknown }>;
} {
  const entries = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  const kv = {
    async put(key: string, value: ArrayBuffer | string, opts?: { metadata?: unknown }) {
      const buf: ArrayBuffer =
        typeof value === "string"
          ? new Uint8Array(new TextEncoder().encode(value)).buffer
          : value.slice(0);
      entries.set(key, { value: buf, metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const item = entries.get(key);
      if (!item) return { value: null, metadata: null, cacheStatus: null };
      return {
        value: item.value.slice(0),
        metadata: item.metadata ?? null,
        cacheStatus: null,
      };
    },
    async delete(key: string) {
      entries.delete(key);
    },
  } as unknown as KVNamespace;
  return { kv, entries };
}

function makeEnv(): {
  env: Env;
  rawDb: DatabaseSync;
  kvEntries: Map<string, { value: ArrayBuffer; metadata?: unknown }>;
} {
  const { db, raw } = createSqliteD1Shim();
  const { kv, entries } = createMockKv();
  return {
    env: {
      MUSEUM_DB: db,
      MUSEUM_MEDIA_KV: kv,
      API_SIGNING_SECRET: "test-edge-signing-secret-0123456789",
      CORS_ORIGINS: "https://aliiis-museum-web.static.hf.space,http://localhost:5173",
    },
    rawDb: raw,
    kvEntries: entries,
  };
}

function loadFixtureEmptyMuseum(): Record<string, unknown> {
  const fixturePath = resolve(
    process.cwd(),
    "../../packages/shared/examples/museum.example.json",
  );
  const raw = JSON.parse(readFileSync(fixturePath, "utf8")) as Record<string, unknown>;
  return { ...raw, artworks: [], audioNotes: [] };
}

/**
 * Generates a valid JPEG of an exact target byte length (for boundary-limit upload testing).
 */
function makeExactSizeJpeg(targetBytes: number, width = 64, height = 64): Uint8Array {
  const sof = new Uint8Array([
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >>> 8) & 0xff, height & 0xff,
    (width >>> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]);
  const sosHeader = new Uint8Array([
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
  ]);
  const minLen = 2 + sof.length + sosHeader.length + 2;
  if (targetBytes < minLen) throw new Error("targetBytes too small for valid JPEG");
  const out = new Uint8Array(targetBytes);
  let pos = 0;
  out[pos++] = 0xff;
  out[pos++] = 0xd8;
  out.set(sof, pos);
  pos += sof.length;
  out.set(sosHeader, pos);
  pos += sosHeader.length;
  // Fill scan data with safe non-0xFF bytes so EOI sits cleanly at the very end
  out.fill(0x42, pos, targetBytes - 2);
  out[targetBytes - 2] = 0xff;
  out[targetBytes - 1] = 0xd9;
  return out;
}

describe("our-museum-api Cloudflare Worker (apps/api-edge)", () => {
  it("serves GET /health and GET /robots.txt with strict privacy headers", async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/health", {
        headers: { Origin: "https://aliiis-museum-web.static.hf.space" },
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );
    const body = (await res.json()) as { ok: boolean; service: string; phase: number };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("museum-api-edge");
    expect(body.phase).toBe(5);

    const robots = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/robots.txt"),
      env,
    );
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain("Disallow: /");
  });

  it("blocks disallowed browser origins with HTTP 403", async () => {
    const { env } = makeEnv();
    const res = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/health", {
        headers: { Origin: "https://unauthorized.example.org" },
      }),
      env,
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("cleans up >100 expired uploads in exact batches without ever orphaning KV objects", async () => {
    const { env, rawDb, kvEntries } = makeEnv();
    const repo = new D1MuseumRepository(env.MUSEUM_DB);
    const objects = new KvPrivateObjectStore(env.MUSEUM_MEDIA_KV);
    const nowMs = 1_760_000_000_000;
    const service = new MuseumApiService({
      repo,
      objects,
      signingSecret: env.API_SIGNING_SECRET,
      nowFn: () => nowMs,
    });

    // Insert 250 expired unfinalized uploads + 2 active (ready & non-expired pending) rows
    const totalExpired = 250;
    for (let i = 0; i < totalExpired; i += 1) {
      const objectKey = `obj_exp_${i}`;
      await objects.putObject(objectKey, new Uint8Array([1, 2, 3]), "image/jpeg");
      await repo.createMediaObject({
        uploadId: `upl_exp_${i}`,
        museumId: "mus_cleanup_test",
        mediaId: `m_${i}`,
        variant: "thumb",
        objectKey,
        status: i % 2 === 0 ? "uploaded" : "pending",
        mimeType: "image/jpeg",
        sizeBytes: 3,
        exifStripped: false,
        metadataSanitized: false,
        createdAt: new Date(nowMs - 600_000).toISOString(),
        expiresAtMs: nowMs - 10_000 + i, // strictly <= nowMs
      });
    }

    // Add 1 ready object (must NEVER be deleted even if expiresAtMs <= nowMs)
    await objects.putObject("obj_ready_keep", new Uint8Array([9, 9]), "image/jpeg");
    await repo.createMediaObject({
      uploadId: "upl_ready_keep",
      museumId: "mus_cleanup_test",
      mediaId: "m_keep_ready",
      variant: "thumb",
      objectKey: "obj_ready_keep",
      status: "ready",
      mimeType: "image/jpeg",
      sizeBytes: 2,
      exifStripped: true,
      metadataSanitized: true,
      createdAt: new Date(nowMs - 600_000).toISOString(),
      expiresAtMs: nowMs - 50_000,
    });

    // Add 1 non-expired pending object (must NOT be deleted yet)
    await objects.putObject("obj_fresh_pending", new Uint8Array([8, 8]), "image/jpeg");
    await repo.createMediaObject({
      uploadId: "upl_fresh_pending",
      museumId: "mus_cleanup_test",
      mediaId: "m_keep_pending",
      variant: "thumb",
      objectKey: "obj_fresh_pending",
      status: "pending",
      mimeType: "image/jpeg",
      sizeBytes: 2,
      exifStripped: false,
      metadataSanitized: false,
      createdAt: new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + 300_000,
    });

    expect(kvEntries.size).toBe(252);

    // Run 1: cleans exact first batch of 100 rows AND their 100 KV objects (150 expired remain)
    const deleted1 = await service.cleanupExpiredUploads();
    expect(deleted1).toBe(100);
    expect(kvEntries.size).toBe(152);
    const remainingDbAfter1 = rawDb.prepare("SELECT COUNT(*) as c FROM media_objects").get() as { c: number };
    expect(remainingDbAfter1.c).toBe(152);

    // Run 2: cleans next 100
    const deleted2 = await service.cleanupExpiredUploads();
    expect(deleted2).toBe(100);
    expect(kvEntries.size).toBe(52);

    // Run 3: cleans final 50
    const deleted3 = await service.cleanupExpiredUploads();
    expect(deleted3).toBe(50);
    expect(kvEntries.size).toBe(2);

    // Run 4: nothing left to clean
    const deleted4 = await service.cleanupExpiredUploads();
    expect(deleted4).toBe(0);

    // Verify ONLY the ready & non-expired pending items remain in BOTH DB and KV (zero orphans!)
    expect(kvEntries.has("obj_ready_keep")).toBe(true);
    expect(kvEntries.has("obj_fresh_pending")).toBe(true);
    const remainingDbFinal = rawDb.prepare("SELECT COUNT(*) as c FROM media_objects").get() as { c: number };
    expect(remainingDbFinal.c).toBe(2);
  });

  it("enforces atomic rate limiting under concurrent requests without race conditions", async () => {
    const { env } = makeEnv();
    const repo = new D1MuseumRepository(env.MUSEUM_DB);
    const nowMs = 1_760_000_000_000;

    // Fire 20 simultaneous requests against a limit of 5
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        repo.consumeRateLimit("passcode:shr_race:203.0.113.10", 5, 15 * 60 * 1000, nowMs),
      ),
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const blockedCount = results.filter((r) => !r.allowed).length;
    expect(allowedCount).toBe(5);
    expect(blockedCount).toBe(15);

    // After the window expires, atomic reset allows exactly 5 again under concurrent burst
    const afterExpiry = await Promise.all(
      Array.from({ length: 12 }, () =>
        repo.consumeRateLimit(
          "passcode:shr_race:203.0.113.10",
          5,
          15 * 60 * 1000,
          nowMs + 15 * 60 * 1000 + 1,
        ),
      ),
    );
    expect(afterExpiry.filter((r) => r.allowed).length).toBe(5);
    expect(afterExpiry.filter((r) => !r.allowed).length).toBe(7);
  });

  it("protects Worker upload and JSON routes against unauthenticated, spoofed, and oversized streams", async () => {
    const { env, kvEntries } = makeEnv();

    // 1. Create a museum and request a signed upload URL for `thumb` (max 1 MiB)
    const createRes = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/api/museums", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadFixtureEmptyMuseum()),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const { museumId, ownerToken } = (await createRes.json()) as {
      museumId: string;
      ownerToken: string;
    };

    const requestUpload = async (mediaId: string) => {
      const res = await worker.fetch(
        new Request(`https://our-museum-api.workers.dev/api/museums/${museumId}/media/upload-url`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ownerToken}`,
          },
          body: JSON.stringify({
            mediaId,
            variant: "thumb",
            mimeType: "image/jpeg",
            sizeBytes: 1024,
          }),
        }),
        env,
      );
      expect(res.status).toBe(201);
      return (await res.json()) as { uploadId: string; uploadToken: string; objectKey: string };
    };

    // Helper creating a ReadableStream with highWaterMark: 0 so pull() ONLY fires on actual consumer reads
    const makeTrackedStream = (chunkCount: number, chunkSize: number) => {
      let pulled = 0;
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (pulled >= chunkCount) {
              controller.close();
              return;
            }
            pulled += 1;
            controller.enqueue(new Uint8Array(chunkSize));
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 },
      );
      return {
        stream,
        getPulled: () => pulled,
        wasCancelled: () => cancelled,
      };
    };

    // 2. Missing upload token -> rejected 401 BEFORE reading body stream!
    const up1 = await requestUpload("m_missing_tok");
    const trackedNoTok = makeTrackedStream(10, 64 * 1024);
    const noTokRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg" },
        body: trackedNoTok.stream,
        duplex: "half",
      } as RequestInit),
      env,
    );
    expect(noTokRes.status).toBe(401);
    expect(trackedNoTok.getPulled()).toBe(0);

    // 3. Invalid upload token -> rejected 403 BEFORE reading body stream!
    const trackedBadTok = makeTrackedStream(10, 64 * 1024);
    const badTokRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Upload-Token": "invalid.token.value",
        },
        body: trackedBadTok.stream,
        duplex: "half",
      } as RequestInit),
      env,
    );
    expect(badTokRes.status).toBe(403);
    expect(trackedBadTok.getPulled()).toBe(0);

    // 4. Oversized Content-Length header -> rejected 413 immediately WITHOUT pulling body stream!
    const trackedBigHdr = makeTrackedStream(30, 128 * 1024);
    const bigHdrRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Upload-Token": up1.uploadToken,
          "Content-Length": String(VARIANT_MAX_BYTES.thumb + 1),
        },
        body: trackedBigHdr.stream,
        duplex: "half",
      } as RequestInit),
      env,
    );
    expect(bigHdrRes.status).toBe(413);
    expect(trackedBigHdr.getPulled()).toBe(0);

    // 5. Missing Content-Length + oversized stream (> VARIANT_MAX_BYTES.thumb) -> rejected 413 early and cancelled!
    const chunkBytes = 128 * 1024;
    const maxExpectedPulls = Math.ceil(VARIANT_MAX_BYTES.thumb / chunkBytes) + 2;
    const trackedNoLen = makeTrackedStream(maxExpectedPulls + 20, chunkBytes);
    const noLenRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Upload-Token": up1.uploadToken,
        },
        body: trackedNoLen.stream,
        duplex: "half",
      } as RequestInit),
      env,
    );
    expect(noLenRes.status).toBe(413);
    expect(trackedNoLen.getPulled()).toBeLessThanOrEqual(maxExpectedPulls);
    expect(trackedNoLen.wasCancelled()).toBe(true);
    expect(kvEntries.size).toBe(0);

    // 6. Spoofed tiny Content-Length ("100") with oversized stream -> still rejected 413!
    const trackedSpoof = makeTrackedStream(maxExpectedPulls + 20, chunkBytes);
    const spoofRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Upload-Token": up1.uploadToken,
          "Content-Length": "100",
        },
        body: trackedSpoof.stream,
        duplex: "half",
      } as RequestInit),
      env,
    );
    expect(spoofRes.status).toBe(413);
    expect(trackedSpoof.getPulled()).toBeLessThanOrEqual(maxExpectedPulls);
    expect(kvEntries.size).toBe(0);

    // 7. Valid upload right at the exact permitted limit (VARIANT_MAX_BYTES.thumb = 1 MiB) -> 200 OK!
    const exactMaxJpeg = makeExactSizeJpeg(VARIANT_MAX_BYTES.thumb, 64, 64);
    expect(exactMaxJpeg.byteLength).toBe(VARIANT_MAX_BYTES.thumb);
    const validLimitRes = await worker.fetch(
      new Request(`https://our-museum-api.workers.dev/api/media/upload/${up1.uploadId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Upload-Token": up1.uploadToken,
        },
        body: exactMaxJpeg,
      }),
      env,
    );
    expect(validLimitRes.status).toBe(200);
    expect(kvEntries.has(up1.objectKey)).toBe(true);

    // 8. Oversized JSON payload on a control route (> 64 KiB on /api/share/inspect) -> 413!
    const hugeJson = JSON.stringify({ shareToken: "a".repeat(MAX_CONTROL_JSON_BYTES + 100) });
    const hugeJsonRes = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/api/share/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: hugeJson,
      }),
      env,
    );
    expect(hugeJsonRes.status).toBe(413);
  });
});
