import type { MuseumLayout, MuseumSlot } from "@our-museum/shared";
import {
  isSlotCompatibleWithArtwork,
  type CreatorArtworkRecord,
  type CreatorDraft,
} from "./creatorDraft.js";

/**
 * Pure deterministic museum artwork arrangement & auto-arrange engine (Phase 4).
 *
 * Operates strictly on real Phase 2 `MuseumLayout.slots` identifiers:
 * - Validates slot existence and media-kind compatibility (image <-> image, video <-> video).
 * - Swaps cleanly when dropping onto an occupied slot (never silently drops artworks).
 * - Preserves unassigned artworks cleanly when collection exceeds slot count.
 * - Supports 4 deterministic auto-arrange modes: "date", "color", "story", "shuffle".
 */

export type AutoArrangeMode = "date" | "color" | "story" | "shuffle";

export interface ArrangeOperationResult {
  ok: boolean;
  error?: "NO_LAYOUT" | "ARTWORK_NOT_FOUND" | "SLOT_NOT_FOUND" | "INCOMPATIBLE_SLOT";
  draft: CreatorDraft;
  swappedWithId?: string | null;
}

export interface AutoArrangePreview {
  mode: AutoArrangeMode;
  assignedCount: number;
  unassignedCount: number;
  movedCount: number;
  nextArtworks: CreatorArtworkRecord[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/**
 * Returns eligible wall slots in deterministic walking-tour order (as emitted by @our-museum/layout).
 */
export function getAssignableSlots(
  layout: MuseumLayout,
  kind: "image" | "video",
): MuseumSlot[] {
  return layout.slots.filter((s) => isSlotCompatibleWithArtwork(s, kind));
}

/**
 * Assigns an artwork to a target wall slot.
 * If another artwork already occupies `targetSlotId`, swaps their positions cleanly
 * (moving the displaced artwork to the source artwork's previous slot, or unassigned if source was unassigned).
 * Rejects nonexistent slots or incompatible kinds (e.g. placing a photo on a text or video slot).
 */
export function assignArtworkToSlot(
  draft: CreatorDraft,
  artworkId: string,
  targetSlotId: string,
): ArrangeOperationResult {
  const layout = draft.layout;
  if (!layout) {
    return { ok: false, error: "NO_LAYOUT", draft };
  }
  const source = draft.artworks.find((a) => a.id === artworkId);
  if (!source) {
    return { ok: false, error: "ARTWORK_NOT_FOUND", draft };
  }
  const targetSlot = layout.slots.find((s) => s.id === targetSlotId);
  if (!targetSlot) {
    return { ok: false, error: "SLOT_NOT_FOUND", draft };
  }
  if (!isSlotCompatibleWithArtwork(targetSlot, source.kind)) {
    return { ok: false, error: "INCOMPATIBLE_SLOT", draft };
  }

  // No-op if already in the target slot
  if (source.slotId === targetSlotId) {
    return { ok: true, draft, swappedWithId: null };
  }

  const occupant = draft.artworks.find((a) => a.slotId === targetSlotId && a.id !== artworkId) ?? null;

  // Verify reverse compatibility if swapping into source's previous slot
  let displacedNextSlot: string | null = source.slotId;
  if (occupant && displacedNextSlot) {
    const srcSlot = layout.slots.find((s) => s.id === displacedNextSlot);
    if (!srcSlot || !isSlotCompatibleWithArtwork(srcSlot, occupant.kind)) {
      displacedNextSlot = null;
    }
  }

  const nextArtworks = draft.artworks.map((a) => {
    if (a.id === artworkId) {
      return { ...a, slotId: targetSlotId };
    }
    if (occupant && a.id === occupant.id) {
      return { ...a, slotId: displacedNextSlot };
    }
    return a;
  });

  return {
    ok: true,
    swappedWithId: occupant?.id ?? null,
    draft: {
      ...draft,
      artworks: nextArtworks,
      hasManualArrangement: true,
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Moves an artwork off its wall slot into the unassigned tray without deleting the artwork.
 */
export function unassignArtworkFromSlot(
  draft: CreatorDraft,
  artworkId: string,
): CreatorDraft {
  const target = draft.artworks.find((a) => a.id === artworkId);
  if (!target || target.slotId === null) return draft;
  return {
    ...draft,
    artworks: draft.artworks.map((a) => (a.id === artworkId ? { ...a, slotId: null } : a)),
    hasManualArrangement: true,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Removes an artwork completely from the draft along with any attached voice-note metadata
 * (undoable via BoundedHistory; actual Blobs are only garbage-collected once no history
 * snapshot references them).
 */
export function removeArtworkFromDraft(
  draft: CreatorDraft,
  artworkId: string,
): CreatorDraft {
  const target = draft.artworks.find((a) => a.id === artworkId);
  if (!target) return draft;
  const remaining = draft.artworks.filter((a) => a.id !== artworkId);
  const nextVoiceNotes = { ...draft.voiceNotes };
  if (target.audioNoteId) {
    delete nextVoiceNotes[target.audioNoteId];
  }
  for (const [noteId, vn] of Object.entries(nextVoiceNotes)) {
    if (vn.artworkId === artworkId) {
      delete nextVoiceNotes[noteId];
    }
  }
  return {
    ...draft,
    artworks: remaining,
    voiceNotes: nextVoiceNotes,
    hasManualArrangement: true,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Reconciles artwork slot assignments after a layout regeneration (e.g. changing theme or counts):
 * preserves still-valid slotIds and places any newly displaced or unassigned artworks into open
 * compatible slots without silently discarding any artwork.
 */
export function reconcileArtworksWithLayout(
  artworks: readonly CreatorArtworkRecord[],
  layout: MuseumLayout,
): CreatorArtworkRecord[] {
  const slotById = new Map<string, MuseumSlot>();
  for (const s of layout.slots) slotById.set(s.id, s);

  const usedSlotIds = new Set<string>();
  const intermediate = artworks.map((a) => {
    if (a.slotId) {
      const slot = slotById.get(a.slotId);
      if (slot && isSlotCompatibleWithArtwork(slot, a.kind) && !usedSlotIds.has(a.slotId)) {
        usedSlotIds.add(a.slotId);
        return a;
      }
    }
    return { ...a, slotId: null as string | null };
  });

  // Fill open compatible slots for unassigned items (preferring non-cinema video slots before cinemaScreen)
  const openImageSlots = getAssignableSlots(layout, "image")
    .filter((s) => !usedSlotIds.has(s.id))
    .map((s) => s.id);

  const videoSlots = getAssignableSlots(layout, "video").filter((s) => !usedSlotIds.has(s.id));
  const openVideoSlots = [
    ...videoSlots.filter((s) => s.special !== "cinemaScreen"),
    ...videoSlots.filter((s) => s.special === "cinemaScreen"),
  ].map((s) => s.id);

  let imgIdx = 0;
  let vidIdx = 0;

  return intermediate.map((a, idx) => {
    if (a.slotId !== null) return { ...a, order: idx };
    if (a.kind === "image" && imgIdx < openImageSlots.length) {
      const nextSlot = openImageSlots[imgIdx]!;
      imgIdx += 1;
      return { ...a, slotId: nextSlot, order: idx };
    }
    if (a.kind === "video" && vidIdx < openVideoSlots.length) {
      const nextSlot = openVideoSlots[vidIdx]!;
      vidIdx += 1;
      return { ...a, slotId: nextSlot, order: idx };
    }
    return { ...a, slotId: null, order: idx };
  });
}

function compareByDate(a: CreatorArtworkRecord, b: CreatorArtworkRecord): number {
  const da = a.takenAt ?? "9999-99-99";
  const db = b.takenAt ?? "9999-99-99";
  if (da !== db) return da.localeCompare(db);
  return a.id.localeCompare(b.id);
}

function compareByColor(a: CreatorArtworkRecord, b: CreatorArtworkRecord): number {
  // Bucket hue into smooth chromatic wheel + tie-break by lightness and id
  if (Math.abs(a.dominantHue - b.dominantHue) > 0.5) {
    return a.dominantHue - b.dominantHue;
  }
  if (Math.abs(a.dominantLightness - b.dominantLightness) > 0.005) {
    return a.dominantLightness - b.dominantLightness;
  }
  return a.id.localeCompare(b.id);
}

function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  const rng = mulberry32(seed);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Computes a deterministic auto-arrangement preview for one of the 4 required modes:
 * - "date": chronological oldest -> newest (undated deterministically at end).
 * - "color": chromatic rainbow/hue gallery gradient flow.
 * - "story": hero/favorite piece on mainHall slot + chronological narrative arc in walking-tour order.
 * - "shuffle": seeded deterministic Fisher-Yates shuffle.
 *
 * Strictly preserves slot kind compatibility and capacity; excess artworks stay unassigned (never discarded).
 */
export function computeAutoArrangePreview(
  draft: CreatorDraft,
  mode: AutoArrangeMode,
  seedOverride?: number,
): AutoArrangePreview | null {
  const layout = draft.layout;
  if (!layout) return null;

  const images = draft.artworks.filter((a) => a.kind === "image");
  const videos = draft.artworks.filter((a) => a.kind === "video");

  const imageSlots = getAssignableSlots(layout, "image");
  const rawVideoSlots = getAssignableSlots(layout, "video");
  // Place main cinema feature cleanly on cinemaScreen when present, wall videos on gallery video slots
  const cinemaSlot = rawVideoSlots.find((s) => s.special === "cinemaScreen") ?? null;
  const wallVideoSlots = rawVideoSlots.filter((s) => s.special !== "cinemaScreen");
  const orderedVideoSlots = cinemaSlot ? [cinemaSlot, ...wallVideoSlots] : wallVideoSlots;

  const effectiveSeed =
    seedOverride ??
    hashString(`${draft.seed}:${mode}:${draft.shuffleCount}:${draft.artworks.length}`);

  let orderedImages: CreatorArtworkRecord[];
  let orderedVideos: CreatorArtworkRecord[];
  let targetImageSlots = imageSlots;

  if (mode === "date") {
    orderedImages = [...images].sort(compareByDate);
    orderedVideos = [...videos].sort(compareByDate);
  } else if (mode === "color") {
    orderedImages = [...images].sort(compareByColor);
    orderedVideos = [...videos].sort(compareByColor);
  } else if (mode === "story") {
    // Hero image (explicit favorite, or highest-resolution piece) goes to the mainHall focal slot first!
    const mainHallSlot = imageSlots.find((s) => s.special === "mainHall") ?? null;
    const chrono = [...images].sort(compareByDate);
    if (mainHallSlot && chrono.length > 0) {
      const heroIdx = chrono.findIndex((a) => a.isFavorite);
      const pickedIdx = heroIdx >= 0 ? heroIdx : Math.floor(chrono.length / 2);
      const hero = chrono[pickedIdx]!;
      const rest = chrono.filter((_, i) => i !== pickedIdx);
      orderedImages = [hero, ...rest];
      targetImageSlots = [mainHallSlot, ...imageSlots.filter((s) => s.id !== mainHallSlot.id)];
    } else {
      orderedImages = chrono;
    }
    orderedVideos = [...videos].sort((a, b) => {
      if (Boolean(a.isFavorite) !== Boolean(b.isFavorite)) return a.isFavorite ? -1 : 1;
      return compareByDate(a, b);
    });
  } else {
    orderedImages = deterministicShuffle(images, effectiveSeed);
    orderedVideos = deterministicShuffle(videos, effectiveSeed ^ 0x9e3779b9);
  }

  const slotAssignmentByArtworkId = new Map<string, { slotId: string | null; order: number }>();

  orderedImages.forEach((art, idx) => {
    const slot = targetImageSlots[idx] ?? null;
    slotAssignmentByArtworkId.set(art.id, { slotId: slot?.id ?? null, order: idx });
  });

  orderedVideos.forEach((art, idx) => {
    const slot = orderedVideoSlots[idx] ?? null;
    slotAssignmentByArtworkId.set(art.id, {
      slotId: slot?.id ?? null,
      order: orderedImages.length + idx,
    });
  });

  let assignedCount = 0;
  let unassignedCount = 0;
  let movedCount = 0;

  const nextArtworks = draft.artworks.map((a) => {
    const next = slotAssignmentByArtworkId.get(a.id);
    const nextSlotId = next ? next.slotId : null;
    const nextOrder = next ? next.order : a.order;
    if (nextSlotId) assignedCount += 1;
    else unassignedCount += 1;
    if (nextSlotId !== a.slotId) movedCount += 1;
    return { ...a, slotId: nextSlotId, order: nextOrder };
  });

  return {
    mode,
    assignedCount,
    unassignedCount,
    movedCount,
    nextArtworks,
  };
}

/**
 * Applies a computed auto-arrange preview onto the draft (clearing manual-override flag or incrementing shuffle counter).
 */
export function applyAutoArrangePreview(
  draft: CreatorDraft,
  preview: AutoArrangePreview,
): CreatorDraft {
  return {
    ...draft,
    artworks: preview.nextArtworks,
    hasManualArrangement: false,
    shuffleCount: preview.mode === "shuffle" ? draft.shuffleCount + 1 : draft.shuffleCount,
    updatedAt: new Date().toISOString(),
  };
}
