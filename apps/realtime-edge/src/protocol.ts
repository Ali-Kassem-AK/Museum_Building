import {
  REALTIME_MAX_PLAYERS,
  REALTIME_MIN_MOVE_INTERVAL_MS,
  REALTIME_MOVE_BURST_CAPACITY,
  REALTIME_MOVE_RATE_LIMIT_HZ,
  REALTIME_RECONNECT_GRACE_MS,
  REALTIME_STALE_SOCKET_TIMEOUT_MS,
  RealtimeIncomingMessageSchema,
  RealtimeMoveMessageSchema,
  RealtimePlayerIdSchema,
  RealtimeRoomCodeSchema,
  RealtimeRttPingMessageSchema,
  type RealtimeIncomingMessage,
  type RealtimePlayerSnapshot,
  type RealtimeRole,
  type RealtimeServerMessage,
} from "@our-museum/shared";

export const MAX_PLAYERS = REALTIME_MAX_PLAYERS;
export const MIN_MOVE_INTERVAL_MS = REALTIME_MIN_MOVE_INTERVAL_MS;
export const MOVE_RATE_LIMIT_HZ = REALTIME_MOVE_RATE_LIMIT_HZ;
export const MOVE_BURST_CAPACITY = REALTIME_MOVE_BURST_CAPACITY;
export const RECONNECT_GRACE_MS = REALTIME_RECONNECT_GRACE_MS;
export const STALE_SOCKET_TIMEOUT_MS = REALTIME_STALE_SOCKET_TIMEOUT_MS;

export const RoomCodeSchema = RealtimeRoomCodeSchema;
export const PlayerIdSchema = RealtimePlayerIdSchema;
export const MoveMessageSchema = RealtimeMoveMessageSchema;
export const RttPingMessageSchema = RealtimeRttPingMessageSchema;
export const IncomingMessageSchema = RealtimeIncomingMessageSchema;

export type IncomingMessage = RealtimeIncomingMessage;
export type PublicPlayerState = RealtimePlayerSnapshot & { lastAckSeq: number };
export type ServerMessage = RealtimeServerMessage;

export interface PlayerAttachment {
  roomCode: string;
  playerId: string;
  role: RealtimeRole;
  color: string;
  x: number;
  z: number;
  rotY: number;
  lastMoveAt: number;
  lastSeenAt: number;
  lastSeq: number;
  moveTokens: number;
}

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
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}
