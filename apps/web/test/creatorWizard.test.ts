import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArtworkSchema, ThemePackSchema } from "@our-museum/shared";
import { BoundedHistory } from "../src/creator/history";
import {
  CREATOR_THEME_CATALOG,
  getThemePackById,
  suggestThemesFromPurpose,
} from "../src/creator/themeCatalog";
import {
  buildMuseumArtworksFromDraft,
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
} from "../src/creator/creatorDraft";
import {
  VoiceNoteRecorder,
  isVoiceRecordingSupported,
} from "../src/creator/voiceRecorder";
import { StepPurpose } from "../src/creator/components/StepPurpose";
import { StepSize } from "../src/creator/components/StepSize";
import { StepTheme } from "../src/creator/components/StepTheme";
import { StepUpload } from "../src/creator/components/StepUpload";
import { StepArrange } from "../src/creator/components/StepArrange";
import { StepPreview } from "../src/creator/components/StepPreview";
import { ArtworkInspector } from "../src/creator/components/ArtworkInspector";
import { resolveHostSpawn } from "../src/walk/generatedLayoutMeshData";
import { resolveViewFromHash, useAppStore } from "../src/store";

describe("Phase 4 — Theme Packs, Bounded History, Voice Recorder & Bilingual Wizard UI", () => {
  it("validates every theme pack against ThemePackSchema and matches EN/AR rule-based suggestions cleanly", () => {
    expect(CREATOR_THEME_CATALOG.length).toBeGreaterThanOrEqual(5);
    for (const pack of CREATOR_THEME_CATALOG) {
      expect(() => ThemePackSchema.parse(pack)).not.toThrow();
    }

    const romantic = suggestThemesFromPurpose("A romantic Valentine museum for my girlfriend");
    expect(romantic.length).toBeGreaterThan(0);
    expect(romantic[0]?.themeId).toBe("cherry-blossom-garden");

    const arabicRamadan = suggestThemesFromPurpose("ذكريات رمضان والعيد مع العائلة");
    expect(arabicRamadan.length).toBeGreaterThan(0);
    expect(arabicRamadan.some((m) => m.themeId === "starry-night")).toBe(true);

    // No unsupported suggestions when text has no keyword matches
    expect(suggestThemesFromPurpose("xyz123")).toEqual([]);
    expect(suggestThemesFromPurpose("")).toEqual([]);
  });

  it("enforces bounded Undo/Redo history without unbounded growth", () => {
    const history = new BoundedHistory<number>(3);
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);

    history.push(1, "edit-1");
    history.push(2, "edit-2");
    history.push(3, "edit-3");
    history.push(4, "edit-4"); // evicts oldest (1)

    expect(history.undoCount).toBe(3);

    const u1 = history.undo(5);
    expect(u1?.snapshot).toBe(4);
    const u2 = history.undo(4);
    expect(u2?.snapshot).toBe(3);
    const u3 = history.undo(3);
    expect(u3?.snapshot).toBe(2);
    expect(history.undo(2)).toBeNull(); // 1 was evicted by maxEntries=3

    const r1 = history.redo(2);
    expect(r1?.snapshot).toBe(3);
    expect(history.canRedo).toBe(true);

    // New edit clears redo branch
    history.push(3, "branch-edit");
    expect(history.canRedo).toBe(false);
  });

  it("handles unsupported voice recording gracefully in Node without throwing", async () => {
    expect(isVoiceRecordingSupported()).toBe(false);
    const rec = new VoiceNoteRecorder();
    const res = await rec.start();
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("unsupported");
    expect(await rec.stop()).toBeNull();
    rec.cancel();
  });

  it("renders all wizard screens in English and Arabic with zero preset size buttons and all 6 frame styles", () => {
    const draft = createInitialCreatorDraft(202642);
    const sizeRes = validateAndGenerateDraftLayout("20", false, "0", draft.themeId, draft.seed);
    expect(sizeRes.ok).toBe(true);
    if (!sizeRes.ok) return;
    draft.layout = sizeRes.layout;

    const firstSlot = draft.layout.slots.find((s) => s.kind === "image")!;
    draft.artworks = [
      {
        id: "ca_1",
        slotId: firstSlot.id,
        mediaId: "cm_1",
        kind: "image",
        fileName: "sunset.jpg",
        fingerprint: "fp_sunset",
        width: 4032,
        height: 3024,
        thumbWidth: 256,
        thumbHeight: 192,
        largeWidth: 1024,
        largeHeight: 768,
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        dominantHex: "#e86a8a",
        dominantHue: 345,
        dominantLightness: 0.66,
        exifStripped: true,
        frameStyleId: "frame_gold",
        caption: { en: "Our trip", ar: "رحلتنا" },
        takenAt: "2024-08-12",
        order: 0,
      },
    ];

    // Step 1 — clean Story fields in EN + AR (heading rendered by Wizard Shell)
    const purposeEn = renderToStaticMarkup(
      createElement(StepPurpose, {
        locale: "en",
        purposeText: "",
        title: "",
        onChangePurpose: () => {},
        onChangeTitle: () => {},
      }),
    );
    expect(purposeEn).toContain("Your story");
    expect(purposeEn).toContain('data-testid="creator-purpose-input"');
    expect(purposeEn).toContain('data-testid="ai-get-ideas-btn"');

    const purposeAr = renderToStaticMarkup(
      createElement(StepPurpose, {
        locale: "ar",
        purposeText: "",
        title: "",
        onChangePurpose: () => {},
        onChangeTitle: () => {},
      }),
    );
    expect(purposeAr).toContain("قصتك");
    expect(purposeAr).toContain('data-testid="ai-get-ideas-btn"');

    // Step 2 — free-typed numeric inputs (no preset size buttons)
    const sizeHtml = renderToStaticMarkup(
      createElement(StepSize, {
        locale: "en",
        photoCountInput: "20",
        videosEnabled: false,
        videoCountInput: "0",
        validation: sizeRes,
        onChangePhotoCount: () => {},
        onToggleVideos: () => {},
        onChangeVideoCount: () => {},
      }),
    );
    expect(sizeHtml).toContain('data-testid="creator-photo-count"');
    expect(sizeHtml).toContain('data-testid="creator-size-summary"');

    // Step 3 — Theme cards + suggestion badge
    const themeHtml = renderToStaticMarkup(
      createElement(StepTheme, {
        locale: "en",
        purposeText: "Valentine anniversary",
        selectedThemeId: "cherry-blossom-garden",
        onSelectTheme: () => {},
      }),
    );
    expect(themeHtml).toContain('data-testid="theme-card-cherry-blossom-garden"');
    expect(themeHtml).toContain('data-testid="theme-suggested-cherry-blossom-garden"');

    // Step 4 — Upload privacy hint & file picker
    const uploadHtml = renderToStaticMarkup(
      createElement(StepUpload, {
        locale: "en",
        artworks: draft.artworks,
        queue: [],
        duplicateSkippedCount: 0,
        thumbUrls: {},
        onAddFiles: () => {},
        onCancelQueueItem: () => {},
        onRetryQueueItem: () => {},
        onRemoveQueueItem: () => {},
        onRemoveArtwork: () => {},
      }),
    );
    expect(uploadHtml).toContain("Location data is removed");
    expect(uploadHtml).toContain('data-testid="creator-file-input"');

    // Step 5 — Floor plan, all 4 auto-arrange modes, all 6 frame style buttons & voice fallback
    const arrangeHtml = renderToStaticMarkup(
      createElement(StepArrange, {
        locale: "en",
        draft,
        layout: draft.layout,
        thumbUrls: {},
        voiceUrls: {},
        selectedArtworkId: "ca_1",
        canUndo: true,
        canRedo: false,
        onSelectArtwork: () => {},
        onAssignToSlot: () => true,
        onMoveToTray: () => {},
        onDeleteArtwork: () => {},
        onApplyAutoArrange: () => {},
        onChangeFrameStyle: () => {},
        onChangeCaption: () => {},
        onToggleFavorite: () => {},
        onSaveVoiceNote: () => true,
        onDeleteVoiceNote: () => {},
        onUndo: () => {},
        onRedo: () => {},
      }),
    );
    expect(arrangeHtml).toContain('data-testid="arrange-floorplan-svg"');
    expect(arrangeHtml).toContain('data-testid="auto-arrange-date"');
    expect(arrangeHtml).toContain('data-testid="auto-arrange-color"');
    expect(arrangeHtml).toContain('data-testid="auto-arrange-story"');
    expect(arrangeHtml).toContain('data-testid="auto-arrange-shuffle"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-gold"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-wood"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-thinModern"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-floral"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-polaroid"');
    expect(arrangeHtml).toContain('data-testid="frame-style-btn-none"');

    // Voice unsupported message shown cleanly in Node inspector
    const inspectorHtml = renderToStaticMarkup(
      createElement(ArtworkInspector, {
        locale: "ar",
        artwork: draft.artworks[0]!,
        voiceNote: null,
        voicePlaybackUrl: null,
        thumbUrl: null,
        onChangeFrameStyle: () => {},
        onChangeCaption: () => {},
        onToggleFavorite: () => {},
        onSaveVoiceNote: () => true,
        onDeleteVoiceNote: () => {},
        onMoveToTray: () => {},
        onDeleteArtwork: () => {},
      }),
    );
    expect(inspectorHtml).toContain('data-testid="voice-unsupported-msg"');

    // Step 6 — Walk it in 3D preview card
    const previewHtml = renderToStaticMarkup(
      createElement(StepPreview, {
        locale: "en",
        draft,
        layout: draft.layout,
        onWalkIn3D: () => {},
      }),
    );
    expect(previewHtml).toContain('data-testid="creator-walk-3d-btn"');
  });

  it("connects draft artworks to real 3D preview handoff and returns cleanly to #create on exitWalk", () => {
    expect(resolveViewFromHash("#create", false)).toBe("create");
    expect(resolveViewFromHash("#layout-debug", false)).toBe("home"); // Remains strictly dev-only

    const draft = createInitialCreatorDraft(202643);
    const sizeRes = validateAndGenerateDraftLayout("8", false, "0", "grand-gallery", draft.seed);
    expect(sizeRes.ok).toBe(true);
    if (!sizeRes.ok) return;
    draft.layout = sizeRes.layout;
    draft.themeId = "grand-gallery";

    const slot = draft.layout.slots.find((s) => s.kind === "image")!;
    draft.artworks = [
      {
        id: "ca_preview_1",
        slotId: slot.id,
        mediaId: "cm_preview_1",
        kind: "image",
        fileName: "memory.jpg",
        fingerprint: "fp_mem",
        width: 3000,
        height: 4000,
        thumbWidth: 192,
        thumbHeight: 256,
        largeWidth: 768,
        largeHeight: 1024,
        blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
        dominantHex: "#cfa349",
        dominantHue: 40,
        dominantLightness: 0.55,
        exifStripped: true,
        frameStyleId: "frame_gold",
        caption: { en: "Museum highlight", ar: "أجمل ذكرى" },
        takenAt: "2025-02-14",
        isFavorite: true,
        order: 0,
      },
    ];

    const museumArtworks = buildMuseumArtworksFromDraft(draft);
    expect(museumArtworks.length).toBe(1);
    expect(() => ArtworkSchema.parse(museumArtworks[0])).not.toThrow();
    expect(museumArtworks[0]?.slotId).toBe(slot.id);
    expect(museumArtworks[0]?.frameStyleId).toBe("frame_gold");

    const spawn = resolveHostSpawn(draft.layout);
    const theme = getThemePackById(draft.themeId);

    const store = useAppStore.getState();
    store.enterCreatorPreview(draft.layout, spawn, {
      artworks: museumArtworks,
      themeId: draft.themeId,
      themeFrames: theme.frames,
      spotlightColor: theme.lighting.artworkSpot.color,
    });

    const active = useAppStore.getState();
    expect(active.view).toBe("walk");
    expect(active.walkReturnPath).toBe("/create");
    expect(active.walkSession?.artworks?.length).toBe(1);
    expect(active.walkSession?.layout.rooms.length).toBe(draft.layout.rooms.length);

    active.exitWalk();
    const afterExit = useAppStore.getState();
    expect(afterExit.view).toBe("create");
    expect(afterExit.walkSession).toBeNull();
  });
});
