# UI/UX Redesign Implementation Plan (1-Page)

## Goal
Deliver the complete "Quiet Private Gallery" visual, typographic, ergonomic, and mobile-first redesign of **Our Museum** across every non-3D-artwork surface (Landing, 7-step Creator Wizard, AI Suggestions Sheet, Guest Invitation Flow, In-Museum HUD, Look Closer, Guestbook, EN/AR copy, and AI/template content cleanup) while keeping all existing 3D, layout, multiplayer, voice, API, storage, and privacy behavior intact and meeting every mobile performance budget.

## Ordered Slices & Files Touched
1. **Step 0b — Gate 0 Art Direction:** `tools/blender/{build_gallery.py,render.py,export_images.mjs,README.md}`, `apps/web/public/hero/*.{avif,webp}`, `apps/web/public/og-share.jpg`, `docs/redesign/alternates/`, `docs/redesign/checkpoints/gate-0/`.
2. **Step 1 — Design Spec:** `scripts/check-contrast.mjs`, `docs/DESIGN_SYSTEM.md`, `docs/redesign/PLAN.md`.
3. **Step 2 — Gate A Foundation:** `packages/ui/src/{tokens.ts,tokens.css,fonts.css,errors.ts,format.ts,i18n/*,hooks/*,components/*}`, `packages/ui/test/*` (component tests + `noEmoji.test.ts`), `apps/web/src/debug/UiGalleryView.tsx`, `scripts/check-budgets.mjs`, `.lighthouserc.json`, `playwright.config.ts`, `.github/workflows/ci.yml`.
4. **Step 3 — Gate B Shell & Landing:** `apps/web/index.html`, `apps/web/public/{favicon.svg,manifest.webmanifest,icon-*.png}`, `apps/web/src/{index.css,App.tsx,store.ts,landing/LandingView.tsx}`, `docs/redesign/capture-landing.md`.
5. **Step 4 — Gate C Wizard Split + Step 1 Story:**
   - Commit A (zero visual change): split `CreatorWizard.tsx` into `hooks/{useCreatorDraft,usePublish,useOwnerGuestbook,useAiSuggestions}.ts` + 7 step modules (< ~400 lines each).
   - Commit B (restyle): delete `MascotGuide.tsx`; restyle wizard shell, Stepper, sticky action bar, `StepStory.tsx`, `AiSuggestionsSheet.tsx`; relocate Photo-AI consent; update `aiRecommendations.test.ts` & `phase8_ai_e2e.py`.
6. **Step 5a — Gate D Steps 2–4:** `StepSize.tsx`, `StepLook.tsx` (+ `scripts/capture-theme-previews.mjs` -> `apps/web/public/themes/*.webp`), `StepPhotos.tsx` (windowing > 60 items, 3-parallel mobile upload cap).
7. **Step 5b — Gate E Steps 5–7:** `StepArrange.tsx` (touch long-press/pinch + full keyboard DnD + 3-detent mobile Inspector Sheet), `StepWords.tsx` (lazy 1-per-frame cached canvas thumbnails + 9-template Sheet + demand-rendered 3D preview), `StepShare.tsx` (Summary, Publish cross-fade, Share, Privacy Photo-AI consent, Danger Zone). Re-capture 3 Landing "How it works" product screenshots.
8. **Step 6 — Gate F Guest Flow:** `scripts/capture-character-portraits.mjs` -> `apps/web/public/characters/{female,male}.webp`, `apps/web/src/guest/GuestVisitView.tsx` (Waking, Passcode, Invitation Reveal, Character Choice).
9. **Step 7 — Gate G In-Museum HUD & Modals:** `WalkDemo.tsx`, `MultiplayerHud.tsx`, `HudMenuSheet.tsx`, `TouchControls.tsx`, `LandscapeGate.tsx`, `LookCloserModal.tsx`, `GuestbookModal.tsx`, `phase6_multiplayer_e2e.py`, `phase7_wall_texts_e2e.py`. Measure HUD `<1ms/frame`, `<12%` area, 20x20 theme contrast, FPS before/after.
10. **Step 8 & 9 — Content Cleanup & Copy Pass:** `packages/shared/src/{wallText.ts,aiRecommendations.ts}`, `apps/api/src/core/aiRecommendations.ts`, `apps/ai/{app.py,test_ai.py}`, `apps/web/src/artwork/demoArtworks.ts`, `packages/ui/src/i18n/{en,ar}.json`. Tighten strict `noEmoji.test.ts`.
11. **Step 10 — QA, Docs, Deploy:** Full Playwright device matrix (`chromium`/`webkit`/`firefox`), axe-core, 200% text, reduced motion, forced-colors, keyboard, orientation, heap-growth test, Lighthouse mobile, visual baselines, `PHONE_TEST_CHECKLIST.md`, `AGENTS.md`, `DECISIONS.md` (D32), `docs/CREDITS.md`, `TASKS.md`, final `REQUIREMENTS.md` audit, merge to `main`, deploy HF Static Space + `our-museum-api`, run all 3 live E2E suites (rollback immediately if any fail), write `FINAL_REPORT.md`.

## Key Risks & Mitigations
- **Landing JS <= 100 kB gzip:** Lazy-load Three.js/R3F, Creator, Guest, Debug views, and secondary locale JSON from Step 3 onward; enforce in `scripts/check-budgets.mjs`.
- **E2E selector drift:** Preserve existing `data-testid`s; update Phase 6/7/8 E2E scripts in the same commit wherever controls relocate into Sheets.
- **WebGL HUD cost on phones:** Zero `backdrop-filter` on `pointer: coarse`, `React.memo`, ref-driven joystick/speaking dot, throttled presence/chat updates.

## Verification Plan
Every slice runs `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, `pnpm run build`, `node scripts/check-contrast.mjs`, `node scripts/check-budgets.mjs` (Gate B+), Slop Audit, 3-reference comparison + 3-sentence critique, and EN/AR phone-first checkpoint captures. Final verification executes the full Section 14 command suite, mobile matrix, Python tests, and live E2E suites.
