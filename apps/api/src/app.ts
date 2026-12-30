import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { SchemaVersionSchema, type StorageBudgetPolicyInput } from "@our-museum/shared";
import { generateId } from "./core/crypto.js";
import {
  MemoryMuseumRepository,
  MemoryPrivateObjectStore,
  type MuseumRepository,
  type PrivateObjectStore,
} from "./core/ports.js";
import {
  AiRecommendationMetrics,
  GroqRecommendationProvider,
  isAiDisabledFlag,
  type AiRecommendationProviderPort,
} from "./core/aiRecommendations.js";
import { LiveKitCloudService, type LiveKitServicePort } from "./core/livekit.js";
import { MuseumApiService, type RealtimeRoomAdminPort } from "./core/service.js";

const DEFAULT_ORIGINS = [
  "https://aliiis-museum-web.static.hf.space",
  "https://aliiis-museum-web.hf.space",
  "http://localhost:5173",
  "http://localhost:7860",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:7860",
];

const BINARY_CONTENT_TYPES = [
  "application/octet-stream",
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "text/plain",
];

export function parseAllowedOrigins(raw = process.env.CORS_ORIGINS): string[] {
  if (!raw || !raw.trim()) return DEFAULT_ORIGINS;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");
}

export interface BuildAppOptions {
  repo?: MuseumRepository;
  objects?: PrivateObjectStore;
  signingSecret?: string;
  realtimeTicketSecret?: string;
  realtimeAdmin?: RealtimeRoomAdminPort;
  livekit?: LiveKitServicePort;
  aiProvider?: AiRecommendationProviderPort;
  aiMetrics?: AiRecommendationMetrics;
  storagePolicy?: StorageBudgetPolicyInput;
  nowFn?: () => number;
  allowedOrigins?: string[];
  publicBaseUrl?: string;
}

function getRequestBaseUrl(req: FastifyRequest, override?: string): string {
  if (override) return override.replace(/\/+$/, "");
  const proto = (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol ?? "http";
  const host = req.headers.host ?? "localhost:7860";
  return `${proto}://${host}`;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const startedAt = Date.now();
  const repo = options.repo ?? new MemoryMuseumRepository();
  const objects = options.objects ?? new MemoryPrivateObjectStore();
  const signingSecret =
    options.signingSecret ??
    process.env.API_SIGNING_SECRET ??
    `dev_${generateId("secret", 24)}`;

  const realtimeTicketSecret =
    options.realtimeTicketSecret ?? process.env.REALTIME_TICKET_SECRET ?? signingSecret;
  const livekit =
    options.livekit ??
    new LiveKitCloudService({
      url: process.env.LIVEKIT_URL,
      apiKey: process.env.LIVEKIT_API_KEY,
      apiSecret: process.env.LIVEKIT_API_SECRET,
    });
  const aiProvider =
    options.aiProvider ??
    new GroqRecommendationProvider({
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL,
      disabled: isAiDisabledFlag(process.env.AI_DISABLED),
    });
  const aiMetrics = options.aiMetrics ?? new AiRecommendationMetrics();

  const service = new MuseumApiService({
    repo,
    objects,
    signingSecret,
    realtimeTicketSecret,
    ...(options.realtimeAdmin ? { realtimeAdmin: options.realtimeAdmin } : {}),
    livekit,
    aiProvider,
    aiMetrics,
    ...(options.storagePolicy ? { storagePolicy: options.storagePolicy } : {}),
    ...(options.nowFn ? { nowFn: options.nowFn } : {}),
  });

  const app = Fastify({
    // Redact authorization & token headers if logging is enabled; never log bodies or tokens
    logger:
      process.env.NODE_ENV === "test"
        ? false
        : {
            redact: [
              "req.headers.authorization",
              "req.headers['x-upload-token']",
              "req.headers['x-media-token']",
              "req.headers['x-share-token']",
            ],
          },
    bodyLimit: 25 * 1024 * 1024, // 25 MiB
  });

  const allowedOrigins = options.allowedOrigins ?? parseAllowedOrigins();

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "X-Upload-Token",
      "X-Media-Token",
      "Range",
    ],
    exposedHeaders: ["Retry-After", "Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"],
    credentials: false,
  });

  // Accept raw binary payloads for signed media upload validation
  for (const ct of BINARY_CONTENT_TYPES) {
    app.addContentTypeParser(ct, { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });
  }

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("X-Robots-Tag", "noindex, nofollow");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    if (!reply.getHeader("Cache-Control")) {
      reply.header("Cache-Control", "no-store");
    }
    return payload;
  });

  app.get("/robots.txt", async (_req, reply) => {
    reply.type("text/plain");
    return "User-agent: *\nDisallow: /\n";
  });

  app.get("/health", async () => {
    return {
      ok: true,
      service: "museum-api",
      version: "0.5.0",
      contractVersion: SchemaVersionSchema.parse("1.0.0"),
      uptimeSec: Math.round((Date.now() - startedAt) / 100) / 10,
      phase: 8,
      aiConfigured: aiProvider.isConfigured,
      aiModel: aiProvider.model,
    };
  });

  // ── Shared Storage Budget Summary & Resumable Upload Routes ────────────────
  app.get("/api/storage/summary", async (req, reply) => {
    const res = await service.getPublicStorageSummary(req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId/storage", async (req, reply) => {
    const res = await service.getOwnerMuseumStorage(
      req.params.museumId,
      req.headers.authorization,
    );
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/media/status",
    async (req, reply) => {
      const res = await service.getOwnerMuseumMediaStatus(
        req.params.museumId,
        req.headers.authorization,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; uploadId: string } }>(
    "/api/museums/:museumId/media/upload/:uploadId",
    async (req, reply) => {
      const res = await service.cancelUploadReservation(
        req.params.museumId,
        req.params.uploadId,
        req.headers.authorization,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  // ── Phase 8 AI Recommendations Route ────────────────────────────────────────
  const MAX_AI_JSON_BYTES = 16 * 1024;
  app.post("/api/ai/recommend", { bodyLimit: MAX_AI_JSON_BYTES }, async (req, reply) => {
    const res = await service.recommendMuseum(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  // ── Creator (Owner) Routes ──────────────────────────────────────────────────
  const MAX_MUSEUM_JSON_BYTES = 2 * 1024 * 1024;
  const MAX_CONTROL_JSON_BYTES = 64 * 1024;

  app.post("/api/museums", { bodyLimit: MAX_MUSEUM_JSON_BYTES }, async (req, reply) => {
    const res = await service.createMuseum(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId", async (req, reply) => {
    const res = await service.getOwnerMuseum(
      req.params.museumId,
      req.headers.authorization,
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    return reply.code(res.status).send(res.body);
  });

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId",
    { bodyLimit: MAX_MUSEUM_JSON_BYTES },
    async (req, reply) => {
      const res = await service.updateMuseum(
        req.params.museumId,
        req.headers.authorization,
        req.body,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string } }>("/api/museums/:museumId", async (req, reply) => {
    const res = await service.deleteMuseum(req.params.museumId, req.headers.authorization);
    return reply.code(res.status).send(res.body);
  });

  // ── Signed Media Upload & Lifecycle Routes ──────────────────────────────────
  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/media/upload-url",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.requestUploadUrl(
        req.params.museumId,
        req.headers.authorization,
        req.body,
        req.ip || "local",
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { uploadId: string } }>("/api/media/upload/:uploadId", async (req, reply) => {
    const rawBuf = Buffer.isBuffer(req.body)
      ? new Uint8Array(req.body.buffer, req.body.byteOffset, req.body.byteLength)
      : new Uint8Array(0);
    const token =
      (req.headers["x-upload-token"] as string | undefined) ?? undefined;
    const declaredMime = req.headers["content-type"]?.split(";")[0]?.trim();
    const res = await service.handleSignedUpload(
      req.params.uploadId,
      token,
      rawBuf,
      declaredMime,
      req.ip || "local",
    );
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string; mediaId: string } }>(
    "/api/museums/:museumId/media/:mediaId/finalize",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.finalizeMedia(
        req.params.museumId,
        req.params.mediaId,
        req.headers.authorization,
        req.body,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; mediaId: string } }>(
    "/api/museums/:museumId/media/:mediaId",
    async (req, reply) => {
      const res = await service.deleteMedia(
        req.params.museumId,
        req.params.mediaId,
        req.headers.authorization,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  // ── Share Link Management (Owner) ───────────────────────────────────────────
  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/share",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.upsertShareLink(
        req.params.museumId,
        req.headers.authorization,
        req.body,
        req.ip || "local",
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(res.status).send(res.body);
    },
  );

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/share/revoke",
    async (req, reply) => {
      const res = await service.revokeShareLink(req.params.museumId, req.headers.authorization);
      return reply.code(res.status).send(res.body);
    },
  );

  // ── Guest Read-Only Share Routes (tokens sent in POST body, never URL/query) ─
  app.post("/api/share/inspect", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.inspectShare(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/unlock", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.unlockShare(
      req.body,
      req.ip || "local",
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  // ── Phase 6 Authenticated Realtime & LiveKit Voice Tickets ──────────────────
  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/realtime/ticket",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.issueOwnerRealtimeTicket(
        req.params.museumId,
        req.headers.authorization,
        req.body,
        req.ip || "local",
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(res.status).send(res.body);
    },
  );

  app.post("/api/share/realtime-ticket", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.issueGuestRealtimeTicket(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/voice/ticket",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.issueOwnerVoiceTicket(
        req.params.museumId,
        req.headers.authorization,
        req.body,
        req.ip || "local",
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(res.status).send(res.body);
    },
  );

  app.post("/api/share/voice-ticket", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.issueGuestVoiceTicket(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  // ── Phase 7 Persistent Guestbook & Settings Routes ──────────────────────────
  app.post("/api/share/guestbook", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.submitGuestGuestbookEntry(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/guestbook/list", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.listGuestGuestbookEntries(req.body, req.ip || "local");
    if (res.headers) {
      for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
    }
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId/guestbook", async (req, reply) => {
    const res = await service.listOwnerGuestbookEntries(req.params.museumId, req.headers.authorization);
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/guestbook",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.submitOwnerGuestbookEntry(
        req.params.museumId,
        req.headers.authorization,
        req.body,
        req.ip || "local",
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; entryId: string } }>(
    "/api/museums/:museumId/guestbook/:entryId",
    async (req, reply) => {
      const res = await service.deleteOwnerGuestbookEntry(
        req.params.museumId,
        req.params.entryId,
        req.headers.authorization,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/settings",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const res = await service.updateOwnerMuseumSettings(
        req.params.museumId,
        req.headers.authorization,
        req.body,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  // ── Private Signed Media Download Route (header-authorized + Range/chunk streaming) ─
  app.get<{ Params: { objectKey: string } }>(
    "/api/media/object/:objectKey",
    async (req, reply) => {
      const token = (req.headers["x-media-token"] as string | undefined) ?? undefined;
      const rangeHeader = (req.headers.range as string | undefined) ?? undefined;
      const res = await service.downloadSignedMedia(
        req.params.objectKey,
        token,
        req.ip || "local",
        rangeHeader,
      );
      if (res.headers) {
        for (const [k, v] of Object.entries(res.headers)) reply.header(k, v);
      }
      if ((res.status !== 200 && res.status !== 206) || (!res.bytes && !res.stream)) {
        return reply.code(res.status).send(res.errorBody);
      }
      reply.type(res.mimeType ?? "application/octet-stream");
      if (res.stream) {
        const reader = res.stream.getReader();
        const chunks: Uint8Array[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(value);
        }
        return reply.code(res.status).send(Buffer.concat(chunks));
      }
      return reply.code(res.status).send(Buffer.from(res.bytes!));
    },
  );

  return app;
}
