/**
 * Pure zero-dependency BlurHash decoder & encoder (standard Base83 + 2D DCT).
 * Used to render lightweight placeholder textures when artworks are far away
 * without retaining full-resolution GPU textures.
 */

const DIGIT_CHARS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~";

const DIGIT_LOOKUP = new Map<string, number>();
for (let i = 0; i < DIGIT_CHARS.length; i += 1) {
  DIGIT_LOOKUP.set(DIGIT_CHARS[i]!, i);
}

function decode83(str: string, start: number, end: number): number {
  let value = 0;
  for (let i = start; i < end; i += 1) {
    const ch = str[i];
    const digit = ch !== undefined ? DIGIT_LOOKUP.get(ch) : undefined;
    if (digit === undefined) return -1;
    value = value * 83 + digit;
  }
  return value;
}

function encode83(value: number, length: number): string {
  let result = "";
  const clamped = Math.max(0, Math.floor(value));
  for (let i = 1; i <= length; i += 1) {
    const digit = Math.floor(clamped / 83 ** (length - i)) % 83;
    result += DIGIT_CHARS[digit] ?? "0";
  }
  return result;
}

function sRGBToLinear(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function linearToSRGB(value: number): number {
  const v = Math.max(0, Math.min(1, value));
  if (v <= 0.0031308) {
    return Math.round(v * 12.92 * 255 + 0.5);
  }
  return Math.round((1.055 * v ** (1 / 2.4) - 0.055) * 255 + 0.5);
}

function signPow(val: number, exp: number): number {
  return Math.sign(val) * Math.abs(val) ** exp;
}

function decodeDC(value: number): [number, number, number] {
  const r = value >> 16;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return [sRGBToLinear(r), sRGBToLinear(g), sRGBToLinear(b)];
}

function decodeAC(value: number, maximumValue: number): [number, number, number] {
  const quantR = Math.floor(value / (19 * 19));
  const quantG = Math.floor(value / 19) % 19;
  const quantB = value % 19;
  return [
    signPow((quantR - 9) / 9, 2.0) * maximumValue,
    signPow((quantG - 9) / 9, 2.0) * maximumValue,
    signPow((quantB - 9) / 9, 2.0) * maximumValue,
  ];
}

function encodeDC(r: number, g: number, b: number): number {
  return (linearToSRGB(r) << 16) + (linearToSRGB(g) << 8) + linearToSRGB(b);
}

function encodeAC(r: number, g: number, b: number, maximumValue: number): number {
  const quantR = Math.max(
    0,
    Math.min(18, Math.floor(signPow(r / maximumValue, 0.5) * 9 + 9.5)),
  );
  const quantG = Math.max(
    0,
    Math.min(18, Math.floor(signPow(g / maximumValue, 0.5) * 9 + 9.5)),
  );
  const quantB = Math.max(
    0,
    Math.min(18, Math.floor(signPow(b / maximumValue, 0.5) * 9 + 9.5)),
  );
  return quantR * 19 * 19 + quantG * 19 + quantB;
}

/**
 * Checks whether a BlurHash string has valid structure, length, and Base83 characters.
 */
export function isValidBlurHash(blurhash: string | undefined | null): blurhash is string {
  if (!blurhash || blurhash.length < 6) return false;
  const sizeFlag = decode83(blurhash, 0, 1);
  if (sizeFlag < 0) return false;
  const numY = Math.floor(sizeFlag / 9) + 1;
  const numX = (sizeFlag % 9) + 1;
  if (blurhash.length !== 4 + 2 * numX * numY) return false;
  for (let i = 1; i < blurhash.length; i += 1) {
    if (!DIGIT_LOOKUP.has(blurhash[i]!)) return false;
  }
  return true;
}

/**
 * Extracts the average DC RGB hex color from a BlurHash (or a warm gallery fallback).
 * Used for instanced distant artwork color backings without per-artwork GPU textures.
 */
export function blurHashAverageHex(
  blurhash: string | undefined | null,
  fallbackHex = "#E8D2DA",
): string {
  if (!isValidBlurHash(blurhash)) return fallbackHex;
  const dcVal = decode83(blurhash, 2, 6);
  if (dcVal < 0) return fallbackHex;
  const r = (dcVal >> 16) & 255;
  const g = (dcVal >> 8) & 255;
  const b = dcVal & 255;
  return (
    "#" +
    r.toString(16).padStart(2, "0") +
    g.toString(16).padStart(2, "0") +
    b.toString(16).padStart(2, "0")
  );
}

/**
 * Generates a soft deterministic RGBA gradient fallback when BlurHash is missing/invalid.
 */
export function createFallbackPlaceholderPixels(
  width: number,
  height: number,
  seedHex = "#E8D2DA",
): Uint8ClampedArray<ArrayBuffer> {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const clean = seedHex.replace(/^#/, "");
  const parsed = Number.parseInt(clean.length === 6 ? clean : "E8D2DA", 16);
  const baseR = (parsed >> 16) & 255;
  const baseG = (parsed >> 8) & 255;
  const baseB = parsed & 255;

  const pixels = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  for (let y = 0; y < h; y += 1) {
    const ny = h > 1 ? y / (h - 1) : 0.5;
    for (let x = 0; x < w; x += 1) {
      const nx = w > 1 ? x / (w - 1) : 0.5;
      const shade = 0.88 + 0.2 * (1 - Math.hypot(nx - 0.5, ny - 0.45));
      const idx = (y * w + x) * 4;
      pixels[idx] = Math.max(0, Math.min(255, Math.round(baseR * shade)));
      pixels[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG * shade)));
      pixels[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB * shade)));
      pixels[idx + 3] = 255;
    }
  }
  return pixels;
}

/**
 * Decodes a BlurHash string into RGBA pixel data (`width * height * 4`).
 * Falls back gracefully to a soft gallery gradient if the BlurHash is missing or invalid.
 */
export function decodeBlurHash(
  blurhash: string | undefined | null,
  width: number,
  height: number,
  punch = 1,
  fallbackHex = "#E8D2DA",
): Uint8ClampedArray<ArrayBuffer> {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (!isValidBlurHash(blurhash)) {
    return createFallbackPlaceholderPixels(w, h, fallbackHex);
  }

  const sizeFlag = decode83(blurhash, 0, 1);
  const numY = Math.floor(sizeFlag / 9) + 1;
  const numX = (sizeFlag % 9) + 1;

  const quantisedMaximumValue = decode83(blurhash, 1, 2);
  const maximumValue = ((quantisedMaximumValue + 1) / 166) * Math.max(0.1, punch);

  const colors: Array<[number, number, number]> = new Array(numX * numY);
  colors[0] = decodeDC(decode83(blurhash, 2, 6));
  for (let i = 1; i < colors.length; i += 1) {
    colors[i] = decodeAC(decode83(blurhash, 4 + i * 2, 6 + i * 2), maximumValue);
  }

  // Precompute cosine tables so decoding 24x24 stays well under 0.2 ms
  const cosX = new Float32Array(w * numX);
  for (let x = 0; x < w; x += 1) {
    const px = (Math.PI * x) / w;
    for (let i = 0; i < numX; i += 1) {
      cosX[x * numX + i] = Math.cos(px * i);
    }
  }
  const cosY = new Float32Array(h * numY);
  for (let y = 0; y < h; y += 1) {
    const py = (Math.PI * y) / h;
    for (let j = 0; j < numY; j += 1) {
      cosY[y * numY + j] = Math.cos(py * j);
    }
  }

  const pixels = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  for (let y = 0; y < h; y += 1) {
    const yOff = y * numY;
    for (let x = 0; x < w; x += 1) {
      const xOff = x * numX;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < numY; j += 1) {
        const cy = cosY[yOff + j]!;
        const rowOff = j * numX;
        for (let i = 0; i < numX; i += 1) {
          const basis = cosX[xOff + i]! * cy;
          const col = colors[rowOff + i]!;
          r += col[0] * basis;
          g += col[1] * basis;
          b += col[2] * basis;
        }
      }
      const idx = (y * w + x) * 4;
      pixels[idx] = linearToSRGB(r);
      pixels[idx + 1] = linearToSRGB(g);
      pixels[idx + 2] = linearToSRGB(b);
      pixels[idx + 3] = 255;
    }
  }

  return pixels;
}

/**
 * Encodes a small RGBA image buffer into a valid BlurHash string.
 * Used for deterministic offline demo fixtures and automated tests.
 */
export function encodeBlurHash(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  componentX = 4,
  componentY = 3,
): string {
  const cx = Math.max(1, Math.min(9, Math.floor(componentX)));
  const cy = Math.max(1, Math.min(9, Math.floor(componentY)));
  const factors: Array<[number, number, number]> = [];

  for (let j = 0; j < cy; j += 1) {
    for (let i = 0; i < cx; i += 1) {
      const normalisation = i === 0 && j === 0 ? 1 : 2;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = 0; y < height; y += 1) {
        const cosJ = Math.cos((Math.PI * j * y) / height);
        for (let x = 0; x < width; x += 1) {
          const basis = normalisation * Math.cos((Math.PI * i * x) / width) * cosJ;
          const idx = (y * width + x) * 4;
          r += basis * sRGBToLinear(pixels[idx] ?? 0);
          g += basis * sRGBToLinear(pixels[idx + 1] ?? 0);
          b += basis * sRGBToLinear(pixels[idx + 2] ?? 0);
        }
      }
      const scale = 1 / (width * height);
      factors.push([r * scale, g * scale, b * scale]);
    }
  }

  const dc = factors[0]!;
  const ac = factors.slice(1);
  let hash = encode83(cx - 1 + (cy - 1) * 9, 1);

  let maximumValue = 1;
  if (ac.length > 0) {
    let actualMax = 0;
    for (const [r, g, b] of ac) {
      actualMax = Math.max(actualMax, Math.abs(r), Math.abs(g), Math.abs(b));
    }
    const quantisedMax = Math.max(0, Math.min(82, Math.floor(actualMax * 166 - 0.5)));
    maximumValue = (quantisedMax + 1) / 166;
    hash += encode83(quantisedMax, 1);
  } else {
    hash += encode83(0, 1);
  }

  hash += encode83(encodeDC(dc[0], dc[1], dc[2]), 4);
  for (const [r, g, b] of ac) {
    hash += encode83(encodeAC(r, g, b, maximumValue), 2);
  }

  return hash;
}
