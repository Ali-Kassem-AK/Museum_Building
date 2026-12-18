import {
  IncomingMessageSchema,
  MAX_PLAYERS,
  MIN_MOVE_INTERVAL_MS,
  PlayerIdSchema,
  RECONNECT_GRACE_MS,
  RoomCodeSchema,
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

interface DisconnectedSnapshot {
  attachment: PlayerAttachment;
  disconnectedAt: number;
}

export function toPublicPlayer(att: PlayerAttachment): PublicPlayerState {
  return {
    id: att.playerId,
    role: att.role,
    color: att.color,
    x: att.x,
    z: att.z,
    rotY: att.rotY,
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
      return att as PlayerAttachment;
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
 * Pure room controller designed for Cloudflare Durable Objects with Hibernatable WebSockets.
 * Active player state is ALWAYS reconstructed from ctx.getWebSockets() + deserializeAttachment(),
 * so Durable Object hibernation/eviction preserves live players with zero SQLite writes.
 */
export class MuseumRoomController {
  private readonly recentDisconnects = new Map<string, DisconnectedSnapshot>();

  constructor(private readonly ctx: RoomContextLike) {}

  private pruneRecentDisconnects(now: number): void {
    for (const [id, entry] of this.recentDisconnects) {
      if (now - entry.disconnectedAt > RECONNECT_GRACE_MS) {
        this.recentDisconnects.delete(id);
      }
    }
  }

  private getActiveEntries(): Array<{ ws: WebSocket; att: PlayerAttachment }> {
    const entries: Array<{ ws: WebSocket; att: PlayerAttachment }> = [];
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att) entries.push({ ws, att });
    }
    return entries;
  }

  private broadcastState(roomCode: string): void {
    const entries = this.getActiveEntries();
    const players = entries.map((e) => toPublicPlayer(e.att));
    const msg: ServerMessage = { type: "state", roomCode, players };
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

    const now = Date.now();
    this.pruneRecentDisconnects(now);

    const active = this.getActiveEntries();
    const existingSameId = active.find((e) => e.att.playerId === requestedId);
    const otherActive = active.filter((e) => e.att.playerId !== requestedId);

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

    // Determine restored state (same playerId replacing stale socket OR recent reconnect)
    let attachment: PlayerAttachment;
    let restored = false;

    if (existingSameId) {
      attachment = { ...existingSameId.att, roomCode };
      restored = true;
      try {
        existingSameId.ws.close(1000, "replaced_by_reconnect");
      } catch {
        // Ignore already-closed stale socket
      }
    } else {
      const recent = this.recentDisconnects.get(requestedId);
      if (recent && recent.attachment.roomCode === roomCode) {
        this.recentDisconnects.delete(requestedId);
        // Ensure role doesn't collide if another player took it while away
        const takenRoles = new Set(otherActive.map((e) => e.att.role));
        const role: "host" | "guest" = takenRoles.has(recent.attachment.role)
          ? takenRoles.has("host")
            ? "guest"
            : "host"
          : recent.attachment.role;
        attachment = {
          ...recent.attachment,
          role,
          color: role === "host" ? "#6C9BD2" : "#E86A8A",
          lastMoveAt: 0,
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
      players: allPlayers,
    });

    // Notify existing peer(s)
    const stateMsg: ServerMessage = { type: "state", roomCode, players: allPlayers };
    for (const { ws } of otherActive) {
      safeSend(ws, stateMsg);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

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
    if (msg.type === "rtt_ping") {
      safeSend(ws, {
        type: "rtt_pong",
        t: msg.t,
        serverTime: Date.now(),
      });
      return;
    }

    // Position update — rate-limited to ~15 Hz, persisted ONLY in WebSocket attachment (0 SQLite writes)
    const now = Date.now();
    if (now - att.lastMoveAt < MIN_MOVE_INTERVAL_MS) {
      return;
    }

    const updated: PlayerAttachment = {
      ...att,
      x: msg.x,
      z: msg.z,
      rotY: msg.rotY ?? att.rotY,
      lastMoveAt: now,
    };
    writeAttachment(ws, updated);
    this.broadcastState(updated.roomCode);
  }

  handleClose(ws: WebSocket, code = 1000, reason = ""): void {
    const att = readAttachment(ws);
    if (att && reason !== "replaced_by_reconnect") {
      this.recentDisconnects.set(att.playerId, {
        attachment: att,
        disconnectedAt: Date.now(),
      });
    }
    try {
      ws.close(code, reason);
    } catch {
      // Already closed
    }
    if (att) {
      const remaining = this.getActiveEntries().filter((e) => e.ws !== ws);
      const players = remaining.map((e) => toPublicPlayer(e.att));
      const stateMsg: ServerMessage = { type: "state", roomCode: att.roomCode, players };
      for (const entry of remaining) {
        safeSend(entry.ws, stateMsg);
      }
    }
  }
}
