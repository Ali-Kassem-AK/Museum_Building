import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { SHARE_MEDIA_COOKIE_NAME, SchemaVersionSchema } from "@our-museum/shared";
import { generateId } from "./core/crypto.js";
import {
  MemoryMuseumRepository,
  MemoryPrivateObjectStore,
  type AuthSessionContext,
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
  "audio/aac",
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
  sessionResolver?: (req: FastifyRequest) => Promise<AuthSessionContext | null> | AuthSessionContext | null;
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
  const resolveSession = options.sessionResolver ?? (async () => null);

  const service = new MuseumApiService({
    repo,
    objects,
    signingSecret,
    realtimeTicketSecret,
    ...(options.realtimeAdmin ? { realtimeAdmin: options.realtimeAdmin } : {}),
    livekit,
    aiProvider,
    aiMetrics,
    ...(options.nowFn ? { nowFn: options.nowFn } : {}),
  });

  const app = Fastify({
    logger:
      process.env.NODE_ENV === "test"
        ? false
        : {
            redact: [
              "req.headers.cookie",
              "req.headers['x-csrf-token']",
              "req.headers['x-upload-token']",
              "req.headers['x-media-token']",
            ],
          },
    bodyLimit: 25 * 1024 * 1024,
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
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "X-CSRF-Token",
      "X-Requested-With",
      "X-Upload-Token",
      "X-Media-Token",
      "Range",
    ],
    exposedHeaders: ["Retry-After", "Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"],
    credentials: true,
  });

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
    if (!reply.getHeader("Cache-Control")) {
      reply.header("Cache-Control", "no-store");
    }
    return payload;
  });

  const requireSession = async (req: FastifyRequest) => {
    const s = await resolveSession(req);
    return s;
  };

  const MAX_AI_JSON_BYTES = 16 * 1024;
  const MAX_MUSEUM_JSON_BYTES = 2 * 1024 * 1024;
  const MAX_CONTROL_JSON_BYTES = 64 * 1024;

  app.get("/robots.txt", async (_req, reply) => {
    reply.type("text/plain");
    return "User-agent: *\nDisallow: /\n";
  });

  app.get("/health", async () => ({
    ok: true,
    service: "museum-api",
    version: "0.8.0",
    contractVersion: SchemaVersionSchema.parse("1.0.0"),
    uptimeSec: Math.round((Date.now() - startedAt) / 100) / 10,
    phase: 12,
    aiConfigured: aiProvider.isConfigured,
    aiModel: aiProvider.model,
  }));

  app.post("/api/ai/recommend", { bodyLimit: MAX_AI_JSON_BYTES }, async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.recommendMuseum(req.body, session, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.get("/api/museums", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.listOwnedMuseums(session, getRequestBaseUrl(req, options.publicBaseUrl));
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/museums", { bodyLimit: MAX_MUSEUM_JSON_BYTES }, async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.createMuseum(req.body, session, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.get("/api/shared-museums", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.listSharedMuseums(session, getRequestBaseUrl(req, options.publicBaseUrl));
    return reply.code(res.status).send(res.body);
  });

  app.delete<{ Params: { museumId: string } }>("/api/shared-museums/:museumId", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.leaveSharedMuseum(req.params.museumId, session);
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.getMuseumForUser(
      req.params.museumId,
      session,
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    return reply.code(res.status).send(res.body);
  });

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId",
    { bodyLimit: MAX_MUSEUM_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.updateMuseum(req.params.museumId, session, req.body);
      return reply.code(res.status).send(res.body);
    },
  );

  app.patch<{ Params: { museumId: string } }>(
    "/api/museums/:museumId",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.renameMuseum(req.params.museumId, session, req.body);
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string } }>("/api/museums/:museumId", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.deleteMuseum(req.params.museumId, session);
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/media/upload-url",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.requestUploadUrl(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { uploadId: string } }>("/api/media/upload/:uploadId", async (req, reply) => {
    const rawBuf = Buffer.isBuffer(req.body)
      ? new Uint8Array(req.body.buffer, req.body.byteOffset, req.body.byteLength)
      : new Uint8Array(0);
    const token = (req.headers["x-upload-token"] as string | undefined) ?? undefined;
    const declaredMime = req.headers["content-type"]?.split(";")[0]?.trim();
    const res = await service.handleSignedUpload(
      req.params.uploadId,
      token,
      rawBuf,
      declaredMime,
      req.ip || "local",
    );
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string; mediaId: string } }>(
    "/api/museums/:museumId/media/:mediaId/finalize",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.finalizeMedia(
        req.params.museumId,
        req.params.mediaId,
        session,
        req.body,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; mediaId: string } }>(
    "/api/museums/:museumId/media/:mediaId",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.deleteMedia(req.params.museumId, req.params.mediaId, session);
      return reply.code(res.status).send(res.body);
    },
  );

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId/people", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.listMuseumPeople(req.params.museumId, session);
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/invitations",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.createMuseumInvitation(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; invitationId: string } }>(
    "/api/museums/:museumId/invitations/:invitationId",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.revokeMuseumInvitation(
        req.params.museumId,
        req.params.invitationId,
        session,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.post("/api/invitations/inspect", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.inspectInvitation(req.body, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/invitations/accept", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.acceptInvitation(req.body, session, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.get<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/share-links",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.listShareLinks(req.params.museumId, session);
      return reply.code(res.status).send(res.body);
    },
  );

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/share-links",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.createShareLink(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; linkId: string } }>(
    "/api/museums/:museumId/share-links/:linkId",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.revokeShareLinkById(req.params.museumId, req.params.linkId, session);
      return reply.code(res.status).send(res.body);
    },
  );

  app.post("/api/share/open", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.openShareLink(
      req.body,
      req.ip || "local",
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    if (res.setCookies && res.setCookies.length > 0) {
      reply.header("Set-Cookie", res.setCookies);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/music", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.getMuseumMusicForShare(
      req.body,
      req.ip || "local",
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    if (res.setCookies && res.setCookies.length > 0) {
      reply.header("Set-Cookie", res.setCookies);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/media-cookie/renew", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.renewShareMediaCookie(
      req.body,
      req.ip || "local",
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    if (res.setCookies && res.setCookies.length > 0) {
      reply.header("Set-Cookie", res.setCookies);
    }
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/realtime-ticket", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.issueShareRealtimeTicket(req.body, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/voice-ticket", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.issueShareVoiceTicket(req.body, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/guestbook", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.submitShareGuestbookEntry(req.body, req.ip || "local");
    return reply.code(res.status).send(res.body);
  });

  app.post("/api/share/guestbook/list", { bodyLimit: MAX_CONTROL_JSON_BYTES }, async (req, reply) => {
    const res = await service.listShareGuestbookEntries(req.body);
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/realtime/ticket",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.issueUserRealtimeTicket(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/voice/ticket",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.issueUserVoiceTicket(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.get<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/guestbook",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.listUserGuestbookEntries(req.params.museumId, session);
      return reply.code(res.status).send(res.body);
    },
  );

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/guestbook",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.submitUserGuestbookEntry(
        req.params.museumId,
        session,
        req.body,
        req.ip || "local",
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; entryId: string } }>(
    "/api/museums/:museumId/guestbook/:entryId",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.deleteOwnerGuestbookEntry(
        req.params.museumId,
        req.params.entryId,
        session,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/settings",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.updateOwnerMuseumSettings(req.params.museumId, session, req.body);
      return reply.code(res.status).send(res.body);
    },
  );

  app.get<{ Params: { museumId: string } }>("/api/museums/:museumId/music", async (req, reply) => {
    const session = await requireSession(req);
    if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
    const res = await service.getMuseumMusicForUser(
      req.params.museumId,
      session,
      getRequestBaseUrl(req, options.publicBaseUrl),
    );
    return reply.code(res.status).send(res.body);
  });

  app.post<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/music/songs",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.createMuseumSong(
        req.params.museumId,
        session,
        req.body,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.patch<{ Params: { museumId: string; songId: string } }>(
    "/api/museums/:museumId/music/songs/:songId",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.renameMuseumSong(
        req.params.museumId,
        req.params.songId,
        session,
        req.body,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; songId: string } }>(
    "/api/museums/:museumId/music/songs/:songId",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.softDeleteMuseumSong(
        req.params.museumId,
        req.params.songId,
        session,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.post<{ Params: { museumId: string; songId: string } }>(
    "/api/museums/:museumId/music/songs/:songId/restore",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.restoreMuseumSong(
        req.params.museumId,
        req.params.songId,
        session,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.delete<{ Params: { museumId: string; songId: string } }>(
    "/api/museums/:museumId/music/songs/:songId/purge",
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.purgeSoftDeletedMuseumSong(
        req.params.museumId,
        req.params.songId,
        session,
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/music/reorder",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.reorderMuseumSongs(
        req.params.museumId,
        session,
        req.body,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.put<{ Params: { museumId: string } }>(
    "/api/museums/:museumId/music/settings",
    { bodyLimit: MAX_CONTROL_JSON_BYTES },
    async (req, reply) => {
      const session = await requireSession(req);
      if (!session) return reply.code(401).send({ ok: false, code: "UNAUTHORIZED" });
      const res = await service.updateMuseumMusicSettings(
        req.params.museumId,
        session,
        req.body,
        getRequestBaseUrl(req, options.publicBaseUrl),
      );
      return reply.code(res.status).send(res.body);
    },
  );

  app.get<{ Params: { objectKey: string } }>(
    "/api/media/object/:objectKey",
    async (req, reply) => {
      const session = await requireSession(req);
      const token = (req.headers["x-media-token"] as string | undefined) ?? undefined;
      const rawCookie = (req.headers.cookie as string | undefined) ?? "";
      const shareCookieMatch = new RegExp(`(?:^|;\\s*)${SHARE_MEDIA_COOKIE_NAME}=([^;]+)`).exec(rawCookie);
      const shareMediaCookie = shareCookieMatch ? decodeURIComponent(shareCookieMatch[1]!) : undefined;
      const rangeHeader = (req.headers.range as string | undefined) ?? undefined;
      const res = await service.downloadMediaObject(req.params.objectKey, {
        session,
        mediaToken: token,
        shareMediaCookie,
        clientIp: req.ip || "local",
        rangeHeader,
      });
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
