import {
  SHARE_MEDIA_COOKIE_NAME,
  SchemaVersionSchema,
  parseOptionalByteEnv,
  signInternalRealtimeAuthHeader,
  type GuestbookEntry,
  type InternalRealtimeAction,
  type MuseumRealtimeGrantType,
  type StorageBackendKind,
  type StorageBudgetPolicyInput,
} from "@our-museum/shared";
import {
  AiRecommendationMetrics,
  GroqRecommendationProvider,
  isAiDisabledFlag,
  resolveGroqModel,
  type AiRecommendationProviderPort,
} from "../../api/src/core/aiRecommendations.js";
import { signCsrfToken, verifyCsrfToken } from "../../api/src/core/crypto.js";
import { LiveKitCloudService } from "../../api/src/core/livekit.js";
import type { AuthSessionContext, PrivateObjectStore } from "../../api/src/core/ports.js";
import {
  ACCOUNT_DELETE_FRESH_MS,
  MuseumApiService,
  type RealtimeMusicUpdatePayload,
  type RealtimeRoomAdminPort,
} from "../../api/src/core/service.js";
import {
  buildClearSessionCookies,
  isHttpsUrl,
  resolveAuthBaseUrl,
  resolveAuthSession,
  runWithBetterAuth,
  validateRelativeReturnPath,
} from "./auth.js";
import { CompositeMigrationObjectStore } from "./compositeStore.js";
import { D1MuseumRepository, KvPrivateObjectStore } from "./d1Repo.js";
import { HfBucketPrivateObjectStore } from "./hfBucketStore.js";
import { R2PrivateObjectStore } from "./r2Store.js";
import {
  MAX_AI_JSON_BYTES,
  MAX_CONTROL_JSON_BYTES,
  MAX_MUSEUM_JSON_BYTES,
  readBinaryBodyWithLimit,
} from "./limits.js";

/**
 * Our Museum Edge Worker (Cloudflare Workers Free + Static Assets + D1 + Private HF Storage Bucket).
 *
 * Security invariants:
 * - Better Auth sessions (Google & GitHub OAuth only; no passwords; `disableImplicitLinking: true`;
 *   `HttpOnly; Secure; SameSite=Lax` cookie; 7-day lifetime refreshed daily; server-verified in D1).
 * - Zero legacy `ownerToken` or passcode acceptance.
 * - CSRF protection (`Origin` + `Sec-Fetch-Site` + session-bound HMAC `X-CSRF-Token`) on all mutations.
 * - D1-backed shared rate limiting across sign-in, invitation, share-link, AI, upload, and media routes.
 * - Private HF bucket stays the only media provider; bucket credentials never reach the browser.
 * - Unauthorized access to any museum or media route returns 404 (never 403).
 */

export interface Env {
  ASSETS?: Fetcher;
  MUSEUM_DB: D1Database;
  MUSEUM_MEDIA_KV: KVNamespace;
  MUSEUM_MEDIA_R2?: R2Bucket;
  STORAGE_PROVIDER?: string;
  STORAGE_READ_FALLBACK_KV?: string;
  HF_BUCKET_NAMESPACE?: string;
  HF_BUCKET_NAME?: string;
  HF_S3_ENDPOINT?: string;
  HF_S3_ACCESS_KEY_ID?: string;
  HF_S3_SECRET_ACCESS_KEY?: string;
  __TEST_HF_S3_FETCH__?: typeof fetch;
  API_SIGNING_SECRET: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  MUSEUM_CREATION_BLOCKED?: string;
  REALTIME_TICKET_SECRET?: string;
  REALTIME_SERVICE?: Fetcher;
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  AI_DISABLED?: string;
  PROJECT_STORAGE_BUDGET_BYTES?: string;
  STORAGE_BACKEND_FREE_ALLOWANCE_BYTES?: string;
  STORAGE_ACCOUNT_OTHER_USAGE_BYTES?: string;
  HF_ACCOUNT_OTHER_USAGE_BYTES?: string;
  STORAGE_SAFETY_HEADROOM_BYTES?: string;
  __TEST_AI_PROVIDER__?: AiRecommendationProviderPort;
  CORS_ORIGINS?: string;
}

const workerAiMetrics = new AiRecommendationMetrics();

const DEFAULT_ORIGINS = [
  "https://our-museum-api.our-museum-realtime-edge.workers.dev",
  "https://aliiis-museum-web.static.hf.space",
  "https://aliiis-museum-web.hf.space",
  "http://localhost:8788",
  "http://127.0.0.1:8788",
  "http://localhost:5173",
  "http://localhost:7860",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:7860",
];

function parseAllowedOrigins(raw: string | undefined, selfOrigin: string): string[] {
  const list =
    raw && raw.trim()
      ? raw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s !== "*")
      : [...DEFAULT_ORIGINS];
  if (!list.includes(selfOrigin)) list.push(selfOrigin);
  return list;
}

function securityHeadersForApi(origin: string | null, allowed: string[]): Record<string, string> {
  const base: Record<string, string> = {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Vary": "Origin, Cookie",
  };
  if (origin && allowed.includes(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
    base["Access-Control-Allow-Credentials"] = "true";
    base["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    base["Access-Control-Allow-Headers"] =
      "Content-Type, X-CSRF-Token, X-Requested-With, X-Upload-Token, X-Media-Token, Range";
    base["Access-Control-Expose-Headers"] =
      "Retry-After, Content-Type, Content-Length, Content-Range, Accept-Ranges";
    base["Access-Control-Max-Age"] = "600";
  }
  return base;
}

function jsonResponse(
  status: number,
  body: unknown,
  baseHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>,
  setCookies: readonly string[] = [],
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...baseHeaders,
    ...(extraHeaders ?? {}),
  });
  for (const cookie of setCookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

type JsonReadResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; code: string; message: string };

async function readJsonBodyWithLimit(request: Request, maxBytes: number): Promise<JsonReadResult> {
  const raw = await readBinaryBodyWithLimit(request, maxBytes);
  if (!raw.ok) return raw;
  if (raw.bytes.byteLength === 0) return { ok: true, value: {} };
  const text = new TextDecoder().decode(raw.bytes);
  if (!text.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, code: "INVALID_JSON", message: "Malformed JSON." };
  }
}

function buildRealtimeAdmin(env: Env, ticketSecret: string): RealtimeRoomAdminPort | undefined {
  if (!env.REALTIME_SERVICE) return undefined;
  const rt = env.REALTIME_SERVICE;
  const callInternal = async (
    action: InternalRealtimeAction,
    pathSuffix:
      | "revoke-guest"
      | "revoke-grant"
      | "close"
      | "guestbook-added"
      | "guestbook-deleted"
      | "music-updated",
    museumId: string,
    payload: unknown = {},
  ): Promise<boolean> => {
    try {
      const authHeader = await signInternalRealtimeAuthHeader(ticketSecret, action, museumId);
      const res = await rt.fetch(
        `https://our-museum-realtime.internal/internal/rooms/${encodeURIComponent(museumId)}/${pathSuffix}`,
        {
          method: "POST",
          headers: {
            "X-Internal-Auth": authHeader,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        },
      );
      return res.ok;
    } catch {
      return false;
    }
  };
  return {
    evictGuest: (museumId) => callInternal("revoke_guest", "revoke-guest", museumId),
    evictGrant: (museumId: string, grantType: MuseumRealtimeGrantType, grantId: string) =>
      callInternal("revoke_grant", "revoke-grant", museumId, { grantType, grantId }),
    closeRoom: (museumId) => callInternal("close_room", "close", museumId),
    broadcastGuestbookAdded: (museumId: string, entry: GuestbookEntry, revision: number) =>
      callInternal("guestbook_added", "guestbook-added", museumId, { entry, revision }),
    broadcastGuestbookDeleted: (museumId: string, entryId: string, revision: number) =>
      callInternal("guestbook_deleted", "guestbook-deleted", museumId, { entryId, revision }),
    broadcastMusicUpdated: (museumId: string, payload: RealtimeMusicUpdatePayload) =>
      callInternal("music_updated", "music-updated", museumId, payload),
  };
}

function hasHfBucketCredentials(env: Env): boolean {
  return Boolean(
    env.HF_BUCKET_NAMESPACE?.trim() &&
      env.HF_BUCKET_NAME?.trim() &&
      env.HF_S3_ACCESS_KEY_ID?.trim() &&
      env.HF_S3_SECRET_ACCESS_KEY?.trim(),
  );
}

function resolveActiveBackend(env: Env): StorageBackendKind {
  const configured = env.STORAGE_PROVIDER?.trim().toLowerCase();
  if (configured === "hf-bucket" && hasHfBucketCredentials(env)) return "hf-bucket";
  if (configured === "r2" && env.MUSEUM_MEDIA_R2) return "r2";
  if (configured === "kv") return "kv";
  if (hasHfBucketCredentials(env)) return "hf-bucket";
  if (env.MUSEUM_MEDIA_R2) return "r2";
  return "kv";
}

function buildObjectStoreFromEnv(env: Env): {
  objects: PrivateObjectStore;
  backend: StorageBackendKind;
  readFallbackKv: boolean;
} {
  const backend = resolveActiveBackend(env);
  const kvStore = new KvPrivateObjectStore(env.MUSEUM_MEDIA_KV);
  const enableKvFallback = (env.STORAGE_READ_FALLBACK_KV ?? "false").trim().toLowerCase() === "true";

  if (backend === "hf-bucket") {
    const hfStore = new HfBucketPrivateObjectStore({
      namespace: env.HF_BUCKET_NAMESPACE!,
      bucketName: env.HF_BUCKET_NAME!,
      accessKeyId: env.HF_S3_ACCESS_KEY_ID!,
      secretAccessKey: env.HF_S3_SECRET_ACCESS_KEY!,
      ...(env.HF_S3_ENDPOINT ? { endpointOrigin: env.HF_S3_ENDPOINT } : {}),
      ...(env.__TEST_HF_S3_FETCH__ ? { fetchImpl: env.__TEST_HF_S3_FETCH__ } : {}),
    });
    return {
      objects: enableKvFallback
        ? new CompositeMigrationObjectStore({
            primary: hfStore,
            readFallback: kvStore,
            deleteFallbackOnPurge: true,
          })
        : hfStore,
      backend,
      readFallbackKv: enableKvFallback,
    };
  }

  if (backend === "r2" && env.MUSEUM_MEDIA_R2) {
    const r2Store = new R2PrivateObjectStore(env.MUSEUM_MEDIA_R2);
    return {
      objects: enableKvFallback
        ? new CompositeMigrationObjectStore({
            primary: r2Store,
            readFallback: kvStore,
            deleteFallbackOnPurge: true,
          })
        : r2Store,
      backend,
      readFallbackKv: enableKvFallback,
    };
  }

  return { objects: kvStore, backend: "kv", readFallbackKv: false };
}

function buildStoragePolicyFromEnv(env: Env): StorageBudgetPolicyInput {
  const backend = resolveActiveBackend(env);
  const rawOtherUsage =
    backend === "hf-bucket"
      ? (env.HF_ACCOUNT_OTHER_USAGE_BYTES ?? env.STORAGE_ACCOUNT_OTHER_USAGE_BYTES)
      : env.STORAGE_ACCOUNT_OTHER_USAGE_BYTES;
  return {
    backend,
    requestedTargetBytes: parseOptionalByteEnv(env.PROJECT_STORAGE_BUDGET_BYTES),
    accountFreeAllowanceBytes: parseOptionalByteEnv(env.STORAGE_BACKEND_FREE_ALLOWANCE_BYTES),
    otherAccountUsageBytes: parseOptionalByteEnv(rawOtherUsage),
    safetyHeadroomBytes: parseOptionalByteEnv(env.STORAGE_SAFETY_HEADROOM_BYTES),
  };
}

function buildService(env: Env): { service: MuseumApiService; repo: D1MuseumRepository } {
  const realtimeTicketSecret =
    env.REALTIME_TICKET_SECRET && env.REALTIME_TICKET_SECRET.length >= 16
      ? env.REALTIME_TICKET_SECRET
      : env.API_SIGNING_SECRET;
  const livekit = new LiveKitCloudService({
    url: env.LIVEKIT_URL,
    apiKey: env.LIVEKIT_API_KEY,
    apiSecret: env.LIVEKIT_API_SECRET,
  });
  const aiProvider =
    env.__TEST_AI_PROVIDER__ ??
    new GroqRecommendationProvider({
      apiKey: env.GROQ_API_KEY,
      model: env.GROQ_MODEL,
      disabled: isAiDisabledFlag(env.AI_DISABLED),
    });
  const { objects } = buildObjectStoreFromEnv(env);
  const repo = new D1MuseumRepository(env.MUSEUM_DB);
  const service = new MuseumApiService({
    repo,
    objects,
    signingSecret: env.API_SIGNING_SECRET,
    realtimeTicketSecret,
    realtimeAdmin: buildRealtimeAdmin(env, realtimeTicketSecret),
    livekit,
    aiProvider,
    aiMetrics: workerAiMetrics,
    storagePolicy: buildStoragePolicyFromEnv(env),
  });
  return { service, repo };
}

function isMutatingMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

function readCookieValue(cookieHeader: string | null, cookieName: string): string | null {
  if (!cookieHeader) return null;
  let idx = 0;
  while (idx < cookieHeader.length) {
    const eqIdx = cookieHeader.indexOf("=", idx);
    if (eqIdx === -1) break;
    let endIdx = cookieHeader.indexOf(";", idx);
    if (endIdx === -1) endIdx = cookieHeader.length;
    else if (endIdx < eqIdx) {
      idx = cookieHeader.lastIndexOf(";", eqIdx - 1) + 1;
      continue;
    }
    const name = cookieHeader.slice(idx, eqIdx).trim();
    if (name === cookieName) {
      let val = cookieHeader.slice(eqIdx + 1, endIdx).trim();
      if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
        val = val.slice(1, -1);
      }
      try {
        return decodeURIComponent(val);
      } catch {
        return null;
      }
    }
    idx = endIdx + 1;
  }
  return null;
}

/**
 * Verifies same-origin browser fetch metadata on mutating requests.
 * Rejects cross-site requests and cross-site form posts before any handler runs.
 */
function checkOriginAndFetchSite(
  request: Request,
  allowedOrigins: readonly string[],
): { ok: true } | { ok: false; message: string } {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins.includes(origin)) {
    return { ok: false, message: "Cross-site origin forbidden." };
  }
  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return { ok: false, message: "Cross-site request blocked." };
  }
  return { ok: true };
}

function isValidRelativeUrlOrUndefined(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === "") return true;
  if (typeof raw !== "string") return false;
  return validateRelativeReturnPath(raw, "__INVALID__") !== "__INVALID__";
}

function attachSecurityHeadersToResponse(res: Response, baseHeaders: Record<string, string>): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(baseHeaders)) {
    if (k.toLowerCase() === "content-security-policy" && headers.has("Content-Security-Policy")) {
      continue;
    }
    headers.set(k, v);
  }
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store");
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const baseUrl = resolveAuthBaseUrl(env, url);
    const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGINS, `${url.protocol}//${url.host}`);
    const origin = request.headers.get("Origin");
    const baseHeaders = securityHeadersForApi(origin, allowedOrigins);

    // Non-API routes (should normally be served directly by Static Assets unless run_worker_first matched)
    const isApiOrMeta = path.startsWith("/api/") || path === "/api" || path === "/health" || path === "/robots.txt";
    if (!isApiOrMeta) {
      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        const h = new Headers(assetRes.headers);
        h.set("X-Robots-Tag", "noindex, nofollow");
        h.set("Referrer-Policy", "no-referrer");
        h.set("X-Content-Type-Options", "nosniff");
        h.set("X-Frame-Options", "DENY");
        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers: h,
        });
      }
      return jsonResponse(404, { ok: false, code: "NOT_FOUND", message: "Route not found." }, baseHeaders);
    }

    if (method === "OPTIONS") {
      if (origin && !allowedOrigins.includes(origin)) {
        return new Response(null, { status: 403, headers: baseHeaders });
      }
      return new Response(null, { status: 204, headers: baseHeaders });
    }

    if (origin && !allowedOrigins.includes(origin)) {
      return jsonResponse(
        403,
        { ok: false, code: "ORIGIN_FORBIDDEN", message: "Origin not allowed." },
        baseHeaders,
      );
    }

    const clientIp =
      request.headers.get("CF-Connecting-IP") ??
      request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "unknown";

    if (method === "GET" && path === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /\n", {
        status: 200,
        headers: { ...baseHeaders, "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if ((method === "GET" || method === "HEAD") && path === "/health") {
      if (method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            ...baseHeaders,
          },
        });
      }
      const aiDisabled = isAiDisabledFlag(env.AI_DISABLED);
      const aiConfigured =
        Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length >= 12) && !aiDisabled;
      return jsonResponse(
        200,
        {
          ok: true,
          service: "museum-api-edge",
          version: "0.8.0",
          contractVersion: SchemaVersionSchema.parse("1.0.0"),
          phase: 12,
          authProviders: {
            google: Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()),
            github: Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim()),
          },
          voiceConfigured: Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET),
          aiConfigured,
          aiDisabled,
          aiModel: resolveGroqModel(env.GROQ_MODEL),
          aiMetrics: workerAiMetrics.snapshot(),
        },
        baseHeaders,
      );
    }

    if (!env.API_SIGNING_SECRET || env.API_SIGNING_SECRET.length < 16) {
      return jsonResponse(
        503,
        { ok: false, code: "SERVICE_MISCONFIGURED", message: "Service signing secret not configured." },
        baseHeaders,
      );
    }

    const { service, repo } = buildService(env);
    const csrfSecret = env.BETTER_AUTH_SECRET?.trim() || env.API_SIGNING_SECRET;

    // ── Better Auth routes: /api/auth/* ──────────────────────────────────────
    if (path.startsWith("/api/auth/")) {
      // Rate limit sign-in, OAuth callbacks, and social linking via shared D1 rate_limits
      const isSignInPath = path.startsWith("/api/auth/sign-in") || path.startsWith("/api/auth/link-social");
      const isCallbackPath = path.startsWith("/api/auth/callback/");
      if (isSignInPath || isCallbackPath) {
        const rl = await repo.consumeRateLimit(
          `auth_${isCallbackPath ? "cb" : "signin"}:${clientIp}`,
          isCallbackPath ? 40 : 25,
          10 * 60 * 1000,
          Date.now(),
        );
        if (!rl.allowed) {
          return jsonResponse(
            429,
            { ok: false, code: "RATE_LIMITED", message: "Too many sign-in attempts. Please wait." },
            baseHeaders,
            { "Retry-After": String(rl.retryAfterSec) },
          );
        }
      }

      if (isMutatingMethod(method)) {
        const originCheck = checkOriginAndFetchSite(request, allowedOrigins);
        if (!originCheck.ok) {
          return jsonResponse(
            403,
            { ok: false, code: "CSRF_FORBIDDEN", message: originCheck.message },
            baseHeaders,
          );
        }
        // Require either a valid session-bound X-CSRF-Token (when signed in) or X-Requested-With: our-museum
        const { session: authSession } = await resolveAuthSession(env, request, baseUrl);
        if (authSession) {
          const validCsrf = await verifyCsrfToken(
            csrfSecret,
            authSession.sessionId,
            request.headers.get("X-CSRF-Token"),
          );
          if (!validCsrf) {
            return jsonResponse(
              403,
              { ok: false, code: "CSRF_FORBIDDEN", message: "Invalid or missing CSRF token." },
              baseHeaders,
            );
          }
        } else if (request.headers.get("X-Requested-With") !== "our-museum") {
          return jsonResponse(
            403,
            { ok: false, code: "CSRF_FORBIDDEN", message: "Missing anti-CSRF header." },
            baseHeaders,
          );
        }
      }

      // Enforce strictly relative same-site callbackURLs on social sign-in / linking to prevent open redirects
      let authRequest = request;
      if (method === "POST" && (path === "/api/auth/sign-in/social" || path === "/api/auth/link-social")) {
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse(
            bodyRes.status,
            { ok: false, code: bodyRes.code, message: bodyRes.message },
            baseHeaders,
          );
        }
        const payload =
          bodyRes.value && typeof bodyRes.value === "object"
            ? ({ ...(bodyRes.value as Record<string, unknown>) })
            : {};
        if (
          !isValidRelativeUrlOrUndefined(payload.callbackURL) ||
          !isValidRelativeUrlOrUndefined(payload.errorCallbackURL) ||
          !isValidRelativeUrlOrUndefined(payload.newUserCallbackURL)
        ) {
          return jsonResponse(
            400,
            { ok: false, code: "INVALID_REDIRECT", message: "Only same-site relative paths are allowed." },
            baseHeaders,
          );
        }
        if (typeof payload.callbackURL === "string") {
          payload.callbackURL = validateRelativeReturnPath(payload.callbackURL, "/museums");
        }
        if (typeof payload.errorCallbackURL === "string") {
          payload.errorCallbackURL = validateRelativeReturnPath(payload.errorCallbackURL, "/sign-in");
        }
        if (typeof payload.newUserCallbackURL === "string") {
          payload.newUserCallbackURL = validateRelativeReturnPath(payload.newUserCallbackURL, "/museums");
        }
        authRequest = new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: JSON.stringify(payload),
        });
      }

      const authRes = await runWithBetterAuth(env, baseUrl, (auth) => auth.handler(authRequest));
      return attachSecurityHeadersToResponse(authRes, baseHeaders);
    }

    // Resolve Better Auth session from HttpOnly cookie (forwards daily refresh Set-Cookie if rotated)
    const { session, sessionExpired, setCookieHeaders } = await resolveAuthSession(
      env,
      request,
      baseUrl,
    );

    // ── GET /api/session — Current session bootstrap, CSRF token & linked providers ─
    if (method === "GET" && path === "/api/session") {
      const enabledProviders = {
        google: Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()),
        github: Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim()),
      };
      if (!session) {
        return jsonResponse(
          200,
          {
            ok: true,
            authenticated: false,
            sessionExpired,
            authProvidersEnabled: enabledProviders,
          },
          baseHeaders,
          undefined,
          setCookieHeaders,
        );
      }

      const [csrfToken, accounts] = await Promise.all([
        signCsrfToken(csrfSecret, session.sessionId),
        repo.listUserAccounts(session.userId),
      ]);
      const connectedProviders = accounts.map((a) => a.providerId);
      const nowMs = Date.now();
      const freshUntilMs = session.createdAtMs + ACCOUNT_DELETE_FRESH_MS;

      return jsonResponse(
        200,
        {
          ok: true,
          authenticated: true,
          sessionExpired: false,
          sessionId: session.sessionId,
          csrfToken,
          isFreshForDelete: nowMs <= freshUntilMs,
          freshUntil: new Date(freshUntilMs).toISOString(),
          user: {
            id: session.user.id,
            name: session.user.name,
            email: session.user.email,
            image: session.user.image,
          },
          providers: {
            google: connectedProviders.includes("google"),
            github: connectedProviders.includes("github"),
            canDisconnect: connectedProviders.length > 1,
          },
          authProvidersEnabled: enabledProviders,
        },
        baseHeaders,
        undefined,
        setCookieHeaders,
      );
    }

    // ── Global CSRF check for ALL state-changing non-auth API requests ────────
    const isSignedBinaryUpload = method === "PUT" && /^\/api\/media\/upload\/[^/]+$/.test(path);
    if (isMutatingMethod(method) && !isSignedBinaryUpload) {
      const originCheck = checkOriginAndFetchSite(request, allowedOrigins);
      if (!originCheck.ok) {
        return jsonResponse(
          403,
          { ok: false, code: "CSRF_FORBIDDEN", message: originCheck.message },
          baseHeaders,
        );
      }
      // Public anonymous POST routes (share link & invite inspect) still require X-Requested-With
      const isPublicPost =
        method === "POST" &&
        (path === "/api/share/open" ||
          path === "/api/share/music" ||
          path === "/api/share/media-cookie/renew" ||
          path === "/api/share/realtime-ticket" ||
          path === "/api/share/voice-ticket" ||
          path === "/api/share/guestbook" ||
          path === "/api/share/guestbook/list" ||
          path === "/api/invitations/inspect");
      if (isPublicPost) {
        const reqWith = request.headers.get("X-Requested-With");
        if (reqWith !== "our-museum") {
          return jsonResponse(
            403,
            { ok: false, code: "CSRF_FORBIDDEN", message: "Missing anti-CSRF header." },
            baseHeaders,
          );
        }
      }
    }

    // Helper: enforce authenticated session (401) + valid session-bound CSRF token (403) on mutations
    const requireAuth = async (
      checkCsrf: boolean,
    ): Promise<{ ok: true; session: AuthSessionContext } | { ok: false; response: Response }> => {
      if (!session) {
        return {
          ok: false,
          response: jsonResponse(
            401,
            {
              ok: false,
              code: sessionExpired ? "SESSION_EXPIRED" : "UNAUTHORIZED",
              message: sessionExpired
                ? "Your session ended. Sign in again."
                : "Sign in to continue.",
            },
            baseHeaders,
            undefined,
            setCookieHeaders,
          ),
        };
      }
      if (checkCsrf) {
        const providedCsrf = request.headers.get("X-CSRF-Token");
        const validCsrf = await verifyCsrfToken(csrfSecret, session.sessionId, providedCsrf);
        if (!validCsrf) {
          return {
            ok: false,
            response: jsonResponse(
              403,
              { ok: false, code: "CSRF_FORBIDDEN", message: "Invalid or missing CSRF token." },
              baseHeaders,
              undefined,
              setCookieHeaders,
            ),
          };
        }
      }
      return { ok: true, session };
    };

    const respond = (
      res: { status: number; body: unknown; headers?: Record<string, string>; setCookies?: string[] },
      extraCookies: readonly string[] = [],
    ) =>
      jsonResponse(res.status, res.body, baseHeaders, res.headers, [
        ...setCookieHeaders,
        ...(res.setCookies ?? []),
        ...extraCookies,
      ]);

    // ── Account settings routes ──────────────────────────────────────────────
    if (method === "PATCH" && path === "/api/account/profile") {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.updateAccountProfile(auth.session, bodyRes.value));
    }

    if (method === "GET" && path === "/api/account/sessions") {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(await service.listAccountSessions(auth.session));
    }

    if (method === "POST" && path === "/api/account/sessions/revoke-others") {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(await service.revokeOtherAccountSessions(auth.session));
    }

    const delSessionMatch = /^\/api\/account\/sessions\/([^/]+)$/.exec(path);
    if (method === "DELETE" && delSessionMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const targetId = decodeURIComponent(delSessionMatch[1]!);
      const res = await service.revokeAccountSession(auth.session, targetId);
      const clear =
        res.status === 200 && (res.body as { revokedCurrent?: boolean })?.revokedCurrent
          ? buildClearSessionCookies(isHttpsUrl(baseUrl))
          : [];
      return respond(res, clear);
    }

    if (method === "DELETE" && path === "/api/account") {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      const res = await service.deleteUserAccount(auth.session, bodyRes.value);
      const clear = res.status === 200 ? buildClearSessionCookies(isHttpsUrl(baseUrl)) : [];
      return respond(res, clear);
    }

    // ── AI recommendations (authenticated session required) ──────────────────
    if (method === "POST" && path === "/api/ai/recommend") {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_AI_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.recommendMuseum(bodyRes.value, auth.session, clientIp));
    }

    // ── Owned & shared museum listing ────────────────────────────────────────
    if (method === "GET" && path === "/api/museums") {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(await service.listOwnedMuseums(auth.session, baseUrl));
    }

    if (method === "POST" && path === "/api/museums") {
      if (env.MUSEUM_CREATION_BLOCKED?.trim().toLowerCase() === "true") {
        return respond({
          status: 503,
          body: { ok: false, code: "MAINTENANCE", message: "Creating new museums is temporarily paused." },
        });
      }
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_MUSEUM_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.createMuseum(bodyRes.value, auth.session, clientIp));
    }

    if (method === "GET" && path === "/api/shared-museums") {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(await service.listSharedMuseums(auth.session, baseUrl));
    }

    const leaveSharedMatch = /^\/api\/shared-museums\/([^/]+)$/.exec(path);
    if (method === "DELETE" && leaveSharedMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const museumId = decodeURIComponent(leaveSharedMatch[1]!);
      return respond(await service.leaveSharedMuseum(museumId, auth.session));
    }

    // ── Invitations (inspect public w/ token in POST body; accept authenticated) ─
    if (method === "POST" && path === "/api/invitations/inspect") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.inspectInvitation(bodyRes.value, clientIp));
    }

    if (method === "POST" && path === "/api/invitations/accept") {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.acceptInvitation(bodyRes.value, auth.session, clientIp));
    }

    // ── Public Share Link Visitor Routes (view-only, no passcodes) ───────────
    if (method === "POST" && path === "/api/share/open") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.openShareLink(bodyRes.value, clientIp, baseUrl));
    }

    if (method === "POST" && path === "/api/share/music") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.getMuseumMusicForShare(bodyRes.value, clientIp, baseUrl));
    }

    if (method === "POST" && path === "/api/share/media-cookie/renew") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.renewShareMediaCookie(bodyRes.value, clientIp, baseUrl));
    }

    if (method === "POST" && path === "/api/share/realtime-ticket") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.issueShareRealtimeTicket(bodyRes.value, clientIp));
    }

    if (method === "POST" && path === "/api/share/voice-ticket") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.issueShareVoiceTicket(bodyRes.value, clientIp));
    }

    if (method === "POST" && path === "/api/share/guestbook") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.submitShareGuestbookEntry(bodyRes.value, clientIp));
    }

    if (method === "POST" && path === "/api/share/guestbook/list") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(await service.listShareGuestbookEntries(bodyRes.value));
    }

    // ── Signed Media Upload (single-use X-Upload-Token) ──────────────────────
    const uploadMatch = /^\/api\/media\/upload\/([^/]+)$/.exec(path);
    if (method === "PUT" && uploadMatch) {
      const uploadId = decodeURIComponent(uploadMatch[1]!);
      const uploadToken = request.headers.get("X-Upload-Token");
      const declaredMime = request.headers.get("Content-Type")?.split(";")[0]?.trim();

      const auth = await service.preAuthorizeUpload(uploadId, uploadToken, clientIp);
      if (!auth.ok) {
        try {
          await request.body?.cancel();
        } catch {
          // Ignore stream cancel error
        }
        return respond(auth.response);
      }

      const bodyRes = await readBinaryBodyWithLimit(request, auth.maxBytes, {
        onHeartbeat: () => service.renewUploadClaim(auth.record.uploadId, auth.claimId),
      });
      if (!bodyRes.ok) {
        await service.releaseUploadClaim(auth.record.uploadId, auth.claimId);
        return respond({
          status: bodyRes.status,
          body: { ok: false, code: bodyRes.code, message: bodyRes.message },
        });
      }

      return respond(
        await service.completeAuthorizedUpload(
          auth.record,
          bodyRes.bytes,
          declaredMime,
          auth.claimId,
          auth.stagingObjectKey,
        ),
      );
    }

    // ── Server-Checked Private Media Download (HF Bucket proxied server-side) ─
    const objMatch = /^\/api\/media\/object\/([^/]+)$/.exec(path);
    if ((method === "GET" || method === "HEAD") && objMatch) {
      const objectKey = decodeURIComponent(objMatch[1]!);
      const mediaToken = request.headers.get("X-Media-Token");
      const shareMediaCookie = readCookieValue(
        request.headers.get("Cookie"),
        SHARE_MEDIA_COOKIE_NAME,
      );
      const rangeHeader = request.headers.get("Range");
      const res = await service.downloadMediaObject(objectKey, {
        session,
        mediaToken,
        shareMediaCookie,
        clientIp,
        rangeHeader,
      });
      if ((res.status !== 200 && res.status !== 206) || (!res.bytes && !res.stream)) {
        return jsonResponse(res.status, res.errorBody, baseHeaders, res.headers, setCookieHeaders);
      }
      const headers = new Headers({
        "Content-Type": res.mimeType ?? "application/octet-stream",
        ...baseHeaders,
        ...(res.headers ?? {}),
      });
      for (const cookie of setCookieHeaders) headers.append("Set-Cookie", cookie);
      if (method === "HEAD") {
        if (res.stream) {
          await res.stream.cancel().catch(() => {});
        }
        return new Response(null, { status: res.status, headers });
      }
      return new Response(res.stream ?? res.bytes!, { status: res.status, headers });
    }

    // ── Museum-scoped routes: /api/museums/:museumId/... ─────────────────────
    const museumBase = /^\/api\/museums\/([^/]+)$/.exec(path);
    if (museumBase) {
      const museumId = decodeURIComponent(museumBase[1]!);
      if (method === "GET") {
        const auth = await requireAuth(false);
        if (!auth.ok) return auth.response;
        return respond(await service.getMuseumForUser(museumId, auth.session, baseUrl));
      }
      if (method === "PUT") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        const bodyRes = await readJsonBodyWithLimit(request, MAX_MUSEUM_JSON_BYTES);
        if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
        return respond(await service.updateMuseum(museumId, auth.session, bodyRes.value));
      }
      if (method === "PATCH") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
        return respond(await service.renameMuseum(museumId, auth.session, bodyRes.value));
      }
      if (method === "DELETE") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        return respond(await service.deleteMuseum(museumId, auth.session));
      }
    }

    const mediaStatusMatch = /^\/api\/museums\/([^/]+)\/media\/status$/.exec(path);
    if (method === "GET" && mediaStatusMatch) {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(await service.getOwnerMuseumMediaStatus(decodeURIComponent(mediaStatusMatch[1]!), auth.session));
    }

    const cancelUploadMatch = /^\/api\/museums\/([^/]+)\/media\/upload\/([^/]+)$/.exec(path);
    if (method === "DELETE" && cancelUploadMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.cancelUploadReservation(
          decodeURIComponent(cancelUploadMatch[1]!),
          decodeURIComponent(cancelUploadMatch[2]!),
          auth.session,
        ),
      );
    }

    const uploadUrlMatch = /^\/api\/museums\/([^/]+)\/media\/upload-url$/.exec(path);
    if (method === "POST" && uploadUrlMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.requestUploadUrl(
          decodeURIComponent(uploadUrlMatch[1]!),
          auth.session,
          bodyRes.value,
          clientIp,
          baseUrl,
        ),
      );
    }

    const finalizeMatch = /^\/api\/museums\/([^/]+)\/media\/([^/]+)\/finalize$/.exec(path);
    if (method === "POST" && finalizeMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.finalizeMedia(
          decodeURIComponent(finalizeMatch[1]!),
          decodeURIComponent(finalizeMatch[2]!),
          auth.session,
          bodyRes.value,
        ),
      );
    }

    const deleteMediaMatch = /^\/api\/museums\/([^/]+)\/media\/([^/]+)$/.exec(path);
    if (method === "DELETE" && deleteMediaMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.deleteMedia(
          decodeURIComponent(deleteMediaMatch[1]!),
          decodeURIComponent(deleteMediaMatch[2]!),
          auth.session,
        ),
      );
    }

    // ── People (invitations & viewers) management ────────────────────────────
    const peopleMatch = /^\/api\/museums\/([^/]+)\/people$/.exec(path);
    if (method === "GET" && peopleMatch) {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(await service.listMuseumPeople(decodeURIComponent(peopleMatch[1]!), auth.session));
    }

    const invCreateMatch = /^\/api\/museums\/([^/]+)\/invitations$/.exec(path);
    if (method === "POST" && invCreateMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.createMuseumInvitation(
          decodeURIComponent(invCreateMatch[1]!),
          auth.session,
          bodyRes.value,
          clientIp,
          baseUrl,
        ),
      );
    }

    const invDelMatch = /^\/api\/museums\/([^/]+)\/invitations\/([^/]+)$/.exec(path);
    if (method === "DELETE" && invDelMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.revokeMuseumInvitation(
          decodeURIComponent(invDelMatch[1]!),
          decodeURIComponent(invDelMatch[2]!),
          auth.session,
        ),
      );
    }

    const memberDelMatch = /^\/api\/museums\/([^/]+)\/members\/([^/]+)$/.exec(path);
    if (method === "DELETE" && memberDelMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.removeMuseumViewer(
          decodeURIComponent(memberDelMatch[1]!),
          decodeURIComponent(memberDelMatch[2]!),
          auth.session,
        ),
      );
    }

    // ── Multi-link share management ──────────────────────────────────────────
    const shareLinksMatch = /^\/api\/museums\/([^/]+)\/share-links$/.exec(path);
    if (shareLinksMatch) {
      const museumId = decodeURIComponent(shareLinksMatch[1]!);
      if (method === "GET") {
        const auth = await requireAuth(false);
        if (!auth.ok) return auth.response;
        return respond(await service.listShareLinks(museumId, auth.session));
      }
      if (method === "POST") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
        return respond(
          await service.createShareLink(museumId, auth.session, bodyRes.value, clientIp, baseUrl),
        );
      }
    }

    const shareLinkDelMatch = /^\/api\/museums\/([^/]+)\/share-links\/([^/]+)$/.exec(path);
    if (method === "DELETE" && shareLinkDelMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.revokeShareLinkById(
          decodeURIComponent(shareLinkDelMatch[1]!),
          decodeURIComponent(shareLinkDelMatch[2]!),
          auth.session,
        ),
      );
    }

    // ── Authenticated Realtime & Voice tickets (owner or viewer) ─────────────
    const userRtMatch = /^\/api\/museums\/([^/]+)\/realtime\/ticket$/.exec(path);
    if (method === "POST" && userRtMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.issueUserRealtimeTicket(
          decodeURIComponent(userRtMatch[1]!),
          auth.session,
          bodyRes.value,
          clientIp,
        ),
      );
    }

    const userVoiceMatch = /^\/api\/museums\/([^/]+)\/voice\/ticket$/.exec(path);
    if (method === "POST" && userVoiceMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.issueUserVoiceTicket(
          decodeURIComponent(userVoiceMatch[1]!),
          auth.session,
          bodyRes.value,
          clientIp,
        ),
      );
    }

    // ── Persistent Guestbook & Settings ──────────────────────────────────────
    const userGbMatch = /^\/api\/museums\/([^/]+)\/guestbook$/.exec(path);
    if (userGbMatch) {
      const museumId = decodeURIComponent(userGbMatch[1]!);
      if (method === "GET") {
        const auth = await requireAuth(false);
        if (!auth.ok) return auth.response;
        return respond(await service.listUserGuestbookEntries(museumId, auth.session));
      }
      if (method === "POST") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
        return respond(
          await service.submitUserGuestbookEntry(museumId, auth.session, bodyRes.value, clientIp),
        );
      }
    }

    const ownerGbDelMatch = /^\/api\/museums\/([^/]+)\/guestbook\/([^/]+)$/.exec(path);
    if (method === "DELETE" && ownerGbDelMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.deleteOwnerGuestbookEntry(
          decodeURIComponent(ownerGbDelMatch[1]!),
          decodeURIComponent(ownerGbDelMatch[2]!),
          auth.session,
        ),
      );
    }

    const ownerSettingsMatch = /^\/api\/museums\/([^/]+)\/settings$/.exec(path);
    if (method === "PUT" && ownerSettingsMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.updateOwnerMuseumSettings(
          decodeURIComponent(ownerSettingsMatch[1]!),
          auth.session,
          bodyRes.value,
        ),
      );
    }

    // ── Shared Music (Owner CRUD & Viewer Reads) ─────────────────────────────
    const musicReadMatch = /^\/api\/museums\/([^/]+)\/music$/.exec(path);
    if (method === "GET" && musicReadMatch) {
      const auth = await requireAuth(false);
      if (!auth.ok) return auth.response;
      return respond(
        await service.getMuseumMusicForUser(
          decodeURIComponent(musicReadMatch[1]!),
          auth.session,
          baseUrl,
        ),
      );
    }

    const musicSongsMatch = /^\/api\/museums\/([^/]+)\/music\/songs$/.exec(path);
    if (method === "POST" && musicSongsMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.createMuseumSong(
          decodeURIComponent(musicSongsMatch[1]!),
          auth.session,
          bodyRes.value,
          baseUrl,
        ),
      );
    }

    const musicReorderMatch = /^\/api\/museums\/([^/]+)\/music\/reorder$/.exec(path);
    if (method === "PUT" && musicReorderMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.reorderMuseumSongs(
          decodeURIComponent(musicReorderMatch[1]!),
          auth.session,
          bodyRes.value,
          baseUrl,
        ),
      );
    }

    const musicSettingsMatch = /^\/api\/museums\/([^/]+)\/music\/settings$/.exec(path);
    if (method === "PUT" && musicSettingsMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
      return respond(
        await service.updateMuseumMusicSettings(
          decodeURIComponent(musicSettingsMatch[1]!),
          auth.session,
          bodyRes.value,
          baseUrl,
        ),
      );
    }

    const musicSongRestoreMatch = /^\/api\/museums\/([^/]+)\/music\/songs\/([^/]+)\/restore$/.exec(path);
    if (method === "POST" && musicSongRestoreMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.restoreMuseumSong(
          decodeURIComponent(musicSongRestoreMatch[1]!),
          decodeURIComponent(musicSongRestoreMatch[2]!),
          auth.session,
          baseUrl,
        ),
      );
    }

    const musicSongPurgeMatch = /^\/api\/museums\/([^/]+)\/music\/songs\/([^/]+)\/purge$/.exec(path);
    if (method === "DELETE" && musicSongPurgeMatch) {
      const auth = await requireAuth(true);
      if (!auth.ok) return auth.response;
      return respond(
        await service.purgeSoftDeletedMuseumSong(
          decodeURIComponent(musicSongPurgeMatch[1]!),
          decodeURIComponent(musicSongPurgeMatch[2]!),
          auth.session,
        ),
      );
    }

    const musicSongItemMatch = /^\/api\/museums\/([^/]+)\/music\/songs\/([^/]+)$/.exec(path);
    if (musicSongItemMatch) {
      const museumId = decodeURIComponent(musicSongItemMatch[1]!);
      const songId = decodeURIComponent(musicSongItemMatch[2]!);
      if (method === "PATCH") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) return respond({ status: bodyRes.status, body: { ok: false, code: bodyRes.code, message: bodyRes.message } });
        return respond(
          await service.renameMuseumSong(museumId, songId, auth.session, bodyRes.value, baseUrl),
        );
      }
      if (method === "DELETE") {
        const auth = await requireAuth(true);
        if (!auth.ok) return auth.response;
        return respond(
          await service.softDeleteMuseumSong(museumId, songId, auth.session, baseUrl),
        );
      }
    }

    // Unknown /api/* route -> ALWAYS JSON 404 (never HTML SPA fallback)
    return jsonResponse(404, { ok: false, code: "NOT_FOUND", message: "Route not found." }, baseHeaders);
  },

  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    if (!env.API_SIGNING_SECRET) return;
    const { service } = buildService(env);
    await service.reconcileStorage();
  },
};
