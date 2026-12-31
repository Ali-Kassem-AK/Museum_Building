import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeSignature } from "better-auth/crypto";
import { signCsrfToken } from "../../api/src/core/crypto.js";
import type { AuthSessionContext } from "../../api/src/core/ports.js";

export const SCHEMA_SQL = readFileSync(resolve(process.cwd(), "schema.sql"), "utf8");

export function createSqliteD1Shim(options?: {
  enforceForeignKeys?: boolean;
}): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  if (options?.enforceForeignKeys) {
    raw.exec("PRAGMA foreign_keys = ON;");
  }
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

  let txChain = Promise.resolve();
  const db = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const runBatch = async () => {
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
      };
      const p = txChain.then(runBatch, runBatch);
      txChain = p.then(
        () => undefined,
        () => undefined,
      );
      return p;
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

export function seedD1User(
  rawDb: DatabaseSync,
  userId: string,
  opts?: { name?: string; email?: string },
): void {
  const iso = new Date().toISOString();
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, image, createdAt, updatedAt)
       VALUES (?, ?, ?, 1, NULL, ?, ?)`,
    )
    .run(userId, opts?.name ?? `User ${userId}`, opts?.email ?? `${userId}@example.test`, iso, iso);
}

export function seedD1MuseumStub(
  rawDb: DatabaseSync,
  museumId: string,
  ownerId: string,
): void {
  seedD1User(rawDb, ownerId);
  const iso = new Date().toISOString();
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO museums (id, owner_id, title, cover_media_key, document_json, revision, created_at, updated_at, deleting_at)
       VALUES (?, ?, 'Stub Museum', NULL, '{}', 1, ?, ?, NULL)`,
    )
    .run(museumId, ownerId, iso, iso);
}

export function makeSessionContext(
  userId: string,
  opts?: {
    sessionId?: string;
    name?: string;
    email?: string;
    createdAtMs?: number;
    expiresAtMs?: number;
  },
): AuthSessionContext {
  const nowMs = opts?.createdAtMs ?? Date.now();
  const iso = new Date(nowMs).toISOString();
  return {
    sessionId: opts?.sessionId ?? `ses_${userId}`,
    userId,
    createdAtMs: nowMs,
    expiresAtMs: opts?.expiresAtMs ?? nowMs + 7 * 24 * 60 * 60 * 1000,
    user: {
      id: userId,
      name: opts?.name ?? `User ${userId}`,
      email: opts?.email ?? `${userId}@example.test`,
      image: null,
      emailVerified: true,
      createdAt: iso,
      updatedAt: iso,
    },
  };
}

export interface SeededUserSession {
  userId: string;
  sessionId: string;
  sessionToken: string;
  email: string;
  name: string;
  cookieHeader: string;
  csrfToken: string;
  session: AuthSessionContext;
  headers: (extra?: Record<string, string>) => Record<string, string>;
}

/**
 * Seeds genuine Better Auth `user`, `account`, and `session` rows in SQLite D1
 * and mints a real Better Auth signed session cookie + matching HMAC CSRF token.
 */
export async function seedBetterAuthSession(
  rawDb: DatabaseSync,
  authSecret: string,
  opts?: {
    userId?: string;
    sessionId?: string;
    sessionToken?: string;
    name?: string;
    email?: string;
    providerId?: "google" | "github";
    providerAccountId?: string;
    createdAtMs?: number;
    expiresAtMs?: number;
    userAgent?: string;
    https?: boolean;
  },
): Promise<SeededUserSession> {
  const userId = opts?.userId ?? `usr_${Math.random().toString(36).slice(2, 10)}`;
  const sessionId = opts?.sessionId ?? `ses_${Math.random().toString(36).slice(2, 10)}`;
  const sessionToken = opts?.sessionToken ?? `tok_${Math.random().toString(36).slice(2, 18)}${Date.now()}`;
  const name = opts?.name ?? `User ${userId}`;
  const email = opts?.email ?? `${userId}@example.test`;
  const createdAtMs = opts?.createdAtMs ?? Date.now();
  const expiresAtMs = opts?.expiresAtMs ?? createdAtMs + 7 * 24 * 60 * 60 * 1000;
  const createdAtIso = new Date(createdAtMs).toISOString();
  const expiresAtIso = new Date(expiresAtMs).toISOString();
  const providerId = opts?.providerId ?? "google";
  const providerAccountId = opts?.providerAccountId ?? `prov_${userId}`;

  rawDb
    .prepare(
      `INSERT OR IGNORE INTO "user" (id, name, email, emailVerified, image, createdAt, updatedAt)
       VALUES (?, ?, ?, 1, NULL, ?, ?)`,
    )
    .run(userId, name, email, createdAtIso, createdAtIso);

  rawDb
    .prepare(
      `INSERT OR IGNORE INTO "account" (id, accountId, providerId, userId, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(`acc_${userId}_${providerId}`, providerAccountId, providerId, userId, createdAtIso, createdAtIso);

  rawDb
    .prepare(
      `INSERT INTO "session" (id, expiresAt, token, createdAt, updatedAt, ipAddress, userAgent, userId)
       VALUES (?, ?, ?, ?, ?, '127.0.0.1', ?, ?)`,
    )
    .run(
      sessionId,
      expiresAtIso,
      sessionToken,
      createdAtIso,
      createdAtIso,
      opts?.userAgent ?? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36",
      userId,
    );

  const signature = await makeSignature(sessionToken, authSecret);
  const signedVal = encodeURIComponent(`${sessionToken}.${signature}`);
  const cookieName = opts?.https === false ? "better-auth.session_token" : "__Secure-better-auth.session_token";
  const cookieHeader = `${cookieName}=${signedVal}`;
  const csrfToken = await signCsrfToken(authSecret, sessionId);

  const session: AuthSessionContext = {
    sessionId,
    userId,
    createdAtMs,
    expiresAtMs,
    user: {
      id: userId,
      name,
      email,
      image: null,
      emailVerified: true,
      createdAt: createdAtIso,
      updatedAt: createdAtIso,
    },
  };

  return {
    userId,
    sessionId,
    sessionToken,
    email,
    name,
    cookieHeader,
    csrfToken,
    session,
    headers: (extra: Record<string, string> = {}) => ({
      Cookie: cookieHeader,
      "X-CSRF-Token": csrfToken,
      "X-Requested-With": "our-museum",
      ...extra,
    }),
  };
}
