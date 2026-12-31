#!/usr/bin/env node
/**
 * Shared Music in the Museum — Exhaustive Screenshot Capture & Layout Verification Script
 *
 * Captures EVERY state at ALL 4 required viewports in BOTH English (en) and Arabic (ar):
 *   - 320x568  (small phone portrait)
 *   - 390x844  (standard phone portrait)
 *   - 844x390  (phone landscape, height < 500px -> compact side panel)
 *   - 1440x900 (desktop side panel)
 *
 * Strictly local — serves `apps/web/dist` and an isolated in-memory mock API on 127.0.0.1:0.
 * Never touches production data, D1, or Hugging Face buckets.
 *
 * Usage:
 *   node scripts/capture-shared-music-screens.mjs --out=<dir>
 */

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST_DIR = path.join(ROOT, "apps", "web", "dist");
const EXAMPLE_MUSEUM = JSON.parse(
  fs.readFileSync(path.join(ROOT, "packages", "shared", "examples", "museum.example.json"), "utf8"),
);

const outArg = process.argv.find((a) => a.startsWith("--out="));
const OUT_DIR = path.resolve(
  outArg ? outArg.slice("--out=".length) : path.join(ROOT, ".tmp-music-screenshots"),
);
const vpArg = process.argv.find((a) => a.startsWith("--viewports="));
const VP_FILTER = vpArg
  ? new Set(vpArg.slice("--viewports=".length).split(",").map((s) => s.trim()).filter(Boolean))
  : null;

const ALL_VIEWPORTS = [
  { name: "320x568", width: 320, height: 568, isMobile: true, hasTouch: true },
  { name: "390x844", width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: "844x390", width: 844, height: 390, isMobile: true, hasTouch: true },
  { name: "1440x900", width: 1440, height: 900, isMobile: false, hasTouch: false },
];
const VIEWPORTS = VP_FILTER ? ALL_VIEWPORTS.filter((v) => VP_FILTER.has(v.name)) : ALL_VIEWPORTS;

const LOCALES = ["en", "ar"];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};

// Tiny valid 1x1 warm museum JPEG cover for songs that have embedded cover art
const SAMPLE_COVER_SVG_DATA = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <rect width="256" height="256" fill="#2C354A"/>
    <rect x="32" y="32" width="192" height="192" fill="#3B4968"/>
    <circle cx="128" cy="128" r="56" fill="#D4C7B4"/>
    <rect x="88" y="124" width="80" height="8" fill="#2C354A"/>
  </svg>`,
  "utf8",
);

// Valid tiny silent WAV (44.1 kHz, 1ch, 16-bit, 2 sec) & valid MP3 frame bytes for file upload inputs
function makeMinimalValidMp3(seedByte, size = 4096) {
  const bytes = Buffer.alloc(size);
  bytes.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10], 0);
  bytes[26] = 0xff;
  bytes[27] = 0xfb;
  bytes[28] = 0x90;
  bytes[29] = 0x64;
  for (let i = 30; i < size; i += 1) bytes[i] = (seedByte + i) & 0xff;
  return bytes;
}

function makeSilentWav(durationSec = 3) {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

const SILENT_AUDIO = makeSilentWav(6);

function makeSampleSongs(origin, locale) {
  const items =
    locale === "ar"
      ? [
          { title: "قمر الإسكندرية", artist: "عمر خيرت", dur: 231, cover: true },
          { title: "مساء الهدوء", artist: "نادية سليم", dur: 192, cover: false },
          { title: "أصداء البحر المتوسط", artist: "فرقة النيل", dur: 245, cover: true },
          { title: "ذكريات الصيف القديم", artist: "", dur: 178, cover: false },
          { title: "نسيم الفجر", artist: "طارق منصور", dur: 204, cover: true },
          { title: "رسالة إلى الغد", artist: "ليلى حسن", dur: 166, cover: false },
          { title: "ضوء على الرخام", artist: "كريم فؤاد", dur: 259, cover: true },
          { title: "خطوات في الرواق", artist: "سارة نبيل", dur: 185, cover: false },
          { title: "حكاية من القاهرة", artist: "أحمد شوقي", dur: 214, cover: true },
          { title: "أغنية طويلة جدًا تختبر اقتصاص النص عند الحافة بدون تمرير أفقي", artist: "عازف بيانو من الإسكندرية", dur: 221, cover: false },
        ]
      : [
          { title: "Afternoon by the Harbor", artist: "Nadia Selim", dur: 231, cover: true },
          { title: "Quiet Courtyard", artist: "Tarek Mansour", dur: 192, cover: false },
          { title: "Warm Stone Prelude", artist: "Alexandria Quartet", dur: 245, cover: true },
          { title: "Postcards from July", artist: "", dur: 178, cover: false },
          { title: "Morning Light Study", artist: "Layla Hassan", dur: 204, cover: true },
          { title: "Sea Breeze Nocturne", artist: "Karim Fouad", dur: 166, cover: false },
          { title: "Paper and Ink", artist: "Sara Nabil", dur: 259, cover: true },
          { title: "Footsteps in the Gallery", artist: "Omar Khairat", dur: 185, cover: false },
          { title: "Evening Letters", artist: "Cairo Chamber", dur: 214, cover: true },
          { title: "A Very Long Song Title That Truncates With An Ellipsis Without Marquee", artist: "Ensemble of Alexandria", dur: 221, cover: false },
        ];

  return items.map((it, idx) => ({
    id: `sng_${idx + 1}`,
    museumId: "mus_demo_1",
    mediaId: `ms_${idx + 1}`,
    title: it.title,
    artist: it.artist,
    durationSec: it.dur,
    sizeBytes: 3_200_000 + idx * 140_000,
    mimeType: "audio/mpeg",
    sha256: crypto.createHash("sha256").update(`seed_${locale}_${idx}`).digest("hex"),
    hasCover: it.cover,
    audioUrl: `${origin}/api/media/object/mock_audio_${idx + 1}`,
    coverUrl: it.cover ? `${origin}/api/media/object/mock_cover_${idx + 1}` : null,
    audioObjectKey: `mock_audio_${idx + 1}`,
    coverObjectKey: it.cover ? `mock_cover_${idx + 1}` : null,
    position: idx,
    createdAt: "2026-12-30T12:00:00.000Z",
    updatedAt: "2026-12-30T12:00:00.000Z",
  }));
}

function buildMockMuseum() {
  const m = structuredClone(EXAMPLE_MUSEUM);
  m.id = "mus_demo_1";
  m.theme = { themeId: "white-cube", version: "1.0.0" };
  m.artworks = [];
  m.audioNotes = [];
  m.meta = {
    ...(m.meta || {}),
    title: { en: "Summer in Alexandria", ar: "صيف في الإسكندرية" },
    creatorName: "Owner",
  };
  m.settings = { defaultView: "first", allowGuestbook: true };
  return m;
}

function startMockServer() {
  const state = {
    role: "owner", // "owner" | "viewer"
    locale: "en",
    songs: [],
    settings: {
      startOnEnter: true,
      allowVisitorControl: false,
      firstSongId: null,
      defaultVisitorVolume: 60,
    },
    revision: 1,
    slowUploadMs: 0,
    failStorageFullForUploadNum: -1,
    uploadCounter: 0,
    deletedBackup: new Map(),
  };

  const museum = buildMockMuseum();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const p = urlObj.pathname;
    const method = (req.method || "GET").toUpperCase();
    const origin = urlObj.origin;

    const sendJson = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };

    const readBody = async () => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      return Buffer.concat(chunks);
    };

    if (p === "/health") {
      return sendJson(200, { ok: true });
    }

    if (p === "/api/session") {
      return sendJson(200, {
        ok: true,
        authenticated: true,
        sessionExpired: false,
        sessionId: "sess_mock_1",
        csrfToken: "csrf_mock_1",
        isFreshForDelete: true,
        freshUntil: new Date(Date.now() + 600_000).toISOString(),
        user: {
          id: state.role === "owner" ? "u_owner" : "u_viewer",
          name: state.role === "owner" ? "Ali" : "Sara",
          email: "demo@example.test",
          image: null,
        },
        providers: { google: true, github: false, canDisconnect: false },
        authProvidersEnabled: { google: true, github: true },
      });
    }

    if (p === "/api/museums/mus_demo_1" && method === "GET") {
      return sendJson(200, {
        ok: true,
        role: state.role,
        title: state.locale === "ar" ? "صيف في الإسكندرية" : "Summer in Alexandria",
        museum,
        revision: 1,
        updatedAt: new Date().toISOString(),
        mediaUrls: {},
        music: {
          songs: state.songs,
          settings: state.settings,
          revision: state.revision,
        },
      });
    }

    if (p === "/api/museums/mus_demo_1/music" && method === "GET") {
      return sendJson(200, {
        ok: true,
        songs: state.songs,
        settings: state.settings,
        revision: state.revision,
      });
    }

    if (p === "/api/museums/mus_demo_1/media/upload-url" && method === "POST") {
      const body = JSON.parse((await readBody()).toString("utf8") || "{}");
      state.uploadCounter += 1;
      if (state.failStorageFullForUploadNum > 0 && state.uploadCounter >= state.failStorageFullForUploadNum) {
        return sendJson(413, {
          ok: false,
          code: "PROJECT_STORAGE_EXHAUSTED",
          message: "This file couldn't be uploaded. Storage is full.",
        });
      }
      const uid = `upl_${state.uploadCounter}`;
      return sendJson(201, {
        ok: true,
        uploadId: uid,
        uploadUrl: `${origin}/api/media/upload/${uid}`,
        uploadToken: "utok_1",
        maxBytes: 10 * 1024 * 1024,
        chunkIndex: body.chunkIndex ?? 0,
        totalChunks: body.totalChunks ?? 1,
      });
    }

    if (p.startsWith("/api/media/upload/") && method === "PUT") {
      await readBody();
      if (state.slowUploadMs > 0) {
        await new Promise((r) => setTimeout(r, state.slowUploadMs));
      }
      return sendJson(200, { ok: true });
    }

    if (p.startsWith("/api/museums/mus_demo_1/media/") && p.endsWith("/finalize") && method === "POST") {
      await readBody();
      return sendJson(200, { ok: true });
    }

    if (p === "/api/museums/mus_demo_1/music/songs" && method === "POST") {
      const body = JSON.parse((await readBody()).toString("utf8") || "{}");
      if (state.songs.some((s) => s.sha256 === body.sha256)) {
        return sendJson(409, { ok: false, code: "DUPLICATE_SONG" });
      }
      const next = {
        id: `sng_new_${state.songs.length + 1}`,
        museumId: "mus_demo_1",
        mediaId: body.mediaId,
        title: body.title || "Uploaded Song",
        artist: body.artist || "",
        durationSec: body.durationSec || 180,
        sizeBytes: 1_200_000,
        mimeType: "audio/mpeg",
        sha256: body.sha256,
        hasCover: Boolean(body.hasCover),
        audioUrl: `${origin}/api/media/object/mock_audio_new`,
        coverUrl: body.hasCover ? `${origin}/api/media/object/mock_cover_1` : null,
        audioObjectKey: "mock_audio_new",
        coverObjectKey: body.hasCover ? "mock_cover_1" : null,
        position: state.songs.length,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      state.songs.push(next);
      state.revision += 1;
      return sendJson(201, {
        ok: true,
        song: next,
        songs: state.songs,
        settings: state.settings,
        revision: state.revision,
      });
    }

    const patchSongMatch = /^\/api\/museums\/mus_demo_1\/music\/songs\/([^/]+)$/.exec(p);
    if (patchSongMatch && method === "PATCH") {
      const sid = decodeURIComponent(patchSongMatch[1]);
      const body = JSON.parse((await readBody()).toString("utf8") || "{}");
      state.songs = state.songs.map((s) =>
        s.id === sid ? { ...s, title: body.title ?? s.title, artist: body.artist ?? s.artist } : s,
      );
      state.revision += 1;
      return sendJson(200, { ok: true, songs: state.songs, settings: state.settings, revision: state.revision });
    }

    if (patchSongMatch && method === "DELETE") {
      const sid = decodeURIComponent(patchSongMatch[1]);
      const idx = state.songs.findIndex((s) => s.id === sid);
      if (idx >= 0) {
        state.deletedBackup.set(sid, { song: state.songs[idx], idx });
        state.songs.splice(idx, 1);
      }
      state.revision += 1;
      return sendJson(200, { ok: true, songs: state.songs, settings: state.settings, revision: state.revision });
    }

    const restoreMatch = /^\/api\/museums\/mus_demo_1\/music\/songs\/([^/]+)\/restore$/.exec(p);
    if (restoreMatch && method === "POST") {
      const sid = decodeURIComponent(restoreMatch[1]);
      const bak = state.deletedBackup.get(sid);
      if (bak) {
        state.songs.splice(Math.min(bak.idx, state.songs.length), 0, bak.song);
        state.deletedBackup.delete(sid);
      }
      state.revision += 1;
      return sendJson(200, { ok: true, songs: state.songs, settings: state.settings, revision: state.revision });
    }

    const purgeMatch = /^\/api\/museums\/mus_demo_1\/music\/songs\/([^/]+)\/purge$/.exec(p);
    if (purgeMatch && method === "DELETE") {
      state.deletedBackup.delete(decodeURIComponent(purgeMatch[1]));
      return sendJson(200, { ok: true });
    }

    if (p === "/api/museums/mus_demo_1/music/reorder" && method === "PUT") {
      const body = JSON.parse((await readBody()).toString("utf8") || "{}");
      const byId = new Map(state.songs.map((s) => [s.id, s]));
      state.songs = (body.songIds || []).map((id, i) => ({ ...byId.get(id), position: i })).filter((s) => s.id);
      state.revision += 1;
      return sendJson(200, { ok: true, songs: state.songs, settings: state.settings, revision: state.revision });
    }

    if (p === "/api/museums/mus_demo_1/music/settings" && method === "PUT") {
      const body = JSON.parse((await readBody()).toString("utf8") || "{}");
      state.settings = { ...state.settings, ...body };
      state.revision += 1;
      return sendJson(200, { ok: true, songs: state.songs, settings: state.settings, revision: state.revision });
    }

    if (p === "/api/museums/mus_demo_1/realtime/ticket" && method === "POST") {
      await readBody();
      return sendJson(200, {
        ok: true,
        museumId: "mus_demo_1",
        role: state.role === "owner" ? "host" : "guest",
        displayName: state.role === "owner" ? "Ali" : "Sara",
        characterBase: state.role === "owner" ? "male" : "female",
        ticket: "mock_rt_ticket",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
    }

    if (p === "/api/museums/mus_demo_1/guestbook" && method === "GET") {
      return sendJson(200, { ok: true, revision: 1, allowGuestbook: true, guestbookEntries: [] });
    }

    if (p.startsWith("/api/media/object/mock_cover_")) {
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" });
      return res.end(SAMPLE_COVER_SVG_DATA);
    }

    if (p.startsWith("/api/media/object/mock_audio_")) {
      const total = SILENT_AUDIO.length;
      const range = req.headers.range;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range);
        const start = m && m[1] ? Number(m[1]) : 0;
        const end = m && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
        const slice = SILENT_AUDIO.subarray(start, end + 1);
        res.writeHead(206, {
          "Content-Type": "audio/wav",
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${total}`,
          "Content-Length": String(slice.length),
        });
        return res.end(slice);
      }
      res.writeHead(200, {
        "Content-Type": "audio/wav",
        "Accept-Ranges": "bytes",
        "Content-Length": String(total),
      });
      return res.end(SILENT_AUDIO);
    }

    // Serve static files from apps/web/dist with SPA fallback
    let rel = p === "/" ? "index.html" : p.replace(/^\/+/, "");
    let filePath = path.join(DIST_DIR, rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, "index.html");
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, origin: `http://127.0.0.1:${port}`, state });
    });
  });
}

function buildMockWebSocketInitScript(opts) {
  return `
    (() => {
      const CFG = ${JSON.stringify(opts)};
      window.__MOCK_WS_SOCKETS__ = [];
      class MockWebSocket extends EventTarget {
        constructor(url) {
          super();
          this.url = url;
          this.readyState = 0; // CONNECTING
          this.CONNECTING = 0;
          this.OPEN = 1;
          this.CLOSING = 2;
          this.CLOSED = 3;
          window.__MOCK_WS_SOCKETS__.push(this);
          setTimeout(() => {
            if (CFG.mode === "reconnecting") {
              this.readyState = 3;
              const ce = new CloseEvent("close", { code: 1006, reason: "offline" });
              this.onclose?.(ce);
              this.dispatchEvent(ce);
              return;
            }
            this.readyState = 1;
            const oe = new Event("open");
            this.onopen?.(oe);
            this.dispatchEvent(oe);
          }, 30);
        }
        send(raw) {
          let msg = {};
          try { msg = JSON.parse(raw); } catch {}
          if (msg.type === "auth") {
            const now = Date.now();
            const welcome = {
              type: "welcome",
              museumId: "mus_demo_1",
              selfRole: CFG.role,
              selfParticipantId: CFG.role === "host" ? "u_owner" : "u_viewer",
              maxPlayers: 2,
              serverTime: now,
              players: [],
              followState: { status: "idle", leaderRole: null, followerRole: null },
              holdState: { status: "idle", requestId: null },
              pointedArtwork: null,
              musicState: {
                queueOrder: CFG.songIds,
                songId: CFG.initialSongId,
                playing: CFG.initialPlaying,
                position: CFG.initialPosition,
                serverStartTime: now,
                shuffle: CFG.shuffle || false,
                repeat: CFG.repeat || "off",
                revision: 2,
                allowVisitorControl: CFG.allowVisitorControl || false,
                startOnEnter: CFG.startOnEnter !== false,
                firstSongId: null,
                defaultVisitorVolume: 60,
              },
            };
            setTimeout(() => this._emit(welcome), 20);
          } else if (msg.type === "rtt_ping") {
            this._emit({ type: "rtt_pong", t: msg.t, serverTime: Date.now() });
          } else if (msg.type === "music_action") {
            const now = Date.now();
            const playing = msg.action === "pause" ? false : true;
            const songId = msg.songId || CFG.initialSongId || CFG.songIds[0] || null;
            this._emit({
              type: "music_state",
              museumId: "mus_demo_1",
              serverTime: now,
              musicState: {
                queueOrder: CFG.songIds,
                songId,
                playing,
                position: typeof msg.position === "number" ? msg.position : (msg.action === "join_start" ? 0 : 84),
                serverStartTime: now,
                shuffle: msg.action === "set_shuffle" ? Boolean(msg.shuffle) : Boolean(CFG.shuffle),
                repeat: msg.action === "set_repeat" ? msg.repeat : (CFG.repeat || "off"),
                revision: 3 + Math.floor((now % 100000) / 10),
                allowVisitorControl: CFG.allowVisitorControl || false,
                startOnEnter: CFG.startOnEnter !== false,
                firstSongId: null,
                defaultVisitorVolume: 60,
              },
            });
          }
        }
        _emit(data) {
          if (this.readyState !== 1) return;
          const ev = new MessageEvent("message", { data: JSON.stringify(data) });
          this.onmessage?.(ev);
          this.dispatchEvent(ev);
        }
        close() {
          this.readyState = 3;
        }
      }
      window.WebSocket = MockWebSocket;
    })();
  `;
}

async function assertNoHorizontalOverflow(page, label, viewportName) {
  const info = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  if (info.scrollWidth > info.clientWidth + 1) {
    throw new Error(
      `Horizontal overflow on ${label} (${viewportName}): scrollWidth=${info.scrollWidth} > clientWidth=${info.clientWidth}`,
    );
  }
}

async function shot(page, locale, vpName, slug, opts = {}) {
  const dir = path.join(OUT_DIR, locale, vpName);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${slug}.png`);
  // Wait for slide-in panel transition to settle completely (matrix identity / inside viewport) & images to decode
  await page
    .waitForFunction(
      () => {
        const panel = document.querySelector('[data-testid="music-panel"]');
        if (panel) {
          if (!panel.classList.contains("mu-panel--open")) return false;
          const t = window.getComputedStyle(panel).transform;
          const settled = t === "none" || t === "matrix(1, 0, 0, 1, 0, 0)";
          const rect = panel.getBoundingClientRect();
          const inView =
            rect.left >= -2 &&
            rect.right <= window.innerWidth + 2 &&
            rect.bottom <= window.innerHeight + 2;
          if (!settled || !inView) return false;
        }
        const imgs = Array.from(document.querySelectorAll(".mu-root img"));
        return imgs.every((img) => img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 8000 },
    )
    .catch(() => {});
  await page
    .evaluate(async () => {
      const imgs = Array.from(document.querySelectorAll(".mu-root img"));
      await Promise.all(imgs.map((img) => img.decode().catch(() => {})));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })
    .catch(() => {});
  await assertNoHorizontalOverflow(page, `${locale}/${slug}`, vpName);
  await page.screenshot({ path: filePath, fullPage: Boolean(opts.fullPage) });
  return filePath;
}

async function runMatrix() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, origin, state } = await startMockServer();
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const captured = [];
  const checks = [];

  try {
    for (const locale of LOCALES) {
      state.locale = locale;
      for (const vp of VIEWPORTS) {
        const ctx = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          isMobile: vp.isMobile,
          hasTouch: vp.hasTouch,
          deviceScaleFactor: vp.isMobile ? 2 : 1,
        });
        await ctx.addInitScript((loc) => {
          window.localStorage.setItem("our-museum:locale", loc);
          window.localStorage.setItem("om_guide_v1", JSON.stringify({
            hostSeen: ["purpose", "size", "theme", "upload", "arrange", "walls", "preview"],
            guestSeen: ["first_frame", "walked_5s", "near_artwork", "partner_joins", "partner_close", "partner_speaks"],
            hostHideAll: true,
            guestHideAll: true,
          }));
        }, locale);

        // ── PART A: CREATOR / LIBRARY MODE ───────────────────────────────
        state.role = "owner";
        state.songs = [];
        state.settings = {
          startOnEnter: true,
          allowVisitorControl: false,
          firstSongId: null,
          defaultVisitorVolume: 60,
        };
        state.slowUploadMs = 0;
        state.failStorageFullForUploadNum = -1;
        state.uploadCounter = 0;

        const page = await ctx.newPage();
        await page.goto(`${origin}/museums/mus_demo_1/edit`, { waitUntil: "networkidle" });
        await page.waitForSelector('[data-testid="creator-music-btn"]');

        // Verify exact 44x44px creator sub-bar music button size
        const btnBox = await page.locator('[data-testid="creator-music-btn"]').boundingBox();
        if (!btnBox || Math.round(btnBox.width) !== 44 || Math.round(btnBox.height) !== 44) {
          throw new Error(`Creator music button size mismatch at ${vp.name}: ${JSON.stringify(btnBox)}`);
        }

        // 02: Library Empty State (Owner)
        await page.click('[data-testid="creator-music-btn"]');
        await page.waitForSelector('[data-testid="music-panel"]');
        captured.push(await shot(page, locale, vp.name, "02-library-empty"));

        // Verify browser Back gesture closes MusicPanel without leaving /edit
        await page.goBack();
        await page.waitForTimeout(260);
        const panelStillThere = await page.locator('[data-testid="music-panel"]').count();
        if (panelStillThere !== 0 || !page.url().includes("/museums/mus_demo_1/edit")) {
          throw new Error(`Back gesture check failed at ${locale}/${vp.name}: count=${panelStillThere} url=${page.url()}`);
        }
        checks.push(`back-gesture:${locale}:${vp.name}`);

        // Populate 10 songs and reload to capture Creator sub-bar with badge + populated library
        state.songs = makeSampleSongs(origin, locale);
        await page.goto(`${origin}/museums/mus_demo_1/edit`, { waitUntil: "networkidle" });
        await page.waitForSelector('[data-testid="creator-music-badge"]');

        // 01: Creator Sub-bar with Music button + count badge ("10")
        captured.push(await shot(page, locale, vp.name, "01-creator-subbar"));

        // 03: Populated Library (>8 songs -> search bar visible + rights notice + active preview row)
        await page.click('[data-testid="creator-music-btn"]');
        await page.waitForSelector('[data-testid="music-search-input"]');
        await page.locator('[data-testid="music-song-row-sng_1"] button').first().click();
        captured.push(await shot(page, locale, vp.name, "03-library-list"));

        // 04a: Row Ellipsis Menu open
        await page.locator('[data-testid="music-row-menu-btn-sng_1"]').click();
        await page.waitForSelector('[data-testid="music-row-menu-sng_1"]');
        captured.push(await shot(page, locale, vp.name, "04a-library-row-menu"));

        // 04b: Rename Dialog open
        await page.locator('[data-testid="music-menu-rename"]').click();
        await page.waitForSelector('[data-testid="music-rename-dialog"]');
        captured.push(await shot(page, locale, vp.name, "04b-library-rename-dialog"));
        await page.locator('[data-testid="music-rename-cancel-btn"]').click();

        // 05: Delete + 6s Undo bar
        await page.locator('[data-testid="music-row-menu-btn-sng_2"]').click();
        await page.locator('[data-testid="music-menu-delete"]').click();
        await page.waitForSelector('[data-testid="music-delete-undo-bar"]');
        captured.push(await shot(page, locale, vp.name, "05-library-delete-undo"));
        await page.locator('[data-testid="music-undo-delete-btn"]').click();

        // 06a: Batch Upload in Progress
        state.slowUploadMs = 1500;
        state.failStorageFullForUploadNum = -1;
        state.uploadCounter = 0;
        const mp3A = makeMinimalValidMp3(0x71, 2048);
        const mp3B = makeMinimalValidMp3(0x72, 2048);
        const mp3C = makeMinimalValidMp3(0x73, 2048);
        await page.locator('[data-testid="music-file-input"]').setInputFiles([
          { name: "harbor-1.mp3", mimeType: "audio/mpeg", buffer: mp3A },
          { name: "harbor-2.mp3", mimeType: "audio/mpeg", buffer: mp3B },
          { name: "harbor-3.mp3", mimeType: "audio/mpeg", buffer: mp3C },
        ]);
        await page.waitForSelector('[data-testid="music-upload-count"]');
        captured.push(await shot(page, locale, vp.name, "06a-upload-progress"));
        await page.locator('[data-testid="music-upload-cancel-btn"]').click();

        // 06b: Partial Failure + Duplicate Notice + Expanded Failure List (incl. Storage full!)
        state.slowUploadMs = 0;
        state.uploadCounter = 0;
        state.failStorageFullForUploadNum = 2; // 1st succeeds, 2nd fails with STORAGE_FULL
        const mp3Ok = makeMinimalValidMp3(0x81, 2048);
        const mp3FailStorage = makeMinimalValidMp3(0x82, 2048);
        await page.locator('[data-testid="music-file-input"]').setInputFiles([
          { name: "added-track.mp3", mimeType: "audio/mpeg", buffer: mp3Ok },
          { name: "duplicate-track.mp3", mimeType: "audio/mpeg", buffer: mp3Ok },
          { name: "not-audio.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("plain text") },
          { name: "quota-hit.mp3", mimeType: "audio/mpeg", buffer: mp3FailStorage },
        ]);
        await page.waitForSelector('[data-testid="music-upload-partial-summary"]');
        await page.locator('[data-testid="music-upload-failed-toggle"]').click();
        captured.push(await shot(page, locale, vp.name, "06b-upload-partial-failure"));

        // 07: Owner Music Settings View
        await page.locator('[data-testid="music-settings-btn"]').click();
        await page.waitForSelector('[data-testid="music-settings-view"]');
        captured.push(await shot(page, locale, vp.name, "07-settings-view"));

        await page.close();

        // ── PART B: VIEWER / OWNER PLAYER MODE ───────────────────────────
        state.role = "owner";
        state.songs = makeSampleSongs(origin, locale);
        state.settings = {
          startOnEnter: true,
          allowVisitorControl: false,
          firstSongId: null,
          defaultVisitorVolume: 60,
        };

        const ownerPage = await ctx.newPage();
        const ownerLogs = [];
        ownerPage.on("console", (m) => ownerLogs.push(`[console:${m.type()}] ${m.text()}`));
        ownerPage.on("pageerror", (e) => ownerLogs.push(`[pageerror] ${e.message}`));
        await ownerPage.addInitScript(
          buildMockWebSocketInitScript({
            mode: "connected",
            role: "host",
            songIds: state.songs.map((s) => s.id),
            initialSongId: "sng_1",
            initialPlaying: true,
            initialPosition: 84,
            shuffle: true,
            repeat: "all",
            allowVisitorControl: false,
          }),
        );
        await ownerPage.goto(`${origin}/museums/mus_demo_1`, { waitUntil: "domcontentloaded" });
        try {
          await ownerPage.waitForSelector('[data-testid="music-join-card"]', { timeout: 12000 });
        } catch (err) {
          const diag = await ownerPage.evaluate(() => ({
            url: location.href,
            bodyText: document.body.innerText.slice(0, 500),
            hasMenuBtn: Boolean(document.querySelector('[data-testid="hud-menu-btn"]')),
            hasLoading: Boolean(document.querySelector('[data-testid="walk-loading-overlay"]')),
            hasCanvas: Boolean(document.querySelector("canvas")),
            walkDiag: window.__WALK_DIAGNOSTICS__?.()?.loadingMetrics ?? null,
          }));
          console.error("OWNER PAGE DIAG:", JSON.stringify({ diag, logs: ownerLogs }, null, 2));
          throw err;
        }

        // 08: Entering Join Card (verify zero overlap with movement joystick on touch viewports!)
        if (vp.hasTouch) {
          const joinBox = await ownerPage.locator('[data-testid="music-join-card"] .mu-join-card').boundingBox();
          const joyBox = await ownerPage.locator(".om-joystick-zone").boundingBox();
          if (joinBox && joyBox) {
            const overlaps = !(
              joinBox.x + joinBox.width <= joyBox.x ||
              joyBox.x + joyBox.width <= joinBox.x ||
              joinBox.y + joinBox.height <= joyBox.y ||
              joyBox.y + joyBox.height <= joinBox.y
            );
            if (overlaps) {
              throw new Error(`Join card overlaps joystick at ${locale}/${vp.name}: join=${JSON.stringify(joinBox)} joy=${JSON.stringify(joyBox)}`);
            }
          }
        }
        captured.push(await shot(ownerPage, locale, vp.name, "08-viewer-join-card"));

        // 10: Join music -> Top-center "Now playing: {title}" toast
        await ownerPage.click('[data-testid="music-join-btn"]');
        await ownerPage.waitForSelector('[data-testid="music-now-playing-toast"]');
        captured.push(await shot(ownerPage, locale, vp.name, "10-viewer-now-playing-toast"));

        // 09: Viewer Menu showing "Music" strictly as the FIRST item
        await ownerPage.click('[data-testid="hud-menu-btn"]');
        await ownerPage.waitForSelector('[data-testid="hud-menu-music-btn"]');
        const firstMenuBtnTestId = await ownerPage.evaluate(() => {
          const first = document.querySelector(".om-hud-menu-sections button");
          return first?.getAttribute("data-testid") || "";
        });
        if (firstMenuBtnTestId !== "hud-menu-music-btn") {
          throw new Error(`Expected hud-menu-music-btn first in menu, got ${firstMenuBtnTestId}`);
        }
        captured.push(await shot(ownerPage, locale, vp.name, "09-viewer-menu-first-item"));

        // 11: Owner Player Mode (compact <500px on 844x390, bottom sheet on portrait, 380px panel on desktop)
        await ownerPage.click('[data-testid="hud-menu-music-btn"]');
        try {
          await ownerPage.waitForSelector('[data-testid="music-panel"]', { timeout: 10000 });
        } catch (err) {
          const d = await ownerPage.evaluate(() => ({
            url: location.href,
            bodyText: document.body.innerText.slice(0, 400),
            hasMenuSheet: Boolean(document.querySelector('[data-testid="hud-menu-sheet"]')),
          }));
          console.error("OWNER PLAYER OPEN DIAG:", JSON.stringify({ d, logs: ownerLogs }, null, 2));
          throw err;
        }
        captured.push(await shot(ownerPage, locale, vp.name, "11-player-owner"));

        await ownerPage.close();

        // 12: Owner Player Mode — Reconnecting Notice (32px bar under header)
        const reconPage = await ctx.newPage();
        await reconPage.addInitScript(
          buildMockWebSocketInitScript({
            mode: "reconnecting",
            role: "host",
            songIds: state.songs.map((s) => s.id),
            initialSongId: "sng_1",
            initialPlaying: true,
            initialPosition: 45,
          }),
        );
        await reconPage.goto(`${origin}/museums/mus_demo_1`, { waitUntil: "domcontentloaded" });
        await reconPage.waitForSelector('[data-testid="hud-menu-btn"]', { timeout: 25000 });
        await reconPage.click('[data-testid="hud-menu-btn"]');
        await reconPage.click('[data-testid="hud-menu-music-btn"]');
        await reconPage.waitForSelector('[data-testid="music-reconnecting-bar"]');
        captured.push(await shot(reconPage, locale, vp.name, "12-player-reconnecting"));
        await reconPage.close();

        // ── PART C: VIEWER / VISITOR WITHOUT CONTROL ─────────────────────
        state.role = "viewer";
        state.songs = makeSampleSongs(origin, locale);
        state.settings = {
          startOnEnter: true,
          allowVisitorControl: false,
          firstSongId: null,
          defaultVisitorVolume: 60,
        };

        const visitorPage = await ctx.newPage();
        await visitorPage.addInitScript(
          buildMockWebSocketInitScript({
            mode: "connected",
            role: "guest",
            songIds: state.songs.map((s) => s.id),
            initialSongId: "sng_1",
            initialPlaying: true,
            initialPosition: 84,
            allowVisitorControl: false,
          }),
        );
        await visitorPage.goto(`${origin}/museums/mus_demo_1`, { waitUntil: "domcontentloaded" });
        await visitorPage.waitForSelector('[data-testid="music-join-card"]', { timeout: 25000 });
        await visitorPage.click('[data-testid="music-join-btn"]');
        await visitorPage.click('[data-testid="hud-menu-btn"]');
        await visitorPage.click('[data-testid="hud-menu-music-btn"]');
        await visitorPage.waitForSelector('[data-testid="music-visitor-notice"]');

        // 13: Visitor without control ("The owner is choosing the music." + "Pause for me")
        captured.push(await shot(visitorPage, locale, vp.name, "13-player-visitor-readonly"));

        // 14: Visitor after tapping "Pause for me" ("Paused for you" + "Rejoin")
        await visitorPage.click('[data-testid="music-pause-for-me-btn"]');
        await visitorPage.waitForSelector('[data-testid="music-rejoin-btn"]');
        captured.push(await shot(visitorPage, locale, vp.name, "14-player-visitor-paused"));
        await visitorPage.close();

        // 15: Visitor empty museum ("This museum has no music.")
        state.role = "viewer";
        state.songs = [];
        const emptyVisPage = await ctx.newPage();
        await emptyVisPage.addInitScript(
          buildMockWebSocketInitScript({
            mode: "connected",
            role: "guest",
            songIds: [],
            initialSongId: null,
            initialPlaying: false,
            initialPosition: 0,
            allowVisitorControl: false,
          }),
        );
        await emptyVisPage.goto(`${origin}/museums/mus_demo_1`, { waitUntil: "domcontentloaded" });
        await emptyVisPage.waitForSelector('[data-testid="hud-menu-btn"]', { timeout: 25000 });
        await emptyVisPage.click('[data-testid="hud-menu-btn"]');
        await emptyVisPage.click('[data-testid="hud-menu-music-btn"]');
        await emptyVisPage.waitForSelector('[data-testid="music-empty-state"]');
        captured.push(await shot(emptyVisPage, locale, vp.name, "15-player-visitor-empty"));
        await emptyVisPage.close();

        // 16: Updated Privacy Page (Section 15 verification in EN & AR)
        const privacyPage = await ctx.newPage();
        await privacyPage.goto(`${origin}/privacy`, { waitUntil: "networkidle" });
        await privacyPage.waitForSelector("main, article, h1", { timeout: 10000 });
        captured.push(await shot(privacyPage, locale, vp.name, "16-privacy-page", { fullPage: true }));
        await privacyPage.close();

        await ctx.close();
        console.log(`[ok] Captured all 17 states for ${locale}/${vp.name}`);
      }
    }

    console.log(`\nDONE: Captured ${captured.length} screenshots in ${OUT_DIR}`);
    console.log(`Verified checks: ${checks.length} back-gesture checks + 0 horizontal overflows + 0 joystick overlaps + Menu-first-item verified.`);
  } finally {
    await browser.close();
    server.close();
  }
}

runMatrix().catch((err) => {
  console.error("[capture-shared-music-screens] FAILED:", err);
  process.exit(1);
});
