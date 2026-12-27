# Phase 10 — Accessibility Audit (`docs/phase10/ACCESSIBILITY_AUDIT.md`)

Audit against **WCAG 2.2 AA** and Section 6 requirements across all Phase 10 additions (`Hint`, `GuideSheet`, `InvitationSeal`, `StatusLine`, Feedback preferences, Share card, and canonical states) alongside all existing screens.

## 1. Automated Verification Summary
| Check | Scope | Result |
|---|---|---|
| Contrast Matrix (`node scripts/check-contrast.mjs`) | 38 design-system token pairs (`>= 4.5:1` text, `>= 3.0:1` UI components) | **PASS (38 / 38)** |
| Inline Style Guard (`node scripts/check-inline-styles.mjs`) | All `packages/ui` primitives + redesigned + Phase 10 components | **PASS (0 violations)** |
| Chrome No-Emoji & Copy Guard (`noEmoji.test.ts`, `i18n.test.ts`) | `en.json`, `ar.json`, all `.ts`/`.tsx` chrome (user emoji preserved) | **PASS (0 violations)** |
| `axe-core` WCAG 2.1/2.2 AA (`redesign.spec.ts` + `phase10.spec.ts`) | Landing, Creator Steps 1–7, Inline Hints, GuideSheet, Feedback prefs, Guest Passcode/Invitation/Character, Walk HUD, Menu Sheet, Guestbook (EN & AR RTL, `chromium-phone-primary` + `chromium-desktop` + `chromium-phone-small` + `webkit-phone` + `firefox-desktop`) | **PASS (0 serious/critical violations)** |
| Lighthouse Mobile Accessibility (`node scripts/run-lighthouse.mjs --strict`) | Landing (`390x844`) & Create (`390x844`), 4x CPU / Slow 4G | **PASS (100 / 100 on both Landing & Create)** |

## 2. Manual & Structural WCAG 2.2 AA Checklist

| Criterion / Requirement | Implementation & Verification | Status |
|---|---|---|
| **1.4.3 / 1.4.11 Contrast (4.5:1 text, 3:1 UI)** | Uses strictly locked D32 tokens (`ink` 15.64:1 on paper / 17.17:1 on surface; `ink-2` 6.59:1 / 7.24:1; `accent` 7.36:1 / 8.08:1; `line-strong` 3.08:1–3.69:1; HUD ink 8.55:1–17.19:1). | PASS |
| **2.4.7 / 2.4.11 Visible Focus & Focus Not Obscured** | Global `:focus-visible { outline: 2px solid var(--om-accent); outline-offset: 2px; }`; inline `Hint` sits in document flow; sticky action bar leaves vertical clearance; `Sheet`/`Dialog` trap focus and return focus to trigger on close. | PASS |
| **2.5.8 Target Size (`>= 44px`, `48px` primary)** | Every button, `Got it`, `Hide all guides`, `Guide` topbar `IconButton`, `Switch`, `Volume` slider (`min-height: 44px`), and primary CTA (`48px–52px`) meets or exceeds touch target minimums. | PASS |
| **2.1.1 / 2.1.2 Keyboard Operation & Escape** | Full keyboard navigation for `Hint`, `GuideSheet`, `FeedbackPreferencesSection`, `StepShare`, `StepArrange` (tap + keyboard arrow/Enter alternative to drag), and `WalkDemo` (`Escape` closes all sheets/dialogs, focus returns cleanly). | PASS |
| **4.1.3 Polite Status Messages (Non-Spammy)** | `StatusLine` uses `role="status" aria-live="polite" aria-atomic="true"` only for discrete confirmations (Undo/Redo, link copied/shared). Movement, speaking dots, and `InvitationSeal` (`aria-hidden="true"`) never spam assistive technology. | PASS |
| **2.3.3 Reduced Motion & Low-End Mode** | `--om-dur-press/fast/exit/std/enter/med` collapse to `0ms` under `prefers-reduced-motion: reduce` and `html[data-low-end="true"]`; `Hint` and `InvitationSeal` render final state immediately with zero motion. | PASS |
| **Forced Colors (`forced-colors: active`)** | `.om-hint`, `.om-seal`, `.om-btn`, `.om-sheet`, `.om-switch-track`, and `:focus-visible` preserve crisp `1px solid ButtonText` borders and `2px solid Highlight` outlines. | PASS |
| **Reflow (320px), 200% Text, Portrait/Landscape, Safe Areas, Keyboard Open** | Verified across 19 viewports (`280px..2560px`), `320x568`, `390x844`, `844x390`, `1440x900`, `200%` text zoom, `400%` zoom, `env(safe-area-inset-*)`, and `390x420` visualViewport keyboard inset; Walk hints sit at `180px` above bottom on narrow portrait phones so they stay clear of the 96px joystick, partner chip, Exit, Mic, Menu, and dialogs. | PASS |
| **Audio & Media Alternatives** | Every procedural UI sound has a visible confirmation (`StatusLine`, Toast, green upload bar, or `InlineAlert`). Captions/subtitles appear only when real tracks exist; zero fabricated transcripts or automatic uploads. | PASS |
| **Real Screen Readers (NVDA, VoiceOver iOS, TalkBack Android)** | No physical screen-reader hardware attached to headless runner. | **NOT TESTED** |
