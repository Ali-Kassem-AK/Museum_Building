# Phase 8 — AI Recommendations (`qwen/qwen3.8-27b` + Rule-Based Fallback)

## 1. Overview & Zero-Cost Architecture

Phase 8 adds personalized, actionable museum recommendations directly inside Step 1 (`StepPurpose`) of the **Creator Wizard**, keeping the entire system strictly **$0/month with zero credit card**:

- **Production Entry Point (`apps/api-edge` → `our-museum-api`):** `POST /api/ai/recommend` runs on the existing Cloudflare Workers Free API using a testable, isolated native-`fetch` Groq adapter (`apps/api/src/core/aiRecommendations.ts`) shared identically with Fastify (`apps/api`).
- **Python Reference Service (`apps/ai`):** FastAPI service (`POST /recommend`, `GET /health`) using the official **`groq` Python SDK** (`from groq import Groq`) pinned to the exact same default model, request/response JSON contract (`1.0.0`), strict validation, and multi-signal EN+AR rule-based fallback.
- **Browser Isolation:** The browser NEVER communicates with Groq directly and NEVER holds or receives `GROQ_API_KEY`.

## 2. Mandatory Model & Server-Side Secret Configuration

- **Provider:** Groq Chat Completions API (`https://api.groq.com/openai/v1/chat/completions`)
- **Mandatory Model ID:** `qwen/qwen3.8-27b` (configurable via server-side `GROQ_MODEL`, strictly defaulting to `qwen/qwen3.8-27b` — never silently substituted)
- **Secret Name:** `GROQ_API_KEY` (encrypted Cloudflare Worker secret on `our-museum-api`, or environment variable locally for `apps/api` / `apps/ai`; NEVER committed, logged, or placed in `VITE_*` variables)
- **Optional Kill Switch:** `AI_DISABLED=true` forces immediate rule-based fallback mode on the server.

### Setting the rotated `GROQ_API_KEY` securely (one-time command)

```powershell
cd apps/api-edge
npx wrangler secret put GROQ_API_KEY
```

Paste the freshly rotated Groq key when prompted. Confirm `/health` reports `"aiConfigured": true` and `"aiModel": "qwen/qwen3.8-27b"` without echoing the key.

## 3. Versioned API Contract (`schemaVersion: "1.0.0"`)

### `POST /api/ai/recommend` (Cloudflare Worker & Fastify) / `POST /recommend` (FastAPI)

**Request (`.strict()`, max `16 KiB` body, strictly text-only):**

```json
{
  "text": "I want to make a romantic museum for my girlfriend. We have been together for two years.",
  "locale": "en",
  "occasion": "anniversary",
  "availableThemeIds": ["cherry-blossom-garden", "grand-gallery", "white-cube", "starry-night", "cozy-cottage"],
  "availableWallStyles": ["golden-engraved", "neon", "chalkboard", "handwritten-ink", "calligraphy", "animated-brush", "flower-wreath", "string-lights", "balloons", "carved-stone", "confetti"],
  "availableFontIds": ["playfair", "caveat", "nunito", "jakarta", "cairo", "amiri", "aref-ruqaa", "marhey"],
  "photoAiConsent": false
}
```

- `text`: sanitized string, `4..1000` characters.
- `photoAiConsent`: defaults to `false`; ordinary recommendations NEVER accept or process photos (`photos`, `artworks`, `media`, or unexpected properties are rejected with HTTP `400 INVALID_AI_REQUEST`).
- `forceFallback`: optional boolean for explicit fallback verification.

**Response (`AiRecommendResponseSchema`):**

- `ok: true`, `schemaVersion: "1.0.0"`
- `source: "ai" | "fallback"`, `provider: "groq" | "rule-based"`, `model: "qwen/qwen3.8-27b" | "rule-based-v1"`
- `fallbackReason?: "not_configured" | "disabled" | "timeout" | "rate_limited" | "provider_error" | "invalid_output"`
- `latencyMs`: real server-measured round-trip latency
- `photoAnalysisUsed: false` (literal constant)
- `summary: { en, ar }`, `detectedOccasion`
- `cards`: 3–7 unique, strictly validated, individually actionable cards across 6 categories:
  1. `theme` (valid existing `themeId`, `occasionTemplateId`, `suggestedTitle`)
  2. `welcome_wall` (Lobby Welcome Wall text + real Phase 7 `styleId`, `fontId`, `color`, `animation`)
  3. `final_wall` (Final Message Wall text + style/font/color/animation)
  4. `wall_quote` (Custom Gallery Wall Quote + style/font/color/animation)
  5. `room_concept` (2–5 room journey concepts + `suggestedArrangeMode`)
  6. `guestbook_prompt` (Guestbook Wall title prompt + style/font/color)

## 4. Structured Output, Validation & Prompt-Injection Defense

- Requests Groq JSON Schema structured output (`response_format: { type: "json_schema", strict: true }`), `reasoning_effort: "none"`, `temperature: 0.45`, `max_completion_tokens: 1200`.
- Strips any `<think>...</think>` blocks or markdown fences before JSON parsing so internal reasoning is never exposed.
- Validates independently via `AiModelPayloadSchema` (Zod) / `AiModelPayload` (Pydantic v2) AND checks every `themeId`, `styleId`, and `fontId` against actual project registries.
- Rejects duplicate card IDs, HTML tags, `javascript:`/`data:` URIs, event handlers, and external URLs (`http://`, `https://`, `www.`).
- Wraps creator descriptions inside `<creator_description>...</creator_description>` untrusted-data boundaries.

## 5. Multi-Signal Rule-Based Fallback (EN + AR)

Works immediately with **zero API key** and triggers automatically on missing key, `AI_DISABLED`, timeout (`6,500 ms` server deadline / `7,800 ms` client deadline — guaranteeing `< 8 s` end-to-end), HTTP `429`, `5xx`, malformed JSON, or schema validation failure:

- Scores English and Arabic phrases across romantic/relationship, anniversary, birthday, friendship, family, travel/adventures, childhood memories, missing someone / long distance, graduation, Eid/Ramadan, Christmas/New Year, and tone modifiers (elegant/non-cheesy, cozy, dreamy, playful, nostalgic, minimalist).
- Generates natural English AND Arabic cards referencing ONLY real project registries.
- The UI visibly marks fallback responses with `🧭 Smart Fallback Suggestions` and an honest banner so creators are never misled.

## 6. Creator Wizard UX & Explicit Photo-Based AI Consent

- Embedded directly inside `StepPurpose` (`apps/web/src/creator/components/AiRecommendationsPanel.tsx`) with `>= 44 px` touch targets, non-blocking loading shimmer, English + Arabic RTL layout, and Undo/Redo + IndexedDB autosave integration (`apps/web/src/creator/aiDraftApply.ts`).
- Every card supports **Accept** (applies cleanly without overwriting existing custom museum titles or unrelated fields), **Tweak** (inline edit EN/AR text, style, font, theme, or title before applying), and **Ignore** (dismisses without modifying the draft).
- **Explicit Photo Consent (`photoAiConsent`):** Strictly **OFF by default**, never inferred from uploading photos or accepting text ideas, requires a separate two-step affirmative confirmation to opt in for future photo actions, provides one-tap withdrawal, and ordinary text recommendations ALWAYS transmit `photoAiConsent: false` with zero photo/thumbnail/EXIF bytes.

## 7. Security, Rate Limits & Operational Metrics

- **CORS:** Explicit allow-list (never `*`), returning `403` for disallowed origins.
- **Rate Limiting:** 12 requests per 5 minutes per client IP via existing Cloudflare D1 atomic rate limiter (`ai_recommend:<ip>`), returning HTTP `429` with `Retry-After` and friendly localized copy.
- **Zero Secret/PII Logging:** Operational metrics (`totalRequests`, `aiSuccessCount`, `fallbackCount`, `validationFailureCount`, `timeoutCount`, `providerRateLimitCount`, `providerErrorCount`, `avgLatencyMs`) are exposed on `GET /health` without ever logging user descriptions or secrets.

## 8. Running Tests Locally

```powershell
# Shared, backend, edge Worker & frontend unit tests
pnpm run validate
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build

# Python FastAPI Groq SDK reference service tests
python -m pytest apps/ai/test_ai.py -v

# Live production E2E (API + Desktop EN/AR + Mobile 390x844)
python tests/e2e/phase8_ai_e2e.py `
  --url https://aliiis-museum-web.static.hf.space `
  --api https://our-museum-api.our-museum-realtime-edge.workers.dev
```

### Testing Real Groq Inference Safely (Without Exposing the Key)

```powershell
# 1. Set secret on our-museum-api Worker (prompts interactively, never printed)
Set-Location apps/api-edge
npx wrangler secret put GROQ_API_KEY

# 2. Re-run live E2E and confirm enApi.source == "ai" and enApi.model == "qwen/qwen3.8-27b"
Set-Location ../..
python tests/e2e/phase8_ai_e2e.py `
  --url https://aliiis-museum-web.static.hf.space `
  --api https://our-museum-api.our-museum-realtime-edge.workers.dev
```
