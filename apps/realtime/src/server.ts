import http from "node:http";
import express from "express";
import cors from "cors";
import colyseus, { type Server as ColyseusServer } from "colyseus";
import wsTransport from "@colyseus/ws-transport";
const { Server, matchMaker } = colyseus;
const { WebSocketTransport } = wsTransport;
import { SchemaVersionSchema } from "@our-museum/shared";
import { SpikeRoom } from "./rooms/SpikeRoom.js";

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

export interface RealtimeServerHandle {
  httpServer: http.Server;
  gameServer: ColyseusServer;
  port: number;
  close: () => Promise<void>;
}

export async function createRealtimeServer(port = 7860): Promise<RealtimeServerHandle> {
  const startedAt = Date.now();
  const allowedOrigins = parseAllowedOrigins();
  const app = express();
  app.set("trust proxy", 1);

  app.use((_req, res, next) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      methods: ["GET", "POST", "OPTIONS"],
    }),
  );

  app.use(express.json());

  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nDisallow: /\n");
  });

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      service: "museum-realtime",
      version: "0.1.0",
      contractVersion: SchemaVersionSchema.parse("1.0.0"),
      uptimeSec: Math.round((Date.now() - startedAt) / 100) / 10,
    });
  });

  // Explicit CORS allow-list for Colyseus matchmaking endpoints
  matchMaker.controller.getCorsHeaders = (req: http.IncomingMessage) => {
    const reqOrigin = req.headers.origin;
    const headers: Record<string, string> = {
      "X-Robots-Tag": "noindex, nofollow",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Origin, X-Requested-With, Content-Type, Accept",
    };
    if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
      headers["Access-Control-Allow-Origin"] = reqOrigin;
      headers["Vary"] = "Origin";
    }
    return headers;
  };

  const httpServer = http.createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 15000,
      pingMaxRetries: 3,
    }),
  });

  gameServer.define("spike", SpikeRoom).filterBy(["roomCode"]);

  await gameServer.listen(port, "0.0.0.0");
  const addr = httpServer.address();
  const boundPort = typeof addr === "object" && addr ? addr.port : port;

  return {
    httpServer,
    gameServer,
    port: boundPort,
    close: async () => {
      await gameServer.gracefullyShutdown(false);
    },
  };
}
