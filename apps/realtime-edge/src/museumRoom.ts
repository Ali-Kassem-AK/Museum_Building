import {
  AvatarAppearanceSchema,
  MUSEUM_RT_AUTH_TIMEOUT_MS,
  MUSEUM_RT_BATCH_INTERVAL_MS,
  MUSEUM_RT_BATCH_THRESHOLD_PLAYERS,
  MUSEUM_RT_CHAT_MAX_PER_WINDOW,
  MUSEUM_RT_CHAT_WINDOW_MS,
  MUSEUM_RT_EMOTE_COOLDOWN_MS,
  MUSEUM_RT_HEART_COOLDOWN_MS,
  MUSEUM_RT_MAX_FRAME_BYTES,
  MUSEUM_RT_MAX_PLAYERS,
  MUSEUM_RT_MAX_PLAYERS_LIMIT,
  MUSEUM_RT_MOVE_BURST,
  MUSEUM_RT_MOVE_HZ_LIMIT,
  MUSEUM_RT_POINTER_COOLDOWN_MS,
  MUSEUM_RT_PROFILE_COOLDOWN_MS,
  MUSEUM_RT_PROFILE_MAX_BYTES,
  MUSEUM_RT_RECONNECT_GRACE_MS,
  MUSEUM_RT_STALE_SOCKET_TIMEOUT_MS,
  MuseumRtClientMessageSchema,
  normalizeAngleDeg,
  resolveAvatarAppearance,
  switchAvatarBase,
  verifyMuseumRealtimeTicket,
  type AvatarAppearance,
  type MuseumAnimState,
  type MuseumCameraMode,
  type MuseumCharacterBase,
  type MuseumEmoteId,
  type MuseumRealtimeBounds,
  type MuseumRealtimeRole,
  type MuseumRtErrorCode,
  type MuseumRtFollowState,
  type MuseumRtPlayerSnapshot,
  type MuseumRtPointedArtwork,
  type MuseumRtPoseDelta,
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import type { HibernatableWebSocket, RoomContextLike, RoomSqlStorageLike } from "./room.js";

/**
 * Phase 6 Authenticated Private Museum Room Controller for Cloudflare SQLite Durable Objects.
 *
 * Security, Low-Latency & Scalability Architecture:
 * - Zero credentials in WebSocket URLs: sockets connect to `/ws/museum?m=<museumId>` in a strict
 *   `pending_auth` state and receive ZERO room data until a valid, short-lived, single-use
 *   HMAC-SHA256 ticket is verified in the first `auth` message.
 * - Role (`host` | `guest`), `participantId`, `maxPlayers`, and museum binding come EXCLUSIVELY
 *   from the signed backend ticket.
 * - ZERO SQLite reads AND ZERO SQLite writes during ordinary movement and RTT pings:
 *   room metadata (`closed`, `revokedGuestBeforeMs`, `maxPlayers`, `bounds`, `artworkIds`,
 *   `followState`, `pointedArtwork`) and active sockets are lazily hydrated once after DO wake
 *   and kept warm in memory while active player state is mirrored to WebSocket attachments
 *   (`serializeAttachment`) for seamless DO hibernation durability.
 * - O(N) scalable hot-path sync:
 *   - For rooms with <= 3 active players (default 2-person private museum), `protocolVersion: 2`
 *     clients receive immediate (0 ms server batching) compact delta `pose` frames with ZERO
 *     self-echo and single-pass JSON serialization.
 *   - For rooms with > 3 active players (future multi-visitor rooms up to 32 players), dirty
 *     poses are coalesced over a 33 ms (~30 Hz) tick into a single pre-serialized `poses` batch.
 * - Reconnect snapshots persist in SQLite (`rt_disconnected_participants`, keyed by
 *   `participant_id`) so players restore exact position & role across real DO evictions.
 */

const BASE_MAX_PENDING_AUTH_SOCKETS = 8;
const MAX_AUTH_FRAME_BYTES = 18_432;
const EMOTE_DISPLAY_MS = 4_000;

export interface PendingAuthAttachment {
  kind: "museum_v2";
  phase: "pending_auth";
  museumId: string;
  authDeadlineMs: number;
}

export interface AuthenticatedPlayerAttachment {
  kind: "museum_v2";
  phase: "authenticated";
  museumId: string;
  participantId: string;
  role: MuseumRealtimeRole;
  protocolVersion: 1 | 2;
  displayName: string;
  characterBase: MuseumCharacterBase;
  avatar: AvatarAppearance | null;
  cameraMode: MuseumCameraMode;
  animState: MuseumAnimState;
  x: number;
  y: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  lastSeq: number;
  lastMoveAt: number;
  lastTokenRefillAt: number;
  lastSeenAt: number;
  moveTokens: number;
  chatTimestamps: number[];
  lastProfileAt: number;
  lastEmoteAt: number;
  lastHeartAt: number;
  lastPointerAt: number;
  emoteId: MuseumEmoteId | null;
  emoteUntilMs: number;
  voiceConnected: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
}

export type MuseumSocketAttachment = PendingAuthAttachment | AuthenticatedPlayerAttachment;

interface RoomMetaRow {
  museum_id: string;
  closed: number;
  revoked_guest_before_ms: number;
  bounds_json: string | null;
  artwork_ids_json: string | null;
  follow_json: string | null;
  pointer_json: string | null;
}

interface RoomConfigRow {
  museum_id: string;
  max_players: number;
}

interface DisconnectedParticipantRow {
  participant_id: string;
  role: string;
  display_name: string;
  character_base: string;
  avatar_json?: string | null;
  camera_mode: string;
  x: number;
  y: number;
  z: number;
  rot_y: number;
  disconnected_at: number;
}

interface LegacyDisconnectedPlayerRow {
  role: string;
  display_name: string;
  character_base: string;
  camera_mode: string;
  x: number;
  y: number;
  z: number;
  rot_y: number;
  disconnected_at: number;
}

interface HydratedRoomMeta {
  museumId: string;
  closed: boolean;
  revokedGuestBeforeMs: number;
  maxPlayers: number;
  bounds: MuseumRealtimeBounds;
  artworkIds: Set<string>;
  followState: MuseumRtFollowState;
  pointedArtwork: MuseumRtPointedArtwork | null;
}

export interface MuseumControllerOptions {
  batchThresholdPlayers?: number;
  batchIntervalMs?: number;
}

function readSocketAttachment(ws: WebSocket): MuseumSocketAttachment | null {
  try {
    const raw = (ws as unknown as HibernatableWebSocket).deserializeAttachment();
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    if (obj.kind !== "museum_v2") return null;
    if (obj.phase === "pending_auth" && typeof obj.museumId === "string") {
      return obj as unknown as PendingAuthAttachment;
    }
    if (
      obj.phase === "authenticated" &&
      typeof obj.museumId === "string" &&
      (obj.role === "host" || obj.role === "guest")
    ) {
      // Gracefully upgrade attachments deserialized from an earlier hibernated version
      const base = obj as unknown as Partial<AuthenticatedPlayerAttachment> & {
        museumId: string;
        role: MuseumRealtimeRole;
      };
      const hydrated: AuthenticatedPlayerAttachment = {
        ...(base as AuthenticatedPlayerAttachment),
        participantId:
          typeof base.participantId === "string" && base.participantId.length > 0
            ? base.participantId
            : base.role,
        protocolVersion: base.protocolVersion === 2 ? 2 : 1,
        avatar: base.avatar ?? null,
        lastProfileAt: typeof base.lastProfileAt === "number" ? base.lastProfileAt : 0,
        vx: typeof base.vx === "number" && Number.isFinite(base.vx) ? base.vx : 0,
        vz: typeof base.vz === "number" && Number.isFinite(base.vz) ? base.vz : 0,
        lastTokenRefillAt:
          typeof base.lastTokenRefillAt === "number"
            ? base.lastTokenRefillAt
            : typeof base.lastMoveAt === "number"
              ? base.lastMoveAt
              : 0,
      };
      return hydrated;
    }
    return null;
  } catch {
    return null;
  }
}

function writeSocketAttachment(ws: WebSocket, att: MuseumSocketAttachment): void {
  (ws as unknown as HibernatableWebSocket).serializeAttachment(att);
}

function sendRaw(ws: WebSocket, wire: string): boolean {
  try {
    ws.send(wire);
    return true;
  } catch {
    return false;
  }
}

function sendMsg(ws: WebSocket, msg: MuseumRtServerMessage): boolean {
  return sendRaw(ws, JSON.stringify(msg));
}

function sendError(ws: WebSocket, code: MuseumRtErrorCode, message: string): void {
  sendMsg(ws, { type: "error", code, message });
}

function toPublicSnapshot(att: AuthenticatedPlayerAttachment, now: number): MuseumRtPlayerSnapshot {
  const emoteActive = att.emoteId !== null && att.emoteUntilMs > now;
  return {
    participantId: att.participantId,
    role: att.role,
    displayName: att.displayName,
    characterBase: att.characterBase,
    ...(att.avatar ? { avatar: att.avatar } : {}),
    cameraMode: att.cameraMode,
    animState: att.animState,
    x: att.x,
    y: att.y,
    z: att.z,
    rotY: att.rotY,
    vx: att.vx,
    vz: att.vz,
    lastAckSeq: att.lastSeq,
    emoteId: emoteActive ? att.emoteId : null,
    emoteUntilMs: emoteActive ? att.emoteUntilMs : 0,
    voiceConnected: att.voiceConnected,
    voiceMuted: att.voiceMuted,
    voiceSpeaking: att.voiceSpeaking,
  };
}

function toPoseDelta(att: AuthenticatedPlayerAttachment): MuseumRtPoseDelta {
  return {
    participantId: att.participantId,
    role: att.role,
    x: att.x,
    y: att.y,
    z: att.z,
    rotY: att.rotY,
    vx: att.vx,
    vz: att.vz,
    animState: att.animState,
    cameraMode: att.cameraMode,
    seq: att.lastSeq,
  };
}

const DEFAULT_FOLLOW_STATE: MuseumRtFollowState = {
  status: "idle",
  leaderRole: null,
  followerRole: null,
  leaderParticipantId: null,
  followerParticipantId: null,
  updatedAt: 0,
};

function makeWebSocketUpgradeResponse(client: WebSocket): Response {
  try {
    return new Response(null, { status: 101, webSocket: client });
  } catch {
    // Node.js Fetch Response rejects status 101 in Vitest harnesses; Cloudflare Workers allows it
    return { status: 101, webSocket: client } as unknown as Response;
  }
}

function parseBoundsJson(raw: string | null): MuseumRealtimeBounds {
  if (raw) {
    try {
      return JSON.parse(raw) as MuseumRealtimeBounds;
    } catch {
      // Fallback below
    }
  }
  return { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
}

function parseArtworkIdsJson(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr)) {
      return new Set(arr.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // Ignore corrupt JSON
  }
  return new Set();
}

function parseFollowStateJson(raw: string | null): MuseumRtFollowState {
  if (!raw) return { ...DEFAULT_FOLLOW_STATE };
  try {
    return JSON.parse(raw) as MuseumRtFollowState;
  } catch {
    return { ...DEFAULT_FOLLOW_STATE };
  }
}

function parsePointedArtworkJson(raw: string | null): MuseumRtPointedArtwork | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MuseumRtPointedArtwork;
  } catch {
    return null;
  }
}

export class MuseumMultiplayerController {
  private tablesReady = false;
  /** Warm per-museum metadata cache: eliminates per-move SQLite reads and JSON parses. */
  private readonly metaCache = new Map<string, HydratedRoomMeta>();
  /** Warm authenticated socket cache: hydrated lazily once after DO wake, eliminates O(N) deserializations. */
  private activeCache: Map<WebSocket, AuthenticatedPlayerAttachment> | null = null;
  /** Coalesced dirty pose map used when active player count exceeds `batchThresholdPlayers`. */
  private readonly dirtyPoses = new Map<string, MuseumRtPoseDelta>();
  private dirtyMuseumId: string | null = null;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly batchThresholdPlayers: number;
  private readonly batchIntervalMs: number;

  constructor(
    private readonly ctx: RoomContextLike,
    private readonly sql: RoomSqlStorageLike,
    private readonly ticketSecret: string,
    private readonly nowFn: () => number = () => Date.now(),
    options: MuseumControllerOptions = {},
  ) {
    this.batchThresholdPlayers = options.batchThresholdPlayers ?? MUSEUM_RT_BATCH_THRESHOLD_PLAYERS;
    this.batchIntervalMs = options.batchIntervalMs ?? MUSEUM_RT_BATCH_INTERVAL_MS;
  }

  private ensureTables(): void {
    if (this.tablesReady) return;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rt_room_meta (
        museum_id TEXT PRIMARY KEY,
        closed INTEGER NOT NULL DEFAULT 0,
        revoked_guest_before_ms INTEGER NOT NULL DEFAULT 0,
        bounds_json TEXT,
        artwork_ids_json TEXT,
        follow_json TEXT,
        pointer_json TEXT
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rt_room_config (
        museum_id TEXT PRIMARY KEY,
        max_players INTEGER NOT NULL DEFAULT 2
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rt_used_tickets (
        jti TEXT PRIMARY KEY,
        exp_ms INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rt_disconnected_players (
        role TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        character_base TEXT NOT NULL,
        camera_mode TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        z REAL NOT NULL,
        rot_y REAL NOT NULL,
        disconnected_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rt_disconnected_participants (
        participant_id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        display_name TEXT NOT NULL,
        character_base TEXT NOT NULL,
        avatar_json TEXT,
        camera_mode TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        z REAL NOT NULL,
        rot_y REAL NOT NULL,
        disconnected_at INTEGER NOT NULL
      )
    `);
    // Upgrade existing SQLite Durable Object instances cleanly
    try {
      this.sql.exec(`ALTER TABLE rt_disconnected_participants ADD COLUMN avatar_json TEXT`);
    } catch {
      // Column already exists
    }
    this.tablesReady = true;
  }

  private getHydratedMeta(museumId: string): HydratedRoomMeta {
    const cached = this.metaCache.get(museumId);
    if (cached) return cached;

    this.ensureTables();
    const rows = this.sql
      .exec<RoomMetaRow>(
        `SELECT museum_id, closed, revoked_guest_before_ms, bounds_json, artwork_ids_json, follow_json, pointer_json
         FROM rt_room_meta WHERE museum_id = ?`,
        museumId,
      )
      .toArray();
    let row = rows[0];
    if (!row) {
      this.sql.exec(
        `INSERT OR IGNORE INTO rt_room_meta (museum_id, closed, revoked_guest_before_ms) VALUES (?, 0, 0)`,
        museumId,
      );
      row = {
        museum_id: museumId,
        closed: 0,
        revoked_guest_before_ms: 0,
        bounds_json: null,
        artwork_ids_json: null,
        follow_json: null,
        pointer_json: null,
      };
    }

    const cfgRows = this.sql
      .exec<RoomConfigRow>(
        `SELECT museum_id, max_players FROM rt_room_config WHERE museum_id = ?`,
        museumId,
      )
      .toArray();
    const maxPlayers = Math.max(
      MUSEUM_RT_MAX_PLAYERS,
      Math.min(MUSEUM_RT_MAX_PLAYERS_LIMIT, cfgRows[0]?.max_players ?? MUSEUM_RT_MAX_PLAYERS),
    );

    const hydrated: HydratedRoomMeta = {
      museumId,
      closed: row.closed === 1,
      revokedGuestBeforeMs: row.revoked_guest_before_ms,
      maxPlayers,
      bounds: parseBoundsJson(row.bounds_json),
      artworkIds: parseArtworkIdsJson(row.artwork_ids_json),
      followState: parseFollowStateJson(row.follow_json),
      pointedArtwork: parsePointedArtworkJson(row.pointer_json),
    };
    this.metaCache.set(museumId, hydrated);
    return hydrated;
  }

  private saveFollowState(museumId: string, state: MuseumRtFollowState): void {
    const meta = this.getHydratedMeta(museumId);
    meta.followState = state;
    this.sql.exec(
      `UPDATE rt_room_meta SET follow_json = ? WHERE museum_id = ?`,
      JSON.stringify(state),
      museumId,
    );
  }

  private savePointedArtwork(museumId: string, ptr: MuseumRtPointedArtwork | null): void {
    const meta = this.getHydratedMeta(museumId);
    meta.pointedArtwork = ptr;
    this.sql.exec(
      `UPDATE rt_room_meta SET pointer_json = ? WHERE museum_id = ?`,
      ptr ? JSON.stringify(ptr) : null,
      museumId,
    );
  }

  private updateRoomConfigFromTicket(
    museumId: string,
    bounds: MuseumRealtimeBounds,
    artworkIds: string[],
    requestedMaxPlayers?: number,
  ): HydratedRoomMeta {
    const meta = this.getHydratedMeta(museumId);
    meta.bounds = bounds;
    meta.artworkIds = new Set(artworkIds);
    this.sql.exec(
      `UPDATE rt_room_meta SET bounds_json = ?, artwork_ids_json = ? WHERE museum_id = ?`,
      JSON.stringify(bounds),
      JSON.stringify(artworkIds),
      museumId,
    );

    if (typeof requestedMaxPlayers === "number" && Number.isInteger(requestedMaxPlayers)) {
      const clamped = Math.max(
        MUSEUM_RT_MAX_PLAYERS,
        Math.min(MUSEUM_RT_MAX_PLAYERS_LIMIT, requestedMaxPlayers),
      );
      if (clamped !== meta.maxPlayers) {
        meta.maxPlayers = clamped;
        this.sql.exec(
          `INSERT OR REPLACE INTO rt_room_config (museum_id, max_players) VALUES (?, ?)`,
          museumId,
          clamped,
        );
      }
    }
    return meta;
  }

  /**
   * Lazily hydrates the warm active-socket map from Hibernatable WebSockets ONCE after DO wake.
   * Subsequent hot-path `move` packets read directly from RAM with ZERO `deserializeAttachment` scans.
   */
  private getActiveMap(forceRefresh = false): Map<WebSocket, AuthenticatedPlayerAttachment> {
    if (this.activeCache && !forceRefresh) {
      return this.activeCache;
    }
    const map = new Map<WebSocket, AuthenticatedPlayerAttachment>();
    for (const ws of this.ctx.getWebSockets("museum_v2")) {
      const att = readSocketAttachment(ws);
      if (att && att.phase === "authenticated") {
        map.set(ws, att);
      }
    }
    this.activeCache = map;
    return map;
  }

  private getPendingAuthSockets(): Array<{ ws: WebSocket; att: PendingAuthAttachment }> {
    const out: Array<{ ws: WebSocket; att: PendingAuthAttachment }> = [];
    for (const ws of this.ctx.getWebSockets("museum_v2")) {
      const att = readSocketAttachment(ws);
      if (att && att.phase === "pending_auth") {
        out.push({ ws, att });
      }
    }
    return out;
  }

  private broadcastToAuthenticated(msg: MuseumRtServerMessage, excludeWs?: WebSocket): void {
    const active = this.getActiveMap();
    if (active.size === 0) return;
    const wire = JSON.stringify(msg);
    for (const ws of active.keys()) {
      if (ws === excludeWs) continue;
      if (!sendRaw(ws, wire)) {
        active.delete(ws);
      }
    }
  }

  private broadcastState(museumId: string, now: number): void {
    const active = this.getActiveMap();
    if (active.size === 0) return;
    const players: MuseumRtPlayerSnapshot[] = [];
    for (const att of active.values()) {
      players.push(toPublicSnapshot(att, now));
    }
    const wire = JSON.stringify({
      type: "state",
      museumId,
      serverTime: now,
      players,
    } satisfies MuseumRtServerMessage);
    for (const ws of active.keys()) {
      if (!sendRaw(ws, wire)) {
        active.delete(ws);
      }
    }
  }

  private clearBatchTimer(): void {
    if (this.batchTimer !== null) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
  }

  /**
   * Flushes any coalesced dirty poses in a single pre-serialized O(N) `poses` batch.
   * Exposed publicly so deterministic tests and lifecycle events (`player_left`, `closeRoom`)
   * can flush immediately without waiting for wall-clock timers.
   */
  public flushDirtyPoses(): number {
    this.clearBatchTimer();
    if (this.dirtyPoses.size === 0 || !this.dirtyMuseumId) {
      this.dirtyPoses.clear();
      return 0;
    }

    const museumId = this.dirtyMuseumId;
    const poses = Array.from(this.dirtyPoses.values());
    this.dirtyPoses.clear();

    const active = this.getActiveMap();
    if (active.size === 0) return 0;

    const now = this.nowFn();
    const soleMoverId = poses.length === 1 ? poses[0]!.participantId : null;
    let wireBatch: string | null = null;
    let wireLegacyState: string | null = null;

    for (const [peerWs, peerAtt] of active.entries()) {
      if (peerAtt.protocolVersion === 2) {
        // Avoid echoing back when only this single player moved during the tick
        if (soleMoverId !== null && peerAtt.participantId === soleMoverId) continue;
        if (wireBatch === null) {
          wireBatch = JSON.stringify({
            type: "poses",
            museumId,
            serverTime: now,
            poses,
          } satisfies MuseumRtServerMessage);
        }
        if (!sendRaw(peerWs, wireBatch)) {
          active.delete(peerWs);
        }
      } else {
        if (wireLegacyState === null) {
          const players: MuseumRtPlayerSnapshot[] = [];
          for (const a of active.values()) {
            players.push(toPublicSnapshot(a, now));
          }
          wireLegacyState = JSON.stringify({
            type: "state",
            museumId,
            serverTime: now,
            players,
          } satisfies MuseumRtServerMessage);
        }
        if (!sendRaw(peerWs, wireLegacyState)) {
          active.delete(peerWs);
        }
      }
    }

    return poses.length;
  }

  private broadcastPoseDelta(
    senderWs: WebSocket,
    senderAtt: AuthenticatedPlayerAttachment,
    now: number,
  ): void {
    const active = this.getActiveMap();
    if (active.size <= 1) return; // Nobody else in the room -> zero outbound frames!

    const delta = toPoseDelta(senderAtt);

    // High-concurrency mode (> 3 active players): coalesce poses on a ~30 Hz tick for O(N) CPU & bandwidth
    if (active.size > this.batchThresholdPlayers) {
      this.dirtyMuseumId = senderAtt.museumId;
      this.dirtyPoses.set(senderAtt.participantId, delta);
      if (this.batchTimer === null) {
        this.batchTimer = setTimeout(() => {
          this.flushDirtyPoses();
        }, this.batchIntervalMs);
      }
      return;
    }

    // Low-N immediate mode (e.g. 2-player couple museum): 0 ms added batch delay, single-pass JSON, zero self-echo
    let wirePose: string | null = null;
    let wireLegacyState: string | null = null;

    for (const [peerWs, peerAtt] of active.entries()) {
      if (peerAtt.protocolVersion === 2) {
        if (peerWs === senderWs) continue;
        if (wirePose === null) {
          wirePose = JSON.stringify({
            type: "pose",
            museumId: senderAtt.museumId,
            serverTime: now,
            pose: delta,
          } satisfies MuseumRtServerMessage);
        }
        if (!sendRaw(peerWs, wirePose)) {
          active.delete(peerWs);
        }
      } else {
        if (wireLegacyState === null) {
          const players: MuseumRtPlayerSnapshot[] = [];
          for (const a of active.values()) {
            players.push(toPublicSnapshot(a, now));
          }
          wireLegacyState = JSON.stringify({
            type: "state",
            museumId: senderAtt.museumId,
            serverTime: now,
            players,
          } satisfies MuseumRtServerMessage);
        }
        if (!sendRaw(peerWs, wireLegacyState)) {
          active.delete(peerWs);
        }
      }
    }
  }

  /**
   * Accepts a WebSocket upgrade in `pending_auth` state (zero credentials in URL).
   * Enforces pending-handshake flood limit and evicts expired unauthenticated sockets.
   */
  public handleWebSocketUpgrade(
    museumId: string,
    createPair: () => [WebSocket, WebSocket] = () => {
      const pair = new WebSocketPair();
      return [pair[0], pair[1]];
    },
  ): Response {
    const now = this.nowFn();
    const meta = this.getHydratedMeta(museumId);
    const [client, server] = createPair();

    if (meta.closed) {
      server.accept();
      sendError(server, "museum_deleted", "This museum is no longer available.");
      server.close(4004, "museum_deleted");
      return makeWebSocketUpgradeResponse(client);
    }

    // Evict expired pending-auth sockets to prevent handshake slot exhaustion
    const pending = this.getPendingAuthSockets();
    let livePendingCount = 0;
    for (const entry of pending) {
      if (entry.att.authDeadlineMs <= now) {
        try {
          entry.ws.close(4002, "auth_timeout");
        } catch {
          // Ignore already-closed socket
        }
      } else {
        livePendingCount += 1;
      }
    }

    const maxPending = Math.max(BASE_MAX_PENDING_AUTH_SOCKETS, meta.maxPlayers * 2);
    if (livePendingCount >= maxPending) {
      server.accept();
      sendError(server, "rate_limited", "Too many pending connections.");
      server.close(4008, "auth_flood");
      return makeWebSocketUpgradeResponse(client);
    }

    this.ctx.acceptWebSocket(server, ["museum_v2"]);
    writeSocketAttachment(server, {
      kind: "museum_v2",
      phase: "pending_auth",
      museumId,
      authDeadlineMs: now + MUSEUM_RT_AUTH_TIMEOUT_MS,
    });
    return makeWebSocketUpgradeResponse(client);
  }

  /**
   * Handles incoming WebSocket frames for Phase 6 museum sockets (`museum_v2`).
   * Returns `true` if the socket belongs to `museum_v2`, `false` if it belongs to legacy Spike B.
   */
  public async handleMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<boolean> {
    // O(1) warm lookup for authenticated sockets; falls back to attachment deserialization for
    // pending_auth, cold hibernation wake, or legacy Spike B detection.
    const warmAtt = this.activeCache?.get(ws) ?? null;
    const att: MuseumSocketAttachment | null = warmAtt ?? readSocketAttachment(ws);
    if (!att) return false;

    if (att.phase === "authenticated" && !warmAtt) {
      // DO just woke from hibernation: hydrate the active cache once
      const active = this.getActiveMap();
      active.set(ws, att);
    }

    const text =
      typeof rawMessage === "string"
        ? rawMessage
        : new TextDecoder().decode(new Uint8Array(rawMessage));
    const byteLen =
      typeof rawMessage === "string"
        ? new TextEncoder().encode(text).byteLength
        : rawMessage.byteLength;

    const maxBytes = att.phase === "pending_auth" ? MAX_AUTH_FRAME_BYTES : MUSEUM_RT_MAX_FRAME_BYTES;
    if (byteLen > maxBytes) {
      sendError(ws, "message_too_large", "Message exceeds maximum allowed size.");
      if (att.phase === "pending_auth") {
        try {
          ws.close(4002, "message_too_large");
        } catch {
          // Ignore
        }
      }
      return true;
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      sendError(ws, "invalid_message", "Malformed JSON message.");
      if (att.phase === "pending_auth") {
        try {
          ws.close(4002, "invalid_message");
        } catch {
          // Ignore
        }
      }
      return true;
    }

    const parsed = MuseumRtClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      sendError(ws, "invalid_message", "Message failed protocol validation.");
      if (att.phase === "pending_auth") {
        try {
          ws.close(4002, "invalid_message");
        } catch {
          // Ignore
        }
      }
      return true;
    }

    const msg = parsed.data;
    const now = this.nowFn();

    // ── Unauthenticated handshake gate ────────────────────────────────────────
    if (att.phase === "pending_auth") {
      if (msg.type !== "auth") {
        sendError(ws, "auth_required", "Authentication required before joining room.");
        try {
          ws.close(4002, "auth_required");
        } catch {
          // Ignore
        }
        return true;
      }
      if (now > att.authDeadlineMs) {
        sendError(ws, "ticket_expired", "Authentication timed out.");
        try {
          ws.close(4002, "auth_timeout");
        } catch {
          // Ignore
        }
        return true;
      }
      await this.handleAuth(ws, att, msg, now);
      return true;
    }

    // Reject duplicate `auth` after already authenticated
    if (msg.type === "auth") {
      sendError(ws, "invalid_message", "Already authenticated.");
      return true;
    }

    // Zero-SQLite cached closure check (defense in depth)
    const meta = this.getHydratedMeta(att.museumId);
    if (meta.closed) {
      sendError(ws, "museum_deleted", "This museum has been deleted.");
      try {
        ws.close(4004, "museum_deleted");
      } catch {
        // Ignore
      }
      return true;
    }

    att.lastSeenAt = now;

    if (msg.type === "rtt_ping") {
      writeSocketAttachment(ws, att);
      sendMsg(ws, { type: "rtt_pong", t: msg.t, serverTime: now });
      return true;
    }

    if (msg.type === "move") {
      // Token-bucket rate limiter (~26 Hz sustained, burst 8) with guaranteed delivery for
      // critical transitions (stopping to idle or switching 1P/3P cameraMode).
      const refillAnchor = att.lastTokenRefillAt || att.lastMoveAt;
      const elapsedSec = refillAnchor > 0 ? Math.max(0, (now - refillAnchor) / 1000) : 1;
      const replenished = Math.min(
        MUSEUM_RT_MOVE_BURST,
        att.moveTokens + elapsedSec * MUSEUM_RT_MOVE_HZ_LIMIT,
      );
      const isCriticalTransition =
        (msg.animState === "idle" && att.animState !== "idle") ||
        msg.cameraMode !== att.cameraMode;
      att.lastTokenRefillAt = now;

      if (replenished < 1 && !isCriticalTransition) {
        att.moveTokens = replenished;
        writeSocketAttachment(ws, att);
        return true; // Quietly drop excess frames above rate cap
      }

      // Drop out-of-order / stale sequence numbers
      if (msg.seq <= att.lastSeq) {
        writeSocketAttachment(ws, att);
        return true;
      }

      const bounds = meta.bounds;
      if (
        msg.x < bounds.minX ||
        msg.x > bounds.maxX ||
        msg.z < bounds.minZ ||
        msg.z > bounds.maxZ
      ) {
        sendError(ws, "invalid_message", "Position out of museum bounds.");
        return true;
      }

      att.x = Number(msg.x.toFixed(3));
      att.y = Number(msg.y.toFixed(3));
      att.z = Number(msg.z.toFixed(3));
      att.rotY = Number(normalizeAngleDeg(msg.rotY).toFixed(2));
      att.vx = msg.animState === "idle" ? 0 : Number((msg.vx ?? 0).toFixed(2));
      att.vz = msg.animState === "idle" ? 0 : Number((msg.vz ?? 0).toFixed(2));
      att.animState = msg.animState;
      att.cameraMode = msg.cameraMode;
      att.lastSeq = msg.seq;
      att.lastMoveAt = now;
      att.moveTokens = Math.max(0, replenished - 1);
      writeSocketAttachment(ws, att);
      this.broadcastPoseDelta(ws, att, now);
      return true;
    }

    if (msg.type === "profile") {
      if (byteLen > MUSEUM_RT_PROFILE_MAX_BYTES) {
        sendError(ws, "message_too_large", "Profile update exceeds 1 KB limit.");
        return true;
      }
      const isIdentityChange =
        msg.avatar !== undefined || msg.characterBase !== undefined || msg.displayName !== undefined;
      if (isIdentityChange && att.lastProfileAt > 0 && now - att.lastProfileAt < MUSEUM_RT_PROFILE_COOLDOWN_MS) {
        sendError(ws, "rate_limited", "Please wait a moment before updating your character again.");
        return true;
      }

      if (msg.avatar) {
        const parsedAvatar = AvatarAppearanceSchema.safeParse(msg.avatar);
        if (!parsedAvatar.success) {
          sendError(ws, "invalid_message", "Invalid avatar profile.");
          return true;
        }
        const resolved = resolveAvatarAppearance(parsedAvatar.data, parsedAvatar.data.base);
        const cleanAvatar: AvatarAppearance = {
          base: resolved.base,
          presetId: resolved.presetId,
          skinTone: resolved.skinTone,
          hairStyleId: resolved.hairStyleId,
          hairColor: resolved.hairColor,
          outfitId: resolved.outfitId,
          outfitColor: resolved.outfitColor,
          ...(resolved.hairStyleId === "f-hijab" ? { hijabColor: resolved.hijabColor } : {}),
          ...(resolved.displayName ? { displayName: resolved.displayName } : {}),
        };
        att.avatar = cleanAvatar;
        att.characterBase = cleanAvatar.base;
        if (cleanAvatar.displayName) {
          att.displayName = cleanAvatar.displayName;
        }
      } else if (msg.characterBase) {
        att.characterBase = msg.characterBase;
        if (att.avatar) {
          const switched = switchAvatarBase(
            resolveAvatarAppearance(att.avatar, att.avatar.base),
            msg.characterBase,
          );
          att.avatar = {
            base: switched.base,
            presetId: switched.presetId,
            skinTone: switched.skinTone,
            hairStyleId: switched.hairStyleId,
            hairColor: switched.hairColor,
            outfitId: switched.outfitId,
            outfitColor: switched.outfitColor,
            ...(switched.hairStyleId === "f-hijab" ? { hijabColor: switched.hijabColor } : {}),
            ...(switched.displayName ? { displayName: switched.displayName } : {}),
          };
        }
      }
      if (msg.displayName) {
        att.displayName = msg.displayName;
        if (att.avatar) {
          const parsedName = AvatarAppearanceSchema.shape.displayName.safeParse(msg.displayName);
          if (parsedName.success && parsedName.data) {
            att.avatar = { ...att.avatar, displayName: parsedName.data };
          }
        }
      }
      if (msg.cameraMode) att.cameraMode = msg.cameraMode;
      if (isIdentityChange) att.lastProfileAt = now;
      writeSocketAttachment(ws, att);
      this.broadcastState(att.museumId, now);
      return true;
    }

    if (msg.type === "chat") {
      const recent = att.chatTimestamps.filter((ts) => now - ts < MUSEUM_RT_CHAT_WINDOW_MS);
      if (recent.length >= MUSEUM_RT_CHAT_MAX_PER_WINDOW) {
        att.chatTimestamps = recent;
        writeSocketAttachment(ws, att);
        sendError(ws, "rate_limited", "Please slow down before sending another message.");
        return true;
      }
      recent.push(now);
      att.chatTimestamps = recent;
      writeSocketAttachment(ws, att);

      const chatId = `msg_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      this.broadcastToAuthenticated({
        type: "chat",
        museumId: att.museumId,
        message: {
          id: chatId,
          senderRole: att.role,
          senderParticipantId: att.participantId,
          senderName: att.displayName,
          text: msg.text,
          ts: now,
        },
      });
      return true;
    }

    if (msg.type === "emote") {
      if (now - att.lastEmoteAt < MUSEUM_RT_EMOTE_COOLDOWN_MS) {
        sendError(ws, "rate_limited", "Please wait a moment before another emote.");
        return true;
      }
      att.lastEmoteAt = now;
      att.emoteId = msg.emoteId;
      att.emoteUntilMs = now + EMOTE_DISPLAY_MS;
      writeSocketAttachment(ws, att);
      this.broadcastToAuthenticated({
        type: "emote",
        museumId: att.museumId,
        senderRole: att.role,
        senderParticipantId: att.participantId,
        senderName: att.displayName,
        emoteId: msg.emoteId,
        ts: now,
      });
      this.broadcastState(att.museumId, now);
      return true;
    }

    if (msg.type === "heart") {
      if (now - att.lastHeartAt < MUSEUM_RT_HEART_COOLDOWN_MS) {
        return true;
      }
      att.lastHeartAt = now;
      writeSocketAttachment(ws, att);
      this.broadcastToAuthenticated({
        type: "heart",
        museumId: att.museumId,
        senderRole: att.role,
        senderParticipantId: att.participantId,
        senderName: att.displayName,
        ts: now,
      });
      return true;
    }

    if (msg.type === "follow_request") {
      const active = this.getActiveMap();
      let target: AuthenticatedPlayerAttachment | null = null;
      if (msg.targetParticipantId) {
        for (const peerAtt of active.values()) {
          if (
            peerAtt.participantId === msg.targetParticipantId &&
            peerAtt.participantId !== att.participantId
          ) {
            target = peerAtt;
            break;
          }
        }
      } else {
        for (const peerAtt of active.values()) {
          if (peerAtt.participantId !== att.participantId) {
            target = peerAtt;
            break;
          }
        }
      }
      if (!target) {
        sendError(ws, "invalid_message", "No partner is currently connected to invite.");
        return true;
      }
      const nextFollow: MuseumRtFollowState = {
        status: "pending",
        leaderRole: att.role,
        followerRole: target.role,
        leaderParticipantId: att.participantId,
        followerParticipantId: target.participantId,
        updatedAt: now,
      };
      this.saveFollowState(att.museumId, nextFollow);
      this.broadcastToAuthenticated({
        type: "follow_state",
        museumId: att.museumId,
        followState: nextFollow,
      });
      return true;
    }

    if (msg.type === "follow_respond") {
      const current = meta.followState;
      const isIntendedFollower = current.followerParticipantId
        ? current.followerParticipantId === att.participantId
        : current.followerRole === att.role;
      if (current.status !== "pending" || !isIntendedFollower) {
        return true;
      }
      const nextFollow: MuseumRtFollowState = msg.accept
        ? {
            status: "active",
            leaderRole: current.leaderRole,
            followerRole: att.role,
            leaderParticipantId: current.leaderParticipantId ?? current.leaderRole,
            followerParticipantId: att.participantId,
            updatedAt: now,
          }
        : { ...DEFAULT_FOLLOW_STATE, updatedAt: now };
      this.saveFollowState(att.museumId, nextFollow);
      this.broadcastToAuthenticated({
        type: "follow_state",
        museumId: att.museumId,
        followState: nextFollow,
      });
      return true;
    }

    if (msg.type === "follow_stop") {
      const nextFollow: MuseumRtFollowState = { ...DEFAULT_FOLLOW_STATE, updatedAt: now };
      this.saveFollowState(att.museumId, nextFollow);
      this.broadcastToAuthenticated({
        type: "follow_state",
        museumId: att.museumId,
        followState: nextFollow,
      });
      return true;
    }

    if (msg.type === "point_artwork") {
      if (now - att.lastPointerAt < MUSEUM_RT_POINTER_COOLDOWN_MS) {
        return true;
      }
      att.lastPointerAt = now;
      writeSocketAttachment(ws, att);

      if (msg.artworkId === null) {
        this.savePointedArtwork(att.museumId, null);
        this.broadcastToAuthenticated({
          type: "artwork_pointer",
          museumId: att.museumId,
          pointedArtwork: null,
        });
        return true;
      }

      if (meta.artworkIds.size > 0 && !meta.artworkIds.has(msg.artworkId)) {
        sendError(ws, "invalid_artwork", "Artwork not found in this museum.");
        return true;
      }

      const ptr: MuseumRtPointedArtwork = {
        artworkId: msg.artworkId,
        senderRole: att.role,
        senderParticipantId: att.participantId,
        senderName: att.displayName,
        ts: now,
      };
      this.savePointedArtwork(att.museumId, ptr);
      this.broadcastToAuthenticated({
        type: "artwork_pointer",
        museumId: att.museumId,
        pointedArtwork: ptr,
      });
      return true;
    }

    if (msg.type === "voice_state") {
      att.voiceConnected = msg.connected;
      att.voiceMuted = msg.muted;
      att.voiceSpeaking = Boolean(msg.speaking) && msg.connected && !msg.muted;
      writeSocketAttachment(ws, att);
      this.broadcastState(att.museumId, now);
      return true;
    }

    return true;
  }

  private async handleAuth(
    ws: WebSocket,
    pending: PendingAuthAttachment,
    msg: {
      ticket: string;
      characterBase?: MuseumCharacterBase;
      displayName?: string;
      protocolVersion?: 1 | 2;
    },
    now: number,
  ): Promise<void> {
    if (!this.ticketSecret || this.ticketSecret.length < 16) {
      sendError(ws, "invalid_ticket", "Realtime ticket verification not configured.");
      try {
        ws.close(4003, "server_misconfigured");
      } catch {
        // Ignore
      }
      return;
    }

    const verified = await verifyMuseumRealtimeTicket(this.ticketSecret, msg.ticket, now);
    if (!verified.ok) {
      const code: MuseumRtErrorCode =
        verified.reason === "expired" ? "ticket_expired" : "invalid_ticket";
      sendError(
        ws,
        code,
        verified.reason === "expired" ? "Room ticket expired." : "Invalid room ticket.",
      );
      try {
        ws.close(4003, code);
      } catch {
        // Ignore
      }
      return;
    }

    const payload = verified.payload;
    if (payload.museumId !== pending.museumId) {
      sendError(ws, "ticket_museum_mismatch", "Ticket does not match this museum room.");
      try {
        ws.close(4003, "ticket_museum_mismatch");
      } catch {
        // Ignore
      }
      return;
    }

    const meta = this.getHydratedMeta(pending.museumId);
    if (meta.closed) {
      sendError(ws, "museum_deleted", "This museum has been deleted.");
      try {
        ws.close(4004, "museum_deleted");
      } catch {
        // Ignore
      }
      return;
    }

    if (payload.role === "guest" && payload.iat < meta.revokedGuestBeforeMs) {
      sendError(ws, "share_revoked", "Guest sharing was revoked by the creator.");
      try {
        ws.close(4003, "share_revoked");
      } catch {
        // Ignore
      }
      return;
    }

    // Single-use ticket replay check (prunes expired jtis first)
    this.sql.exec("DELETE FROM rt_used_tickets WHERE exp_ms <= ?", now);
    const existingTicket = this.sql
      .exec<{ jti: string }>("SELECT jti FROM rt_used_tickets WHERE jti = ?", payload.jti)
      .toArray();
    if (existingTicket.length > 0) {
      sendError(ws, "ticket_replayed", "This room ticket has already been used.");
      try {
        ws.close(4003, "ticket_replayed");
      } catch {
        // Ignore
      }
      return;
    }
    this.sql.exec(
      "INSERT INTO rt_used_tickets (jti, exp_ms) VALUES (?, ?)",
      payload.jti,
      payload.exp,
    );

    // Update room bounds, valid artwork IDs, and scalable capacity from trusted backend ticket
    const freshMeta = this.updateRoomConfigFromTicket(
      pending.museumId,
      payload.bounds,
      payload.artworkIds,
      payload.maxPlayers,
    );
    const participantId = payload.participantId ?? payload.role;
    const effectiveMaxPlayers = freshMeta.maxPlayers;

    // Refresh warm active socket map from authoritative runtime sockets on auth
    const activeMap = this.getActiveMap(true);
    let existingSameParticipant: { ws: WebSocket; att: AuthenticatedPlayerAttachment } | null = null;
    let otherActive: Array<{ ws: WebSocket; att: AuthenticatedPlayerAttachment }> = [];
    for (const [peerWs, peerAtt] of activeMap.entries()) {
      if (peerAtt.participantId === participantId) {
        existingSameParticipant = { ws: peerWs, att: peerAtt };
      } else {
        otherActive.push({ ws: peerWs, att: peerAtt });
      }
    }

    if (otherActive.length >= effectiveMaxPlayers) {
      const stillAlive: typeof otherActive = [];
      for (const entry of otherActive) {
        if (now - entry.att.lastSeenAt > MUSEUM_RT_STALE_SOCKET_TIMEOUT_MS) {
          activeMap.delete(entry.ws);
          try {
            entry.ws.close(1001, "stale_timeout");
          } catch {
            // Ignore
          }
        } else {
          stillAlive.push(entry);
        }
      }
      otherActive = stillAlive;
    }

    if (otherActive.length >= effectiveMaxPlayers) {
      sendError(
        ws,
        "room_full",
        `This museum room already has ${effectiveMaxPlayers} visitors.`,
      );
      try {
        ws.close(4001, "room_full");
      } catch {
        // Ignore
      }
      return;
    }

    // Restore pose from replaced session OR 60s SQLite disconnect snapshot OR ticket spawn
    let x = payload.spawn.x;
    let y = 0;
    let z = payload.spawn.z;
    let rotY = normalizeAngleDeg(payload.spawn.rotY);
    let cameraMode: MuseumCameraMode = "first";
    let characterBase: MuseumCharacterBase = msg.characterBase ?? payload.characterBase;
    let displayName = msg.displayName ?? payload.displayName;
    let restoredAvatar: AvatarAppearance | null = null;
    let restored = false;

    if (existingSameParticipant) {
      x = existingSameParticipant.att.x;
      y = existingSameParticipant.att.y;
      z = existingSameParticipant.att.z;
      rotY = normalizeAngleDeg(existingSameParticipant.att.rotY);
      cameraMode = existingSameParticipant.att.cameraMode;
      characterBase = msg.characterBase ?? existingSameParticipant.att.characterBase;
      displayName = msg.displayName ?? existingSameParticipant.att.displayName;
      restoredAvatar = existingSameParticipant.att.avatar ?? null;
      restored = true;
      activeMap.delete(existingSameParticipant.ws);
      try {
        existingSameParticipant.ws.close(4005, "replaced_by_reconnect");
      } catch {
        // Ignore
      }
      this.sql.exec(
        "DELETE FROM rt_disconnected_participants WHERE participant_id = ?",
        participantId,
      );
      if (participantId === payload.role) {
        this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = ?", payload.role);
      }
    } else {
      const expiryCutoff = now - MUSEUM_RT_RECONNECT_GRACE_MS;
      this.sql.exec(
        "DELETE FROM rt_disconnected_participants WHERE disconnected_at < ?",
        expiryCutoff,
      );
      this.sql.exec("DELETE FROM rt_disconnected_players WHERE disconnected_at < ?", expiryCutoff);

      const savedRows = this.sql
        .exec<DisconnectedParticipantRow>(
          `SELECT participant_id, role, display_name, character_base, avatar_json, camera_mode, x, y, z, rot_y, disconnected_at
           FROM rt_disconnected_participants WHERE participant_id = ?`,
          participantId,
        )
        .toArray();
      const snap = savedRows[0];
      if (snap && now - snap.disconnected_at <= MUSEUM_RT_RECONNECT_GRACE_MS) {
        x = snap.x;
        y = snap.y;
        z = snap.z;
        rotY = normalizeAngleDeg(snap.rot_y);
        cameraMode = snap.camera_mode === "third" ? "third" : "first";
        characterBase =
          msg.characterBase ?? (snap.character_base === "male" ? "male" : "female");
        displayName = msg.displayName ?? snap.display_name;
        if (snap.avatar_json) {
          try {
            const parsed = AvatarAppearanceSchema.safeParse(JSON.parse(snap.avatar_json));
            if (parsed.success) {
              restoredAvatar = parsed.data;
            }
          } catch {
            // Ignore malformed persisted avatar_json
          }
        }
        restored = true;
        this.sql.exec(
          "DELETE FROM rt_disconnected_participants WHERE participant_id = ?",
          participantId,
        );
      } else if (participantId === payload.role) {
        // Seamless fallback for pre-upgrade DO snapshots stored in legacy `rt_disconnected_players`
        const legacyRows = this.sql
          .exec<LegacyDisconnectedPlayerRow>(
            `SELECT role, display_name, character_base, camera_mode, x, y, z, rot_y, disconnected_at
             FROM rt_disconnected_players WHERE role = ?`,
            payload.role,
          )
          .toArray();
        const legacy = legacyRows[0];
        if (legacy && now - legacy.disconnected_at <= MUSEUM_RT_RECONNECT_GRACE_MS) {
          x = legacy.x;
          y = legacy.y;
          z = legacy.z;
          rotY = normalizeAngleDeg(legacy.rot_y);
          cameraMode = legacy.camera_mode === "third" ? "third" : "first";
          characterBase =
            msg.characterBase ?? (legacy.character_base === "male" ? "male" : "female");
          displayName = msg.displayName ?? legacy.display_name;
          restored = true;
          this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = ?", payload.role);
        }
      }
    }

    const authenticated: AuthenticatedPlayerAttachment = {
      kind: "museum_v2",
      phase: "authenticated",
      museumId: pending.museumId,
      participantId,
      role: payload.role,
      protocolVersion: msg.protocolVersion === 2 ? 2 : 1,
      displayName,
      characterBase,
      avatar: restoredAvatar,
      cameraMode,
      animState: "idle",
      x,
      y,
      z,
      rotY,
      vx: 0,
      vz: 0,
      lastSeq: 0,
      lastMoveAt: 0,
      lastTokenRefillAt: now,
      lastSeenAt: now,
      moveTokens: MUSEUM_RT_MOVE_BURST,
      chatTimestamps: [],
      lastProfileAt: 0,
      lastEmoteAt: 0,
      lastHeartAt: 0,
      lastPointerAt: 0,
      emoteId: null,
      emoteUntilMs: 0,
      voiceConnected: false,
      voiceMuted: true,
      voiceSpeaking: false,
    };

    writeSocketAttachment(ws, authenticated);
    activeMap.set(ws, authenticated);

    const allPlayers = [
      ...otherActive.map((e) => toPublicSnapshot(e.att, now)),
      toPublicSnapshot(authenticated, now),
    ];

    sendMsg(ws, {
      type: "welcome",
      museumId: pending.museumId,
      selfRole: authenticated.role,
      selfParticipantId: authenticated.participantId,
      maxPlayers: effectiveMaxPlayers,
      restored,
      serverTime: now,
      players: allPlayers,
      followState: freshMeta.followState,
      pointedArtwork: freshMeta.pointedArtwork,
    });

    if (otherActive.length > 0) {
      const selfSnap = toPublicSnapshot(authenticated, now);
      const wireJoined = JSON.stringify({
        type: "player_joined",
        museumId: pending.museumId,
        player: selfSnap,
        serverTime: now,
      } satisfies MuseumRtServerMessage);
      const wireState = JSON.stringify({
        type: "state",
        museumId: pending.museumId,
        serverTime: now,
        players: allPlayers,
      } satisfies MuseumRtServerMessage);
      for (const peer of otherActive) {
        if (!sendRaw(peer.ws, wireJoined)) {
          activeMap.delete(peer.ws);
          continue;
        }
        // Only legacy v1 peers need the redundant `state` mirror on join; v2 peers update roster from `player_joined`
        if (peer.att.protocolVersion !== 2) {
          sendRaw(peer.ws, wireState);
        }
      }
    }
  }

  /**
   * Handles socket close/error for Phase 6 museum sockets.
   * Returns `true` if handled as `museum_v2`, `false` if legacy Spike B.
   */
  public handleClose(ws: WebSocket, code: number, reason: string): boolean {
    const warmAtt = this.activeCache?.get(ws) ?? null;
    const att = warmAtt ?? readSocketAttachment(ws);
    if (!att) return false;

    const ackClose = () => {
      try {
        const safeCode =
          code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 && code !== 1015
            ? code
            : 1000;
        ws.close(safeCode, (reason || "").slice(0, 120));
      } catch {
        // Socket already closed
      }
    };
    if (att.phase !== "authenticated") {
      ackClose();
      return true;
    }

    const activeMap = this.getActiveMap();
    activeMap.delete(ws);
    this.dirtyPoses.delete(att.participantId);

    const now = this.nowFn();
    // If another newer socket already replaced this participant, do NOT emit departure or overwrite snapshot
    let otherSameParticipant = false;
    for (const [peerWs, peerAtt] of activeMap.entries()) {
      if (peerWs !== ws && peerAtt.participantId === att.participantId) {
        otherSameParticipant = true;
        break;
      }
    }
    if (otherSameParticipant || code === 4005 || reason === "replaced_by_reconnect") {
      ackClose();
      return true;
    }

    const isRevokedOrDeleted =
      code === 4003 ||
      code === 4004 ||
      reason === "share_revoked" ||
      reason === "museum_deleted";
    const isIntentionalLeave = code === 1000 && reason === "client_leave";

    if (!isRevokedOrDeleted && !isIntentionalLeave) {
      this.ensureTables();
      this.sql.exec(
        `INSERT OR REPLACE INTO rt_disconnected_participants
         (participant_id, role, display_name, character_base, avatar_json, camera_mode, x, y, z, rot_y, disconnected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        att.participantId,
        att.role,
        att.displayName,
        att.characterBase,
        att.avatar ? JSON.stringify(att.avatar) : null,
        att.cameraMode,
        att.x,
        att.y,
        att.z,
        att.rotY,
        now,
      );
    }

    // Flush any pending poses from remaining players before emitting departure
    if (this.dirtyPoses.size > 0) {
      this.flushDirtyPoses();
    }
    if (activeMap.size === 0) {
      this.clearBatchTimer();
    }

    // Cleanly reset Follow-Me & pointed artwork owned by the departing player so partner is never stuck
    const meta = this.getHydratedMeta(att.museumId);
    const follow = meta.followState;
    const ownsFollow =
      follow.status !== "idle" &&
      (follow.leaderParticipantId === att.participantId ||
        follow.followerParticipantId === att.participantId ||
        (!follow.leaderParticipantId &&
          (follow.leaderRole === att.role || follow.followerRole === att.role)));
    if (ownsFollow) {
      const idleFollow: MuseumRtFollowState = { ...DEFAULT_FOLLOW_STATE, updatedAt: now };
      this.saveFollowState(att.museumId, idleFollow);
      this.broadcastToAuthenticated(
        {
          type: "follow_state",
          museumId: att.museumId,
          followState: idleFollow,
        },
        ws,
      );
    }

    const ptr = meta.pointedArtwork;
    const ownsPointer =
      ptr !== null &&
      (ptr.senderParticipantId
        ? ptr.senderParticipantId === att.participantId
        : ptr.senderRole === att.role);
    if (ownsPointer) {
      this.savePointedArtwork(att.museumId, null);
      this.broadcastToAuthenticated(
        {
          type: "artwork_pointer",
          museumId: att.museumId,
          pointedArtwork: null,
        },
        ws,
      );
    }

    const leftReason =
      code === 4003 || reason === "share_revoked"
        ? "revoked"
        : code === 4004 || reason === "museum_deleted"
          ? "deleted"
          : reason === "stale_timeout"
            ? "stale"
            : "disconnected";

    if (activeMap.size > 0) {
      const wireLeft = JSON.stringify({
        type: "player_left",
        museumId: att.museumId,
        role: att.role,
        participantId: att.participantId,
        reason: leftReason,
        serverTime: now,
      } satisfies MuseumRtServerMessage);

      let wireLegacyState: string | null = null;
      for (const [peerWs, peerAtt] of activeMap.entries()) {
        if (peerWs === ws) continue;
        if (!sendRaw(peerWs, wireLeft)) {
          activeMap.delete(peerWs);
          continue;
        }
        if (peerAtt.protocolVersion !== 2) {
          if (wireLegacyState === null) {
            const remainingSnapshots: MuseumRtPlayerSnapshot[] = [];
            for (const a of activeMap.values()) {
              remainingSnapshots.push(toPublicSnapshot(a, now));
            }
            wireLegacyState = JSON.stringify({
              type: "state",
              museumId: att.museumId,
              serverTime: now,
              players: remainingSnapshots,
            } satisfies MuseumRtServerMessage);
          }
          sendRaw(peerWs, wireLegacyState);
        }
      }
    }

    ackClose();
    return true;
  }

  /**
   * Internal authenticated admin action called when Creator taps "Stop Sharing".
   * Immediately disconnects all active guests, blocks already-minted guest tickets, and clears guest snapshots.
   */
  public revokeGuest(museumId: string): { evicted: boolean; evictedCount: number } {
    const now = this.nowFn();
    const meta = this.getHydratedMeta(museumId);
    meta.revokedGuestBeforeMs = now + 1;
    this.sql.exec(
      `UPDATE rt_room_meta SET revoked_guest_before_ms = ? WHERE museum_id = ?`,
      now + 1,
      museumId,
    );
    this.sql.exec("DELETE FROM rt_disconnected_participants WHERE role = 'guest'");
    this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = 'guest'");

    const activeMap = this.getActiveMap(true);
    const guestSockets: WebSocket[] = [];
    for (const [ws, att] of activeMap.entries()) {
      if (att.role === "guest") {
        guestSockets.push(ws);
      }
    }

    for (const guestWs of guestSockets) {
      sendError(guestWs, "share_revoked", "Sharing was stopped by the creator.");
      try {
        guestWs.close(4003, "share_revoked");
      } catch {
        // Ignore
      }
      this.handleClose(guestWs, 4003, "share_revoked");
    }
    return { evicted: guestSockets.length > 0, evictedCount: guestSockets.length };
  }

  /**
   * Internal authenticated admin action called when Creator taps "Delete Everything".
   * Permanently closes the museum room, disconnects all active sockets, and wipes reconnect snapshots.
   */
  public closeRoom(museumId: string): { disconnectedCount: number } {
    this.clearBatchTimer();
    this.dirtyPoses.clear();

    const meta = this.getHydratedMeta(museumId);
    meta.closed = true;
    meta.followState = { ...DEFAULT_FOLLOW_STATE };
    meta.pointedArtwork = null;
    this.sql.exec(
      `UPDATE rt_room_meta SET closed = 1, follow_json = NULL, pointer_json = NULL WHERE museum_id = ?`,
      museumId,
    );
    this.sql.exec("DELETE FROM rt_disconnected_participants");
    this.sql.exec("DELETE FROM rt_disconnected_players");

    let count = 0;
    for (const ws of this.ctx.getWebSockets("museum_v2")) {
      count += 1;
      sendError(ws, "museum_deleted", "This museum has been permanently deleted.");
      try {
        ws.close(4004, "museum_deleted");
      } catch {
        // Ignore
      }
    }
    this.activeCache?.clear();
    return { disconnectedCount: count };
  }

  /**
   * Phase 7 — Internal authenticated event fired by `our-museum-api` ONLY after a guestbook
   * entry has been persistently committed to D1. Broadcasts strictly to authenticated sockets
   * inside this exact museum room (`museum:<museumId>`).
   */
  public broadcastGuestbookAdded(
    museumId: string,
    entry: {
      id: string;
      slotId: string;
      authorRole: "host" | "guest";
      text: string;
      color?: string;
      createdAt: string;
    },
    revision: number,
  ): { deliveredCount: number } {
    const now = this.nowFn();
    const activeMap = this.getActiveMap(true);
    let delivered = 0;
    const wire = JSON.stringify({
      type: "guestbook_added",
      museumId,
      entry,
      revision,
      serverTime: now,
    } satisfies MuseumRtServerMessage);

    for (const [ws, att] of activeMap.entries()) {
      if (att.museumId !== museumId) continue;
      if (sendRaw(ws, wire)) {
        delivered += 1;
      } else {
        activeMap.delete(ws);
      }
    }
    return { deliveredCount: delivered };
  }

  /**
   * Phase 7 — Internal authenticated event fired by `our-museum-api` ONLY after owner deletion
   * has been persistently committed to D1.
   */
  public broadcastGuestbookDeleted(
    museumId: string,
    entryId: string,
    revision: number,
  ): { deliveredCount: number } {
    const now = this.nowFn();
    const activeMap = this.getActiveMap(true);
    let delivered = 0;
    const wire = JSON.stringify({
      type: "guestbook_deleted",
      museumId,
      entryId,
      revision,
      serverTime: now,
    } satisfies MuseumRtServerMessage);

    for (const [ws, att] of activeMap.entries()) {
      if (att.museumId !== museumId) continue;
      if (sendRaw(ws, wire)) {
        delivered += 1;
      } else {
        activeMap.delete(ws);
      }
    }
    return { deliveredCount: delivered };
  }
}
