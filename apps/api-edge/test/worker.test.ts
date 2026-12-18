import { describe, expect, it } from "vitest";
import worker, { type Env } from "../src/index.js";

function makeMinimalEnv(): Env {
  return {
    MUSEUM_DB: {} as D1Database,
    MUSEUM_MEDIA_KV: {} as KVNamespace,
    API_SIGNING_SECRET: "test-edge-signing-secret-0123456789",
    CORS_ORIGINS: "https://aliiis-museum-web.static.hf.space,http://localhost:5173",
  };
}

describe("our-museum-api Cloudflare Worker (apps/api-edge)", () => {
  it("serves GET /health and GET /robots.txt with strict privacy headers", async () => {
    const env = makeMinimalEnv();
    const res = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/health", {
        headers: { Origin: "https://aliiis-museum-web.static.hf.space" },
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://aliiis-museum-web.static.hf.space",
    );
    const body = (await res.json()) as { ok: boolean; service: string; phase: number };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("museum-api-edge");
    expect(body.phase).toBe(5);

    const robots = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/robots.txt"),
      env,
    );
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain("Disallow: /");
  });

  it("blocks disallowed browser origins with HTTP 403", async () => {
    const env = makeMinimalEnv();
    const res = await worker.fetch(
      new Request("https://our-museum-api.workers.dev/health", {
        headers: { Origin: "https://unauthorized.example.org" },
      }),
      env,
    );
    expect(res.status).toBe(403);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
