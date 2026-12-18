import { describe, expect, it } from "vitest";
import { average, percentile } from "../src/lib/endpoints.js";

describe("web telemetry helpers", () => {
  it("computes average and p95 latency accurately", () => {
    const samples = [40, 50, 60, 70, 80, 90, 100, 110, 120, 250];
    expect(average(samples)).toBe(97);
    expect(percentile(samples, 95)).toBe(250);
    expect(percentile(samples, 50)).toBe(80);
    expect(percentile([], 95)).toBe(0);
    expect(average([])).toBe(0);
  });
});
