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

  it("normalizes Render URLs to WSS + HTTPS health and avoids dead HF fallback", () => {
    expect(
      normalizeRealtimeEndpoints("https://our-museum-realtime.onrender.com/", "aliiis-museum-web.hf.space"),
    ).toEqual({
      wsUrl: "wss://our-museum-realtime.onrender.com",
      healthUrl: "https://our-museum-realtime.onrender.com/health",
    });

    expect(
      normalizeRealtimeEndpoints("wss://our-museum-realtime.onrender.com", "aliiis-museum-web.hf.space"),
    ).toEqual({
      wsUrl: "wss://our-museum-realtime.onrender.com",
      healthUrl: "https://our-museum-realtime.onrender.com/health",
    });

    // Must never silently fall back to an unavailable HF Docker URL
    expect(normalizeRealtimeEndpoints(undefined, "aliiis-museum-web.hf.space")).toBeNull();
    expect(normalizeRealtimeEndpoints("", "aliiis-museum-web.hf.space")).toBeNull();

    // Local development fallback still works on localhost
    expect(normalizeRealtimeEndpoints(undefined, "localhost")).toEqual({
      wsUrl: "ws://localhost:7860",
      healthUrl: "http://localhost:7860/health",
    });
  });
});
