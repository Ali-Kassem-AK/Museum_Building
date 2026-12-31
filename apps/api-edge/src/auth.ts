import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import type { AuthSessionContext } from "../../api/src/core/ports.js";

const d1RequestStorage = new AsyncLocalStorage<D1Database>();

/**
 * Request-scoped D1Database proxy bound via AsyncLocalStorage.
 * Allows caching the compiled Better Auth + Kysely instance per Cloudflare Worker isolate
 * while ensuring every D1 I/O call executes strictly on the active request's `env.MUSEUM_DB`
 * (preventing cross-request I/O errors in workerd and cross-test leakage in Vitest).
 */
const requestScopedD1Proxy = {
  prepare(query: string) {
    const activeDb = d1RequestStorage.getStore();
    if (!activeDb) throw new Error("Missing active request-scoped D1 database binding.");
    return activeDb.prepare(query);
  },
  batch<T = unknown>(statements: D1PreparedStatement[]) {
    const activeDb = d1RequestStorage.getStore();
    if (!activeDb) throw new Error("Missing active request-scoped D1 database binding.");
    return activeDb.batch<T>(statements);
  },
  exec(query: string) {
    const activeDb = d1RequestStorage.getStore();
    if (!activeDb) throw new Error("Missing active request-scoped D1 database binding.");
    return activeDb.exec(query);
  },
  dump() {
    const activeDb = d1RequestStorage.getStore();
    if (!activeDb) throw new Error("Missing active request-scoped D1 database binding.");
    return activeDb.dump();
  },
} as unknown as D1Database;

type BetterAuthInstance = ReturnType<typeof buildBetterAuthInstance>;
const isolateAuthCache = new Map<string, BetterAuthInstance>();
const MAX_ISOLATE_AUTH_CACHE_ENTRIES = 8;

const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
const MAX_HMAC_KEY_CACHE_ENTRIES = 8;

function getSessionHmacKey(secret: string): Promise<CryptoKey> {
  const existing = hmacKeyCache.get(secret);
  if (existing) return existing;
  if (hmacKeyCache.size >= MAX_HMAC_KEY_CACHE_ENTRIES) {
    const oldest = hmacKeyCache.keys().next().value;
    if (oldest !== undefined) hmacKeyCache.delete(oldest);
  }
  const keyPromise = crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  hmacKeyCache.set(secret, keyPromise);
  return keyPromise;
}

function parseCookieHeader(rawHeader: string): Map<string, string> {
  const cookies = new Map<string, string>();
  let idx = 0;
  while (idx < rawHeader.length) {
    const eqIdx = rawHeader.indexOf("=", idx);
    if (eqIdx === -1) break;
    let endIdx = rawHeader.indexOf(";", idx);
    if (endIdx === -1) endIdx = rawHeader.length;
    else if (endIdx < eqIdx) {
      idx = rawHeader.lastIndexOf(";", eqIdx - 1) + 1;
      continue;
    }
    const name = rawHeader.slice(idx, eqIdx).trim();
    if (name && !cookies.has(name)) {
      let val = rawHeader.slice(eqIdx + 1, endIdx).trim();
      if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
        val = val.slice(1, -1);
      }
      try {
        cookies.set(name, decodeURIComponent(val));
      } catch {
        // Malformed percent-encoding: reject by storing empty string
        cookies.set(name, "");
      }
    }
    idx = endIdx + 1;
  }
  return cookies;
}

async function verifyBetterAuthSignedToken(
  rawCookieValue: string,
  secret: string,
): Promise<string | null> {
  const dotIdx = rawCookieValue.lastIndexOf(".");
  if (dotIdx < 1) return null;
  const token = rawCookieValue.slice(0, dotIdx);
  const b64Sig = rawCookieValue.slice(dotIdx + 1);
  // Better Auth (better-call) signs with 32-byte HMAC-SHA256 encoded as 44-char standard base64 ending in '='
  if (b64Sig.length !== 44 || !b64Sig.endsWith("=") || !/^[A-Za-z0-9+/]{43}=$/.test(b64Sig)) {
    return null;
  }
  let sigBytes: Uint8Array;
  try {
    const bin = atob(b64Sig);
    if (bin.length !== 32) return null;
    sigBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      sigBytes[i] = bin.charCodeAt(i);
    }
  } catch {
    return null;
  }
  const key = await getSessionHmacKey(secret);
  const ok = await crypto.subtle.verify(
    { name: "HMAC", hash: "SHA-256" },
    key,
    sigBytes,
    new TextEncoder().encode(token),
  );
  return ok ? token : null;
}

async function signBetterAuthCookieHeader(
  cookieName: string,
  token: string,
  secret: string,
  secure: boolean,
  maxAgeSec: number,
): Promise<string> {
  const key = await getSessionHmacKey(secret);
  const sigBuf = await crypto.subtle.sign(
    { name: "HMAC", hash: "SHA-256" },
    key,
    new TextEncoder().encode(token),
  );
  const bytes = new Uint8Array(sigBuf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  const sigB64 = btoa(bin);
  const encoded = encodeURIComponent(`${token}.${sigB64}`);
  const secureAttr = secure ? "; Secure" : "";
  return `${cookieName}=${encoded}; Max-Age=${Math.floor(maxAgeSec)}; Path=/; HttpOnly${secureAttr}; SameSite=Lax`;
}

export interface BetterAuthEnv {
  MUSEUM_DB: D1Database;
  API_SIGNING_SECRET: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  CORS_ORIGINS?: string;
}

export const SESSION_LIFETIME_SEC = 60 * 60 * 24 * 7; // 7 days
export const SESSION_REFRESH_AGE_SEC = 60 * 60 * 24; // refreshed daily
export const ACCOUNT_DELETE_FRESH_AGE_SEC = 60 * 10; // 10 minutes
export const ACCOUNT_DELETE_FRESH_AGE_MS = ACCOUNT_DELETE_FRESH_AGE_SEC * 1000;

/**
 * Validates that a post-sign-in return address is strictly a same-site relative path.
 * Rejects protocol-relative URLs (`//evil.com`), backslashes, absolute URLs, and control chars.
 */
export function validateRelativeReturnPath(
  raw: unknown,
  fallback = "/museums",
): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return fallback;
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (trimmed.includes("\\") || /[\r\n\0\t]/.test(trimmed)) return fallback;
  try {
    const parsed = new URL(trimmed, "https://our-museum.invalid");
    if (parsed.origin !== "https://our-museum.invalid") return fallback;
    // Prevent redirect loops back into auth API endpoints
    if (parsed.pathname.startsWith("/api/")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function isHttpsUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith("https://");
}

export function resolveAuthBaseUrl(env: BetterAuthEnv, requestUrl: URL): string {
  const configured = env.BETTER_AUTH_URL?.trim();
  const isLocalReq =
    requestUrl.hostname === "localhost" || requestUrl.hostname === "127.0.0.1";
  if (isLocalReq) {
    return `${requestUrl.protocol}//${requestUrl.host}`;
  }
  if (configured && (configured.startsWith("https://") || configured.startsWith("http://"))) {
    return configured.replace(/\/+$/, "");
  }
  return `${requestUrl.protocol}//${requestUrl.host}`;
}

export function parseTrustedOrigins(env: BetterAuthEnv, baseUrl: string): string[] {
  const origins = new Set<string>([baseUrl]);
  if (env.CORS_ORIGINS) {
    for (const part of env.CORS_ORIGINS.split(",")) {
      const trimmed = part.trim();
      if (trimmed && trimmed !== "*" && (trimmed.startsWith("https://") || trimmed.startsWith("http://"))) {
        origins.add(trimmed.replace(/\/+$/, ""));
      }
    }
  }
  return Array.from(origins);
}

/**
 * Instantiates Better Auth per request against Cloudflare D1 (SQLite via Kysely D1Dialect).
 * Security guarantees:
 * - Google & GitHub OAuth only (no passwords, no email sending).
 * - Basic profile & email scopes only (`openid email profile`, `read:user user:email`).
 * - `disableImplicitLinking: true` + `trustedProviders: []` explicitly prevents automatic
 *   linking by matching email; linking happens only via `linkSocial` while signed in.
 * - `allowUnlinkingAll: false` prevents unlinking the last sign-in method.
 * - Session cookie: `HttpOnly`, `Secure` (on HTTPS), `SameSite=Lax`, 7-day lifetime refreshed daily.
 * - `cookieCache.enabled = false` ensures server-side session revocation takes effect immediately.
 */
function resolveAuthSecret(env: BetterAuthEnv): string {
  return env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.trim().length >= 16
    ? env.BETTER_AUTH_SECRET.trim()
    : env.API_SIGNING_SECRET;
}

function buildBetterAuthCacheKey(env: BetterAuthEnv, baseUrl: string): string {
  return [
    baseUrl,
    env.CORS_ORIGINS ?? "",
    resolveAuthSecret(env),
    env.GOOGLE_CLIENT_ID?.trim() ?? "",
    env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    env.GITHUB_CLIENT_ID?.trim() ?? "",
    env.GITHUB_CLIENT_SECRET?.trim() ?? "",
  ].join("\0");
}

function buildBetterAuthInstance(env: BetterAuthEnv, baseUrl: string) {
  const db = new Kysely<Record<string, Record<string, unknown>>>({
    dialect: new D1Dialect({ database: requestScopedD1Proxy }),
  });
  const secure = isHttpsUrl(baseUrl);
  const secret = resolveAuthSecret(env);

  const googleConfigured = Boolean(
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim(),
  );
  const githubConfigured = Boolean(
    env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim(),
  );

  const socialProviders: {
    google?: {
      clientId: string;
      clientSecret: string;
      scope: string[];
      disableDefaultScope: boolean;
      prompt?: "select_account" | "consent" | "login" | "none" | "select_account consent";
    };
    github?: {
      clientId: string;
      clientSecret: string;
      scope: string[];
      disableDefaultScope: boolean;
    };
  } = {};

  if (googleConfigured) {
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID!.trim(),
      clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
      scope: ["openid", "email", "profile"],
      disableDefaultScope: true,
    };
  }
  if (githubConfigured) {
    socialProviders.github = {
      clientId: env.GITHUB_CLIENT_ID!.trim(),
      clientSecret: env.GITHUB_CLIENT_SECRET!.trim(),
      scope: ["read:user", "user:email"],
      disableDefaultScope: true,
    };
  }

  return betterAuth({
    database: {
      db,
      type: "sqlite",
    },
    secret,
    baseURL: baseUrl,
    basePath: "/api/auth",
    trustedOrigins: parseTrustedOrigins(env, baseUrl),
    emailAndPassword: {
      enabled: false,
    },
    socialProviders,
    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        allowUnlinkingAll: false,
        trustedProviders: [],
        allowDifferentEmails: true,
      },
    },
    databaseHooks: {
      account: {
        create: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
            },
          }),
        },
        update: {
          before: async (account) => ({
            data: {
              ...account,
              accessToken: null,
              refreshToken: null,
              idToken: null,
              accessTokenExpiresAt: null,
              refreshTokenExpiresAt: null,
            },
          }),
        },
      },
    },
    session: {
      expiresIn: SESSION_LIFETIME_SEC,
      updateAge: SESSION_REFRESH_AGE_SEC,
      freshAge: ACCOUNT_DELETE_FRESH_AGE_SEC,
      cookieCache: {
        enabled: false,
      },
    },
    onAPIError: {
      errorURL: `${baseUrl}/sign-in`,
    },
    advanced: {
      useSecureCookies: secure,
      defaultCookieAttributes: {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
      },
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
  });
}

/**
 * Returns the per-isolate cached Better Auth instance for the given config,
 * compiling schemas/validators/routes once per isolate instead of per request.
 */
export function getCachedBetterAuth(env: BetterAuthEnv, baseUrl: string): BetterAuthInstance {
  const key = buildBetterAuthCacheKey(env, baseUrl);
  const cached = isolateAuthCache.get(key);
  if (cached) return cached;
  if (isolateAuthCache.size >= MAX_ISOLATE_AUTH_CACHE_ENTRIES) {
    const oldest = isolateAuthCache.keys().next().value;
    if (oldest !== undefined) isolateAuthCache.delete(oldest);
  }
  const instance = buildBetterAuthInstance(env, baseUrl);
  isolateAuthCache.set(key, instance);
  return instance;
}

/**
 * Executes a Better Auth operation using the isolate-cached instance while binding
 * every D1 query strictly to the active request's `env.MUSEUM_DB`.
 */
export async function runWithBetterAuth<T>(
  env: BetterAuthEnv,
  baseUrl: string,
  fn: (auth: BetterAuthInstance) => Promise<T>,
): Promise<T> {
  const auth = getCachedBetterAuth(env, baseUrl);
  return d1RequestStorage.run(env.MUSEUM_DB, () => fn(auth));
}

export function hasSessionCookie(request: Request): boolean {
  const raw = request.headers.get("Cookie");
  if (!raw) return false;
  return /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(raw);
}

export function buildClearSessionCookies(isHttps: boolean): string[] {
  const base = "Max-Age=0; Path=/; HttpOnly; SameSite=Lax";
  if (isHttps) {
    return [
      `__Secure-better-auth.session_token=; ${base}; Secure`,
      `better-auth.session_token=; ${base}; Secure`,
    ];
  }
  return [`better-auth.session_token=; ${base}`];
}

interface DirectSessionJoinRow {
  sessionId: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  userId: string;
  userName: string;
  userEmail: string;
  userImage: string | null;
  emailVerified: number | boolean;
  userCreatedAt: string;
  userUpdatedAt: string;
}

/**
 * Direct, read-only D1 session lookup with constant-time WebCrypto HMAC-SHA256 cookie
 * verification and immediate D1 expiry & revocation enforcement (zero cookie cache).
 * Avoids instantiating Better Auth / Kysely on cold isolates for read-only session checks
 * while keeping all sign-in, OAuth, linking, unlinking, and sign-out inside Better Auth.
 */
export async function resolveAuthSession(
  env: BetterAuthEnv,
  request: Request,
  baseUrl: string,
): Promise<{
  session: AuthSessionContext | null;
  sessionExpired: boolean;
  setCookieHeaders: string[];
}> {
  const rawCookieHeader = request.headers.get("Cookie");
  if (!rawCookieHeader) {
    return { session: null, sessionExpired: false, setCookieHeaders: [] };
  }

  const secure = isHttpsUrl(baseUrl);
  const expectedCookieName = secure
    ? "__Secure-better-auth.session_token"
    : "better-auth.session_token";
  const parsedCookies = parseCookieHeader(rawCookieHeader);
  const rawCookieValue = parsedCookies.get(expectedCookieName);

  if (rawCookieValue === undefined) {
    // Reject non-__Secure- cookie presented on HTTPS (mark expired if a session-like cookie was sent)
    const hadAnySessionCookie = hasSessionCookie(request);
    return { session: null, sessionExpired: hadAnySessionCookie, setCookieHeaders: [] };
  }

  try {
    const secret = resolveAuthSecret(env);
    const verifiedToken = await verifyBetterAuthSignedToken(rawCookieValue, secret);
    if (!verifiedToken) {
      return { session: null, sessionExpired: true, setCookieHeaders: [] };
    }

    const row = await env.MUSEUM_DB.prepare(
      `SELECT
         s.id AS sessionId,
         s.expiresAt AS expiresAt,
         s.createdAt AS createdAt,
         s.updatedAt AS updatedAt,
         s.userId AS userId,
         u.name AS userName,
         u.email AS userEmail,
         u.image AS userImage,
         u.emailVerified AS emailVerified,
         u.createdAt AS userCreatedAt,
         u.updatedAt AS userUpdatedAt
       FROM session s
       INNER JOIN user u ON u.id = s.userId
       WHERE s.token = ?1
       LIMIT 1`,
    )
      .bind(verifiedToken)
      .first<DirectSessionJoinRow>();

    if (!row) {
      return { session: null, sessionExpired: true, setCookieHeaders: [] };
    }

    const nowMs = Date.now();
    const createdAtMs = Date.parse(String(row.createdAt));
    const updatedAtMs = Date.parse(String(row.updatedAt));
    let expiresAtMs = Date.parse(String(row.expiresAt));

    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
      return { session: null, sessionExpired: true, setCookieHeaders: [] };
    }

    // Sliding daily refresh matching Better Auth `updateAge: SESSION_REFRESH_AGE_SEC` (24 h)
    const setCookieHeaders: string[] = [];
    const lastUpdated = Number.isFinite(updatedAtMs) ? updatedAtMs : createdAtMs;
    if (Number.isFinite(lastUpdated) && nowMs - lastUpdated >= SESSION_REFRESH_AGE_SEC * 1000) {
      const nextExpiresMs = nowMs + SESSION_LIFETIME_SEC * 1000;
      const nextExpiresIso = new Date(nextExpiresMs).toISOString();
      const nowIso = new Date(nowMs).toISOString();
      const updated = await env.MUSEUM_DB.prepare(
        `UPDATE session SET expiresAt = ?2, updatedAt = ?3 WHERE id = ?1 AND token = ?4`,
      )
        .bind(row.sessionId, nextExpiresIso, nowIso, verifiedToken)
        .run();
      if ((updated.meta?.changes ?? 0) > 0) {
        expiresAtMs = nextExpiresMs;
        setCookieHeaders.push(
          await signBetterAuthCookieHeader(
            expectedCookieName,
            verifiedToken,
            secret,
            secure,
            SESSION_LIFETIME_SEC,
          ),
        );
      }
    }

    return {
      session: {
        sessionId: String(row.sessionId),
        userId: String(row.userId),
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : nowMs,
        expiresAtMs,
        user: {
          id: String(row.userId),
          name: String(row.userName || "User"),
          email: String(row.userEmail || ""),
          image:
            typeof row.userImage === "string" && row.userImage.trim()
              ? row.userImage.trim()
              : null,
          emailVerified: Boolean(row.emailVerified),
          createdAt: String(row.userCreatedAt),
          updatedAt: String(row.userUpdatedAt),
        },
      },
      sessionExpired: false,
      setCookieHeaders,
    };
  } catch {
    return { session: null, sessionExpired: true, setCookieHeaders: [] };
  }
}

export function parseUserAgentSummary(userAgent: string | null | undefined): {
  browser: string;
  os: string;
} {
  const ua = (userAgent ?? "").trim();
  if (!ua) return { browser: "Unknown browser", os: "Unknown OS" };

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = "Firefox";
  else if (/CriOS\/|Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\/|CriOS\/|Android/i.test(ua)) browser = "Safari";

  let os = "Unknown OS";
  if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  return { browser, os };
}
