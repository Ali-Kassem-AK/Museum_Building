/**
 * Creator local draft & media storage adapter (Phase 4).
 *
 * Architecture boundary for Phase 5:
 * - Phase 4 persists drafts and processed private media Blobs strictly locally on the user's
 *   device via IndexedDB (`IndexedDbCreatorStorage`), with an in-memory fallback for restricted
 *   or test environments (`MemoryCreatorStorage`).
 * - Phase 5 will implement a remote sync / signed-URL storage adapter implementing this same
 *   `CreatorStorageAdapter` interface without rewriting any Creator Wizard UI or editor logic.
 */

export type MediaBlobVariantKey = "thumb" | "large" | "poster" | "video" | "voice";

export interface CreatorStorageAdapter {
  readonly backendName: "indexeddb" | "memory";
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

/**
 * Pure in-memory adapter for unit tests and private-browsing environments where IndexedDB is blocked.
 */
export class MemoryCreatorStorage implements CreatorStorageAdapter {
  public readonly backendName = "memory" as const;
  private readonly drafts = new Map<string, string>();
  private readonly blobs = new Map<string, Blob>();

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
}

/**
 * Browser-persistent IndexedDB storage adapter storing drafts and private media Blobs locally.
 */
export class IndexedDbCreatorStorage implements CreatorStorageAdapter {
  public readonly backendName = "indexeddb" as const;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly dbName: string;

  constructor(dbName = DB_NAME) {
    this.dbName = dbName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(this.dbName, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS);
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error ?? new Error("Failed to open IndexedDB"));
      };
    });
    return this.dbPromise;
  }

  async loadDraft<T>(draftId: string): Promise<T | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readonly");
      const req = tx.objectStore(STORE_DRAFTS).get(draftId);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("Failed to read draft"));
    });
  }

  async saveDraft<T>(draftId: string, draft: T): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).put(draft, draftId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to save draft"));
    });
  }

  async deleteDraft(draftId: string): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).delete(draftId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to delete draft"));
    });
  }

  async putMediaBlob(mediaId: string, variant: MediaBlobVariantKey, blob: Blob): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, "readwrite");
      tx.objectStore(STORE_BLOBS).put(blob, blobKey(mediaId, variant));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to store media blob"));
    });
  }

  async getMediaBlob(mediaId: string, variant: MediaBlobVariantKey): Promise<Blob | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, "readonly");
      const req = tx.objectStore(STORE_BLOBS).get(blobKey(mediaId, variant));
      req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error("Failed to read media blob"));
    });
  }

  async deleteMediaBlobs(mediaId: string): Promise<void> {
    const db = await this.openDb();
    const variants: readonly MediaBlobVariantKey[] = ["thumb", "large", "poster", "video", "voice"];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, "readwrite");
      const store = tx.objectStore(STORE_BLOBS);
      for (const v of variants) {
        store.delete(blobKey(mediaId, v));
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to delete media blobs"));
    });
  }

  async clearAll(): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_DRAFTS, STORE_BLOBS], "readwrite");
      tx.objectStore(STORE_DRAFTS).clear();
      tx.objectStore(STORE_BLOBS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Failed to clear local storage"));
    });
  }
}

let sharedStorageInstance: CreatorStorageAdapter | null = null;

/**
 * Returns the active storage adapter (IndexedDB in browser when available, MemoryCreatorStorage fallback).
 */
export function getCreatorStorage(): CreatorStorageAdapter {
  if (sharedStorageInstance) return sharedStorageInstance;
  if (typeof indexedDB !== "undefined") {
    sharedStorageInstance = new IndexedDbCreatorStorage();
  } else {
    sharedStorageInstance = new MemoryCreatorStorage();
  }
  return sharedStorageInstance;
}

/**
 * Allows tests or Phase 5 remote adapters to inject a custom CreatorStorageAdapter cleanly.
 */
export function setCreatorStorageForTesting(adapter: CreatorStorageAdapter | null): void {
  sharedStorageInstance = adapter;
}
