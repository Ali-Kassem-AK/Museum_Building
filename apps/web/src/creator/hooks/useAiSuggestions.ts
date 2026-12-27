import { useCallback, useEffect, useRef, useState } from "react";
import type { AiRecommendationCard, AiRecommendResponse, OccasionTemplateId } from "@our-museum/shared";
import type { MuseumLayout } from "@our-museum/shared";
import { requestMuseumRecommendations } from "../../lib/museumApiClient.js";
import { applyRecommendationCardToDraft } from "../aiDraftApply.js";
import type { CreatorDraft } from "../creatorDraft.js";

export type AiErrorKey = "tooShort" | "rateLimited" | null;

export interface UseAiSuggestionsArgs {
  apiBaseUrl: string | null;
  locale: "en" | "ar";
  purposeText: string;
  occasionTemplateId: OccasionTemplateId;
  activeLayout: MuseumLayout | null;
  commitUndoableDraft: (label: string, updater: (prev: CreatorDraft) => CreatorDraft) => boolean;
}

export function useAiSuggestions({
  apiBaseUrl,
  locale,
  purposeText,
  occasionTemplateId,
  activeLayout,
  commitUndoableDraft,
}: UseAiSuggestionsArgs) {
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<AiRecommendResponse | null>(null);
  const [aiOfflineFallback, setAiOfflineFallback] = useState(false);
  const [aiErrorKey, setAiErrorKey] = useState<AiErrorKey>(null);
  const [acceptedAiCardIds, setAcceptedAiCardIds] = useState<Set<string>>(() => new Set());
  const [dismissedAiCardIds, setDismissedAiCardIds] = useState<Set<string>>(() => new Set());
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
    };
  }, []);

  const clearTooShortErrorIfValid = useCallback(
    (nextVal: string) => {
      if (aiErrorKey === "tooShort" && nextVal.trim().length >= 4) {
        setAiErrorKey(null);
      }
    },
    [aiErrorKey],
  );

  const requestIdeas = useCallback(
    (forceFallback = false) => {
      const trimmed = purposeText.trim();
      if (trimmed.length < 4) {
        setAiErrorKey("tooShort");
        return false;
      }
      aiAbortRef.current?.abort();
      const controller = new AbortController();
      aiAbortRef.current = controller;
      setAiErrorKey(null);
      setAiLoading(true);
      void requestMuseumRecommendations(apiBaseUrl, {
        text: trimmed,
        locale,
        occasion: occasionTemplateId !== "custom" ? occasionTemplateId : undefined,
        forceFallback,
        signal: controller.signal,
      }).then((result) => {
        if (controller.signal.aborted) return;
        setAiLoading(false);
        if (!result.ok) {
          setAiErrorKey(result.code === "AI_RATE_LIMITED" ? "rateLimited" : "tooShort");
          return;
        }
        setAiResponse(result.data);
        setAiOfflineFallback(result.offlineFallback);
        setAcceptedAiCardIds(new Set());
        setDismissedAiCardIds(new Set());
      });
      return true;
    },
    [apiBaseUrl, locale, occasionTemplateId, purposeText],
  );

  const acceptCard = useCallback(
    (card: AiRecommendationCard, explicitTitleOverride = false) => {
      commitUndoableDraft(`ai-accept-${card.category}`, (prev) =>
        applyRecommendationCardToDraft(prev, card, locale, {
          explicitTitleOverride,
          activeLayout,
        }),
      );
      setAcceptedAiCardIds((prev) => {
        const next = new Set(prev);
        next.add(card.id);
        return next;
      });
    },
    [activeLayout, commitUndoableDraft, locale],
  );

  const ignoreCard = useCallback((cardId: string) => {
    setDismissedAiCardIds((prev) => {
      const next = new Set(prev);
      next.add(cardId);
      return next;
    });
  }, []);

  const restoreCard = useCallback((cardId: string) => {
    setDismissedAiCardIds((prev) => {
      if (!prev.has(cardId)) return prev;
      const next = new Set(prev);
      next.delete(cardId);
      return next;
    });
  }, []);

  const resetAi = useCallback(() => {
    aiAbortRef.current?.abort();
    setAiLoading(false);
    setAiResponse(null);
    setAiOfflineFallback(false);
    setAiErrorKey(null);
    setAcceptedAiCardIds(new Set());
    setDismissedAiCardIds(new Set());
  }, []);

  return {
    aiLoading,
    aiResponse,
    aiOfflineFallback,
    aiErrorKey,
    acceptedAiCardIds,
    dismissedAiCardIds,
    clearTooShortErrorIfValid,
    requestIdeas,
    acceptCard,
    ignoreCard,
    restoreCard,
    resetAi,
  };
}
