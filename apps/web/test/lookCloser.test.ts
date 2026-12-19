import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MuseumArtwork } from "@our-museum/shared";
import {
  LookCloserModal,
  formatArtworkDate,
  resolveArtworkCaption,
} from "../src/artwork/LookCloserModal";
import { WalkInputController } from "../src/walk/walkController";

const SAMPLE_ARTWORK: MuseumArtwork = {
  id: "art_closer_1",
  slotId: "slot_1",
  media: {
    mediaId: "m_1",
    kind: "image",
    width: 4032,
    height: 3024,
    blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
  },
  frameStyleId: "frame_gold",
  caption: {
    en: "Sunset walk on the pier",
    ar: "نزهة الغروب على الرصيف",
  },
  takenAt: "2024-08-15",
  isFavorite: true,
};

const MINIMAL_ARTWORK: MuseumArtwork = {
  id: "art_minimal",
  slotId: "slot_2",
  media: {
    mediaId: "m_2",
    kind: "image",
    width: 1000,
    height: 1000,
  },
};

const VIDEO_ARTWORK: MuseumArtwork = {
  id: "art_video_1",
  slotId: "slot_vid_1",
  media: {
    mediaId: "m_v1",
    kind: "video",
    width: 1280,
    height: 720,
    durationSec: 6,
  },
  frameStyleId: "frame_thin_modern",
  caption: {
    en: "Waves at sunset",
    ar: "أمواج عند الغروب",
  },
};

describe("Phase 3 — Look Closer Artwork Modal & Input Safety", () => {
  it("renders the exact artwork caption, metadata, and LTR layout in English", () => {
    const html = renderToStaticMarkup(
      createElement(LookCloserModal, {
        context: {
          artwork: SAMPLE_ARTWORK,
          isCinemaScreen: false,
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
        locale: "en",
        onClose: () => {},
      }),
    );

    expect(html).toContain('dir="ltr"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain("Sunset walk on the pier");
    expect(html).toContain("Classic Gold");
    expect(html).toContain("Favorite memory");
    expect(html).toContain("2024");
    expect(html).toContain("Close");
  });

  it("renders Arabic caption, Arabic labels, and RTL direction correctly", () => {
    const html = renderToStaticMarkup(
      createElement(LookCloserModal, {
        context: {
          artwork: SAMPLE_ARTWORK,
          isCinemaScreen: false,
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
        locale: "ar",
        onClose: () => {},
      }),
    );

    expect(html).toContain('dir="rtl"');
    expect(html).toContain("نزهة الغروب على الرصيف");
    expect(html).toContain("إطار ذهبي كلاسيكي");
    expect(html).toContain("ذكرى مفضلة");
    expect(html).toContain("إغلاق");
  });

  it("never invents captions or dates when artwork fields are absent", () => {
    expect(resolveArtworkCaption(MINIMAL_ARTWORK, "en")).toBeNull();
    expect(resolveArtworkCaption(MINIMAL_ARTWORK, "ar")).toBeNull();
    expect(formatArtworkDate(MINIMAL_ARTWORK.takenAt, "en")).toBeNull();

    const html = renderToStaticMarkup(
      createElement(LookCloserModal, {
        context: {
          artwork: MINIMAL_ARTWORK,
          isCinemaScreen: false,
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
        },
        locale: "en",
        onClose: () => {},
      }),
    );

    expect(html).not.toContain('data-testid="look-closer-caption"');
    expect(html).not.toContain('data-testid="look-closer-date"');
    expect(html).not.toContain('data-testid="look-closer-favorite"');
  });

  it("renders Play/Pause and Mute/Unmute controls for video artworks and cinema screens", () => {
    const html = renderToStaticMarkup(
      createElement(LookCloserModal, {
        context: {
          artwork: VIDEO_ARTWORK,
          isCinemaScreen: true,
          previewUrl: "data:image/png;base64,iVBORw0KGgo=",
          videoState: {
            id: VIDEO_ARTWORK.id,
            isCinemaScreen: true,
            state: "playing",
            muted: true,
            distanceM: 3,
            userPaused: false,
            hasSurface: true,
            errorReason: null,
          },
        },
        locale: "en",
        onClose: () => {},
      }),
    );

    expect(html).toContain("Cinema Screen");
    expect(html).toContain("Pause");
    expect(html).toContain("Unmute");
    expect(html).toContain("Playing muted");
  });

  it("returns null when closed and clearing WalkInputController leaves movement healthy", () => {
    const closedHtml = renderToStaticMarkup(
      createElement(LookCloserModal, {
        context: null,
        locale: "en",
        onClose: () => {},
      }),
    );
    expect(closedHtml).toBe("");

    // Opening Look Closer clears held movement; closing resumes clean movement without stuck keys
    const input = new WalkInputController();
    input.setKey("w", true);
    input.startJoystick(1, 0.2, 0.8);
    expect(input.getMovementIntent().forward).toBeGreaterThan(0);

    // Simulate opening Look Closer -> clearAll()
    input.clearAll();
    const pausedVec = input.getMovementIntent();
    expect(pausedVec.right).toBe(0);
    expect(pausedVec.forward).toBe(0);

    // After closing Look Closer, walking works normally again
    input.setKey("w", true);
    expect(input.getMovementIntent().forward).toBe(1);
    input.setKey("w", false);
    expect(input.getMovementIntent().forward).toBe(0);
  });
});
