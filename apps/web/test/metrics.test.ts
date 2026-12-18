import { describe, expect, it } from "vitest";
import { average, normalizeRealtimeEndpoints, percentile } from "../src/lib/endpoints.js";

describe("web telemetry & endpoint helpers", () => {
  it("computes average and p95 latency accurately", () => {
    const samples = [40, 50, 60, 70, 80, 90, 100, 110, 120, 250];
    expect(average(samples)).toBe(97);
    expect(percentile(samples, 95)).toBe(250);
    expect(percentile(samples, 50)).toBe(80);
    expect(percentile([], 95)).toBe(0);
    expect(average([])).toBe(0);
  });

  it("normalizes Cloudflare Workers URLs to WSS /ws + HTTPS /health without dead fallbacks", () => {
    expect(
      normalizeRealtimeEndpoints(
        "https://our-museum-realtime.demo.workers.dev/",
        "aliiis-museum-web.static.hf.space",
      ),
    ).toEqual({
      wsUrl: "wss://our-museum-realtime.demo.workers.dev/ws",
      healthUrl: "https://our-museum-realtime.demo.workers.dev/health",
    });

    expect(
      normalizeRealtimeEndpoints(
        "wss://our-museum-realtime.demo.workers.dev/ws",
        "aliiis-museum-web.static.hf.space",
      ),
    ).toEqual({
      wsUrl: "wss://our-museum-realtime.demo.workers.dev/ws",
      healthUrl: "https://our-museum-realtime.demo.workers.dev/health",
    });

    expect(normalizeRealtimeEndpoints(undefined, "aliiis-museum-web.static.hf.space")).toBeNull();
    expect(normalizeRealtimeEndpoints("", "aliiis-museum-web.static.hf.space")).toBeNull();

    expect(normalizeRealtimeEndpoints(undefined, "localhost")).toEqual({
      wsUrl: "ws://localhost:8787/ws",
      healthUrl: "http://localhost:8787/health",
    });
  });
});
