/**
 * Web-Standard cryptographic utilities for Phase 5 (works identically in Node 22+ and Cloudflare Workers).
 *
 * Security invariants:
 * - Owner tokens: 256-bit cryptographically random (`om_own_<64 hex>`), stored only as SHA-256 hash.
 * - Guest share tokens: 160-bit cryptographically random (`om_sh_<40 hex>`, >= 128 bits), stored only as SHA-256 hash.
 * - Object keys: unpredictable 96-bit random suffix (`obj_<museumId>_<variant>_<24 hex>`).
 * - Passcodes: PBKDF2-SHA256 with random 16-byte salt + constant-time verification.
 * - Signed URLs / upload & download tokens: HMAC-SHA256 with mandatory expiry timestamp.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const PBKDF2_ITERATIONS = 10_000;

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(str: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function generateOwnerToken(): string {
  // 32 random bytes = 256 bits entropy
  return `om_own_${bytesToHex(randomBytes(32))}`;
}

export function generateShareToken(): string {
  // 20 random bytes = 160 bits entropy (strictly >= 128 bits)
  return `om_sh_${bytesToHex(randomBytes(20))}`;
}

export function generateId(prefix: string, byteLen = 12): string {
  return `${prefix}_${bytesToHex(randomBytes(byteLen))}`;
}

export function generateObjectKey(museumId: string, variant: string): string {
  const safeMuseum = museumId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  const safeVar = variant.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
  return `obj_${safeMuseum}_${safeVar}_${bytesToHex(randomBytes(12))}`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? textEncoder.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(data));
  return bytesToHex(new Uint8Array(digest));
}

export function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = textEncoder.encode(a);
  const bBytes = textEncoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function hashPasscode(passcode: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(textEncoder.encode(passcode)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
    },
    key,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function verifyPasscode(passcode: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2]!;
  const expectedHex = parts[3]!;
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 500_000) return false;
  const salt = hexToBytes(saltHex);
  if (!salt || salt.length < 8) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(textEncoder.encode(passcode)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      iterations,
    },
    key,
    256,
  );
  const actualHex = bytesToHex(new Uint8Array(bits));
  return constantTimeEqual(actualHex, expectedHex);
}

async function importHmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(textEncoder.encode(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signTokenPayload(
  secret: string,
  payload: Record<string, unknown> & { exp: number },
): Promise<string> {
  const payloadBytes = textEncoder.encode(JSON.stringify(payload));
  const payloadB64 = base64UrlEncode(payloadBytes);
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    toArrayBuffer(textEncoder.encode(payloadB64)),
  );
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifyTokenPayload<T extends { exp: number }>(
  secret: string,
  token: string,
  nowMs = Date.now(),
): Promise<{ ok: true; payload: T } | { ok: false; reason: "malformed" | "invalid_sig" | "expired" }> {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) {
    return { ok: false, reason: "malformed" };
  }
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!payloadB64 || !sigB64) {
    return { ok: false, reason: "malformed" };
  }

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign(
    "HMAC",
    key,
    toArrayBuffer(textEncoder.encode(payloadB64)),
  );
  const expectedSigB64 = base64UrlEncode(new Uint8Array(expectedSigBuf));
  if (!constantTimeEqual(sigB64, expectedSigB64)) {
    return { ok: false, reason: "invalid_sig" };
  }

  const decodedBytes = base64UrlDecode(payloadB64);
  if (!decodedBytes) return { ok: false, reason: "malformed" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(textDecoder.decode(decodedBytes));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!parsed || typeof parsed !== "object" || typeof (parsed as { exp?: unknown }).exp !== "number") {
    return { ok: false, reason: "malformed" };
  }
  if ((parsed as { exp: number }).exp <= nowMs) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, payload: parsed as T };
}
