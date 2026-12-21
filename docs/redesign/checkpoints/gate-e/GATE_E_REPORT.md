# Gate E Checkpoint — Steps 5 (Arrange), 6 (Words), and 7 (Share)

**Tag:** `redesign-checkpoint-gate-e`  
**Date:** 2026-12-21  
**Mode:** Autonomous Checkpoint (non-blocking)

---

## 1. Summary of Changes

- **Step 5 Arrange & Artwork Inspector (`StepArrange.tsx`, `ArtworkInspector.tsx`, `creator.css`):**
  - Desktop 60/40 two-column layout (architectural 1px-ink floor plan + horizontal 80px thumbnail tray on start, inline `ArtworkInspector` Card on end); mobile 55dvh floor plan + tray + 3-detent bottom `Sheet` (`peek` 96px / `half` / `full`, `R-073`).
  - Auto-arrange `SegmentedControl` (`Date | Color | Story | Shuffle`) with manual-override confirmation restyled as `@our-museum/ui` `Dialog` (`auto-arrange-confirm`, `auto-confirm-apply`, `auto-confirm-cancel`).
  - Secondary `Walk through it in 3D` button in toolbar (`arrange-walk-3d-btn`).
  - Architectural quiet-gallery SVG floor plan fitted cleanly to real layout bounds, two-finger pinch-zoom/pan without blocking one-finger page scroll (`touch-action: pan-y`), zoom controls, 250ms long-press touch drag (`scale(1.04)`, `accent-soft` drop highlight, edge auto-scroll) + tap-to-select parity (`R-046`).
  - Full keyboard drag-and-drop parity (`R-150`): Arrow keys cycle slots, `Enter`/`Space` picks up or places, `Delete`/`Backspace` returns to tray, `Escape` cancels, polite `aria-live="polite"` announcements.
  - `ArtworkInspector`: `Placard` (`ARTWORK NN`), `TextArea` caption with counter, 2-col (3-col >= 480px container) `RadioCards` for all 6 frame styles (zero dashed borders, zero inline styles), `Checkbox` favorite, hairline-separated Voice Note controls, and 16px-separated `Remove from wall` / `Delete` actions.
- **Step 6 Words (`StepWords.tsx`, `StepWalls.tsx` re-export, `WallTextPreview3D.tsx`, `useLazyWallStyleThumbnails.ts`):**
  - `WallTextPreview3D` (`R-061`, `R-237`): `frameloop="demand"` (on-demand rendering invalidated on prop/slot/text/font updates), DPR capped at `[1, 1.5]`, `IntersectionObserver` + `visibilitychange` canvas pause/unmount, warm neutral `#EFEAE2` stage inside 16:9 `MatFrame`.
  - Desktop 320px placard wall list (`WALL 01`, name, 1-line truncated preview; selected `accent-soft` + 2px inline-start accent border) + editor; mobile horizontal hairline-separated chip strip (`border-radius: 6px`, not pills) + `"All walls"` `Sheet`.
  - `English | العربية` `Tabs` + `TextArea` backed by `useDeferredValue` & `startTransition` so typing stays 60fps (`R-066`).
  - 11 real Canvas2D-rendered style `RadioCards` (2-col mobile / 3-col desktop) rendered lazily max 1 per animation frame via `requestIdleCallback` and LRU-cached (`useLazyWallThumbnails`, `R-066`, `R-241`).
  - Collapsed `More options` disclosure (`walls-more-options-btn`) containing font, animation, 12 color swatches (CSS classes, zero inline styles), scale slider, direction `SegmentedControl`, recipient name, and reduced-motion toggle.
  - `Start from a template` `Sheet` displaying all 9 templates as real Canvas2D-rendered tiles (zero emoji, zero gradients) with in-sheet confirmation view (back arrow, zero modal-on-modal — `R-213`).
  - `Switch` `"Let visitors write in the guestbook"` (`walls-allow-guestbook-toggle`) + `Save on wall` toast.
- **Step 7 Share (`StepShare.tsx`, `StepPreview.tsx` re-export):**
  - Summary `Card` with mat-framed cover photo (first placed thumbnail or theme WebP), `SUMMARY` placard, title `h2`, tabular `Intl.PluralRules` counts (`photos · videos · rooms`), and secondary `Walk through it in 3D`.
  - Publish & Share `Card` with disclosure `Switch`es (`Require a passcode` revealing `share-passcode-input` `autocomplete="off"`; `Set an expiry date` revealing `share-expiry-select`, `R-217`), primary `Publish` + real `ProgressBar` stage text, and 240ms quiet cross-fade into the active Share panel (`Copy link` + `Toast`, `Walk together`, `Open as a guest`, `R-086`).
  - Privacy section (hairline above) hosting `PhotoAiPrivacySection` moved out of Step 1 (`R-144`, `R-153`).
  - Danger zone separated by 64px and a danger-colored hairline (`Stop sharing` & `Delete everything` secondary-danger buttons opening destructive confirmation `Dialog`s focusing Cancel by default, `R-153`).
- **Guards & tests updated in same commit:** Removed `ArtworkInspector.tsx`, `StepArrange.tsx`, `StepWalls.tsx`, `StepPreview.tsx` from `noEmoji.test.ts` pending list; added all 7 Gate E component files to `scripts/check-inline-styles.mjs`; updated `phase5ShareGuest.test.ts`, `tests/e2e/phase7_wall_texts_e2e.py`, and `tests/e2e/phase6_multiplayer_e2e.py`. Fixed `landing.css:185` to pure mobile-first (`@media (min-width: 641px)`), eliminating the last `max-width` media query.

---

## 2. Strict Mobile Performance Budgets (`node scripts/check-budgets.mjs`)

| Metric | Value | Budget | Result |
|---|---:|---:|---|
| Landing initial JS (gzip) | **58.1 kB** | <= 100.0 kB | PASS |
| Three.js on Landing | **isolated (0 bytes)** | isolated | PASS |
| Landing initial CSS (gzip) | **12.2 kB** | <= 20.0 kB | PASS |
| Hero phone AVIF / WebP | **13.9 kB / 16.8 kB** | <= 80.0 kB | PASS |
| EN / AR first-screen fonts | **113.0 kB / 151.6 kB** | <= 180.0 kB | PASS |
| Landing total phone first load | **200.1 kB** | <= 600.0 kB | PASS |
| Creator additional JS chunks (gzip) | **43.5 kB** | <= 250.0 kB | PASS |

---

## 3. Automated Verification (`capture_gate_e.py` + Workspace Checks)

- `capture_gate_e.py`: `console_errors=0`, `overflows=0` (`280x653`, `320x568`, `360x800`, `390x844`, `844x390` landscape, `834x1194`, `1440x900` EN & AR), `small_targets=0`.
- `pnpm run validate` (schema + 38/38 WCAG AA contrast + zero inline chrome styles + strict budgets), `lint`, `typecheck`, `test`: **PASS**.
- CSS hygiene grep across all redesigned CSS: zero `100vh`, zero physical `margin-left`/`right`/`padding-left`/`right`/`left:`/`right:`, zero `max-width` queries, zero gradients, strictly one `dashed` border (`.om-dropzone`).

---

## 4. Three-Reference Comparison & Honest Self-Critique (Section 2B.6)

See `reference-comparison.png`.

1. **What is weaker than the references:** Because Step 5 Arrange packs an architectural floor plan, two thumbnail strips, and a full customization inspector on one screen, the right-hand inspector column feels denser than Kinfolk's spare editorial margins, and the 3D wall preview frame on Step 6 still reflects the existing theme wall color behind the plaque.
2. **What we fixed during self-review:** Visual inspection and 280px automated capture caught five concrete defects that were fixed and re-verified before tagging: (a) `.om-arrange-auto-group .om-segmented` overflowed `280x653` by 13px (made the segmented strip horizontally bounded with tighter `< 360px` inline padding -> `overflows=0`), (b) Chromium threw an unhandled `AbortError` when a View Transition overlapped mobile sheet scroll-unlock (caught `.ready`/`.finished` rejections in `CreatorWizard.tsx` -> `console_errors=0`), (c) 3-col frame style cards truncated labels inside the 420px inspector (kept 2 columns until `480px` container width), (d) the Step 6 selected RadioCard checkmark overlapped the top-end corner of the style thumbnail (moved check to bottom-end label row) and `IntersectionObserver` rootMargin was widened to `640px` so below-the-fold Canvas2D style thumbnails hydrate smoothly, and (e) removed a stray dashed border on `.om-frame-swatch--none` and duplicate `Walk through it in 3D` footer button on Step 7.
3. **What remains:** Guest flow (`GuestVisitView.tsx` + static character portraits, Gate F), In-museum HUD/Look Closer/Guestbook (Gate G), and Step 8/9 cleanup of remaining emojis/exclamations inside `packages/shared/src/wallText.ts` (visible inside the Birthday template preview `"Happy Birthday!"`) and `apps/ai/app.py`.

---

## 5. Slop Audit Checklist (Section 3)

### Forbidden (all NO)
- [x] **NO** — Emoji or pictographs in chrome (`noEmoji.test.ts` PASS on all Gate E files)
- [x] **NO** — Gradients on any surface, button, text, or border
- [x] **NO** — Colored shadows, glows, neon, or decorative blur
- [x] **NO** — Pill-shaped buttons or radius > 10px
- [x] **NO** — More than one accent hue (oxblood `#8E2F2F` only)
- [x] **NO** — Card inside card inside card
- [x] **NO** — Three-column icon feature cards
- [x] **NO** — Centered-everything desktop layout
- [x] **NO** — Stock illustrations, 3D blobs, mascots, confetti, sparkles
- [x] **NO** — Stacked badges or chips explaining the same fact
- [x] **NO** — Headings with icons beside them
- [x] **NO** — Exclamation marks, "magic", "AI-powered", "smart", "instant", "amazing", "let's" in chrome copy
- [x] **NO** — All-caps paragraphs or multiple bold emphasis levels
- [x] **NO** — Inline `style={{...}}` for color/spacing/type (`check-inline-styles.mjs` PASS)
- [x] **NO** — Lorem ipsum, placeholder avatars, fake stats

### Required (all YES)
- [x] **YES** — Exactly one primary button per screen (`Continue` on Steps 5 & 6; `Publish` or `Copy link` on Step 7)
- [x] **YES** — Every text pair meets WCAG AA (38/38 PASS)
- [x] **YES** — Spacing uses tokens only
- [x] **YES** — Hairlines and whitespace separate groups before fills/shadows
- [x] **YES** — Squint test: step heading and primary CTA are the clear anchors on Steps 5, 6, and 7
- [x] **YES** — Correct in RTL mirrored (`phone-390x844-step6-words-ar.png`, `desktop-1440x900-step*-ar.png`)
- [x] **YES** — Real Canvas2D style/template previews, real 3D wall preview, and real uploaded/theme cover imagery used everywhere
- [x] **YES** — Verified at 280, 320, 360, 390, 844x390 landscape, 834x1194, 1440x900 with zero overflow
- [x] **YES** — Phone-first: every control >= 44px (48px primary), >= 8px gaps, thumb-zone action bar, 3-detent Inspector sheet
- [x] **YES** — No hover-only behavior, no `100vh`, safe areas respected
- [x] **YES** — Mobile budgets pass strictly (`check-budgets.mjs`)

---

## 6. Mid-Task Re-Audit #2 (`R-012`, Post-Gate E)

Re-read the governing spec sections (0–17) and re-verified every previously `DONE` row in `docs/redesign/REQUIREMENTS.md` (`R-007`..`R-240`):
- **Tokens, contrast (38/38), fonts (113.0 kB EN / 151.6 kB AR), primitives (`packages/ui`):** All PASS — zero regressions.
- **CSS hygiene across Gates A–E (`R-017`, `R-031`, `R-033`, `R-239`):** Caught and eliminated two minor latent issues during re-audit: (1) `.om-frame-swatch--none` had `border-style: dashed` (removed so `.om-dropzone` remains the sole dashed border in the app), and (2) `landing.css:185` had `@media (min-width: 641px) and (max-width: 1023px)` (rewritten as mobile-first `@media (min-width: 641px)`).
- **Landing & Wizard Shell Budgets (`R-049`–`R-055`, `R-128`–`R-147`):** Landing JS `58.1 kB` gz (<= 100 kB), CSS `12.2 kB` gz (<= 20 kB), Three.js `0 bytes` isolated on Landing, total phone first load `200.1 kB` (<= 600 kB), Creator additional JS `43.5 kB` gz (<= 250 kB) — all PASS with wide headroom. Landing `how-01-photos` & `how-02-arrange` WebP shots refreshed from the redesigned Steps 4 & 5.
- **Status diff:** Zero previously `DONE` rows regressed. Newly promoted to `DONE`: `R-031`, `R-046`, `R-061`, `R-066`, `R-072`, `R-073`, `R-074`, `R-086`, `R-144`, `R-148`, `R-149`, `R-150`, `R-151`, `R-152`, `R-153`, `R-190`, `R-213`, `R-217`, `R-237`, `R-241`.
