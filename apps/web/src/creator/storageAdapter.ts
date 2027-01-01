/**
 * Creator local draft & media storage adapter (Phase 4 — Reliability Hardened).
 *
 * Architecture boundary for Phase 5:
 * - Phase 4 persists drafts and processed private media Blobs strictly locally on the user's
 *   device via IndexedDB (`IndexedDbCreatorStorage`), wrapped by `ResilientCreatorStorage`
 *   which falls back honestly to `MemoryCreatorStorage` when IndexedDB is unavailable, blocked,
 *   or fails to open.
 * - `persistenceMode` distinguishes `"persistent"` (IndexedDB confirmed open) from
 *   `"memory-fallback"` (temporary session-only memory — UI never claims persistent saving).
 * - Quota / write errors surface cleanly as `CreatorStorageError` without corrupting in-memory state.
 * - Phase 5 will implement a remote sync / signed-URL storage adapter implementing this same
 *   `CreatorStorageAdapter` interface without rewriting any Creator Wizard UI or editor logic.
 */

export type MediaBlobVariantKey =
  | "thumb"
  | "wall"
  | "large"
  | "master"
  | "poster"
  | "video"
  | "voice"
  | "audio"
  | "audio_cover";

export type StoragePersistenceMode = "persistent" | "memory-fallback";
export type StorageFallbackReason = "unavailable" | "open_failed" | null;
export type StorageErrorCode = "QUOTA_EXCEEDED" | "WRITE_FAILED" | "READ_FAILED" | "OPEN_FAILED";

export class CreatorStorageError extends Error {
  public readonly code: StorageErrorCode;
  constructor(code: StorageErrorCode, message: string) {
    super(message);
    this.name = "CreatorStorageError";
    this.code = code;
  }
}

export interface CreatorStorageAdapter {
  readonly backendName: "indexeddb" | "memory";
  readonly persistenceMode: StoragePersistenceMode;
  readonly fallbackReason: StorageFallbackReason;
  loadDraft<T>(draftId: string): Promise<T | null>;
  saveDraft<T>(draftId: string, draft: T): Promise<void>;
  deleteDraft(draftId: string): Promise<void>;
  putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void>;
  getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null>;
  deleteMediaBlobs(mediaId: string): Promise<void>;
  clearAll(): Promise<void>;
}

const DB_NAME = "our-museum-creator-v1";
const DB_VERSION = 1;
const STORE_DRAFTS = "drafts";
const STORE_BLOBS = "media_blobs";

function blobKey(mediaId: string, variant: MediaBlobVariantKey): string {
  return `${mediaId}::${variant}`;
}

export function classifyStorageError(err: unknown, fallbackCode: StorageErrorCode): CreatorStorageError {
  if (err instanceof CreatorStorageError) return err;
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    msg.toLowerCase().includes("quota")
  ) {
    return new CreatorStorageError("QUOTA_EXCEEDED", msg || "Storage quota exceeded");
  }
  return new CreatorStorageError(fallbackCode, msg || "Storage operation failed");
}

/**
 * Pure in-memory adapter for unit tests and private-browsing environments where IndexedDB is blocked.
 * Always reports `persistenceMode = "memory-fallback"` so UI never falsely claims persistence.
 */
export class MemoryCreatorStorage implements CreatorStorageAdapter {
  public readonly backendName = "memory" as const;
  public readonly persistenceMode: StoragePersistenceMode = "memory-fallback";
  public readonly fallbackReason: StorageFallbackReason;
  private readonly drafts = new Map<string, string>();
  private readonly blobs = new Map<string, Blob>();

  constructor(fallbackReason: StorageFallbackReason = "unavailable") {
    this.fallbackReason = fallbackReason;
  }

  async loadDraft<T>(draftId: string): Promise<T | null> {
    const raw = this.drafts.get(draftId);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async saveDraft<T>(draftId: string, draft: T): Promise<void> {
    this.drafts.set(draftId, JSON.stringify(draft));
  }

  async deleteDraft(draftId: string): Promise<void> {
    this.drafts.delete(draftId);
  }

  async putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void> {
    this.blobs.set(blobKey(mediaId, variant), blob);
  }

  async getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
    return this.blobs.get(blobKey(mediaId, variant)) ?? null;
  }

  async deleteMediaBlobs(mediaId: string): Promise<void> {
    const prefix = `${mediaId}::`;
    for (const k of Array.from(this.blobs.keys())) {
      if (k.startsWith(prefix)) {
        this.blobs.delete(k);
      }
    }
  }

  async clearAll(): Promise<void> {
    this.drafts.clear();
    this.blobs.clear();
  }

  public getBlobCount(): number {
    return this.blobs.size;
  }

  public listBlobKeys(): string[] {
    return Array.from(this.blobs.keys());
  }
}

/**
 * Browser-persistent IndexedDB storage adapter storing drafts and private media Blobs locally.
 * Handles `onerror`, `onblocked`, and synchronous `indexedDB.open()` throws cleanly.
 */
export class IndexedDbCreatorStorage implements CreatorStorageAdapter {
  public readonly backendName = "indexeddb" as const;
  public readonly persistenceMode: StoragePersistenceMode = "persistent";
  public readonly fallbackReason: StorageFallbackReason = null;

  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly dbName: string;
  private readonly idbFactory: IDBFactory | undefined;

  constructor(dbName = DB_NAME, idbFactory?: IDBFactory) {
    this.dbName = dbName;
    this.idbFactory = idbFactory;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      let factory: IDBFactory | undefined;
      try {
        factory =
          this.idbFactory ?? (typeof indexedDB !== "undefined" ? indexedDB : undefined);
      } catch (err) {
        this.dbPromise = null;
        reject(classifyStorageError(err, "OPEN_FAILED"));
        return;
      }
      if (!factory) {
        this.dbPromise = null;
        reject(new CreatorStorageError("OPEN_FAILED", "IndexedDB unavailable"));
        return;
      }

      let req: IDBOpenDBRequest;
      try {
        req = factory.open(this.dbName, DB_VERSION);
      } catch (err) {
        this.dbPromise = null;
        reject(classifyStorageError(err, "OPEN_FAILED"));
        return;
      }

      let settled = false;
      const failOpen = (err: unknown) => {
        if (settled) return;
        settled = true;
        this.dbPromise = null;
        reject(classifyStorageError(err, "OPEN_FAILED"));
      };

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS);
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      req.onblocked = () => {
        failOpen(new CreatorStorageError("OPEN_FAILED", "IndexedDB open blocked"));
      };
      req.onsuccess = () => {
        if (settled) return;
        settled = true;
        resolve(req.result);
      };
      req.onerror = () => {
        failOpen(req.error ?? new CreatorStorageError("OPEN_FAILED", "Failed to open IndexedDB"));
      };
    });
    return this.dbPromise;
  }

  async loadDraft<T>(draftId: string): Promise<T | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_DRAFTS, "readonly");
        const req = tx.objectStore(STORE_DRAFTS).get(draftId);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(classifyStorageError(req.error, "READ_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "READ_FAILED"));
      }
    });
  }

  async saveDraft<T>(draftId: string, draft: T): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_DRAFTS, "readwrite");
        tx.objectStore(STORE_DRAFTS).put(draft, draftId);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
        tx.onerror = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "WRITE_FAILED"));
      }
    });
  }

  async deleteDraft(draftId: string): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_DRAFTS, "readwrite");
        tx.objectStore(STORE_DRAFTS).delete(draftId);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
        tx.onerror = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "WRITE_FAILED"));
      }
    });
  }

  async putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_BLOBS, "readwrite");
        tx.objectStore(STORE_BLOBS).put(blob, blobKey(mediaId, variant));
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
        tx.onerror = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "WRITE_FAILED"));
      }
    });
  }

  async getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_BLOBS, "readonly");
        const req = tx.objectStore(STORE_BLOBS).get(blobKey(mediaId, variant));
        req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
        req.onerror = () => reject(classifyStorageError(req.error, "READ_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "READ_FAILED"));
      }
    });
  }

  async deleteMediaBlobs(mediaId: string): Promise<void> {
    const db = await this.openDb();
    const variants: readonly MediaBlobVariantKey[] = [
      "thumb",
      "wall",
      "large",
      "master",
      "poster",
      "video",
      "voice",
      "audio",
      "audio_cover",
    ];
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_BLOBS, "readwrite");
        const store = tx.objectStore(STORE_BLOBS);
        for (const v of variants) {
          store.delete(blobKey(mediaId, v));
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
        tx.onerror = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "WRITE_FAILED"));
      }
    });
  }

  async clearAll(): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction([STORE_DRAFTS, STORE_BLOBS], "readwrite");
        tx.objectStore(STORE_DRAFTS).clear();
        tx.objectStore(STORE_BLOBS).clear();
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
        tx.onerror = () => reject(classifyStorageError(tx.error, "WRITE_FAILED"));
      } catch (err) {
        reject(classifyStorageError(err, "WRITE_FAILED"));
      }
    });
  }
}

/**
 * Automatic fallback coordinator:
 * - Tries the primary persistent IndexedDB adapter first.
 * - If opening IndexedDB fails (blocked, SecurityError in private mode, disabled), transparently
 *   switches to `MemoryCreatorStorage` AND flips `persistenceMode` to `"memory-fallback"` so the
 *   UI honestly informs the user that saving is temporary for this session only.
 * - Real quota / write failures on an open IndexedDB are NOT swallowed — they rethrow as
 *   `CreatorStorageError` (`QUOTA_EXCEEDED` / `WRITE_FAILED`) so the UI surfaces a friendly error
 *   while preserving the user's in-memory editing state.
 */
export class ResilientCreatorStorage implements CreatorStorageAdapter {
  private readonly primary: CreatorStorageAdapter;
  private readonly fallback: MemoryCreatorStorage;
  private usingFallback = false;

  constructor(primary: CreatorStorageAdapter, fallback?: MemoryCreatorStorage) {
    this.primary = primary;
    this.fallback = fallback ?? new MemoryCreatorStorage("open_failed");
    if (primary.persistenceMode === "memory-fallback") {
      this.usingFallback = true;
    }
  }

  public get backendName(): "indexeddb" | "memory" {
    return this.usingFallback ? "memory" : this.primary.backendName;
  }

  public get persistenceMode(): StoragePersistenceMode {
    return this.usingFallback ? "memory-fallback" : this.primary.persistenceMode;
  }

  public get fallbackReason(): StorageFallbackReason {
    return this.usingFallback ? this.fallback.fallbackReason : this.primary.fallbackReason;
  }

  private async runWithOpenFallback<R>(
    primaryOp: (adapter: CreatorStorageAdapter) => Promise<R>,
    fallbackOp: (adapter: MemoryCreatorStorage) => Promise<R>,
  ): Promise<R> {
    if (this.usingFallback) {
      return fallbackOp(this.fallback);
    }
    try {
      return await primaryOp(this.primary);
    } catch (err) {
      const classified = classifyStorageError(err, "WRITE_FAILED");
      if (classified.code === "OPEN_FAILED") {
        this.usingFallback = true;
        return fallbackOp(this.fallback);
      }
      throw classified;
    }
  }

  loadDraft<T>(draftId: string): Promise<T | null> {
    return this.runWithOpenFallback(
      (a) => a.loadDraft<T>(draftId),
      (m) => m.loadDraft<T>(draftId),
    );
  }

  saveDraft<T>(draftId: string, draft: T): Promise<void> {
    return this.runWithOpenFallback(
      (a) => a.saveDraft(draftId, draft),
      (m) => m.saveDraft(draftId, draft),
    );
  }

  deleteDraft(draftId: string): Promise<void> {
    return this.runWithOpenFallback(
      (a) => a.deleteDraft(draftId),
      (m) => m.deleteDraft(draftId),
    );
  }

  putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void> {
    return this.runWithOpenFallback(
      (a) => a.putMediaBlob(mediaId, variant, blob),
      (m) => m.putMediaBlob(mediaId, variant, blob),
    );
  }

  getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
    return this.runWithOpenFallback(
      (a) => a.getMediaBlob(mediaId, variant),
      (m) => m.getMediaBlob(mediaId, variant),
    );
  }

  deleteMediaBlobs(mediaId: string): Promise<void> {
    return this.runWithOpenFallback(
      (a) => a.deleteMediaBlobs(mediaId),
      (m) => m.deleteMediaBlobs(mediaId),
    );
  }

  clearAll(): Promise<void> {
    return this.runWithOpenFallback(
      (a) => a.clearAll(),
      (m) => m.clearAll(),
    );
  }
}

let sharedStorageInstance: CreatorStorageAdapter | null = null;

/**
 * Returns the active storage adapter:
 * - When `indexedDB` exists, wraps `IndexedDbCreatorStorage` in `ResilientCreatorStorage` so
 *   open/blocked failures degrade cleanly to honest session-only memory fallback.
 * - When `indexedDB` is undefined, uses `MemoryCreatorStorage("unavailable")` directly.
 */
export function getCreatorStorage(): CreatorStorageAdapter {
  if (sharedStorageInstance) return sharedStorageInstance;
  try {
    if (typeof indexedDB !== "undefined" && indexedDB) {
      sharedStorageInstance = new ResilientCreatorStorage(new IndexedDbCreatorStorage());
    } else {
      sharedStorageInstance = new MemoryCreatorStorage("unavailable");
    }
  } catch {
    sharedStorageInstance = new MemoryCreatorStorage("open_failed");
  }
  return sharedStorageInstance;
}

/**
 * Allows tests or Phase 5 remote adapters to inject a custom CreatorStorageAdapter cleanly.
 */
export function setCreatorStorageForTesting(adapter: CreatorStorageAdapter | null): void {
  sharedStorageInstance = adapter;
}
