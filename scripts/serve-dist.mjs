#!/usr/bin/env node
/**
 * Minimal static HTTP server for apps/web/dist used by Playwright QA runs,
 * plus an optional mock API responder on 127.0.0.1:8788 (only if port 8788 is free)
 * so Chromium, Firefox, and WebKit all exercise real CORS + HTTP flows cleanly.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "apps", "web", "dist");
const PORT = Number(process.env.PORT ?? "4173");

const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
);
EXAMPLE_MUSEUM.meta.title = { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" };
EXAMPLE_MUSEUM.meta.creatorName = "Sara";
EXAMPLE_MUSEUM.settings = { allowGuestbook: true };
EXAMPLE_MUSEUM.guestbookEntries = [
  {
    id: "gb_qa_1",
    slotId: "slot_guestbook",
    authorRole: "host",
    text: "Every room holds a quiet afternoon by the sea.",
    color: "#8E2F2F",
    createdAt: "2026-08-14T16:20:00.000Z",
  },
  {
    id: "gb_qa_2",
    slotId: "slot_guestbook",
    authorRole: "guest",
    text: "أجمل معرض ذكريات، شكرًا على كل تفصيل دافئ ❤️",
    color: "#8E2F2F",
    createdAt: "2026-08-14T16:28:00.000Z",
  },
];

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
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
};

const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".glb", ".wasm", ".webmanifest"]);

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || "/").split("?")[0];
  let filePath = path.join(DIST, cleanUrl === "/" ? "index.html" : cleanUrl);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST, "index.html");
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/i.test(acceptEncoding)) {
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Encoding": "gzip",
      "Vary": "Accept-Encoding",
    });
    fs.createReadStream(filePath).pipe(zlib.createGzip()).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Type": contentType });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[serve-dist] serving ${DIST} on http://127.0.0.1:${PORT}`);
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

const mockApi = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
    const urlPath = (req.url || "/").split("?")[0];
    const send = (payload, status = 200) => {
      res.writeHead(status, { ...CORS, "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    if (urlPath === "/health") return send({ ok: true });
    if (urlPath === "/api/share/inspect") {
      const token = String(body.shareToken || "");
      return send({
        ok: true,
        status: "ok",
        passcodeRequired: token.includes("passcode"),
        expiresAt: null,
        preview: { title: EXAMPLE_MUSEUM.meta.title, themeId: "grand-gallery", language: "en" },
      });
    }
    if (urlPath === "/api/share/unlock") {
      const token = String(body.shareToken || "");
      if (token.includes("passcode") && body.passcode !== "1234") {
        return send({ ok: false, code: "WRONG_PASSCODE", remainingAttempts: 2 }, 403);
      }
      return send({ ok: true, museum: EXAMPLE_MUSEUM, mediaUrls: {}, expiresAt: null });
    }
    if (urlPath === "/api/share/guestbook/list") {
      return send({ ok: true, allowGuestbook: true, guestbookEntries: EXAMPLE_MUSEUM.guestbookEntries });
    }
    if (urlPath === "/api/share/realtime-ticket") {
      return send({
        ok: true,
        ticket: "mock_qa_ticket",
        museumId: EXAMPLE_MUSEUM.id,
        role: "guest",
        participantId: "p_guest_qa",
        displayName: "Nour",
        characterBase: "female",
        expiresAt: "2099-01-01T00:00:00.000Z",
      });
    }
    if (urlPath === "/api/ai/recommend") {
      return send({
        ok: true,
        schemaVersion: "1.0.0",
        source: "fallback",
        provider: "rule-based",
        model: "rule-based-v1",
        latencyMs: 12,
        photoAnalysisUsed: false,
        summary: { en: "A quiet seaside gallery.", ar: "معرض هادئ على البحر." },
        detectedOccasion: "anniversary",
        cards: [
          {
            id: "rec_theme_qa",
            category: "theme",
            title: { en: "Grand Gallery", ar: "القاعة الكلاسيكية" },
            description: { en: "Warm museum plaster and soft light.", ar: "جدران هادئة وإضاءة دافئة." },
            reason: { en: "Fits your seaside story.", ar: "يناسب قصتك على البحر." },
            relevanceScore: 96,
            payload: {
              themeId: "grand-gallery",
              occasionTemplateId: "anniversary",
              suggestedTitle: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
            },
          },
        ],
      });
    }
    return send({ ok: true });
  });
});
mockApi.on("error", () => {
  // Port 8788 already bound by a live local API worker — leave it untouched.
});
mockApi.listen(8788, "127.0.0.1");
