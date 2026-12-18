import { describe, expect, it } from "vitest";
import {
  buildCorsHeaders,
  isOriginAllowed,
  parseAllowedOrigins,
  type ServerMessage,
} from "../src/protocol.js";
import { MuseumRoomController, type RoomContextLike } from "../src/room.js";

class MockSocket {
  attachment: unknown = null;
  accepted = false;
  closed = false;
  closeCode: number | undefined;
  closeReason: string | undefined;
  readonly sent: ServerMessage[] = [];

  accept(): void {
    this.accepted = true;
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ServerMessage);
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
  }

  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }

  deserializeAttachment(): unknown {
    return this.attachment === null ? null : structuredClone(this.attachment);
  }
}

class MockDurableObjectContext implements RoomContextLike {
  readonly sockets: MockSocket[] = [];

  acceptWebSocket(ws: WebSocket): void {
    const mock = ws as unknown as MockSocket;
    mock.accept();
    this.sockets.push(mock);
  }

  getWebSockets(): WebSocket[] {
    return this.sockets.filter((s) => !s.closed) as unknown as WebSocket[];
  }
}

function connectClient(
  controller: MuseumRoomController,
  room = "love-1",
  playerId?: string,
): MockSocket {
  const serverSocket = new MockSocket();
  const clientSocket = new MockSocket();
  const qs = new URLSearchParams({ room });
  if (playerId) qs.set("playerId", playerId);
  const req = new Request(`https://worker.test/ws?${qs.toString()}`, {
    headers: {
      Upgrade: "websocket",
      Origin: "https://aliiis-museum-web.static.hf.space",
    },
  });
  // Node's global Response does not accept status 101; catch only Response construction if needed
  try {
    controller.handleWebSocketUpgrade(req, () => [
      clientSocket as unknown as WebSocket,
      serverSocket as unknown as WebSocket,
    ]);
  } catch (err) {
    // In Node/Undici test env, new Response(null, { status: 101 }) throws RangeError;
    // the socket handshake and welcome messages have already executed on serverSocket.
    if (!(err instanceof RangeError)) throw err;
  }
  return serverSocket;
}

describe("apps/realtime-edge MuseumRoomController", () => {
  it("joins two players with independent IDs and roles, syncs movement, and echoes RTT", async () => {
    const ctx = new MockDurableObjectContext();
    const room = new MuseumRoomController(ctx);

    const p1 = connectClient(room, "room-a", "alice_1");
    const p2 = connectClient(room, "room-a", "bob_2");

    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p1.sent[0]).toMatchObject({ type: "welcome", selfId: "alice_1", role: "host" });
    expect(p2.sent[0]).toMatchObject({ type: "welcome", selfId: "bob_2", role: "guest" });
    // p1 received peer join broadcast
    expect(p1.sent[1]).toMatchObject({ type: "state", roomCode: "room-a" });

    // Move p1 and confirm p2 sees updated coordinates
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 2.5, z: -1.75, rotY: 90 }),
    );
    const latestOnP2 = p2.sent[p2.sent.length - 1];
    expect(latestOnP2).toMatchObject({ type: "state", roomCode: "room-a" });
    if (latestOnP2?.type === "state") {
      const alice = latestOnP2.players.find((p) => p.id === "alice_1");
      expect(alice).toMatchObject({ x: 2.5, z: -1.75, rotY: 90 });
    }

    // RTT ping/pong
    room.handleMessage(p1 as unknown as WebSocket, JSON.stringify({ type: "rtt_ping", t: 1234.5 }));
    const pong = p1.sent[p1.sent.length - 1];
    expect(pong).toMatchObject({ type: "rtt_pong", t: 1234.5 });
  });

  it("rejects a 3rd player with room_full (code 4001) without adding them to the room", () => {
    const ctx = new MockDurableObjectContext();
    const room = new MuseumRoomController(ctx);

    connectClient(room, "room-cap", "p1");
    connectClient(room, "room-cap", "p2");
    const p3 = connectClient(room, "room-cap", "p3");

    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p3.closed).toBe(true);
    expect(p3.closeCode).toBe(4001);
    expect(p3.sent[0]).toMatchObject({ type: "error", code: "room_full" });
  });

  it("handles malformed and out-of-range messages safely without disconnecting players", () => {
    const ctx = new MockDurableObjectContext();
    const room = new MuseumRoomController(ctx);
    const p1 = connectClient(room, "room-safe", "p1");

    room.handleMessage(p1 as unknown as WebSocket, "{bad json");
    expect(p1.sent[p1.sent.length - 1]).toMatchObject({ type: "error", code: "invalid_message" });

    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 999, z: 0 }),
    );
    expect(p1.sent[p1.sent.length - 1]).toMatchObject({ type: "error", code: "invalid_message" });
    expect(p1.closed).toBe(false);
  });

  it("handles disconnect and restores position/role on reconnect with same playerId", () => {
    const ctx = new MockDurableObjectContext();
    const room = new MuseumRoomController(ctx);

    const p1 = connectClient(room, "room-reconn", "p1");
    const p2 = connectClient(room, "room-reconn", "p2");

    room.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 3.2, z: 1.8, rotY: 45 }),
    );

    // Disconnect p2
    room.handleClose(p2 as unknown as WebSocket, 1006, "network_drop");
    expect(ctx.getWebSockets()).toHaveLength(1);
    const stateAfterDrop = p1.sent[p1.sent.length - 1];
    expect(stateAfterDrop?.type === "state" && stateAfterDrop.players.length).toBe(1);

    // Reconnect p2 with same playerId
    const p2Again = connectClient(room, "room-reconn", "p2");
    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p2Again.sent[0]).toMatchObject({
      type: "welcome",
      selfId: "p2",
      role: "guest",
      restored: true,
    });
    if (p2Again.sent[0]?.type === "welcome") {
      const me = p2Again.sent[0].players.find((p) => p.id === "p2");
      expect(me).toMatchObject({ x: 3.2, z: 1.8, rotY: 45 });
    }
  });

  it("survives simulated Durable Object hibernation (fresh controller reading attachments)", () => {
    const ctx = new MockDurableObjectContext();
    const beforeSleep = new MuseumRoomController(ctx);

    const p1 = connectClient(beforeSleep, "room-hib", "host_a");
    const p2 = connectClient(beforeSleep, "room-hib", "guest_b");
    beforeSleep.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: -2.1, z: 1.4, rotY: 180 }),
    );

    // Simulate Cloudflare evicting the DO instance and constructing a brand-new one on wake
    const afterWake = new MuseumRoomController(ctx);

    // 3rd player is still rejected after hibernation wake
    const p3 = connectClient(afterWake, "room-hib", "intruder");
    expect(p3.closeCode).toBe(4001);

    // Existing socket p2 moves and p1 receives BOTH players including p1's pre-hibernation position
    afterWake.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 1.1, z: -0.9, rotY: 30 }),
    );
    const latest = p1.sent[p1.sent.length - 1];
    expect(latest?.type).toBe("state");
    if (latest?.type === "state") {
      expect(latest.players).toHaveLength(2);
      expect(latest.players.find((p) => p.id === "host_a")).toMatchObject({ x: -2.1, z: 1.4 });
      expect(latest.players.find((p) => p.id === "guest_b")).toMatchObject({ x: 1.1, z: -0.9 });
    }
  });

  it("validates CORS and WebSocket Origin strictly against allow-list", () => {
    const allowed = parseAllowedOrigins();
    expect(isOriginAllowed("https://aliiis-museum-web.static.hf.space", allowed)).toBe(true);
    expect(isOriginAllowed("https://evil.example.com", allowed)).toBe(false);

    const okHeaders = buildCorsHeaders("https://aliiis-museum-web.static.hf.space", allowed);
    expect(okHeaders["Access-Control-Allow-Origin"]).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );
    expect(okHeaders["X-Robots-Tag"]).toBe("noindex, nofollow");

    const badHeaders = buildCorsHeaders("https://evil.example.com", allowed);
    expect(badHeaders["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});
