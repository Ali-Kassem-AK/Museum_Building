import { describe, expect, it } from "vitest";
import {
  applyAutoArrangePreview,
  assignArtworkToSlot,
  computeAutoArrangePreview,
  getAssignableSlots,
  reconcileArtworksWithLayout,
  removeArtworkFromDraft,
  unassignArtworkFromSlot,
} from "../src/creator/arrangeEngine";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
  type CreatorArtworkRecord,
  type CreatorDraft,
} from "../src/creator/creatorDraft";

function makeArtwork(
  idx: number,
  overrides: Partial<CreatorArtworkRecord> = {},
): CreatorArtworkRecord {
  return {
    id: `art_${idx}`,
    slotId: null,
    mediaId: `m_${idx}`,
    kind: "image",
    fileName: `photo_${idx}.jpg`,
    fingerprint: `fp_${idx}`,
    width: 1200,
    height: 900,
    thumbWidth: 256,
    thumbHeight: 192,
    largeWidth: 1024,
    largeHeight: 768,
    blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    dominantHex: "#e86a8a",
    dominantHue: (idx * 55) % 360,
    dominantLightness: 0.55,
    exifStripped: true,
    takenAt: `2024-0${1 + (idx % 9)}-1${idx % 9}`,
    order: idx,
    ...overrides,
  };
}

function makeDraftWithLayout(photoCount: number, videosEnabled = false, videoCount = 0): CreatorDraft {
  const draft = createInitialCreatorDraft(202641);
  draft.photoCountInput = String(photoCount);
  draft.videosEnabled = videosEnabled;
  draft.videoCountInput = String(videoCount);
  const res = validateAndGenerateDraftLayout(
    draft.photoCountInput,
    draft.videosEnabled,
    draft.videoCountInput,
    draft.themeId,
    draft.seed,
  );
  if (!res.ok) throw new Error(`Expected valid layout, got ${res.code}`);
  draft.layout = res.layout;
  return draft;
}

describe("Phase 4 — Size Validation, Slot Arrangement & Auto-Arrange Engine", () => {
  it("validates free-typed photo/video counts (including 0, 20, 100, 500) and rejects invalid inputs with friendly keys", () => {
    for (const count of [0, 20, 100, 500]) {
      const res = validateAndGenerateDraftLayout(String(count), false, "0", "cherry-blossom-garden", 202641);
      expect(res.ok).toBe(true);
    }

    const withVids = validateAndGenerateDraftLayout("25", true, "5", "cherry-blossom-garden", 202641);
    expect(withVids.ok).toBe(true);
    if (withVids.ok) {
      expect(withVids.layout.rooms.some((r) => r.kind === "cinema")).toBe(true);
    }

    const tooMany = validateAndGenerateDraftLayout("501", false, "0", "cherry-blossom-garden", 202641);
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.errorKey).toBe("tooManyItems");

    const badText = validateAndGenerateDraftLayout("abc", false, "0", "cherry-blossom-garden", 202641);
    expect(badText.ok).toBe(false);
    if (!badText.ok) expect(badText.errorKey).toBe("invalidPhotoCount");

    const badVideo = validateAndGenerateDraftLayout("20", true, "0", "cherry-blossom-garden", 202641);
    expect(badVideo.ok).toBe(false);
    if (!badVideo.ok) expect(badVideo.errorKey).toBe("videoCountRange");
  });

  it("supports drag/drop placement, swapping occupied slots, unassigning, removal, and invalid slot rejection", () => {
    const draft = makeDraftWithLayout(10, true, 2);
    const imgSlots = getAssignableSlots(draft.layout!, "image");
    const vidSlots = getAssignableSlots(draft.layout!, "video");
    const textSlot = draft.layout!.slots.find((s) => s.kind === "text")!;

    draft.artworks = [
      makeArtwork(1, { slotId: imgSlots[0]!.id }),
      makeArtwork(2, { slotId: imgSlots[1]!.id }),
      makeArtwork(3, { slotId: null }),
      makeArtwork(4, { kind: "video", slotId: vidSlots[0]!.id }),
    ];

    // 1. Place unassigned artwork 3 into empty slot 2
    const placed = assignArtworkToSlot(draft, "art_3", imgSlots[2]!.id);
    expect(placed.ok).toBe(true);
    expect(placed.swappedWithId).toBeNull();
    expect(placed.draft.artworks.find((a) => a.id === "art_3")?.slotId).toBe(imgSlots[2]!.id);
    expect(placed.draft.hasManualArrangement).toBe(true);

    // 2. Swap artwork 1 (slot 0) onto artwork 2 (slot 1) -> clean swap!
    const swapped = assignArtworkToSlot(placed.draft, "art_1", imgSlots[1]!.id);
    expect(swapped.ok).toBe(true);
    expect(swapped.swappedWithId).toBe("art_2");
    expect(swapped.draft.artworks.find((a) => a.id === "art_1")?.slotId).toBe(imgSlots[1]!.id);
    expect(swapped.draft.artworks.find((a) => a.id === "art_2")?.slotId).toBe(imgSlots[0]!.id);

    // 3. Reject placing image on text slot or video slot, and reject nonexistent slot
    expect(assignArtworkToSlot(swapped.draft, "art_1", textSlot.id).error).toBe("INCOMPATIBLE_SLOT");
    expect(assignArtworkToSlot(swapped.draft, "art_1", vidSlots[0]!.id).error).toBe("INCOMPATIBLE_SLOT");
    expect(assignArtworkToSlot(swapped.draft, "art_4", imgSlots[0]!.id).error).toBe("INCOMPATIBLE_SLOT");
    expect(assignArtworkToSlot(swapped.draft, "art_1", "nonexistent_slot").error).toBe("SLOT_NOT_FOUND");

    // 4. Unassign to tray preserves artwork
    const unassigned = unassignArtworkFromSlot(swapped.draft, "art_1");
    expect(unassigned.artworks.find((a) => a.id === "art_1")?.slotId).toBeNull();
    expect(unassigned.artworks.length).toBe(4);

    // 5. Remove deletes artwork cleanly
    const removed = removeArtworkFromDraft(unassigned, "art_3");
    expect(removed.artworks.length).toBe(3);
    expect(removed.artworks.some((a) => a.id === "art_3")).toBe(false);
  });

  it("respects slot capacity without silently discarding excess artworks", () => {
    const draft = makeDraftWithLayout(3, false, 0);
    const imgSlotCount = getAssignableSlots(draft.layout!, "image").length;
    const totalUploaded = imgSlotCount + 5;
    const items = Array.from({ length: totalUploaded }, (_, i) => makeArtwork(i + 1));

    const reconciled = reconcileArtworksWithLayout(items, draft.layout!);
    expect(reconciled.length).toBe(totalUploaded);
    expect(reconciled.filter((a) => a.slotId !== null).length).toBe(imgSlotCount);
    expect(reconciled.filter((a) => a.slotId === null).length).toBe(5);
  });

  it("deterministically executes all 4 auto-arrange modes (date, color, story, shuffle)", () => {
    const draft = makeDraftWithLayout(12, false, 0);
    const imgSlots = getAssignableSlots(draft.layout!, "image");
    const mainHallSlot = imgSlots.find((s) => s.special === "mainHall")!;

    draft.artworks = [
      makeArtwork(1, { takenAt: "2025-09-01", dominantHue: 280, isFavorite: false }),
      makeArtwork(2, { takenAt: "2022-03-10", dominantHue: 30, isFavorite: false }),
      makeArtwork(3, { takenAt: "2024-06-15", dominantHue: 180, isFavorite: true }),
      makeArtwork(4, { takenAt: "2023-01-20", dominantHue: 95, isFavorite: false }),
      makeArtwork(5, { takenAt: undefined, dominantHue: 10, isFavorite: false }),
    ];

    // 1. By Date: chronological oldest -> newest, undated at end
    const byDate1 = computeAutoArrangePreview(draft, "date")!;
    const byDate2 = computeAutoArrangePreview(draft, "date")!;
    expect(byDate1.nextArtworks).toEqual(byDate2.nextArtworks); // Deterministic
    const slotOrderIndex = (artId: string, list: CreatorArtworkRecord[]) => {
      const sid = list.find((a) => a.id === artId)!.slotId!;
      return imgSlots.findIndex((s) => s.id === sid);
    };
    expect(slotOrderIndex("art_2", byDate1.nextArtworks)).toBe(0); // 2022
    expect(slotOrderIndex("art_4", byDate1.nextArtworks)).toBe(1); // 2023
    expect(slotOrderIndex("art_3", byDate1.nextArtworks)).toBe(2); // 2024
    expect(slotOrderIndex("art_1", byDate1.nextArtworks)).toBe(3); // 2025
    expect(slotOrderIndex("art_5", byDate1.nextArtworks)).toBe(4); // undated

    // 2. By Color: monotonic ascending dominantHue
    const byColor = computeAutoArrangePreview(draft, "color")!;
    expect(slotOrderIndex("art_5", byColor.nextArtworks)).toBe(0); // hue 10
    expect(slotOrderIndex("art_2", byColor.nextArtworks)).toBe(1); // hue 30
    expect(slotOrderIndex("art_4", byColor.nextArtworks)).toBe(2); // hue 95
    expect(slotOrderIndex("art_3", byColor.nextArtworks)).toBe(3); // hue 180
    expect(slotOrderIndex("art_1", byColor.nextArtworks)).toBe(4); // hue 280

    // 3. Story order: places favorite hero on mainHall focal slot
    const byStory = computeAutoArrangePreview(draft, "story")!;
    expect(byStory.nextArtworks.find((a) => a.id === "art_3")?.slotId).toBe(mainHallSlot.id);

    // 4. Shuffle: deterministic for same seed/count, increments shuffleCount when applied
    const shufA = computeAutoArrangePreview(draft, "shuffle", 777)!;
    const shufB = computeAutoArrangePreview(draft, "shuffle", 777)!;
    expect(shufA.nextArtworks).toEqual(shufB.nextArtworks);
    const applied = applyAutoArrangePreview(draft, shufA);
    expect(applied.shuffleCount).toBe(1);
    expect(applied.hasManualArrangement).toBe(false);
    expect(applied.artworks.every((a) => a.slotId !== null)).toBe(true);
  });
});
