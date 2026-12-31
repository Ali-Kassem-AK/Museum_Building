import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import worker, { type Env } from "../src/index.js";
import { D1MuseumRepository } from "../src/d1Repo.js";
import { createSqliteD1Shim, seedBetterAuthSession } from "./testHelpers.js";

const BASE = "https://our-museum-api.our-museum-realtime-edge.workers.dev";
const SECRET = "auth-sharing-test-secret-0123456789abcdef";

const FIXTURE_MUSEUM = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../packages/shared/examples/museum.example.json"), "utf8"),
) as Record<string, unknown>;
const EMPTY_MUSEUM: Record<string, unknown> = { ...FIXTURE_MUSEUM, artworks: [], audioNotes: [] };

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
      if (failDeleteKeys.has(key)) throw new Error(`Simulated delete error for ${key}`);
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

function createTestEnv(extra: Partial<Env> = {}) {
  const { db, raw } = createSqliteD1Shim({ enforceForeignKeys: true });
  const { kv, entries: kvEntries, failDeleteKeys } = createMockKv();
  const realtimeCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
  const realtimeService = {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      realtimeCalls.push({ path: u.pathname, body });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  } as unknown as Fetcher;

  const assetsCalls: string[] = [];
  const assetsFetcher = {
    async fetch(input: RequestInfo | URL) {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      assetsCalls.push(u.pathname);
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
    ...extra,
  };

  return { env, raw, kvEntries, failDeleteKeys, realtimeCalls, assetsCalls };
}

function extractSetCookies(res: Response): string[] {
  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof getSetCookie === "function") {
    return getSetCookie.call(res.headers);
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function mergeCookies(existing: string, setCookies: string[]): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  for (const sc of setCookies) {
    const first = sc.split(";")[0]?.trim() ?? "";
    const eq = first.indexOf("=");
    if (eq > 0) {
      const k = first.slice(0, eq);
      const v = first.slice(eq + 1);
      if (v === "" || /Max-Age=0/i.test(sc)) jar.delete(k);
      else jar.set(k, v);
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function installMockOAuthFetch(config: {
  google?: { sub: string; email: string; name: string; picture?: string };
  github?: { id: number; email: string; name: string; login: string; avatar_url?: string };
}) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (url.startsWith("https://oauth2.googleapis.com/token") && config.google) {
      const b64u = (obj: unknown) =>
        Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
      const mockIdToken = `${b64u({ alg: "RS256", typ: "JWT", kid: "test" })}.${b64u({
        iss: "https://accounts.google.com",
        sub: config.google.sub,
        aud: "google-test-client-id",
        email: config.google.email,
        email_verified: true,
        name: config.google.name,
        picture: config.google.picture ?? "https://lh3.googleusercontent.com/a/mock",
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })}.mock_sig`;
      return new Response(
        JSON.stringify({
          access_token: "ya29.mock_google_access",
          id_token: mockIdToken,
          token_type: "Bearer",
          expires_in: 3600,
          scope: "openid email profile",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.startsWith("https://www.googleapis.com/oauth2/") && config.google) {
      return new Response(
        JSON.stringify({
          sub: config.google.sub,
          id: config.google.sub,
          email: config.google.email,
          verified_email: true,
          email_verified: true,
          name: config.google.name,
          picture: config.google.picture ?? "https://lh3.googleusercontent.com/a/mock",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.startsWith("https://github.com/login/oauth/access_token") && config.github) {
      return new Response(
        JSON.stringify({
          access_token: "gho_mock_github_access",
          token_type: "bearer",
          scope: "read:user,user:email",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "https://api.github.com/user" && config.github) {
      return new Response(
        JSON.stringify({
          id: config.github.id,
          login: config.github.login,
          name: config.github.name,
          email: config.github.email,
          avatar_url: config.github.avatar_url ?? "https://avatars.githubusercontent.com/u/1",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url === "https://api.github.com/user/emails" && config.github) {
      return new Response(
        JSON.stringify([
          { email: config.github.email, primary: true, verified: true, visibility: "public" },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;
}

describe("Section 11 — Better Auth OAuth, Account Linking, Isolation, Invitations, Sharing, CSRF & Account Deletion", () => {
  it("completes real Google OAuth callback with minimal scopes, HttpOnly/Secure/SameSite=Lax cookie, blocks implicit GitHub email linking, supports explicit linking & server sign-out", async () => {
    const { env, raw } = createTestEnv();

    installMockOAuthFetch({
      google: { sub: "g_1001", email: "alice@example.com", name: "Alice Gallery" },
      github: { id: 9001, email: "alice@example.com", name: "Alice GH", login: "alicegh" },
    });

    // 1. Start Google sign-in -> verify minimal scopes and OAuth state cookie
    const initGoogle = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-in/social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({ provider: "google", callbackURL: "/museums", errorCallbackURL: "/sign-in" }),
      }),
      env,
    );
    expect(initGoogle.status).toBe(200);
    const initData = (await initGoogle.json()) as { url: string; redirect: boolean };
    const authUrl = new URL(initData.url);
    expect(authUrl.hostname).toBe("accounts.google.com");
    expect(authUrl.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/google`);
    const gScopes = (authUrl.searchParams.get("scope") ?? "").split(/\s+/).sort();
    expect(gScopes).toEqual(["email", "openid", "profile"]);
    const gState = authUrl.searchParams.get("state")!;
    const initCookies = mergeCookies("", extractSetCookies(initGoogle));

    // 2. Complete Google OAuth callback -> auto-registers user, sets HttpOnly/Secure/SameSite=Lax cookie
    const cbGoogle = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/google?code=mock_code&state=${encodeURIComponent(gState)}`, {
        method: "GET",
        headers: { Cookie: initCookies },
      }),
      env,
    );
    expect(cbGoogle.status).toBe(302);
    expect(cbGoogle.headers.get("Location")).toBe("/museums");
    const cbSetCookies = extractSetCookies(cbGoogle);
    const sessionCookieRaw = cbSetCookies.find((c) => c.includes("better-auth.session_token=")) ?? "";
    expect(sessionCookieRaw).toContain("HttpOnly");
    expect(sessionCookieRaw).toContain("Secure");
    expect(sessionCookieRaw).toMatch(/SameSite=Lax/i);
    expect(sessionCookieRaw).toMatch(/Max-Age=604800/i);

    const aliceCookie = mergeCookies("", cbSetCookies);

    // 3. GET /api/session verifies signed-in user & returns CSRF token
    const sessRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: aliceCookie } }),
      env,
    );
    expect(sessRes.status).toBe(200);
    const sessBody = (await sessRes.json()) as {
      authenticated: boolean;
      csrfToken: string;
      user: { id: string; email: string; name: string };
      providers: { google: boolean; github: boolean; canDisconnect: boolean };
    };
    expect(sessBody.authenticated).toBe(true);
    expect(sessBody.user.email).toBe("alice@example.com");
    expect(sessBody.providers).toEqual({ google: true, github: false, canDisconnect: false });

    // 4. IMPLICIT LINKING PROOF: Signed-out GitHub login with the EXACT SAME email MUST NOT link to Alice!
    const initGh = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-in/social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({ provider: "github", callbackURL: "/museums", errorCallbackURL: "/sign-in" }),
      }),
      env,
    );
    expect(initGh.status).toBe(200);
    const ghAuthUrl = new URL(((await initGh.json()) as { url: string }).url);
    expect(ghAuthUrl.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/github`);
    expect((ghAuthUrl.searchParams.get("scope") ?? "").split(/[\s,]+/).filter(Boolean).sort()).toEqual([
      "read:user",
      "user:email",
    ]);
    const ghState = ghAuthUrl.searchParams.get("state")!;
    const ghInitCookies = mergeCookies("", extractSetCookies(initGh));

    const cbGhImplicit = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/github?code=gh_code&state=${encodeURIComponent(ghState)}`, {
        method: "GET",
        headers: { Cookie: ghInitCookies },
      }),
      env,
    );
    expect(cbGhImplicit.status).toBe(302);
    expect(cbGhImplicit.headers.get("Location")).toContain("error=account_not_linked");
    const ghImplicitSessionCookie = extractSetCookies(cbGhImplicit).find((c) =>
      c.includes("better-auth.session_token="),
    );
    expect(ghImplicitSessionCookie).toBeUndefined();
    const accountRowsAfterImplicit = raw
      .prepare(`SELECT providerId FROM "account" WHERE userId = ?`)
      .all(sessBody.user.id) as Array<{ providerId: string }>;
    expect(accountRowsAfterImplicit.map((r) => r.providerId)).toEqual(["google"]);

    // 5. Unlinking the ONLY sign-in method MUST be blocked
    const unlinkOnly = await worker.fetch(
      new Request(`${BASE}/api/auth/unlink-account`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          Cookie: aliceCookie,
          "X-CSRF-Token": sessBody.csrfToken,
        },
        body: JSON.stringify({ providerId: "google" }),
      }),
      env,
    );
    expect(unlinkOnly.status).toBeGreaterThanOrEqual(400);

    // 6. EXPLICIT LINKING while signed in succeeds!
    const linkStart = await worker.fetch(
      new Request(`${BASE}/api/auth/link-social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          Cookie: aliceCookie,
          "X-CSRF-Token": sessBody.csrfToken,
        },
        body: JSON.stringify({ provider: "github", callbackURL: "/settings", errorCallbackURL: "/settings" }),
      }),
      env,
    );
    expect(linkStart.status).toBe(200);
    const linkUrl = new URL(((await linkStart.json()) as { url: string }).url);
    const linkState = linkUrl.searchParams.get("state")!;
    const linkCookies = mergeCookies(aliceCookie, extractSetCookies(linkStart));

    const cbLink = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/github?code=gh_link_code&state=${encodeURIComponent(linkState)}`, {
        method: "GET",
        headers: { Cookie: linkCookies },
      }),
      env,
    );
    expect(cbLink.status).toBe(302);
    expect(cbLink.headers.get("Location")).toBe("/settings");

    const sessAfterLink = (await (
      await worker.fetch(new Request(`${BASE}/api/session`, { headers: { Cookie: aliceCookie } }), env)
    ).json()) as { providers: { google: boolean; github: boolean; canDisconnect: boolean } };
    expect(sessAfterLink.providers).toEqual({ google: true, github: true, canDisconnect: true });

    // 7. Sign-out deletes the session row on the server in D1, and subsequent API calls return 401 SESSION_EXPIRED
    const signOutRes = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-out`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          Cookie: aliceCookie,
          "X-CSRF-Token": sessBody.csrfToken,
        },
        body: JSON.stringify({}),
      }),
      env,
    );
    expect(signOutRes.status).toBe(200);
    const remainingSessions = raw
      .prepare(`SELECT COUNT(*) AS c FROM "session" WHERE userId = ?`)
      .get(sessBody.user.id) as { c: number };
    expect(remainingSessions.c).toBe(0);

    // Replaying the signed-out cookie is rejected immediately (no cookie cache!)
    const afterSignOut = await worker.fetch(
      new Request(`${BASE}/api/museums`, { headers: { Cookie: aliceCookie } }),
      env,
    );
    expect(afterSignOut.status).toBe(401);
    expect(((await afterSignOut.json()) as { code: string }).code).toBe("SESSION_EXPIRED");

    // 8. Expired session in D1 is also rejected immediately with 401 SESSION_EXPIRED
    const expiredUser = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_expired",
      createdAtMs: Date.now() - 8 * 24 * 60 * 60 * 1000,
      expiresAtMs: Date.now() - 60_000,
    });
    const expRes = await worker.fetch(
      new Request(`${BASE}/api/museums`, { headers: { Cookie: expiredUser.cookieHeader } }),
      env,
    );
    expect(expRes.status).toBe(401);
    expect(((await expRes.json()) as { code: string }).code).toBe("SESSION_EXPIRED");
  });

  it("enforces strict 404 isolation for User B across every route of User A's museum, including media, AI, voice, realtime, invitations, share links, and guestbook", async () => {
    const { env, raw, realtimeCalls } = createTestEnv();
    const userA = await seedBetterAuthSession(raw, SECRET, { userId: "usr_iso_a", name: "Alice A", email: "a@example.test" });
    const userB = await seedBetterAuthSession(raw, SECRET, { userId: "usr_iso_b", name: "Bob B", email: "b@example.test" });
    const userC = await seedBetterAuthSession(raw, SECRET, { userId: "usr_iso_c", name: "Carol C", email: "c@example.test" });

    // User A creates museum + uploads media
    const createRes = await worker.fetch(
      new Request(`${BASE}/api/museums`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const { museumId } = (await createRes.json()) as { museumId: string };

    const jpeg = makeMinimalJpeg(64, 64);
    const upUrlRes = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/media/upload-url`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ mediaId: "m_iso", variant: "large", mimeType: "image/jpeg", sizeBytes: jpeg.byteLength }),
      }),
      env,
    );
    const upData = (await upUrlRes.json()) as { uploadId: string; uploadToken: string; objectKey: string };
    expect(
      (
        await worker.fetch(
          new Request(`${BASE}/api/media/upload/${upData.uploadId}`, {
            method: "PUT",
            headers: { "Content-Type": "image/jpeg", "X-Upload-Token": upData.uploadToken },
            body: jpeg,
          }),
          env,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await worker.fetch(
          new Request(`${BASE}/api/museums/${museumId}/media/m_iso/finalize`, {
            method: "POST",
            headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
            body: JSON.stringify({ uploadIds: [upData.uploadId] }),
          }),
          env,
        )
      ).status,
    ).toBe(200);

    // Owner A fetches mediaUrls + creates an invitation & a share link
    const getA = (await (
      await worker.fetch(new Request(`${BASE}/api/museums/${museumId}`, { headers: userA.headers() }), env)
    ).json()) as { mediaUrls: Record<string, { large?: { url: string; token: string } }> };
    const mediaPath = new URL(getA.mediaUrls["m_iso"]!.large!.url).pathname;

    const invRes = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/invitations`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ label: "For Bob" }),
      }),
      env,
    );
    expect(invRes.status).toBe(201);
    const invBody = (await invRes.json()) as { invitation: { id: string }; inviteUrl: string; token: string };
    expect(invBody.inviteUrl).toBe(`${BASE}/invite#${invBody.token}`);

    const linkRes = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/share-links`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ expiresIn: "7d" }),
      }),
      env,
    );
    expect(linkRes.status).toBe(201);
    const linkBody = (await linkRes.json()) as { link: { id: string }; shareUrl: string; shareToken: string };
    expect(linkBody.shareUrl).toBe(`${BASE}/visit#${linkBody.shareToken}`);

    // User A posts a guestbook entry
    const gbSlot = (EMPTY_MUSEUM.layout as { slots: Array<{ id: string; special?: string }> }).slots.find(
      (s) => s.special === "guestbook",
    )!.id;
    const gbRes = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/guestbook`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ slotId: gbSlot, text: "Owner note" }),
      }),
      env,
    );
    expect(gbRes.status).toBe(201);
    const gbId = ((await gbRes.json()) as { entry: { id: string } }).entry.id;

    // ── EVERY SINGLE ROUTE tested by unauthorized User B MUST return 404 (NEVER 403)! ──
    const unauthorizedChecks: Array<[string, string, unknown?]> = [
      ["GET", `/api/museums/${museumId}`],
      ["PUT", `/api/museums/${museumId}`, EMPTY_MUSEUM],
      ["PATCH", `/api/museums/${museumId}`, { name: "Hacked" }],
      ["DELETE", `/api/museums/${museumId}`],
      ["GET", `/api/museums/${museumId}/storage`],
      ["GET", `/api/museums/${museumId}/media/status`],
      ["POST", `/api/museums/${museumId}/media/upload-url`, { mediaId: "m2", variant: "thumb", mimeType: "image/jpeg", sizeBytes: 128 }],
      ["POST", `/api/museums/${museumId}/media/m_iso/finalize`, { uploadIds: [upData.uploadId] }],
      ["DELETE", `/api/museums/${museumId}/media/m_iso`],
      ["GET", mediaPath],
      ["GET", `/api/museums/${museumId}/people`],
      ["POST", `/api/museums/${museumId}/invitations`, { label: "Steal" }],
      ["DELETE", `/api/museums/${museumId}/invitations/${invBody.invitation.id}`],
      ["DELETE", `/api/museums/${museumId}/members/${userC.userId}`],
      ["GET", `/api/museums/${museumId}/share-links`],
      ["POST", `/api/museums/${museumId}/share-links`, { expiresIn: "1d" }],
      ["DELETE", `/api/museums/${museumId}/share-links/${linkBody.link.id}`],
      ["POST", `/api/museums/${museumId}/realtime/ticket`, {}],
      ["POST", `/api/museums/${museumId}/voice/ticket`, {}],
      ["GET", `/api/museums/${museumId}/guestbook`],
      ["POST", `/api/museums/${museumId}/guestbook`, { slotId: gbSlot, text: "Intruder" }],
      ["DELETE", `/api/museums/${museumId}/guestbook/${gbId}`],
      ["PUT", `/api/museums/${museumId}/settings`, { allowGuestbook: false }],
    ];

    for (const [method, path, payload] of unauthorizedChecks) {
      const res = await worker.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: userB.headers({
            Origin: BASE,
            ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
          }),
          ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        }),
        env,
      );
      expect(res.status, `User B ${method} ${path} must return 404`).toBe(404);
    }

    // User B's storage summary shows ONLY User B's own data (0 bytes, 0 museums)
    const sumB = (await (
      await worker.fetch(new Request(`${BASE}/api/storage/summary`, { headers: userB.headers() }), env)
    ).json()) as { storage: { projectUsedBytes: number; museumCount: number } };
    expect(sumB.storage.projectUsedBytes).toBe(0);
    expect(sumB.storage.museumCount).toBe(0);

    // ── Legacy ownerToken & removed passcode routes MUST fail! ──
    const legacyOwnerRes = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}`, {
        headers: { Authorization: "Bearer om_own_" + "a".repeat(64) },
      }),
      env,
    );
    expect(legacyOwnerRes.status).toBe(401);
    expect(
      (
        await worker.fetch(
          new Request(`${BASE}/api/share/unlock`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Requested-With": "our-museum", Origin: BASE },
            body: JSON.stringify({ shareToken: linkBody.shareToken }),
          }),
          env,
        )
      ).status,
    ).toBe(404);

    // ── User B accepts the single-use invitation -> becomes viewer ──
    const inspectOk = await worker.fetch(
      new Request(`${BASE}/api/invitations/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "our-museum", Origin: BASE },
        body: JSON.stringify({ token: invBody.token }),
      }),
      env,
    );
    expect(inspectOk.status).toBe(200);
    expect(((await inspectOk.json()) as { ownerName: string }).ownerName).toBe("Alice A");

    const acceptB = await worker.fetch(
      new Request(`${BASE}/api/invitations/accept`, {
        method: "POST",
        headers: userB.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ token: invBody.token }),
      }),
      env,
    );
    expect(acceptB.status).toBe(200);

    // Reusing the same single-use invitation by User C MUST return 404!
    expect(
      (
        await worker.fetch(
          new Request(`${BASE}/api/invitations/accept`, {
            method: "POST",
            headers: userC.headers({ "Content-Type": "application/json", Origin: BASE }),
            body: JSON.stringify({ token: invBody.token }),
          }),
          env,
        )
      ).status,
    ).toBe(404);

    // Viewer B CAN read museum, download media, get realtime ticket, and see it in /api/shared-museums
    const viewB = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}`, { headers: userB.headers() }),
      env,
    );
    expect(viewB.status).toBe(200);
    expect(((await viewB.json()) as { role: string }).role).toBe("viewer");

    const mediaB = await worker.fetch(
      new Request(`${BASE}${mediaPath}`, { headers: userB.headers() }),
      env,
    );
    expect(mediaB.status).toBe(200);

    const sharedListB = (await (
      await worker.fetch(new Request(`${BASE}/api/shared-museums`, { headers: userB.headers() }), env)
    ).json()) as { museums: Array<{ id: string; ownerName: string }> };
    expect(sharedListB.museums).toHaveLength(1);
    expect(sharedListB.museums[0]).toMatchObject({ id: museumId, ownerName: "Alice A" });

    // Viewer B STILL CANNOT edit, rename, share, upload, delete media, moderate guestbook, or delete museum (all 404!)
    const viewerForbiddenWrites: Array<[string, string, unknown?]> = [
      ["PUT", `/api/museums/${museumId}`, EMPTY_MUSEUM],
      ["PATCH", `/api/museums/${museumId}`, { name: "Viewer Rename" }],
      ["DELETE", `/api/museums/${museumId}`],
      ["POST", `/api/museums/${museumId}/media/upload-url`, { mediaId: "m3", variant: "thumb", mimeType: "image/jpeg", sizeBytes: 128 }],
      ["DELETE", `/api/museums/${museumId}/media/m_iso`],
      ["GET", `/api/museums/${museumId}/people`],
      ["POST", `/api/museums/${museumId}/invitations`, { label: "Sub-invite" }],
      ["GET", `/api/museums/${museumId}/share-links`],
      ["POST", `/api/museums/${museumId}/share-links`, { expiresIn: "1d" }],
      ["DELETE", `/api/museums/${museumId}/guestbook/${gbId}`],
      ["PUT", `/api/museums/${museumId}/settings`, { allowGuestbook: false }],
    ];
    for (const [method, path, payload] of viewerForbiddenWrites) {
      const r = await worker.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: userB.headers({
            Origin: BASE,
            ...(payload !== undefined ? { "Content-Type": "application/json" } : {}),
          }),
          ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        }),
        env,
      );
      expect(r.status, `Viewer B ${method} ${path} must return 404`).toBe(404);
    }

    // Removing Viewer B immediately closes realtime grant AND blocks next museum/media request!
    realtimeCalls.length = 0;
    const removeB = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/members/${userB.userId}`, {
        method: "DELETE",
        headers: userA.headers({ Origin: BASE }),
      }),
      env,
    );
    expect(removeB.status).toBe(200);
    expect(
      realtimeCalls.some(
        (c) =>
          c.path === `/internal/rooms/${museumId}/revoke-grant` &&
          c.body.grantType === "viewer" &&
          c.body.grantId === userB.userId,
      ),
    ).toBe(true);
    expect((await worker.fetch(new Request(`${BASE}/api/museums/${museumId}`, { headers: userB.headers() }), env)).status).toBe(404);
    expect((await worker.fetch(new Request(`${BASE}${mediaPath}`, { headers: userB.headers() }), env)).status).toBe(404);

    // ── Max 5 active share links per museum enforced ──
    for (let i = 0; i < 4; i += 1) {
      const r = await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/share-links`, {
          method: "POST",
          headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ expiresIn: i === 3 ? "never" : "30d" }),
        }),
        env,
      );
      expect(r.status).toBe(201);
    }
    const sixthLink = await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/share-links`, {
        method: "POST",
        headers: userA.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ expiresIn: "7d" }),
      }),
      env,
    );
    expect(sixthLink.status).toBe(409);
    expect(((await sixthLink.json()) as { code: string }).code).toBe("MAX_SHARE_LINKS_REACHED");
  });

  it("enforces CSRF protection, open-redirect validation, shared D1 rate limits, and run_worker_first routing", async () => {
    const { env, raw, assetsCalls } = createTestEnv();
    const user = await seedBetterAuthSession(raw, SECRET, { userId: "usr_sec" });

    // 1. Missing X-CSRF-Token on mutation -> 403
    const noCsrf = await worker.fetch(
      new Request(`${BASE}/api/museums`, {
        method: "POST",
        headers: { Cookie: user.cookieHeader, "Content-Type": "application/json", Origin: BASE },
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    expect(noCsrf.status).toBe(403);
    expect(((await noCsrf.json()) as { code: string }).code).toBe("CSRF_FORBIDDEN");

    // Wrong CSRF token -> 403
    const badCsrf = await worker.fetch(
      new Request(`${BASE}/api/museums`, {
        method: "POST",
        headers: {
          Cookie: user.cookieHeader,
          "Content-Type": "application/json",
          Origin: BASE,
          "X-CSRF-Token": "0.forged_token",
        },
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    expect(badCsrf.status).toBe(403);

    // Cross-site Sec-Fetch-Site -> 403 even with valid CSRF token
    const crossSite = await worker.fetch(
      new Request(`${BASE}/api/museums`, {
        method: "POST",
        headers: user.headers({
          "Content-Type": "application/json",
          Origin: BASE,
          "Sec-Fetch-Site": "cross-site",
        }),
        body: JSON.stringify(EMPTY_MUSEUM),
      }),
      env,
    );
    expect(crossSite.status).toBe(403);

    // Missing CSRF on /api/auth/sign-out -> 403
    const noCsrfSignOut = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-out`, {
        method: "POST",
        headers: { Cookie: user.cookieHeader, Origin: BASE, "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
    );
    expect(noCsrfSignOut.status).toBe(403);

    // 2. Open redirect payloads rejected with 400 INVALID_REDIRECT
    for (const badRedirect of ["https://evil.example/steal", "//evil.example/steal", "/\\evil.example", "javascript:alert(1)"]) {
      const r = await worker.fetch(
        new Request(`${BASE}/api/auth/sign-in/social`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: BASE, "X-Requested-With": "our-museum" },
          body: JSON.stringify({ provider: "google", callbackURL: badRedirect }),
        }),
        env,
      );
      expect(r.status, `Open redirect ${badRedirect} must be rejected`).toBe(400);
      expect(((await r.json()) as { code: string }).code).toBe("INVALID_REDIRECT");
    }

    // 3. Unknown /api/* returns JSON 404 (never falls through to SPA); unknown app path delegates to ASSETS with security headers
    const unknownApi = await worker.fetch(new Request(`${BASE}/api/does-not-exist`), env);
    expect(unknownApi.status).toBe(404);
    expect(unknownApi.headers.get("Content-Type")).toContain("application/json");
    expect(assetsCalls).toHaveLength(0);

    const spaRoute = await worker.fetch(new Request(`${BASE}/museums`), env);
    expect(spaRoute.status).toBe(200);
    expect(spaRoute.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(spaRoute.headers.get("X-Frame-Options")).toBe("DENY");
    expect(assetsCalls).toEqual(["/museums"]);

    // 4. Shared D1 rate limit triggers 429 on /api/auth/sign-in/social
    let hitRateLimit = false;
    for (let i = 0; i < 30; i += 1) {
      const r = await worker.fetch(
        new Request(`${BASE}/api/auth/sign-in/social`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: BASE,
            "X-Requested-With": "our-museum",
            "CF-Connecting-IP": "198.51.100.200",
          },
          body: JSON.stringify({ provider: "google", callbackURL: "/museums" }),
        }),
        env,
      );
      if (r.status === 429) {
        hitRateLimit = true;
        expect(r.headers.get("Retry-After")).toBeTruthy();
        break;
      }
    }
    expect(hitRateLimit).toBe(true);
  });

  it("handles Account Settings, 10-minute re-auth gate on Account Deletion, failed media retry outbox, and preserves User B's data and media", async () => {
    const { env, raw, kvEntries, failDeleteKeys } = createTestEnv();
    const now = Date.now();

    // User A has an OLD session (> 10 min) and a FRESH session (< 10 min)
    const userAOld = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_del_a",
      sessionId: "ses_del_a_old",
      name: "Alice Old",
      email: "del_a@example.test",
      createdAtMs: now - 15 * 60 * 1000,
    });
    const userAFresh = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_del_a",
      sessionId: "ses_del_a_fresh",
      name: "Alice Old",
      email: "del_a@example.test",
      createdAtMs: now - 60 * 1000,
    });
    const userB = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_survive_b",
      name: "Bob Survivor",
      email: "survive_b@example.test",
    });

    // Profile update & session listing / revoke-others
    const profRes = await worker.fetch(
      new Request(`${BASE}/api/account/profile`, {
        method: "PATCH",
        headers: userAFresh.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ name: "Alice Updated" }),
      }),
      env,
    );
    expect(profRes.status).toBe(200);
    expect(((await profRes.json()) as { name: string }).name).toBe("Alice Updated");

    const listSess = (await (
      await worker.fetch(new Request(`${BASE}/api/account/sessions`, { headers: userAFresh.headers() }), env)
    ).json()) as { sessions: Array<{ id: string; isCurrent: boolean; browser: string; os: string }> };
    expect(listSess.sessions).toHaveLength(2);
    expect(listSess.sessions.find((s) => s.id === "ses_del_a_fresh")?.isCurrent).toBe(true);

    // Helper: create museum + upload 1 image for a user
    const createMuseumWithImage = async (u: typeof userAFresh, mediaId: string) => {
      const mRes = await worker.fetch(
        new Request(`${BASE}/api/museums`, {
          method: "POST",
          headers: u.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify(EMPTY_MUSEUM),
        }),
        env,
      );
      const { museumId } = (await mRes.json()) as { museumId: string };
      const jpeg = makeMinimalJpeg(64, 64);
      const upReq = await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/media/upload-url`, {
          method: "POST",
          headers: u.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ mediaId, variant: "large", mimeType: "image/jpeg", sizeBytes: jpeg.byteLength }),
        }),
        env,
      );
      const up = (await upReq.json()) as { uploadId: string; uploadToken: string };
      const putRes = await worker.fetch(
        new Request(`${BASE}/api/media/upload/${up.uploadId}`, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg", "X-Upload-Token": up.uploadToken },
          body: jpeg,
        }),
        env,
      );
      const { objectKey } = (await putRes.json()) as { objectKey: string };
      await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/media/${mediaId}/finalize`, {
          method: "POST",
          headers: u.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ uploadIds: [up.uploadId] }),
        }),
        env,
      );
      return { museumId, objectKey };
    };

    const musA = await createMuseumWithImage(userAFresh, "m_a_1");
    const musB = await createMuseumWithImage(userB, "m_b_1");

    // 1. Account deletion with >10 min old session MUST fail with 409 REAUTH_REQUIRED
    const staleDel = await worker.fetch(
      new Request(`${BASE}/api/account`, {
        method: "DELETE",
        headers: userAOld.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ confirm: "DELETE" }),
      }),
      env,
    );
    expect(staleDel.status).toBe(409);
    expect(((await staleDel.json()) as { code: string }).code).toBe("REAUTH_REQUIRED");

    // 2. Wrong confirmation text rejected with 400
    const badConfirm = await worker.fetch(
      new Request(`${BASE}/api/account`, {
        method: "DELETE",
        headers: userAFresh.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ confirm: "delete" }),
      }),
      env,
    );
    expect(badConfirm.status).toBe(400);

    // 3. Simulate transient storage failure on User A's file during Account Deletion:
    //    Account & all DB records are deleted (inaccessible immediately), failed key is queued in outbox,
    //    and User B's museum & media survive 100% untouched!
    failDeleteKeys.add(musA.objectKey);
    const delA = await worker.fetch(
      new Request(`${BASE}/api/account`, {
        method: "DELETE",
        headers: userAFresh.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ confirm: "DELETE" }),
      }),
      env,
    );
    expect(delA.status).toBe(200);
    const delABody = (await delA.json()) as { deleted: boolean; pendingDeletionCount: number };
    expect(delABody.deleted).toBe(true);
    expect(delABody.pendingDeletionCount).toBe(1);

    // User A is immediately completely inaccessible (sessions gone, museum gone, media returns 404)
    expect((await worker.fetch(new Request(`${BASE}/api/museums`, { headers: userAFresh.headers() }), env)).status).toBe(401);
    expect(
      (await worker.fetch(new Request(`${BASE}/api/media/object/${encodeURIComponent(musA.objectKey)}`, { headers: userB.headers() }), env)).status,
    ).toBe(404);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM "user" WHERE id = ?`).get("usr_del_a") as { c: number }).c).toBe(0);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM museums WHERE owner_id = ?`).get("usr_del_a") as { c: number }).c).toBe(0);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM pending_object_deletions WHERE object_key = ?`).get(musA.objectKey) as { c: number }).c).toBe(1);

    // Storage recovers -> scheduled reconciliation drains User A's failed object cleanly
    failDeleteKeys.clear();
    await worker.scheduled({} as ScheduledEvent, env);
    expect(kvEntries.has(musA.objectKey)).toBe(false);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM pending_object_deletions`).get() as { c: number }).c).toBe(0);

    // User B's account, museum, AND media object survive completely intact!
    expect(kvEntries.has(musB.objectKey)).toBe(true);
    const getB = await worker.fetch(
      new Request(`${BASE}/api/museums/${musB.museumId}`, { headers: userB.headers() }),
      env,
    );
    expect(getB.status).toBe(200);
    const dlB = await worker.fetch(
      new Request(`${BASE}/api/media/object/${encodeURIComponent(musB.objectKey)}`, { headers: userB.headers() }),
      env,
    );
    expect(dlB.status).toBe(200);

    // PRAGMA foreign_key_check reports ZERO violations
    const fkErrors = raw.prepare("PRAGMA foreign_key_check").all();
    expect(fkErrors).toHaveLength(0);
  });

  it("rejects legacy ownerToken on every API route (Authorization, X-Owner-Token, query, and body) and keeps removed legacy routes returning 404", async () => {
    const { env, raw } = createTestEnv();
    const owner = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_legacy_owner",
      name: "Owner",
      email: "owner@example.test",
    });

    // Seed a real museum, media object, invitation, share link, and guestbook entry
    const created = (await (
      await worker.fetch(
        new Request(`${BASE}/api/museums`, {
          method: "POST",
          headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify(EMPTY_MUSEUM),
        }),
        env,
      )
    ).json()) as { museumId: string };
    const { museumId } = created;

    const jpeg = makeMinimalJpeg(32, 32);
    const up = (await (
      await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/media/upload-url`, {
          method: "POST",
          headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ mediaId: "m_leg", variant: "large", mimeType: "image/jpeg", sizeBytes: jpeg.byteLength }),
        }),
        env,
      )
    ).json()) as { uploadId: string; uploadToken: string; objectKey: string };
    await worker.fetch(
      new Request(`${BASE}/api/media/upload/${up.uploadId}`, {
        method: "PUT",
        headers: { "Content-Type": "image/jpeg", "X-Upload-Token": up.uploadToken },
        body: jpeg,
      }),
      env,
    );
    await worker.fetch(
      new Request(`${BASE}/api/museums/${museumId}/media/m_leg/finalize`, {
        method: "POST",
        headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
        body: JSON.stringify({ uploadIds: [up.uploadId] }),
      }),
      env,
    );

    const inv = (await (
      await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/invitations`, {
          method: "POST",
          headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ label: "Legacy check" }),
        }),
        env,
      )
    ).json()) as { invitation: { id: string } };

    const lnk = (await (
      await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/share-links`, {
          method: "POST",
          headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ expiresIn: "7d" }),
        }),
        env,
      )
    ).json()) as { link: { id: string } };

    const gbSlot = (EMPTY_MUSEUM.layout as { slots: Array<{ id: string; special?: string }> }).slots.find(
      (s) => s.special === "guestbook",
    )!.id;
    const gb = (await (
      await worker.fetch(
        new Request(`${BASE}/api/museums/${museumId}/guestbook`, {
          method: "POST",
          headers: owner.headers({ "Content-Type": "application/json", Origin: BASE }),
          body: JSON.stringify({ slotId: gbSlot, text: "Owner entry" }),
        }),
        env,
      )
    ).json()) as { entry: { id: string } };

    const fakeOwnerToken = `om_own_${"f".repeat(64)}`;
    const legacyHeaders = (withJson = false): Record<string, string> => ({
      Origin: BASE,
      "X-Requested-With": "our-museum",
      Authorization: `Bearer ${fakeOwnerToken}`,
      "X-Owner-Token": fakeOwnerToken,
      ...(withJson ? { "Content-Type": "application/json" } : {}),
    });

    // Every single protected route in the API tested with legacy ownerToken ONLY (no Better Auth session cookie)
    const protectedRoutes: Array<[string, string, Record<string, unknown>?]> = [
      ["GET", "/api/museums"],
      ["POST", "/api/museums", { ...EMPTY_MUSEUM, ownerToken: fakeOwnerToken }],
      ["GET", "/api/shared-museums"],
      ["DELETE", `/api/shared-museums/${museumId}`],
      ["GET", `/api/museums/${museumId}`],
      ["PUT", `/api/museums/${museumId}`, { ...EMPTY_MUSEUM, ownerToken: fakeOwnerToken }],
      ["PATCH", `/api/museums/${museumId}`, { name: "Legacy Rename", ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}`],
      ["GET", `/api/museums/${museumId}/storage`],
      ["GET", `/api/museums/${museumId}/media/status`],
      ["POST", `/api/museums/${museumId}/media/upload-url`, { mediaId: "m_new", variant: "thumb", mimeType: "image/jpeg", sizeBytes: 64, ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}/media/upload/${up.uploadId}`],
      ["POST", `/api/museums/${museumId}/media/m_leg/finalize`, { uploadIds: [up.uploadId], ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}/media/m_leg`],
      ["GET", `/api/museums/${museumId}/people`],
      ["POST", `/api/museums/${museumId}/invitations`, { label: "Bypass", ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}/invitations/${inv.invitation.id}`],
      ["DELETE", `/api/museums/${museumId}/members/usr_nobody`],
      ["POST", "/api/invitations/accept", { token: "a".repeat(48), ownerToken: fakeOwnerToken }],
      ["GET", `/api/museums/${museumId}/share-links`],
      ["POST", `/api/museums/${museumId}/share-links`, { expiresIn: "7d", ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}/share-links/${lnk.link.id}`],
      ["POST", `/api/museums/${museumId}/realtime/ticket`, { ownerToken: fakeOwnerToken }],
      ["POST", `/api/museums/${museumId}/voice/ticket`, { ownerToken: fakeOwnerToken }],
      ["GET", `/api/museums/${museumId}/guestbook`],
      ["POST", `/api/museums/${museumId}/guestbook`, { slotId: gbSlot, text: "Legacy", ownerToken: fakeOwnerToken }],
      ["DELETE", `/api/museums/${museumId}/guestbook/${gb.entry.id}`],
      ["PUT", `/api/museums/${museumId}/settings`, { allowGuestbook: false, ownerToken: fakeOwnerToken }],
      ["POST", "/api/ai/recommend", { prompt: "Birthday gallery", language: "en", ownerToken: fakeOwnerToken }],
      ["GET", "/api/storage/summary"],
      ["PATCH", "/api/account/profile", { name: "Hijack", ownerToken: fakeOwnerToken }],
      ["GET", "/api/account/sessions"],
      ["DELETE", "/api/account/sessions/sess_1"],
      ["POST", "/api/account/sessions/revoke-others", { ownerToken: fakeOwnerToken }],
      ["DELETE", "/api/account", { confirm: "DELETE", ownerToken: fakeOwnerToken }],
    ];

    for (const [method, path, payload] of protectedRoutes) {
      const urlWithQuery = `${BASE}${path}?ownerToken=${encodeURIComponent(fakeOwnerToken)}`;
      const res = await worker.fetch(
        new Request(urlWithQuery, {
          method,
          headers: legacyHeaders(payload !== undefined),
          ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        }),
        env,
      );
      expect(res.status, `Legacy ownerToken on ${method} ${path} MUST be rejected with 401`).toBe(401);
    }

    // Media object download with legacy ownerToken only (no session, no valid X-Media-Token) returns 404
    const mediaLegacyRes = await worker.fetch(
      new Request(
        `${BASE}/api/media/object/${encodeURIComponent(up.objectKey)}?ownerToken=${encodeURIComponent(fakeOwnerToken)}`,
        { method: "GET", headers: legacyHeaders(false) },
      ),
      env,
    );
    expect(mediaLegacyRes.status).toBe(404);

    // Removed legacy passcode / single-link / owner-token routes MUST return 404
    const removedLegacyRoutes: Array<[string, string]> = [
      ["POST", "/api/share/unlock"],
      ["POST", `/api/museums/${museumId}/share`],
      ["POST", `/api/museums/${museumId}/share/rotate`],
      ["POST", `/api/museums/${museumId}/share/revoke`],
      ["PUT", `/api/museums/${museumId}/share/passcode`],
    ];
    for (const [method, path] of removedLegacyRoutes) {
      const res = await worker.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: legacyHeaders(true),
          body: JSON.stringify({ ownerToken: fakeOwnerToken, passcode: "1234" }),
        }),
        env,
      );
      expect(res.status, `Removed legacy route ${method} ${path} must return 404`).toBe(404);
    }
  });

  it("never stores Google or GitHub OAuth access, refresh, or id tokens in D1 after sign-in or linking", async () => {
    const { env, raw } = createTestEnv();
    installMockOAuthFetch({
      google: { sub: "g_notoken_1", email: "notoken@example.com", name: "No Token User" },
      github: { id: 88221, email: "notoken-gh@example.com", name: "No Token GH", login: "notokengh" },
    });

    // 1. Google sign-in (creates account row)
    const initG = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-in/social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({ provider: "google", callbackURL: "/museums", errorCallbackURL: "/sign-in" }),
      }),
      env,
    );
    expect(initG.status).toBe(200);
    const gState = new URL(((await initG.json()) as { url: string }).url).searchParams.get("state")!;
    const gInitCookies = mergeCookies("", extractSetCookies(initG));

    const cbG = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/google?code=mock_code&state=${encodeURIComponent(gState)}`, {
        method: "GET",
        headers: { Cookie: gInitCookies },
      }),
      env,
    );
    expect(cbG.status).toBe(302);
    const userCookie = mergeCookies("", extractSetCookies(cbG));

    // 2. Get CSRF token & explicitly link GitHub while signed in
    const sess = (await (
      await worker.fetch(new Request(`${BASE}/api/session`, { headers: { Cookie: userCookie } }), env)
    ).json()) as { authenticated: boolean; csrfToken: string };
    expect(sess.authenticated).toBe(true);

    const linkGh = await worker.fetch(
      new Request(`${BASE}/api/auth/link-social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          Cookie: userCookie,
          "X-CSRF-Token": sess.csrfToken,
        },
        body: JSON.stringify({ provider: "github", callbackURL: "/settings", errorCallbackURL: "/settings" }),
      }),
      env,
    );
    expect(linkGh.status).toBe(200);
    const ghState = new URL(((await linkGh.json()) as { url: string }).url).searchParams.get("state")!;
    const linkCookies = mergeCookies(userCookie, extractSetCookies(linkGh));

    const cbGh = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/github?code=gh_code&state=${encodeURIComponent(ghState)}`, {
        method: "GET",
        headers: { Cookie: linkCookies },
      }),
      env,
    );
    expect(cbGh.status).toBe(302);

    // 3. Repeat Google sign-in (exercises account.update.before hook)
    const initG2 = await worker.fetch(
      new Request(`${BASE}/api/auth/sign-in/social`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: BASE,
          "X-Requested-With": "our-museum",
        },
        body: JSON.stringify({ provider: "google", callbackURL: "/museums", errorCallbackURL: "/sign-in" }),
      }),
      env,
    );
    const gState2 = new URL(((await initG2.json()) as { url: string }).url).searchParams.get("state")!;
    const gInitCookies2 = mergeCookies("", extractSetCookies(initG2));
    const cbG2 = await worker.fetch(
      new Request(`${BASE}/api/auth/callback/google?code=mock_code2&state=${encodeURIComponent(gState2)}`, {
        method: "GET",
        headers: { Cookie: gInitCookies2 },
      }),
      env,
    );
    expect(cbG2.status).toBe(302);

    // 4. Inspect D1 account rows directly: every OAuth token column MUST be NULL
    const rows = raw
      .prepare(
        `SELECT providerId, accountId, accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt
         FROM account
         ORDER BY providerId ASC`,
      )
      .all() as Array<{
      providerId: string;
      accountId: string;
      accessToken: string | null;
      refreshToken: string | null;
      idToken: string | null;
      accessTokenExpiresAt: string | null;
      refreshTokenExpiresAt: string | null;
    }>;
    expect(rows.map((r) => r.providerId)).toEqual(["github", "google"]);
    for (const r of rows) {
      expect(r.accessToken, `${r.providerId} accessToken must not be stored`).toBeNull();
      expect(r.refreshToken, `${r.providerId} refreshToken must not be stored`).toBeNull();
      expect(r.idToken, `${r.providerId} idToken must not be stored`).toBeNull();
      expect(r.accessTokenExpiresAt).toBeNull();
      expect(r.refreshTokenExpiresAt).toBeNull();
    }
  });

  it("6-hour scheduled cron deletes expired session, verification, and rate_limits rows in bounded batches while preserving unexpired rows", async () => {
    const { env, raw } = createTestEnv();
    const nowMs = Date.now();
    const pastIso1 = new Date(nowMs - 3_600_000).toISOString();
    const pastIso2 = new Date(nowMs - 1_800_000).toISOString();
    const pastIso3 = new Date(nowMs - 60_000).toISOString();
    const futureIso = new Date(nowMs + 86_400_000).toISOString();
    const createdIso = new Date(nowMs - 7_200_000).toISOString();

    // Seed user + 3 expired sessions + 1 active unexpired session
    raw
      .prepare(
        `INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
         VALUES ('usr_cron', 'Cron User', 'cron@example.com', 1, ?, ?)`,
      )
      .run(createdIso, createdIso);

    const insSess = raw.prepare(
      `INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, ipAddress, userAgent, userId)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'usr_cron')`,
    );
    insSess.run("sess_exp_1", pastIso1, "tok_exp_1", createdIso, createdIso, "198.51.100.1", "UA1");
    insSess.run("sess_exp_2", pastIso2, "tok_exp_2", createdIso, createdIso, "198.51.100.2", "UA2");
    insSess.run("sess_exp_3", pastIso3, "tok_exp_3", createdIso, createdIso, "198.51.100.3", "UA3");
    insSess.run("sess_live_1", futureIso, "tok_live_1", createdIso, createdIso, "198.51.100.4", "UA4");

    // Seed 3 expired verification rows + 1 unexpired verification row
    const insVer = raw.prepare(
      `INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insVer.run("ver_exp_1", "state_1", "v1", pastIso1, createdIso, createdIso);
    insVer.run("ver_exp_2", "state_2", "v2", pastIso2, createdIso, createdIso);
    insVer.run("ver_exp_3", "state_3", "v3", pastIso3, createdIso, createdIso);
    insVer.run("ver_live_1", "state_live", "v4", futureIso, createdIso, createdIso);

    // Seed 3 expired rate_limits rows + 1 unexpired rate_limits row
    const insRl = raw.prepare(
      `INSERT INTO rate_limits (bucket_key, count, reset_at_ms) VALUES (?, ?, ?)`,
    );
    insRl.run("auth_signin:198.51.100.1", 5, nowMs - 60_000);
    insRl.run("auth_signin:198.51.100.2", 3, nowMs - 30_000);
    insRl.run("guestbook_guest:lnk1:198.51.100.3", 2, nowMs - 1_000);
    insRl.run("auth_signin:198.51.100.99", 4, nowMs + 600_000);

    // 1. Verify bounded batching caps deletions per invocation (batchSize=2, maxBatches=1 -> deletes exactly 2 per table)
    const repo = new D1MuseumRepository(env.MUSEUM_DB);
    const bounded = await repo.pruneExpiredSecurityRecords(nowMs, 2, 1);
    expect(bounded).toEqual({
      deletedSessions: 2,
      deletedVerifications: 2,
      deletedRateLimits: 2,
    });

    // 1 expired + 1 live should remain in each table right after bounded batch of 2
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM session`).get() as { c: number }).c).toBe(2);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM verification`).get() as { c: number }).c).toBe(2);
    expect((raw.prepare(`SELECT COUNT(*) AS c FROM rate_limits`).get() as { c: number }).c).toBe(2);

    // 2. Run actual Cloudflare Worker `scheduled()` cron handler -> sweeps remaining expired rows
    await worker.scheduled({} as ScheduledEvent, env);

    const remainingSessions = raw
      .prepare(`SELECT id FROM session ORDER BY id`)
      .all() as Array<{ id: string }>;
    const remainingVerifications = raw
      .prepare(`SELECT id FROM verification ORDER BY id`)
      .all() as Array<{ id: string }>;
    const remainingRateLimits = raw
      .prepare(`SELECT bucket_key, count FROM rate_limits ORDER BY bucket_key`)
      .all() as Array<{ bucket_key: string; count: number }>;

    expect(remainingSessions).toEqual([{ id: "sess_live_1" }]);
    expect(remainingVerifications).toEqual([{ id: "ver_live_1" }]);
    expect(remainingRateLimits).toEqual([{ bucket_key: "auth_signin:198.51.100.99", count: 4 }]);
  });

  it("direct D1 session lookup strictly rejects forged, altered, downgraded, expired, and revoked cookies while honoring sliding daily refresh", async () => {
    const { env, raw } = createTestEnv();
    const seeded = await seedBetterAuthSession(raw, SECRET, {
      userId: "usr_sig_check",
      name: "Sig Tester",
      email: "sig@example.com",
    });

    // Baseline: genuine cookie succeeds
    const validRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(validRes.status).toBe(200);
    expect(((await validRes.json()) as { authenticated: boolean }).authenticated).toBe(true);

    // 1. Forged cookie signed with wrong secret MUST be rejected
    const forged = await seedBetterAuthSession(raw, "completely-wrong-secret-0123456789abcdef", {
      userId: "usr_sig_check",
      name: "Sig Tester",
      email: "sig@example.com",
    });
    // Use genuine token in D1 but wrong secret signature
    const forgedSigOnly = forged.cookieHeader;
    const forgedRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: forgedSigOnly } }),
      env,
    );
    expect(forgedRes.status).toBe(200);
    const forgedBody = (await forgedRes.json()) as { authenticated: boolean; sessionExpired: boolean };
    expect(forgedBody.authenticated).toBe(false);
    expect(forgedBody.sessionExpired).toBe(true);

    // 2. Altered cookie (1 char flipped in token payload, 1 char flipped in signature, truncated, malformed)
    const rawVal = decodeURIComponent(seeded.cookieHeader.split("=")[1]!);
    const dot = rawVal.lastIndexOf(".");
    const origTok = rawVal.slice(0, dot);
    const origSig = rawVal.slice(dot + 1);
    const flippedTok = (origTok[0] === "A" ? "B" : "A") + origTok.slice(1);
    const flippedSig = (origSig[0] === "A" ? "B" : "A") + origSig.slice(1);

    const badCookies = [
      `__Secure-better-auth.session_token=${encodeURIComponent(`${flippedTok}.${origSig}`)}`,
      `__Secure-better-auth.session_token=${encodeURIComponent(`${origTok}.${flippedSig}`)}`,
      `__Secure-better-auth.session_token=${encodeURIComponent(`${origTok}.${origSig.slice(0, 20)}`)}`,
      `__Secure-better-auth.session_token=${encodeURIComponent(origTok)}`,
      `__Secure-better-auth.session_token=%E0%A4%A`,
      // Non-__Secure- cookie presented over HTTPS MUST be rejected
      `better-auth.session_token=${seeded.cookieHeader.split("=")[1]!}`,
    ];

    for (const badCookie of badCookies) {
      const sRes = await worker.fetch(
        new Request(`${BASE}/api/session`, { headers: { Cookie: badCookie } }),
        env,
      );
      const sBody = (await sRes.json()) as { authenticated: boolean; sessionExpired: boolean };
      expect(sBody.authenticated, `Must reject bad cookie: ${badCookie}`).toBe(false);
      expect(sBody.sessionExpired, `Must flag expired on bad cookie: ${badCookie}`).toBe(true);

      const mRes = await worker.fetch(
        new Request(`${BASE}/api/museums`, { headers: { Cookie: badCookie } }),
        env,
      );
      expect(mRes.status, `Protected route must 401 on bad cookie: ${badCookie}`).toBe(401);
    }

    // 3. Sliding daily refresh: backdate session.updatedAt by 25 hours -> extends expiresAt and returns Set-Cookie
    const staleUpdated = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    raw
      .prepare(`UPDATE session SET updatedAt = ? WHERE id = ?`)
      .run(staleUpdated, seeded.sessionId);

    const refreshRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(refreshRes.status).toBe(200);
    expect(((await refreshRes.json()) as { authenticated: boolean }).authenticated).toBe(true);
    const refreshedCookies = extractSetCookies(refreshRes);
    const refreshedCookie = refreshedCookies.find((c) => c.includes("__Secure-better-auth.session_token=")) ?? "";
    expect(refreshedCookie).toContain("HttpOnly");
    expect(refreshedCookie).toContain("Secure");
    expect(refreshedCookie).toMatch(/SameSite=Lax/i);

    // 4. Expired session row in D1 -> immediately rejected (zero cache delay)
    raw
      .prepare(`UPDATE session SET expiresAt = ? WHERE id = ?`)
      .run(new Date(Date.now() - 1000).toISOString(), seeded.sessionId);
    const expRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(((await expRes.json()) as { authenticated: boolean; sessionExpired: boolean })).toMatchObject({
      authenticated: false,
      sessionExpired: true,
    });

    // 5. Restore expiry, then revoke (DELETE row) -> immediately rejected on the very next request
    raw
      .prepare(`UPDATE session SET expiresAt = ? WHERE id = ?`)
      .run(new Date(Date.now() + 86_400_000).toISOString(), seeded.sessionId);
    const okAgain = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(((await okAgain.json()) as { authenticated: boolean }).authenticated).toBe(true);

    raw.prepare(`DELETE FROM session WHERE id = ?`).run(seeded.sessionId);
    const revokedRes = await worker.fetch(
      new Request(`${BASE}/api/session`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(((await revokedRes.json()) as { authenticated: boolean; sessionExpired: boolean })).toMatchObject({
      authenticated: false,
      sessionExpired: true,
    });
    const revokedMuseums = await worker.fetch(
      new Request(`${BASE}/api/museums`, { headers: { Cookie: seeded.cookieHeader } }),
      env,
    );
    expect(revokedMuseums.status).toBe(401);
  });
});
