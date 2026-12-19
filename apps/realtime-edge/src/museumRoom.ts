import {
  MUSEUM_RT_AUTH_TIMEOUT_MS,
  MUSEUM_RT_CHAT_MAX_PER_WINDOW,
  MUSEUM_RT_CHAT_WINDOW_MS,
  MUSEUM_RT_EMOTE_COOLDOWN_MS,
  MUSEUM_RT_HEART_COOLDOWN_MS,
  MUSEUM_RT_MAX_FRAME_BYTES,
  MUSEUM_RT_MAX_PLAYERS,
  MUSEUM_RT_MOVE_BURST,
  MUSEUM_RT_MOVE_HZ_LIMIT,
  MUSEUM_RT_POINTER_COOLDOWN_MS,
  MUSEUM_RT_RECONNECT_GRACE_MS,
  MUSEUM_RT_STALE_SOCKET_TIMEOUT_MS,
  MuseumRtClientMessageSchema,
  verifyMuseumRealtimeTicket,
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
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import type { HibernatableWebSocket, RoomContextLike, RoomSqlStorageLike } from "./room.js";

/**
 * Phase 6 Authenticated Private Museum Room Controller for Cloudflare SQLite Durable Objects.
 *
 * Security & Hibernation Architecture:
 * - Zero credentials in WebSocket URLs: sockets connect to `/ws/museum?m=<museumId>` in a strict
 *   `pending_auth` state and receive ZERO room data until a valid, short-lived, single-use
 *   HMAC-SHA256 ticket is verified in the first `auth` message.
 * - Role (`host` | `guest`) and museum binding come EXCLUSIVELY from the signed backend ticket.
 * - Active player state lives in WebSocket attachments (`serializeAttachment`) so 10-15 Hz
 *   movement updates perform ZERO SQLite writes.
 * - Durable room metadata (`revoked_guest_before_ms`, `closed`, `bounds`, `artworkIds`,
 *   `followState`, `pointedArtwork`), replay protection (`rt_used_tickets`), and 60s reconnect
 *   snapshots (`rt_disconnected_players`) persist in DO SQLite across hibernation/eviction.
 */

const MAX_PENDING_AUTH_SOCKETS = 4;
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
  role: MuseumRealtimeRole;
  displayName: string;
  characterBase: MuseumCharacterBase;
  cameraMode: MuseumCameraMode;
  animState: MuseumAnimState;
  x: number;
  y: number;
  z: number;
  rotY: number;
  lastSeq: number;
  lastMoveAt: number;
  lastSeenAt: number;
  moveTokens: number;
  chatTimestamps: number[];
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

interface DisconnectedPlayerRow {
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

function readSocketAttachment(ws: WebSocket): MuseumSocketAttachment | null {
  try {
    const raw = (ws as unknown as HibernatableWebSocket).deserializeAttachment();
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Partial<MuseumSocketAttachment>;
    if (obj.kind !== "museum_v2") return null;
    if (obj.phase === "pending_auth" && typeof obj.museumId === "string") {
      return obj as PendingAuthAttachment;
    }
    if (
      obj.phase === "authenticated" &&
      typeof obj.museumId === "string" &&
      (obj.role === "host" || obj.role === "guest")
    ) {
      return obj as AuthenticatedPlayerAttachment;
    }
    return null;
  } catch {
    return null;
  }
}

function writeSocketAttachment(ws: WebSocket, att: MuseumSocketAttachment): void {
  (ws as unknown as HibernatableWebSocket).serializeAttachment(att);
}

function sendMsg(ws: WebSocket, msg: MuseumRtServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket closed mid-send
  }
}

function sendError(ws: WebSocket, code: MuseumRtErrorCode, message: string): void {
  sendMsg(ws, { type: "error", code, message });
}

function toPublicSnapshot(att: AuthenticatedPlayerAttachment, now: number): MuseumRtPlayerSnapshot {
  const emoteActive = att.emoteId !== null && att.emoteUntilMs > now;
  return {
    role: att.role,
    displayName: att.displayName,
    characterBase: att.characterBase,
    cameraMode: att.cameraMode,
    animState: att.animState,
    x: att.x,
    y: att.y,
    z: att.z,
    rotY: att.rotY,
    lastAckSeq: att.lastSeq,
    emoteId: emoteActive ? att.emoteId : null,
    emoteUntilMs: emoteActive ? att.emoteUntilMs : 0,
    voiceConnected: att.voiceConnected,
    voiceMuted: att.voiceMuted,
    voiceSpeaking: att.voiceSpeaking,
  };
}

const DEFAULT_FOLLOW_STATE: MuseumRtFollowState = {
  status: "idle",
  leaderRole: null,
  followerRole: null,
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

export class MuseumMultiplayerController {
  private tablesReady = false;

  constructor(
    private readonly ctx: RoomContextLike,
    private readonly sql: RoomSqlStorageLike,
    private readonly ticketSecret: string,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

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
    this.tablesReady = true;
  }

  private getRoomMeta(museumId: string): RoomMetaRow {
    this.ensureTables();
    const rows = this.sql
      .exec<RoomMetaRow>(
        `SELECT museum_id, closed, revoked_guest_before_ms, bounds_json, artwork_ids_json, follow_json, pointer_json
         FROM rt_room_meta WHERE museum_id = ?`,
        museumId,
      )
      .toArray();
    if (rows[0]) return rows[0];
    this.sql.exec(
      `INSERT OR IGNORE INTO rt_room_meta (museum_id, closed, revoked_guest_before_ms) VALUES (?, 0, 0)`,
      museumId,
    );
    return {
      museum_id: museumId,
      closed: 0,
      revoked_guest_before_ms: 0,
      bounds_json: null,
      artwork_ids_json: null,
      follow_json: null,
      pointer_json: null,
    };
  }

  private parseBounds(meta: RoomMetaRow): MuseumRealtimeBounds {
    if (meta.bounds_json) {
      try {
        return JSON.parse(meta.bounds_json) as MuseumRealtimeBounds;
      } catch {
        // Fallback below
      }
    }
    return { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  }

  private parseArtworkIds(meta: RoomMetaRow): Set<string> {
    if (!meta.artwork_ids_json) return new Set();
    try {
      const arr = JSON.parse(meta.artwork_ids_json) as unknown;
      if (Array.isArray(arr)) {
        return new Set(arr.filter((v): v is string => typeof v === "string"));
      }
    } catch {
      // Ignore corrupt JSON
    }
    return new Set();
  }

  private parseFollowState(meta: RoomMetaRow): MuseumRtFollowState {
    if (!meta.follow_json) return { ...DEFAULT_FOLLOW_STATE };
    try {
      return JSON.parse(meta.follow_json) as MuseumRtFollowState;
    } catch {
      return { ...DEFAULT_FOLLOW_STATE };
    }
  }

  private parsePointedArtwork(meta: RoomMetaRow): MuseumRtPointedArtwork | null {
    if (!meta.pointer_json) return null;
    try {
      return JSON.parse(meta.pointer_json) as MuseumRtPointedArtwork;
    } catch {
      return null;
    }
  }

  private saveFollowState(museumId: string, state: MuseumRtFollowState): void {
    this.ensureTables();
    this.getRoomMeta(museumId);
    this.sql.exec(
      `UPDATE rt_room_meta SET follow_json = ? WHERE museum_id = ?`,
      JSON.stringify(state),
      museumId,
    );
  }

  private savePointedArtwork(museumId: string, ptr: MuseumRtPointedArtwork | null): void {
    this.ensureTables();
    this.getRoomMeta(museumId);
    this.sql.exec(
      `UPDATE rt_room_meta SET pointer_json = ? WHERE museum_id = ?`,
      ptr ? JSON.stringify(ptr) : null,
      museumId,
    );
  }

  private updateRoomBoundsAndArtworks(
    museumId: string,
    bounds: MuseumRealtimeBounds,
    artworkIds: string[],
  ): void {
    this.ensureTables();
    this.getRoomMeta(museumId);
    this.sql.exec(
      `UPDATE rt_room_meta SET bounds_json = ?, artwork_ids_json = ? WHERE museum_id = ?`,
      JSON.stringify(bounds),
      JSON.stringify(artworkIds),
      museumId,
    );
  }

  private getAuthenticatedSockets(): Array<{ ws: WebSocket; att: AuthenticatedPlayerAttachment }> {
    const out: Array<{ ws: WebSocket; att: AuthenticatedPlayerAttachment }> = [];
    for (const ws of this.ctx.getWebSockets("museum_v2")) {
      const att = readSocketAttachment(ws);
      if (att && att.phase === "authenticated") {
        out.push({ ws, att });
      }
    }
    return out;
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

  private broadcastToAuthenticated(msg: MuseumRtServerMessage): void {
    for (const { ws } of this.getAuthenticatedSockets()) {
      sendMsg(ws, msg);
    }
  }

  private broadcastState(museumId: string, now: number): void {
    const active = this.getAuthenticatedSockets();
    const players = active.map((e) => toPublicSnapshot(e.att, now));
    const msg: MuseumRtServerMessage = {
      type: "state",
      museumId,
      serverTime: now,
      players,
    };
    for (const { ws } of active) {
      sendMsg(ws, msg);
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
    const meta = this.getRoomMeta(museumId);
    const [client, server] = createPair();

    if (meta.closed === 1) {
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

    if (livePendingCount >= MAX_PENDING_AUTH_SOCKETS) {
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
    const att = readSocketAttachment(ws);
    if (!att) return false;

    const text =
      typeof rawMessage === "string"
        ? rawMessage
        : new TextDecoder().decode(new Uint8Array(rawMessage));
    const byteLen = new TextEncoder().encode(text).byteLength;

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

    // Re-check room closure / guest revocation on every active message (defense in depth)
    const meta = this.getRoomMeta(att.museumId);
    if (meta.closed === 1) {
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
      // Token-bucket rate limiter (~18 Hz sustained, burst 4)
      const elapsedSec = att.lastMoveAt > 0 ? Math.max(0, (now - att.lastMoveAt) / 1000) : 1;
      const replenished = Math.min(
        MUSEUM_RT_MOVE_BURST,
        att.moveTokens + elapsedSec * MUSEUM_RT_MOVE_HZ_LIMIT,
      );
      if (replenished < 1) {
        att.moveTokens = replenished;
        writeSocketAttachment(ws, att);
        return true; // Quietly drop excess frames above rate cap
      }

      // Drop out-of-order / stale sequence numbers
      if (msg.seq <= att.lastSeq) {
        writeSocketAttachment(ws, att);
        return true;
      }

      const bounds = this.parseBounds(meta);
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
      att.rotY = Number(msg.rotY.toFixed(2));
      att.animState = msg.animState;
      att.cameraMode = msg.cameraMode;
      att.lastSeq = msg.seq;
      att.lastMoveAt = now;
      att.moveTokens = replenished - 1;
      writeSocketAttachment(ws, att);
      this.broadcastState(att.museumId, now);
      return true;
    }

    if (msg.type === "profile") {
      if (msg.characterBase) att.characterBase = msg.characterBase;
      if (msg.displayName) att.displayName = msg.displayName;
      if (msg.cameraMode) att.cameraMode = msg.cameraMode;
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
        senderName: att.displayName,
        ts: now,
      });
      return true;
    }

    if (msg.type === "follow_request") {
      const otherRole: MuseumRealtimeRole = att.role === "host" ? "guest" : "host";
      const otherActive = this.getAuthenticatedSockets().some((e) => e.att.role === otherRole);
      if (!otherActive) {
        sendError(ws, "invalid_message", "No partner is currently connected to invite.");
        return true;
      }
      const nextFollow: MuseumRtFollowState = {
        status: "pending",
        leaderRole: att.role,
        followerRole: otherRole,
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
      const current = this.parseFollowState(meta);
      if (current.status !== "pending" || current.followerRole !== att.role) {
        return true;
      }
      const nextFollow: MuseumRtFollowState = msg.accept
        ? {
            status: "active",
            leaderRole: current.leaderRole,
            followerRole: att.role,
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

      const validIds = this.parseArtworkIds(meta);
      if (validIds.size > 0 && !validIds.has(msg.artworkId)) {
        sendError(ws, "invalid_artwork", "Artwork not found in this museum.");
        return true;
      }

      const ptr: MuseumRtPointedArtwork = {
        artworkId: msg.artworkId,
        senderRole: att.role,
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
    msg: { ticket: string; characterBase?: MuseumCharacterBase; displayName?: string },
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
      sendError(ws, code, verified.reason === "expired" ? "Room ticket expired." : "Invalid room ticket.");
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

    const meta = this.getRoomMeta(pending.museumId);
    if (meta.closed === 1) {
      sendError(ws, "museum_deleted", "This museum has been deleted.");
      try {
        ws.close(4004, "museum_deleted");
      } catch {
        // Ignore
      }
      return;
    }

    if (payload.role === "guest" && payload.iat < meta.revoked_guest_before_ms) {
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

    // Update room bounds & valid artwork IDs from trusted backend ticket
    this.updateRoomBoundsAndArtworks(pending.museumId, payload.bounds, payload.artworkIds);

    // Check active sockets: replace duplicate same-role session OR enforce strict 2-player cap
    const active = this.getAuthenticatedSockets();
    const existingSameRole = active.find((e) => e.att.role === payload.role);
    let otherActive = active.filter((e) => e.att.role !== payload.role);

    if (otherActive.length >= MUSEUM_RT_MAX_PLAYERS) {
      const stillAlive: typeof otherActive = [];
      for (const entry of otherActive) {
        if (now - entry.att.lastSeenAt > MUSEUM_RT_STALE_SOCKET_TIMEOUT_MS) {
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

    if (otherActive.length >= MUSEUM_RT_MAX_PLAYERS) {
      sendError(ws, "room_full", "This museum room already has 2 visitors.");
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
    let rotY = payload.spawn.rotY;
    let cameraMode: MuseumCameraMode = "first";
    let characterBase: MuseumCharacterBase = msg.characterBase ?? payload.characterBase;
    let displayName = msg.displayName ?? payload.displayName;
    let restored = false;

    if (existingSameRole) {
      x = existingSameRole.att.x;
      y = existingSameRole.att.y;
      z = existingSameRole.att.z;
      rotY = existingSameRole.att.rotY;
      cameraMode = existingSameRole.att.cameraMode;
      characterBase = msg.characterBase ?? existingSameRole.att.characterBase;
      displayName = msg.displayName ?? existingSameRole.att.displayName;
      restored = true;
      try {
        existingSameRole.ws.close(4005, "replaced_by_reconnect");
      } catch {
        // Ignore
      }
      this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = ?", payload.role);
    } else {
      this.sql.exec(
        "DELETE FROM rt_disconnected_players WHERE disconnected_at < ?",
        now - MUSEUM_RT_RECONNECT_GRACE_MS,
      );
      const savedRows = this.sql
        .exec<DisconnectedPlayerRow>(
          `SELECT role, display_name, character_base, camera_mode, x, y, z, rot_y, disconnected_at
           FROM rt_disconnected_players WHERE role = ?`,
          payload.role,
        )
        .toArray();
      const snap = savedRows[0];
      if (snap && now - snap.disconnected_at <= MUSEUM_RT_RECONNECT_GRACE_MS) {
        x = snap.x;
        y = snap.y;
        z = snap.z;
        rotY = snap.rot_y;
        cameraMode = snap.camera_mode === "third" ? "third" : "first";
        characterBase =
          msg.characterBase ?? (snap.character_base === "male" ? "male" : "female");
        displayName = msg.displayName ?? snap.display_name;
        restored = true;
        this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = ?", payload.role);
      }
    }

    const authenticated: AuthenticatedPlayerAttachment = {
      kind: "museum_v2",
      phase: "authenticated",
      museumId: pending.museumId,
      role: payload.role,
      displayName,
      characterBase,
      cameraMode,
      animState: "idle",
      x,
      y,
      z,
      rotY,
      lastSeq: 0,
      lastMoveAt: 0,
      lastSeenAt: now,
      moveTokens: MUSEUM_RT_MOVE_BURST,
      chatTimestamps: [],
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

    const freshMeta = this.getRoomMeta(pending.museumId);
    const followState = this.parseFollowState(freshMeta);
    const pointedArtwork = this.parsePointedArtwork(freshMeta);

    const allPlayers = [
      ...otherActive.map((e) => toPublicSnapshot(e.att, now)),
      toPublicSnapshot(authenticated, now),
    ];

    sendMsg(ws, {
      type: "welcome",
      museumId: pending.museumId,
      selfRole: authenticated.role,
      restored,
      serverTime: now,
      players: allPlayers,
      followState,
      pointedArtwork,
    });

    const selfSnap = toPublicSnapshot(authenticated, now);
    for (const peer of otherActive) {
      sendMsg(peer.ws, {
        type: "player_joined",
        museumId: pending.museumId,
        player: selfSnap,
        serverTime: now,
      });
      sendMsg(peer.ws, {
        type: "state",
        museumId: pending.museumId,
        serverTime: now,
        players: allPlayers,
      });
    }
  }

  /**
   * Handles socket close/error for Phase 6 museum sockets.
   * Returns `true` if handled as `museum_v2`, `false` if legacy Spike B.
   */
  public handleClose(ws: WebSocket, code: number, reason: string): boolean {
    const att = readSocketAttachment(ws);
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

    const now = this.nowFn();
    // If another newer socket already replaced this role, do NOT emit departure or overwrite snapshot
    const otherSameRole = this.getAuthenticatedSockets().some(
      (e) => e.ws !== ws && e.att.role === att.role,
    );
    if (otherSameRole || code === 4005 || reason === "replaced_by_reconnect") {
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
        `INSERT OR REPLACE INTO rt_disconnected_players
         (role, display_name, character_base, camera_mode, x, y, z, rot_y, disconnected_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        att.role,
        att.displayName,
        att.characterBase,
        att.cameraMode,
        att.x,
        att.y,
        att.z,
        att.rotY,
        now,
      );
    }

    // Cleanly reset Follow-Me & pointed artwork owned by the departing player so partner is never stuck
    const meta = this.getRoomMeta(att.museumId);
    const follow = this.parseFollowState(meta);
    if (
      follow.status !== "idle" &&
      (follow.leaderRole === att.role || follow.followerRole === att.role)
    ) {
      const idleFollow: MuseumRtFollowState = { ...DEFAULT_FOLLOW_STATE, updatedAt: now };
      this.saveFollowState(att.museumId, idleFollow);
      for (const peer of this.getAuthenticatedSockets()) {
        if (peer.ws === ws) continue;
        sendMsg(peer.ws, {
          type: "follow_state",
          museumId: att.museumId,
          followState: idleFollow,
        });
      }
    }

    const ptr = this.parsePointedArtwork(meta);
    if (ptr && ptr.senderRole === att.role) {
      this.savePointedArtwork(att.museumId, null);
      for (const peer of this.getAuthenticatedSockets()) {
        if (peer.ws === ws) continue;
        sendMsg(peer.ws, {
          type: "artwork_pointer",
          museumId: att.museumId,
          pointedArtwork: null,
        });
      }
    }

    const leftReason =
      code === 4003 || reason === "share_revoked"
        ? "revoked"
        : code === 4004 || reason === "museum_deleted"
          ? "deleted"
          : reason === "stale_timeout"
            ? "stale"
            : "disconnected";

    const remaining = this.getAuthenticatedSockets().filter((e) => e.ws !== ws);
    const remainingSnapshots = remaining.map((e) => toPublicSnapshot(e.att, now));
    for (const peer of remaining) {
      sendMsg(peer.ws, {
        type: "player_left",
        museumId: att.museumId,
        role: att.role,
        reason: leftReason,
        serverTime: now,
      });
      sendMsg(peer.ws, {
        type: "state",
        museumId: att.museumId,
        serverTime: now,
        players: remainingSnapshots,
      });
    }

    ackClose();
    return true;
  }

  /**
   * Internal authenticated admin action called when Creator taps "Stop Sharing".
   * Immediately disconnects active guest, blocks already-minted guest tickets, and clears guest snapshot.
   */
  public revokeGuest(museumId: string): { evicted: boolean } {
    const now = this.nowFn();
    this.ensureTables();
    this.getRoomMeta(museumId);
    this.sql.exec(
      `UPDATE rt_room_meta SET revoked_guest_before_ms = ? WHERE museum_id = ?`,
      now + 1,
      museumId,
    );
    this.sql.exec("DELETE FROM rt_disconnected_players WHERE role = 'guest'");

    let evicted = false;
    for (const entry of this.getAuthenticatedSockets()) {
      if (entry.att.role === "guest") {
        evicted = true;
        sendError(entry.ws, "share_revoked", "Sharing was stopped by the creator.");
        try {
          entry.ws.close(4003, "share_revoked");
        } catch {
          // Ignore
        }
        this.handleClose(entry.ws, 4003, "share_revoked");
      }
    }
    return { evicted };
  }

  /**
   * Internal authenticated admin action called when Creator taps "Delete Everything".
   * Permanently closes the museum room, disconnects all active sockets, and wipes reconnect snapshots.
   */
  public closeRoom(museumId: string): { disconnectedCount: number } {
    this.ensureTables();
    this.getRoomMeta(museumId);
    this.sql.exec(
      `UPDATE rt_room_meta SET closed = 1, follow_json = NULL, pointer_json = NULL WHERE museum_id = ?`,
      museumId,
    );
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
    return { disconnectedCount: count };
  }
}
