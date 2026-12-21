#!/usr/bin/env node
/**
 * Runs Lighthouse (mobile preset, 4x CPU slowdown, Slow 4G — Section 2A.1 & 2A.5)
 * against a locally served apps/web/dist build for Landing and #create.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import lighthouse from "lighthouse";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "apps", "web", "dist");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      let filePath = path.join(DIST, cleanUrl === "/" ? "index.html" : cleanUrl);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      const raw = fs.readFileSync(filePath);
      const acceptsGzip = String(req.headers["accept-encoding"] || "").includes("gzip");
      if (acceptsGzip && COMPRESSIBLE.has(ext)) {
        const gz = zlib.gzipSync(raw, { level: 6 });
        res.writeHead(200, {
          "Content-Type": MIME[ext] || "application/octet-stream",
          "Content-Encoding": "gzip",
          "Cache-Control": cleanUrl.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
        });
        res.end(gz);
      } else {
        res.writeHead(200, {
          "Content-Type": MIME[ext] || "application/octet-stream",
          "Cache-Control": cleanUrl.startsWith("/assets/") || cleanUrl.startsWith("/fonts/") ? "public, max-age=31536000, immutable" : "no-cache",
        });
        res.end(raw);
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function runAudit(url, port) {
  const runnerResult = await lighthouse(
    url,
    {
      port,
      output: "json",
      logLevel: "error",
      onlyCategories: ["performance", "accessibility", "best-practices"],
      formFactor: "mobile",
      screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 2, disabled: false },
      throttling: {
        rttMs: 150,
        throughputKbps: 1638.4,
        cpuSlowdownMultiplier: 4,
        requestLatencyMs: 150,
        downloadThroughputKbps: 1638.4,
        uploadThroughputKbps: 750,
      },
    },
  );
  const lhr = runnerResult.lhr;
  return {
    url,
    perfScore: Math.round((lhr.categories.performance?.score ?? 0) * 100),
    a11yScore: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
    lcpMs: Math.round(lhr.audits["largest-contentful-paint"]?.numericValue ?? 0),
    cls: Number((lhr.audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(4)),
    tbtMs: Math.round(lhr.audits["total-blocking-time"]?.numericValue ?? 0),
    totalBytes: Math.round(lhr.audits["total-byte-weight"]?.numericValue ?? 0),
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    console.error("[run-lighthouse] apps/web/dist not found. Run pnpm run build first.");
    process.exit(1);
  }
  const { server, port } = await startServer();
  const debugPort = 9222 + Math.floor(Math.random() * 400);
  const browser = await chromium.launch({
    headless: true,
    args: [`--remote-debugging-port=${debugPort}`, "--no-sandbox"],
  });

  try {
    const urls = [`http://127.0.0.1:${port}/`, `http://127.0.0.1:${port}/#create`];
    const results = [];
    for (const u of urls) {
      results.push(await runAudit(u, debugPort));
    }
    console.log("Lighthouse Mobile Throttled Report (4x CPU, Slow 4G, 390x844)");
    console.log("=".repeat(72));
    for (const r of results) {
      console.log(
        `${r.url.includes("#create") ? "Create " : "Landing"} | Perf ${r.perfScore} | A11y ${r.a11yScore} | LCP ${r.lcpMs}ms | CLS ${r.cls} | TBT ${r.tbtMs}ms | Transfer ${(r.totalBytes / 1024).toFixed(1)} kB`,
      );
    }
    console.log("=".repeat(72));
    if (process.argv.includes("--strict")) {
      const bad = results.filter((r) => r.lcpMs > 2500 || r.cls > 0.05 || r.tbtMs > 200);
      if (bad.length > 0) {
        console.error("FAILED: Lighthouse mobile thresholds exceeded.");
        process.exit(1);
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
