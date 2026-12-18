import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

describe("museum-api", () => {
  it("responds to GET /health with noindex header", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-robots-tag"]).toBe("noindex, nofollow");
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe("museum-api");
    expect(body.contractVersion).toBe("1.0.0");
    await app.close();
  });
});
