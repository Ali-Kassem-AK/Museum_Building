import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES,
  HF_BUCKET_FREE_ALLOWANCE_BYTES,
  KV_DEFAULT_SAFETY_HEADROOM_BYTES,
  KV_FREE_ALLOWANCE_BYTES,
  PROJECT_STORAGE_TARGET_BYTES,
  VIDEO_CHUNK_BYTES,
  resolveEffectiveStoragePolicy,
  type ProjectStorageSummary,
} from "@our-museum/shared";
import { MuseumApiService } from "../../api/src/core/service.js";
import { CompositeMigrationObjectStore } from "../src/compositeStore.js";
import { D1MuseumRepository, KvPrivateObjectStore } from "../src/d1Repo.js";
import { HfBucketPrivateObjectStore } from "../src/hfBucketStore.js";
import { assertValidHfObjectKey, signS3Request } from "../src/s3SigV4.js";
import worker, { type Env } from "../src/index.js";

const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");
const FIXTURE_MUSEUM = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
) as Record<string, unknown>;
const EMPTY_MUSEUM = { ...FIXTURE_MUSEUM, artworks: [], audioNotes: [] };

const GB = 1_000_000_000;
const MB = 1_000_000;
const ALIIIS_OTHER_PRIVATE_BYTES = 265_671_163; // AliiiS/ttm-persistent-backups (verified 2026-12-30)

function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  raw.exec(SCHEMA_SQL);

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement => {
    const stmt = {
      bind(...values: unknown[]) {
        return makeStmt(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const row = raw.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] ?? null) as T;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const rows = raw.prepare(sql).all(...(params as never[])) as T[];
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
        throw new Error("raw() unused");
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

function createMockKv() {
  const entries = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  const kv = {
    async put(key: string, value: ArrayBuffer | string, opts?: { metadata?: unknown }) {
      const buf =
        typeof value === "string"
          ? new Uint8Array(new TextEncoder().encode(value)).buffer
          : value.slice(0);
      entries.set(key, { value: buf, metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const item = entries.get(key);
      if (!item) return { value: null, metadata: null, cacheStatus: null };
      return { value: item.value.slice(0), metadata: item.metadata ?? null, cacheStatus: null };
    },
    async delete(key: string) {
      entries.delete(key);
    },
    async list() {
      return {
        keys: Array.from(entries.entries()).map(([name, item]) => ({
          name,
          metadata: item.metadata ?? null,
        })),
        list_complete: true,
        cacheStatus: null,
      };
    },
  } as unknown as KVNamespace;
  return { kv, entries };
}

/**
 * Faithful mocked Hugging Face Storage Buckets S3 gateway (`https://AliiiS.s3.hf.co`)
 * + CDN redirect (`https://us.aws.cdn.hf.co/...`).
 *
 * Enforces real HF S3 protocol behaviors:
 * - Requires AWS4-HMAC-SHA256 Authorization header on `s3.hf.co`
 * - Rejects `Authorization` header if leaked to CDN `us.aws.cdn.hf.co`!
 * - `GET` on `s3.hf.co` returns `302 Found` -> CDN URL (preserving Range on CDN request)
 * - Supports `PUT`, `HEAD`, `DELETE`, `POST ?delete`, `GET ?list-type=2`,
 *   `POST ?uploads`, `PUT ?partNumber=&uploadId=`, `POST ?uploadId=`, `DELETE ?uploadId=`
 * - Supports injectable outage simulation (`outage = true`)
 */
function createMockHfS3Gateway(bucketName = "our-museum-media") {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string; etag: string }>();
  const multiparts = new Map<
    string,
    {
      key: string;
      contentType: string;
      parts: Map<number, { bytes: Uint8Array; etag: string }>;
    }
  >();
  let uploadSeq = 0;
  let outage = false;
  let cdnRequestsSawAuthHeader = false;
  let totalS3Requests = 0;
  let totalCdnRequests = 0;

  const extractKey = (pathname: string): string => {
    const prefix = `/${bucketName}/`;
    if (!pathname.startsWith(prefix)) return "";
    return decodeURIComponent(pathname.slice(prefix.length));
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers ?? {});

    if (outage) {
      return new Response("<Error><Code>ServiceUnavailable</Code></Error>", { status: 503 });
    }

    // CDN host (`us.aws.cdn.hf.co`) — verifies SigV4 Authorization is NEVER leaked across redirect!
    if (url.hostname === "us.aws.cdn.hf.co") {
      totalCdnRequests += 1;
      if (headers.has("authorization")) {
        cdnRequestsSawAuthHeader = true;
        return new Response("Forbidden: Authorization header leaked to CDN", { status: 400 });
      }
      const key = decodeURIComponent(url.pathname.slice("/cdn/".length));
      const item = objects.get(key);
      if (!item) return new Response("Not Found", { status: 404 });
      const range = headers.get("range");
      if (range && range.startsWith("bytes=")) {
        const [startStr, endStr] = range.slice("bytes=".length).split("-");
        const start = Number(startStr);
        const end = Math.min(item.bytes.byteLength - 1, Number(endStr));
        const slice = item.bytes.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            "Content-Type": item.contentType,
            "Content-Length": String(slice.byteLength),
            "Content-Range": `bytes ${start}-${end}/${item.bytes.byteLength}`,
          },
        });
      }
      return new Response(item.bytes, {
        status: 200,
        headers: {
          "Content-Type": item.contentType,
          "Content-Length": String(item.bytes.byteLength),
        },
      });
    }

    // S3 Gateway host (`AliiiS.s3.hf.co`)
    totalS3Requests += 1;
    const auth = headers.get("authorization") ?? "";
    if (!auth.startsWith("AWS4-HMAC-SHA256 Credential=HFAK_TEST/")) {
      return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
    }

    const bucketRoot = `/${bucketName}`;

    // Bucket-level operations: ListObjectsV2, HeadBucket, Batch Delete
    if (url.pathname === bucketRoot || url.pathname === `${bucketRoot}/`) {
      if (method === "HEAD") {
        return new Response(null, { status: 200 });
      }
      if (method === "GET" && url.searchParams.get("list-type") === "2") {
        const prefix = url.searchParams.get("prefix") ?? "";
        const maxKeys = Number(url.searchParams.get("max-keys") ?? "1000");
        const startToken = url.searchParams.get("continuation-token");
        const matching = Array.from(objects.entries())
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        const startIdx = startToken ? Number(startToken) : 0;
        const page = matching.slice(startIdx, startIdx + maxKeys);
        const truncated = startIdx + maxKeys < matching.length;
        const xml =
          `<ListBucketResult>` +
          `<IsTruncated>${truncated ? "true" : "false"}</IsTruncated>` +
          (truncated ? `<NextContinuationToken>${startIdx + maxKeys}</NextContinuationToken>` : "") +
          page
            .map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.bytes.byteLength}</Size></Contents>`)
            .join("") +
          `</ListBucketResult>`;
        return new Response(xml, { status: 200, headers: { "Content-Type": "application/xml" } });
      }
      if (method === "POST" && url.searchParams.has("delete")) {
        const bodyText =
          typeof init?.body === "string"
            ? init.body
            : init?.body instanceof Uint8Array
              ? new TextDecoder().decode(init.body)
              : "";
        const keys = Array.from(bodyText.matchAll(/<Key>([^<]+)<\/Key>/g)).map((m) => m[1]!);
        for (const k of keys) objects.delete(k);
        const xml = `<DeleteResult>${keys.map((k) => `<Deleted><Key>${k}</Key></Deleted>`).join("")}</DeleteResult>`;
        return new Response(xml, { status: 200, headers: { "Content-Type": "application/xml" } });
      }
    }

    const key = extractKey(url.pathname);
    if (!key) return new Response("Bad key", { status: 400 });

    // Multipart initiate: POST /bucket/key?uploads=
    if (method === "POST" && url.searchParams.has("uploads")) {
      uploadSeq += 1;
      const uploadId = `hfmpu_${uploadSeq}`;
      multiparts.set(uploadId, {
        key,
        contentType: headers.get("content-type") ?? "application/octet-stream",
        parts: new Map(),
      });
      return new Response(
        `<InitiateMultipartUploadResult><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`,
        { status: 200, headers: { "Content-Type": "application/xml" } },
      );
    }

    // Multipart upload part: PUT /bucket/key?partNumber=N&uploadId=ID
    if (method === "PUT" && url.searchParams.has("uploadId") && url.searchParams.has("partNumber")) {
      const uploadId = url.searchParams.get("uploadId")!;
      const partNumber = Number(url.searchParams.get("partNumber"));
      const session = multiparts.get(uploadId);
      if (!session || session.key !== key) return new Response("NoSuchUpload", { status: 404 });
      const raw = init?.body instanceof Uint8Array ? new Uint8Array(init.body) : new Uint8Array(0);
      const etag = `"etag_hf_p${partNumber}_${raw.byteLength}"`;
      session.parts.set(partNumber, { bytes: raw, etag });
      return new Response(null, { status: 200, headers: { ETag: etag } });
    }

    // Multipart complete: POST /bucket/key?uploadId=ID
    if (method === "POST" && url.searchParams.has("uploadId")) {
      const uploadId = url.searchParams.get("uploadId")!;
      const session = multiparts.get(uploadId);
      if (!session || session.key !== key) return new Response("NoSuchUpload", { status: 404 });
      const sorted = Array.from(session.parts.entries()).sort(([a], [b]) => a - b);
      const total = sorted.reduce((acc, [, p]) => acc + p.bytes.byteLength, 0);
      const merged = new Uint8Array(total);
      let off = 0;
      for (const [, p] of sorted) {
        merged.set(p.bytes, off);
        off += p.bytes.byteLength;
      }
      objects.set(key, { bytes: merged, contentType: session.contentType, etag: `"merged_${total}"` });
      multiparts.delete(uploadId);
      return new Response(`<CompleteMultipartUploadResult><Key>${key}</Key></CompleteMultipartUploadResult>`, {
        status: 200,
        headers: { "Content-Type": "application/xml" },
      });
    }

    // Multipart abort: DELETE /bucket/key?uploadId=ID
    if (method === "DELETE" && url.searchParams.has("uploadId")) {
      multiparts.delete(url.searchParams.get("uploadId")!);
      return new Response(null, { status: 204 });
    }

    // Single PUT /bucket/key
    if (method === "PUT") {
      const raw = init?.body instanceof Uint8Array ? new Uint8Array(init.body) : new Uint8Array(0);
      const ct = headers.get("content-type") ?? "application/octet-stream";
      objects.set(key, { bytes: raw, contentType: ct, etag: `"put_${raw.byteLength}"` });
      return new Response(null, { status: 200, headers: { ETag: `"put_${raw.byteLength}"` } });
    }

    // HEAD /bucket/key
    if (method === "HEAD") {
      const item = objects.get(key);
      if (!item) return new Response(null, { status: 404 });
      return new Response(null, {
        status: 200,
        headers: {
          "Content-Type": item.contentType,
          "Content-Length": String(item.bytes.byteLength),
        },
      });
    }

    // GET /bucket/key -> authentic HF 302 redirect to CDN!
    if (method === "GET") {
      const item = objects.get(key);
      if (!item) return new Response("NoSuchKey", { status: 404 });
      return new Response(null, {
        status: 302,
        headers: {
          Location: `https://us.aws.cdn.hf.co/cdn/${encodeURIComponent(key)}`,
        },
      });
    }

    // DELETE /bucket/key
    if (method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }

    return new Response("Not Implemented", { status: 501 });
  };

  return {
    fetchImpl,
    objects,
    multiparts,
    setOutage(v: boolean) {
      outage = v;
    },
    getStats() {
      return { cdnRequestsSawAuthHeader, totalS3Requests, totalCdnRequests };
    },
  };
}

function makeMinimalJpeg(width = 1600, height = 1200): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0xaa, 0xbb,
    0xff, 0xd9,
  ]);
}

function makeMp4Bytes(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  buf.set([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x61, 0x76, 0x63, 0x31,
  ]);
  for (let i = 24; i < sizeBytes; i += 1) buf[i] = i & 0xff;
  return buf;
}

describe("Hugging Face Storage Buckets Provider — 100 GB Target, SigV4, Security & Migration", () => {
  it("resolves 100 GB HF Storage Bucket policy safely, subtracting AliiiS other usage + 5 GB headroom", () => {
    const cleanHf = resolveEffectiveStoragePolicy({ backend: "hf-bucket" });
    expect(cleanHf.requestedTargetBytes).toBe(PROJECT_STORAGE_TARGET_BYTES);
    expect(cleanHf.accountFreeAllowanceBytes).toBe(HF_BUCKET_FREE_ALLOWANCE_BYTES);
    expect(cleanHf.effectiveBudgetBytes).toBe(
      HF_BUCKET_FREE_ALLOWANCE_BYTES - HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES,
    ); // 95 GB with 5 GB safety margin
    expect(cleanHf.clampedByFreeTier).toBe(true);

    // Exact verified AliiiS account usage (265,671,163 B in AliiiS/ttm-persistent-backups)
    const aliiisHf = resolveEffectiveStoragePolicy({
      backend: "hf-bucket",
      otherAccountUsageBytes: ALIIIS_OTHER_PRIVATE_BYTES,
    });
    expect(aliiisHf.effectiveBudgetBytes).toBe(
      HF_BUCKET_FREE_ALLOWANCE_BYTES - ALIIIS_OTHER_PRIVATE_BYTES - HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES,
    ); // 94,734,328,837 B (~94.73 GB)

    // Never permits exceeding 100 GB even if env asks for 500 GB
    const clampedHigh = resolveEffectiveStoragePolicy({
      backend: "hf-bucket",
      requestedTargetBytes: 500 * GB,
      safetyHeadroomBytes: 0,
    });
    expect(clampedHigh.requestedTargetBytes).toBe(100 * GB);
    expect(clampedHigh.effectiveBudgetBytes).toBe(100 * GB);

    // KV fallback strictly uses KV Free 950 MB (never leaks HF other usage into KV!)
    const kvDefault = resolveEffectiveStoragePolicy({ backend: "kv" });
    expect(kvDefault.effectiveBudgetBytes).toBe(
      KV_FREE_ALLOWANCE_BYTES - KV_DEFAULT_SAFETY_HEADROOM_BYTES,
    );
  });

  it("validates HF object keys strictly and signs AWS SigV4 requests deterministically", async () => {
    expect(() => assertValidHfObjectKey("mus_1/med_1/master/upl_1")).not.toThrow();
    expect(() => assertValidHfObjectKey("/leading-slash")).toThrow();
    expect(() => assertValidHfObjectKey("a//b")).toThrow();
    expect(() => assertValidHfObjectKey("mus_1/../secret")).toThrow();
    expect(() => assertValidHfObjectKey("mus_1\\bad")).toThrow();

    const signed = await signS3Request({
      method: "PUT",
      url: new URL("https://AliiiS.s3.hf.co/our-museum-media/mus_1/med_1/large/upl_1"),
      credentials: {
        accessKeyId: "HFAK_TEST",
        secretAccessKey: "hfsk_secret_value_never_logged",
      },
      headers: { "Content-Type": "image/jpeg" },
      now: new Date("2026-12-31T01:02:03Z"),
    });
    expect(signed["Authorization"]).toMatch(
      /^AWS4-HMAC-SHA256 Credential=HFAK_TEST\/20261231\/us-east-1\/s3\/aws4_request, SignedHeaders=/,
    );
    expect(signed["x-amz-date"]).toBe("20261231T010203Z");
    expect(signed["x-amz-content-sha256"]).toBe("UNSIGNED-PAYLOAD");

    const signedWithHash = await signS3Request({
      method: "POST",
      url: new URL("https://AliiiS.s3.hf.co/our-museum-media?delete="),
      credentials: {
        accessKeyId: "HFAK_TEST",
        secretAccessKey: "hfsk_secret_value_never_logged",
      },
      payloadBytes: new Uint8Array([1, 2, 3]),
      now: new Date("2026-12-31T01:02:03Z"),
    });
    expect(signedWithHash["x-amz-content-sha256"]).toHaveLength(64);
  });

  it("handles PutObject, 302 CDN Range 206 streaming without leaking SigV4 auth, Multipart, List, and Delete", async () => {
    const mockS3 = createMockHfS3Gateway("our-museum-media");
    const store = new HfBucketPrivateObjectStore({
      namespace: "AliiiS",
      bucketName: "our-museum-media",
      accessKeyId: "HFAK_TEST",
      secretAccessKey: "hfsk_test_secret",
      fetchImpl: mockS3.fetchImpl,
    });

    const health = await store.checkHealth();
    expect(health.ok).toBe(true);

    // 1) Put + Head + Get + Range 206 over 302 CDN redirect
    const photo = makeMinimalJpeg(2048, 1536);
    await store.putObject("mus_1/med_1/large/u1", photo, "image/jpeg");
    const head = await store.headObject("mus_1/med_1/large/u1");
    expect(head?.sizeBytes).toBe(photo.byteLength);

    const streamed = await store.getObjectStream("mus_1/med_1/large/u1", { offset: 4, length: 8 });
    expect(streamed).not.toBeNull();
    const reader = streamed!.stream.getReader();
    const chunk = await reader.read();
    expect(Array.from(chunk.value ?? [])).toEqual(Array.from(photo.subarray(4, 12)));
    // Critical security check: SigV4 Authorization MUST NEVER be forwarded to CDN!
    expect(mockS3.getStats().cdnRequestsSawAuthHeader).toBe(false);
    expect(mockS3.getStats().totalCdnRequests).toBeGreaterThan(0);

    // 2) Native S3 Multipart upload + complete
    const mp = await store.createMultipartUpload("mus_1/vid_1/video/u2", "video/mp4");
    const part1 = await store.uploadMultipartPart("mus_1/vid_1/video/u2", mp.uploadId, 1, new Uint8Array(64).fill(1));
    const part2 = await store.uploadMultipartPart("mus_1/vid_1/video/u2", mp.uploadId, 2, new Uint8Array(32).fill(2));
    await store.completeMultipartUpload("mus_1/vid_1/video/u2", mp.uploadId, [part1, part2]);
    const fullVid = await store.getObject("mus_1/vid_1/video/u2");
    expect(fullVid?.bytes.byteLength).toBe(96);
    expect(fullVid?.bytes[0]).toBe(1);
    expect(fullVid?.bytes[64]).toBe(2);

    // 3) ListObjectsV2 pagination & Batch DeleteObjects
    const listed = await store.listObjects();
    expect(listed.objects.map((o) => o.key).sort()).toEqual([
      "mus_1/med_1/large/u1",
      "mus_1/vid_1/video/u2",
    ]);
    const del = await store.deleteObjects(["mus_1/med_1/large/u1", "mus_1/vid_1/video/u2"]);
    expect(del.deletedKeys.length).toBe(2);
    expect(del.failed.length).toBe(0);
    expect(mockS3.objects.size).toBe(0);
  });

  it("SIMULATED CAPACITY (1 GB to 100 GB): enforces exact multi-museum shared accounting up to 94.73 GB safe ceiling without over-allocation", async () => {
    const { db, raw } = createSqliteD1();
    const mockS3 = createMockHfS3Gateway("our-museum-media");
    const store = new HfBucketPrivateObjectStore({
      namespace: "AliiiS",
      bucketName: "our-museum-media",
      accessKeyId: "HFAK_TEST",
      secretAccessKey: "hfsk_test_secret",
      fetchImpl: mockS3.fetchImpl,
    });
    const service = new MuseumApiService({
      repo: new D1MuseumRepository(db),
      objects: store,
      signingSecret: "hf_100gb_signing_secret_32_bytes_long!!",
      storagePolicy: {
        backend: "hf-bucket",
        requestedTargetBytes: PROJECT_STORAGE_TARGET_BYTES,
        otherAccountUsageBytes: ALIIIS_OTHER_PRIVATE_BYTES,
      },
    });

    const createM = async (ip: string) => {
      const r = await service.createMuseum(EMPTY_MUSEUM, ip);
      expect(r.status).toBe(201);
      const b = r.body as { museumId: string; ownerToken: string };
      return b;
    };

    const m1 = await createM("198.51.100.1");
    const m2 = await createM("198.51.100.2");

    // Helper to seed simulated ready bytes in D1 without writing dummy gigabytes
    let seedIdx = 0;
    const seedSimulatedBytes = (museumId: string, sizeBytes: number) => {
      seedIdx += 1;
      raw
        .prepare(
          `INSERT INTO media_objects
            (upload_id, museum_id, media_id, variant, object_key, mime_type, size_bytes, status, created_at, expires_at_ms, storage_provider)
           VALUES (?, ?, ?, 'master', ?, 'image/jpeg', ?, 'ready', '2026-12-31T00:00:00.000Z', 0, 'hf-bucket')`,
        )
        .run(`upl_sim_${seedIdx}`, museumId, `med_sim_${seedIdx}`, `${museumId}/sim_${seedIdx}`, sizeBytes);
    };

    const checkThreshold = async (expectedUsedGb: number, shouldAllowUpload: boolean) => {
      const summary = await service.buildProjectStorageSummary(m1.museumId);
      expect(summary.projectUsedBytes).toBe(expectedUsedGb * GB);
      const probe = await service.requestUploadUrl(
        m1.museumId,
        `Bearer ${m1.ownerToken}`,
        {
          mediaId: `med_probe_${expectedUsedGb}`,
          variant: "large",
          mimeType: "image/jpeg",
          sizeBytes: 5 * MB,
        },
        "198.51.100.1",
        "https://api.test",
      );
      if (shouldAllowUpload) {
        expect(probe.status).toBe(201);
        const up = probe.body as { uploadId: string };
        await service.cancelUploadReservation(m1.museumId, up.uploadId, `Bearer ${m1.ownerToken}`);
      } else {
        expect(probe.status).toBe(413);
        expect((probe.body as { code: string }).code).toBe("PROJECT_STORAGE_EXHAUSTED");
      }
    };

    // Simulated tiers requested in Section 13: 1 GB, 10 GB (>9.5 GB!), 25 GB, 50 GB, 75 GB, 95 GB, 99 GB, 100 GB
    seedSimulatedBytes(m1.museumId, 1 * GB); // 1 GB (> old 950 MB ceiling!)
    await checkThreshold(1, true);

    seedSimulatedBytes(m1.museumId, 9 * GB); // 10 GB (> old 9.5 GB R2 ceiling!)
    await checkThreshold(10, true);

    seedSimulatedBytes(m1.museumId, 15 * GB); // 25 GB
    await checkThreshold(25, true);

    seedSimulatedBytes(m2.museumId, 25 * GB); // 50 GB shared across m1 + m2
    await checkThreshold(50, true);

    seedSimulatedBytes(m2.museumId, 25 * GB); // 75 GB
    await checkThreshold(75, true);

    // At 94.73 GB effective ceiling: 95 GB, 99 GB, and 100 GB MUST safely block new uploads!
    seedSimulatedBytes(m2.museumId, 20 * GB); // 95 GB > 94.73 GB safe ceiling
    await checkThreshold(95, false);

    seedSimulatedBytes(m2.museumId, 4 * GB); // 99 GB
    await checkThreshold(99, false);

    seedSimulatedBytes(m2.museumId, 1 * GB); // 100 GB
    await checkThreshold(100, false);

    // Verify exact multi-museum race safety near the 94.73 GB ceiling:
    // Clear back to 12 MB remaining, launch two concurrent 10 MB uploads from m1 & m2 -> strictly ONE wins!
    raw.exec("DELETE FROM media_objects");
    const effective =
      HF_BUCKET_FREE_ALLOWANCE_BYTES - ALIIIS_OTHER_PRIVATE_BYTES - HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES;
    seedSimulatedBytes(m1.museumId, effective - 12 * MB);

    const [r1, r2] = await Promise.all([
      service.requestUploadUrl(
        m1.museumId,
        `Bearer ${m1.ownerToken}`,
        { mediaId: "race_1", variant: "large", mimeType: "image/jpeg", sizeBytes: 10 * MB },
        "198.51.100.1",
        "https://api.test",
      ),
      service.requestUploadUrl(
        m2.museumId,
        `Bearer ${m2.ownerToken}`,
        { mediaId: "race_2", variant: "large", mimeType: "image/jpeg", sizeBytes: 10 * MB },
        "198.51.100.2",
        "https://api.test",
      ),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 413]);
  });

  it("verifies full Worker E2E: privacy (401/403/410), multipart video Range 206, outage 503, Delete Everything, and seamless KV rollback", async () => {
    const { db } = createSqliteD1();
    const { kv, entries: kvEntries } = createMockKv();
    const mockS3 = createMockHfS3Gateway("our-museum-media");

    const baseEnv: Env = {
      MUSEUM_DB: db,
      MUSEUM_MEDIA_KV: kv,
      STORAGE_PROVIDER: "hf-bucket",
      STORAGE_READ_FALLBACK_KV: "true",
      HF_BUCKET_NAMESPACE: "AliiiS",
      HF_BUCKET_NAME: "our-museum-media",
      HF_S3_ACCESS_KEY_ID: "HFAK_TEST",
      HF_S3_SECRET_ACCESS_KEY: "hfsk_secret_never_exposed",
      HF_ACCOUNT_OTHER_USAGE_BYTES: String(ALIIIS_OTHER_PRIVATE_BYTES),
      STORAGE_ACCOUNT_OTHER_USAGE_BYTES: "0",
      PROJECT_STORAGE_BUDGET_BYTES: String(PROJECT_STORAGE_TARGET_BYTES),
      API_SIGNING_SECRET: "worker_hf_signing_secret_32_bytes_long!",
      __TEST_HF_S3_FETCH__: mockS3.fetchImpl,
    };

    const req = (path: string, init?: RequestInit, envOverride?: Partial<Env>) =>
      worker.fetch(
        new Request(`https://api.test${path}`, init),
        { ...baseEnv, ...(envOverride ?? {}) },
      );

    // 1) /health confirms hf-bucket active + ZERO secrets leaked in response!
    const healthRes = await req("/health");
    expect(healthRes.status).toBe(200);
    const healthText = await healthRes.text();
    expect(healthText).not.toContain("HFAK_TEST");
    expect(healthText).not.toContain("hfsk_secret_never_exposed");
    const healthJson = JSON.parse(healthText) as {
      storageBackend: string;
      hfBucketConfigured: boolean;
      storageBudget: { effectiveBudgetBytes: number };
    };
    expect(healthJson.storageBackend).toBe("hf-bucket");
    expect(healthJson.hfBucketConfigured).toBe(true);
    expect(healthJson.storageBudget.effectiveBudgetBytes).toBe(
      HF_BUCKET_FREE_ALLOWANCE_BYTES - ALIIIS_OTHER_PRIVATE_BYTES - HF_BUCKET_DEFAULT_SAFETY_HEADROOM_BYTES,
    );

    // 2) Create legacy museum while on KV, then read it seamlessly when HF bucket + KV fallback is active!
    const legacyCreate = await req(
      "/api/museums",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(EMPTY_MUSEUM) },
      { STORAGE_PROVIDER: "kv" },
    );
    const { museumId: legacyId, ownerToken: legacyOwner } = (await legacyCreate.json()) as {
      museumId: string;
      ownerToken: string;
    };
    const legacyPhoto = makeMinimalJpeg(1024, 768);
    const legacyUpReq = await req(
      `/api/museums/${legacyId}/media/upload-url`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${legacyOwner}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: "med_legacy",
          variant: "large",
          mimeType: "image/jpeg",
          sizeBytes: legacyPhoto.byteLength,
        }),
      },
      { STORAGE_PROVIDER: "kv" },
    );
    const legacyUp = (await legacyUpReq.json()) as { uploadId: string; uploadToken: string };
    await req(
      `/api/media/upload/${legacyUp.uploadId}`,
      {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg", "X-Upload-Token": legacyUp.uploadToken },
        body: legacyPhoto,
      },
      { STORAGE_PROVIDER: "kv" },
    );
    await req(
      `/api/museums/${legacyId}/media/med_legacy/finalize`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${legacyOwner}`, "Content-Type": "application/json" },
        body: JSON.stringify({ uploadIds: [legacyUp.uploadId] }),
      },
      { STORAGE_PROVIDER: "kv" },
    );
    expect(kvEntries.size).toBe(1);

    // Create share link & unlock under HF-bucket mode -> legacy KV photo still downloads seamlessly!
    const shareRes = await req(`/api/museums/${legacyId}/share`, {
      method: "POST",
      headers: { Authorization: `Bearer ${legacyOwner}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const { shareToken } = (await shareRes.json()) as { shareToken: string };
    const unlockRes = await req("/api/share/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shareToken }),
    });
    const unlockJson = (await unlockRes.json()) as {
      mediaUrls: Record<string, { large?: { url: string; token: string } }>;
    };
    const legacyMediaDesc = unlockJson.mediaUrls["med_legacy"]!.large!;
    const legacyPath = new URL(legacyMediaDesc.url).pathname;

    // Unauthorized request rejected (401)
    const unauthRes = await req(legacyPath);
    expect(unauthRes.status).toBe(401);

    // Authorized guest reads legacy KV photo seamlessly through CompositeMigrationObjectStore!
    const guestDl = await req(legacyPath, {
      headers: { "X-Media-Token": legacyMediaDesc.token },
    });
    expect(guestDl.status).toBe(200);
    expect((await guestDl.arrayBuffer()).byteLength).toBe(legacyPhoto.byteLength);

    // 3) Upload NEW high-res photo + 2-part multipart MP4 video directly to HF bucket!
    const newCreate = await req("/api/museums", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(EMPTY_MUSEUM),
    });
    const { museumId: newId, ownerToken: newOwner } = (await newCreate.json()) as {
      museumId: string;
      ownerToken: string;
    };

    const part0Size = VIDEO_CHUNK_BYTES;
    const part1Size = 512 * 1024;
    const totalVidSize = part0Size + part1Size;
    const vidPart0 = makeMp4Bytes(part0Size);
    const vidPart1 = new Uint8Array(part1Size).fill(0x7a);

    const up0Res = await req(`/api/museums/${newId}/media/upload-url`, {
      method: "POST",
      headers: { Authorization: `Bearer ${newOwner}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "med_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part0Size,
        chunkIndex: 0,
        totalChunks: 2,
        totalSizeBytes: totalVidSize,
      }),
    });
    expect(up0Res.status).toBe(201);
    const up0 = (await up0Res.json()) as { uploadId: string; uploadToken: string };
    const put0 = await req(`/api/media/upload/${up0.uploadId}`, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "X-Upload-Token": up0.uploadToken },
      body: vidPart0,
    });
    expect(put0.status).toBe(200);

    const up1Res = await req(`/api/museums/${newId}/media/upload-url`, {
      method: "POST",
      headers: { Authorization: `Bearer ${newOwner}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "med_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part1Size,
        chunkIndex: 1,
        totalChunks: 2,
        totalSizeBytes: totalVidSize,
      }),
    });
    expect(up1Res.status).toBe(201);
    const up1 = (await up1Res.json()) as { uploadId: string; uploadToken: string };
    const put1 = await req(`/api/media/upload/${up1.uploadId}`, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "X-Upload-Token": up1.uploadToken },
      body: vidPart1,
    });
    expect(put1.status).toBe(200);

    const finVid = await req(`/api/museums/${newId}/media/med_vid/finalize`, {
      method: "POST",
      headers: { Authorization: `Bearer ${newOwner}`, "Content-Type": "application/json" },
      body: JSON.stringify({ uploadIds: [up0.uploadId, up1.uploadId] }),
    });
    expect(finVid.status).toBe(200);
    expect(mockS3.objects.size).toBe(1); // Assembled into ONE native HF bucket object!

    // Signed video Range 206 streaming across the 2nd part boundary
    const ownerGet = await req(`/api/museums/${newId}`, {
      headers: { Authorization: `Bearer ${newOwner}` },
    });
    const ownerJson = (await ownerGet.json()) as {
      mediaUrls: Record<string, { video?: { url: string; token: string } }>;
    };
    const vidDesc = ownerJson.mediaUrls["med_vid"]!.video!;
    const vidPath = new URL(vidDesc.url).pathname;

    const rangeRes = await req(vidPath, {
      headers: {
        "X-Media-Token": vidDesc.token,
        Range: `bytes=${part0Size}-${part0Size + 15}`,
      },
    });
    expect(rangeRes.status).toBe(206);
    const rangeBytes = new Uint8Array(await rangeRes.arrayBuffer());
    expect(rangeBytes.byteLength).toBe(16);
    expect(rangeBytes[0]).toBe(0x7a);

    // 4) Storage provider outage -> graceful 503 STORAGE_PROVIDER_UNAVAILABLE without data loss!
    mockS3.setOutage(true);
    const outageDl = await req(vidPath, {
      headers: { "X-Media-Token": vidDesc.token },
    });
    expect(outageDl.status).toBe(503);
    expect((await outageDl.json() as { code: string }).code).toBe("STORAGE_PROVIDER_UNAVAILABLE");

    // Failed upload during outage rolls back reservation cleanly (zero leaked bytes!)
    const beforeOutageSummary = (await (await req("/api/storage/summary")).json()) as {
      storage: ProjectStorageSummary;
    };
    const outageUpReq = await req(`/api/museums/${newId}/media/upload-url`, {
      method: "POST",
      headers: { Authorization: `Bearer ${newOwner}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        mediaId: "med_outage_photo",
        variant: "large",
        mimeType: "image/jpeg",
        sizeBytes: legacyPhoto.byteLength,
      }),
    });
    const outageUp = (await outageUpReq.json()) as { uploadId: string; uploadToken: string };
    const outagePut = await req(`/api/media/upload/${outageUp.uploadId}`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", "X-Upload-Token": outageUp.uploadToken },
      body: legacyPhoto,
    });
    expect(outagePut.status).toBe(503);
    await req(`/api/museums/${newId}/media/upload/${outageUp.uploadId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${newOwner}` },
    });
    const afterOutageSummary = (await (await req("/api/storage/summary")).json()) as {
      storage: ProjectStorageSummary;
    };
    expect(afterOutageSummary.storage.projectPendingBytes).toBe(
      beforeOutageSummary.storage.projectPendingBytes,
    );

    mockS3.setOutage(false);

    // 5) Revoking legacy share rejects guest media download (410 SHARE_REVOKED)
    const revRes = await req(`/api/museums/${legacyId}/share/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${legacyOwner}` },
    });
    expect(revRes.status).toBe(200);
    const revokedDl = await req(legacyPath, {
      headers: { "X-Media-Token": legacyMediaDesc.token },
    });
    expect(revokedDl.status).toBe(410);

    // 6) Provider rollback (`STORAGE_PROVIDER = "kv"`) keeps legacy KV museum accessible
    // AND enforces exact 950 MB KV ceiling (without subtracting HF other usage!)
    const rollbackHealth = await (
      await req("/health", undefined, { STORAGE_PROVIDER: "kv" })
    ).json() as { storageBackend: string; storageBudget: { effectiveBudgetBytes: number } };
    expect(rollbackHealth.storageBackend).toBe("kv");
    expect(rollbackHealth.storageBudget.effectiveBudgetBytes).toBe(950_000_000);

    // 7) Delete Everything removes HF objects + revokes access + zeroes museum bytes!
    const delRes = await req(`/api/museums/${newId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${newOwner}` },
    });
    expect(delRes.status).toBe(200);
    expect(mockS3.objects.size).toBe(0);
    const postDelDl = await req(vidPath, {
      headers: { "X-Media-Token": vidDesc.token },
    });
    expect(postDelDl.status).toBe(404);
  });

  it("composite store never exposes multipart methods when primary backend is KV", () => {
    const { kv } = createMockKv();
    const kvPrimary = new KvPrivateObjectStore(kv);
    const composite = new CompositeMigrationObjectStore({ primary: kvPrimary, readFallback: kvPrimary });
    expect(composite.createMultipartUpload).toBeUndefined();
    expect(composite.uploadMultipartPart).toBeUndefined();
    expect(composite.completeMultipartUpload).toBeUndefined();
  });
});
