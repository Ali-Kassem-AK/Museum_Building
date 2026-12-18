import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MuseumSchema } from "@our-museum/shared";
import { t } from "@our-museum/ui";
import {
  createInitialCreatorDraft,
  validateAndGenerateDraftLayout,
} from "../src/creator/creatorDraft.js";
import { StepPreview } from "../src/creator/components/StepPreview.js";
import { GuestVisitView } from "../src/guest/GuestVisitView.js";
import { normalizeApiBaseUrl } from "../src/lib/endpoints.js";
import {
  buildGuestShareUrl,
  buildMuseumDocumentFromDraft,
} from "../src/lib/museumApiClient.js";
import { parseVisitTokenFromHash } from "../src/lib/viewport.js";
import { resolveViewFromHash, useAppStore } from "../src/store.js";

describe("Phase 5 — Frontend Share, Fragment Routing & Guest Flow", () => {
  it("routes #visit/<token> strictly via URL fragment without leaking tokens into query strings", () => {
    const token = "om_sh_0123456789abcdef0123456789abcdef01234567";
    const shareUrl = buildGuestShareUrl(token, "https://aliiis-museum-web.static.hf.space", "/");
    expect(shareUrl).toBe(`https://aliiis-museum-web.static.hf.space/#visit/${token}`);
    expect(shareUrl).not.toContain("?");

    const hash = `#visit/${token}`;
    expect(resolveViewFromHash(hash, false)).toBe("visit");
    expect(parseVisitTokenFromHash(hash)).toBe(token);
    expect(parseVisitTokenFromHash("#visit/short")).toBeNull();
    expect(parseVisitTokenFromHash("#create")).toBeNull();

    // Entering guest museum and receiving async hashchange("#walk") MUST preserve walkSession
    const draft = createInitialCreatorDraft(202659);
    const lres = validateAndGenerateDraftLayout("3", false, "0", "grand-gallery", draft.seed);
    expect(lres.ok).toBe(true);
    if (!lres.ok) return;
    useAppStore.getState().syncViewFromHash(hash);
    useAppStore.getState().enterGuestMuseum(lres.layout, { x: 0, z: 0, yawRad: 0 }, { initialCharacter: "female" });
    useAppStore.getState().syncViewFromHash("#walk");
    expect(useAppStore.getState().walkSession).not.toBeNull();
    expect(useAppStore.getState().walkSession?.initialCharacter).toBe("female");
    useAppStore.getState().exitWalk();
    expect(useAppStore.getState().view).toBe("visit");
  });

  it("normalizes API base URL cleanly with localhost-only dev fallback", () => {
    expect(
      normalizeApiBaseUrl("https://our-museum-api.our-museum-realtime-edge.workers.dev/"),
    ).toBe("https://our-museum-api.our-museum-realtime-edge.workers.dev");
    expect(normalizeApiBaseUrl(undefined, "localhost")).toBe("http://127.0.0.1:8788");
    expect(normalizeApiBaseUrl(undefined, "aliiis-museum-web.static.hf.space")).toBeNull();
  });

  it("builds a valid @our-museum/shared MuseumSchema document from a CreatorDraft", () => {
    const draft = createInitialCreatorDraft(202650);
    const res = validateAndGenerateDraftLayout("5", false, "0", "cherry-blossom-garden", draft.seed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const slot = res.layout.slots.find((s) => s.kind === "image")!;
    const readyDraft = {
      ...draft,
      title: "Our Private Museum",
      purposeText: "Anniversary memories",
      layout: res.layout,
      artworks: [
        {
          id: "ca_p5_1",
          slotId: slot.id,
          mediaId: "cm_p5_1",
          kind: "image" as const,
          fileName: "sunset.jpg",
          fingerprint: "fp_sunset",
          width: 1200,
          height: 900,
          thumbWidth: 256,
          thumbHeight: 192,
          largeWidth: 1024,
          largeHeight: 768,
          blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I",
          dominantHex: "#e67397",
          dominantHue: 340,
          dominantLightness: 68,
          exifStripped: true,
          frameStyleId: "frame_gold_ornate",
          caption: { en: "Sunset by the sea" },
          order: 0,
        },
      ],
    };

    const museum = buildMuseumDocumentFromDraft(readyDraft, "en", "mus_test_123");
    const parsed = MuseumSchema.safeParse(museum);
    expect(parsed.success).toBe(true);
    expect(museum.artworks).toHaveLength(1);
    expect(museum.artworks[0]?.caption?.en).toBe("Sunset by the sea");
  });

  it("renders StepPreview share controls and GuestVisitView waking screen in EN and AR RTL", () => {
    const draft = createInitialCreatorDraft(202651);
    const res = validateAndGenerateDraftLayout("4", false, "0", "grand-gallery", draft.seed);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const previewHtml = renderToStaticMarkup(
      createElement(StepPreview, {
        locale: "en",
        draft,
        layout: res.layout,
        apiAvailable: true,
        onWalkIn3D: () => {},
        onPublishShare: () => {},
        onStopSharing: () => {},
        onDeleteEverything: () => {},
      }),
    );
    expect(previewHtml).toContain('data-testid="share-publish-card"');
    expect(previewHtml).toContain('data-testid="share-publish-btn"');
    expect(previewHtml).toContain('data-testid="share-passcode-input"');
    expect(previewHtml).toContain('data-testid="share-expiry-select"');

    const guestHtml = renderToStaticMarkup(createElement(GuestVisitView));
    expect(guestHtml).toContain('data-testid="guest-visit-view"');
    expect(guestHtml).toContain('data-testid="guest-waking-card"');

    // Verify all Phase 5 EN & AR i18n keys exist and are non-empty
    const keys = [
      "share.cardTitle",
      "share.publishBtn",
      "share.copyBtn",
      "share.stopBtn",
      "share.deleteBtn",
      "share.errGeneric",
      "guest.wakingTitle",
      "guest.passcodeTitle",
      "guest.passcodeWrong",
      "guest.passcodeRateLimited",
      "guest.giftTitle",
      "guest.pickCharacterTitle",
      "guest.enterMuseumBtn",
      "guest.errInvalidTitle",
      "guest.errExpiredTitle",
      "guest.errRevokedTitle",
      "guest.errOfflineTitle",
    ] as const;
    for (const k of keys) {
      expect(t("en", k)).not.toBe(k);
      expect(t("ar", k)).not.toBe(k);
    }
  });
});
