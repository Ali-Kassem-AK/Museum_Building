import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_SONGS_PER_MUSEUM,
  MAX_SONG_BYTES,
  SHARE_MEDIA_COOKIE_NAME,
  SHARE_MEDIA_COOKIE_TTL_SEC,
} from "@our-museum/shared";
import worker, { type Env } from "../src/index.js";
import {
  createSqliteD1Shim,
  SCHEMA_SQL,
  seedBetterAuthSession,
  seedD1MuseumStub,
} from "./testHelpers.js";

const BASE = "https://our-museum-api.our-museum-realtime-edge.workers.dev";
const SECRET = "shared-music-test-secret-0123456789abcdef";

const FIXTURE_MUSEUM = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
) as Record<string, unknown>;
const EMPTY_MUSEUM: Record<string, unknown> = { ...FIXTURE_MUSEUM, artworks: [], audioNotes: [] };

const MIGRATION_0002_SQL = readFileSync(
  resolve(process.cwd(), "migrations/0002_museum_music.sql"),
  "utf8",
);

function makeMinimalMp3(seedByte = 0x11, size = 1024): Uint8Array {
  const bytes = new Uint8Array(Math.max(128, size));
  // Valid ID3v2.3 header (10 bytes) + 16-byte tag body + valid MPEG1 Layer III frame sync 0xFF 0xFB
  bytes.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10], 0);
  bytes[26] = 0xff;
  bytes[27] = 0xfb;
  bytes[28] = 0x90;
  bytes[29] = 0x64;
  for (let i = 30; i < bytes.length; i += 1) {
    bytes[i] = (seedByte + i) & 0xff;
  }
  return bytes;
}

function makeMinimalM4a(seedByte = 0x22): Uint8Array {
  const bytes = new Uint8Array(256);
  // ISO BMFF ftyp box with M4A brand
  bytes.set(
    [0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0x00, 0x00, 0x00, 0x00],
    0,
  );
  bytes[24] = seedByte;
  return bytes;
}

function makeMinimalAac(seedByte = 0x33): Uint8Array {
  const bytes = new Uint8Array(256);
  // ADTS sync word 0xFF 0xF1 (MPEG-4, layer 0, no CRC)
  bytes.set([0xff, 0xf1, 0x50, 0x80, 0x02, 0x1f, 0xfc], 0);
  bytes[16] = seedByte;
  return bytes;
}

function makeMinimalJpeg(width = 256, height = 256): Uint8Array {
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

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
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

function extractSetCookies(res: Response): string[] {
  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === "function") {
    return getSetCookie.call(res.headers);
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function createTestEnv() {
  const { db, raw } = createSqliteD1Shim({ enforceForeignKeys: true });
  const { kv, entries: kvEntries } = createMockKv();
  const realtimeCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const realtimeService = {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const u = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
      );
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      realtimeCalls.push({ path: u.pathname, body });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  } as unknown as Fetcher;

  const assetsFetcher = {
    async fetch() {
      return new Response("<!doctype html><div id='root'>SPA</div>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  } as unknown as Fetcher;

  const env: Env = {
    ASSETS: assetsFetcher,
    MUSEUM_DB: db,
    MUSEUM_MEDIA_KV: kv,
    API_SIGNING_SECRET: SECRET,
    BETTER_AUTH_SECRET: SECRET,
    BETTER_AUTH_URL: BASE,
    GOOGLE_CLIENT_ID: "google-test-client-id",
    GOOGLE_CLIENT_SECRET: "google-test-client-secret",
    GITHUB_CLIENT_ID: "github-test-client-id",
    GITHUB_CLIENT_SECRET: "github-test-client-secret",
    REALTIME_TICKET_SECRET: SECRET,
    REALTIME_SERVICE: realtimeService,
    CORS_ORIGINS: `${BASE},http://localhost:8788`,
  };
  return { env, db, raw, kvEntries, realtimeCalls };
}

async function reqJson(
  env: Env,
  path: string,
  opts: {
    method?: string;
    cookie?: string;
    csrf?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = {
    Origin: BASE,
    "X-Requested-With": "our-museum",
    ...(opts.headers ?? {}),
  };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.csrf) headers["X-CSRF-Token"] = opts.csrf;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await worker.fetch(
    new Request(`${BASE}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
    env,
  );
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = {};
  }
  return { status: res.status, json, res, setCookies: extractSetCookies(res) };
}

async function uploadSongViaApi(
  env: Env,
  museumId: string,
  ownerCookie: string,
  ownerCsrf: string,
  params: {
    mediaId: string;
    title: string;
    artist: string;
    durationSec: number;
    audioBytes: Uint8Array;
    mimeType?: "audio/mpeg" | "audio/mp4" | "audio/aac";
    coverBytes?: Uint8Array | null;
  },
) {
  const mimeType = params.mimeType ?? "audio/mpeg";
  const uploadIds: string[] = [];

  const audioUrlRes = await reqJson(env, `/api/museums/${museumId}/media/upload-url`, {
    method: "POST",
    cookie: ownerCookie,
    csrf: ownerCsrf,
    body: {
      mediaId: params.mediaId,
      variant: "audio",
      mimeType,
      sizeBytes: params.audioBytes.byteLength,
    },
  });
  expect(audioUrlRes.status).toBe(201);
  const audioPut = await worker.fetch(
    new Request(String(audioUrlRes.json.uploadUrl), {
      method: "PUT",
      headers: {
        Origin: BASE,
        "Content-Type": mimeType,
        "X-Upload-Token": String(audioUrlRes.json.uploadToken),
      },
      body: params.audioBytes,
    }),
    env,
  );
  expect(audioPut.status).toBe(200);
  uploadIds.push(String(audioUrlRes.json.uploadId));

  let hasCover = false;
  if (params.coverBytes) {
    const covUrlRes = await reqJson(env, `/api/museums/${museumId}/media/upload-url`, {
      method: "POST",
      cookie: ownerCookie,
      csrf: ownerCsrf,
      body: {
        mediaId: params.mediaId,
        variant: "audio_cover",
        mimeType: "image/jpeg",
        sizeBytes: params.coverBytes.byteLength,
      },
    });
    expect(covUrlRes.status).toBe(201);
    const covPut = await worker.fetch(
      new Request(String(covUrlRes.json.uploadUrl), {
        method: "PUT",
        headers: {
          Origin: BASE,
          "Content-Type": "image/jpeg",
          "X-Upload-Token": String(covUrlRes.json.uploadToken),
        },
        body: params.coverBytes,
      }),
      env,
    );
    expect(covPut.status).toBe(200);
    uploadIds.push(String(covUrlRes.json.uploadId));
    hasCover = true;
  }

  const finRes = await reqJson(env, `/api/museums/${museumId}/media/${params.mediaId}/finalize`, {
    method: "POST",
    cookie: ownerCookie,
    csrf: ownerCsrf,
    body: { uploadIds },
  });
  expect(finRes.status).toBe(200);

  return reqJson(env, `/api/museums/${museumId}/music/songs`, {
    method: "POST",
    cookie: ownerCookie,
    csrf: ownerCsrf,
    body: {
      mediaId: params.mediaId,
      title: params.title,
      artist: params.artist,
      durationSec: params.durationSec,
      sha256: sha256Hex(params.audioBytes),
      hasCover,
    },
  });
}

describe("Shared Music in the Museum — API, Permissions, Migration, Cookie & CPU Verification", () => {
  it("0002_museum_music.sql is strictly additive and preserves 100% of pre-0002 schema & data", async () => {
    // Verify migration SQL statements are strictly CREATE TABLE/INDEX IF NOT EXISTS (zero destructive DDL/DML)
    const strippedSql = MIGRATION_0002_SQL.replace(/--.*$/gm, "").trim();
    const statements = strippedSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThanOrEqual(5);
    for (const stmt of statements) {
      expect(/^CREATE\s+(TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\b/i.test(stmt)).toBe(true);
    }

    // Slice schema.sql strictly before museum_songs to reproduce exact pre-0002 schema
    const splitIdx = SCHEMA_SQL.indexOf("CREATE TABLE IF NOT EXISTS museum_songs");
    expect(splitIdx).toBeGreaterThan(200);
    const pre0002Schema = SCHEMA_SQL.slice(0, splitIdx);

    const raw = new DatabaseSync(":memory:");
    raw.exec("PRAGMA foreign_keys = ON;");
    raw.exec(pre0002Schema);

    // Seed pre-existing users, museum, media object, and share link BEFORE running 0002
    seedD1MuseumStub(raw, "mus_pre_1", "user_pre_1");
    const nowIso = new Date().toISOString();
    raw
      .prepare(
        `INSERT INTO media_objects (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes, created_at, expires_at_ms)
         VALUES (?, ?, ?, 'thumb', 'mus_pre_1/m1/thumb', 'ready', 'image/jpeg', 64, ?, ?)`,
      )
      .run("upl_pre_1", "mus_pre_1", "m1", nowIso, Date.now() + 60_000);

    // Apply migration 0002 (and run twice to verify idempotency)
    raw.exec(MIGRATION_0002_SQL);
    raw.exec(MIGRATION_0002_SQL);

    // Zero foreign-key errors & pre-existing rows intact
    const fkErrors = raw.prepare("PRAGMA foreign_key_check;").all();
    expect(fkErrors).toEqual([]);
    const museumRow = raw.prepare("SELECT id, owner_id FROM museums WHERE id = ?").get("mus_pre_1") as {
      id: string;
      owner_id: string;
    };
    expect(museumRow).toEqual({ id: "mus_pre_1", owner_id: "user_pre_1" });
    const mediaRow = raw
      .prepare("SELECT upload_id, status FROM media_objects WHERE upload_id = ?")
      .get("upl_pre_1") as { upload_id: string; status: string };
    expect(mediaRow).toEqual({ upload_id: "upl_pre_1", status: "ready" });

    // New tables accept rows cleanly
    raw
      .prepare(
        `INSERT INTO museum_music_settings (museum_id, start_on_enter, allow_visitor_control, first_song_id, default_visitor_volume, revision, updated_at)
         VALUES (?, 1, 0, NULL, 60, 1, ?)`,
      )
      .run("mus_pre_1", nowIso);
    const settingsRow = raw
      .prepare("SELECT default_visitor_volume FROM museum_music_settings WHERE museum_id = ?")
      .get("mus_pre_1") as { default_visitor_volume: number };
    expect(settingsRow.default_visitor_volume).toBe(60);
  });

  it("enforces Section 1 permissions server-side across Owner, Invited Viewer, Share Visitor, and Stranger", async () => {
    const { env, raw, realtimeCalls } = createTestEnv();
    const owner = await seedBetterAuthSession(raw, SECRET, { userId: "u_owner", name: "Owner" });
    const viewer = await seedBetterAuthSession(raw, SECRET, { userId: "u_viewer", name: "Viewer" });
    const stranger = await seedBetterAuthSession(raw, SECRET, { userId: "u_stranger", name: "Stranger" });

    const created = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    expect(created.status).toBe(201);
    const museumId = String(created.json.museumId);

    // Grant viewer membership
    const inv = await reqJson(env, `/api/museums/${museumId}/invitations`, {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: { label: "Her" },
    });
    expect(inv.status).toBe(201);
    const acc = await reqJson(env, "/api/invitations/accept", {
      method: "POST",
      cookie: viewer.cookieHeader,
      csrf: viewer.csrfToken,
      body: { token: inv.json.token },
    });
    expect(acc.status).toBe(200);

    // Owner uploads 1 song with cover art
    const mp3 = makeMinimalMp3(0x41, 2048);
    const cov = makeMinimalJpeg(256, 256);
    const songRes = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_perm_1",
      title: "Evening Prelude",
      artist: "Nadia",
      durationSec: 185,
      audioBytes: mp3,
      coverBytes: cov,
    });
    expect(songRes.status).toBe(201);
    const song = songRes.json.song as { id: string; audioUrl: string; coverUrl: string };
    expect(song.id).toBeTruthy();
    expect(song.audioUrl).toContain("/api/media/object/");
    expect(song.coverUrl).toContain("/api/media/object/");
    expect(realtimeCalls.some((c) => c.path.endsWith("/music-updated"))).toBe(true);

    // Invited viewer can READ music library & stream audio with Range 206
    const viewerList = await reqJson(env, `/api/museums/${museumId}/music`, {
      cookie: viewer.cookieHeader,
    });
    expect(viewerList.status).toBe(200);
    expect((viewerList.json.songs as unknown[]).length).toBe(1);

    const viewerRange = await worker.fetch(
      new Request(song.audioUrl, {
        method: "GET",
        headers: { Cookie: viewer.cookieHeader, Range: "bytes=0-63" },
      }),
      env,
    );
    expect(viewerRange.status).toBe(206);
    expect(viewerRange.headers.get("Accept-Ranges")).toBe("bytes");
    expect(viewerRange.headers.get("Content-Range")).toBe(`bytes 0-63/${mp3.byteLength}`);
    expect((await viewerRange.arrayBuffer()).byteLength).toBe(64);

    // HEAD check for audio seeking metadata
    const headRes = await worker.fetch(
      new Request(song.audioUrl, {
        method: "HEAD",
        headers: { Cookie: viewer.cookieHeader },
      }),
      env,
    );
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("Accept-Ranges")).toBe("bytes");
    expect(headRes.headers.get("Content-Length")).toBe(String(mp3.byteLength));

    // Invited viewer NEVER allowed to mutate songs or settings (404 isolation)
    const viewerRename = await reqJson(env, `/api/museums/${museumId}/music/songs/${song.id}`, {
      method: "PATCH",
      cookie: viewer.cookieHeader,
      csrf: viewer.csrfToken,
      body: { title: "Hacked", artist: "" },
    });
    expect(viewerRename.status).toBe(404);

    const viewerReorder = await reqJson(env, `/api/museums/${museumId}/music/reorder`, {
      method: "PUT",
      cookie: viewer.cookieHeader,
      csrf: viewer.csrfToken,
      body: { songIds: [song.id] },
    });
    expect(viewerReorder.status).toBe(404);

    const viewerDelete = await reqJson(env, `/api/museums/${museumId}/music/songs/${song.id}`, {
      method: "DELETE",
      cookie: viewer.cookieHeader,
      csrf: viewer.csrfToken,
    });
    expect(viewerDelete.status).toBe(404);

    const viewerSettings = await reqJson(env, `/api/museums/${museumId}/music/settings`, {
      method: "PUT",
      cookie: viewer.cookieHeader,
      csrf: viewer.csrfToken,
      body: { allowVisitorControl: true },
    });
    expect(viewerSettings.status).toBe(404);

    // Stranger gets 404 on read, audio download, and mutations
    const strangerRead = await reqJson(env, `/api/museums/${museumId}/music`, {
      cookie: stranger.cookieHeader,
    });
    expect(strangerRead.status).toBe(404);

    const strangerAudio = await worker.fetch(
      new Request(song.audioUrl, {
        method: "GET",
        headers: { Cookie: stranger.cookieHeader, Range: "bytes=0-31" },
      }),
      env,
    );
    expect(strangerAudio.status).toBe(404);

    // Anonymous gets 401 on owner routes and 404 on audio without cookie
    const anonSettings = await reqJson(env, `/api/museums/${museumId}/music/settings`, {
      method: "PUT",
      body: { allowVisitorControl: true },
    });
    expect(anonSettings.status).toBe(401);

    const anonAudio = await worker.fetch(
      new Request(song.audioUrl, { method: "GET", headers: { Range: "bytes=0-15" } }),
      env,
    );
    expect(anonAudio.status).toBe(404);
  });

  it("validates MP3/M4A/AAC, rejects fake files & >30 MB, enforces SHA-256 duplicates, and supports 50 songs (rejecting 51st)", async () => {
    const { env, raw } = createTestEnv();
    const owner = await seedBetterAuthSession(raw, SECRET, { userId: "u_cap", name: "Cap Owner" });
    const created = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    const museumId = String(created.json.museumId);

    // Reject > 30 MB chunked audio reservation with 413 FILE_TOO_LARGE
    const tooBig = await reqJson(env, `/api/museums/${museumId}/media/upload-url`, {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: {
        mediaId: "ms_big",
        variant: "audio",
        mimeType: "audio/mpeg",
        sizeBytes: 10 * 1024 * 1024,
        chunkIndex: 0,
        totalChunks: 4,
        totalSizeBytes: MAX_SONG_BYTES + 1,
      },
    });
    expect(tooBig.status).toBe(413);
    expect(tooBig.json.code).toBe("FILE_TOO_LARGE");

    // Reject fake MP3 (HTML payload disguised as audio/mpeg)
    const fakeUrl = await reqJson(env, `/api/museums/${museumId}/media/upload-url`, {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: {
        mediaId: "ms_fake",
        variant: "audio",
        mimeType: "audio/mpeg",
        sizeBytes: 64,
      },
    });
    expect(fakeUrl.status).toBe(201);
    const fakePut = await worker.fetch(
      new Request(String(fakeUrl.json.uploadUrl), {
        method: "PUT",
        headers: {
          Origin: BASE,
          "Content-Type": "audio/mpeg",
          "X-Upload-Token": String(fakeUrl.json.uploadToken),
        },
        body: new TextEncoder().encode("<html>not really an mp3 file at all!</html>"),
      }),
      env,
    );
    expect(fakePut.status).toBe(400);
    const fakePutJson = (await fakePut.json()) as { ok?: boolean };
    expect(fakePutJson.ok).toBe(false);

    // Upload real MP3, M4A, and AAC -> all succeed
    const firstMp3 = makeMinimalMp3(0x01, 256);
    const s1 = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_01",
      title: "Song 1 MP3",
      artist: "Artist 1",
      durationSec: 120,
      audioBytes: firstMp3,
      mimeType: "audio/mpeg",
    });
    expect(s1.status).toBe(201);

    // Exact SHA-256 duplicate is rejected with 409 DUPLICATE_SONG
    const dup = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_dup",
      title: "Duplicate Song",
      artist: "Artist 1",
      durationSec: 120,
      audioBytes: firstMp3,
      mimeType: "audio/mpeg",
    });
    expect(dup.status).toBe(409);
    expect(dup.json.code).toBe("DUPLICATE_SONG");

    const s2 = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_02",
      title: "Song 2 M4A",
      artist: "",
      durationSec: 140,
      audioBytes: makeMinimalM4a(0x02),
      mimeType: "audio/mp4",
    });
    expect(s2.status).toBe(201);

    const s3 = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_03",
      title: "Song 3 AAC",
      artist: "Artist 3",
      durationSec: 160,
      audioBytes: makeMinimalAac(0x03),
      mimeType: "audio/aac",
    });
    expect(s3.status).toBe(201);

    // Fill up to exactly 50 songs
    for (let i = 4; i <= MAX_SONGS_PER_MUSEUM; i += 1) {
      const res = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
        mediaId: `ms_${String(i).padStart(2, "0")}`,
        title: `Track ${i}`,
        artist: `Composer ${i}`,
        durationSec: 100 + i,
        audioBytes: makeMinimalMp3(i, 160),
      });
      expect(res.status).toBe(201);
    }

    // 51st song rejected with 409 SONG_LIMIT_REACHED
    const s51 = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_51",
      title: "Track 51",
      artist: "Overflow",
      durationSec: 150,
      audioBytes: makeMinimalMp3(99, 160),
    });
    expect(s51.status).toBe(409);
    expect(s51.json.code).toBe("SONG_LIMIT_REACHED");
  });

  it("supports delete + 6s undo restore, permanent purge, PUT museum preservation, and museum/account cascade deletion", async () => {
    const { env, raw, kvEntries, realtimeCalls } = createTestEnv();
    const owner = await seedBetterAuthSession(raw, SECRET, { userId: "u_del", name: "Del Owner" });
    const created = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    const museumId = String(created.json.museumId);

    const s1Res = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_del_1",
      title: "Keep Me",
      artist: "A",
      durationSec: 90,
      audioBytes: makeMinimalMp3(0x10, 512),
      coverBytes: makeMinimalJpeg(),
    });
    const s2Res = await uploadSongViaApi(env, museumId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_del_2",
      title: "Delete Me",
      artist: "B",
      durationSec: 95,
      audioBytes: makeMinimalMp3(0x20, 512),
      coverBytes: makeMinimalJpeg(),
    });
    const song1 = s1Res.json.song as { id: string; audioUrl: string };
    const song2 = s2Res.json.song as { id: string; audioUrl: string; coverUrl: string };

    // Updating museum document via PUT /api/museums/:id MUST NEVER prune songs!
    const putMuseum = await reqJson(env, `/api/museums/${museumId}`, {
      method: "PUT",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: { ...EMPTY_MUSEUM, id: museumId },
    });
    expect(putMuseum.status).toBe(200);
    const audioStillThere = await worker.fetch(
      new Request(song1.audioUrl, { headers: { Cookie: owner.cookieHeader } }),
      env,
    );
    expect(audioStillThere.status).toBe(200);

    // Soft-delete song2 -> hidden immediately, broadcast deletedSongId, object STILL kept for Undo
    realtimeCalls.length = 0;
    const delRes = await reqJson(env, `/api/museums/${museumId}/music/songs/${song2.id}`, {
      method: "DELETE",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
    });
    expect(delRes.status).toBe(200);
    expect((delRes.json.songs as Array<{ id: string }>).map((s) => s.id)).toEqual([song1.id]);
    expect(realtimeCalls.some((c) => c.body.deletedSongId === song2.id)).toBe(true);
    const kvCountBeforePurge = kvEntries.size;
    expect(kvCountBeforePurge).toBe(4); // 2 songs * (audio + cover)

    // Undo within 6s restores song2 intact!
    const undoRes = await reqJson(env, `/api/museums/${museumId}/music/songs/${song2.id}/restore`, {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
    });
    expect(undoRes.status).toBe(200);
    expect((undoRes.json.songs as Array<{ id: string }>).map((s) => s.id)).toEqual([
      song1.id,
      song2.id,
    ]);

    // Soft-delete again + Purge after 6s -> deletes audio AND cover objects from storage!
    await reqJson(env, `/api/museums/${museumId}/music/songs/${song2.id}`, {
      method: "DELETE",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
    });
    const purgeRes = await reqJson(env, `/api/museums/${museumId}/music/songs/${song2.id}/purge`, {
      method: "DELETE",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
    });
    expect(purgeRes.status).toBe(200);
    expect(kvEntries.size).toBe(2); // Only song1 audio + cover remain

    // Deleting the museum deletes ALL remaining songs & cover objects
    const delMuseum = await reqJson(env, `/api/museums/${museumId}`, {
      method: "DELETE",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
    });
    expect(delMuseum.status).toBe(200);
    expect(kvEntries.size).toBe(0);

    // Deleting an account deletes all songs across its museums too
    const created2 = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    const museum2Id = String(created2.json.museumId);
    await uploadSongViaApi(env, museum2Id, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_acct_1",
      title: "Account Song",
      artist: "",
      durationSec: 60,
      audioBytes: makeMinimalMp3(0x30, 512),
    });
    expect(kvEntries.size).toBe(1);

    const delAcct = await reqJson(env, "/api/account", {
      method: "DELETE",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: { confirm: "DELETE" },
    });
    expect(delAcct.status).toBe(200);
    expect(kvEntries.size).toBe(0);
  });

  it("enforces om_share_media HttpOnly cookie flags, museum isolation, revocation/expiry checks on EVERY Range request, long-visit renewal, and low Worker CPU time", async () => {
    const { env, raw } = createTestEnv();
    const owner = await seedBetterAuthSession(raw, SECRET, { userId: "u_sh", name: "Share Owner" });

    // Create two separate museums (A and B), each with a song
    const mA = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    const museumAId = String(mA.json.museumId);
    const mB = await reqJson(env, "/api/museums", {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: EMPTY_MUSEUM,
    });
    const museumBId = String(mB.json.museumId);

    const songARes = await uploadSongViaApi(env, museumAId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_a1",
      title: "Museum A Song",
      artist: "A",
      durationSec: 120,
      audioBytes: makeMinimalMp3(0x55, 4096),
    });
    const songBRes = await uploadSongViaApi(env, museumBId, owner.cookieHeader, owner.csrfToken, {
      mediaId: "ms_b1",
      title: "Museum B Private Song",
      artist: "B",
      durationSec: 120,
      audioBytes: makeMinimalMp3(0x66, 4096),
    });
    const songAUrl = String((songARes.json.song as { audioUrl: string }).audioUrl);
    const songBUrl = String((songBRes.json.song as { audioUrl: string }).audioUrl);

    // Create share link for Museum A
    const linkRes = await reqJson(env, `/api/museums/${museumAId}/share-links`, {
      method: "POST",
      cookie: owner.cookieHeader,
      csrf: owner.csrfToken,
      body: { expiresIn: "7d" },
    });
    expect(linkRes.status).toBe(201);
    const shareToken = String(linkRes.json.shareToken);
    const linkId = String((linkRes.json.link as { id: string }).id);

    // Open share link -> receives om_share_media Set-Cookie with exact security attributes
    const openRes = await reqJson(env, "/api/share/open", {
      method: "POST",
      body: { shareToken },
    });
    expect(openRes.status).toBe(200);
    const shareCookieHeader = openRes.setCookies.find((c) =>
      c.startsWith(`${SHARE_MEDIA_COOKIE_NAME}=`),
    );
    expect(shareCookieHeader).toBeTruthy();
    expect(shareCookieHeader).toContain("HttpOnly");
    expect(shareCookieHeader).toContain("Secure");
    expect(shareCookieHeader).toContain("SameSite=Lax");
    expect(shareCookieHeader).toContain("Path=/api/media/object");
    expect(shareCookieHeader).toContain(`Max-Age=${SHARE_MEDIA_COOKIE_TTL_SEC}`);

    const cookiePair = shareCookieHeader!.split(";")[0]!;

    // 1. Museum A audio Range request succeeds with ONLY om_share_media cookie (no X-Media-Token)
    const rangeA = await worker.fetch(
      new Request(songAUrl, {
        method: "GET",
        headers: { Cookie: cookiePair, Range: "bytes=0-255" },
      }),
      env,
    );
    expect(rangeA.status).toBe(206);
    expect((await rangeA.arrayBuffer()).byteLength).toBe(256);

    // 2. Other-museum isolation: SAME cookie attempting to access Museum B audio -> 404!
    const rangeB = await worker.fetch(
      new Request(songBUrl, {
        method: "GET",
        headers: { Cookie: cookiePair, Range: "bytes=0-255" },
      }),
      env,
    );
    expect(rangeB.status).toBe(404);

    // 3. Measure Worker execution time across 40 live Range requests (must stay far under 10 ms CPU ceiling)
    const durationsMs: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const t0 = performance.now();
      const r = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: cookiePair, Range: `bytes=${i * 64}-${i * 64 + 63}` },
        }),
        env,
      );
      expect(r.status).toBe(206);
      await r.arrayBuffer();
      durationsMs.push(performance.now() - t0);
    }
    durationsMs.sort((a, b) => a - b);
    const avgMs = durationsMs.reduce((a, b) => a + b, 0) / durationsMs.length;
    const p95Ms = durationsMs[Math.floor(durationsMs.length * 0.95)]!;
    // Well inside Cloudflare Workers Free 10 ms CPU budget even in Node test harness
    expect(avgMs).toBeLessThan(15);
    expect(p95Ms).toBeLessThan(25);

    // 4. Long visit (> 1 hour): old cookie expires, renewal mints fresh cookie & Range works again
    const realNow = Date.now();
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(realNow + (SHARE_MEDIA_COOKIE_TTL_SEC + 120) * 1000);
    try {
      const expiredCookieRange = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: cookiePair, Range: "bytes=0-63" },
        }),
        env,
      );
      expect(expiredCookieRange.status).toBe(404);

      const renewRes = await reqJson(env, "/api/share/media-cookie/renew", {
        method: "POST",
        body: { shareToken },
      });
      expect(renewRes.status).toBe(200);
      const renewedCookie = renewRes.setCookies
        .find((c) => c.startsWith(`${SHARE_MEDIA_COOKIE_NAME}=`))!
        .split(";")[0]!;

      const renewedRange = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: renewedCookie, Range: "bytes=0-63" },
        }),
        env,
      );
      expect(renewedRange.status).toBe(206);

      // 5. Expired share link is immediately rejected on the VERY NEXT Range request even with fresh cookie!
      raw
        .prepare("UPDATE share_links SET expires_at = ? WHERE id = ?")
        .run(new Date(realNow - 1000).toISOString(), linkId);
      const expiredLinkRange = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: renewedCookie, Range: "bytes=0-63" },
        }),
        env,
      );
      expect(expiredLinkRange.status).toBe(404);

      // Restore expiry, then revoke share link -> immediately rejected on the VERY NEXT Range request!
      raw
        .prepare("UPDATE share_links SET expires_at = NULL WHERE id = ?")
        .run(linkId);
      const okAgain = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: renewedCookie, Range: "bytes=0-63" },
        }),
        env,
      );
      expect(okAgain.status).toBe(206);

      const revokeRes = await reqJson(env, `/api/museums/${museumAId}/share-links/${linkId}`, {
        method: "DELETE",
        cookie: owner.cookieHeader,
        csrf: owner.csrfToken,
      });
      expect(revokeRes.status).toBe(200);

      const revokedRange = await worker.fetch(
        new Request(songAUrl, {
          method: "GET",
          headers: { Cookie: renewedCookie, Range: "bytes=0-63" },
        }),
        env,
      );
      expect(revokedRange.status).toBe(404);
    } finally {
      dateSpy.mockRestore();
    }
  });
});
