import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AiRecommendRequestSchema,
  generateRuleBasedRecommendations,
  type AiRecommendationCard,
} from "@our-museum/shared";
import { applyRecommendationCardToDraft } from "../src/creator/aiDraftApply.js";
import {
  createInitialCreatorDraft,
  sanitizeLoadedDraft,
} from "../src/creator/creatorDraft.js";
import { CreatorDraftController } from "../src/creator/draftController.js";
import { AiRecommendationsPanel } from "../src/creator/components/AiRecommendationsPanel.js";
import { PhotoAiPrivacySection } from "../src/creator/components/PhotoAiPrivacySection.js";
import { requestMuseumRecommendations } from "../src/lib/museumApiClient.js";

describe("Phase 8 — Creator Wizard AI Recommendations & Photo Privacy", () => {
  it("applies Accept & Tweak cards cleanly via Undo/Redo without overwriting existing title or unrelated fields", () => {
    const initial = {
      ...createInitialCreatorDraft(202640),
      title: "My Custom Museum Title",
      recipientName: "Nour",
      purposeText: "Two years together in an elegant anniversary gallery",
    };
    const controller = new CreatorDraftController(initial, 20);

    const req = AiRecommendRequestSchema.parse({
      text: initial.purposeText,
      locale: "en",
      occasion: "anniversary",
    });
    const rec = generateRuleBasedRecommendations(req, "not_configured", 4);

    const themeCard = rec.cards.find((c) => c.category === "theme")!;
    const welcomeCard = rec.cards.find((c) => c.category === "welcome_wall")!;
    const finalCard = rec.cards.find((c) => c.category === "final_wall")!;
    const roomCard = rec.cards.find((c) => c.category === "room_concept")!;

    // 1. Accept theme card -> updates theme & occasion, PRESERVES existing custom title!
    controller.commitUndoable("ai-accept-theme", (prev) =>
      applyRecommendationCardToDraft(prev, themeCard, "en", { explicitTitleOverride: false }),
    );
    expect(controller.draft.themeId).toBe(themeCard.payload.themeId);
    expect(controller.draft.occasionTemplateId).toBe("anniversary");
    expect(controller.draft.title).toBe("My Custom Museum Title");
    expect(controller.draft.recipientName).toBe("Nour");

    // 2. Tweak theme card with explicitTitleOverride -> updates title intentionally
    const tweakedTheme: AiRecommendationCard = {
      ...themeCard,
      payload: {
        ...themeCard.payload,
        suggestedTitle: { en: "Two Years With Nour", ar: "عامان مع نور" },
      },
    };
    controller.commitUndoable("ai-tweak-theme", (prev) =>
      applyRecommendationCardToDraft(prev, tweakedTheme, "en", { explicitTitleOverride: true }),
    );
    expect(controller.draft.title).toBe("Two Years With Nour");

    // 3. Accept Welcome, Final, and Room Concept cards
    controller.commitUndoable("ai-accept-welcome", (prev) =>
      applyRecommendationCardToDraft(prev, welcomeCard, "en"),
    );
    controller.commitUndoable("ai-accept-final", (prev) =>
      applyRecommendationCardToDraft(prev, finalCard, "en"),
    );
    controller.commitUndoable("ai-accept-room", (prev) =>
      applyRecommendationCardToDraft(prev, roomCard, "en"),
    );
    expect(controller.draft.wallTexts.some((w) => w.role === "welcome")).toBe(true);
    expect(controller.draft.wallTexts.some((w) => w.role === "loveLetter")).toBe(true);
    expect(controller.draft.aiRoomConcepts?.length).toBeGreaterThanOrEqual(2);
    expect(controller.draft.aiSuggestedArrangeMode).toBeTruthy();

    // 4. Undo & Redo work cleanly
    controller.undo();
    expect(controller.draft.aiRoomConcepts).toBeUndefined();
    controller.redo();
    expect(controller.draft.aiRoomConcepts?.length).toBeGreaterThanOrEqual(2);

    // 5. Autosave serialization/restoration keeps photoAiConsent strictly OFF unless explicitly confirmed
    expect(controller.draft.photoAiConsent).toBe(false);
    const restored = sanitizeLoadedDraft(JSON.parse(JSON.stringify(controller.draft)));
    expect(restored).not.toBeNull();
    expect(restored!.photoAiConsent).toBe(false);
    expect(restored!.wallTexts.length).toBe(2);
  });

  it("renders EN & AR RTL suggestion rows in AiSuggestionsSheet, loading skeleton, and default-OFF PhotoAiPrivacySection", () => {
    const req = AiRecommendRequestSchema.parse({
      text: "أريد عمل متحف عيد ميلاد مليء بالورود والموسيقى",
      locale: "ar",
    });
    const fallbackResp = generateRuleBasedRecommendations(req, "not_configured", 3);

    const arHtml = renderToStaticMarkup(
      createElement(AiRecommendationsPanel, {
        open: true,
        onClose: () => {},
        locale: "ar",
        loading: false,
        response: fallbackResp,
        offlineFallback: false,
        errorKey: null,
        acceptedCardIds: new Set<string>([fallbackResp.cards[0]!.id]),
        dismissedCardIds: new Set<string>(),
        canUndo: true,
        canRedo: false,
        photoAiConsent: false,
        onRequestIdeas: () => {},
        onAcceptCard: () => {},
        onIgnoreCard: () => {},
        onUndo: () => {},
        onRedo: () => {},
        onChangePhotoAiConsent: () => {},
      }),
    );

    expect(arHtml).toContain('data-ai-source="fallback"');
    expect(arHtml).toContain("مقترحة من وصفك");
    expect(arHtml).toContain("استخدم");
    expect(arHtml).toContain("تعديل");
    expect(arHtml).toContain("استبعاد");
    expect(arHtml).toContain("مطبّق");
    expect(arHtml).toContain('data-testid="ai-privacy-link"');

    // Loading state + AI source metadata in EN
    const loadingHtml = renderToStaticMarkup(
      createElement(AiRecommendationsPanel, {
        open: true,
        onClose: () => {},
        locale: "en",
        loading: true,
        response: {
          ...fallbackResp,
          source: "ai",
          provider: "groq",
          model: "qwen/qwen3.8-27b",
          fallbackReason: undefined,
        },
        offlineFallback: false,
        errorKey: null,
        acceptedCardIds: new Set<string>(),
        dismissedCardIds: new Set<string>(),
        canUndo: false,
        canRedo: false,
        photoAiConsent: true,
        onRequestIdeas: () => {},
        onAcceptCard: () => {},
        onIgnoreCard: () => {},
        onUndo: () => {},
        onRedo: () => {},
        onChangePhotoAiConsent: () => {},
      }),
    );

    expect(loadingHtml).toContain("ai-loading-state");

    // Relocated Photo-AI privacy consent defaults OFF and supports ON withdrawal
    const privacyOffHtml = renderToStaticMarkup(
      createElement(PhotoAiPrivacySection, {
        locale: "en",
        photoAiConsent: false,
        onChangePhotoAiConsent: () => {},
      }),
    );
    expect(privacyOffHtml).toContain('data-photo-ai-consent="off"');
    expect(privacyOffHtml).toContain("photo-ai-consent-open-btn");

    const privacyOnHtml = renderToStaticMarkup(
      createElement(PhotoAiPrivacySection, {
        locale: "en",
        photoAiConsent: true,
        onChangePhotoAiConsent: () => {},
      }),
    );
    expect(privacyOnHtml).toContain('data-photo-ai-consent="on"');
    expect(privacyOnHtml).toContain("photo-ai-consent-withdraw-btn");
  });

  it("sends strictly text-only payload (photoAiConsent: false, zero photos) and falls back locally when offline", async () => {
    let sentBody: Record<string, unknown> | null = null;
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url, init) => {
      sentBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      throw new Error("Simulated offline network");
    }) as unknown as typeof fetch;

    try {
      const result = await requestMuseumRecommendations("https://api.example.test", {
        text: "A warm travel museum about our funny trips",
        locale: "en",
      });
      expect(sentBody).not.toBeNull();
      expect(sentBody!.photoAiConsent).toBe(false);
      expect(sentBody).not.toHaveProperty("photos");
      expect(sentBody).not.toHaveProperty("artworks");
      expect(sentBody).not.toHaveProperty("media");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.offlineFallback).toBe(true);
        expect(result.data.source).toBe("fallback");
        expect(result.data.photoAnalysisUsed).toBe(false);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
