import {
  AI_MAX_OUTPUT_TOKENS,
  AI_PROVIDER_TIMEOUT_MS,
  AI_RECOMMENDATION_SCHEMA_VERSION,
  AVAILABLE_THEME_IDS,
  DEFAULT_GROQ_MODEL,
  WALL_TEXT_FONT_IDS,
  WALL_TEXT_STYLE_IDS,
  buildGroqRecommendationJsonSchema,
  buildAiRecommenderSystemPrompt,
  buildAiRecommenderUserPrompt,
  extractJsonFromModelText,
  generateRuleBasedRecommendations,
  validateModelRecommendationPayload,
  type AiFallbackReason,
  type AiModelPayload,
  type AiRecommendRequest,
  type AiRecommendResponse,
} from "@our-museum/shared";

/**
 * Phase 8 — Server-side Groq AI Recommendation Adapter (`qwen/qwen3.8-27b`).
 *
 * Security & reliability invariants:
 * - API key stays strictly server-side (Cloudflare Worker encrypted secret or server env).
 * - Never logs `GROQ_API_KEY`, raw user descriptions, or personal content.
 * - Never sends photos, thumbnails, posters, or EXIF metadata (`photoAnalysisUsed: false`).
 * - Bounded request deadline (`AI_PROVIDER_TIMEOUT_MS = 6_500 ms`) guarantees `< 8 s` end-to-end
 *   response even when Groq is slow, rate-limited, or unavailable.
 * - Uses Groq JSON Schema structured output AND independent strict Zod + registry validation.
 * - Works identically in Node.js (Fastify) and Cloudflare Workers (`workerd`).
 */

export const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";

export type AiProviderAttemptResult =
  | {
      ok: true;
      model: string;
      payload: AiModelPayload;
    }
  | {
      ok: false;
      model: string;
      reason: AiFallbackReason;
    };

export interface AiRecommendationProviderPort {
  readonly isConfigured: boolean;
  readonly isDisabled: boolean;
  readonly model: string;
  generate(req: AiRecommendRequest): Promise<AiProviderAttemptResult>;
}

export interface GroqProviderConfig {
  apiKey?: string | undefined;
  model?: string | undefined;
  disabled?: boolean | undefined;
  endpointUrl?: string | undefined;
  timeoutMs?: number | undefined;
  maxTokens?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface AiMetricsSnapshot {
  totalRequests: number;
  aiSuccessCount: number;
  fallbackCount: number;
  validationFailureCount: number;
  timeoutCount: number;
  providerRateLimitCount: number;
  providerErrorCount: number;
  avgLatencyMs: number;
}

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

export class AiRecommendationMetrics {
  private totalRequests = 0;
  private aiSuccessCount = 0;
  private fallbackCount = 0;
  private validationFailureCount = 0;
  private timeoutCount = 0;
  private providerRateLimitCount = 0;
  private providerErrorCount = 0;
  private totalLatencyMs = 0;

  record(source: "ai" | "fallback", latencyMs: number, fallbackReason?: AiFallbackReason): void {
    this.totalRequests += 1;
    this.totalLatencyMs += Math.max(0, latencyMs);
    if (source === "ai") {
      this.aiSuccessCount += 1;
      return;
    }
    this.fallbackCount += 1;
    if (fallbackReason === "invalid_output") this.validationFailureCount += 1;
    else if (fallbackReason === "timeout") this.timeoutCount += 1;
    else if (fallbackReason === "rate_limited") this.providerRateLimitCount += 1;
    else if (fallbackReason === "provider_error") this.providerErrorCount += 1;
  }

  snapshot(): AiMetricsSnapshot {
    return {
      totalRequests: this.totalRequests,
      aiSuccessCount: this.aiSuccessCount,
      fallbackCount: this.fallbackCount,
      validationFailureCount: this.validationFailureCount,
      timeoutCount: this.timeoutCount,
      providerRateLimitCount: this.providerRateLimitCount,
      providerErrorCount: this.providerErrorCount,
      avgLatencyMs:
        this.totalRequests > 0 ? Math.round(this.totalLatencyMs / this.totalRequests) : 0,
    };
  }
}

export function resolveGroqModel(rawModel?: string | null): string {
  const trimmed = rawModel?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_GROQ_MODEL;
}

export function isAiDisabledFlag(raw?: string | boolean | null): boolean {
  if (typeof raw === "boolean") return raw;
  if (!raw) return false;
  const v = raw.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export class GroqRecommendationProvider implements AiRecommendationProviderPort {
  private readonly apiKey: string | undefined;
  public readonly model: string;
  public readonly isDisabled: boolean;
  private readonly endpointUrl: string;
  private readonly timeoutMs: number;
  private readonly maxTokens: number;
  private readonly fetchFn: typeof fetch;

  constructor(config: GroqProviderConfig = {}) {
    const trimmedKey = config.apiKey?.trim();
    this.apiKey = trimmedKey && trimmedKey.length >= 12 ? trimmedKey : undefined;
    this.model = resolveGroqModel(config.model);
    this.isDisabled = Boolean(config.disabled);
    this.endpointUrl = (config.endpointUrl?.trim() || GROQ_CHAT_COMPLETIONS_URL).replace(/\/+$/, "");
    this.timeoutMs = Math.max(500, Math.min(AI_PROVIDER_TIMEOUT_MS, config.timeoutMs ?? AI_PROVIDER_TIMEOUT_MS));
    this.maxTokens = Math.max(256, Math.min(AI_MAX_OUTPUT_TOKENS, config.maxTokens ?? AI_MAX_OUTPUT_TOKENS));
    // Important: wrap global fetch in an arrow function to avoid Cloudflare Workers
    // `TypeError: Illegal invocation` when called from a class property.
    this.fetchFn = config.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey) && !this.isDisabled;
  }

  async generate(req: AiRecommendRequest): Promise<AiProviderAttemptResult> {
    if (this.isDisabled) {
      return { ok: false, model: this.model, reason: "disabled" };
    }
    if (!this.apiKey) {
      return { ok: false, model: this.model, reason: "not_configured" };
    }

    const allowedThemes =
      req.availableThemeIds && req.availableThemeIds.length > 0
        ? req.availableThemeIds
        : AVAILABLE_THEME_IDS;
    const allowedStyles =
      req.availableWallStyles && req.availableWallStyles.length > 0
        ? req.availableWallStyles
        : WALL_TEXT_STYLE_IDS;
    const allowedFonts =
      req.availableFontIds && req.availableFontIds.length > 0
        ? req.availableFontIds
        : WALL_TEXT_FONT_IDS;

    const systemPrompt = buildAiRecommenderSystemPrompt(allowedThemes, allowedStyles, allowedFonts);
    const userPrompt = buildAiRecommenderUserPrompt(req);
    const jsonSchema = buildGroqRecommendationJsonSchema(allowedThemes, allowedStyles, allowedFonts);

    const requestBody = {
      model: this.model,
      temperature: 0.45,
      max_completion_tokens: this.maxTokens,
      reasoning_effort: "none",
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "our_museum_recommendations",
          strict: true,
          schema: jsonSchema,
        },
      },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const response = await this.fetchFn(this.endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (response.status === 429) {
        return { ok: false, model: this.model, reason: "rate_limited" };
      }
      if (!response.ok) {
        return { ok: false, model: this.model, reason: "provider_error" };
      }

      let rawJson: GroqChatCompletionResponse;
      try {
        rawJson = (await response.json()) as GroqChatCompletionResponse;
      } catch {
        return { ok: false, model: this.model, reason: "invalid_output" };
      }

      const rawContent = rawJson.choices?.[0]?.message?.content;
      if (typeof rawContent !== "string" || !rawContent.trim()) {
        return { ok: false, model: this.model, reason: "invalid_output" };
      }

      const cleaned = extractJsonFromModelText(rawContent);
      let parsedContent: unknown;
      try {
        parsedContent = JSON.parse(cleaned);
      } catch {
        return { ok: false, model: this.model, reason: "invalid_output" };
      }

      const validated = validateModelRecommendationPayload(
        parsedContent,
        allowedThemes,
        allowedStyles,
        allowedFonts,
      );
      if (!validated.ok) {
        return { ok: false, model: this.model, reason: "invalid_output" };
      }

      return {
        ok: true,
        model: this.model,
        payload: validated.data,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return { ok: false, model: this.model, reason: "timeout" };
      }
      return { ok: false, model: this.model, reason: "provider_error" };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Runs the bounded AI-first + guaranteed rule-based fallback recommendation pipeline.
 * Always returns a strictly valid `AiRecommendResponse` with `photoAnalysisUsed: false`.
 */
export async function executeRecommendationPipeline(
  req: AiRecommendRequest,
  provider: AiRecommendationProviderPort | undefined,
  metrics: AiRecommendationMetrics,
  nowFn: () => number = () => Date.now(),
): Promise<AiRecommendResponse> {
  const startedAt = nowFn();

  if (req.forceFallback) {
    const fallback = generateRuleBasedRecommendations(req, "disabled", Math.max(0, nowFn() - startedAt));
    metrics.record("fallback", fallback.latencyMs, "disabled");
    return fallback;
  }

  if (!provider) {
    const fallback = generateRuleBasedRecommendations(
      req,
      "not_configured",
      Math.max(0, nowFn() - startedAt),
    );
    metrics.record("fallback", fallback.latencyMs, "not_configured");
    return fallback;
  }

  const attempt = await provider.generate(req);
  const latencyMs = Math.max(0, Math.round(nowFn() - startedAt));

  if (attempt.ok) {
    metrics.record("ai", latencyMs);
    return {
      ok: true,
      schemaVersion: AI_RECOMMENDATION_SCHEMA_VERSION,
      source: "ai",
      provider: "groq",
      model: attempt.model,
      latencyMs,
      photoAnalysisUsed: false,
      summary: attempt.payload.summary,
      detectedOccasion: attempt.payload.detectedOccasion,
      cards: attempt.payload.cards,
    };
  }

  const fallback = generateRuleBasedRecommendations(req, attempt.reason, latencyMs);
  metrics.record("fallback", latencyMs, attempt.reason);
  return fallback;
}
