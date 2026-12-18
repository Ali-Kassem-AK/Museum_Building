import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "colyseus.js";
import { createRealtimeServer, type RealtimeServerHandle } from "../src/server.js";

describe("museum-realtime Spike B", () => {
  let srv: RealtimeServerHandle;

  beforeAll(async () => {
    srv = await createRealtimeServer(0);
  });

  afterAll(async () => {
    await srv.close();
  });

  it("exposes GET /health with noindex header and allows the HF Static Space origin via CORS", async () => {
    const res = await fetch(`http://127.0.0.1:${srv.port}/health`, {
      headers: { Origin: "https://aliiis-museum-web.static.hf.space" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("museum-realtime");
  });

  it("syncs 2 players in a shared room, responds to ping/pong, handles disconnect/reconnect, and rejects a 3rd player", async () => {
    const clientA = new Client(`ws://127.0.0.1:${srv.port}`);
    const clientB = new Client(`ws://127.0.0.1:${srv.port}`);

    const roomA = await clientA.joinOrCreate("spike", { roomCode: "test-room-1" });
    const roomB = await clientB.joinOrCreate("spike", { roomCode: "test-room-1" });

    expect(roomA.roomId).toBe(roomB.roomId);

    // Move A and wait for B to see the updated position
    const movedSeenByB = new Promise<{ x: number; z: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for movement sync")), 4000);
      roomB.onStateChange((state: unknown) => {
        const players = (state as { players?: Map<string, { x: number; z: number }> }).players;
        const pA = players?.get(roomA.sessionId);
        if (pA && Math.abs(pA.x - 2.25) < 0.01 && Math.abs(pA.z - -1.5) < 0.01) {
          clearTimeout(timer);
          resolve({ x: pA.x, z: pA.z });
        }
      });
    });

    roomA.send("move", { x: 2.25, z: -1.5, rotY: 45 });
    const synced = await movedSeenByB;
    expect(synced.x).toBeCloseTo(2.25, 2);
    expect(synced.z).toBeCloseTo(-1.5, 2);

    // Ping/pong latency check
    const sentAt = Date.now();
    const pong = await new Promise<{ t: number; serverTime: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for rtt_pong")), 3000);
      roomA.onMessage("rtt_pong", (payload: { t: number; serverTime: number }) => {
        clearTimeout(timer);
        resolve(payload);
      });
      roomA.send("rtt_ping", { t: sentAt });
    });
    expect(pong.t).toBe(sentAt);

    // Verify maxClients = 2 on the roomId directly
    const clientC = new Client(`ws://127.0.0.1:${srv.port}`);
    await expect(clientC.joinById(roomA.roomId)).rejects.toThrow();

    // Disconnect B and reconnect cleanly into the same room
    await roomB.leave();
    const roomBReconnected = await clientB.joinOrCreate("spike", { roomCode: "test-room-1" });
    expect(roomBReconnected.roomId).toBe(roomA.roomId);

    const rejoinedSync = new Promise<{ x: number; z: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for post-reconnect sync")), 4000);
      roomBReconnected.onStateChange((state: unknown) => {
        const players = (state as { players?: Map<string, { x: number; z: number }> }).players;
        const pA = players?.get(roomA.sessionId);
        if (pA && Math.abs(pA.x - -1.2) < 0.01 && Math.abs(pA.z - 2.4) < 0.01) {
          clearTimeout(timer);
          resolve({ x: pA.x, z: pA.z });
        }
      });
    });

    roomA.send("move", { x: -1.2, z: 2.4, rotY: 90 });
    const syncedAfterReconnect = await rejoinedSync;
    expect(syncedAfterReconnect.x).toBeCloseTo(-1.2, 2);
    expect(syncedAfterReconnect.z).toBeCloseTo(2.4, 2);

    await roomA.leave();
    await roomBReconnected.leave();
  });
});
