import { betterAuth } from "better-auth";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";
import type { AuthSessionContext } from "../../api/src/core/ports.js";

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
export function createBetterAuth(env: BetterAuthEnv, baseUrl: string) {
  const db = new Kysely<Record<string, Record<string, unknown>>>({
    dialect: new D1Dialect({ database: env.MUSEUM_DB }),
  });
  const secure = isHttpsUrl(baseUrl);
  const secret =
    env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.trim().length >= 16
      ? env.BETTER_AUTH_SECRET.trim()
      : env.API_SIGNING_SECRET;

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

export async function resolveAuthSession(
  env: BetterAuthEnv,
  request: Request,
  baseUrl: string,
): Promise<{
  session: AuthSessionContext | null;
  sessionExpired: boolean;
  setCookieHeaders: string[];
}> {
  const hadCookie = hasSessionCookie(request);
  if (!hadCookie) {
    return { session: null, sessionExpired: false, setCookieHeaders: [] };
  }

  try {
    const auth = createBetterAuth(env, baseUrl);
    const result = await auth.api.getSession({
      headers: request.headers,
      returnHeaders: true,
    });

    const setCookieHeaders: string[] = [];
    const headersObj = result?.headers;
    if (headersObj) {
      const getSetCookie = (headersObj as Headers & { getSetCookie?: () => string[] }).getSetCookie;
      if (typeof getSetCookie === "function") {
        setCookieHeaders.push(...getSetCookie.call(headersObj));
      } else {
        const single = headersObj.get("set-cookie");
        if (single) setCookieHeaders.push(single);
      }
    }

    const data = result?.response;
    if (!data || !data.session || !data.user) {
      return { session: null, sessionExpired: true, setCookieHeaders };
    }

    const createdAtMs =
      data.session.createdAt instanceof Date
        ? data.session.createdAt.getTime()
        : Date.parse(String(data.session.createdAt));
    const expiresAtMs =
      data.session.expiresAt instanceof Date
        ? data.session.expiresAt.getTime()
        : Date.parse(String(data.session.expiresAt));

    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      return { session: null, sessionExpired: true, setCookieHeaders };
    }

    const userCreatedAt =
      data.user.createdAt instanceof Date
        ? data.user.createdAt.toISOString()
        : String(data.user.createdAt);
    const userUpdatedAt =
      data.user.updatedAt instanceof Date
        ? data.user.updatedAt.toISOString()
        : String(data.user.updatedAt);

    return {
      session: {
        sessionId: String(data.session.id),
        userId: String(data.user.id),
        createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
        expiresAtMs,
        user: {
          id: String(data.user.id),
          name: String(data.user.name || "User"),
          email: String(data.user.email || ""),
          image: typeof data.user.image === "string" && data.user.image.trim() ? data.user.image.trim() : null,
          emailVerified: Boolean(data.user.emailVerified),
          createdAt: userCreatedAt,
          updatedAt: userUpdatedAt,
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
