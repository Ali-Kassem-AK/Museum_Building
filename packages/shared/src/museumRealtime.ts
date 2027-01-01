import { z } from "zod";
import { AvatarAppearanceSchema, type AvatarAppearance } from "./avatar.js";
import {
  MusicRepeatModeSchema,
  MusicTicketConfigSchema,
  type MusicRoomState,
} from "./music.js";

/**
 * Phase 6 — Authenticated Private Museum Multiplayer Protocol (`@our-museum/shared`).
 *
 * Strictly separated from Phase 0 Spike B (`realtime.ts`) so existing Spike B tests
 * and diagnostics remain 100% intact while Phase 6 delivers museum-isolated, ticket-
 * authenticated, low-latency rooms over Cloudflare SQLite Durable Objects.
 *
 * Scalability & Latency Architecture:
 * - Default room capacity is 2 (`MUSEUM_RT_MAX_PLAYERS = 2`), configurable up to 32 via signed
 *   backend tickets (`maxPlayers` + unique `participantId`) with zero protocol rewrite.
 * - Compact hot-path `pose` (<= 3 players, 0 ms immediate relay, zero self-echo) and coalesced
 *   30 Hz `poses` batches (> 3 players, O(N) single-pass JSON serialization).
 * - Angle values are canonicalized to `[-180, 180)` so continuous turning can never trigger
 *   validation rejections or avatar freezes.
 */

export const MUSEUM_RT_MAX_PLAYERS = 2;
export const MUSEUM_RT_MAX_PLAYERS_LIMIT = 32;
export const MUSEUM_RT_BATCH_THRESHOLD_PLAYERS = 3;
export const MUSEUM_RT_BATCH_INTERVAL_MS = 33; // ~30 Hz coalesced server tick when > 3 players are present
export const MUSEUM_RT_MOVE_HZ_LIMIT = 26;
export const MUSEUM_RT_MOVE_BURST = 8;
export const MUSEUM_RT_MIN_MOVE_INTERVAL_MS = 20;
export const MUSEUM_RT_TRANSITION_MIN_INTERVAL_MS = 20; // Immediate flush on stop/start/cameraMode/sharp turn
export const MUSEUM_RT_SEND_INTERVAL_MS = 83; // ~12 Hz steady-state while actively moving (0 Hz when stationary)
export const MUSEUM_RT_MAX_SPEED_MPS = 9.5; // Generous margin above 5.0 m/s sprint to allow jitter without enabling teleports
export const MUSEUM_RT_RECONNECT_GRACE_MS = 60_000;
export const MUSEUM_RT_STALE_SOCKET_TIMEOUT_MS = 25_000;
export const MUSEUM_RT_AUTH_TIMEOUT_MS = 5_000;
export const MUSEUM_RT_TICKET_TTL_MS = 60_000;
export const MUSEUM_RT_MAX_FRAME_BYTES = 2_048;

export const MUSEUM_RT_CHAT_MAX_LENGTH = 280;
export const MUSEUM_RT_CHAT_WINDOW_MS = 10_000;
export const MUSEUM_RT_CHAT_MAX_PER_WINDOW = 6;
export const MUSEUM_RT_EMOTE_COOLDOWN_MS = 1_000;
export const MUSEUM_RT_HEART_COOLDOWN_MS = 400;
export const MUSEUM_RT_POINTER_COOLDOWN_MS = 350;
export const MUSEUM_RT_PROFILE_MAX_BYTES = 1_024;
export const MUSEUM_RT_PROFILE_COOLDOWN_MS = 2_000;
export const MUSEUM_RT_DISPLAY_NAME_MAX = 32;

// Phase 9 — Synchronized emote durations & Hold hands server-authoritative constants (Section 8)
export const MUSEUM_EMOTE_DURATIONS_MS = {
  wave: 2_200,
  heart: 2_400,
  happy: 1_600,
  dance: 12_000,
  sit: 0, // 0 = continuous until cancelled
} as const;

export const HOLD_HANDS_REQUEST_MAX_DIST_M = 1.6;
export const HOLD_HANDS_BREAK_DIST_M = 2.2;
export const HOLD_HANDS_BREAK_GRACE_MS = 800;
export const HOLD_HANDS_EXPIRE_MS = 15_000;
export const HOLD_HANDS_RATE_WINDOW_MS = 30_000;
export const HOLD_HANDS_MAX_REQUESTS_PER_WINDOW = 3;

/**
 * Canonicalizes any finite angle in degrees into `[-180, 180)`.
 * Prevents unbounded angle growth from ever failing protocol validation.
 */
export function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/**
 * Returns the shortest signed angular difference (`toDeg - fromDeg`) in `[-180, 180)`.
 */
export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  if (!Number.isFinite(fromDeg) || !Number.isFinite(toDeg)) return 0;
  const delta = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  return Object.is(delta, -0) ? 0 : delta;
}

export const MuseumRealtimeRoleSchema = z.enum(["host", "guest"]);
export type MuseumRealtimeRole = z.infer<typeof MuseumRealtimeRoleSchema>;

export const MuseumParticipantIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const MuseumCharacterBaseSchema = z.enum(["female", "male"]);
export type MuseumCharacterBase = z.infer<typeof MuseumCharacterBaseSchema>;

export const MuseumCameraModeSchema = z.enum(["first", "third"]);
export type MuseumCameraMode = z.infer<typeof MuseumCameraModeSchema>;

export const MuseumAnimStateSchema = z.enum(["idle", "walk", "run"]);
export type MuseumAnimState = z.infer<typeof MuseumAnimStateSchema>;

export const MUSEUM_EMOTE_IDS = ["wave", "heart", "happy", "dance", "sit"] as const;
export const MuseumEmoteIdSchema = z.enum(MUSEUM_EMOTE_IDS);
export type MuseumEmoteId = z.infer<typeof MuseumEmoteIdSchema>;

export const MuseumRoomIdSchema = z
  .string()
  .trim()
  .min(4)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i]!;
    }
  }
  return out;
}

function hasForbiddenControlChars(input: string): boolean {
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export const MuseumDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MUSEUM_RT_DISPLAY_NAME_MAX)
  .transform((s) => stripControlChars(s));

export const MuseumBoundsSchema = z
  .object({
    minX: z.number().finite().min(-500).max(500),
    maxX: z.number().finite().min(-500).max(500),
    minZ: z.number().finite().min(-500).max(500),
    maxZ: z.number().finite().min(-500).max(500),
  })
  .strict()
  .refine((b) => b.maxX > b.minX && b.maxZ > b.minZ, "Bounds max must exceed min");
export type MuseumRealtimeBounds = z.infer<typeof MuseumBoundsSchema>;

/**
 * Signed short-lived ticket payload minted by `our-museum-api` and verified by `our-museum-realtime`.
 * Never sent in URLs; transmitted only in the initial WebSocket `auth` frame.
 */
export const MuseumRealtimeGrantTypeSchema = z.enum(["owner", "viewer", "share_link"]);
export type MuseumRealtimeGrantType = z.infer<typeof MuseumRealtimeGrantTypeSchema>;

export const MuseumRealtimeTicketPayloadSchema = z
  .object({
    kind: z.literal("rt_ticket"),
    jti: z.string().min(8).max(64),
    museumId: MuseumRoomIdSchema,
    role: MuseumRealtimeRoleSchema,
    /** Optional unique per-visitor identity for scalable >2-player rooms (defaults to `role`). */
    participantId: MuseumParticipantIdSchema.optional(),
    /** Scoped access grant metadata for targeted revocation when a share link or viewer is removed. */
    grantType: MuseumRealtimeGrantTypeSchema.optional(),
    grantId: z.string().min(1).max(128).optional(),
    /** Optional server-authoritative room capacity (defaults to 2; scalable up to 32). */
    maxPlayers: z.number().int().min(2).max(MUSEUM_RT_MAX_PLAYERS_LIMIT).optional(),
    displayName: z.string().min(1).max(MUSEUM_RT_DISPLAY_NAME_MAX),
    characterBase: MuseumCharacterBaseSchema,
    spawn: z
      .object({
        x: z.number().finite().min(-500).max(500),
        z: z.number().finite().min(-500).max(500),
        rotY: z.number().finite().min(-1e6).max(1e6).transform(normalizeAngleDeg),
      })
      .strict(),
    bounds: MuseumBoundsSchema,
    /** Valid artwork ids for server-side `point_artwork` validation (capped at 600). */
    artworkIds: z.array(z.string().min(1).max(64)).max(600),
    /** Authoritative initial music settings & track ids for the museum room. */
    musicConfig: MusicTicketConfigSchema.optional(),
    iat: z.number().int().positive(),
    exp: z.number().int().positive(),
  })
  .strict();
export type MuseumRealtimeTicketPayload = z.infer<typeof MuseumRealtimeTicketPayloadSchema>;

// --- Client -> Server Messages ---

export const MuseumRtAuthMessageSchema = z
  .object({
    type: z.literal("auth"),
    ticket: z.string().min(20).max(16_384),
    /** Optional client preference for avatar base & name; role/museumId are NEVER client-supplied. */
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
    /** Protocol version: 2 enables compact delta `pose`/`poses` updates with zero self-echo. */
    protocolVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  })
  .strict();

export const MuseumRtMoveMessageSchema = z
  .object({
    type: z.literal("move"),
    x: z.number().finite().min(-500).max(500),
    y: z.number().finite().min(-2).max(10).default(0),
    z: z.number().finite().min(-500).max(500),
    rotY: z.number().finite().min(-1e6).max(1e6).transform(normalizeAngleDeg),
    vx: z.number().finite().min(-20).max(20).optional(),
    vz: z.number().finite().min(-20).max(20).optional(),
    animState: MuseumAnimStateSchema,
    cameraMode: MuseumCameraModeSchema,
    seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    clientTime: z.number().finite().optional(),
  })
  .strict();

export const MuseumRtProfileMessageSchema = z
  .object({
    type: z.literal("profile"),
    characterBase: MuseumCharacterBaseSchema.optional(),
    displayName: MuseumDisplayNameSchema.optional(),
    cameraMode: MuseumCameraModeSchema.optional(),
    avatar: AvatarAppearanceSchema.optional(),
  })
  .strict();

export const MuseumRtChatMessageSchema = z
  .object({
    type: z.literal("chat"),
    text: z
      .string()
      .trim()
      .min(1)
      .max(MUSEUM_RT_CHAT_MAX_LENGTH)
      .refine((s) => !hasForbiddenControlChars(s), "Invalid control characters"),
  })
  .strict();

export const MuseumRtEmoteMessageSchema = z
  .object({
    type: z.literal("emote"),
    emoteId: MuseumEmoteIdSchema,
  })
  .strict();

export const MuseumRtEmoteCancelMessageSchema = z
  .object({
    type: z.literal("emote_cancel"),
  })
  .strict();

export const MuseumRtHoldRequestSchema = z
  .object({
    type: z.literal("hold_request"),
    losClear: z.boolean().optional(),
  })
  .strict();

export const MuseumRtHoldRespondSchema = z
  .object({
    type: z.literal("hold_respond"),
    requestId: z.string().trim().min(1).max(64),
    accept: z.boolean(),
    losClear: z.boolean().optional(),
  })
  .strict();

export const MuseumRtHoldCancelSchema = z
  .object({
    type: z.literal("hold_cancel"),
  })
  .strict();

export const MuseumRtHoldEndSchema = z
  .object({
    type: z.literal("hold_end"),
    reason: z.enum(["user", "wall_blocked"]).optional(),
  })
  .strict();

export const MuseumRtHeartMessageSchema = z
  .object({
    type: z.literal("heart"),
  })
  .strict();

export const MuseumRtFollowRequestSchema = z
  .object({
    type: z.literal("follow_request"),
    targetParticipantId: MuseumParticipantIdSchema.optional(),
  })
  .strict();

export const MuseumRtFollowRespondSchema = z
  .object({
    type: z.literal("follow_respond"),
    accept: z.boolean(),
  })
  .strict();

export const MuseumRtFollowStopSchema = z
  .object({
    type: z.literal("follow_stop"),
  })
  .strict();

export const MuseumRtPointArtworkSchema = z
  .object({
    type: z.literal("point_artwork"),
    artworkId: z.string().min(1).max(64).nullable(),
  })
  .strict();

export const MuseumRtVoiceStateSchema = z
  .object({
    type: z.literal("voice_state"),
    connected: z.boolean(),
    muted: z.boolean(),
    speaking: z.boolean().optional(),
  })
  .strict();

export const MuseumRtRttPingSchema = z
  .object({
    type: z.literal("rtt_ping"),
    t: z.number().finite(),
  })
  .strict();

export const MuseumRtMusicActionSchema = z
  .object({
    type: z.literal("music_action"),
    action: z.enum([
      "play",
      "pause",
      "select",
      "play_next",
      "next",
      "prev",
      "seek",
      "set_shuffle",
      "set_repeat",
      "join_start",
      "song_ended",
      "song_error",
    ]),
    songId: z.string().min(1).max(64).optional(),
    position: z.number().finite().min(0).max(36_000).optional(),
    shuffle: z.boolean().optional(),
    repeat: MusicRepeatModeSchema.optional(),
    baseRevision: z.number().int().nonnegative().optional(),
  })
  .strict();

export const MuseumRtClientMessageSchema = z.discriminatedUnion("type", [
  MuseumRtAuthMessageSchema,
  MuseumRtMoveMessageSchema,
  MuseumRtProfileMessageSchema,
  MuseumRtChatMessageSchema,
  MuseumRtEmoteMessageSchema,
  MuseumRtEmoteCancelMessageSchema,
  MuseumRtHeartMessageSchema,
  MuseumRtHoldRequestSchema,
  MuseumRtHoldRespondSchema,
  MuseumRtHoldCancelSchema,
  MuseumRtHoldEndSchema,
  MuseumRtFollowRequestSchema,
  MuseumRtFollowRespondSchema,
  MuseumRtFollowStopSchema,
  MuseumRtPointArtworkSchema,
  MuseumRtVoiceStateSchema,
  MuseumRtRttPingSchema,
  MuseumRtMusicActionSchema,
]);
export type MuseumRtClientMessage = z.infer<typeof MuseumRtClientMessageSchema>;

// --- Server -> Client Shared State Snapshots ---

export interface MuseumRtPlayerSnapshot {
  participantId?: string;
  role: MuseumRealtimeRole;
  displayName: string;
  characterBase: MuseumCharacterBase;
  avatar?: AvatarAppearance;
  cameraMode: MuseumCameraMode;
  animState: MuseumAnimState;
  x: number;
  y: number;
  z: number;
  rotY: number;
  vx?: number;
  vz?: number;
  lastAckSeq: number;
  /** Optional sender/server sample timestamp (ms) for jitter-adaptive interpolation. */
  ts?: number;
  emoteId: MuseumEmoteId | null;
  emoteStartedAtMs?: number;
  emoteUntilMs: number;
  voiceConnected: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
}

/**
 * Compact hot-path movement update sent for `protocolVersion: 2` clients.
 * Omits static metadata (displayName, voice*, emote*) to cut per-move bandwidth & CPU.
 */
export interface MuseumRtPoseDelta {
  participantId: string;
  role: MuseumRealtimeRole;
  x: number;
  y: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  animState: MuseumAnimState;
  cameraMode: MuseumCameraMode;
  seq: number;
  /** Sender client timestamp (ms) when available, else server timestamp. */
  ts?: number;
}

export interface MuseumRtFollowState {
  status: "idle" | "pending" | "active";
  leaderRole: MuseumRealtimeRole | null;
  followerRole: MuseumRealtimeRole | null;
  leaderParticipantId?: string | null;
  followerParticipantId?: string | null;
  updatedAt: number;
}

export type HoldHandsStatus = "idle" | "requesting" | "incoming" | "holding";

export type HoldHandsReason =
  | "requested"
  | "accepted"
  | "declined"
  | "cancelled"
  | "timeout"
  | "too_far"
  | "wall_blocked"
  | "emote_cancelled"
  | "disconnected"
  | "room_closed"
  | "rate_limited"
  | "no_partner"
  | "invalid";

export interface MuseumRtHoldState {
  status: HoldHandsStatus;
  requestId: string | null;
  requesterParticipantId?: string | null;
  targetParticipantId?: string | null;
  expiresAt?: number | null;
  reason?: HoldHandsReason;
}

export interface MuseumRtPointedArtwork {
  artworkId: string;
  senderRole: MuseumRealtimeRole;
  senderParticipantId?: string;
  senderName: string;
  ts: number;
}

export interface MuseumRtChatItem {
  id: string;
  senderRole: MuseumRealtimeRole;
  senderParticipantId?: string;
  senderName: string;
  text: string;
  ts: number;
}

export interface MuseumRtGuestbookEntry {
  id: string;
  slotId: string;
  authorRole: MuseumRealtimeRole;
  text: string;
  color?: string;
  createdAt: string;
}

export type MuseumRtErrorCode =
  | "auth_required"
  | "invalid_ticket"
  | "ticket_expired"
  | "ticket_replayed"
  | "ticket_museum_mismatch"
  | "share_revoked"
  | "museum_deleted"
  | "room_full"
  | "invalid_message"
  | "rate_limited"
  | "invalid_artwork"
  | "message_too_large"
  | "music_forbidden";

export type MuseumRtServerMessage =
  | {
      type: "welcome";
      museumId: string;
      selfRole: MuseumRealtimeRole;
      selfParticipantId?: string;
      maxPlayers?: number;
      restored: boolean;
      serverTime: number;
      players: MuseumRtPlayerSnapshot[];
      followState: MuseumRtFollowState;
      holdState?: MuseumRtHoldState;
      pointedArtwork: MuseumRtPointedArtwork | null;
      musicState?: MusicRoomState;
    }
  | {
      type: "state";
      museumId: string;
      serverTime: number;
      players: MuseumRtPlayerSnapshot[];
    }
  | {
      type: "pose";
      museumId: string;
      serverTime: number;
      pose: MuseumRtPoseDelta;
    }
  | {
      type: "poses";
      museumId: string;
      serverTime: number;
      poses: MuseumRtPoseDelta[];
    }
  | {
      type: "player_joined";
      museumId: string;
      player: MuseumRtPlayerSnapshot;
      serverTime: number;
    }
  | {
      type: "player_left";
      museumId: string;
      role: MuseumRealtimeRole;
      participantId?: string;
      reason: "disconnected" | "revoked" | "deleted" | "stale";
      serverTime: number;
    }
  | {
      type: "chat";
      museumId: string;
      message: MuseumRtChatItem;
    }
  | {
      type: "emote";
      museumId: string;
      senderRole: MuseumRealtimeRole;
      senderParticipantId?: string;
      senderName: string;
      emoteId: MuseumEmoteId;
      startedAt?: number;
      ts: number;
    }
  | {
      type: "hold_state";
      museumId: string;
      status: HoldHandsStatus;
      requestId: string | null;
      requesterParticipantId?: string | null;
      targetParticipantId?: string | null;
      expiresAt?: number | null;
      reason?: HoldHandsReason;
    }
  | {
      type: "heart";
      museumId: string;
      senderRole: MuseumRealtimeRole;
      senderParticipantId?: string;
      senderName: string;
      ts: number;
    }
  | {
      type: "follow_state";
      museumId: string;
      followState: MuseumRtFollowState;
    }
  | {
      type: "artwork_pointer";
      museumId: string;
      pointedArtwork: MuseumRtPointedArtwork | null;
    }
  | {
      type: "guestbook_added";
      museumId: string;
      entry: MuseumRtGuestbookEntry;
      revision: number;
      serverTime: number;
    }
  | {
      type: "guestbook_deleted";
      museumId: string;
      entryId: string;
      revision: number;
      serverTime: number;
    }
  | {
      type: "music_state";
      museumId: string;
      musicState: MusicRoomState;
      serverTime: number;
    }
  | {
      type: "music_library_changed";
      museumId: string;
      revision: number;
      serverTime: number;
    }
  | {
      type: "rtt_pong";
      t: number;
      serverTime: number;
    }
  | {
      type: "error";
      code: MuseumRtErrorCode;
      message: string;
    };

/**
 * Helper to derive safe server-authoritative movement bounds from a generated MuseumLayout's
 * minimap bounds (adding a small 1.5m outer margin while clamping to safe finite limits).
 */
export function deriveMuseumRealtimeBounds(minimapBounds: {
  min: [number, number];
  max: [number, number];
}): MuseumRealtimeBounds {
  const pad = 2.0;
  const minX = Math.max(-490, Math.min(minimapBounds.min[0], minimapBounds.max[0]) - pad);
  const maxX = Math.min(490, Math.max(minimapBounds.min[0], minimapBounds.max[0]) + pad);
  const minZ = Math.max(-490, Math.min(minimapBounds.min[1], minimapBounds.max[1]) - pad);
  const maxZ = Math.min(490, Math.max(minimapBounds.min[1], minimapBounds.max[1]) + pad);
  return {
    minX: Number(minX.toFixed(3)),
    maxX: Number(Math.max(maxX, minX + 4).toFixed(3)),
    minZ: Number(minZ.toFixed(3)),
    maxZ: Number(Math.max(maxZ, minZ + 4).toFixed(3)),
  };
}
