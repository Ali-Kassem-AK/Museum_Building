import {
  IncomingMessageSchema,
  MAX_PLAYERS,
  MOVE_BURST_CAPACITY,
  MOVE_RATE_LIMIT_HZ,
  PlayerIdSchema,
  RECONNECT_GRACE_MS,
  RoomCodeSchema,
  STALE_SOCKET_TIMEOUT_MS,
  type PlayerAttachment,
  type PublicPlayerState,
  type ServerMessage,
} from "./protocol.js";

export interface HibernatableWebSocket {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export interface RoomContextLike {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
}

export interface SqlCursorLike<T = Record<string, unknown>> {
  toArray(): T[];
}

export interface RoomSqlStorageLike {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursorLike<T>;
}

interface DisconnectedRow {
  player_id: string;
  room_code: string;
  role: string;
  color: string;
  x: number;
  z: number;
  rot_y: number;
  disconnected_at: number;
}

export function toPublicPlayer(att: PlayerAttachment): PublicPlayerState {
  return {
    id: att.playerId,
    role: att.role,
    color: att.color,
    x: att.x,
    z: att.z,
    rotY: att.rotY,
    lastAckSeq: typeof att.lastSeq === "number" ? att.lastSeq : 0,
  };
}

function readAttachment(ws: WebSocket): PlayerAttachment | null {
  try {
    const raw = (ws as unknown as HibernatableWebSocket).deserializeAttachment();
    if (!raw || typeof raw !== "object") return null;
    const att = raw as Partial<PlayerAttachment>;
    if (
      typeof att.playerId === "string" &&
      typeof att.roomCode === "string" &&
      (att.role === "host" || att.role === "guest") &&
      typeof att.x === "number" &&
      typeof att.z === "number"
    ) {
      return {
        roomCode: att.roomCode,
        playerId: att.playerId,
        role: att.role,
        color: typeof att.color === "string" ? att.color : att.role === "host" ? "#6C9BD2" : "#E86A8A",
        x: att.x,
        z: att.z,
        rotY: typeof att.rotY === "number" ? att.rotY : 0,
        lastMoveAt: typeof att.lastMoveAt === "number" ? att.lastMoveAt : 0,
        lastSeenAt:
          typeof att.lastSeenAt === "number"
            ? att.lastSeenAt
            : typeof att.lastMoveAt === "number"
              ? att.lastMoveAt
              : 0,
        lastSeq: typeof att.lastSeq === "number" ? att.lastSeq : 0,
        moveTokens:
          typeof att.moveTokens === "number" && Number.isFinite(att.moveTokens)
            ? att.moveTokens
            : MOVE_BURST_CAPACITY,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeAttachment(ws: WebSocket, att: PlayerAttachment): void {
  (ws as unknown as HibernatableWebSocket).serializeAttachment(att);
}

function safeSend(ws: WebSocket, msg: ServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket closed mid-broadcast
  }
}

/**
 * Room controller for Cloudflare SQLite-backed Durable Objects with Hibernatable WebSockets.
 *
 * Persistence model:
 * - Active player state lives strictly in WebSocket attachments (`serializeAttachment`), so
 *   ordinary movement updates and RTT pings perform ZERO SQLite reads or writes.
 * - On unexpected disconnect, a single snapshot row is persisted in SQLite (`disconnected_players`)
 *   so reconnect restoration survives complete Durable Object eviction/hibernation for up to 60s.
 * - Snapshot rows are deleted immediately after successful restoration or pruned once expired.
 */
export class MuseumRoomController {
  private tableInitialized = false;

  constructor(
    private readonly ctx: RoomContextLike,
    private readonly sql: RoomSqlStorageLike,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  private ensureTable(): void {
    if (this.tableInitialized) return;
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS disconnected_players (
        player_id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        role TEXT NOT NULL,
        color TEXT NOT NULL,
        x REAL NOT NULL,
        z REAL NOT NULL,
        rot_y REAL NOT NULL,
        disconnected_at INTEGER NOT NULL
      )`,
    );
    this.tableInitialized = true;
  }

  private pruneExpiredSnapshots(now: number): void {
    this.ensureTable();
    const cutoff = now - RECONNECT_GRACE_MS;
    this.sql.exec("DELETE FROM disconnected_players WHERE disconnected_at < ?", cutoff);
  }

  private loadDisconnectSnapshot(
    playerId: string,
    roomCode: string,
    now: number,
  ): DisconnectedRow | null {
    this.pruneExpiredSnapshots(now);
    const rows = this.sql
      .exec<DisconnectedRow>(
        `SELECT player_id, room_code, role, color, x, z, rot_y, disconnected_at
         FROM disconnected_players
         WHERE player_id = ? AND room_code = ?`,
        playerId,
        roomCode,
      )
      .toArray();
    const row = rows[0];
    if (!row) return null;
    if (now - row.disconnected_at > RECONNECT_GRACE_MS) {
      this.deleteDisconnectSnapshot(playerId);
      return null;
    }
    return row;
  }

  private saveDisconnectSnapshot(att: PlayerAttachment, now: number): void {
    this.pruneExpiredSnapshots(now);
    this.sql.exec(
      `INSERT OR REPLACE INTO disconnected_players
       (player_id, room_code, role, color, x, z, rot_y, disconnected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      att.playerId,
      att.roomCode,
      att.role,
      att.color,
      att.x,
      att.z,
      att.rotY,
      now,
    );
  }

  private deleteDisconnectSnapshot(playerId: string): void {
    this.ensureTable();
    this.sql.exec("DELETE FROM disconnected_players WHERE player_id = ?", playerId);
  }

  private getActiveEntries(): Array<{ ws: WebSocket; att: PlayerAttachment }> {
    const entries: Array<{ ws: WebSocket; att: PlayerAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att) entries.push({ ws, att });
    }
    return entries;
  }

  private broadcastState(roomCode: string, serverTime: number = this.nowFn()): void {
    const entries = this.getActiveEntries();
    const players = entries.map((e) => toPublicPlayer(e.att));
    const msg: ServerMessage = { type: "state", roomCode, serverTime, players };
    for (const { ws } of entries) {
      safeSend(ws, msg);
    }
  }

  handleWebSocketUpgrade(
    request: Request,
    createPair: () => [WebSocket, WebSocket] = () => {
      const pair = new WebSocketPair();
      return [pair[0], pair[1]];
    },
  ): Response {
    const url = new URL(request.url);
    const rawRoom = url.searchParams.get("room") ?? "love-1";
    const roomParsed = RoomCodeSchema.safeParse(rawRoom);
    const roomCode = roomParsed.success ? roomParsed.data : "love-1";

    const rawPlayerId = url.searchParams.get("playerId");
    const parsedPlayerId = rawPlayerId ? PlayerIdSchema.safeParse(rawPlayerId) : null;
    const requestedId =
      parsedPlayerId && parsedPlayerId.success ? parsedPlayerId.data : crypto.randomUUID();

    const now = this.nowFn();
    const active = this.getActiveEntries();
    const existingSameId = active.find((e) => e.att.playerId === requestedId);
    let otherActive = active.filter((e) => e.att.playerId !== requestedId);

    // If the room appears full, evict any stale zombie sockets (live clients ping every 2s)
    if (otherActive.length >= MAX_PLAYERS) {
      const stillAlive: typeof otherActive = [];
      for (const entry of otherActive) {
        if (now - entry.att.lastSeenAt > STALE_SOCKET_TIMEOUT_MS) {
          try {
            entry.ws.close(1001, "stale_timeout");
          } catch {
            // Ignore already-closed zombie socket
          }
        } else {
          stillAlive.push(entry);
        }
      }
      otherActive = stillAlive;
    }

    const [client, server] = createPair();

    // Enforce server-authoritative 2-player cap
    if (otherActive.length >= MAX_PLAYERS) {
      server.accept();
      safeSend(server, {
        type: "error",
        code: "room_full",
        message: "This room already has 2 players.",
      });
      server.close(4001, "room_full");
      return new Response(null, { status: 101, webSocket: client });
    }

    // Determine restored state (duplicate/stale socket replacement OR SQLite snapshot after eviction)
    let attachment: PlayerAttachment;
    let restored = false;

    if (existingSameId) {
      attachment = {
        ...existingSameId.att,
        roomCode,
        lastMoveAt: 0,
        lastSeenAt: now,
        lastSeq: 0,
        moveTokens: MOVE_BURST_CAPACITY,
      };
      restored = true;
      try {
        existingSameId.ws.close(1000, "replaced_by_reconnect");
      } catch {
        // Ignore already-closed stale socket
      }
      this.deleteDisconnectSnapshot(requestedId);
    } else {
      const snapshot = this.loadDisconnectSnapshot(requestedId, roomCode, now);
      if (snapshot) {
        this.deleteDisconnectSnapshot(requestedId);
        const takenRoles = new Set(otherActive.map((e) => e.att.role));
        const savedRole: "host" | "guest" = snapshot.role === "host" ? "host" : "guest";
        const role: "host" | "guest" = takenRoles.has(savedRole)
          ? takenRoles.has("host")
            ? "guest"
            : "host"
          : savedRole;
        attachment = {
          roomCode,
          playerId: requestedId,
          role,
          color: role === "host" ? "#6C9BD2" : "#E86A8A",
          x: snapshot.x,
          z: snapshot.z,
          rotY: snapshot.rot_y,
          lastMoveAt: 0,
          lastSeenAt: now,
          lastSeq: 0,
          moveTokens: MOVE_BURST_CAPACITY,
        };
        restored = true;
      } else {
        const hostTaken = otherActive.some((e) => e.att.role === "host");
        const role: "host" | "guest" = hostTaken ? "guest" : "host";
        attachment = {
          roomCode,
          playerId: requestedId,
          role,
          color: role === "host" ? "#6C9BD2" : "#E86A8A",
          x: role === "host" ? -1.5 : 1.5,
          z: 0,
          rotY: 0,
          lastMoveAt: 0,
          lastSeenAt: now,
          lastSeq: 0,
          moveTokens: MOVE_BURST_CAPACITY,
        };
      }
    }

    // Accept via Durable Object Hibernation API (NEVER plain server.accept())
    this.ctx.acceptWebSocket(server, [attachment.playerId]);
    writeAttachment(server, attachment);

    const allPlayers = [
      ...otherActive.map((e) => toPublicPlayer(e.att)),
      toPublicPlayer(attachment),
    ];

    safeSend(server, {
      type: "welcome",
      roomCode,
      selfId: attachment.playerId,
      role: attachment.role,
      restored,
      serverTime: now,
      players: allPlayers,
    });

    const stateMsg: ServerMessage = {
      type: "state",
      roomCode,
      serverTime: now,
      players: allPlayers,
    };
    for (const { ws } of otherActive) {
      safeSend(ws, stateMsg);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Handles incoming messages. Performs ZERO SQLite reads or writes — active movement state
   * is updated strictly on the hibernatable WebSocket attachment.
   */
  handleMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): void {
    const att = readAttachment(ws);
    if (!att) return;

    if (typeof rawMessage !== "string" || rawMessage.length > 1024) {
      safeSend(ws, {
        type: "error",
        code: "invalid_message",
        message: "Expected a small JSON text payload.",
      });
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawMessage);
    } catch {
      safeSend(ws, {
        type: "error",
        code: "invalid_message",
        message: "Malformed JSON payload.",
      });
      return;
    }

    const parsed = IncomingMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      safeSend(ws, {
        type: "error",
        code: "invalid_message",
        message: "Invalid message payload.",
      });
      return;
    }

    const msg = parsed.data;
    const now = this.nowFn();
    if (msg.type === "rtt_ping") {
      writeAttachment(ws, { ...att, lastSeenAt: now });
      safeSend(ws, {
        type: "rtt_pong",
        t: msg.t,
        serverTime: now,
      });
      return;
    }

    // Ignore stale or out-of-order movement sequence numbers so older packets never overwrite newer state
    if (msg.seq !== undefined && msg.seq <= att.lastSeq) {
      return;
    }

    const elapsedMs = att.lastMoveAt > 0 ? Math.max(0, now - att.lastMoveAt) : 1000;
    const refilledTokens = Math.min(
      MOVE_BURST_CAPACITY,
      att.moveTokens + (elapsedMs / 1000) * MOVE_RATE_LIMIT_HZ,
    );
    if (refilledTokens < 1) {
      return;
    }

    const updated: PlayerAttachment = {
      ...att,
      x: msg.x,
      z: msg.z,
      rotY: msg.rotY ?? att.rotY,
      lastMoveAt: now,
      lastSeenAt: now,
      lastSeq: msg.seq !== undefined ? msg.seq : att.lastSeq,
      moveTokens: refilledTokens - 1,
    };
    writeAttachment(ws, updated);
    this.broadcastState(updated.roomCode, now);
  }

  handleClose(ws: WebSocket, code = 1000, reason = ""): void {
    const att = readAttachment(ws);
    if (att) {
      if (reason === "client_leave") {
        // Explicit user leave — do not restore stale state later
        this.deleteDisconnectSnapshot(att.playerId);
      } else if (reason !== "replaced_by_reconnect") {
        // Unexpected disconnect — persist one snapshot row in SQLite for 60s grace period
        this.saveDisconnectSnapshot(att, this.nowFn());
      }
    }

    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }

    if (att && reason !== "replaced_by_reconnect") {
      const remaining = this.getActiveEntries().filter((e) => e.ws !== ws);
      const players = remaining.map((e) => toPublicPlayer(e.att));
      const stateMsg: ServerMessage = {
        type: "state",
        roomCode: att.roomCode,
        serverTime: this.nowFn(),
        players,
      };
      for (const entry of remaining) {
        safeSend(entry.ws, stateMsg);
      }
    }
  }
}
