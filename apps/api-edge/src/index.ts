import { SchemaVersionSchema } from "@our-museum/shared";
import { MuseumApiService } from "../../api/src/core/service.js";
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
  CORS_ORIGINS?: string;
}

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
      "Authorization, Content-Type, X-Upload-Token, X-Media-Token";
    base["Access-Control-Expose-Headers"] = "Retry-After, Content-Type";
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

async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function buildService(env: Env): MuseumApiService {
  return new MuseumApiService({
    repo: new D1MuseumRepository(env.MUSEUM_DB),
    objects: new KvPrivateObjectStore(env.MUSEUM_MEDIA_KV),
    signingSecret: env.API_SIGNING_SECRET,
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
      return jsonResponse(
        200,
        {
          ok: true,
          service: "museum-api-edge",
          version: "0.2.0",
          contractVersion: SchemaVersionSchema.parse("1.0.0"),
          phase: 5,
          storage: "cloudflare-d1-kv-private",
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

    // POST /api/museums
    if (method === "POST" && path === "/api/museums") {
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.createMuseum(body, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/inspect
    if (method === "POST" && path === "/api/share/inspect") {
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.inspectShare(body, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/share/unlock
    if (method === "POST" && path === "/api/share/unlock") {
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.unlockShare(body, clientIp, baseUrl);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // PUT /api/media/upload/:uploadId
    const uploadMatch = /^\/api\/media\/upload\/([^/]+)$/.exec(path);
    if (method === "PUT" && uploadMatch) {
      const uploadId = decodeURIComponent(uploadMatch[1]!);
      const uploadToken = request.headers.get("X-Upload-Token");
      const declaredMime = request.headers.get("Content-Type")?.split(";")[0]?.trim();
      const rawBytes = new Uint8Array(await request.arrayBuffer());
      const res = await service.handleSignedUpload(
        uploadId,
        uploadToken,
        rawBytes,
        declaredMime,
        clientIp,
      );
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // GET /api/media/object/:objectKey
    const objMatch = /^\/api\/media\/object\/([^/]+)$/.exec(path);
    if (method === "GET" && objMatch) {
      const objectKey = decodeURIComponent(objMatch[1]!);
      const mediaToken = request.headers.get("X-Media-Token");
      const res = await service.downloadSignedMedia(objectKey, mediaToken, clientIp);
      if (res.status !== 200 || !res.bytes) {
        return jsonResponse(res.status, res.errorBody, baseHeaders, res.headers);
      }
      const headers = new Headers({
        "Content-Type": res.mimeType ?? "application/octet-stream",
        ...baseHeaders,
        ...(res.headers ?? {}),
      });
      return new Response(res.bytes, { status: 200, headers });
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
        const body = await readJsonBody(request);
        if (body === null) {
          return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
        }
        const res = await service.updateMuseum(museumId, authHeader, body);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
      if (method === "DELETE") {
        const res = await service.deleteMuseum(museumId, authHeader);
        return jsonResponse(res.status, res.body, baseHeaders, res.headers);
      }
    }

    // POST /api/museums/:museumId/media/upload-url
    const uploadUrlMatch = /^\/api\/museums\/([^/]+)\/media\/upload-url$/.exec(path);
    if (method === "POST" && uploadUrlMatch) {
      const museumId = decodeURIComponent(uploadUrlMatch[1]!);
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.requestUploadUrl(museumId, authHeader, body, clientIp, baseUrl);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/media/:mediaId/finalize
    const finalizeMatch = /^\/api\/museums\/([^/]+)\/media\/([^/]+)\/finalize$/.exec(path);
    if (method === "POST" && finalizeMatch) {
      const museumId = decodeURIComponent(finalizeMatch[1]!);
      const mediaId = decodeURIComponent(finalizeMatch[2]!);
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.finalizeMedia(museumId, mediaId, authHeader, body);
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
      const body = await readJsonBody(request);
      if (body === null) {
        return jsonResponse(400, { ok: false, code: "INVALID_JSON", message: "Malformed JSON." }, baseHeaders);
      }
      const res = await service.upsertShareLink(museumId, authHeader, body, clientIp);
      return jsonResponse(res.status, res.body, baseHeaders, res.headers);
    }

    // POST /api/museums/:museumId/share/revoke
    const revokeMatch = /^\/api\/museums\/([^/]+)\/share\/revoke$/.exec(path);
    if (method === "POST" && revokeMatch) {
      const museumId = decodeURIComponent(revokeMatch[1]!);
      const res = await service.revokeShareLink(museumId, authHeader);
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
