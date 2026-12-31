import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  signMuseumRealtimeTicket,
  type MusicRoomState,
  type MuseumRealtimeRole,
  type MuseumRtServerMessage,
} from "@our-museum/shared";
import { MuseumMultiplayerController } from "../src/museumRoom.js";
import type { RoomContextLike, RoomSqlStorageLike } from "../src/room.js";

const TEST_SECRET = "music-sync-test-secret-0123456789abcdef";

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

function createMusicHarness() {
  const db = new DatabaseSync(":memory:");
  let nowMs = 1_770_000_000_000;
  const sockets: Array<{ ws: FakeWebSocket; tags: string[] }> = [];
  let sqlReads = 0;
  let sqlWrites = 0;

  const sql: RoomSqlStorageLike = {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      if (/^\s*SELECT/i.test(query)) {
        sqlReads += 1;
        return { toArray: () => stmt.all(...(bindings as never[])) as T[] };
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

  const connectAndAuth = async (
    ctrl: MuseumMultiplayerController,
    museumId: string,
    role: MuseumRealtimeRole,
    musicConfig?: {
      songIds: string[];
      startOnEnter: boolean;
      allowVisitorControl: boolean;
      firstSongId: string | null;
      defaultVisitorVolume: number;
    },
  ) => {
    const client = new FakeWebSocket();
    const server = new FakeWebSocket();
    ctrl.handleWebSocketUpgrade(museumId, () => [
      client as unknown as WebSocket,
      server as unknown as WebSocket,
    ]);
    const ticket = await signMuseumRealtimeTicket(TEST_SECRET, {
      kind: "rt_ticket",
      jti: `jti_${role}_${Math.random().toString(36).slice(2, 10)}`,
      museumId,
      role,
      participantId: role === "host" ? "u_host" : "u_guest",
      displayName: role === "host" ? "Owner" : "Guest",
      characterBase: role === "host" ? "male" : "female",
      spawn: role === "host" ? { x: 1, z: 1, rotY: 0 } : { x: 2, z: 1, rotY: 180 },
      bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
      artworkIds: ["art_1"],
      ...(musicConfig ? { musicConfig } : {}),
      iat: nowMs,
      exp: nowMs + 60_000,
    });
    await ctrl.handleMessage(
      server as unknown as WebSocket,
      JSON.stringify({ type: "auth", ticket }),
    );
    return server;
  };

  return {
    db,
    sql,
    getNow: () => nowMs,
    advanceMs: (ms: number) => {
      nowMs += ms;
    },
    getSqlCounts: () => ({ reads: sqlReads, writes: sqlWrites }),
    resetSqlCounts: () => {
      sqlReads = 0;
      sqlWrites = 0;
    },
    makeController,
    connectAndAuth,
  };
}

function lastMusicState(ws: FakeWebSocket): MusicRoomState | null {
  for (let i = ws.sent.length - 1; i >= 0; i -= 1) {
    const msg = ws.sent[i]!;
    if (msg.type === "music_state") return msg.musicState;
    if (msg.type === "welcome" && msg.musicState) return msg.musicState;
  }
  return null;
}

describe("Shared Music Realtime Sync (Durable Object)", () => {
  it("enforces permissions, syncs two clients, computes server-side shuffle, and handles prev >3s restart", async () => {
    const h = createMusicHarness();
    const ctrl = h.makeController();
    const museumId = "mus_sync_1";
    const musicConfig = {
      songIds: ["s1", "s2", "s3", "s4"],
      startOnEnter: true,
      allowVisitorControl: false,
      firstSongId: "s2",
      defaultVisitorVolume: 60,
    };

    const host = await h.connectAndAuth(ctrl, museumId, "host", musicConfig);
    const guest = await h.connectAndAuth(ctrl, museumId, "guest", musicConfig);

    // 1. Visitor cannot control music when allowVisitorControl is false
    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "play" }),
    );
    expect(guest.sent.some((m) => m.type === "error" && m.code === "music_forbidden")).toBe(true);

    // 2. Host joins & starts configured first song ("s2") -> both clients receive identical state
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "join_start" }),
    );
    const st1Host = lastMusicState(host)!;
    const st1Guest = lastMusicState(guest)!;
    expect(st1Host).toEqual(st1Guest);
    expect(st1Host.songId).toBe("s2");
    expect(st1Host.playing).toBe(true);
    expect(st1Host.position).toBe(0);

    // 3. Advance 5 seconds -> Previous restarts current song ("s2" at 0) instead of going to s1
    h.advanceMs(5_000);
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "prev" }),
    );
    const stPrevRestart = lastMusicState(host)!;
    expect(stPrevRestart.songId).toBe("s2");
    expect(stPrevRestart.position).toBe(0);

    // 4. Advance 1 second (<= 3s) -> Previous goes to "s1"
    h.advanceMs(1_000);
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "prev" }),
    );
    expect(lastMusicState(host)!.songId).toBe("s1");

    // 5. Play next queues "s4" immediately after "s1"
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "play_next", songId: "s4" }),
    );
    expect(lastMusicState(host)!.queueOrder.slice(0, 2)).toEqual(["s1", "s4"]);

    // 6. Server-side shuffle produces identical order on both clients
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "set_shuffle", shuffle: true }),
    );
    expect(lastMusicState(host)!.shuffle).toBe(true);
    expect(lastMusicState(host)!.queueOrder).toEqual(lastMusicState(guest)!.queueOrder);
    expect(lastMusicState(host)!.queueOrder[0]).toBe("s1"); // Keeps current song first

    // 7. Seek & repeat modes broadcast cleanly
    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "seek", position: 42.5 }),
    );
    expect(lastMusicState(guest)!.position).toBe(42.5);

    await ctrl.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "set_repeat", repeat: "one" }),
    );
    expect(lastMusicState(guest)!.repeat).toBe("one");

    // 8. Owner enables visitor control via internal update -> Guest can now pause!
    ctrl.applyMusicLibraryUpdate(museumId, {
      songIds: ["s1", "s2", "s3", "s4"],
      songDurations: { s1: 180, s2: 200, s3: 210, s4: 240 },
      settings: {
        startOnEnter: true,
        allowVisitorControl: true,
        firstSongId: "s2",
        defaultVisitorVolume: 60,
      },
      revision: 2,
    });
    expect(host.sent.some((m) => m.type === "music_library_changed")).toBe(true);

    await ctrl.handleMessage(
      guest as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "pause" }),
    );
    expect(lastMusicState(host)!.playing).toBe(false);
    expect(lastMusicState(guest)!.playing).toBe(false);
  });

  it("supports late join, reconnect after DO eviction, stale revision rejection, active song deletion skip, and zero SQL on movement", async () => {
    const h = createMusicHarness();
    const ctrl1 = h.makeController();
    const museumId = "mus_sync_2";
    const musicConfig = {
      songIds: ["s1", "s2", "s3"],
      startOnEnter: true,
      allowVisitorControl: false,
      firstSongId: null,
      defaultVisitorVolume: 70,
    };

    const host = await h.connectAndAuth(ctrl1, museumId, "host", musicConfig);
    await ctrl1.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({ type: "music_action", action: "select", songId: "s1" }),
    );
    const revAfterSelect = lastMusicState(host)!.revision;
    h.advanceMs(12_000);

    // Late joiner receives exact active musicState in welcome
    const lateGuest = await h.connectAndAuth(ctrl1, museumId, "guest", musicConfig);
    const guestWelcome = lateGuest.sent.find((m) => m.type === "welcome");
    expect(guestWelcome?.type).toBe("welcome");
    if (guestWelcome?.type === "welcome") {
      expect(guestWelcome.musicState?.songId).toBe("s1");
      expect(guestWelcome.musicState?.playing).toBe(true);
      expect(guestWelcome.musicState?.revision).toBe(revAfterSelect);
    }

    // Stale revision on song_ended is ignored (does NOT double-skip)
    await ctrl1.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({
        type: "music_action",
        action: "song_ended",
        songId: "s1",
        baseRevision: revAfterSelect - 1,
      }),
    );
    expect(lastMusicState(host)!.songId).toBe("s1");

    // Deleting the currently playing song ("s1") immediately starts the next song ("s2")
    ctrl1.applyMusicLibraryUpdate(museumId, {
      songIds: ["s2", "s3"],
      songDurations: { s2: 200, s3: 210 },
      settings: {
        startOnEnter: true,
        allowVisitorControl: false,
        firstSongId: null,
        defaultVisitorVolume: 70,
      },
      revision: 2,
      deletedSongId: "s1",
    });
    expect(lastMusicState(host)!.songId).toBe("s2");
    expect(lastMusicState(host)!.playing).toBe(true);
    expect(lastMusicState(lateGuest)!.songId).toBe("s2");

    // Existing movement & voice remain unaffected AND still perform 0 SQLite reads/writes!
    h.resetSqlCounts();
    await ctrl1.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({
        type: "move",
        x: 3,
        y: 0,
        z: 2,
        rotY: 90,
        vx: 1,
        vz: 0,
        animState: "walk",
        cameraMode: "first",
      }),
    );
    await ctrl1.handleMessage(
      host as unknown as WebSocket,
      JSON.stringify({
        type: "voice_state",
        connected: true,
        muted: false,
        speaking: true,
      }),
    );
    expect(h.getSqlCounts()).toEqual({ reads: 0, writes: 0 });
    expect(
      lateGuest.sent.some(
        (m) => m.type === "state" && m.players.some((p) => p.voiceSpeaking === true),
      ),
    ).toBe(true);

    // Simulate Durable Object eviction & cold restart -> state hydrated seamlessly from SQLite!
    const ctrl2 = h.makeController();
    const reconnectedHost = await h.connectAndAuth(ctrl2, museumId, "host", {
      ...musicConfig,
      songIds: ["s2", "s3"],
    });
    const hydrated = lastMusicState(reconnectedHost)!;
    expect(hydrated.songId).toBe("s2");
    expect(hydrated.playing).toBe(true);
    expect(hydrated.queueOrder).toEqual(["s2", "s3"]);
  });
});
