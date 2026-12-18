import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  buildCorsHeaders,
  isHttpOriginAllowed,
  isWebSocketOriginAllowed,
  parseAllowedOrigins,
  type ServerMessage,
} from "../src/protocol.js";
import {
  MuseumRoomController,
  type RoomContextLike,
  type RoomSqlStorageLike,
} from "../src/room.js";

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

/**
 * Real SQLite storage adapter backed by Node's built-in `node:sqlite`,
 * tracking SQLite statement counts so tests can assert 0 SQLite writes during movement.
 */
class RealSqliteRoomStorage implements RoomSqlStorageLike {
  readonly db = new DatabaseSync(":memory:");
  writeCount = 0;
  readCount = 0;

  resetCounters(): void {
    this.writeCount = 0;
    this.readCount = 0;
  }

  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): { toArray(): T[] } {
    const trimmed = query.trim().toUpperCase();
    const stmt = this.db.prepare(query);
    const params = bindings as Array<string | number | null>;
    if (trimmed.startsWith("SELECT")) {
      this.readCount += 1;
      const rows = stmt.all(...params) as T[];
      return { toArray: () => rows };
    }
    this.writeCount += 1;
    stmt.run(...params);
    return { toArray: () => [] };
  }

  countSnapshots(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) as cnt FROM disconnected_players")
      .get() as { cnt: number };
    return row.cnt;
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
  try {
    controller.handleWebSocketUpgrade(req, () => [
      clientSocket as unknown as WebSocket,
      serverSocket as unknown as WebSocket,
    ]);
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
  }
  return serverSocket;
}

describe("apps/realtime-edge MuseumRoomController (SQLite + Hibernation)", () => {
  it("joins two players, syncs movement with ZERO SQLite writes, and echoes RTT", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 1_000_000;
    const room = new MuseumRoomController(ctx, sql, () => now);

    const p1 = connectClient(room, "room-a", "alice_1");
    const p2 = connectClient(room, "room-a", "bob_2");

    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p1.sent[0]).toMatchObject({ type: "welcome", selfId: "alice_1", role: "host" });
    expect(p2.sent[0]).toMatchObject({ type: "welcome", selfId: "bob_2", role: "guest" });
    expect(p1.sent[1]).toMatchObject({ type: "state", roomCode: "room-a" });

    // Reset SQL counters after join — ordinary movement and RTT MUST perform 0 SQLite reads/writes
    sql.resetCounters();

    now += 100;
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 2.5, z: -1.75, rotY: 90 }),
    );
    now += 100;
    room.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: -1.25, z: 0.5, rotY: 180 }),
    );
    room.handleMessage(p1 as unknown as WebSocket, JSON.stringify({ type: "rtt_ping", t: 1234.5 }));

    expect(sql.writeCount).toBe(0);
    expect(sql.readCount).toBe(0);

    const latestOnP2 = p2.sent[p2.sent.length - 1];
    expect(latestOnP2).toMatchObject({ type: "state", roomCode: "room-a" });
    if (latestOnP2?.type === "state") {
      expect(latestOnP2.players.find((p) => p.id === "alice_1")).toMatchObject({
        x: 2.5,
        z: -1.75,
        rotY: 90,
      });
    }
    expect(p1.sent[p1.sent.length - 1]).toMatchObject({ type: "rtt_pong", t: 1234.5 });
  });

  it("rejects a 3rd player with room_full (code 4001) without adding them to the room", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    const room = new MuseumRoomController(ctx, sql);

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
    const sql = new RealSqliteRoomStorage();
    const room = new MuseumRoomController(ctx, sql);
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

  it("restores disconnected player position and role across COMPLETE Durable Object eviction", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 2_000_000;
    const beforeEviction = new MuseumRoomController(ctx, sql, () => now);

    const p1 = connectClient(beforeEviction, "room-evict", "player_a");
    const p2 = connectClient(beforeEviction, "room-evict", "player_b");

    // Player B moves to specific coordinates (0 SQLite writes during movement)
    sql.resetCounters();
    now += 100;
    beforeEviction.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 3.4, z: -2.2, rotY: 135 }),
    );
    expect(sql.writeCount).toBe(0);

    // Player B disconnects unexpectedly while Player A remains connected
    now += 100;
    beforeEviction.handleClose(p2 as unknown as WebSocket, 1006, "network_drop");
    expect(ctx.getWebSockets()).toHaveLength(1);
    expect(p1.closed).toBe(false);
    expect(sql.countSnapshots()).toBe(1);

    // Simulate COMPLETE Durable Object eviction: instantiate brand-new controller
    // sharing ONLY persistent SQLite storage and surviving WebSocket context
    now += 15_000; // 15 seconds later (within 60s grace period)
    const afterEviction = new MuseumRoomController(ctx, sql, () => now);

    // Player B reconnects with same playerId
    const p2Reconnected = connectClient(afterEviction, "room-evict", "player_b");
    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p2Reconnected.sent[0]).toMatchObject({
      type: "welcome",
      selfId: "player_b",
      role: "guest",
      restored: true,
    });
    if (p2Reconnected.sent[0]?.type === "welcome") {
      const restoredB = p2Reconnected.sent[0].players.find((p) => p.id === "player_b");
      expect(restoredB).toMatchObject({ x: 3.4, z: -2.2, rotY: 135, role: "guest" });
    }
    // Snapshot deleted after successful restoration
    expect(sql.countSnapshots()).toBe(0);

    // Third player is still rejected
    const p3 = connectClient(afterEviction, "room-evict", "player_c");
    expect(p3.closeCode).toBe(4001);
    expect(p3.sent[0]).toMatchObject({ type: "error", code: "room_full" });
  });

  it("expires disconnect snapshots after the 60-second grace period", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 3_000_000;
    const beforeEviction = new MuseumRoomController(ctx, sql, () => now);

    connectClient(beforeEviction, "room-exp", "player_a");
    const p2 = connectClient(beforeEviction, "room-exp", "player_b");
    now += 100;
    beforeEviction.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 4.0, z: 2.0, rotY: 90 }),
    );
    beforeEviction.handleClose(p2 as unknown as WebSocket, 1006, "network_drop");
    expect(sql.countSnapshots()).toBe(1);

    // Advance past 60s grace period + simulate DO eviction
    now += 61_000;
    const afterEviction = new MuseumRoomController(ctx, sql, () => now);
    const p2Late = connectClient(afterEviction, "room-exp", "player_b");

    expect(p2Late.sent[0]).toMatchObject({
      type: "welcome",
      selfId: "player_b",
      role: "guest",
      restored: false,
    });
    expect(sql.countSnapshots()).toBe(0);
  });

  it("replaces duplicate/stale connections for the same playerId safely without breaking the 2-player cap", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 4_000_000;
    const room = new MuseumRoomController(ctx, sql, () => now);

    const p1Old = connectClient(room, "room-dup", "player_a");
    connectClient(room, "room-dup", "player_b");
    now += 100;
    room.handleMessage(
      p1Old as unknown as WebSocket,
      JSON.stringify({ type: "move", x: -3.0, z: 1.5, rotY: 270 }),
    );

    // Same player_a reconnects before old socket finished closing
    const p1New = connectClient(room, "room-dup", "player_a");
    expect(p1Old.closed).toBe(true);
    expect(p1Old.closeReason).toBe("replaced_by_reconnect");
    expect(ctx.getWebSockets()).toHaveLength(2);
    expect(p1New.sent[0]).toMatchObject({
      type: "welcome",
      selfId: "player_a",
      role: "host",
      restored: true,
    });
    if (p1New.sent[0]?.type === "welcome") {
      expect(p1New.sent[0].players.find((p) => p.id === "player_a")).toMatchObject({
        x: -3.0,
        z: 1.5,
        rotY: 270,
      });
    }
  });

  it("rejects missing and unapproved WebSocket Origins while allowing approved origin", () => {
    const allowed = parseAllowedOrigins();

    // WebSocket upgrades MUST provide an approved Origin
    expect(isWebSocketOriginAllowed("https://aliiis-museum-web.static.hf.space", allowed)).toBe(
      true,
    );
    expect(isWebSocketOriginAllowed(null, allowed)).toBe(false);
    expect(isWebSocketOriginAllowed("", allowed)).toBe(false);
    expect(isWebSocketOriginAllowed("https://evil.example.com", allowed)).toBe(false);

    // HTTP /health allows no-Origin health probes and approved origins, rejects evil origins
    expect(isHttpOriginAllowed(null, allowed)).toBe(true);
    expect(isHttpOriginAllowed("https://aliiis-museum-web.static.hf.space", allowed)).toBe(true);
    expect(isHttpOriginAllowed("https://evil.example.com", allowed)).toBe(false);

    const okHeaders = buildCorsHeaders("https://aliiis-museum-web.static.hf.space", allowed);
    expect(okHeaders["Access-Control-Allow-Origin"]).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );
    expect(okHeaders["X-Robots-Tag"]).toBe("noindex, nofollow");

    const badHeaders = buildCorsHeaders("https://evil.example.com", allowed);
    expect(badHeaders["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("tracks monotonic movement sequence acknowledgements, ignores stale seq, and stays backward-compatible", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 5_000_000;
    const room = new MuseumRoomController(ctx, sql, () => now);

    const p1 = connectClient(room, "room-seq", "alice");
    const p2 = connectClient(room, "room-seq", "bob");
    sql.resetCounters();

    // Welcome includes initial lastAckSeq: 0
    expect(p1.sent[0]).toMatchObject({ type: "welcome" });
    if (p1.sent[0]?.type === "welcome") {
      expect(p1.sent[0].players.find((p) => p.id === "alice")?.lastAckSeq).toBe(0);
    }

    // Move with seq=1 -> applied and acknowledged
    now += 70;
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 1.0, z: 0.5, rotY: 90, seq: 1 }),
    );
    const afterSeq1 = p1.sent[p1.sent.length - 1];
    expect(afterSeq1?.type).toBe("state");
    if (afterSeq1?.type === "state") {
      expect(afterSeq1.players.find((p) => p.id === "alice")).toMatchObject({
        x: 1.0,
        z: 0.5,
        rotY: 90,
        lastAckSeq: 1,
      });
    }

    // Move with seq=3 -> applied and acknowledged
    now += 70;
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 2.0, z: 0.5, rotY: 90, seq: 3 }),
    );
    const sentCountBeforeStale = p2.sent.length;

    // Out-of-order stale move seq=2 and duplicate seq=3 -> MUST be ignored
    now += 70;
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 1.5, z: 0.5, rotY: 90, seq: 2 }),
    );
    now += 70;
    room.handleMessage(
      p1 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 0.0, z: 0.0, rotY: 0, seq: 3 }),
    );
    expect(p2.sent.length).toBe(sentCountBeforeStale);

    // Legacy client p2 omits seq -> still works without breaking
    now += 70;
    room.handleMessage(
      p2 as unknown as WebSocket,
      JSON.stringify({ type: "move", x: -1.0, z: 1.0, rotY: 180 }),
    );
    const afterLegacy = p1.sent[p1.sent.length - 1];
    expect(afterLegacy?.type).toBe("state");
    if (afterLegacy?.type === "state") {
      expect(afterLegacy.players.find((p) => p.id === "bob")).toMatchObject({
        x: -1.0,
        z: 1.0,
        rotY: 180,
        lastAckSeq: 0,
      });
      // Alice's newer position (seq=3) is still intact
      expect(afterLegacy.players.find((p) => p.id === "alice")).toMatchObject({
        x: 2.0,
        z: 0.5,
        lastAckSeq: 3,
      });
    }

    // Zero SQLite reads or writes during movement
    expect(sql.writeCount).toBe(0);
    expect(sql.readCount).toBe(0);
  });

  it("handles 30s simultaneous 2-player movement with jittered arrivals, 0 SQLite writes, and throttles flooding", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 6_000_000;
    const room = new MuseumRoomController(ctx, sql, () => now);

    const p1 = connectClient(room, "room-stress", "alice");
    const p2 = connectClient(room, "room-stress", "bob");
    sql.resetCounters();

    // Simulate 30s of simultaneous ~15 Hz updates (450 per player) with realistic arrival jitter (±22ms)
    const jitterPattern = [-20, 18, -15, 22, -10, 12, -22, 15, 0, 8];
    const totalPerPlayer = 450;
    let p1Seq = 0;
    let p2Seq = 0;

    for (let i = 0; i < totalPerPlayer; i += 1) {
      const baseTime = 6_000_000 + i * 67;
      const t1 = baseTime + jitterPattern[i % jitterPattern.length]!;
      const t2 = baseTime + 33 + jitterPattern[(i + 5) % jitterPattern.length]!;

      const events = [
        {
          at: t1,
          run: () => {
            p1Seq += 1;
            const x = -5 + ((i % 100) / 100) * 10;
            room.handleMessage(
              p1 as unknown as WebSocket,
              JSON.stringify({ type: "move", x, z: 1.0, rotY: 90, seq: p1Seq }),
            );
          },
        },
        {
          at: t2,
          run: () => {
            p2Seq += 1;
            const x = 5 - ((i % 100) / 100) * 10;
            room.handleMessage(
              p2 as unknown as WebSocket,
              JSON.stringify({ type: "move", x, z: -1.0, rotY: -90, seq: p2Seq }),
            );
          },
        },
      ].sort((a, b) => a.at - b.at);

      for (const ev of events) {
        now = Math.max(now, ev.at);
        ev.run();
      }
    }

    // All 450 normal jittered moves per player were accepted without false rate-limit drops
    const lastState = p1.sent[p1.sent.length - 1];
    expect(lastState?.type).toBe("state");
    if (lastState?.type === "state") {
      expect(lastState.players.find((p) => p.id === "alice")?.lastAckSeq).toBe(totalPerPlayer);
      expect(lastState.players.find((p) => p.id === "bob")?.lastAckSeq).toBe(totalPerPlayer);
    }
    expect(sql.writeCount).toBe(0);
    expect(sql.readCount).toBe(0);

    // Flood protection: rapid 60 Hz burst (30 messages in 480ms) must be throttled to <= 18 Hz + burst
    const countBeforeFlood = p2.sent.length;
    for (let f = 0; f < 30; f += 1) {
      now += 16;
      p1Seq += 1;
      room.handleMessage(
        p1 as unknown as WebSocket,
        JSON.stringify({ type: "move", x: 0.1 * (f % 10), z: 0, rotY: 0, seq: p1Seq }),
      );
    }
    const acceptedDuringFlood = p2.sent.length - countBeforeFlood;
    expect(acceptedDuringFlood).toBeLessThan(15);
    expect(sql.writeCount).toBe(0);
  });

  it("evicts stale silent zombie sockets (>20s without ping/move) when room is full, while keeping active pinged players protected", () => {
    const ctx = new MockDurableObjectContext();
    const sql = new RealSqliteRoomStorage();
    let now = 7_000_000;
    const room = new MuseumRoomController(ctx, sql, () => now);

    const p1 = connectClient(room, "love-1", "alice");
    const p2 = connectClient(room, "love-1", "bob");

    // Advance 10s, p1 pings so p1 is alive, p2 also pings -> 3rd player must still be rejected
    now += 10_000;
    room.handleMessage(p1 as unknown as WebSocket, JSON.stringify({ type: "rtt_ping", t: 1 }));
    room.handleMessage(p2 as unknown as WebSocket, JSON.stringify({ type: "rtt_ping", t: 2 }));
    const p3Blocked = connectClient(room, "love-1", "charlie");
    expect(p3Blocked.closeCode).toBe(4001);

    // Advance 25s with ZERO pings from both p1 and p2 (simulating abruptly closed tabs)
    now += 25_000;
    const p3Fresh = connectClient(room, "love-1", "charlie");
    expect(p1.closed).toBe(true);
    expect(p1.closeReason).toBe("stale_timeout");
    expect(p2.closed).toBe(true);
    expect(p2.closeReason).toBe("stale_timeout");
    expect(p3Fresh.closed).toBe(false);
    expect(p3Fresh.sent[0]).toMatchObject({ type: "welcome", selfId: "charlie", role: "host" });
  });
});
