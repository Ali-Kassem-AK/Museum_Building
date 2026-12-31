import {
  MuseumRealtimeTicketPayloadSchema,
  type MuseumRealtimeTicketPayload,
} from "./museumRealtime.js";

/**
 * Pure Web-Crypto HMAC-SHA256 signing & verification for Phase 6 short-lived
 * realtime room tickets and internal Worker-to-Worker revocation headers.
 *
 * Works identically in Cloudflare Workers and Node 22+ with zero Node-only or DOM-lib dependencies.
 * The secret NEVER leaves server-side Workers/Node environments.
 */

interface WebCryptoSubtleLike {
  importKey(
    format: "raw",
    keyData: Uint8Array,
    algorithm: { name: "HMAC"; hash: "SHA-256" },
    extractable: boolean,
    keyUsages: readonly ("sign" | "verify")[],
  ): Promise<unknown>;
  sign(algorithm: "HMAC", key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

interface WebCryptoLike {
  subtle: WebCryptoSubtleLike;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

function getWebCrypto(): WebCryptoLike {
  const c = (globalThis as unknown as { crypto?: WebCryptoLike }).crypto;
  if (!c || !c.subtle) {
    throw new Error("Web Crypto API is unavailable in this runtime");
  }
  return c;
}

function encodeUtf8(str: string): Uint8Array {
  const TE = (globalThis as unknown as { TextEncoder?: new () => { encode(s: string): Uint8Array } })
    .TextEncoder;
  if (TE) return new TE().encode(str);
  const out: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes: Uint8Array): string {
  const TD = (globalThis as unknown as { TextDecoder?: new () => { decode(b: Uint8Array): string } })
    .TextDecoder;
  if (TD) return new TD().decode(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

const B64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < B64URL_ALPHABET.length; i += 1) {
  B64URL_LOOKUP[B64URL_ALPHABET.charCodeAt(i)] = i;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out +=
      B64URL_ALPHABET[(n >> 18) & 63]! +
      B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]! +
      B64URL_ALPHABET[n & 63]!;
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = bytes[i]! << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63]! + B64URL_ALPHABET[(n >> 12) & 63]!;
  } else if (rem === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out +=
      B64URL_ALPHABET[(n >> 18) & 63]! +
      B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || input.length % 4 === 1) return null;
  const outLen = Math.floor((input.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let bitBuf = 0;
  let bitLen = 0;
  let outIdx = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    if (ch >= 128) return null;
    const val = B64URL_LOOKUP[ch]!;
    if (val < 0) return null;
    bitBuf = (bitBuf << 6) | val;
    bitLen += 6;
    if (bitLen >= 8) {
      bitLen -= 8;
      out[outIdx++] = (bitBuf >> bitLen) & 0xff;
    }
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function hmacSha256(secret: string, data: string): Promise<Uint8Array> {
  const wc = getWebCrypto();
  const key = await wc.subtle.importKey(
    "raw",
    encodeUtf8(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await wc.subtle.sign("HMAC", key, encodeUtf8(data));
  return new Uint8Array(sig);
}

export async function signMuseumRealtimeTicket(
  secret: string,
  payload: MuseumRealtimeTicketPayload,
): Promise<string> {
  const parsed = MuseumRealtimeTicketPayloadSchema.parse(payload);
  const encodedPayload = bytesToBase64Url(encodeUtf8(JSON.stringify(parsed)));
  const sig = await hmacSha256(secret, `om_rt_v1.${encodedPayload}`);
  return `v1.${encodedPayload}.${bytesToBase64Url(sig)}`;
}

export type VerifyRealtimeTicketResult =
  | { ok: true; payload: MuseumRealtimeTicketPayload }
  | { ok: false; reason: "malformed" | "invalid_signature" | "expired" };

export async function verifyMuseumRealtimeTicket(
  secret: string,
  ticket: string,
  nowMs: number = Date.now(),
): Promise<VerifyRealtimeTicketResult> {
  if (!secret || typeof ticket !== "string") {
    return { ok: false, reason: "malformed" };
  }
  const parts = ticket.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    return { ok: false, reason: "malformed" };
  }
  const [, encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { ok: false, reason: "malformed" };
  }
  const providedSig = base64UrlToBytes(encodedSig);
  if (!providedSig || providedSig.length !== 32) {
    return { ok: false, reason: "malformed" };
  }

  const expectedSig = await hmacSha256(secret, `om_rt_v1.${encodedPayload}`);
  if (!timingSafeEqualBytes(expectedSig, providedSig)) {
    return { ok: false, reason: "invalid_signature" };
  }

  const payloadBytes = base64UrlToBytes(encodedPayload);
  if (!payloadBytes) {
    return { ok: false, reason: "malformed" };
  }
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(decodeUtf8(payloadBytes));
  } catch {
    return { ok: false, reason: "malformed" };
  }

  const parsed = MuseumRealtimeTicketPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return { ok: false, reason: "malformed" };
  }
  if (parsed.data.exp <= nowMs) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, payload: parsed.data };
}

/**
 * Signs an internal server-to-server request (e.g. `our-museum-api` -> `our-museum-realtime`
 * guest eviction / museum room closure) with a short-lived HMAC-SHA256 header.
 */
export type InternalRealtimeAction =
  | "revoke_guest"
  | "revoke_grant"
  | "close_room"
  | "guestbook_added"
  | "guestbook_deleted"
  | "music_updated";

export async function signInternalRealtimeAuthHeader(
  secret: string,
  action: InternalRealtimeAction,
  museumId: string,
  nowMs: number = Date.now(),
): Promise<string> {
  const nonceBytes = new Uint8Array(8);
  getWebCrypto().getRandomValues(nonceBytes);
  const nonce = bytesToBase64Url(nonceBytes);
  const body = `${action}:${museumId}:${nowMs}:${nonce}`;
  const sig = await hmacSha256(secret, `om_rt_internal_v1.${body}`);
  return `v1.${nowMs}.${nonce}.${bytesToBase64Url(sig)}`;
}

export async function verifyInternalRealtimeAuthHeader(
  secret: string,
  header: string | null | undefined,
  expectedAction: InternalRealtimeAction,
  expectedMuseumId: string,
  nowMs: number = Date.now(),
  maxSkewMs = 60_000,
): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = header.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const [, tsRaw, nonce, sigB64] = parts;
  if (!tsRaw || !nonce || !sigB64) return false;
  const ts = Number(tsRaw);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > maxSkewMs) return false;
  const providedSig = base64UrlToBytes(sigB64);
  if (!providedSig || providedSig.length !== 32) return false;

  const body = `${expectedAction}:${expectedMuseumId}:${ts}:${nonce}`;
  const expectedSig = await hmacSha256(secret, `om_rt_internal_v1.${body}`);
  return timingSafeEqualBytes(expectedSig, providedSig);
}
