/**
 * Bounded Undo/Redo history manager for the Creator Editor (Phase 4).
 *
 * Uses a strict `maxEntries` cap (default 40) so editing large 200-500 artwork museums
 * never leaks unbounded memory while preserving reliable Undo / Redo across arrangement,
 * removals, frame styles, captions, favorites, and voice-note edits.
 *
 * Exposes `getAllSnapshots()` and returns evicted/discarded snapshots from `push()` so
 * reference-aware media GC can safely reclaim unreferenced media Blobs without ever breaking
 * Undo or Redo.
 */

export interface HistoryEntry<T> {
  snapshot: T;
  label: string;
}

export class BoundedHistory<T> {
  private readonly maxEntries: number;
  private past: HistoryEntry<T>[] = [];
  private future: HistoryEntry<T>[] = [];

  constructor(maxEntries = 40) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /**
   * Records the state BEFORE an operation so `undo()` can restore it.
   * Clears the redo stack and evicts the oldest entry if past exceeds `maxEntries`.
   * Returns all snapshots that were discarded or evicted so media GC can inspect them.
   */
  public push(previousSnapshot: T, label: string): T[] {
    const evicted: T[] = this.future.map((e) => e.snapshot);
    this.past.push({ snapshot: previousSnapshot, label });
    if (this.past.length > this.maxEntries) {
      const oldest = this.past.shift();
      if (oldest) evicted.push(oldest.snapshot);
    }
    this.future = [];
    return evicted;
  }

  public undo(currentSnapshot: T): { snapshot: T; label: string; evicted: T[] } | null {
    const prev = this.past.pop();
    if (!prev) return null;
    const evicted: T[] = [];
    this.future.push({ snapshot: currentSnapshot, label: prev.label });
    if (this.future.length > this.maxEntries) {
      const oldestFuture = this.future.shift();
      if (oldestFuture) evicted.push(oldestFuture.snapshot);
    }
    return { ...prev, evicted };
  }

  public redo(currentSnapshot: T): { snapshot: T; label: string; evicted: T[] } | null {
    const next = this.future.pop();
    if (!next) return null;
    const evicted: T[] = [];
    this.past.push({ snapshot: currentSnapshot, label: next.label });
    if (this.past.length > this.maxEntries) {
      const oldestPast = this.past.shift();
      if (oldestPast) evicted.push(oldestPast.snapshot);
    }
    return { ...next, evicted };
  }

  /**
   * Returns every snapshot currently retained in either the Undo stack or the Redo stack.
   * Used by reference-aware media GC so Blobs reachable via Undo/Redo are NEVER deleted.
   */
  public getAllSnapshots(): T[] {
    return [
      ...this.past.map((e) => e.snapshot),
      ...this.future.map((e) => e.snapshot),
    ];
  }

  public get canUndo(): boolean {
    return this.past.length > 0;
  }

  public get canRedo(): boolean {
    return this.future.length > 0;
  }

  public get undoCount(): number {
    return this.past.length;
  }

  public get redoCount(): number {
    return this.future.length;
  }

  public clear(): T[] {
    const evicted = this.getAllSnapshots();
    this.past = [];
    this.future = [];
    return evicted;
  }
}
