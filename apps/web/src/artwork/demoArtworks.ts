import type { MuseumArtwork, MuseumLayout } from "@our-museum/shared";
import { encodeBlurHash } from "./blurhash.js";
import { ALL_FRAME_STYLE_KEYS, FRAME_STYLE_CATALOG } from "./frameStyles.js";

/**
 * Deterministic offline gallery fixture & procedural media provider for Phase 3.
 *
 * - Populates generated MuseumLayout image, video, and cinemaScreen slots using the exact
 *   @our-museum/shared `MuseumArtwork` contract (zero schema edits).
 * - Uses 100% deterministic seeded PRNG (no Math.random, no external URLs).
 * - Synthesizes crisp procedural gallery canvases for "thumb" (<= 256px), "large" (<= 1024px 1K),
 *   and video "poster" frames, plus real playable offline looping WebM videos via Canvas+MediaRecorder
 *   when supported in the browser.
 */

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface DemoPalette {
  name: string;
  skyTop: string;
  skyBottom: string;
  accent: string;
  foreground: string;
  motif: "sunset" | "blossom" | "coast" | "mountain" | "starry" | "botanical";
}

const DEMO_PALETTES: readonly DemoPalette[] = [
  {
    name: "Sunset",
    skyTop: "#4B3B6B",
    skyBottom: "#F6A58A",
    accent: "#FFE29A",
    foreground: "#2B223C",
    motif: "sunset",
  },
  {
    name: "Blossom",
    skyTop: "#FCE1EC",
    skyBottom: "#FFF5F8",
    accent: "#E86A8A",
    foreground: "#8C5868",
    motif: "blossom",
  },
  {
    name: "Coast",
    skyTop: "#6BB7D8",
    skyBottom: "#DDF2F8",
    accent: "#F8D28B",
    foreground: "#2A6A84",
    motif: "coast",
  },
  {
    name: "Mountain",
    skyTop: "#89A4C7",
    skyBottom: "#F3E5D8",
    accent: "#E39F7B",
    foreground: "#3D4F68",
    motif: "mountain",
  },
  {
    name: "Starry",
    skyTop: "#1A2246",
    skyBottom: "#384B7A",
    accent: "#FCE38A",
    foreground: "#121833",
    motif: "starry",
  },
  {
    name: "Botanical",
    skyTop: "#DCEAD6",
    skyBottom: "#F7F4EA",
    accent: "#C86D88",
    foreground: "#476B53",
    motif: "botanical",
  },
];

const DEMO_PHOTO_DIMENSIONS: ReadonlyArray<[number, number]> = [
  [3024, 4032], // 3:4 portrait
  [4032, 3024], // 4:3 landscape
  [3000, 3000], // 1:1 square
  [3840, 2160], // 16:9 wide landscape
  [2400, 3600], // 2:3 tall portrait
  [3600, 2400], // 3:2 classic landscape
];

const DEMO_CAPTIONS: ReadonlyArray<{ en: string; ar: string }> = [
  { en: "Golden afternoon by the sea", ar: "عصر ذهبي على شاطئ البحر" },
  { en: "Spring cherry blossoms in bloom", ar: "أزهار الكرز المتفتحة في الربيع" },
  { en: "Warm coffee & quiet rain", ar: "قهوة دافئة ومطر هادئ" },
  { en: "Evening lanterns along the garden path", ar: "فوانيس المساء على ممر الحديقة" },
  { en: "Starlight over the quiet valley", ar: "ضوء النجوم فوق الوادي الهادئ" },
  { en: "Morning sunlight through the window", ar: "شمس الصباح من خلف النافذة" },
  { en: "Our favorite coastal walk", ar: "نزهتنا المفضلة على الساحل" },
  { en: "Footprints in the soft warm sand", ar: "خطوات على الرمال الدافئة" },
  { en: "A little picnic beneath the trees", ar: "نزهة لطيفة تحت الأشجار" },
  { en: "City lights after sunset", ar: "أضواء المدينة بعد الغروب" },
];

const DEMO_VIDEO_CAPTIONS: ReadonlyArray<{ en: string; ar: string }> = [
  { en: "Waves rolling onto the evening shore", ar: "أمواج هادئة على الشاطئ المسائي" },
  { en: "Drifting petals in the spring breeze", ar: "بتلات تتطاير في نسيم الربيع" },
  { en: "Lantern glow in the twilight garden", ar: "توهج الفوانيس في حديقة الغسق" },
  { en: "Raindrops dancing on glass", ar: "قطرات المطر تتراقص على الزجاج" },
  { en: "Our feature memory reel", ar: "فيلم ذكرياتنا المميز" },
];

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Precompute one deterministic BlurHash per palette so generating 500 artworks stays < 3 ms
const PALETTE_BLURHASH_CACHE = new Map<string, string>();

function getDeterministicPaletteBlurHash(palette: DemoPalette, variantIdx: number): string {
  const cacheKey = `${palette.name}_${variantIdx % 4}`;
  const cached = PALETTE_BLURHASH_CACHE.get(cacheKey);
  if (cached) return cached;

  const w = 12;
  const h = 9;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const top = parseHexRgb(palette.skyTop);
  const bot = parseHexRgb(palette.skyBottom);
  const acc = parseHexRgb(palette.accent);
  const fg = parseHexRgb(palette.foreground);

  const sunX = 0.25 + (variantIdx % 4) * 0.17;
  const sunY = 0.28 + (variantIdx % 2) * 0.14;

  for (let y = 0; y < h; y += 1) {
    const ty = y / (h - 1);
    for (let x = 0; x < w; x += 1) {
      const tx = x / (w - 1);
      let r = top[0] * (1 - ty) + bot[0] * ty;
      let g = top[1] * (1 - ty) + bot[1] * ty;
      let b = top[2] * (1 - ty) + bot[2] * ty;

      // Foreground band
      if (ty > 0.68) {
        const mix = (ty - 0.68) / 0.32;
        r = r * (1 - mix) + fg[0] * mix;
        g = g * (1 - mix) + fg[1] * mix;
        b = b * (1 - mix) + fg[2] * mix;
      }

      // Accent sun/blossom glow
      const d = Math.hypot(tx - sunX, ty - sunY);
      if (d < 0.28) {
        const glow = 1 - d / 0.28;
        r = r * (1 - glow * 0.75) + acc[0] * glow * 0.75;
        g = g * (1 - glow * 0.75) + acc[1] * glow * 0.75;
        b = b * (1 - glow * 0.75) + acc[2] * glow * 0.75;
      }

      const idx = (y * w + x) * 4;
      pixels[idx] = Math.round(r);
      pixels[idx + 1] = Math.round(g);
      pixels[idx + 2] = Math.round(b);
      pixels[idx + 3] = 255;
    }
  }

  const hash = encodeBlurHash(pixels, w, h, 4, 3);
  PALETTE_BLURHASH_CACHE.set(cacheKey, hash);
  return hash;
}

/**
 * Generates deterministic, schema-valid `MuseumArtwork[]` covering a generated `MuseumLayout`'s
 * image slots, video slots, and cinemaScreen slot (when present).
 * Showcases portrait, landscape, and square ratios as well as all 6 frame styles.
 */
export function generateDemoArtworksForLayout(
  layout: MuseumLayout,
  options?: { useThemeDefaultFrames?: boolean },
): MuseumArtwork[] {
  const seedStr = `${layout.generation.seed}:${layout.generation.inputs.photoCount}:${layout.generation.inputs.videoCount}`;
  const rng = mulberry32(hashSeed(seedStr));

  const imageSlots = layout.slots.filter((s) => s.kind === "image");
  const videoSlots = layout.slots.filter(
    (s) => s.kind === "video" && s.special !== "cinemaScreen",
  );
  const cinemaSlot = layout.slots.find((s) => s.special === "cinemaScreen") ?? null;

  const targetPhotos = Math.min(imageSlots.length, layout.generation.inputs.photoCount);
  const targetVideos = layout.generation.inputs.videosEnabled
    ? Math.min(videoSlots.length, layout.generation.inputs.videoCount)
    : 0;

  const artworks: MuseumArtwork[] = [];

  for (let i = 0; i < targetPhotos; i += 1) {
    const slot = imageSlots[i]!;
    const [w, h] = DEMO_PHOTO_DIMENSIONS[i % DEMO_PHOTO_DIMENSIONS.length]!;
    const palette = DEMO_PALETTES[i % DEMO_PALETTES.length]!;
    const frameKey = ALL_FRAME_STYLE_KEYS[i % ALL_FRAME_STYLE_KEYS.length]!;
    const frameDef = FRAME_STYLE_CATALOG[frameKey];
    const captionTemplate = DEMO_CAPTIONS[i % DEMO_CAPTIONS.length]!;

    // Leave some artworks with omitted frameStyleId (uses theme default) and a few without takenAt
    // to exercise theme defaults and missing-metadata graceful presentation.
    const useThemeDefault = Boolean(options?.useThemeDefaultFrames) || (i > 5 && i % 7 === 0);
    const includeDate = i % 5 !== 4;
    const year = 2022 + (i % 4);
    const month = String(1 + ((i + Math.floor(rng() * 12)) % 12)).padStart(2, "0");
    const day = String(1 + (i % 27)).padStart(2, "0");

    const thumbScale = 400 / Math.max(w, h);
    const wallScale = 1024 / Math.max(w, h);
    const largeScale = 2048 / Math.max(w, h);

    artworks.push({
      id: `art_img_${i + 1}`,
      slotId: slot.id,
      media: {
        mediaId: `m_img_${i + 1}`,
        kind: "image",
        width: w,
        height: h,
        blurhash: getDeterministicPaletteBlurHash(palette, i),
        variants: [
          {
            key: "thumb",
            width: Math.max(1, Math.round(w * thumbScale)),
            height: Math.max(1, Math.round(h * thumbScale)),
          },
          {
            key: "wall",
            width: Math.max(1, Math.round(w * wallScale)),
            height: Math.max(1, Math.round(h * wallScale)),
          },
          {
            key: "large",
            width: Math.max(1, Math.round(w * largeScale)),
            height: Math.max(1, Math.round(h * largeScale)),
          },
        ],
      },
      ...(useThemeDefault ? {} : { frameStyleId: frameDef.id }),
      caption: {
        en: `${captionTemplate.en} (#${i + 1})`,
        ar: `${captionTemplate.ar} (#${i + 1})`,
      },
      ...(includeDate ? { takenAt: `${year}-${month}-${day}` } : {}),
      ...(slot.special === "mainHall" ? { isFavorite: true } : {}),
      order: i,
    });
  }

  for (let i = 0; i < targetVideos; i += 1) {
    const slot = videoSlots[i]!;
    const palette = DEMO_PALETTES[(i + 2) % DEMO_PALETTES.length]!;
    const captionTemplate = DEMO_VIDEO_CAPTIONS[i % DEMO_VIDEO_CAPTIONS.length]!;

    artworks.push({
      id: `art_vid_${i + 1}`,
      slotId: slot.id,
      media: {
        mediaId: `m_vid_${i + 1}`,
        kind: "video",
        width: 1280,
        height: 720,
        blurhash: getDeterministicPaletteBlurHash(palette, i + 1),
        durationSec: 6,
        posterMediaId: `m_vid_poster_${i + 1}`,
        variants: [
          { key: "poster", width: 640, height: 360 },
          { key: "video720", width: 1280, height: 720 },
        ],
      },
      frameStyleId: "frame_thin_modern",
      caption: {
        en: `${captionTemplate.en} (Clip ${i + 1})`,
        ar: `${captionTemplate.ar} (مقطع ${i + 1})`,
      },
      takenAt: `2025-0${1 + (i % 9)}-14`,
      order: targetPhotos + i,
    });
  }

  if (cinemaSlot && targetVideos > 0) {
    const palette = DEMO_PALETTES[4]!; // Starry cinema reel
    artworks.push({
      id: "art_cinema_feature",
      slotId: cinemaSlot.id,
      media: {
        mediaId: "m_cinema_feature",
        kind: "video",
        width: 1920,
        height: 1080,
        blurhash: getDeterministicPaletteBlurHash(palette, 3),
        durationSec: 8,
        posterMediaId: "m_cinema_poster",
        variants: [
          { key: "poster", width: 960, height: 540 },
          { key: "video720", width: 1280, height: 720 },
        ],
      },
      frameStyleId: "frame_none",
      caption: {
        en: "Cinema Feature — Our Memories Reel",
        ar: "العرض السينمائي — شريط ذكرياتنا",
      },
      takenAt: "2025-06-21",
      isFavorite: true,
      order: targetPhotos + targetVideos,
    });
  }

  return artworks;
}

/**
 * Renders a crisp, deterministic gallery painting onto an HTMLCanvasElement at the requested
 * resolution (`thumb` <= 400px, `wall` <= 1024px, or `full1k` <= 2048px) for offline progressive texture streaming.
 */
export function renderProceduralArtworkCanvas(
  artwork: MuseumArtwork,
  tier: "thumb" | "wall" | "full1k" | "poster",
  maxFullDim = 2048,
): HTMLCanvasElement {
  const maxDim =
    tier === "thumb"
      ? 400
      : tier === "wall"
        ? Math.min(1024, Math.max(256, maxFullDim))
        : tier === "poster"
          ? 512
          : Math.max(256, maxFullDim);
  const aspect = artwork.media.width / Math.max(1, artwork.media.height);
  const width = aspect >= 1 ? maxDim : Math.max(64, Math.round(maxDim * aspect));
  const height = aspect >= 1 ? Math.max(64, Math.round(maxDim / aspect)) : maxDim;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const seed = hashSeed(artwork.id);
  const rng = mulberry32(seed);
  const paletteIdx = (artwork.order ?? seed) % DEMO_PALETTES.length;
  const palette = DEMO_PALETTES[Math.abs(paletteIdx)]!;

  // Background sky gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.65, palette.skyBottom);
  grad.addColorStop(1, palette.foreground);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Sun / moon / focal bloom
  const cx = width * (0.28 + rng() * 0.44);
  const cy = height * (0.26 + rng() * 0.2);
  const sunR = Math.min(width, height) * (0.13 + rng() * 0.08);
  const glow = ctx.createRadialGradient(cx, cy, sunR * 0.15, cx, cy, sunR * 2.1);
  glow.addColorStop(0, palette.accent);
  glow.addColorStop(0.45, `${palette.accent}99`);
  glow.addColorStop(1, `${palette.accent}00`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, sunR * 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(cx, cy, sunR * 0.72, 0, Math.PI * 2);
  ctx.fill();

  // Layered rolling hills / horizon silhouette
  for (let layer = 0; layer < 3; layer += 1) {
    const baseY = height * (0.58 + layer * 0.13);
    ctx.fillStyle = layer === 2 ? palette.foreground : layer === 1 ? `${palette.foreground}CC` : `${palette.foreground}77`;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, baseY);
    const freq = 2.2 + layer * 1.1;
    const phase = rng() * Math.PI * 2;
    const amp = height * (0.065 - layer * 0.012);
    for (let x = 0; x <= width; x += Math.max(8, Math.floor(width / 24))) {
      const y = baseY + Math.sin((x / width) * Math.PI * freq + phase) * amp;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
  }

  // Detail motifs (stars, petals, crisp gallery lines) — richer detail at wall & sharp tiers
  const detailCount = tier === "full1k" ? 56 : tier === "wall" ? 36 : tier === "poster" ? 20 : 12;
  ctx.fillStyle = palette.accent;
  for (let i = 0; i < detailCount; i += 1) {
    const px = rng() * width;
    const py = rng() * height * 0.65;
    const pr = Math.max(1.2, Math.min(width, height) * (0.004 + rng() * 0.01));
    ctx.globalAlpha = 0.5 + rng() * 0.45;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Fine architectural gallery border & botanical linework so sharpness differences are visibly crisp
  if (tier === "wall" || tier === "full1k") {
    const inset = Math.round(Math.min(width, height) * 0.045);
    ctx.strokeStyle = "rgba(255, 250, 242, 0.42)";
    ctx.lineWidth = Math.max(1, Math.round(Math.min(width, height) * 0.0022));
    ctx.strokeRect(inset, inset, width - inset * 2, height - inset * 2);
  }

  // Video poster play badge overlay so distant posters clearly indicate motion memories
  if (tier === "poster") {
    const r = Math.min(width, height) * 0.12;
    ctx.fillStyle = "rgba(25, 18, 32, 0.58)";
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 0.5, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFF8FA";
    ctx.beginPath();
    ctx.moveTo(width * 0.5 - r * 0.3, height * 0.5 - r * 0.42);
    ctx.lineTo(width * 0.5 + r * 0.48, height * 0.5);
    ctx.lineTo(width * 0.5 - r * 0.3, height * 0.5 + r * 0.42);
    ctx.closePath();
    ctx.fill();
  }

  return canvas;
}

/**
 * Generates a real, self-contained looping WebM/MP4 Blob URL for an offline demo video
 * using an offscreen canvas + MediaRecorder (zero external URLs, zero paid services).
 * Falls back cleanly to null if MediaRecorder is unavailable (e.g., jsdom or unsupported browser).
 */
export async function createProceduralVideoBlobUrl(
  artwork: MuseumArtwork,
  signal?: AbortSignal,
): Promise<string | null> {
  if (
    typeof document === "undefined" ||
    typeof MediaRecorder === "undefined" ||
    typeof HTMLCanvasElement === "undefined"
  ) {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.captureStream !== "function") {
    return null;
  }

  const mimeCandidates = [
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) return null;

  const seed = hashSeed(artwork.id);
  const palette = DEMO_PALETTES[Math.abs(artwork.order ?? seed) % DEMO_PALETTES.length]!;
  const isCinema = artwork.id === "art_cinema_feature";

  return new Promise<string | null>((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const stream = canvas.captureStream(15);
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 250_000 });
    } catch {
      for (const t of stream.getTracks()) t.stop();
      resolve(null);
      return;
    }

    const chunks: Blob[] = [];
    let frame = 0;
    const totalFrames = 18; // ~1.2s smooth looping motion clip
    let timerId = 0;
    let settled = false;

    const cleanup = (url: string | null) => {
      if (settled) return;
      settled = true;
      window.clearInterval(timerId);
      for (const track of stream.getTracks()) track.stop();
      resolve(url);
    };

    const onAbort = () => {
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // Ignore stop errors
      }
      cleanup(null);
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      cleanup(null);
    };
    recorder.onstop = () => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted || chunks.length === 0) {
        cleanup(null);
        return;
      }
      const blob = new Blob(chunks, { type: mimeType });
      cleanup(URL.createObjectURL(blob));
    };

    const drawFrame = () => {
      const t = (frame / totalFrames) * Math.PI * 2;
      const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      g.addColorStop(0, palette.skyTop);
      g.addColorStop(0.68, palette.skyBottom);
      g.addColorStop(1, palette.foreground);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Animated sun/moon & drifting petals/waves
      const orbX = canvas.width * (0.5 + 0.18 * Math.cos(t));
      const orbY = canvas.height * (0.34 + 0.06 * Math.sin(t));
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(orbX, orbY, isCinema ? 24 : 18, 0, Math.PI * 2);
      ctx.fill();

      // Animated ocean/hill wave
      ctx.fillStyle = palette.foreground;
      ctx.beginPath();
      ctx.moveTo(0, canvas.height);
      for (let x = 0; x <= canvas.width; x += 16) {
        const y = canvas.height * 0.68 + Math.sin(x * 0.04 + t) * 10;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(canvas.width, canvas.height);
      ctx.closePath();
      ctx.fill();

      // Floating glowing sparkles
      for (let i = 0; i < 8; i += 1) {
        const sx = ((i * 43 + frame * 11) % canvas.width);
        const sy = 24 + ((i * 29 + Math.round(Math.sin(t + i) * 14)) % 95);
        ctx.fillStyle = "rgba(255, 248, 232, 0.85)";
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawFrame();
    recorder.start();
    timerId = window.setInterval(() => {
      frame += 1;
      drawFrame();
      if (frame >= totalFrames) {
        window.clearInterval(timerId);
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      }
    }, 55);
  });
}
