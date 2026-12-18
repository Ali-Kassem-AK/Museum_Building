import { z } from "zod";

export const MAX_PLAYERS = 2;
export const MIN_MOVE_INTERVAL_MS = 55; // Caps updates at ~15–18 Hz (target 15 Hz)
export const RECONNECT_GRACE_MS = 60_000;

export const RoomCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/);

export const PlayerIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const MoveMessageSchema = z
  .object({
    type: z.literal("move"),
    x: z.number().finite().min(-6.5).max(6.5),
    z: z.number().finite().min(-4.5).max(4.5),
    rotY: z.number().finite().min(-360).max(360).optional(),
  })
  .strict();

export const RttPingMessageSchema = z
  .object({
    type: z.literal("rtt_ping"),
    t: z.number().finite(),
  })
  .strict();

export const IncomingMessageSchema = z.discriminatedUnion("type", [
  MoveMessageSchema,
  RttPingMessageSchema,
]);

export type IncomingMessage = z.infer<typeof IncomingMessageSchema>;

export interface PlayerAttachment {
  roomCode: string;
  playerId: string;
  role: "host" | "guest";
  color: string;
  x: number;
  z: number;
  rotY: number;
  lastMoveAt: number;
}

export interface PublicPlayerState {
  id: string;
  role: "host" | "guest";
  color: string;
  x: number;
  z: number;
  rotY: number;
}

export type ServerMessage =
  | {
      type: "welcome";
      roomCode: string;
      selfId: string;
      role: "host" | "guest";
      restored: boolean;
      players: PublicPlayerState[];
    }
  | {
      type: "state";
      roomCode: string;
      players: PublicPlayerState[];
    }
  | {
      type: "rtt_pong";
      t: number;
      serverTime: number;
    }
  | {
      type: "error";
      code: "room_full" | "invalid_message";
      message: string;
    };

export const DEFAULT_ALLOWED_ORIGINS = [
  "https://aliiis-museum-web.static.hf.space",
  "https://aliiis-museum-web.hf.space",
  "http://localhost:5173",
  "http://localhost:7860",
];

export function parseAllowedOrigins(raw?: string): string[] {
  if (!raw || !raw.trim()) return DEFAULT_ALLOWED_ORIGINS;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*");
}

/**
 * Validates HTTP requests (such as GET /health and OPTIONS).
 * Allows requests without an Origin header (e.g., health probes) and exact allow-listed origins.
 */
export function isHttpOriginAllowed(
  origin: string | null,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

/**
 * Validates browser WebSocket upgrade requests (/ws).
 * Rejects BOTH missing Origin headers and unapproved Origin headers (HTTP 403).
 *
 * SECURITY NOTE: Origin validation is NOT authentication — a custom non-browser client can
 * spoof an Origin header. This Phase 0 realtime Worker is a public testing prototype, not a
 * secured private museum (signed room tokens arrive in Phase 5/6).
 */
export function isWebSocketOriginAllowed(
  origin: string | null,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return false;
  return allowedOrigins.includes(origin);
}

/** @deprecated Prefer isWebSocketOriginAllowed for /ws and isHttpOriginAllowed for HTTP */
export const isOriginAllowed = isWebSocketOriginAllowed;

export function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: readonly string[],
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Robots-Tag": "noindex, nofollow",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}
