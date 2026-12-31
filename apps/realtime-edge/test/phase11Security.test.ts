import { describe, expect, it } from "vitest";
import { signInternalRealtimeAuthHeader, verifyInternalRealtimeAuthHeader } from "@our-museum/shared";
import { handleRealtimeFetch, type RealtimeWorkerEnv } from "../src/handler.js";
import { buildCorsHeaders, isHttpOriginAllowed, isWebSocketOriginAllowed } from "../src/protocol.js";

const ORIGIN = "https://our-museum-api.our-museum-realtime-edge.workers.dev";
const RT_BASE = "https://our-museum-realtime.our-museum-realtime-edge.workers.dev";
const SECRET = "phase11-rt-test-secret-0123456789abcdef";

function createMockRealtimeEnv() {
  const routedIds: string[] = [];
  const env: RealtimeWorkerEnv = {
    REALTIME_TICKET_SECRET: SECRET,
    CORS_ORIGINS: ORIGIN,
    MUSEUM_ROOMS: {
      idFromName(name: string) {
        routedIds.push(name);
        return name as unknown as DurableObjectId;
      },
      get() {
        return {
          async fetch() {
            return new Response(JSON.stringify({ ok: true, upgraded: true }), { status: 200 });
          },
        } as unknown as DurableObjectStub;
      },
    } as unknown as DurableObjectNamespace,
  };
  return { env, routedIds };
}

describe("Phase 11 P0 — Realtime Worker Security Headers, Origin & Internal Auth", () => {
  it("emits complete security headers on allowed origins and omits ACAO on disallowed origins", () => {
    const allowed = [ORIGIN];
    const okHeaders = buildCorsHeaders(ORIGIN, allowed);
    expect(okHeaders["X-Robots-Tag"]).toBe("noindex, nofollow");
    expect(okHeaders["X-Content-Type-Options"]).toBe("nosniff");
    expect(okHeaders["Referrer-Policy"]).toBe("no-referrer");
    expect(okHeaders["X-Frame-Options"]).toBe("DENY");
    expect(okHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(okHeaders["Cache-Control"]).toBe("no-store");
    expect(okHeaders["Vary"]).toBe("Origin");
    expect(okHeaders["Access-Control-Allow-Origin"]).toBe(ORIGIN);

    const badHeaders = buildCorsHeaders("https://evil.example", allowed);
    expect(badHeaders["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(badHeaders["X-Frame-Options"]).toBe("DENY");
    expect(badHeaders["X-Content-Type-Options"]).toBe("nosniff");

    expect(isWebSocketOriginAllowed(ORIGIN, allowed)).toBe(true);
    expect(isWebSocketOriginAllowed("https://evil.example", allowed)).toBe(false);
    expect(isWebSocketOriginAllowed(null, allowed)).toBe(false);
    expect(isHttpOriginAllowed("https://evil.example", allowed)).toBe(false);
  });

  it("verifies scoped revoke_grant internal auth headers and rejects forged or expired ones", async () => {
    const now = 1_765_000_000_000;
    const hdr = await signInternalRealtimeAuthHeader(SECRET, "revoke_grant", "mus_abc123", now);
    expect(await verifyInternalRealtimeAuthHeader(SECRET, hdr, "revoke_grant", "mus_abc123", now)).toBe(true);
    expect(await verifyInternalRealtimeAuthHeader(SECRET, hdr, "close_room", "mus_abc123", now)).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader(SECRET, null, "close_room", "mus_abc123")).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader(SECRET, "0.forged", "close_room", "mus_abc123")).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader("", "12345.abc", "revoke_guest", "mus_abc123")).toBe(false);
  });

  it("permanently disables the unauthenticated /ws?room= spike route (returns 404 and never touches Durable Objects)", async () => {
    const { env, routedIds } = createMockRealtimeEnv();

    const spikeCases = [
      new Request(`${RT_BASE}/ws?room=spike-demo`, {
        method: "GET",
        headers: { Origin: ORIGIN, Upgrade: "websocket" },
      }),
      new Request(`${RT_BASE}/ws?room=public`, {
        method: "GET",
        headers: { Origin: ORIGIN },
      }),
      new Request(`${RT_BASE}/ws`, {
        method: "GET",
        headers: { Origin: ORIGIN, Upgrade: "websocket" },
      }),
    ];

    for (const req of spikeCases) {
      const res = await handleRealtimeFetch(req, env);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ ok: false, error: "not_found" });
    }
    expect(routedIds).toEqual([]);

    // Sanity check: authenticated /ws/museum still routes ONLY to isolated `museum:` DO namespace
    const okRes = await handleRealtimeFetch(
      new Request(`${RT_BASE}/ws/museum?m=mus_test1234`, {
        method: "GET",
        headers: { Origin: ORIGIN, Upgrade: "websocket" },
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(routedIds).toEqual(["museum:mus_test1234"]);
  });
});
