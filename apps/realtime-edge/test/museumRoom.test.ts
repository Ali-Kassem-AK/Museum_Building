import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  MUSEUM_RT_RECONNECT_GRACE_MS,
  signInternalRealtimeAuthHeader,
  signMuseumRealtimeTicket,
  verifyInternalRealtimeAuthHeader,
  type MuseumRealtimeRole,
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import { MuseumMultiplayerController } from "../src/museumRoom.js";
import type { RoomContextLike, RoomSqlStorageLike } from "../src/room.js";

const TEST_SECRET = "phase6-test-realtime-ticket-secret-0123456789abcdef";

class FakeWebSocket {
  public attachment: unknown = null;
  public accepted = false;
  public closed: { code: number; reason: string } | null = null;
  public sent: MuseumRtServerMessage[] = [];

  accept(): void {
    this.accepted = true;
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data) as MuseumRtServerMessage);
  }
  close(code = 1000, reason = ""): void {
    this.closed = { code, reason };
  }
  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }
  deserializeAttachment(): unknown {
    return this.attachment;
  }
}

function createHarness() {
  const db = new DatabaseSync(":memory:");
  let nowMs = 1_765_000_000_000;
  const sockets: Array<{ ws: FakeWebSocket; tags: string[] }> = [];

  let sqlReads = 0;
  let sqlWrites = 0;

  const sql: RoomSqlStorageLike = {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      const isSelect = /^\s*SELECT/i.test(query);
      if (isSelect) {
        sqlReads += 1;
        const rows = stmt.all(...(bindings as never[])) as T[];
        return { toArray: () => rows };
      }
      sqlWrites += 1;
      stmt.run(...(bindings as never[]));
      return { toArray: () => [] as T[] };
    },
  };

  const ctx: RoomContextLike = {
    acceptWebSocket(ws: WebSocket, tags: string[] = []) {
      const fake = ws as unknown as FakeWebSocket;
      fake.accept();
      sockets.push({ ws: fake, tags });
    },
    getWebSockets(tag?: string) {
      return sockets
        .filter((s) => !s.ws.closed && (!tag || s.tags.includes(tag)))
        .map((s) => s.ws as unknown as WebSocket);
    },
  };

  const makeController = () => new MuseumMultiplayerController(ctx, sql, TEST_SECRET, () => nowMs);

  const connectClient = (controller: MuseumMultiplayerController, museumId: string) => {
    const client = new FakeWebSocket();
    const server = new FakeWebSocket();
    controller.handleWebSocketUpgrade(museumId, () => [
      client as unknown as WebSocket,
      server as unknown as WebSocket,
    ]);
    return server;
  };

  const mintTicket = async (
    museumId: string,
    role: MuseumRealtimeRole,
    opts?: {
      jti?: string;
      iat?: number;
      exp?: number;
      secret?: string;
      artworkIds?: string[];
      displayName?: string;
      characterBase?: "male" | "female";
      participantId?: string;
      maxPlayers?: number;
      grantType?: "owner" | "viewer" | "share_link";
      grantId?: string;
    },
  ) => {
    const iat = opts?.iat ?? nowMs;
    const exp = opts?.exp ?? nowMs + 60_000;
    return signMuseumRealtimeTicket(opts?.secret ?? TEST_SECRET, {
      kind: "rt_ticket",
      jti: opts?.jti ?? `jti_${role}_${Math.random().toString(36).slice(2, 10)}`,
      museumId,
      role,
      ...(opts?.participantId ? { participantId: opts.participantId } : {}),
      ...(opts?.maxPlayers ? { maxPlayers: opts.maxPlayers } : {}),
      ...(opts?.grantType ? { grantType: opts.grantType } : {}),
      ...(opts?.grantId ? { grantId: opts.grantId } : {}),
      displayName: opts?.displayName ?? (role === "host" ? "Ahmed" : "Sara"),
      characterBase: opts?.characterBase ?? (role === "host" ? "male" : "female"),
      spawn: role === "host" ? { x: 1, z: 1, rotY: 0 } : { x: 2, z: 1, rotY: 180 },
      bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
      artworkIds: opts?.artworkIds ?? ["art_1", "art_2"],
      iat,
      exp,
    });
  };

  return {
    db,
    ctx,
    sql,
    getSqlCounts: () => ({ reads: sqlReads, writes: sqlWrites }),
    resetSqlCounts: () => {
      sqlReads = 0;
      sqlWrites = 0;
    },
    getNow: () => nowMs,
    advanceMs: (ms: number) => {
      nowMs += ms;
    },
    makeController,
    connectClient,
    mintTicket,
  };
}

describe("Phase 6 — Authenticated Private Museum Durable Object Room", () => {
  it("enforces auth-first handshake, rejects invalid/expired/replayed/cross-museum tickets, and connects host + guest cleanly", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_alpha_1";

    // 1. Unauthenticated socket sending move before auth is rejected & closed
    const unauth = h.connectClient(ctrl, museumId);
    expect(unauth.sent).toHaveLength(0); // Zero state leaked before auth!
    await ctrl.handleMessage(
      unauth as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 0, y: 0, z: 0, rotY: 0, animState: "idle", cameraMode: "first", seq: 1 }),
    );
    expect(unauth.closed?.code).toBe(4002);
    expect(unauth.sent[0]).toMatchObject({ type: "error", code: "auth_required" });

    // 2. Invalid signature ticket rejected
    const badSigWs = h.connectClient(ctrl, museumId);
    const badSigTicket = await h.mintTicket(museumId, "guest", { secret: "wrong-secret-0123456789abcdef" });
    await ctrl.handleMessage(badSigWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: badSigTicket }));
    expect(badSigWs.closed?.code).toBe(4003);
    expect(badSigWs.sent[0]).toMatchObject({ type: "error", code: "invalid_ticket" });

    // 3. Expired ticket rejected
    const expWs = h.connectClient(ctrl, museumId);
    const expTicket = await h.mintTicket(museumId, "guest", { exp: h.getNow() - 1000 });
    await ctrl.handleMessage(expWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: expTicket }));
    expect(expWs.closed?.code).toBe(4003);
    expect(expWs.sent[0]).toMatchObject({ type: "error", code: "ticket_expired" });

    // 4. Ticket for Museum B presented to Museum A rejected (room isolation!)
    const wrongMusWs = h.connectClient(ctrl, museumId);
    const otherTicket = await h.mintTicket("mus_beta_2", "guest");
    await ctrl.handleMessage(wrongMusWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: otherTicket }));
    expect(wrongMusWs.closed?.code).toBe(4003);
    expect(wrongMusWs.sent[0]).toMatchObject({ type: "error", code: "ticket_museum_mismatch" });

    // 5. Valid Host + Guest join -> both receive welcome & see each other
    const hostWs = h.connectClient(ctrl, museumId);
    const hostTicket = await h.mintTicket(museumId, "host", { jti: "jti_host_once" });
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: hostTicket }));
    expect(hostWs.closed).toBeNull();
    expect(hostWs.sent[0]).toMatchObject({ type: "welcome", selfRole: "host", restored: false });

    // 6. Replaying the exact same ticket fails with ticket_replayed!
    const replayWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(replayWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: hostTicket }));
    expect(replayWs.closed?.code).toBe(4003);
    expect(replayWs.sent[0]).toMatchObject({ type: "error", code: "ticket_replayed" });

    // 7. Valid Guest joins -> Host immediately receives player_joined + state
    const guestWs = h.connectClient(ctrl, museumId);
    const guestTicket = await h.mintTicket(museumId, "guest");
    await ctrl.handleMessage(guestWs as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: guestTicket }));
    expect(guestWs.closed).toBeNull();
    expect(guestWs.sent[0]).toMatchObject({ type: "welcome", selfRole: "guest" });
    const hostJoinedMsg = hostWs.sent.find((m) => m.type === "player_joined");
    expect(hostJoinedMsg).toBeDefined();

    // 8. Duplicate Guest connection replaces previous Guest socket cleanly without creating 3 players!
    const guestWs2 = h.connectClient(ctrl, museumId);
    const guestTicket2 = await h.mintTicket(museumId, "guest");
    await ctrl.handleMessage(guestWs2 as unknown as WebSocket, JSON.stringify({ type: "auth", ticket: guestTicket2 }));
    expect(guestWs.closed?.code).toBe(4005);
    expect(guestWs2.sent[0]).toMatchObject({ type: "welcome", selfRole: "guest", restored: true });
    const welcome2 = guestWs2.sent[0] as Extract<MuseumRtServerMessage, { type: "welcome" }>;
    expect(welcome2.players).toHaveLength(2);
  });

  it("validates movement, chat, emotes, follow-me, artwork pointing, and survives DO hibernation reconnect", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_sync_1";

    const hostWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "host") }),
    );
    const guestWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      guestWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "guest") }),
    );
    hostWs.sent.length = 0;
    guestWs.sent.length = 0;

    // 1. Valid movement updates partner; out-of-bounds & stale seq rejected/ignored
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 5.5, y: 0, z: -3.2, rotY: 90, animState: "walk", cameraMode: "third", seq: 2 }),
    );
    const stateToGuest = guestWs.sent.find((m) => m.type === "state") as Extract<MuseumRtServerMessage, { type: "state" }>;
    expect(stateToGuest.players.find((p) => p.role === "host")).toMatchObject({
      x: 5.5,
      z: -3.2,
      animState: "walk",
      cameraMode: "third",
      lastAckSeq: 2,
    });

    // Out of bounds rejected
    hostWs.sent.length = 0;
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "move", x: 150, y: 0, z: 0, rotY: 0, animState: "walk", cameraMode: "first", seq: 3 }),
    );
    expect(hostWs.sent[0]).toMatchObject({ type: "error", code: "invalid_message" });

    // Oversized frame rejected
    hostWs.sent.length = 0;
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "chat", text: "a".repeat(3000) }),
    );
    expect(hostWs.sent[0]).toMatchObject({ type: "error", code: "message_too_large" });

    // 2. Bilingual EN + AR + emoji chat & sliding-window rate limit (6 per 10s)
    guestWs.sent.length = 0;
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "chat", text: "أهلاً يا حبيبتي ❤️ Welcome!" }),
    );
    const chatMsg = guestWs.sent.find((m) => m.type === "chat") as Extract<MuseumRtServerMessage, { type: "chat" }>;
    expect(chatMsg.message.text).toBe("أهلاً يا حبيبتي ❤️ Welcome!");
    expect(chatMsg.message.senderRole).toBe("host");

    for (let i = 0; i < 5; i += 1) {
      await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "chat", text: `m${i}` }));
    }
    hostWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "chat", text: "spam7" }));
    expect(hostWs.sent[0]).toMatchObject({ type: "error", code: "rate_limited" });

    // 3. Emote allowlist + cooldown & quick heart
    guestWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "emote", emoteId: "wave" }));
    expect(guestWs.sent.some((m) => m.type === "emote" && m.emoteId === "wave")).toBe(true);
    hostWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "emote", emoteId: "dance" }));
    expect(hostWs.sent[0]).toMatchObject({ type: "error", code: "rate_limited" });

    // 4. Follow-me flow (invite -> accept -> active -> stop)
    guestWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "follow_request" }));
    expect(guestWs.sent.find((m) => m.type === "follow_state")).toMatchObject({
      followState: { status: "pending", leaderRole: "host", followerRole: "guest" },
    });
    hostWs.sent.length = 0;
    await ctrl.handleMessage(guestWs as unknown as WebSocket, JSON.stringify({ type: "follow_respond", accept: true }));
    expect(hostWs.sent.find((m) => m.type === "follow_state")).toMatchObject({
      followState: { status: "active", leaderRole: "host", followerRole: "guest" },
    });

    // 5. Point-at-artwork validates real artworkIds and rejects forged IDs
    guestWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "point_artwork", artworkId: "art_1" }));
    expect(guestWs.sent.find((m) => m.type === "artwork_pointer")).toMatchObject({
      pointedArtwork: { artworkId: "art_1", senderRole: "host" },
    });
    h.advanceMs(500);
    hostWs.sent.length = 0;
    await ctrl.handleMessage(hostWs as unknown as WebSocket, JSON.stringify({ type: "point_artwork", artworkId: "forged_999" }));
    expect(hostWs.sent[0]).toMatchObject({ type: "error", code: "invalid_artwork" });

    // 6. Disconnect + simulated Durable Object hibernation (brand-new controller instance!) restores Host pose
    ctrl.handleClose(hostWs as unknown as WebSocket, 1006, "network_drop");
    hostWs.close(1006, "network_drop");
    // Departing leader clears active Follow-Me & pointed artwork so partner is never stuck!
    expect(guestWs.sent.some((m) => m.type === "player_left" && m.role === "host")).toBe(true);
    expect(guestWs.sent.some((m) => m.type === "follow_state" && m.followState.status === "idle")).toBe(true);
    expect(guestWs.sent.some((m) => m.type === "artwork_pointer" && m.pointedArtwork === null)).toBe(true);

    h.advanceMs(Math.floor(MUSEUM_RT_RECONNECT_GRACE_MS / 2));
    const hibernatedCtrl = h.makeController();
    const hostReWs = h.connectClient(hibernatedCtrl, museumId);
    await hibernatedCtrl.handleMessage(
      hostReWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "host") }),
    );
    const welcomeBack = hostReWs.sent[0] as Extract<MuseumRtServerMessage, { type: "welcome" }>;
    expect(welcomeBack.restored).toBe(true);
    expect(welcomeBack.players.find((p) => p.role === "host")).toMatchObject({
      x: 5.5,
      z: -3.2,
      cameraMode: "third",
    });
  });

  it("evicts guest on Stop Sharing, closes room on Delete Everything, and verifies internal HMAC headers", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_revoke_1";

    const hostWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "host") }),
    );
    const guestWs = h.connectClient(ctrl, museumId);
    const preRevokeTicket = await h.mintTicket(museumId, "guest", { iat: h.getNow() });
    await ctrl.handleMessage(
      guestWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "guest") }),
    );
    hostWs.sent.length = 0;

    // Stop Sharing -> evicts live guest & rejects any already-issued guest ticket!
    const revRes = ctrl.revokeGuest(museumId);
    expect(revRes.evicted).toBe(true);
    expect(guestWs.closed?.code).toBe(4003);
    expect(hostWs.sent.some((m) => m.type === "player_left" && m.reason === "revoked")).toBe(true);

    const lateGuestWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      lateGuestWs as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: preRevokeTicket }),
    );
    expect(lateGuestWs.closed?.code).toBe(4003);
    expect(lateGuestWs.sent[0]).toMatchObject({ type: "error", code: "share_revoked" });

    // Delete Everything -> closes all active sockets & rejects future joins
    const closeRes = ctrl.closeRoom(museumId);
    expect(closeRes.disconnectedCount).toBe(1);
    expect(hostWs.closed?.code).toBe(4004);

    const afterDelWs = h.connectClient(ctrl, museumId);
    expect(afterDelWs.closed?.code).toBe(4004);
    expect(afterDelWs.sent[0]).toMatchObject({ type: "error", code: "museum_deleted" });

    // Verify internal HMAC auth header helper rejects tampered/wrong actions
    const validHdr = await signInternalRealtimeAuthHeader(TEST_SECRET, "revoke_guest", museumId, h.getNow());
    expect(await verifyInternalRealtimeAuthHeader(TEST_SECRET, validHdr, "revoke_guest", museumId, h.getNow())).toBe(true);
    expect(await verifyInternalRealtimeAuthHeader(TEST_SECRET, validHdr, "close_room", museumId, h.getNow())).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader(TEST_SECRET, validHdr, "revoke_guest", "mus_other", h.getNow())).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader("wrong-secret", validHdr, "revoke_guest", museumId, h.getNow())).toBe(false);
  });

  it("performs ZERO SQLite reads/writes on hot movement, normalizes >360 deg turns, avoids self-echo, and guarantees idle stop delivery", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_hotpath_1";

    const hostWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "host"),
        protocolVersion: 2,
      }),
    );
    const guestWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      guestWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest"),
        protocolVersion: 2,
      }),
    );
    hostWs.sent.length = 0;
    guestWs.sent.length = 0;
    h.resetSqlCounts();

    // Send 60 consecutive 20 Hz moves including unbounded angles (>360 and <-360)
    const testAngles = [385.5, 450, 725, -540, -1085];
    for (let i = 1; i <= 60; i += 1) {
      h.advanceMs(50);
      const rawAngle = testAngles[i % testAngles.length]!;
      await ctrl.handleMessage(
        hostWs as unknown as WebSocket,
        JSON.stringify({
          type: "move",
          x: Number((1 + i * 0.08).toFixed(3)),
          y: 0,
          z: -1.5,
          rotY: rawAngle,
          vx: 1.6,
          vz: 0,
          animState: "walk",
          cameraMode: "third",
          seq: i,
        }),
      );
    }

    // ZERO SQLite reads AND ZERO SQLite writes during all 60 movement packets!
    expect(h.getSqlCounts()).toEqual({ reads: 0, writes: 0 });
    // ZERO self-echoes and ZERO invalid_message rejections sent back to Host!
    expect(hostWs.sent).toHaveLength(0);
    // Guest received all 60 compact `pose` frames with canonicalized [-180, 180) rotY and velocity!
    expect(guestWs.sent).toHaveLength(60);
    for (const msg of guestWs.sent) {
      expect(msg.type).toBe("pose");
      if (msg.type === "pose") {
        expect(msg.pose.rotY).toBeGreaterThanOrEqual(-180);
        expect(msg.pose.rotY).toBeLessThan(180);
        expect(msg.pose.vx).toBe(1.6);
      }
    }

    // Exhaust token bucket with a rapid burst, then verify an immediate `idle` stop frame STILL gets delivered!
    guestWs.sent.length = 0;
    for (let i = 61; i <= 75; i += 1) {
      await ctrl.handleMessage(
        hostWs as unknown as WebSocket,
        JSON.stringify({
          type: "move",
          x: 6.0,
          y: 0,
          z: -1.5,
          rotY: 90,
          vx: 2.8,
          vz: 0,
          animState: "walk",
          cameraMode: "third",
          seq: i,
        }),
      );
    }
    guestWs.sent.length = 0;
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 6.02,
        y: 0,
        z: -1.5,
        rotY: 90,
        vx: 0,
        vz: 0,
        animState: "idle",
        cameraMode: "third",
        seq: 76,
      }),
    );
    expect(guestWs.sent).toHaveLength(1);
    expect(guestWs.sent[0]).toMatchObject({
      type: "pose",
      pose: { animState: "idle", vx: 0, vz: 0, seq: 76 },
    });
    expect(h.getSqlCounts()).toEqual({ reads: 0, writes: 0 });
  });

  it("scales cleanly to 10 concurrent players with O(N) coalesced pose batching, per-participant hibernation restore, and multi-guest eviction", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_scale_10";
    const maxPlayers = 10;

    // Connect 1 Host + 9 distinct Guests (total = 10 players)
    const hostWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "host", { participantId: "host", maxPlayers }),
        protocolVersion: 2,
      }),
    );

    const guestSockets: Array<{ id: string; ws: FakeWebSocket }> = [];
    for (let g = 1; g <= 9; g += 1) {
      const pid = `guest_${g}`;
      const ws = h.connectClient(ctrl, museumId);
      await ctrl.handleMessage(
        ws as unknown as WebSocket,
        JSON.stringify({
          type: "auth",
          ticket: await h.mintTicket(museumId, "guest", {
            participantId: pid,
            displayName: `Visitor ${g}`,
            maxPlayers,
          }),
          protocolVersion: 2,
        }),
      );
      expect(ws.closed).toBeNull();
      guestSockets.push({ id: pid, ws });
    }

    // 11th participant MUST be rejected with 4001 room_full!
    const overflowWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      overflowWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest", {
          participantId: "guest_10",
          maxPlayers,
        }),
        protocolVersion: 2,
      }),
    );
    expect(overflowWs.closed?.code).toBe(4001);
    expect(overflowWs.sent[0]).toMatchObject({ type: "error", code: "room_full" });

    // Clear buffers & SQL counters, then move ALL 10 players in one tick
    hostWs.sent.length = 0;
    for (const g of guestSockets) g.ws.sent.length = 0;
    h.resetSqlCounts();

    h.advanceMs(50);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 3.1,
        y: 0,
        z: -2.2,
        rotY: 45,
        vx: 1.2,
        vz: -0.5,
        animState: "walk",
        cameraMode: "third",
        seq: 1,
      }),
    );
    for (let i = 0; i < guestSockets.length; i += 1) {
      const g = guestSockets[i]!;
      await ctrl.handleMessage(
        g.ws as unknown as WebSocket,
        JSON.stringify({
          type: "move",
          x: Number((i - 4).toFixed(2)),
          y: 0,
          z: 2.5,
          rotY: i * 40,
          vx: 0.5,
          vz: 1.0,
          animState: "walk",
          cameraMode: "first",
          seq: 1,
        }),
      );
    }

    // Still ZERO SQLite reads/writes, and poses are coalesced until flush (not O(N^2) per-move storms!)
    expect(h.getSqlCounts()).toEqual({ reads: 0, writes: 0 });
    expect(hostWs.sent).toHaveLength(0);

    // Flush coalesced tick: each of the 10 sockets gets EXACTLY ONE `poses` batch containing all 10 deltas!
    const flushedCount = ctrl.flushDirtyPoses();
    expect(flushedCount).toBe(10);
    expect(hostWs.sent).toHaveLength(1);
    expect(hostWs.sent[0]?.type).toBe("poses");
    if (hostWs.sent[0]?.type === "poses") {
      expect(hostWs.sent[0].poses).toHaveLength(10);
    }
    for (const g of guestSockets) {
      expect(g.ws.sent).toHaveLength(1);
      expect(g.ws.sent[0]?.type).toBe("poses");
    }

    // Disconnect guest_5, simulate real DO hibernation eviction (new controller), and verify exact restore!
    const g5 = guestSockets[4]!;
    ctrl.handleClose(g5.ws as unknown as WebSocket, 1006, "network_drop");
    g5.ws.close(1006, "network_drop");

    h.advanceMs(5_000);
    const evictedCtrl = h.makeController();
    const g5ReWs = h.connectClient(evictedCtrl, museumId);
    await evictedCtrl.handleMessage(
      g5ReWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest", {
          participantId: "guest_5",
          displayName: "Visitor 5",
          maxPlayers,
        }),
        protocolVersion: 2,
      }),
    );
    const g5Welcome = g5ReWs.sent[0] as Extract<MuseumRtServerMessage, { type: "welcome" }>;
    expect(g5Welcome.restored).toBe(true);
    expect(g5Welcome.selfParticipantId).toBe("guest_5");
    expect(g5Welcome.maxPlayers).toBe(10);
    expect(g5Welcome.players).toHaveLength(10);
    expect(g5Welcome.players.find((p) => p.participantId === "guest_5")).toMatchObject({
      x: 0,
      z: 2.5,
    });

    // Stop Sharing revokes ALL 9 guests cleanly while Host stays connected
    const rev = evictedCtrl.revokeGuest(museumId);
    expect(rev.evicted).toBe(true);
    expect(rev.evictedCount).toBe(9);
    expect(hostWs.closed).toBeNull();
    expect(g5ReWs.closed?.code).toBe(4003);
  });

  it("Phase 7: broadcasts persisted guestbook additions & deletions strictly to the matching museum room", async () => {
    const hA = createHarness();
    const hB = createHarness();
    const ctrlA = hA.makeController();
    const ctrlB = hB.makeController();
    const museumA = "mus_gb_room_a";
    const museumB = "mus_gb_room_b";

    const hostA = hA.connectClient(ctrlA, museumA);
    const guestA = hA.connectClient(ctrlA, museumA);
    const hostB = hB.connectClient(ctrlB, museumB);

    await ctrlA.handleMessage(
      hostA as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await hA.mintTicket(museumA, "host"), protocolVersion: 2 }),
    );
    await ctrlA.handleMessage(
      guestA as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await hA.mintTicket(museumA, "guest"), protocolVersion: 2 }),
    );
    await ctrlB.handleMessage(
      hostB as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await hB.mintTicket(museumB, "host"), protocolVersion: 2 }),
    );

    hostA.sent.length = 0;
    guestA.sent.length = 0;
    hostB.sent.length = 0;

    const entry = {
      id: "gb_sync_1",
      slotId: "slot_guestbook",
      authorRole: "guest" as const,
      text: "أحبك جداً ❤️ Love this museum!",
      color: "#D65078",
      createdAt: "2026-12-20T18:00:00.000Z",
    };

    // Broadcast to museum A -> BOTH host & guest in A receive identical confirmed entry; room B receives ZERO!
    const added = ctrlA.broadcastGuestbookAdded(museumA, entry, 4);
    expect(added.deliveredCount).toBe(2);
    expect(hostA.sent).toHaveLength(1);
    expect(guestA.sent).toHaveLength(1);
    expect(hostB.sent).toHaveLength(0);
    expect(hostA.sent[0]).toMatchObject({
      type: "guestbook_added",
      museumId: museumA,
      entry,
      revision: 4,
    });
    expect(guestA.sent[0]).toEqual(hostA.sent[0]);

    // Wrong museumId passed to ctrlA delivers to zero sockets (defense in depth)
    const wrongRoom = ctrlA.broadcastGuestbookAdded(museumB, entry, 5);
    expect(wrongRoom.deliveredCount).toBe(0);

    // Owner moderation delete broadcast reaches both clients in museum A
    hostA.sent.length = 0;
    guestA.sent.length = 0;
    const deleted = ctrlA.broadcastGuestbookDeleted(museumA, "gb_sync_1", 5);
    expect(deleted.deliveredCount).toBe(2);
    expect(hostA.sent[0]).toMatchObject({
      type: "guestbook_deleted",
      museumId: museumA,
      entryId: "gb_sync_1",
      revision: 5,
    });
    expect(guestA.sent[0]).toEqual(hostA.sent[0]);
  });

  it("Phase 9: validates, rate-limits (1/2s), size-caps (1KB), stores, and replays avatar profiles on join & reconnect", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "museum_phase9_avatar";

    const host = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "host"), protocolVersion: 2 }),
    );

    const hostAvatar = {
      base: "male" as const,
      presetId: "m-gallery-evening" as const,
      skinTone: "#DDA87E" as const,
      hairStyleId: "m-side-part" as const,
      hairColor: "#141110" as const,
      outfitId: "m-blazer" as const,
      outfitColor: "#8E2F2F" as const,
      displayName: "  Ali\u0007  ",
      spoofedRole: "admin",
    };

    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "profile", avatar: hostAvatar }),
    );
    const stateMsg = host.sent.find((m) => m.type === "state");
    expect(stateMsg?.type).toBe("state");
    if (stateMsg?.type === "state") {
      expect(stateMsg.players[0]?.displayName).toBe("Ali");
      expect(stateMsg.players[0]?.role).toBe("host");
      expect(stateMsg.players[0]?.avatar).toMatchObject({
        base: "male",
        outfitId: "m-blazer",
        outfitColor: "#8E2F2F",
        displayName: "Ali",
      });
      expect("spoofedRole" in (stateMsg.players[0]?.avatar ?? {})).toBe(false);
    }

    // 1 per 2 s rate limit blocks rapid second profile update
    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "profile", characterBase: "female" }),
    );
    expect(host.sent[0]).toMatchObject({ type: "error", code: "rate_limited" });

    // Over 1 KB profile frame rejected cleanly
    h.advanceMs(2_500);
    host.sent.length = 0;
    const hugeProfile = JSON.stringify({
      type: "profile",
      characterBase: "male",
      // Valid schema keys won't hit 1 KB unless padded with whitespace
    }) + " ".repeat(1100);
    await ctrl.handleMessage(host as unknown as WebSocket, hugeProfile);
    expect(host.sent[0]).toMatchObject({ type: "error", code: "message_too_large" });

    // Guest joins and immediately receives host's stored avatar in `welcome`
    const guest = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "guest"), protocolVersion: 2 }),
    );
    const guestWelcome = guest.sent.find((m) => m.type === "welcome");
    expect(guestWelcome?.type).toBe("welcome");
    if (guestWelcome?.type === "welcome") {
      const hostSnap = guestWelcome.players.find((p) => p.role === "host");
      expect(hostSnap?.avatar?.outfitId).toBe("m-blazer");
      expect(hostSnap?.avatar?.outfitColor).toBe("#8E2F2F");
    }

    // Guest sends hijab avatar, disconnects, and reconnects -> avatar replays cleanly
    const guestAvatar = {
      base: "female" as const,
      presetId: "f-winter" as const,
      skinTone: "#DDA87E" as const,
      hairStyleId: "f-hijab" as const,
      hairColor: "#2E1F16" as const,
      outfitId: "f-abaya-modern" as const,
      outfitColor: "#2F4B6E" as const,
      hijabColor: "#F2EEE6" as const,
      displayName: "Nour",
    };
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "profile", avatar: guestAvatar }),
    );

    // Simulate network drop -> SQLite stores avatar_json
    ctrl.handleClose(guest as unknown as WebSocket, 4000, "network_drop");
    h.advanceMs(5_000);
    host.sent.length = 0;

    // Guest reconnects -> restored welcome AND host's player_joined both replay avatar
    const guest2 = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      guest2 as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "guest"), protocolVersion: 2 }),
    );
    const guest2Welcome = guest2.sent.find((m) => m.type === "welcome");
    expect(guest2Welcome?.type).toBe("welcome");
    if (guest2Welcome?.type === "welcome") {
      expect(guest2Welcome.restored).toBe(true);
      const selfSnap = guest2Welcome.players.find((p) => p.role === "guest");
      expect(selfSnap?.avatar).toMatchObject({
        hairStyleId: "f-hijab",
        hijabColor: "#F2EEE6",
        outfitId: "f-abaya-modern",
      });
    }
    const hostJoined = host.sent.find((m) => m.type === "player_joined");
    expect(hostJoined?.type).toBe("player_joined");
    if (hostJoined?.type === "player_joined") {
      expect(hostJoined.player.avatar?.hairStyleId).toBe("f-hijab");
      expect(hostJoined.player.avatar?.hijabColor).toBe("#F2EEE6");
    }

    // Legacy client sending characterBase-only profile after cooldown still works cleanly
    h.advanceMs(2_500);
    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "profile", characterBase: "female" }),
    );
    const legacyState = host.sent.find((m) => m.type === "state");
    expect(legacyState?.type).toBe("state");
    if (legacyState?.type === "state") {
      const hostAfter = legacyState.players.find((p) => p.role === "host");
      expect(hostAfter?.characterBase).toBe("female");
      expect(hostAfter?.avatar?.base).toBe("female");
    }
  });

  it("Phase 9: enforces server-authoritative Hold hands (distance, LOS, crossing, timeout, rate limit, spoofed accept, auto-end, disconnect, legacy happy)", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "museum_phase9_hold";

    const host = h.connectClient(ctrl, museumId);
    const guest = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "host"), protocolVersion: 2 }),
    );
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: await h.mintTicket(museumId, "guest"), protocolVersion: 2 }),
    );
    // Spawns are host=(1,1) and guest=(2,1) => 1.0 m apart (<= 1.6 m)

    // 1. Legacy happy emote works with synchronized startedAt
    host.sent.length = 0;
    guest.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "emote", emoteId: "happy" }));
    const happyMsg = guest.sent.find((m) => m.type === "emote");
    expect(happyMsg).toMatchObject({ type: "emote", emoteId: "happy", startedAt: h.getNow() });

    // 2. Malformed hold message rejected cleanly
    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: "", accept: "yes" }),
    );
    expect(host.sent[0]).toMatchObject({ type: "error", code: "invalid_message" });

    // 3. Wall-blocked request rejected cleanly
    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "hold_request", losClear: false }),
    );
    expect(host.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "wall_blocked" });

    // 4. Valid request within 1.6 m -> host sees requesting, guest sees incoming
    host.sent.length = 0;
    guest.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "hold_request", losClear: true }),
    );
    const hostReq = host.sent.find((m) => m.type === "hold_state");
    const guestInc = guest.sent.find((m) => m.type === "hold_state");
    expect(hostReq).toMatchObject({ type: "hold_state", status: "requesting" });
    expect(guestInc).toMatchObject({ type: "hold_state", status: "incoming" });
    const reqId = guestInc?.type === "hold_state" ? guestInc.requestId : null;
    expect(reqId).toBeTruthy();

    // 5. Spoofed acceptance by requester is REJECTED (client can never declare partner accepted!)
    host.sent.length = 0;
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: reqId, accept: true }),
    );
    expect(host.sent[0]).toMatchObject({ type: "error", code: "invalid_message" });

    // 6. Crossing request from guest coalesces into single incoming request (never duplicates)
    guest.sent.length = 0;
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "hold_request", losClear: true }),
    );
    expect(guest.sent[0]).toMatchObject({ type: "hold_state", status: "incoming", requestId: reqId });

    // 7. Decline transitions both to idle with reason declined
    host.sent.length = 0;
    guest.sent.length = 0;
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: reqId, accept: false }),
    );
    expect(host.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "declined" });
    expect(guest.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "declined" });

    // 8. Request #2 + Cancel
    host.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    host.sent.length = 0;
    guest.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_cancel" }));
    expect(host.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "cancelled" });
    expect(guest.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "cancelled" });

    // 9. Request #3 + 15 s timeout expiry
    host.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    h.advanceMs(15_500);
    host.sent.length = 0;
    guest.sent.length = 0;
    // Trigger lazy expiry check via move
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 1.05,
        y: 0,
        z: 1,
        rotY: 0,
        animState: "idle",
        cameraMode: "first",
        seq: 1,
      }),
    );
    expect(host.sent.some((m) => m.type === "hold_state" && m.status === "idle" && m.reason === "timeout")).toBe(true);

    // 10. Request #4 within 30 s hits rate limit (max 3 per 30 s)
    host.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    expect(host.sent.some((m) => m.type === "error" && m.code === "rate_limited")).toBe(true);
    expect(host.sent.some((m) => m.type === "hold_state" && m.reason === "rate_limited")).toBe(true);

    // 11. Advance past 30 s window -> move > 1.6 m -> request fails with too_far
    h.advanceMs(31_000);
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 4.5,
        y: 0,
        z: 1,
        rotY: 180,
        animState: "idle",
        cameraMode: "first",
        seq: 1,
      }),
    );
    host.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    expect(host.sent[0]).toMatchObject({ type: "hold_state", status: "idle", reason: "too_far" });

    // 12. Move back within 1.6 m -> request -> accept -> holding -> distance > 2.2 m for 0.8 s auto-ends
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 2.0,
        y: 0,
        z: 1,
        rotY: 180,
        animState: "idle",
        cameraMode: "first",
        seq: 2,
      }),
    );
    guest.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    const inc2 = guest.sent.find((m) => m.type === "hold_state");
    const reqId2 = inc2?.type === "hold_state" ? inc2.requestId! : "";

    host.sent.length = 0;
    guest.sent.length = 0;
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: reqId2, accept: true, losClear: true }),
    );
    expect(host.sent[0]).toMatchObject({ type: "hold_state", status: "holding", reason: "accepted" });
    expect(guest.sent[0]).toMatchObject({ type: "hold_state", status: "holding", reason: "accepted" });

    // Move > 2.2 m away: at 0.3 s still holding, at 0.85 s auto-ended!
    host.sent.length = 0;
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 4.0,
        y: 0,
        z: 1,
        rotY: 180,
        animState: "walk",
        cameraMode: "first",
        seq: 3,
      }),
    );
    expect(host.sent.some((m) => m.type === "hold_state" && m.status === "idle")).toBe(false);
    h.advanceMs(850);
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 4.1,
        y: 0,
        z: 1,
        rotY: 180,
        animState: "idle",
        cameraMode: "first",
        seq: 4,
      }),
    );
    expect(host.sent.some((m) => m.type === "hold_state" && m.status === "idle" && m.reason === "too_far")).toBe(true);

    // 13. Re-enter holding -> sit emote cancels holding; then re-enter -> wall_blocked & disconnect cancel holding
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 2.0,
        y: 0,
        z: 1,
        rotY: 180,
        animState: "idle",
        cameraMode: "first",
        seq: 5,
      }),
    );
    h.advanceMs(31_000);
    guest.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    const reqId3 = (guest.sent.find((m) => m.type === "hold_state") as { requestId?: string })?.requestId ?? "";
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: reqId3, accept: true }),
    );
    host.sent.length = 0;
    await ctrl.handleMessage(guest as unknown as WebSocket, JSON.stringify({ type: "emote", emoteId: "sit" }));
    expect(host.sent.some((m) => m.type === "hold_state" && m.status === "idle" && m.reason === "emote_cancelled")).toBe(true);

    // Re-enter holding -> disconnect ends holding cleanly
    guest.sent.length = 0;
    await ctrl.handleMessage(host as unknown as WebSocket, JSON.stringify({ type: "hold_request" }));
    const reqId4 = (guest.sent.find((m) => m.type === "hold_state") as { requestId?: string })?.requestId ?? "";
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "hold_respond", requestId: reqId4, accept: true }),
    );
    host.sent.length = 0;
    ctrl.handleClose(guest as unknown as WebSocket, 1000, "client_leave");
    expect(host.sent.some((m) => m.type === "hold_state" && m.status === "idle" && m.reason === "disconnected")).toBe(true);
  });

  it("evicts ONLY the targeted revoked share_link or viewer grant while keeping host and other active grants connected", async () => {
    const h = createHarness();
    const ctrl = h.makeController();
    const museumId = "mus_scoped_revoke";

    const hostWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      hostWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "host", {
          participantId: "usr_owner",
          grantType: "owner",
          grantId: "usr_owner",
          maxPlayers: 10,
        }),
      }),
    );

    const linkAWs = h.connectClient(ctrl, museumId);
    const linkAPreRevokeTicket = await h.mintTicket(museumId, "guest", {
      participantId: "lnk_a",
      grantType: "share_link",
      grantId: "shr_a",
      maxPlayers: 10,
    });
    await ctrl.handleMessage(
      linkAWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest", {
          participantId: "lnk_a",
          grantType: "share_link",
          grantId: "shr_a",
          maxPlayers: 10,
        }),
      }),
    );

    const linkBWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      linkBWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest", {
          participantId: "lnk_b",
          grantType: "share_link",
          grantId: "shr_b",
          maxPlayers: 10,
        }),
      }),
    );

    const viewerWs = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      viewerWs as unknown as WebSocket,
      JSON.stringify({
        type: "auth",
        ticket: await h.mintTicket(museumId, "guest", {
          participantId: "usr_viewer",
          grantType: "viewer",
          grantId: "usr_viewer",
          maxPlayers: 10,
        }),
      }),
    );

    // Revoke share link A -> ONLY linkAWs closes; host, linkB, and viewer stay live!
    const revA = ctrl.revokeGrant(museumId, "share_link", "shr_a");
    expect(revA.evicted).toBe(true);
    expect(revA.evictedCount).toBe(1);
    expect(linkAWs.closed?.code).toBe(4003);
    expect(hostWs.closed).toBeNull();
    expect(linkBWs.closed).toBeNull();
    expect(viewerWs.closed).toBeNull();

    // Pre-revocation ticket for shr_a is rejected on late connect
    const lateA = h.connectClient(ctrl, museumId);
    await ctrl.handleMessage(
      lateA as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket: linkAPreRevokeTicket }),
    );
    expect(lateA.closed?.code).toBe(4003);
    expect(lateA.sent[0]).toMatchObject({ type: "error", code: "share_revoked" });

    // Remove viewer -> ONLY viewerWs closes; host and linkB stay live!
    const revViewer = ctrl.revokeGrant(museumId, "viewer", "usr_viewer");
    expect(revViewer.evicted).toBe(true);
    expect(revViewer.evictedCount).toBe(1);
    expect(viewerWs.closed?.code).toBe(4003);
    expect(hostWs.closed).toBeNull();
    expect(linkBWs.closed).toBeNull();
  });
});
