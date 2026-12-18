import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { SchemaVersionSchema } from "@our-museum/shared";

const DEFAULT_ORIGINS = [
  "https://aliiis-museum-web.static.hf.space",
  "https://aliiis-museum-web.hf.space",
  "http://localhost:5173",
  "http://localhost:7860",
];

export function parseAllowedOrigins(raw = process.env.CORS_ORIGINS): string[] {
  if (!raw || !raw.trim()) return DEFAULT_ORIGINS;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");
}

export async function buildApp(): Promise<FastifyInstance> {
  const startedAt = Date.now();
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });
  const allowedOrigins = parseAllowedOrigins();

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  });

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("X-Robots-Tag", "noindex, nofollow");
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
      version: "0.1.0",
      contractVersion: SchemaVersionSchema.parse("1.0.0"),
      uptimeSec: Math.round((Date.now() - startedAt) / 100) / 10,
    };
  });

  return app;
}
