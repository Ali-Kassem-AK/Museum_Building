/**
 * Phase 11 — Zero-Quota Local Emulated Stack Runner for 2-Min Rehearsal & 30-Min Two-User Soak.
 *
 * Runs 100% locally (0 Cloudflare Free / HF / LiveKit / Groq quota consumed):
 *   1. Applies `apps/api-edge/schema.sql` to local Miniflare D1 SQLite.
 *   2. Launches local `our-museum-realtime` (port 8788, SQLite DO) and `our-museum-api` (port 8787,
 *      D1 + KV + Service Binding to realtime) via Wrangler local dev.
 *   3. Builds a temporary copy of `apps/web` in OS temp pointing strictly at `127.0.0.1:8787` / `8788`
 *      and serves it on `http://127.0.0.1:4174`.
 *   4. Executes `tests/e2e/phase11_soak_test.py` and tears down all child processes cleanly.
 *
 * Usage:
 *   node scripts/run-local-soak-stack.mjs --duration-sec 120 --theme grand-gallery --out-prefix docs/phase11/soak-rehearsal
 *   node scripts/run-local-soak-stack.mjs --duration-sec 1800 --theme grand-gallery --out-prefix docs/phase11/soak-30min
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const API_DIR = path.join(ROOT, "apps", "api-edge");
const RT_DIR = path.join(ROOT, "apps", "realtime-edge");

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const DURATION_SEC = getArg("--duration-sec", "120");
const THEME = getArg("--theme", "grand-gallery");
const OUT_PREFIX = getArg("--out-prefix", "docs/phase11/soak-rehearsal");

const API_PORT = 8787;
const RT_PORT = 8788;
const WEB_PORT = 4174;
const LOCAL_SECRET = "local-soak-ephemeral-secret-key-0123456789abcdef";
const LOCAL_CORS = `http://127.0.0.1:${WEB_PORT},http://localhost:${WEB_PORT}`;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
};

function startStatic(dir, port) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      let filePath = path.join(dir, cleanUrl === "/" ? "index.html" : cleanUrl.replace(/^\/+/, ""));
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(dir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function waitHealth(url, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "our-museum-soak-stack-"));
  const persistDirApi = path.join(tmpRoot, "wrangler-state-api");
  const persistDirRt = path.join(tmpRoot, "wrangler-state-rt");
  const webOutDir = path.join(tmpRoot, "web-dist");
  const children = [];
  const logs = { rt: [], api: [] };
  let webServer = null;

  const cleanup = () => {
    for (const c of children) {
      try {
        if (process.platform === "win32" && c.pid) {
          spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore" });
        } else {
          c.kill();
        }
      } catch {
        // ignore
      }
    }
    if (webServer) {
      try {
        webServer.close();
      } catch {
        // ignore
      }
    }
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };

  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });

  try {
    console.log(`[soak-stack] 1/4 Building ephemeral local-pointed web dist -> ${webOutDir}`);
    const buildRes = spawnSync(
      process.platform === "win32" ? "pnpm.cmd" : "pnpm",
      ["--filter", "@our-museum/web", "exec", "vite", "build", "--outDir", webOutDir],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          VITE_API_URL: `http://127.0.0.1:${API_PORT}`,
          VITE_REALTIME_URL: `http://127.0.0.1:${RT_PORT}`,
        },
        stdio: "inherit",
        shell: process.platform === "win32",
      },
    );
    if (buildRes.status !== 0) {
      throw new Error(`vite build failed with exit code ${buildRes.status}`);
    }

    console.log(`[soak-stack] 2/4 Initializing local Miniflare D1 schema...`);
    const d1Init = spawnSync(
      process.platform === "win32" ? "pnpm.cmd" : "pnpm",
      [
        "--filter",
        "@our-museum/api-edge",
        "exec",
        "wrangler",
        "d1",
        "execute",
        "our-museum-db",
        "--local",
        "--persist-to",
        persistDirApi,
        "--file",
        path.join(API_DIR, "schema.sql"),
      ],
      {
        cwd: ROOT,
        env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
        stdio: "inherit",
        shell: process.platform === "win32",
      },
    );
    if (d1Init.status !== 0) {
      throw new Error(`local D1 schema init failed (${d1Init.status})`);
    }

    console.log(`[soak-stack] 3/4 Starting local Workers (realtime :${RT_PORT}, api :${API_PORT}) & web :${WEB_PORT}...`);
    const rtProc = spawn(
      process.platform === "win32" ? "pnpm.cmd" : "pnpm",
      [
        "--filter",
        "@our-museum/realtime-edge",
        "exec",
        "wrangler",
        "dev",
        "--local",
        "--port",
        String(RT_PORT),
        "--inspector-port",
        "9230",
        "--ip",
        "127.0.0.1",
        "--persist-to",
        persistDirRt,
        "--var",
        `REALTIME_TICKET_SECRET:${LOCAL_SECRET}`,
        "--var",
        `CORS_ORIGINS:${LOCAL_CORS}`,
      ],
      {
        cwd: RT_DIR,
        env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
      },
    );
    rtProc.stdout?.on("data", (d) => logs.rt.push(String(d)));
    rtProc.stderr?.on("data", (d) => logs.rt.push(String(d)));
    children.push(rtProc);

    const apiProc = spawn(
      process.platform === "win32" ? "pnpm.cmd" : "pnpm",
      [
        "--filter",
        "@our-museum/api-edge",
        "exec",
        "wrangler",
        "dev",
        "--local",
        "--port",
        String(API_PORT),
        "--inspector-port",
        "9231",
        "--ip",
        "127.0.0.1",
        "--persist-to",
        persistDirApi,
        "--var",
        `API_SIGNING_SECRET:${LOCAL_SECRET}`,
        "--var",
        `REALTIME_TICKET_SECRET:${LOCAL_SECRET}`,
        "--var",
        `CORS_ORIGINS:${LOCAL_CORS}`,
        "--var",
        "AI_DISABLED:true",
      ],
      {
        cwd: API_DIR,
        env: { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" },
        stdio: ["ignore", "pipe", "pipe"],
        shell: process.platform === "win32",
      },
    );
    apiProc.stdout?.on("data", (d) => logs.api.push(String(d)));
    apiProc.stderr?.on("data", (d) => logs.api.push(String(d)));
    children.push(apiProc);

    webServer = await startStatic(webOutDir, WEB_PORT);
    try {
      await waitHealth(`http://127.0.0.1:${RT_PORT}/health`, 60_000);
    } catch (e) {
      console.error("[soak-stack] realtime-edge logs:\n" + logs.rt.join("").slice(-3000));
      throw e;
    }
    try {
      await waitHealth(`http://127.0.0.1:${API_PORT}/health`, 60_000);
    } catch (e) {
      console.error("[soak-stack] api-edge logs:\n" + logs.api.join("").slice(-3000));
      throw e;
    }

    console.log(`[soak-stack] 4/4 Running phase11_soak_test.py (${DURATION_SEC}s, theme=${THEME})...`);
    const exitCode = await new Promise((resolve, reject) => {
      const soakProc = spawn(
        "python",
        [
          path.join(ROOT, "tests", "e2e", "phase11_soak_test.py"),
          "--base-url",
          `http://127.0.0.1:${WEB_PORT}`,
          "--duration-sec",
          String(DURATION_SEC),
          "--theme",
          THEME,
          "--out-prefix",
          OUT_PREFIX,
        ],
        {
          cwd: ROOT,
          stdio: "inherit",
        },
      );
      soakProc.on("error", reject);
      soakProc.on("exit", (code) => resolve(code ?? 1));
    });
    process.exitCode = exitCode;
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
