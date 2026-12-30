import type {
  ListedPrivateObject,
  MultipartUploadedPart,
  ObjectDeletionBatchResult,
  PrivateObjectStore,
  StoredPrivateObject,
  StoredPrivateObjectStream,
} from "../../api/src/core/ports.js";

/**
 * Cloudflare R2 Private Object Store (Worker Binding — zero public bucket URL, zero browser secrets).
 *
 * Supports:
 * - Single-object puts/gets/heads and native zero-buffer HTTP Range streaming (`bucket.get(key, { range })`).
 * - Native R2 Multipart Uploads (`createMultipartUpload`, `resumeMultipartUpload`, `uploadPart`,
 *   `complete`, `abort`) obeying Cloudflare R2's 5 MiB minimum non-final part rule & 10,000-part limit.
 * - Batched multi-key deletion (`bucket.delete(keys)` up to 1,000 keys/batch).
 * - Paginated object listing (`bucket.list()`) for periodic storage reconciliation & orphan detection.
 *
 * Activated automatically with ZERO source code changes once `MUSEUM_MEDIA_R2` is bound in `wrangler.jsonc`.
 */
export class R2PrivateObjectStore implements PrivateObjectStore {
  public readonly backendKind = "r2" as const;
  private readonly bucket: R2Bucket;

  constructor(bucket: R2Bucket) {
    this.bucket = bucket;
  }

  public async putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    await this.bucket.put(key, bytes, {
      httpMetadata: {
        contentType: mimeType,
        cacheControl: "private, no-store, no-transform",
      },
    });
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      mimeType: obj.httpMetadata?.contentType ?? "application/octet-stream",
    };
  }

  public async getObjectStream(
    key: string,
    range?: { offset: number; length: number },
  ): Promise<StoredPrivateObjectStream | null> {
    const obj = range
      ? await this.bucket.get(key, { range: { offset: range.offset, length: range.length } })
      : await this.bucket.get(key);
    if (!obj || !obj.body) return null;
    return {
      stream: obj.body as ReadableStream<Uint8Array>,
      sizeBytes: obj.size,
      mimeType: obj.httpMetadata?.contentType ?? "application/octet-stream",
    };
  }

  public async headObject(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null> {
    const obj = await this.bucket.head(key);
    if (!obj) return null;
    return {
      sizeBytes: obj.size,
      mimeType: obj.httpMetadata?.contentType,
    };
  }

  public async deleteObject(key: string): Promise<void> {
    await this.bucket.delete(key);
  }

  public async deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult> {
    if (keys.length === 0) return { deletedKeys: [], failed: [] };
    const deletedKeys: string[] = [];
    const failed: Array<{ key: string; error: string }> = [];
    // Cloudflare R2 supports deleting up to 1,000 keys per batch call
    const BATCH = 1000;
    for (let i = 0; i < keys.length; i += BATCH) {
      const slice = keys.slice(i, i + BATCH);
      try {
        await this.bucket.delete(slice);
        deletedKeys.push(...slice);
      } catch (err) {
        if (slice.length === 1) {
          const msg = err instanceof Error ? err.message : String(err ?? "r2_delete_failed");
          failed.push({ key: slice[0]!, error: msg.slice(0, 200) });
        } else {
          // Fall back to per-key deletion so one transient key failure never stalls the entire batch
          const settled = await Promise.allSettled(slice.map((k) => this.bucket.delete(k)));
          for (let j = 0; j < slice.length; j += 1) {
            const outcome = settled[j]!;
            const key = slice[j]!;
            if (outcome.status === "fulfilled") {
              deletedKeys.push(key);
            } else {
              const msg =
                outcome.reason instanceof Error
                  ? outcome.reason.message
                  : String(outcome.reason ?? "r2_delete_failed");
              failed.push({ key, error: msg.slice(0, 200) });
            }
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
    const listed = await this.bucket.list({
      ...(cursor ? { cursor } : {}),
      limit: Math.max(1, Math.min(1000, limit)),
    });
    return {
      objects: listed.objects.map((o) => ({ key: o.key, sizeBytes: o.size })),
      ...(listed.truncated && listed.cursor ? { cursor: listed.cursor } : {}),
      truncated: listed.truncated,
    };
  }

  public async createMultipartUpload(key: string, mimeType: string): Promise<{ uploadId: string }> {
    const mp = await this.bucket.createMultipartUpload(key, {
      httpMetadata: {
        contentType: mimeType,
        cacheControl: "private, no-store, no-transform",
      },
    });
    return { uploadId: mp.uploadId };
  }

  public async uploadMultipartPart(
    key: string,
    r2UploadId: string,
    partNumber: number,
    bytes: Uint8Array,
  ): Promise<MultipartUploadedPart> {
    const mp = this.bucket.resumeMultipartUpload(key, r2UploadId);
    const uploaded = await mp.uploadPart(partNumber, bytes);
    return { partNumber: uploaded.partNumber, etag: uploaded.etag };
  }

  public async completeMultipartUpload(
    key: string,
    r2UploadId: string,
    parts: MultipartUploadedPart[],
  ): Promise<void> {
    const mp = this.bucket.resumeMultipartUpload(key, r2UploadId);
    await mp.complete(parts);
  }

  public async abortMultipartUpload(key: string, r2UploadId: string): Promise<void> {
    const mp = this.bucket.resumeMultipartUpload(key, r2UploadId);
    await mp.abort();
  }
}
