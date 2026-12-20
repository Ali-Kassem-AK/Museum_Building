import {
  SchemaVersionSchema,
  signInternalRealtimeAuthHeader,
  type GuestbookEntry,
  type InternalRealtimeAction,
} from "@our-museum/shared";
import {
  AiRecommendationMetrics,
  GroqRecommendationProvider,
  isAiDisabledFlag,
  resolveGroqModel,
  type AiRecommendationProviderPort,
} from "../../api/src/core/aiRecommendations.js";
import { LiveKitCloudService } from "../../api/src/core/livekit.js";
import { MuseumApiService, type RealtimeRoomAdminPort } from "../../api/src/core/service.js";
import { D1MuseumRepository, KvPrivateObjectStore } from "./d1Repo.js";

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

export const MAX_MUSEUM_JSON_BYTES = 2 * 1024 * 1024; // 2 MiB (accommodates 500-photo campus layouts)
export const MAX_CONTROL_JSON_BYTES = 64 * 1024; // 64 KiB for share/upload-url/finalize control payloads
export const MAX_AI_JSON_BYTES = 16 * 1024; // 16 KiB cap for text-only AI recommendation requests

export type BodyReadResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: number; code: string; message: string };

/**
 * Reads a Request body with strict byte-cap protection against BOTH oversized Content-Length
 * headers AND missing/spoofed Content-Length streams. Cancels the stream immediately on overflow.
 */
export async function readBinaryBodyWithLimit(
  request: Request,
  maxBytes: number,
  options: { onHeartbeat?: () => Promise<boolean> | boolean; heartbeatIntervalMs?: number } = {},
): Promise<BodyReadResult> {
  const rawLen = request.headers.get("Content-Length");
  if (rawLen !== null) {
    if (!/^\d+$/.test(rawLen.trim())) {
      try {
        await request.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      return {
        ok: false,
        status: 400,
        code: "INVALID_CONTENT_LENGTH",
        message: "Invalid Content-Length header.",
      };
    }
    const declaredBytes = Number(rawLen.trim());
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > maxBytes) {
      try {
        await request.body?.cancel();
      } catch {
        // Ignore stream cancellation error
      }
      return {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let lastHeartbeatAt = Date.now();
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 20_000;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          code: "PAYLOAD_TOO_LARGE",
          message: `Request body exceeds maximum allowed size (${maxBytes} bytes).`,
        };
      }
      chunks.push(value);
      if (options.onHeartbeat && Date.now() - lastHeartbeatAt >= heartbeatIntervalMs) {
        lastHeartbeatAt = Date.now();
        const stillOwned = await options.onHeartbeat();
        if (!stillOwned) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 409,
            code: "UPLOAD_ALREADY_USED",
            message: "Signed upload session was superseded while uploading.",
          };
        }
      }
    }
  } catch {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancel error
    }
    return {
      ok: false,
      status: 400,
      code: "BODY_READ_FAILED",
      message: "Request upload stream was interrupted.",
    };
  }

  if (chunks.length === 0) return { ok: true, bytes: new Uint8Array(0) };
  if (chunks.length === 1) return { ok: true, bytes: chunks[0]! };
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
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
  return new MuseumApiService({
    repo: new D1MuseumRepository(env.MUSEUM_DB),
    objects: new KvPrivateObjectStore(env.MUSEUM_MEDIA_KV),
    signingSecret: env.API_SIGNING_SECRET,
    realtimeTicketSecret,
    realtimeAdmin: buildRealtimeAdmin(env, realtimeTicketSecret),
    livekit,
    aiProvider,
    aiMetrics: workerAiMetrics,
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

    if (method === "GET" && path === "/health") {
      const aiDisabled = isAiDisabledFlag(env.AI_DISABLED);
      const aiConfigured = Boolean(env.GROQ_API_KEY && env.GROQ_API_KEY.trim().length >= 12) && !aiDisabled;
      return jsonResponse(
        200,
        {
          ok: true,
          service: "museum-api-edge",
          version: "0.5.0",
          contractVersion: SchemaVersionSchema.parse("1.0.0"),
          phase: 8,
          storage: "cloudflare-d1-kv-private",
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

    const service = buildService(env);
    const authHeader = request.headers.get("Authorization");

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

    // POST /api/museums/:museumId/share/revoke
    const revokeMatch = /^\/api\/museums\/([^/]+)\/share\/revoke$/.exec(path);
    if (method === "POST" && revokeMatch) {
      const museumId = decodeURIComponent(revokeMatch[1]!);
      const res = await service.revokeShareLink(museumId, authHeader);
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
    const service = buildService(env);
    await service.cleanupExpiredUploads();
  },
};
