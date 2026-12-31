import type { StorageBackendKind } from "@our-museum/shared";
import type {
  ListedPrivateObject,
  MultipartUploadedPart,
  ObjectDeletionBatchResult,
  PrivateObjectStore,
  StoredPrivateObject,
  StoredPrivateObjectStream,
} from "../../api/src/core/ports.js";

/**
 * Migration-safe & rollback-safe Composite Private Object Store.
 *
 * - All NEW writes & multipart uploads go strictly to `primary`.
 * - Reads (`getObject`, `getObjectStream`, `headObject`) check `primary` first and, when
 *   `readFallback` is configured (e.g., existing Cloudflare KV objects during/after migration
 *   to Hugging Face Storage Buckets, or instant rollback to KV), seamlessly fall back so
 *   existing museums and invitations NEVER break during provider transitions.
 * - Explicit deletions (`deleteObject`, `deleteObjects`) delete from `primary` and (when
 *   `deleteFallbackOnPurge` is true) also purge any matching key from `readFallback` so
 *   user "Delete Everything" genuinely removes private media from every store.
 */
export class CompositeMigrationObjectStore implements PrivateObjectStore {
  public readonly backendKind: StorageBackendKind;
  private readonly primary: PrivateObjectStore;
  private readonly readFallback: PrivateObjectStore;
  private readonly deleteFallbackOnPurge: boolean;

  public createMultipartUpload?: (key: string, mimeType: string) => Promise<{ uploadId: string }>;
  public uploadMultipartPart?: (
    key: string,
    uploadId: string,
    partNumber: number,
    bytes: Uint8Array,
  ) => Promise<MultipartUploadedPart>;
  public completeMultipartUpload?: (
    key: string,
    uploadId: string,
    parts: MultipartUploadedPart[],
  ) => Promise<void>;
  public abortMultipartUpload?: (key: string, uploadId: string) => Promise<void>;

  constructor(options: {
    primary: PrivateObjectStore;
    readFallback: PrivateObjectStore;
    deleteFallbackOnPurge?: boolean;
  }) {
    this.primary = options.primary;
    this.readFallback = options.readFallback;
    this.backendKind = options.primary.backendKind ?? "kv";
    this.deleteFallbackOnPurge = options.deleteFallbackOnPurge ?? true;

    if (
      this.primary.createMultipartUpload &&
      this.primary.uploadMultipartPart &&
      this.primary.completeMultipartUpload
    ) {
      this.createMultipartUpload = (key, mimeType) =>
        this.primary.createMultipartUpload!(key, mimeType);
      this.uploadMultipartPart = (key, uploadId, partNumber, bytes) =>
        this.primary.uploadMultipartPart!(key, uploadId, partNumber, bytes);
      this.completeMultipartUpload = (key, uploadId, parts) =>
        this.primary.completeMultipartUpload!(key, uploadId, parts);
      if (this.primary.abortMultipartUpload) {
        this.abortMultipartUpload = (key, uploadId) =>
          this.primary.abortMultipartUpload!(key, uploadId);
      }
    }
  }

  public putObject(key: string, bytes: Uint8Array, mimeType: string): Promise<void> {
    return this.primary.putObject(key, bytes, mimeType);
  }

  public async getObject(key: string): Promise<StoredPrivateObject | null> {
    const hit = await this.primary.getObject(key);
    if (hit) return hit;
    return this.readFallback.getObject(key);
  }

  public async getObjectStream(
    key: string,
    range?: { offset: number; length: number },
  ): Promise<StoredPrivateObjectStream | null> {
    if (this.primary.getObjectStream) {
      const hit = await this.primary.getObjectStream(key, range);
      if (hit) return hit;
    } else {
      const hit = await this.primary.getObject(key);
      if (hit) {
        const slice =
          range && range.length > 0
            ? hit.bytes.subarray(range.offset, range.offset + range.length)
            : hit.bytes;
        return {
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(slice));
              controller.close();
            },
          }),
          sizeBytes: hit.bytes.byteLength,
          mimeType: hit.mimeType,
        };
      }
    }

    if (this.readFallback.getObjectStream) {
      return this.readFallback.getObjectStream(key, range);
    }
    const fb = await this.readFallback.getObject(key);
    if (!fb) return null;
    const slice =
      range && range.length > 0
        ? fb.bytes.subarray(range.offset, range.offset + range.length)
        : fb.bytes;
    return {
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(slice));
          controller.close();
        },
      }),
      sizeBytes: fb.bytes.byteLength,
      mimeType: fb.mimeType,
    };
  }

  public async headObject(key: string): Promise<{ sizeBytes: number; mimeType?: string } | null> {
    if (this.primary.headObject) {
      const hit = await this.primary.headObject(key);
      if (hit) return hit;
    } else {
      const hit = await this.primary.getObject(key);
      if (hit) return { sizeBytes: hit.bytes.byteLength, mimeType: hit.mimeType };
    }
    if (this.readFallback.headObject) {
      return this.readFallback.headObject(key);
    }
    const fb = await this.readFallback.getObject(key);
    return fb ? { sizeBytes: fb.bytes.byteLength, mimeType: fb.mimeType } : null;
  }

  public async deleteObject(key: string): Promise<void> {
    await this.primary.deleteObject(key);
    if (this.deleteFallbackOnPurge) {
      await this.readFallback.deleteObject(key);
    }
  }

  public async deleteObjects(keys: string[]): Promise<ObjectDeletionBatchResult> {
    if (keys.length === 0) return { deletedKeys: [], failed: [] };
    const primaryRes = await this.primary.deleteObjects(keys);
    if (!this.deleteFallbackOnPurge) {
      return primaryRes;
    }
    const fallbackRes = await this.readFallback.deleteObjects(keys);
    const failedMap = new Map<string, string>();
    for (const f of primaryRes.failed) failedMap.set(f.key, `primary:${f.error}`);
    for (const f of fallbackRes.failed) {
      const prev = failedMap.get(f.key);
      failedMap.set(f.key, prev ? `${prev}; fallback:${f.error}` : `fallback:${f.error}`);
    }
    const deletedKeys = keys.filter((k) => !failedMap.has(k));
    const failed = Array.from(failedMap.entries()).map(([key, error]) => ({ key, error }));
    return { deletedKeys, failed };
  }

  public listObjects(
    cursor?: string,
    limit = 1000,
  ): Promise<{ objects: ListedPrivateObject[]; cursor?: string; truncated: boolean }> {
    if (this.primary.listObjects) {
      return this.primary.listObjects(cursor, limit);
    }
    return Promise.resolve({ objects: [], truncated: false });
  }

  public checkHealth(): Promise<{ ok: boolean; latencyMs: number; detail?: string }> {
    if (this.primary.checkHealth) {
      return this.primary.checkHealth();
    }
    return Promise.resolve({ ok: true, latencyMs: 0, detail: this.primary.backendKind });
  }
}
