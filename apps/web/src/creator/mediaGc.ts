import type { CreatorDraft } from "./creatorDraft.js";
import type { CreatorStorageAdapter } from "./storageAdapter.js";

/**
 * Reference-aware local media garbage collector for Phase 4 Creator Editor.
 *
 * Guarantee:
 * - NEVER deletes any artwork or voice-note Blob still referenced by the current draft
 *   OR any retained Undo/Redo snapshot in `BoundedHistory`.
 * - Reclaims orphaned Blobs as soon as history entries are evicted, redo branches are
 *   discarded, or the creator starts fresh.
 */

export function collectDraftMediaIds(draft: CreatorDraft): Set<string> {
  const ids = new Set<string>();
  for (const art of draft.artworks) {
    if (art.mediaId) ids.add(art.mediaId);
  }
  for (const vn of Object.values(draft.voiceNotes)) {
    if (vn.mediaId) ids.add(vn.mediaId);
  }
  for (const song of draft.draftSongs ?? []) {
    if (song.mediaId) ids.add(song.mediaId);
  }
  return ids;
}

export function collectReachableMediaIds(
  currentDraft: CreatorDraft,
  historySnapshots: readonly CreatorDraft[],
): Set<string> {
  const reachable = collectDraftMediaIds(currentDraft);
  for (const snap of historySnapshots) {
    for (const id of collectDraftMediaIds(snap)) {
      reachable.add(id);
    }
  }
  return reachable;
}

export function findUnreachableMediaIds(
  trackedMediaIds: Iterable<string>,
  currentDraft: CreatorDraft,
  historySnapshots: readonly CreatorDraft[],
): string[] {
  const reachable = collectReachableMediaIds(currentDraft, historySnapshots);
  const unreachable: string[] = [];
  for (const id of trackedMediaIds) {
    if (!reachable.has(id)) {
      unreachable.push(id);
    }
  }
  return unreachable;
}

/**
 * Deletes Blobs for every tracked mediaId no longer reachable from `currentDraft`
 * or any retained Undo/Redo snapshot. Never throws on individual cleanup failures.
 */
export async function garbageCollectUnreachableMedia(
  storage: CreatorStorageAdapter,
  trackedMediaIds: Set<string>,
  currentDraft: CreatorDraft,
  historySnapshots: readonly CreatorDraft[],
): Promise<string[]> {
  const unreachable = findUnreachableMediaIds(trackedMediaIds, currentDraft, historySnapshots);
  const deleted: string[] = [];

  for (const mediaId of unreachable) {
    try {
      await storage.deleteMediaBlobs(mediaId);
      trackedMediaIds.delete(mediaId);
      deleted.push(mediaId);
    } catch {
      // Retain in tracked set so a later GC pass can retry safely
    }
  }

  return deleted;
}
