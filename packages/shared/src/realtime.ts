import { z } from "zod";

export const REALTIME_MAX_PLAYERS = 2;
export const REALTIME_MIN_MOVE_INTERVAL_MS = 55; // ~15-18 Hz sustained movement cap
export const REALTIME_MOVE_RATE_LIMIT_HZ = 18;
export const REALTIME_MOVE_BURST_CAPACITY = 3; // Absorbs jittered 15 Hz packet clumping without dropping valid moves
export const REALTIME_RECONNECT_GRACE_MS = 60_000;
export const REALTIME_STALE_SOCKET_TIMEOUT_MS = 20_000; // Live clients ping every 2s; >20s silent sockets are zombies

export const REALTIME_ROOM_BOUNDS = {
  minX: -6.2,
  maxX: 6.2,
  minZ: -4.2,
  maxZ: 4.2,
} as const;

export const REALTIME_PROTOCOL_BOUNDS = {
  minX: -6.5,
  maxX: 6.5,
  minZ: -4.5,
  maxZ: 4.5,
} as const;

export const RealtimeRoomCodeSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/);

export const RealtimePlayerIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const RealtimeMoveMessageSchema = z
  .object({
    type: z.literal("move"),
    x: z.number().finite().min(REALTIME_PROTOCOL_BOUNDS.minX).max(REALTIME_PROTOCOL_BOUNDS.maxX),
    z: z.number().finite().min(REALTIME_PROTOCOL_BOUNDS.minZ).max(REALTIME_PROTOCOL_BOUNDS.maxZ),
    rotY: z.number().finite().min(-360).max(360).optional(),
    seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();

export const RealtimeRttPingMessageSchema = z
  .object({
    type: z.literal("rtt_ping"),
    t: z.number().finite(),
  })
  .strict();

export const RealtimeIncomingMessageSchema = z.discriminatedUnion("type", [
  RealtimeMoveMessageSchema,
  RealtimeRttPingMessageSchema,
]);

export type RealtimeRole = "host" | "guest";
export type RealtimeMoveMessage = z.infer<typeof RealtimeMoveMessageSchema>;
export type RealtimeIncomingMessage = z.infer<typeof RealtimeIncomingMessageSchema>;

export interface RealtimePlayerSnapshot {
  id: string;
  role: RealtimeRole;
  color: string;
  x: number;
  z: number;
  rotY: number;
  /** Monotonic movement sequence number last applied by the server for this player. */
  lastAckSeq?: number;
}

export type RealtimeServerMessage =
  | {
      type: "welcome";
      roomCode: string;
      selfId: string;
      role: RealtimeRole;
      restored: boolean;
      serverTime?: number;
      players: RealtimePlayerSnapshot[];
    }
  | {
      type: "state";
      roomCode: string;
      serverTime?: number;
      players: RealtimePlayerSnapshot[];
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
