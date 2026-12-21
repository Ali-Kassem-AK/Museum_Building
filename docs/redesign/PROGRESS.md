# Redesign Progress Log (`PROGRESS.md`)

- **Branch:** `redesign/ui-ux` (branched from `main` at `c4ec8a7`)
- **Mode:** Autonomous continuous execution (checkpoints replace blocking gates; merge to `main` and deploy only if every required check passes)

## Live Rollback Reference (Recorded Before Any Deploy)

- **Frontend (`AliiiS/museum-web` HF Static Space):**
  - Current Space SHA: `266a0778975e39006c6cc4ccca1adea192da795b` (built from git `main` `c4ec8a7`)
  - Rollback command:
    ```powershell
    git checkout c4ec8a7
    $env:VITE_API_URL="https://our-museum-api.our-museum-realtime-edge.workers.dev"
    $env:VITE_REALTIME_URL="https://our-museum-realtime.our-museum-realtime-edge.workers.dev"
    pnpm --filter @our-museum/web build
    node scripts/stage-static-web.mjs .stage-rollback-web
    hf upload AliiiS/museum-web .stage-rollback-web . --repo-type space
    ```
- **API Worker (`our-museum-api` Cloudflare Worker):**
  - Current live version ID: `114b4a5c-81e4-40f4-9397-a8e2405e209a` (deployed `2026-12-20T20:05:34Z`)
  - Rollback command:
    ```powershell
    Set-Location apps/api-edge
    npx wrangler rollback 114b4a5c-81e4-40f4-9397-a8e2405e209a
    ```
- **Realtime Worker (`our-museum-realtime`):** DO NOT TOUCH / DO NOT REDEPLOY.

## Current State

- **Current Step:** Step 5b — Gate E: Steps 5 (Arrange + Inspector), 6 (Words + lazy canvas thumbnails + demand-rendered 3D preview), and 7 (Share + Privacy + Danger zone)
- **Last Commit:** Gate D Steps 2–4 commit + tag `redesign-checkpoint-gate-d`
- **Next Action:** Restyle `StepArrange.tsx` + `ArtworkInspector.tsx`, `StepWords.tsx` + `WallTextPreview3D.tsx`, and `StepShare.tsx`; refresh Landing `how-01`/`how-02` screenshots; save Gate E checkpoint & tag `redesign-checkpoint-gate-e`; run Mid-Task Re-Audit #2
- **Open BLOCKED Rows:** None

## Checkpoint History

| Checkpoint | Tag | Commit | Summary |
|---|---|---|---|
| Step 0 Baseline | — | `c705df5` | 96 before screenshots, BASELINE.md, emoji audit, UNDERSTANDING.md, DECISIONS_LOG.md, REQUIREMENTS.md (245 rows), self-hosted OFL fonts, CC0 plates |
| Gate 0 Art Direction | `redesign-checkpoint-gate-0` | `b5b844c` | 3x 3200x2000 16-bit Blender Cycles hero renders (`morning`, `late-afternoon`, `dusk`), chose `late-afternoon`, phone hero 13.9 kB AVIF / 16.8 kB WebP, OG card 44.8 kB, EN/AR type specimen, normal+reduced motion sheet WebM, 3-ref comparison & Slop Audit |
| Step 1 Design Spec | — | `7aa33bd` | `scripts/check-contrast.mjs` (38/38 WCAG AA PASS, DL-13 `--om-line-strong: #8C8479`), `docs/DESIGN_SYSTEM.md`, `docs/redesign/PLAN.md` |
| Gate A Foundation | `redesign-checkpoint-gate-a` | `2db7073` | Quiet-gallery tokens, self-hosted fonts CSS, 21 token-driven primitives + 17 UI unit tests, dynamic EN/AR i18n split, `errors.ts`, `format.ts`, `noEmoji.test.ts`, `check-budgets.mjs`, `check-inline-styles.mjs`, Lighthouse & Playwright matrix configs, `#ui-gallery?debug=1` verified (`console_errors=0`, `overflows=0`, `small_targets=0`) |
| Gate B Shell & Landing | `redesign-checkpoint-gate-b` | `c4ceccc` | Route-level code splitting (57.7 kB gz Landing JS, 0 bytes Three.js, 200.3 kB total phone load — strict `check-budgets.mjs` ALL PASS), `?debug=1` route gating, 64px top bar, offline/reconnected shell lifecycle, Fraunces favicon & PWA icons, asymmetric 12-col LandingView with Blender hero + 3 real 2x WebP product shots + Draft resume card + Invite dialog (`console_errors=0`, `overflows=0`, `small_targets=0`, `leaked_chunks=0`) |
| Step 4 Refactor | — | `0702868` | Split `CreatorWizard.tsx` into 6 hooks + 7 lazy-loaded step chunks with zero visual change and green tests |
| Gate C Wizard + Step 1 | `redesign-checkpoint-gate-c` | `075692a` | Quiet-gallery Wizard Shell (`Stepper`, 12-col cols 3–9 form column, sticky thumb bar, top-bar Undo/Redo portal, dynamic title/focus/scroll restore, next-step preloading), deleted `MascotGuide.tsx`, clean `StepStory.tsx` + hairline `AiSuggestionsSheet.tsx` + in-sheet `PhotoAiPrivacySection` (zero modal-on-modal), Mid-Task Re-Audit #1 PASS (`console_errors=0`, `overflows=0`, `small_targets=0`) |
| Gate D Steps 2–4 | `redesign-checkpoint-gate-d` | *(next commit)* | 5 Blender Cycles theme previews (`8.3–10.4 kB` WebP via `scripts/capture-theme-previews.mjs`), `StepSize.tsx` (numeric inputs, `Include videos` Switch, 1px ink SVG floor plan in `MatFrame`), `StepLook.tsx` (`RadioCards` 1/2/3-col + 180ms mat settle + accent `Suggested` caption), `StepPhotos.tsx` (single dashed drop zone, windowed 4:3 grid > 60 items, dominant-color decode fade-in, 2px edge ProgressBar, overflow menu, Toast duplicates), `console_errors=0`, `overflows=0`, `small_targets=0` |
