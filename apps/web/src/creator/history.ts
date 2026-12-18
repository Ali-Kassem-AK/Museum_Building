/**
 * Bounded Undo/Redo history manager for the Creator Editor (Phase 4).
 *
 * Uses a strict `maxEntries` cap (default 40) so editing large 200-500 artwork museums
 * never leaks unbounded memory while preserving reliable Undo / Redo across arrangement,
 * removals, frame styles, captions, favorites, and voice-note edits.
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
   */
  public push(previousSnapshot: T, label: string): void {
    this.past.push({ snapshot: previousSnapshot, label });
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    this.future = [];
  }

  public undo(currentSnapshot: T): { snapshot: T; label: string } | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push({ snapshot: currentSnapshot, label: prev.label });
    if (this.future.length > this.maxEntries) {
      this.future.shift();
    }
    return prev;
  }

  public redo(currentSnapshot: T): { snapshot: T; label: string } | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push({ snapshot: currentSnapshot, label: next.label });
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    return next;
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

  public clear(): void {
    this.past = [];
    this.future = [];
  }
}
