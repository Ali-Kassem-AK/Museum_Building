import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  KV_DEFAULT_SAFETY_HEADROOM_BYTES,
  KV_FREE_ALLOWANCE_BYTES,
  PROJECT_STORAGE_TARGET_BYTES,
  R2_FREE_ALLOWANCE_BYTES,
  VIDEO_CHUNK_BYTES,
  resolveEffectiveStoragePolicy,
  type ProjectStorageSummary,
} from "@our-museum/shared";
import { MuseumApiService } from "../../api/src/core/service.js";
import { D1MuseumRepository } from "../src/d1Repo.js";
import { R2PrivateObjectStore } from "../src/r2Store.js";
import worker, { type Env } from "../src/index.js";

const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");
const FIXTURE_MUSEUM = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
) as Record<string, unknown>;
const EMPTY_MUSEUM = { ...FIXTURE_MUSEUM, artworks: [], audioNotes: [] };

const GB = 1_000_000_000;
const MB = 1_000_000;

/**
 * Real SQLite D1 shim (`node:sqlite` + production `schema.sql`) for exact atomic SQL verification.
 */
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

/**
 * Faithful simulated Cloudflare R2Bucket implementing single puts, native Range streaming,
 * head, list, batch delete, and native multipart (`createMultipartUpload`/`resumeMultipartUpload`).
 * Used strictly in automated local tests to validate full 9.5 GB behavior without billing or dummy uploads.
 */
function createMockR2Bucket() {
  const objects = new Map<
    string,
    { bytes: Uint8Array; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  >();
  const multiparts = new Map<
    string,
    {
      key: string;
      uploadId: string;
      httpMetadata?: { contentType?: string };
      customMetadata?: Record<string, string>;
      parts: Map<number, { bytes: Uint8Array; etag: string }>;
      aborted: boolean;
      completed: boolean;
    }
  >();
  const failDeleteKeys = new Set<string>();
  let multipartSeq = 0;

  const toBytes = async (value: unknown): Promise<Uint8Array> => {
    if (value instanceof Uint8Array) return new Uint8Array(value);
    if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
    }
    if (typeof value === "string") return new TextEncoder().encode(value);
    throw new Error("Unsupported R2 body");
  };

  const makeStream = (slice: Uint8Array) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(slice));
        controller.close();
      },
    });

  const makeMultipartHandle = (key: string, uploadId: string): R2MultipartUpload =>
    ({
      key,
      uploadId,
      async uploadPart(partNumber: number, value: unknown): Promise<R2UploadedPart> {
        const session = multiparts.get(`${key}::${uploadId}`);
        if (!session || session.aborted || session.completed) {
          throw new Error("Multipart session not active");
        }
        const bytes = await toBytes(value);
        const etag = `etag_p${partNumber}_${bytes.byteLength}`;
        session.parts.set(partNumber, { bytes, etag });
        return { partNumber, etag };
      },
      async abort(): Promise<void> {
        const session = multiparts.get(`${key}::${uploadId}`);
        if (session) {
          session.aborted = true;
          session.parts.clear();
        }
      },
      async complete(uploadedParts: R2UploadedPart[]) {
        const session = multiparts.get(`${key}::${uploadId}`);
        if (!session || session.aborted || session.completed) {
          throw new Error("Multipart session not active");
        }
        const sorted = [...uploadedParts].sort((a, b) => a.partNumber - b.partNumber);
        const chunks: Uint8Array[] = [];
        let total = 0;
        for (const p of sorted) {
          const found = session.parts.get(p.partNumber);
          if (!found || found.etag !== p.etag) {
            throw new Error(`Missing or mismatched part ${p.partNumber}`);
          }
          chunks.push(found.bytes);
          total += found.bytes.byteLength;
        }
        const combined = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          combined.set(c, offset);
          offset += c.byteLength;
        }
        session.completed = true;
        objects.set(key, {
          bytes: combined,
          httpMetadata: session.httpMetadata,
          customMetadata: session.customMetadata,
        });
        return { key, size: total, httpMetadata: session.httpMetadata } as R2Object;
      },
    }) as unknown as R2MultipartUpload;

  const bucket = {
    async put(
      key: string,
      value: unknown,
      options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
    ) {
      const bytes = await toBytes(value);
      objects.set(key, {
        bytes,
        httpMetadata: options?.httpMetadata,
        customMetadata: options?.customMetadata,
      });
      return { key, size: bytes.byteLength } as R2Object;
    },
    async get(key: string, options?: { range?: { offset?: number; length?: number } }) {
      const entry = objects.get(key);
      if (!entry) return null;
      const offset = options?.range?.offset ?? 0;
      const length = options?.range?.length ?? entry.bytes.byteLength - offset;
      const slice = entry.bytes.subarray(offset, Math.min(entry.bytes.byteLength, offset + length));
      return {
        key,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
        body: makeStream(slice),
        async arrayBuffer() {
          return slice.slice().buffer;
        },
      } as unknown as R2ObjectBody;
    },
    async head(key: string) {
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
      } as unknown as R2Object;
    },
    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        if (failDeleteKeys.has(k)) {
          throw new Error(`Simulated R2 delete error for ${k}`);
        }
        objects.delete(k);
      }
    },
    async list() {
      return {
        objects: Array.from(objects.entries()).map(([key, item]) => ({
          key,
          size: item.bytes.byteLength,
        })),
        truncated: false,
      } as unknown as R2Objects;
    },
    async createMultipartUpload(
      key: string,
      options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
    ) {
      multipartSeq += 1;
      const uploadId = `r2mpu_${multipartSeq}`;
      multiparts.set(`${key}::${uploadId}`, {
        key,
        uploadId,
        httpMetadata: options?.httpMetadata,
        customMetadata: options?.customMetadata,
        parts: new Map(),
        aborted: false,
        completed: false,
      });
      return makeMultipartHandle(key, uploadId);
    },
    resumeMultipartUpload(key: string, uploadId: string) {
      return makeMultipartHandle(key, uploadId);
    },
  } as unknown as R2Bucket;

  return { bucket, objects, multiparts, failDeleteKeys };
}

function createMockKv() {
  const entries = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  const failDeleteKeys = new Set<string>();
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
      if (failDeleteKeys.has(key)) throw new Error(`KV delete failed for ${key}`);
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
  return { kv, entries, failDeleteKeys };
}

function makeMinimalJpeg(width = 64, height = 64): Uint8Array {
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

function makeMp4HeaderBytes(sizeBytes: number): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  buf.set([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x61, 0x76, 0x63, 0x31,
  ]);
  for (let i = 24; i < Math.min(sizeBytes, 128); i += 1) buf[i] = i & 0xff;
  return buf;
}

describe("Shared 9.5 GB Storage Budget, R2 Multipart & Free-Tier Safety", () => {
  it("resolves effective storage ceiling safely and never exceeds 9.5 GB or free tier allowance", () => {
    // Full 9.5 GB on R2 Free when other account usage is 0
    const r2Default = resolveEffectiveStoragePolicy({ backend: "r2" });
    expect(r2Default.requestedTargetBytes).toBe(PROJECT_STORAGE_TARGET_BYTES);
    expect(r2Default.accountFreeAllowanceBytes).toBe(R2_FREE_ALLOWANCE_BYTES);
    expect(r2Default.effectiveBudgetBytes).toBe(9_500_000_000);
    expect(r2Default.clampedByFreeTier).toBe(false);

    // Never allows configuring above 9.5 GB even if env tries to set 20 GB
    const clampedTarget = resolveEffectiveStoragePolicy({
      backend: "r2",
      requestedTargetBytes: 20 * GB,
    });
    expect(clampedTarget.requestedTargetBytes).toBe(9_500_000_000);
    expect(clampedTarget.effectiveBudgetBytes).toBe(9_500_000_000);

    // Subtracts other account R2 usage + 0.5 GB safety margin to guarantee $0/month
    const r2WithOtherUsage = resolveEffectiveStoragePolicy({
      backend: "r2",
      otherAccountUsageBytes: 3 * GB,
    });
    expect(r2WithOtherUsage.effectiveBudgetBytes).toBe(6_500_000_000);
    expect(r2WithOtherUsage.clampedByFreeTier).toBe(true);

    // Clamps cleanly to 950 MB on KV Free (1 GB allowance - 50 MB headroom)
    const kvDefault = resolveEffectiveStoragePolicy({ backend: "kv" });
    expect(kvDefault.effectiveBudgetBytes).toBe(
      KV_FREE_ALLOWANCE_BYTES - KV_DEFAULT_SAFETY_HEADROOM_BYTES,
    );
    expect(kvDefault.clampedByFreeTier).toBe(true);
  });

  it("removes the 500 MB per-museum cap: supports <500 MB, >500 MB, 1-5 GB, approaching 9.5 GB, and rejects exhaustion", async () => {
    const { db } = createSqliteD1();
    const { bucket } = createMockR2Bucket();
    const repo = new D1MuseumRepository(db);
    const objects = new R2PrivateObjectStore(bucket);
    const nowMs = Date.now();
    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "shared_budget_secret_95gb_test",
      nowFn: () => nowMs,
      storagePolicy: { backend: "r2", requestedTargetBytes: PROJECT_STORAGE_TARGET_BYTES },
    });

    const created = await svc.createMuseum(EMPTY_MUSEUM, "127.0.0.1");
    expect(created.status).toBe(201);
    const { museumId, ownerToken } = created.body as { museumId: string; ownerToken: string };

    // Helper to seed committed ready media metadata (simulating large stored gigabytes without 9.5 GB RAM)
    const seedReady = async (id: string, bytes: number) => {
      await repo.createMediaObject({
        uploadId: `upl_${id}`,
        museumId,
        mediaId: `med_${id}`,
        variant: "video",
        objectKey: `obj_${id}`,
        status: "ready",
        mimeType: "video/mp4",
        sizeBytes: bytes,
        exifStripped: false,
        metadataSanitized: false,
        createdAt: new Date(nowMs).toISOString(),
        expiresAtMs: nowMs + 86_400_000,
      });
    };

    const requestImageSlot = (mediaId: string, sizeBytes: number) =>
      svc.requestUploadUrl(
        museumId,
        `Bearer ${ownerToken}`,
        { mediaId, variant: "large", mimeType: "image/jpeg", sizeBytes },
        "127.0.0.1",
        "https://our-museum-api.workers.dev",
      );

    // Scenario 1: Museum below 500 MB (300 MB) -> succeeds
    await seedReady("s300m", 300 * MB);
    const below500 = await requestImageSlot("m_below500", 5 * MB);
    expect(below500.status).toBe(201);

    // Scenario 2: Museum above 500 MB (750 MB in a single museum) -> succeeds! (Old 500 MB cap is gone!)
    await seedReady("s450m", 450 * MB);
    const above500 = await requestImageSlot("m_above500", 5 * MB);
    expect(above500.status).toBe(201);

    // Scenario 3: Museum between 1-5 GB (3.2 GB in a single museum) -> succeeds!
    await seedReady("s2450m", 2_450 * MB);
    const multiGb = await requestImageSlot("m_3gb", 8 * MB);
    expect(multiGb.status).toBe(201);

    // Scenario 4: Museum approaching 9.5 GB (9.48 GB used, 10 MB left) -> fits within 9.5 GB!
    const summaryBefore = (
      (await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as {
        storage: ProjectStorageSummary;
      }
    ).storage;
    const filler = PROJECT_STORAGE_TARGET_BYTES - summaryBefore.projectUsedBytes - 10 * MB;
    await seedReady("s_fill_95", filler);

    const exactFit = await requestImageSlot("m_near_95", 8 * MB);
    expect(exactFit.status).toBe(201);

    // Scenario 5: Shared budget exhausted (only 2 MB left, requesting 5 MB) -> 413 PROJECT_STORAGE_EXHAUSTED
    const exhausted = await requestImageSlot("m_over_95", 5 * MB);
    expect(exhausted.status).toBe(413);
    const exBody = exhausted.body as { code: string; storage: ProjectStorageSummary };
    expect(exBody.code).toBe("PROJECT_STORAGE_EXHAUSTED");
    expect(exBody.storage.effectiveBudgetBytes).toBe(9_500_000_000);
    expect(exBody.storage.projectRemainingBytes).toBe(2 * MB);
    expect(exBody.storage.projectUsedBytes).toBe(9_498_000_000);

    // User media is NEVER auto-deleted when budget is exhausted
    const remainingObjects = await repo.listMediaObjectsForMuseum(museumId);
    expect(remainingObjects.some((r) => r.uploadId === "upl_s300m")).toBe(true);
    expect(remainingObjects.some((r) => r.uploadId === "upl_s_fill_95")).toBe(true);
  });

  it("enforces atomic shared reservations across multiple museums with zero over-allocation", async () => {
    const { db } = createSqliteD1();
    const { bucket } = createMockR2Bucket();
    const repo = new D1MuseumRepository(db);
    const objects = new R2PrivateObjectStore(bucket);
    const nowMs = Date.now();
    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "shared_budget_concurrent_secret",
      nowFn: () => nowMs,
      storagePolicy: {
        backend: "r2",
        requestedTargetBytes: 15 * MB,
      },
    });

    const m1 = (await svc.createMuseum(EMPTY_MUSEUM, "127.0.0.1")).body as {
      museumId: string;
      ownerToken: string;
    };
    const m2 = (await svc.createMuseum(EMPTY_MUSEUM, "127.0.0.1")).body as {
      museumId: string;
      ownerToken: string;
    };

    // Two different museums simultaneously request 10 MB each when only 15 MB is available
    const [res1, res2] = await Promise.all([
      svc.requestUploadUrl(
        m1.museumId,
        `Bearer ${m1.ownerToken}`,
        { mediaId: "m_race_1", variant: "large", mimeType: "image/jpeg", sizeBytes: 10 * MB },
        "127.0.0.1",
        "https://our-museum-api.workers.dev",
      ),
      svc.requestUploadUrl(
        m2.museumId,
        `Bearer ${m2.ownerToken}`,
        { mediaId: "m_race_2", variant: "large", mimeType: "image/jpeg", sizeBytes: 10 * MB },
        "127.0.0.1",
        "https://our-museum-api.workers.dev",
      ),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 413]);

    const summary = (
      (await svc.getPublicStorageSummary("127.0.0.1")).body as { storage: ProjectStorageSummary }
    ).storage;
    expect(summary.projectUsedBytes).toBe(10 * MB);
    expect(summary.projectRemainingBytes).toBe(5 * MB);
    expect(summary.projectUsedBytes).toBeLessThanOrEqual(summary.effectiveBudgetBytes);
  });

  it("supports interrupted R2 multipart upload resume, Range 206 streaming, cancellation rollback, deletion accounting, photo replacement, duplicate prevention, and private access", async () => {
    const { db } = createSqliteD1();
    const { bucket, objects: r2Map, multiparts, failDeleteKeys } = createMockR2Bucket();
    const repo = new D1MuseumRepository(db);
    const objects = new R2PrivateObjectStore(bucket);
    const nowMs = Date.now();
    const svc = new MuseumApiService({
      repo,
      objects,
      signingSecret: "shared_r2_multipart_secret_1234",
      nowFn: () => nowMs,
      storagePolicy: { backend: "r2", requestedTargetBytes: PROJECT_STORAGE_TARGET_BYTES },
    });

    const { museumId, ownerToken } = (await svc.createMuseum(EMPTY_MUSEUM, "127.0.0.1")).body as {
      museumId: string;
      ownerToken: string;
    };

    // 1. Native R2 Multipart upload (>= 5 MiB non-final part sizes) with interruption & resume
    const partSize = 5 * 1024 * 1024; // 5 MiB exact R2 non-final minimum
    const part0 = makeMp4HeaderBytes(partSize);
    const part1 = new Uint8Array(partSize).fill(0x5a);
    const part2 = new Uint8Array(64 * 1024).fill(0x3c); // Final part can be < 5 MiB
    const totalVideoSize = part0.byteLength + part1.byteLength + part2.byteLength;

    // Upload part 0 and part 1, then simulate network drop BEFORE part 2
    const reqP0 = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      {
        mediaId: "m_r2_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part0.byteLength,
        chunkIndex: 0,
        totalChunks: 3,
        totalSizeBytes: totalVideoSize,
      },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    expect(reqP0.status).toBe(201);
    const p0Meta = reqP0.body as { uploadId: string; uploadToken: string; r2Multipart?: boolean };
    expect(
      (await svc.handleSignedUpload(p0Meta.uploadId, p0Meta.uploadToken, part0, "video/mp4", "127.0.0.1"))
        .status,
    ).toBe(200);

    const reqP1 = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      {
        mediaId: "m_r2_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part1.byteLength,
        chunkIndex: 1,
        totalChunks: 3,
        totalSizeBytes: totalVideoSize,
      },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    expect(reqP1.status).toBe(201);
    const p1Meta = reqP1.body as { uploadId: string; uploadToken: string };
    expect(
      (await svc.handleSignedUpload(p1Meta.uploadId, p1Meta.uploadToken, part1, "video/mp4", "127.0.0.1"))
        .status,
    ).toBe(200);

    // Simulate browser refresh: inspect GET /media/status -> parts 0 and 1 are already `uploaded`!
    const statusRes = await svc.getOwnerMuseumMediaStatus(museumId, `Bearer ${ownerToken}`);
    expect(statusRes.status).toBe(200);
    const items = (statusRes.body as { items: Array<{ chunkIndex: number; status: string; uploadId: string; r2Multipart: boolean }> }).items;
    expect(items.filter((i) => i.status === "uploaded").map((i) => i.chunkIndex).sort()).toEqual([0, 1]);
    expect(items.every((i) => i.r2Multipart)).toBe(true);

    // Duplicate-upload prevention: re-requesting part 0 returns `alreadyUploaded: true` with zero duplicate!
    const dupP0 = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      {
        mediaId: "m_r2_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part0.byteLength,
        chunkIndex: 0,
        totalChunks: 3,
        totalSizeBytes: totalVideoSize,
      },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    expect(dupP0.status).toBe(200);
    expect((dupP0.body as { alreadyUploaded?: boolean; uploadId: string }).alreadyUploaded).toBe(true);
    expect((dupP0.body as { uploadId: string }).uploadId).toBe(p0Meta.uploadId);

    // Resume part 2 + poster and finalize native R2 multipart upload
    const reqP2 = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      {
        mediaId: "m_r2_vid",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: part2.byteLength,
        chunkIndex: 2,
        totalChunks: 3,
        totalSizeBytes: totalVideoSize,
      },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    const p2Meta = reqP2.body as { uploadId: string; uploadToken: string };
    expect(
      (await svc.handleSignedUpload(p2Meta.uploadId, p2Meta.uploadToken, part2, "video/mp4", "127.0.0.1"))
        .status,
    ).toBe(200);

    const posterBytes = makeMinimalJpeg(64, 64);
    const reqPoster = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      { mediaId: "m_r2_vid", variant: "poster", mimeType: "image/jpeg", sizeBytes: posterBytes.byteLength },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    const posterMeta = reqPoster.body as { uploadId: string; uploadToken: string };
    expect(
      (await svc.handleSignedUpload(posterMeta.uploadId, posterMeta.uploadToken, posterBytes, "image/jpeg", "127.0.0.1"))
        .status,
    ).toBe(200);

    const finRes = await svc.finalizeMedia(museumId, "m_r2_vid", `Bearer ${ownerToken}`, {
      uploadIds: [p0Meta.uploadId, p1Meta.uploadId, p2Meta.uploadId, posterMeta.uploadId],
    });
    expect(finRes.status).toBe(200);

    // R2 assembled a SINGLE object of exact totalVideoSize with zero phantom pending deletion bytes
    const readyRecs = await repo.listMediaObjectsForMuseum(museumId);
    const readyVid = readyRecs.find((r) => r.mediaId === "m_r2_vid" && r.variant === "video")!;
    expect(readyVid.sizeBytes).toBe(totalVideoSize);
    expect(r2Map.get(readyVid.objectKey)?.bytes.byteLength).toBe(totalVideoSize);
    const postFinSummary = (
      (await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as {
        storage: ProjectStorageSummary;
      }
    ).storage;
    expect(postFinSummary.projectPendingDeletionBytes).toBe(0);
    expect(postFinSummary.projectUsedBytes).toBe(totalVideoSize + posterBytes.byteLength);

    // Private signed download & HTTP Range 206 streaming over R2
    const unauthDl = await svc.downloadSignedMedia(readyVid.objectKey, null, "127.0.0.1", "bytes=0-23");
    expect(unauthDl.status).toBe(401);

    const ownerDoc = (await svc.getOwnerMuseum(museumId, `Bearer ${ownerToken}`, "https://our-museum-api.workers.dev")).body as {
      mediaUrls: Record<string, Record<string, { token: string }>>;
    };
    const vidToken = ownerDoc.mediaUrls["m_r2_vid"]!["video"]!.token;
    const rangeDl = await svc.downloadSignedMedia(readyVid.objectKey, vidToken, "127.0.0.1", "bytes=0-23");
    expect(rangeDl.status).toBe(206);
    expect(rangeDl.headers?.["Content-Range"]).toBe(`bytes 0-23/${totalVideoSize}`);
    expect(rangeDl.headers?.["Cache-Control"]).toBe("private, no-store, no-transform");

    // 2. Failed upload -> client cancels reservation (rolling back reserved bytes immediately)
    const badReq = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      { mediaId: "m_corrupt", variant: "large", mimeType: "image/jpeg", sizeBytes: 128 },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    const badMeta = badReq.body as { uploadId: string; uploadToken: string };
    const badPut = await svc.handleSignedUpload(
      badMeta.uploadId,
      badMeta.uploadToken,
      new Uint8Array(128).fill(0x00), // Invalid JPEG magic bytes
      "image/jpeg",
      "127.0.0.1",
    );
    expect(badPut.status).toBe(400);
    // Cancel rolls back reservation immediately (same call made automatically by publishCreatorMuseum on permanent 4xx)
    const rollbackRes = await svc.cancelUploadReservation(
      museumId,
      badMeta.uploadId,
      `Bearer ${ownerToken}`,
    );
    expect(rollbackRes.status).toBe(200);
    expect((rollbackRes.body as { cancelled: boolean }).cancelled).toBe(true);
    const afterBadSummary = (
      (await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as {
        storage: ProjectStorageSummary;
      }
    ).storage;
    expect(afterBadSummary.projectPendingBytes).toBe(0);
    expect(afterBadSummary.projectUsedBytes).toBe(totalVideoSize + posterBytes.byteLength);

    // 3. Explicit cancel reservation aborts R2 multipart & frees reserved capacity immediately
    const cancelReq = await svc.requestUploadUrl(
      museumId,
      `Bearer ${ownerToken}`,
      {
        mediaId: "m_cancel_mpu",
        variant: "video",
        mimeType: "video/mp4",
        sizeBytes: partSize,
        chunkIndex: 0,
        totalChunks: 2,
        totalSizeBytes: partSize * 2,
      },
      "127.0.0.1",
      "https://our-museum-api.workers.dev",
    );
    const cancelMeta = cancelReq.body as { uploadId: string };
    const cancelRes = await svc.cancelUploadReservation(
      museumId,
      cancelMeta.uploadId,
      `Bearer ${ownerToken}`,
    );
    expect(cancelRes.status).toBe(200);
    expect((cancelRes.body as { cancelled: boolean }).cancelled).toBe(true);
    expect(Array.from(multiparts.values()).some((m) => m.aborted)).toBe(true);
    expect((cancelRes.body as { storage: ProjectStorageSummary }).storage.projectPendingBytes).toBe(0);

    // 4. Photo replacement accounting (upload v1 -> replace with larger v2 -> finalize prunes v1 cleanly)
    const imgV1 = makeMinimalJpeg(64, 64);
    const imgV2 = new Uint8Array(imgV1.byteLength + 200);
    imgV2.set(imgV1.subarray(0, imgV1.byteLength - 2), 0);
    imgV2.set(new Uint8Array([0xff, 0xd9]), imgV2.byteLength - 2);

    const uploadPhoto = async (mediaId: string, bytes: Uint8Array) => {
      const rT = (await svc.requestUploadUrl(museumId, `Bearer ${ownerToken}`, { mediaId, variant: "thumb", mimeType: "image/jpeg", sizeBytes: bytes.byteLength }, "127.0.0.1", "https://our-museum-api.workers.dev")).body as { uploadId: string; uploadToken: string };
      const rL = (await svc.requestUploadUrl(museumId, `Bearer ${ownerToken}`, { mediaId, variant: "large", mimeType: "image/jpeg", sizeBytes: bytes.byteLength }, "127.0.0.1", "https://our-museum-api.workers.dev")).body as { uploadId: string; uploadToken: string };
      expect((await svc.handleSignedUpload(rT.uploadId, rT.uploadToken, bytes, "image/jpeg", "127.0.0.1")).status).toBe(200);
      expect((await svc.handleSignedUpload(rL.uploadId, rL.uploadToken, bytes, "image/jpeg", "127.0.0.1")).status).toBe(200);
      expect((await svc.finalizeMedia(museumId, mediaId, `Bearer ${ownerToken}`, { uploadIds: [rT.uploadId, rL.uploadId] })).status).toBe(200);
    };

    await uploadPhoto("m_photo_rep", imgV1);
    const afterV1 = ((await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as { storage: ProjectStorageSummary }).storage;
    expect(afterV1.projectUsedBytes).toBe(totalVideoSize + posterBytes.byteLength + imgV1.byteLength * 2);

    await uploadPhoto("m_photo_rep", imgV2);
    const afterV2 = ((await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as { storage: ProjectStorageSummary }).storage;
    expect(afterV2.projectUsedBytes).toBe(totalVideoSize + posterBytes.byteLength + imgV2.byteLength * 2);

    // 5. Deletion NEVER reports capacity as freed until physical R2 object deletion succeeds!
    failDeleteKeys.add(readyVid.objectKey);
    const delFail = await svc.deleteMedia(museumId, "m_r2_vid", `Bearer ${ownerToken}`);
    expect(delFail.status).toBe(503);
    const whilePending = ((await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as { storage: ProjectStorageSummary }).storage;
    expect(whilePending.projectPendingDeletionBytes).toBe(totalVideoSize);
    expect(whilePending.projectUsedBytes).toBe(totalVideoSize + imgV2.byteLength * 2);

    // Once R2 delete recovers and pending deletions drain, capacity is genuinely freed!
    failDeleteKeys.delete(readyVid.objectKey);
    await svc.drainPendingObjectDeletions();
    const afterDrain = ((await svc.getOwnerMuseumStorage(museumId, `Bearer ${ownerToken}`)).body as { storage: ProjectStorageSummary }).storage;
    expect(afterDrain.projectPendingDeletionBytes).toBe(0);
    expect(afterDrain.projectUsedBytes).toBe(imgV2.byteLength * 2);
  });

  it("clamps safely when account free allowance is nearly exhausted and detects orphans during reconciliation without auto-deleting user media", async () => {
    const { db } = createSqliteD1();
    const { kv } = createMockKv();
    const { bucket, objects: r2Map } = createMockR2Bucket();

    // Put an untracked orphaned object directly in R2 outside D1 tracking
    r2Map.set("orphan_untracked_blob", { bytes: new Uint8Array(1024) });

    const env: Env = {
      MUSEUM_DB: db,
      MUSEUM_MEDIA_KV: kv,
      MUSEUM_MEDIA_R2: bucket,
      API_SIGNING_SECRET: "worker_env_free_tier_safety_secret",
      PROJECT_STORAGE_BUDGET_BYTES: "9500000000",
      STORAGE_BACKEND_FREE_ALLOWANCE_BYTES: "10000000000",
      // Simulate 9.48 GB used by another bucket on the same Cloudflare account (+ 0.5 GB safety headroom = only 20 MB safe!)
      STORAGE_ACCOUNT_OTHER_USAGE_BYTES: "9480000000",
      STORAGE_SAFETY_HEADROOM_BYTES: "500000000",
    };

    // GET /health exposes exact clamped policy cleanly
    const healthRes = await worker.fetch(new Request("https://api.example/health"), env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as {
      storageBackend: string;
      storageBudget: { effectiveBudgetBytes: number; clampedByFreeTier: boolean };
    };
    expect(health.storageBackend).toBe("r2");
    expect(health.storageBudget.effectiveBudgetBytes).toBe(20 * MB);
    expect(health.storageBudget.clampedByFreeTier).toBe(true);

    // GET /api/storage/summary returns exact clamped 20 MB effective ceiling
    const sumRes = await worker.fetch(new Request("https://api.example/api/storage/summary"), env);
    expect(sumRes.status).toBe(200);
    const sumBody = (await sumRes.json()) as { ok: boolean; storage: ProjectStorageSummary };
    expect(sumBody.ok).toBe(true);
    expect(sumBody.storage.effectiveBudgetBytes).toBe(20 * MB);
    expect(sumBody.storage.projectRemainingBytes).toBe(20 * MB);

    // Attempting to reserve 2 × 10 MiB = 20.97 MB (> 20 MB free ceiling) is cleanly rejected with 413
    const createRes = await worker.fetch(
      new Request("https://api.example/api/museums", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    const { museumId, ownerToken } = (await createRes.json()) as {
      museumId: string;
      ownerToken: string;
    };

    const part0Res = await worker.fetch(
      new Request(`https://api.example/api/museums/${museumId}/media/upload-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          mediaId: "m_too_big_for_free",
          variant: "video",
          mimeType: "video/mp4",
          sizeBytes: VIDEO_CHUNK_BYTES,
          chunkIndex: 0,
          totalChunks: 3,
          totalSizeBytes: 25 * MB,
        }),
      }),
      env,
    );
    expect(part0Res.status).toBe(201);
    const part1Res = await worker.fetch(
      new Request(`https://api.example/api/museums/${museumId}/media/upload-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          mediaId: "m_too_big_for_free",
          variant: "video",
          mimeType: "video/mp4",
          sizeBytes: VIDEO_CHUNK_BYTES,
          chunkIndex: 1,
          totalChunks: 3,
          totalSizeBytes: 25 * MB,
        }),
      }),
      env,
    );
    // 2 × 10 MiB = 20,971,520 B > 20,000,000 B safe ceiling -> rejected cleanly to guarantee $0 paid usage!
    expect(part1Res.status).toBe(413);
    expect(((await part1Res.json()) as { code: string }).code).toBe("PROJECT_STORAGE_EXHAUSTED");

    // Reconciliation detects the untracked orphan WITHOUT auto-deleting any bucket objects
    const svc = new MuseumApiService({
      repo: new D1MuseumRepository(db),
      objects: new R2PrivateObjectStore(bucket),
      signingSecret: env.API_SIGNING_SECRET,
      storagePolicy: {
        backend: "r2",
        otherAccountUsageBytes: 9_480_000_000,
      },
    });
    const report = await svc.reconcileStorage();
    expect(report.orphanObjectCount).toBe(1);
    expect(report.orphanBytes).toBe(1024);
    expect(r2Map.has("orphan_untracked_blob")).toBe(true);
  });
});
