/**
 * Zero-dependency Web Crypto AWS Signature Version 4 (SigV4) signer for S3-compatible
 * object storage gateways (specifically Hugging Face Storage Buckets `https://<namespace>.s3.hf.co`).
 *
 * Strictly obeys Hugging Face S3 Gateway rules (`https://huggingface.co/docs/hub/en/storage-buckets-s3`):
 * - Region `us-east-1`, service `s3`, path-style addressing (`/<bucket>/<key>`).
 * - Never uses `aws-chunked` trailing CRC32 checksums.
 * - Uses `UNSIGNED-PAYLOAD` for binary streaming puts or exact SHA-256 hex for XML control payloads.
 * - Validates Hugging Face Storage Bucket object key constraints so invalid keys are rejected early.
 */

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

export interface SignS3RequestParams {
  method: "GET" | "HEAD" | "PUT" | "POST" | "DELETE";
  url: URL;
  credentials: S3Credentials;
  headers?: Record<string, string>;
  /** Pass exact payload bytes to compute SHA-256, or omit/`"UNSIGNED-PAYLOAD"` for binary streaming. */
  payloadHashHex?: string;
  payloadBytes?: Uint8Array;
  now?: Date;
}

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return toHex(digest);
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const keyBuf = new Uint8Array(keyBytes.byteLength);
  keyBuf.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBuf,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return new Uint8Array(sig);
}

/** RFC 3986 strict URI encoding required by AWS SigV4 canonical query/path rules. */
export function uriEncodeRfc3986(input: string, encodeSlash = true): string {
  let out = "";
  const bytes = encoder.encode(input);
  for (let i = 0; i < bytes.length; i += 1) {
    const ch = bytes[i]!;
    const isUnreserved =
      (ch >= 0x41 && ch <= 0x5a) || // A-Z
      (ch >= 0x61 && ch <= 0x7a) || // a-z
      (ch >= 0x30 && ch <= 0x39) || // 0-9
      ch === 0x2d || // -
      ch === 0x5f || // _
      ch === 0x2e || // .
      ch === 0x7e; // ~
    if (isUnreserved || (!encodeSlash && ch === 0x2f)) {
      out += String.fromCharCode(ch);
    } else {
      out += `%${ch.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return out;
}

/**
 * Validates object keys against Hugging Face Storage Bucket key naming rules:
 * Must NOT start/end with `/`, contain `//`, `../`, leading `./`, trailing `..`, `\`, or `\0`.
 */
export function assertValidHfObjectKey(key: string): void {
  if (
    !key ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.includes("//") ||
    key.includes("../") ||
    key.startsWith("./") ||
    key.endsWith("..") ||
    key.includes("\\") ||
    key.includes("\0")
  ) {
    throw new Error(`Invalid Hugging Face Storage Bucket object key: "${key.slice(0, 64)}"`);
  }
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString(); // YYYY-MM-DDTHH:MM:SS.sssZ
  const dateStamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
  const amzDate = `${dateStamp}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  return { amzDate, dateStamp };
}

function buildCanonicalQuery(url: URL): string {
  const pairs: Array<[string, string]> = [];
  url.searchParams.forEach((value, key) => {
    pairs.push([uriEncodeRfc3986(key, true), uriEncodeRfc3986(value, true)]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

function buildCanonicalUri(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  return pathname
    .split("/")
    .map((seg) => uriEncodeRfc3986(decodeURIComponent(seg), true))
    .join("/");
}

/**
 * Produces signed HTTP headers (`Authorization`, `x-amz-date`, `x-amz-content-sha256`, plus caller headers)
 * for any S3 request against Hugging Face `https://<namespace>.s3.hf.co`.
 */
export async function signS3Request(params: SignS3RequestParams): Promise<Record<string, string>> {
  const region = params.credentials.region ?? "us-east-1";
  const service = "s3";
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());

  const payloadHash =
    params.payloadHashHex ??
    (params.payloadBytes ? await sha256HexBytes(params.payloadBytes) : "UNSIGNED-PAYLOAD");

  const canonicalHeadersMap = new Map<string, string>();
  canonicalHeadersMap.set("host", params.url.host.toLowerCase());
  canonicalHeadersMap.set("x-amz-content-sha256", payloadHash);
  canonicalHeadersMap.set("x-amz-date", amzDate);

  const outputHeaders: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };

  if (params.headers) {
    for (const [rawKey, rawValue] of Object.entries(params.headers)) {
      const lower = rawKey.toLowerCase().trim();
      const normalizedVal = rawValue.trim().replace(/\s+/g, " ");
      outputHeaders[rawKey] = normalizedVal;
      if (lower !== "authorization") {
        canonicalHeadersMap.set(lower, normalizedVal);
      }
    }
  }

  const sortedHeaderKeys = Array.from(canonicalHeadersMap.keys()).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${canonicalHeadersMap.get(k)!}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    params.method,
    buildCanonicalUri(params.url.pathname),
    buildCanonicalQuery(params.url),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const canonicalRequestHash = await sha256HexBytes(encoder.encode(canonicalRequest));
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join("\n");

  const kDate = await hmacSha256(encoder.encode(`AWS4${params.credentials.secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, "aws4_request");
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  outputHeaders["Authorization"] =
    `AWS4-HMAC-SHA256 Credential=${params.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return outputHeaders;
}
