import type { MuseumLayout } from "@our-museum/shared";
import { reconcileArtworksWithLayout } from "./arrangeEngine.js";
import {
  reconcileWallTextsWithLayout,
  type CreatorArtworkRecord,
  type CreatorDraft,
} from "./creatorDraft.js";
import { BoundedHistory } from "./history.js";
import { collectDraftMediaIds } from "./mediaGc.js";
import type { UploadCommitOutcome } from "./uploadPipeline.js";

/**
 * Synchronous, React-StrictMode-safe draft & bounded-history controller for Phase 4.
 *
 * Why this exists:
 * - Under React `<StrictMode>`, state updater functions (`setState(prev => ...)`) are invoked
 *   twice in development to detect impure side effects.
 * - Running history pushes, undo/redo pops, media tracking, or GC scheduling inside a React
 *   state updater causes duplicate history entries and double-undo/redo bugs.
 * - All draft & history transitions run synchronously here ONCE per action; React components
 *   simply store the resulting immutable `DraftControllerState` value via `setState(nextState)`
 *   with zero side effects inside React updaters.
 * - Because `this.currentDraft` updates synchronously on every edit, async upload workers always
 *   see the latest committed draft and can never overwrite newer user edits or miss concurrent
 *   duplicate fingerprints.
 */

export interface DraftControllerState {
  draft: CreatorDraft;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
}

export interface DraftTransitionResult {
  changed: boolean;
  state: DraftControllerState;
}

export class CreatorDraftController {
  private currentDraft: CreatorDraft;
  private readonly history: BoundedHistory<CreatorDraft>;
  public readonly trackedMediaIds = new Set<string>();

  constructor(initialDraft: CreatorDraft, maxHistoryEntries = 40) {
    this.currentDraft = initialDraft;
    this.history = new BoundedHistory<CreatorDraft>(maxHistoryEntries);
    for (const id of collectDraftMediaIds(initialDraft)) {
      this.trackedMediaIds.add(id);
    }
  }

  public get draft(): CreatorDraft {
    return this.currentDraft;
  }

  public getState(): DraftControllerState {
    return {
      draft: this.currentDraft,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoCount: this.history.undoCount,
      redoCount: this.history.redoCount,
    };
  }

  public getHistorySnapshots(): CreatorDraft[] {
    return this.history.getAllSnapshots();
  }

  public trackMediaId(mediaId: string): void {
    if (mediaId) {
      this.trackedMediaIds.add(mediaId);
    }
  }

  /**
   * Executes an undoable draft mutation synchronously ONCE, pushing exactly one entry
   * onto BoundedHistory when the draft actually changes.
   */
  public commitUndoable(
    label: string,
    updater: (prev: CreatorDraft) => CreatorDraft,
  ): DraftTransitionResult {
    const prev = this.currentDraft;
    const next = updater(prev);
    if (next === prev) {
      return { changed: false, state: this.getState() };
    }
    this.history.push(prev, label);
    this.currentDraft = next;
    for (const id of collectDraftMediaIds(next)) {
      this.trackedMediaIds.add(id);
    }
    return { changed: true, state: this.getState() };
  }

  /**
   * Executes a non-undoable draft update (e.g., wizard step navigation or size/title typing)
   * synchronously so `this.draft` stays strictly aligned with React state.
   */
  public updateNonUndoable(
    updater: (prev: CreatorDraft) => CreatorDraft,
  ): DraftTransitionResult {
    const prev = this.currentDraft;
    const next = updater(prev);
    if (next === prev) {
      return { changed: false, state: this.getState() };
    }
    this.currentDraft = next;
    return { changed: true, state: this.getState() };
  }

  /**
   * Idempotently reconciles `draft.layout` and artwork slot assignments when size/theme changes.
   * Safe under React StrictMode double-effects because identical layouts return `changed: false`.
   */
  public syncLayout(nextLayout: MuseumLayout): DraftTransitionResult {
    return this.updateNonUndoable((prev) => {
      if (
        prev.layout &&
        JSON.stringify(prev.layout.generation) === JSON.stringify(nextLayout.generation) &&
        prev.layout.rooms.length === nextLayout.rooms.length &&
        prev.layout.slots.length === nextLayout.slots.length
      ) {
        return prev;
      }
      const reconciled = reconcileArtworksWithLayout(prev.artworks, nextLayout);
      const reconciledWallTexts = reconcileWallTextsWithLayout(prev.wallTexts, nextLayout);
      return {
        ...prev,
        layout: nextLayout,
        artworks: reconciled,
        wallTexts: reconciledWallTexts,
      };
    });
  }

  /**
   * Replaces the active draft directly (hydration or Start Fresh).
   */
  public replaceDraft(
    nextDraft: CreatorDraft,
    options: { clearHistory?: boolean; resetTrackedMedia?: boolean } = {},
  ): DraftControllerState {
    if (options.clearHistory) {
      this.history.clear();
    }
    if (options.resetTrackedMedia) {
      this.trackedMediaIds.clear();
    }
    this.currentDraft = nextDraft;
    for (const id of collectDraftMediaIds(nextDraft)) {
      this.trackedMediaIds.add(id);
    }
    return this.getState();
  }

  /**
   * Moves backward by EXACTLY one history entry while keeping the visitor's active wizard step
   * so undoing an earlier-step upload or theme change from Arrange doesn't yank them off-screen.
   */
  public undo(): DraftTransitionResult {
    const activeStep = this.currentDraft.currentStep;
    const restored = this.history.undo(this.currentDraft);
    if (!restored) {
      return { changed: false, state: this.getState() };
    }
    this.currentDraft =
      restored.snapshot.currentStep === activeStep
        ? restored.snapshot
        : { ...restored.snapshot, currentStep: activeStep };
    return { changed: true, state: this.getState() };
  }

  /**
   * Moves forward by EXACTLY one history entry while preserving the active wizard step.
   */
  public redo(): DraftTransitionResult {
    const activeStep = this.currentDraft.currentStep;
    const restored = this.history.redo(this.currentDraft);
    if (!restored) {
      return { changed: false, state: this.getState() };
    }
    this.currentDraft =
      restored.snapshot.currentStep === activeStep
        ? restored.snapshot
        : { ...restored.snapshot, currentStep: activeStep };
    return { changed: true, state: this.getState() };
  }

  /**
   * Synchronously commits a newly processed & persisted uploaded artwork into the latest draft.
   * Because `currentDraft` updates synchronously, concurrent uploads with identical fingerprints
   * are caught immediately without race-prone pending-fingerprint side-effect refs.
   */
  public commitUploadedArtwork(
    newRecord: CreatorArtworkRecord,
    isSessionActive: () => boolean,
  ): { outcome: UploadCommitOutcome; state: DraftControllerState } {
    if (!isSessionActive()) {
      return { outcome: "obsolete", state: this.getState() };
    }
    if (this.currentDraft.artworks.some((a) => a.fingerprint === newRecord.fingerprint)) {
      return { outcome: "duplicate", state: this.getState() };
    }
    const res = this.commitUndoable("add-media", (prev) => {
      if (prev.artworks.some((a) => a.fingerprint === newRecord.fingerprint)) {
        return prev;
      }
      const combined = [...prev.artworks, newRecord];
      const artworks = prev.layout
        ? reconcileArtworksWithLayout(combined, prev.layout)
        : combined;
      return {
        ...prev,
        artworks,
        updatedAt: new Date().toISOString(),
      };
    });
    return { outcome: res.changed ? "committed" : "duplicate", state: res.state };
  }

  /**
   * Phase 12 — Atomically replaces an existing artwork's image media with newly processed
   * high-resolution renditions while preserving slotId, caption, frameStyleId, matColor,
   * isFavorite, audioNoteId, and order, pushing one undoable history snapshot so rollback is instant.
   */
  public replaceArtworkMedia(
    artworkId: string,
    replacement: Omit<
      CreatorArtworkRecord,
      "id" | "slotId" | "frameStyleId" | "matColor" | "caption" | "isFavorite" | "audioNoteId" | "order"
    >,
    isSessionActive: () => boolean,
  ): { outcome: "committed" | "not_found" | "obsolete"; state: DraftControllerState } {
    if (!isSessionActive()) {
      return { outcome: "obsolete", state: this.getState() };
    }
    const existing = this.currentDraft.artworks.find((a) => a.id === artworkId);
    if (!existing) {
      return { outcome: "not_found", state: this.getState() };
    }
    const res = this.commitUndoable("replace-media", (prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) => {
        if (a.id !== artworkId) return a;
        return {
          ...a,
          ...replacement,
          // Keep user's existing takenAt if replacement lacks one, else prefer replacement
          takenAt: replacement.takenAt ?? a.takenAt,
          // Explicitly clear stale master fields if replacement is <= 2048px
          masterWidth: replacement.masterWidth,
          masterHeight: replacement.masterHeight,
          masterMimeType: replacement.masterMimeType,
          masterBytes: replacement.masterBytes,
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
    return { outcome: res.changed ? "committed" : "not_found", state: res.state };
  }
}
