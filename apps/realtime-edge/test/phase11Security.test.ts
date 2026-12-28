import { describe, expect, it } from "vitest";
import { verifyInternalRealtimeAuthHeader } from "@our-museum/shared";
import { buildCorsHeaders, isHttpOriginAllowed, isWebSocketOriginAllowed } from "../src/protocol.js";

const ORIGIN = "https://aliiis-museum-web.static.hf.space";
const SECRET = "phase11-rt-test-secret-0123456789abcdef";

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

  it("rejects forged or expired internal revocation/close auth headers", async () => {
    expect(await verifyInternalRealtimeAuthHeader(SECRET, null, "close_room", "mus_abc123")).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader(SECRET, "0.forged", "close_room", "mus_abc123")).toBe(false);
    expect(await verifyInternalRealtimeAuthHeader("", "12345.abc", "revoke_guest", "mus_abc123")).toBe(false);
  });
});
