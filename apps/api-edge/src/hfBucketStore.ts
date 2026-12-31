import type {
  ListedPrivateObject,
  MultipartUploadedPart,
  ObjectDeletionBatchResult,
  PrivateObjectStore,
  StoredPrivateObject,
  StoredPrivateObjectStream,
} from "../../api/src/core/ports.js";
import {
  assertValidHfObjectKey,
  signS3Request,
  uriEncodeRfc3986,
  type S3Credentials,
} from "./s3SigV4.js";

/**
 * Hugging Face Storage Buckets S3-Compatible Private Object Store (`https://<namespace>.s3.hf.co`).
 *
 * Security & Streaming Design:
 * - Authenticates strictly server-side using AWS SigV4 with bucket-scoped `HFAK...` credentials
 *   stored in encrypted Cloudflare Worker Secrets (NEVER exposed to browsers).
 * - Uses path-style addressing (`https://<namespace>.s3.hf.co/<bucket>/<key>`) and `us-east-1`
 *   per official Hugging Face S3 compatibility docs.
 * - Handles `GetObject` HTTP `302` redirects to Hugging Face CDN edges (`us.aws.cdn.hf.co`)
 *   explicitly with `redirect: "manual"` and follows `Location` WITHOUT forwarding the S3
 *   `Authorization` header, forwarding only `Range` for zero-buffer `206 Partial Content` streaming.
 * - Supports native S3 Multipart (`CreateMultipartUpload`, `UploadPart`, `CompleteMultipartUpload`,
 *   `AbortMultipartUpload`), `HeadObject`, `ListObjectsV2`, and immediate permanent deletion.
 */

export interface HfBucketStoreConfig {
  namespace: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Optional custom S3 gateway origin override (defaults to `https://<namespace>.s3.hf.co`). */
  endpointOrigin?: string;
  /** Optional key prefix inside the bucket (defaults to `"media"` so objects live under `media/...`). */
  keyPrefix?: string;
  /** Injectable `fetch` implementation for deterministic unit/integration testing. */
  fetchImpl?: typeof fetch;
  /** Injectable clock for deterministic SigV4 testing. */
  nowFn?: () => Date;
}

const textEncoder = new TextEncoder();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function extractXmlTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = re.exec(xml);
  return m ? unescapeXml(m[1]!.trim()) : null;
}

function parseListObjectsV2Xml(xml: string, stripPrefix: string): {
  objects: ListedPrivateObject[];
  cursor?: string;
  truncated: boolean;
} {
  const objects: ListedPrivateObject[] = [];
  const blockRe = /<Contents>([\s\S]*?)<\/Contents>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(xml)) !== null) {
    const block = match[1]!;
    const rawKey = extractXmlTag(block, "Key");
    if (!rawKey) continue;
    const sizeStr = extractXmlTag(block, "Size");
    const sizeBytes = sizeStr ? Number(sizeStr) : undefined;
    const strippedKey =
      stripPrefix && rawKey.startsWith(stripPrefix) ? rawKey.slice(stripPrefix.length) : rawKey;
    objects.push({
      key: strippedKey,
      ...(typeof sizeBytes === "number" && Number.isFinite(sizeBytes) ? { sizeBytes } : {}),
    });
  }
  const truncated = (extractXmlTag(xml, "IsTruncated") ?? "").toLowerCase() === "true";
  const nextToken = extractXmlTag(xml, "NextContinuationToken") ?? undefined;
  return {
    objects,
    ...(truncated && nextToken ? { cursor: nextToken } : {}),
    truncated,
  };
}

function parseTotalSizeFromHeaders(headers: Headers): number {
  const contentRange = headers.get("content-range");
  if (contentRange) {
    const m = /\/(\d+)\s*$/.exec(contentRange);
    if (m) return Number(m[1]);
  }
  const len = headers.get("content-length");
  if (len) {
    const parsed = Number(len);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return 0;
}

export class HfBucketPrivateObjectStore implements PrivateObjectStore {
  public readonly backendKind = "hf-bucket" as const;
  private readonly namespace: string;
  private readonly bucketName: string;
  private readonly endpointOrigin: string;
  private readonly credentials: S3Credentials;
  private readonly keyPrefix: string;
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => Date;

  constructor(config: HfBucketStoreConfig) {
    const ns = config.namespace.trim();
    const bucket = config.bucketName.trim();
    if (!ns || !bucket) {
      throw new Error("HfBucketPrivateObjectStore requires non-empty namespace and bucketName.");
    }
    this.namespace = ns;
    this.bucketName = bucket;
    this.endpointOrigin = (
      config.endpointOrigin?.trim() || `https://${ns.toLowerCase()}.s3.hf.co`
    ).replace(/\/+$/, "");
    this.credentials = {
      accessKeyId: config.accessKeyId.trim(),
      secretAccessKey: config.secretAccessKey.trim(),
      region: "us-east-1",
    };
    const cleanedPrefix = (config.keyPrefix ?? "media").replace(/^\/+|\/+$/g, "");
    this.keyPrefix = cleanedPrefix ? `${cleanedPrefix}/` : "";
    this.fetchImpl = config.fetchImpl ?? ((input, init) => fetch(input, init));
    this.nowFn = config.nowFn ?? (() => new Date());
  }

  private fullKey(logicalKey: string): string {
    const normalized = logicalKey.replace(/^\/+/, "");
    const combined = `${this.keyPrefix}${normalized}`;
    assertValidHfObjectKey(combined);
    return combined;
  }

  private buildObjectUrl(logicalKey: string, query?: Record<string, string>): URL {
    const full = this.fullKey(logicalKey);
    const encodedPath = full
      .split("/")
      .map((seg) => uriEncodeRfc3986(seg, true))
      .join("/");
    const url = new URL(`${this.endpointOrigin}/${encodeURIComponent(this.bucketName)}/${encodedPath}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
    }
    return url;
  }

  private buildBucketUrl(query?: Record<string, string>): URL {
    const url = new URL(`${this.endpointOrigin}/${encodeURIComponent(this.bucketName)}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
    }
    return url;
  }

  /**
   * Executes a signed S3 request. For `GET` operations, handles Hugging Face's `302` CDN redirect
   * manually so the S3 `Authorization` header is NEVER leaked to the redirected CDN origin.
   */
  private async sendSigned(
    method: "GET" | "HEAD" | "PUT" | "POST" | "DELETE",
    url: URL,
    options: {
      headers?: Record<string, string>;
      body?: Uint8Array;
      signPayload?: boolean;
      followCdnRedirect?: boolean;
      rangeHeader?: string;
    } = {},
  ): Promise<Response> {
    const extraHeaders: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.rangeHeader) {
      extraHeaders["Range"] = options.rangeHeader;
    }
    const signedHeaders = await signS3Request({
      method,
      url,
      credentials: this.credentials,
      headers: extraHeaders,
      ...(options.signPayload && options.body
        ? { payloadBytes: options.body }
        : { payloadHashHex: "UNSIGNED-PAYLOAD" }),
      now: this.nowFn(),
    });

    const bodyCopy = options.body ? new Uint8Array(options.body) : undefined;
    const res = await this.fetchImpl(url.toString(), {
      method,
      headers: signedHeaders,
      ...(bodyCopy ? { body: bodyCopy } : {}),
      redirect: "manual",
    });

    if (
      options.followCdnRedirect &&
      (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308)
    ) {
      const location = res.headers.get("location");
      if (location) {
        try {
          await res.body?.cancel();
        } catch {
          // Ignore body cancel
        }
        const redirectUrl = new URL(location, url).toString();
        const cdnHeaders: Record<string, string> = {};
        if (options.rangeHeader) {
          cdnHeaders["Range"] = options.rangeHeader;
        }
        return this.fetchImpl(redirectUrl, {
          method,
          headers: cdnHeaders,
          redirect: "follow",
        });
      }
    }

    return res;
  }

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    const url = this.buildObjectUrl(key);
    const res = await this.sendSigned("PUT", url, {
      headers: { "Content-Type": mimeType },
      body: bytes,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket PUT failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const url = this.buildObjectUrl(key);
    const res = await this.sendSigned("GET", url, { followCdnRedirect: true });
    if (res.status === 404) return null;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket GET failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    const buf = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      mimeType: res.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  public async getObjectStream(
    key: string,
    range?: { offset: number; length: number },
  ): Promise<StoredPrivateObjectStream | null> {
    const url = this.buildObjectUrl(key);
    const rangeHeader =
      range && range.length > 0
        ? `bytes=${range.offset}-${range.offset + range.length - 1}`
        : undefined;
    const res = await this.sendSigned("GET", url, {
      followCdnRedirect: true,
      rangeHeader,
    });
    if (res.status === 404) return null;
    if (!res.ok && res.status !== 206) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket GET stream failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    if (!res.body) {
      const buf = new Uint8Array(await res.arrayBuffer());
      return {
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(buf);
            controller.close();
          },
        }),
        sizeBytes: buf.byteLength,
        mimeType: res.headers.get("content-type") ?? "application/octet-stream",
      };
    }
    return {
      stream: res.body as ReadableStream<Uint8Array>,
      sizeBytes: parseTotalSizeFromHeaders(res.headers),
      mimeType: res.headers.get("content-type") ?? "application/octet-stream",
    };
  }

  public async headObject(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null> {
    const url = this.buildObjectUrl(key);
    const res = await this.sendSigned("HEAD", url, { followCdnRedirect: false });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`HF bucket HEAD failed (${res.status})`);
    }
    const len = Number(res.headers.get("content-length") ?? "0");
    return {
      sizeBytes: Number.isFinite(len) && len >= 0 ? len : 0,
      mimeType: res.headers.get("content-type") ?? undefined,
    };
  }

  public async deleteObject(key: string): Promise<void> {
    const url = this.buildObjectUrl(key);
    const res = await this.sendSigned("DELETE", url);
    if (res.status === 404) return;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket DELETE failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  public async deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult> {
    if (keys.length === 0) return { deletedKeys: [], failed: [] };
    const deletedKeys: string[] = [];
    const failed: Array<{ key: string; error: string }> = [];

    // Try batched S3 DeleteObjects (up to 1,000 keys/batch), falling back cleanly to per-key DELETE
    const BATCH = 1000;
    for (let i = 0; i < keys.length; i += BATCH) {
      const slice = keys.slice(i, i + BATCH);
      try {
        const xmlBody = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          "<Delete><Quiet>false</Quiet>",
          ...slice.map((k) => `<Object><Key>${escapeXml(this.fullKey(k))}</Key></Object>`),
          "</Delete>",
        ].join("");
        const bodyBytes = textEncoder.encode(xmlBody);
        const url = this.buildBucketUrl({ delete: "" });
        const res = await this.sendSigned("POST", url, {
          headers: { "Content-Type": "application/xml" },
          body: bodyBytes,
          signPayload: true,
        });
        if (!res.ok) {
          throw new Error(`Batch DeleteObjects HTTP ${res.status}`);
        }
        const respXml = await res.text();
        const errBlocks = [...respXml.matchAll(/<Error>([\s\S]*?)<\/Error>/gi)];
        const erroredLogical = new Map<string, string>();
        for (const eb of errBlocks) {
          const rawKey = extractXmlTag(eb[1]!, "Key") ?? "";
          const logical =
            this.keyPrefix && rawKey.startsWith(this.keyPrefix)
              ? rawKey.slice(this.keyPrefix.length)
              : rawKey;
          const msg =
            extractXmlTag(eb[1]!, "Message") ??
            extractXmlTag(eb[1]!, "Code") ??
            "hf_batch_delete_error";
          erroredLogical.set(logical, msg.slice(0, 200));
        }
        for (const k of slice) {
          const errMsg = erroredLogical.get(k);
          if (errMsg) {
            failed.push({ key: k, error: errMsg });
          } else {
            deletedKeys.push(k);
          }
        }
      } catch {
        const settled = await Promise.allSettled(slice.map((k) => this.deleteObject(k)));
        for (let j = 0; j < slice.length; j += 1) {
          const outcome = settled[j]!;
          const key = slice[j]!;
          if (outcome.status === "fulfilled") {
            deletedKeys.push(key);
          } else {
            const msg =
              outcome.reason instanceof Error
                ? outcome.reason.message
                : String(outcome.reason ?? "hf_delete_failed");
            failed.push({ key, error: msg.slice(0, 200) });
          }
        }
      }
    }

    return { deletedKeys, failed };
  }

  public async listObjects(
    cursor?: string,
    limit = 1000,
  ): Promise<{ objects: ListedPrivateObject[]; cursor?: string; truncated: boolean }> {
    const query: Record<string, string> = {
      "list-type": "2",
      "max-keys": String(Math.max(1, Math.min(1000, Math.floor(limit)))),
    };
    if (this.keyPrefix) {
      query["prefix"] = this.keyPrefix;
    }
    if (cursor) {
      query["continuation-token"] = cursor;
    }
    const url = this.buildBucketUrl(query);
    const res = await this.sendSigned("GET", url);
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket ListObjectsV2 failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    const xml = await res.text();
    return parseListObjectsV2Xml(xml, this.keyPrefix);
  }

  public async createMultipartUpload(key: string, mimeType: string): Promise<{ uploadId: string }> {
    const url = this.buildObjectUrl(key, { uploads: "" });
    const res = await this.sendSigned("POST", url, {
      headers: { "Content-Type": mimeType },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket CreateMultipartUpload failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    const xml = await res.text();
    const uploadId = extractXmlTag(xml, "UploadId");
    if (!uploadId) {
      throw new Error("HF bucket CreateMultipartUpload response missing <UploadId>.");
    }
    return { uploadId };
  }

  public async uploadMultipartPart(
    key: string,
    uploadId: string,
    partNumber: number,
    bytes: Uint8Array,
  ): Promise<MultipartUploadedPart> {
    const url = this.buildObjectUrl(key, {
      partNumber: String(partNumber),
      uploadId,
    });
    const res = await this.sendSigned("PUT", url, { body: bytes });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket UploadPart ${partNumber} failed (${res.status}): ${errText.slice(0, 200)}`);
    }
    const etag = (res.headers.get("etag") ?? res.headers.get("ETag") ?? "").trim();
    if (!etag) {
      throw new Error(`HF bucket UploadPart ${partNumber} missing ETag response header.`);
    }
    return { partNumber, etag };
  }

  public async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: MultipartUploadedPart[],
  ): Promise<void> {
    const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    const xmlBody = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<CompleteMultipartUpload>",
      ...ordered.map(
        (p) =>
          `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`,
      ),
      "</CompleteMultipartUpload>",
    ].join("");
    const bodyBytes = textEncoder.encode(xmlBody);
    const url = this.buildObjectUrl(key, { uploadId });
    const res = await this.sendSigned("POST", url, {
      headers: { "Content-Type": "application/xml" },
      body: bodyBytes,
      signPayload: true,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket CompleteMultipartUpload failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  public async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    const url = this.buildObjectUrl(key, { uploadId });
    const res = await this.sendSigned("DELETE", url);
    if (res.status === 404) return;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`HF bucket AbortMultipartUpload failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  }

  public async checkHealth(): Promise<{ ok: boolean; latencyMs: number; detail?: string }> {
    const t0 = Date.now();
    try {
      const url = this.buildBucketUrl({ "list-type": "2", "max-keys": "1" });
      const res = await this.sendSigned("GET", url);
      return {
        ok: res.ok,
        latencyMs: Date.now() - t0,
        detail: res.ok
          ? `hf-bucket:${this.namespace}/${this.bucketName}`
          : `HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - t0,
        detail: err instanceof Error ? err.message.slice(0, 120) : "health_check_failed",
      };
    }
  }
}
