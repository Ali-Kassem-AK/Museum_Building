import {
  SchemaVersionSchema,
  parseOptionalByteEnv,
  resolveEffectiveStoragePolicy,
  signInternalRealtimeAuthHeader,
  type GuestbookEntry,
  type InternalRealtimeAction,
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
import { LiveKitCloudService } from "../../api/src/core/livekit.js";
import type { PrivateObjectStore } from "../../api/src/core/ports.js";
import { MuseumApiService, type RealtimeRoomAdminPort } from "../../api/src/core/service.js";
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
 * Our Museum Phase 5 API & Private Media Edge Worker (Cloudflare Workers Free + D1 + Private KV).
 *
 * Security invariants:
 * - Explicit CORS allow-list (never `*`).
 * - Privacy headers (`X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`,
 *   `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`) on every response.
 * - Zero logging of share tokens, owner tokens, passcodes, signed URLs, or media bytes.
 * - Private KV object storage has zero public URL; every download verifies HMAC + TTL +
 *   active museum/share status.
 */

export interface Env {
  MUSEUM_DB: D1Database;
  MUSEUM_MEDIA_KV: KVNamespace;
  /** Optional Cloudflare R2 private bucket binding (zero-code R2 activation if enabled). */
  MUSEUM_MEDIA_R2?: R2Bucket;
  /** Pluggable server-side storage provider selector: `"hf-bucket"` | `"r2"` | `"kv"` (defaults to auto-detect). */
  STORAGE_PROVIDER?: string;
  /** When `"true"` (default on `hf-bucket`/`r2`), reads fall back to `MUSEUM_MEDIA_KV` for seamless migration & rollback. */
  STORAGE_READ_FALLBACK_KV?: string;
  /** Hugging Face Storage Buckets S3-compatible private bucket configuration (secrets stay strictly server-side!). */
  HF_BUCKET_NAMESPACE?: string;
  HF_BUCKET_NAME?: string;
  HF_S3_ENDPOINT?: string;
  HF_S3_ACCESS_KEY_ID?: string;
  HF_S3_SECRET_ACCESS_KEY?: string;
  /** Temporary pre-cutover freeze (`"true"`) blocking all D1/media writes on the old ad3c444 schema. */
  MUSEUM_CREATION_BLOCKED?: string;
  /** Test-only injectable fetch for deterministic Hugging Face S3 gateway tests. */
  __TEST_HF_S3_FETCH__?: typeof fetch;
  API_SIGNING_SECRET: string;
  /** Dedicated HMAC secret shared with `our-museum-realtime` for short-lived tickets & eviction. */
  REALTIME_TICKET_SECRET?: string;
  /** Cloudflare Worker Service Binding to `our-museum-realtime` for authenticated room revocation. */
  REALTIME_SERVICE?: Fetcher;
  /** Optional LiveKit Cloud Build (free) server-side credentials (never exposed to clients). */
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  /** Phase 8 server-side Groq secret (Cloudflare Worker encrypted secret, never exposed to clients). */
  GROQ_API_KEY?: string;
  /** Exact Groq model ID (defaults to `qwen/qwen3.8-27b`). */
  GROQ_MODEL?: string;
  /** Optional kill switch (`"true"` / `"1"`) to force rule-based fallback mode. */
  AI_DISABLED?: string;
  /** Configurable project-wide shared storage target (defaults to 100,000,000,000 B on HF Buckets, 9.5 GB on R2, 950 MB on KV). */
  PROJECT_STORAGE_BUDGET_BYTES?: string;
  /** Configurable backend free allowance ceiling (defaults to 100 GB on HF Buckets, 10 GB on R2, 1 GB on KV Free). */
  STORAGE_BACKEND_FREE_ALLOWANCE_BYTES?: string;
  /** Account-wide storage used outside Our Museum on the active backend (subtracted before computing effective free ceiling). */
  STORAGE_ACCOUNT_OTHER_USAGE_BYTES?: string;
  /** Account-wide private storage used outside Our Museum on Hugging Face (e.g. unrelated private buckets). */
  HF_ACCOUNT_OTHER_USAGE_BYTES?: string;
  /** Safety headroom reserved below the free allowance to prevent any paid overage. */
  STORAGE_SAFETY_HEADROOM_BYTES?: string;
  /** Test-only hook for deterministic mocked AI provider injection in unit tests. */
  __TEST_AI_PROVIDER__?: AiRecommendationProviderPort;
  CORS_ORIGINS?: string;
}

const workerAiMetrics = new AiRecommendationMetrics();

const DEFAULT_ORIGINS = [
  "https://aliiis-museum-web.static.hf.space",
  "https://aliiis-museum-web.hf.space",
  "http://localhost:5173",
  "http://localhost:7860",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:7860",
];

function parseAllowedOrigins(raw?: string): string[] {
  if (!raw || !raw.trim()) return DEFAULT_ORIGINS;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");
}

function corsHeadersForOrigin(origin: string | null, allowed: string[]): Record<string, string> {
  const base: Record<string, string> = {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Vary": "Origin",
  };
  if (origin && allowed.includes(origin)) {
    base["Access-Control-Allow-Origin"] = origin;
    base["Access-Control-Allow-Methods"] = "GET, POST, PUT, DELETE, OPTIONS";
    base["Access-Control-Allow-Headers"] =
      "Authorization, Content-Type, X-Upload-Token, X-Media-Token, Range";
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
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...baseHeaders,
    ...(extraHeaders ?? {}),
  });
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
    pathSuffix: "revoke-guest" | "close" | "guestbook-added" | "guestbook-deleted",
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
    closeRoom: (museumId) => callInternal("close_room", "close", museumId),
    broadcastGuestbookAdded: (museumId: string, entry: GuestbookEntry, revision: number) =>
      callInternal("guestbook_added", "guestbook-added", museumId, { entry, revision }),
    broadcastGuestbookDeleted: (museumId: string, entryId: string, revision: number) =>
      callInternal("guestbook_deleted", "guestbook-deleted", museumId, { entryId, revision }),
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
  // Auto-detect when STORAGE_PROVIDER is omitted or requested provider lacks credentials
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
  const enableKvFallback = (env.STORAGE_READ_FALLBACK_KV ?? "true").trim().toLowerCase() !== "false";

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

function buildService(env: Env): MuseumApiService {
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
  return new MuseumApiService({
    repo: new D1MuseumRepository(env.MUSEUM_DB),
    objects,
    signingSecret: env.API_SIGNING_SECRET,
    realtimeTicketSecret,
    realtimeAdmin: buildRealtimeAdmin(env, realtimeTicketSecret),
    livekit,
    aiProvider,
    aiMetrics: workerAiMetrics,
    storagePolicy: buildStoragePolicyFromEnv(env),
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGINS);
    const baseHeaders = corsHeadersForOrigin(origin, allowedOrigins);

    if (request.method === "OPTIONS") {
      if (origin && !allowedOrigins.includes(origin)) {
        return new Response(null, { status: 403, headers: baseHeaders });
      }
      return new Response(null, { status: 204, headers: baseHeaders });
    }

    // Reject disallowed browser origins explicitly on mutating / sensitive API requests
    if (origin && !allowedOrigins.includes(origin)) {
      return jsonResponse(
        403,
        { ok: false, code: "ORIGIN_FORBIDDEN", message: "Origin not allowed." },
        baseHeaders,
      );
    }

    const path = url.pathname;
    const method = request.method.toUpperCase();
    const clientIp =
      request.headers.get("CF-Connecting-IP") ??
      request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "unknown";
    const baseUrl = `${url.protocol}//${url.host}`;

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
      const aiConfigured = Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length >= 12) && !aiDisabled;
      const storagePolicy = resolveEffectiveStoragePolicy(buildStoragePolicyFromEnv(env));
      const { readFallbackKv } = buildObjectStoreFromEnv(env);
      const storageLabel =
        storagePolicy.backend === "hf-bucket"
          ? "cloudflare-d1-hf-bucket-private"
          : storagePolicy.backend === "r2"
            ? "cloudflare-d1-r2-private"
            : "cloudflare-d1-kv-private";
      return jsonResponse(
        200,
        {
          ok: true,
          service: "museum-api-edge",
          version: "0.7.0",
          contractVersion: SchemaVersionSchema.parse("1.0.0"),
          phase: 12,
          storage: storageLabel,
          storageBackend: storagePolicy.backend,
          storageReadFallbackKv: readFallbackKv,
          hfBucketConfigured: hasHfBucketCredentials(env),
          storageBudget: {
            requestedTargetBytes: storagePolicy.requestedTargetBytes,
            effectiveBudgetBytes: storagePolicy.effectiveBudgetBytes,
            accountFreeAllowanceBytes: storagePolicy.accountFreeAllowanceBytes,
            otherAccountUsageBytes: storagePolicy.otherAccountUsageBytes,
            safetyHeadroomBytes: storagePolicy.safetyHeadroomBytes,
            clampedByFreeTier: storagePolicy.clampedByFreeTier,
          },
          voiceConfigured: Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET),
          aiConfigured,
          aiDisabled,
          aiModel: resolveGroqModel(env.GROQ_MODEL),
          aiMetrics: workerAiMetrics.snapshot(),
          maintenanceReadOnly: (env.MUSEUM_CREATION_BLOCKED ?? "").trim().toLowerCase() === "true",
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

    // Pre-cutover read-only freeze on the old ad3c444 schema: blocks ALL D1/media write routes
    // so counts (11 museums, 10 share links) stay strictly frozen before D1 deletion & migration.
    const maintenanceReadOnly = (env.MUSEUM_CREATION_BLOCKED ?? "").trim().toLowerCase() === "true";
    if (maintenanceReadOnly && isMaintenanceWriteBlocked(method, path)) {
      return jsonResponse(
        503,
        {
          ok: false,
          code: "MAINTENANCE_READ_ONLY",
          message: "Our Museum is undergoing brief scheduled maintenance. Please try again in a few minutes.",
        },
        baseHeaders,
        { "Retry-After": "300" },
      );
    }

    const service = buildService(env);
    const authHeader = request.headers.get("Authorization");

    // GET /api/storage/summary — Authoritative project-wide shared storage usage & budget
    if (method === "GET" && path === "/api/storage/summary") {
      const res = await service.getPublicStorageSummary(clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/ai/recommend (Phase 8 creator AI recommendations — Groq qwen/qwen3.8-27b + fallback)
    if (method === "POST" && path === "/api/ai/recommend") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_AI_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.recommendMuseum(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums
    if (method === "POST" && path === "/api/museums") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_MUSEUM_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.createMuseum(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/inspect
    if (method === "POST" && path === "/api/share/inspect") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.inspectShare(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/unlock
    if (method === "POST" && path === "/api/share/unlock") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.unlockShare(bodyRes.value, clientIp, baseUrl);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/realtime-ticket (Phase 6 guest short-lived room ticket)
    if (method === "POST" && path === "/api/share/realtime-ticket") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.issueGuestRealtimeTicket(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/voice-ticket (Phase 6 guest LiveKit voice token)
    if (method === "POST" && path === "/api/share/voice-ticket") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.issueGuestVoiceTicket(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/guestbook (Phase 7 authenticated guest persistent guestbook write)
    if (method === "POST" && path === "/api/share/guestbook") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.submitGuestGuestbookEntry(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/guestbook/list (Phase 7 authenticated guest read of latest guestbook)
    if (method === "POST" && path === "/api/share/guestbook/list") {
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.listGuestGuestbookEntries(bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // PUT /api/media/upload/:uploadId
    // SECURITY: Always pre-authorize signed upload token BEFORE reading any request body bytes,
    // and enforce per-variant streaming byte limits even when Content-Length is missing or spoofed.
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
        return jsonResponse(auth.response.status, auth.response.body, baseHeaders, auth.response.headers);
      }

      const bodyRes = await readBinaryBodyWithLimit(request, auth.maxBytes, {
        onHeartbeat: () => service.renewUploadClaim(auth.record.uploadId, auth.claimId),
      });
      if (!bodyRes.ok) {
        // Release strictly THIS attempt's fenced `claimId` so a stale request never affects a winner
        await service.releaseUploadClaim(auth.record.uploadId, auth.claimId);
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }

      const res = await service.completeAuthorizedUpload(
        auth.record,
        bodyRes.bytes,
        declaredMime,
        auth.claimId,
        auth.stagingObjectKey,
      );
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // GET /api/media/object/:objectKey
    const objMatch = /^\/api\/media\/object\/([^/]+)$/.exec(path);
    if (method === "GET" && objMatch) {
      const objectKey = decodeURIComponent(objMatch[1]!);
      const mediaToken = request.headers.get("X-Media-Token");
      const rangeHeader = request.headers.get("Range");
      const res = await service.downloadSignedMedia(objectKey, mediaToken, clientIp, rangeHeader);
      if ((res.status !== 200 && res.status !== 206) || (!res.bytes && !res.stream)) {
        return jsonResponse(res.status, res.errorBody, baseHeaders, res.headers);
      }
      const headers = new Headers({
        "Content-Type": res.mimeType ?? "application/octet-stream",
        ...baseHeaders,
        ...(res.headers ?? {}),
      });
      return new Response(res.stream ?? res.bytes!, { status: res.status, headers });
    }

    // /api/museums/:museumId/...
    const museumBase = /^\/api\/museums\/([^/]+)$/.exec(path);
    if (museumBase) {
      const museumId = decodeURIComponent(museumBase[1]!);
      if (method === "GET") {
        const res = await service.getOwnerMuseum(museumId, authHeader, baseUrl);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
      if (method === "PUT") {
        const bodyRes = await readJsonBodyWithLimit(request, MAX_MUSEUM_JSON_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse(
            bodyRes.status,
            { ok: false, code: bodyRes.code, message: bodyRes.message },
            baseHeaders,
          );
        }
        const res = await service.updateMuseum(museumId, authHeader, bodyRes.value);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
      if (method === "DELETE") {
        const res = await service.deleteMuseum(museumId, authHeader);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
    }

    // GET /api/museums/:museumId/storage — Owner-authenticated museum + shared project storage summary
    const museumStorageMatch = /^\/api\/museums\/([^/]+)\/storage$/.exec(path);
    if (method === "GET" && museumStorageMatch) {
      const museumId = decodeURIComponent(museumStorageMatch[1]!);
      const res = await service.getOwnerMuseumStorage(museumId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // GET /api/museums/:museumId/media/status — Owner-authenticated resumable upload status map
    const mediaStatusMatch = /^\/api\/museums\/([^/]+)\/media\/status$/.exec(path);
    if (method === "GET" && mediaStatusMatch) {
      const museumId = decodeURIComponent(mediaStatusMatch[1]!);
      const res = await service.getOwnerMuseumMediaStatus(museumId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // DELETE /api/museums/:museumId/media/upload/:uploadId — Cancel pending/unfinalized upload reservation
    const cancelUploadMatch = /^\/api\/museums\/([^/]+)\/media\/upload\/([^/]+)$/.exec(path);
    if (method === "DELETE" && cancelUploadMatch) {
      const museumId = decodeURIComponent(cancelUploadMatch[1]!);
      const uploadId = decodeURIComponent(cancelUploadMatch[2]!);
      const res = await service.cancelUploadReservation(museumId, uploadId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/media/upload-url
    const uploadUrlMatch = /^\/api\/museums\/([^/]+)\/media\/upload-url$/.exec(path);
    if (method === "POST" && uploadUrlMatch) {
      const museumId = decodeURIComponent(uploadUrlMatch[1]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.requestUploadUrl(museumId, authHeader, bodyRes.value, clientIp, baseUrl);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/media/:mediaId/finalize
    const finalizeMatch = /^\/api\/museums\/([^/]+)\/media\/([^/]+)\/finalize$/.exec(path);
    if (method === "POST" && finalizeMatch) {
      const museumId = decodeURIComponent(finalizeMatch[1]!);
      const mediaId = decodeURIComponent(finalizeMatch[2]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.finalizeMedia(museumId, mediaId, authHeader, bodyRes.value);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // DELETE /api/museums/:museumId/media/:mediaId
    const deleteMediaMatch = /^\/api\/museums\/([^/]+)\/media\/([^/]+)$/.exec(path);
    if (method === "DELETE" && deleteMediaMatch) {
      const museumId = decodeURIComponent(deleteMediaMatch[1]!);
      const mediaId = decodeURIComponent(deleteMediaMatch[2]!);
      const res = await service.deleteMedia(museumId, mediaId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/share
    const shareMatch = /^\/api\/museums\/([^/]+)\/share$/.exec(path);
    if (method === "POST" && shareMatch) {
      const museumId = decodeURIComponent(shareMatch[1]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.upsertShareLink(museumId, authHeader, bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/share/revoke
    const revokeMatch = /^\/api\/museums\/([^/]+)\/share\/revoke$/.exec(path);
    if (method === "POST" && revokeMatch) {
      const museumId = decodeURIComponent(revokeMatch[1]!);
      const res = await service.revokeShareLink(museumId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/realtime/ticket (Phase 6 owner short-lived room ticket)
    const ownerRtMatch = /^\/api\/museums\/([^/]+)\/realtime\/ticket$/.exec(path);
    if (method === "POST" && ownerRtMatch) {
      const museumId = decodeURIComponent(ownerRtMatch[1]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.issueOwnerRealtimeTicket(museumId, authHeader, bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/voice/ticket (Phase 6 owner LiveKit voice token)
    const ownerVoiceMatch = /^\/api\/museums\/([^/]+)\/voice\/ticket$/.exec(path);
    if (method === "POST" && ownerVoiceMatch) {
      const museumId = decodeURIComponent(ownerVoiceMatch[1]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.issueOwnerVoiceTicket(museumId, authHeader, bodyRes.value, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // GET/POST /api/museums/:museumId/guestbook (Phase 7 owner persistent guestbook)
    const ownerGbMatch = /^\/api\/museums\/([^/]+)\/guestbook$/.exec(path);
    if (ownerGbMatch) {
      const museumId = decodeURIComponent(ownerGbMatch[1]!);
      if (method === "GET") {
        const res = await service.listOwnerGuestbookEntries(museumId, authHeader);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
      if (method === "POST") {
        const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse(
            bodyRes.status,
            { ok: false, code: bodyRes.code, message: bodyRes.message },
            baseHeaders,
          );
        }
        const res = await service.submitOwnerGuestbookEntry(museumId, authHeader, bodyRes.value, clientIp);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
    }

    // DELETE /api/museums/:museumId/guestbook/:entryId (Phase 7 owner moderation delete)
    const ownerGbDelMatch = /^\/api\/museums\/([^/]+)\/guestbook\/([^/]+)$/.exec(path);
    if (method === "DELETE" && ownerGbDelMatch) {
      const museumId = decodeURIComponent(ownerGbDelMatch[1]!);
      const entryId = decodeURIComponent(ownerGbDelMatch[2]!);
      const res = await service.deleteOwnerGuestbookEntry(museumId, entryId, authHeader);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // PUT /api/museums/:museumId/settings (Phase 7 owner live settings toggle)
    const ownerSettingsMatch = /^\/api\/museums\/([^/]+)\/settings$/.exec(path);
    if (method === "PUT" && ownerSettingsMatch) {
      const museumId = decodeURIComponent(ownerSettingsMatch[1]!);
      const bodyRes = await readJsonBodyWithLimit(request, MAX_CONTROL_JSON_BYTES);
      if (!bodyRes.ok) {
        return jsonResponse(
          bodyRes.status,
          { ok: false, code: bodyRes.code, message: bodyRes.message },
          baseHeaders,
        );
      }
      const res = await service.updateOwnerMuseumSettings(museumId, authHeader, bodyRes.value);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    return jsonResponse(404, { ok: false, code: "NOT_FOUND", message: "Route not found." }, baseHeaders);
  },

  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    if (!env.API_SIGNING_SECRET) return;
    if ((env.MUSEUM_CREATION_BLOCKED ?? "").trim().toLowerCase() === "true") return;
    const service = buildService(env);
    await service.reconcileStorage();
  },
};

function isMaintenanceWriteBlocked(method: string, path: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  if (method === "PUT" || method === "DELETE" || method === "PATCH") return true;
  if (method === "POST") {
    // Allow strictly read-only POST lookup/ticket routes while blocking ALL DB/media mutations
    if (
      path === "/api/share/inspect" ||
      path === "/api/share/unlock" ||
      path === "/api/share/guestbook/list" ||
      path === "/api/share/realtime-ticket" ||
      path === "/api/share/voice-ticket" ||
      path === "/api/ai/recommend" ||
      /^\/api\/museums\/[^/]+\/(realtime|voice)\/ticket$/.test(path)
    ) {
      return false;
    }
    return true;
  }
  return false;
}
