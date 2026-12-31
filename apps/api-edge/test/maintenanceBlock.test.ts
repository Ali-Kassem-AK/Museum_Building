import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import worker, { type Env } from "../src/index.js";

const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");
const FIXTURE_MUSEUM = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
) as Record<string, unknown>;
const EMPTY_MUSEUM = { ...FIXTURE_MUSEUM, artworks: [], audioNotes: [] };
const BASE = "https://our-museum-api.our-museum-realtime-edge.workers.dev";

function createOldSchemaD1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(SCHEMA_SQL);
  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
    ({
      bind(...values: unknown[]) {
        return makeStmt(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const row = raw.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        return (colName ? (row[colName] ?? null) : row) as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        return {
          results: raw.prepare(sql).all(...(params as never[])) as T[],
          success: true,
          meta: { duration: 0, size_after: 0, rows_read: 0, rows_written: 0, last_row_id: 0, changed_db: false, changes: 0 },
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
    }) as unknown as D1PreparedStatement;

  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch<T = unknown>(stmts: D1PreparedStatement[]) {
      const out: D1Result<T>[] = [];
      for (const s of stmts) out.push(await s.run<T>());
      return out;
    },
  } as unknown as D1Database;

  return { db, raw };
}

function createEnv(blocked: boolean) {
  const { db, raw } = createOldSchemaD1();
  const env: Env = {
    MUSEUM_DB: db,
    MUSEUM_MEDIA_KV: {
      async put() {},
      async getWithMetadata() {
        return { value: null, metadata: null, cacheStatus: null };
      },
      async delete() {},
      async list() {
        return { keys: [], list_complete: true, cacheStatus: null };
      },
    } as unknown as KVNamespace,
    API_SIGNING_SECRET: "maintenance-block-test-secret-0123456789",
    MUSEUM_CREATION_BLOCKED: blocked ? "true" : "false",
  };
  return { env, raw };
}

describe("Cutover Maintenance Freeze (ad3c444 old schema)", () => {
  it("runs cleanly on the old production schema, freezes all museum/share/media writes with 503, and preserves read endpoints", async () => {
    const { env, raw } = createEnv(false);

    // Seed 1 museum + 1 share link while unblocked (representing existing pre-cutover rows)
    const createOk = await worker.fetch(
      new Request(`${BASE}/api/museums`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    expect(createOk.status).toBe(201);
    const { museumId, ownerToken } = (await createOk.json()) as {
      museumId: string;
      ownerToken: string;
    };

    const shareOk = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(shareOk.status).toBe(201);
    const { shareToken } = (await shareOk.json()) as { shareToken: string };

    // Enable maintenance freeze (matches wrangler.jsonc default on chore/cutover-maintenance-block)
    const frozenEnv: Env = { ...env, MUSEUM_CREATION_BLOCKED: "true" };

    // 1. Health reports maintenanceReadOnly: true
    const healthRes = await worker.fetch(new Request(`${BASE}/health`), frozenEnv);
    expect(healthRes.status).toBe(200);
    expect(((await healthRes.json()) as { maintenanceReadOnly: boolean }).maintenanceReadOnly).toBe(true);

    // 2. Existing old-schema reads continue working cleanly without errors
    const summaryRes = await worker.fetch(new Request(`${BASE}/api/storage/summary`), frozenEnv);
    expect(summaryRes.status).toBe(200);

    const readMuseum = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
      frozenEnv,
    );
    expect(readMuseum.status).toBe(200);

    const inspectShare = await worker.fetch(
      new Request(`${BASE}/api/share/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareToken }),
      }),
      frozenEnv,
    );
    expect(inspectShare.status).toBe(200);

    // 3. ALL write routes return 503 MAINTENANCE_READ_ONLY with Retry-After: 300 and write 0 rows
    const blockedWrites: Array<[string, string, unknown?]> = [
      ["POST", "/api/museums", EMPTY_MUSEUM],
      ["PUT", `/api/museums/${museumId}`, EMPTY_MUSEUM],
      ["DELETE", `/api/museums/${museumId}`],
      ["POST", `/api/museums/${museumId}/share`, {}],
      ["POST", `/api/museums/${museumId}/share/revoke`, {}],
      ["POST", `/api/museums/${museumId}/media/upload-url`, { mediaId: "m1", variant: "thumb", mimeType: "image/jpeg", sizeBytes: 128 }],
      ["PUT", "/api/media/upload/up_1", new Uint8Array([1, 2, 3])],
      ["POST", `/api/museums/${museumId}/media/m1/finalize`, { uploadIds: ["up_1"] }],
      ["DELETE", `/api/museums/${museumId}/media/m1`],
      ["POST", "/api/share/guestbook", { shareToken, slotId: "gb", text: "Hi" }],
      ["POST", `/api/museums/${museumId}/guestbook`, { slotId: "gb", text: "Hi" }],
      ["DELETE", `/api/museums/${museumId}/guestbook/gb_1`],
      ["PUT", `/api/museums/${museumId}/settings`, { allowGuestbook: false }],
    ];

    for (const [method, path, payload] of blockedWrites) {
      const res = await worker.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            ...(payload instanceof Uint8Array
              ? { "Content-Type": "application/octet-stream" }
              : payload !== undefined
                ? { "Content-Type": "application/json" }
                : {}),
          },
          ...(payload instanceof Uint8Array
            ? { body: payload }
            : payload !== undefined
              ? { body: JSON.stringify(payload) }
              : {}),
        }),
        frozenEnv,
      );
      expect(res.status, `${method} ${path} must return 503 during cutover freeze`).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("300");
      expect(((await res.json()) as { code: string }).code).toBe("MAINTENANCE_READ_ONLY");
    }

    // Confirm row counts stayed strictly frozen (1 museum, 1 share link)
    expect((raw.prepare("SELECT COUNT(*) AS c FROM museums").get() as { c: number }).c).toBe(1);
    expect((raw.prepare("SELECT COUNT(*) AS c FROM share_links").get() as { c: number }).c).toBe(1);

    // Scheduled cron is a no-op under freeze
    await expect(worker.scheduled({} as ScheduledEvent, frozenEnv)).resolves.toBeUndefined();
  });
});
