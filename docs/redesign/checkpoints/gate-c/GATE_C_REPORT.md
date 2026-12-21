# Gate C Checkpoint — Wizard Shell, Step 1 Story & AI Suggestions Sheet

**Tag:** `redesign-checkpoint-gate-c`  
**Date:** 2026-12-21  
**Mode:** Autonomous Checkpoint (non-blocking)  
**Pre-Gate Refactor Commit:** `0702868` (`CreatorWizard` split into 6 hooks + 7 lazy-loaded step modules, zero visual change)

---

## 1. Summary of Changes

- **Deleted `MascotGuide.tsx` (`R-181`):** Replaced with a single quiet `small` `ink-2` hint line beneath each step's `h1`.
- **Quiet-Gallery Wizard Shell (`CreatorWizard.tsx`, `creator.css`):**
  - Full-width single-hairline desktop `Stepper` (7 labeled steps with check/accent underline/`aria-current="step"`) collapsing on mobile to `1 of 7 · Story` + 4px `ProgressBar` opening a step-list `Sheet`.
  - 12-column desktop grid (narrow form steps at cols 3–9 max 640px; wide steps max 1200px).
  - Canonical step header: `STEP 0N · NAME` `Placard`, muted save status (`Saved` / `Saving…` / `Saved on this device only` / danger + `Retry` button on error), Fraunces/Amiri `h1` focused on step change, 1-line muted hint (hidden in landscape phone).
  - Undo/Redo `IconButton`s mounted in `#om-topbar-context` portal ONLY on Look (`theme`), Arrange (`arrange`), and Words (`walls`) with shortcut tooltips (`Ctrl+Z`, `Shift+Ctrl+Z`), plus compact `< 480px` toolbar so 280px–320px top bars never overflow.
  - Sticky bottom action bar (`paper` bg, 1px hairline, `shadow-1`, `visualViewport` keyboard offset, safe-area inset): `Back` hidden on Step 1, phone 56px (`48px` landscape) with `Continue` 65% / `Back` 35%, disabled reason text at start of bar, next-step chunk preloading on `requestIdleCallback` and `pointerenter`/`touchstart` of `Continue` (skipped in low-end mode).
  - Dynamic `<title>` (`<Step> · Our Museum`), polite `aria-live` step announcements, scroll reset on forward & scroll restore on Back, 180ms inline-axis transition mirrored in RTL.
  - All shell alerts and confirmations migrated to `InlineAlert`, `Card`, and `Dialog`.
- **Step 1 Story (`StepStory.tsx`):** Clean form only — `TextArea` (`Your story`, 144–320px auto-grow, `0 / 1000` tabular counter), `TextField` (`Museum name (optional)`), and ONE secondary `Suggest ideas` button (`data-testid="ai-get-ideas-btn"`). Zero cards, zero badges, zero photo-AI clutter.
- **AI Suggestions Sheet (`AiSuggestionsSheet.tsx` & `PhotoAiPrivacySection.tsx`):**
  - `Sheet` titled `Ideas for your museum` (desktop 420px side panel, mobile bottom sheet with swipe-down & history back-button support).
  - Source caption (`Suggested by AI` / `Suggested from your description`) + `Info` `IconButton` tooltip; yellow fallback banner removed.
  - Hairline-separated suggestion rows (zero cards, zero category emoji): category `Placard`, suggestion body, reason (`ink-2`), `Use` / `Edit` / `Dismiss` text actions (44px+ hit areas), `Applied` 16px `Check` + `Toast` with `Undo`.
  - Footer link `How your photos and text are used` navigates **in-sheet** with a back arrow (`ArrowLeft` mirrored in RTL) to `PhotoAiPrivacySection` (default OFF + 2-step confirmation + withdrawal) — strictly honoring Section 2A.7 (zero modal-on-modal).
- **Tests updated in same commit:** `apps/web/test/aiRecommendations.test.ts`, `apps/web/test/creatorWizard.test.ts`, `tests/e2e/phase8_ai_e2e.py`, `packages/ui/test/noEmoji.test.ts` (removed `CreatorWizard.tsx`, `AiRecommendationsPanel.tsx`, `MascotGuide.tsx`), `scripts/check-inline-styles.mjs` (added all 4 redesigned creator files).

---

## 2. Strict Mobile Performance Budgets (`node scripts/check-budgets.mjs`)

| Metric | Value | Budget | Result |
|---|---:|---:|---|
| Landing initial JS (gzip) | **57.8 kB** | <= 100.0 kB | PASS |
| Three.js on Landing | **isolated (0 bytes)** | isolated | PASS |
| Landing initial CSS (gzip) | **12.7 kB** | <= 20.0 kB | PASS |
| Hero phone AVIF / WebP | **13.9 kB / 16.8 kB** | <= 80.0 kB | PASS |
| EN / AR first-screen fonts | **113.0 kB / 151.6 kB** | <= 180.0 kB | PASS |
| Landing total phone first load | **200.3 kB** | <= 600.0 kB | PASS |
| Creator additional JS chunks (gzip) | **39.6 kB** | <= 250.0 kB | PASS |

---

## 3. Automated Verification (`capture_gate_c.py` + Workspace Checks)

- `capture_gate_c.py`: `console_errors=0`, `overflows=0` (`280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194`, `1440x900` EN & AR), `small_targets=0`. Back button verified absent on Step 1.
- `pnpm run validate` (schema + 38/38 WCAG AA contrast + zero inline chrome styles), `lint`, `typecheck`, `test` (142 web tests + all workspace suites): **PASS**.

---

## 4. Three-Reference Comparison & Honest Self-Critique (Section 2B.6)

See `reference-comparison.png`.

1. **What is weaker than the references:** Because Step 1 is a utility form with generous vertical air on `1440x900`, the bottom-right `Continue` button sits quite far below the short two-field form on tall desktop monitors compared to Things' tighter visual anchoring, and local rule-based fallback suggestion strings in `packages/shared/src/aiRecommendations.ts` still contain legacy exclamation marks (`عيد ميلاد سعيد!`).
2. **What we fixed during self-review:** Visual inspection caught three concrete issues that we immediately fixed: (a) clicking `"How your photos and text are used"` opened a `Dialog` on top of the `Sheet` (violating Section 2A.7 no modal-on-modal — replaced with in-sheet navigation + RTL-mirrored back arrow), (b) `"Refresh ideas"` wrapped onto two lines on 390px phone sheets (added `white-space: nowrap; flex-shrink: 0`), and (c) the Stepper had a subtle double bottom hairline against `.om-wizard-stepper-bar` (removed inner bottom border so the active 2px oxblood rule sits flush on one hairline).
3. **What remains:** Steps 2–7 still use pre-redesign chrome inside the new shell (addressed in Gates D and E), and rule-based fallback suggestion strings + Groq prompt cleanup happen in Step 8.

---

## 5. Slop Audit Checklist (Section 3)

### Forbidden (all NO)
- [x] **NO** — Emoji or pictographs in chrome (`noEmoji.test.ts` enforced on `CreatorWizard.tsx`, `StepStory.tsx`, `AiSuggestionsSheet.tsx`, `PhotoAiPrivacySection.tsx`)
- [x] **NO** — Gradients on any surface, button, text, or border
- [x] **NO** — Colored shadows, glows, neon, or decorative blur
- [x] **NO** — Pill-shaped buttons or radius > 10px
- [x] **NO** — More than one accent hue (oxblood `#8E2F2F` only)
- [x] **NO** — Card inside card inside card (Step 1 has zero cards; Sheet uses flat hairline-separated rows)
- [x] **NO** — Three-column icon feature cards
- [x] **NO** — Centered-everything desktop layout (uses 12-col cols 3–9 form column)
- [x] **NO** — Stock illustrations, 3D blobs, mascots (`MascotGuide.tsx` deleted), sparkles
- [x] **NO** — Stacked badges or chips explaining the same fact
- [x] **NO** — Headings with icons beside them
- [x] **NO** — Exclamation marks, "magic", "AI-powered", "smart", "instant", "amazing", "let's" in chrome copy
- [x] **NO** — All-caps paragraphs or multiple bold emphasis levels
- [x] **NO** — Inline `style={{...}}` for color/spacing/type (`check-inline-styles.mjs` PASS)
- [x] **NO** — Lorem ipsum, placeholder avatars, fake stats

### Required (all YES)
- [x] **YES** — Exactly one primary button per screen (`Continue` on Step 1)
- [x] **YES** — Every text pair meets WCAG AA (38/38 PASS)
- [x] **YES** — Spacing uses tokens only
- [x] **YES** — Hairlines and whitespace separate groups before fills/shadows
- [x] **YES** — Squint test: `Who is this museum for?` and `Continue` are the two unmistakable anchors
- [x] **YES** — Correct in RTL mirrored (`phone-390x844-ar.png`, `phone-390x844-ar-sheet.png`, `desktop-1440x900-ar.png`)
- [x] **YES** — No decorative illustrations substituted for product UI
- [x] **YES** — Verified at 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with zero overflow
- [x] **YES** — Phone-first: every control >= 44px (48px primary), >= 8px gaps, thumb-zone sticky action bar
- [x] **YES** — No hover-only behavior, no `100vh`, safe areas respected
- [x] **YES** — Mobile budgets pass strictly (`check-budgets.mjs`)

---

## 6. Mid-Task Re-Audit #1 (`R-012`, Post-Gate C)

Re-verified every previously `DONE` row in `docs/redesign/REQUIREMENTS.md` against the current working tree (`c4ceccc` -> Gate C):
- **Design tokens, contrast (38/38), fonts (113 kB EN / 151.6 kB AR), primitives (`packages/ui`):** All 17 UI unit tests and `check-contrast.mjs` still PASS — zero regressions.
- **Landing & App Shell (`R-034`, `R-049`–`R-052`, `R-055`, `R-076`, `R-085`, `R-090`, `R-108`, `R-128`–`R-139`, `R-172`, `R-187`, `R-212`, `R-218`, `R-224`):** Strict `check-budgets.mjs` confirms Landing initial JS remains `57.8 kB` gz (`<= 100 kB`), Three.js remains `0 bytes` isolated, total phone load `200.3 kB` (`<= 600 kB`). Adding `#om-topbar-context` in `App.tsx` had zero regressions on Landing.
- **Status diff:** No previously `DONE` row regressed. Newly promoted to `DONE`: `R-048`, `R-053`, `R-060`, `R-067`, `R-100`, `R-131`, `R-132`, `R-140`, `R-141`, `R-142`, `R-143`, `R-181`, `R-188`, `R-219`, `R-220`, `R-221`, `R-222`.
