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

- **Current Step:** COMPLETE — Merged to `main` (`ec12dde`), Deployed to Production, All 3 Live E2E Suites PASS, Final Audit Pass COMPLETE (`245/245 DONE`), `FINAL_REPORT.md` Written
- **Deployed Production Versions:**
  - **Frontend (`AliiiS/museum-web` HF Static Space):** `e5c6d610f915ae9d4604b132f4a2c8118ca4f248` (`https://aliiis-museum-web.static.hf.space` — HTTP 200, `446.63 kB` live mobile transfer, 0 B Three.js, 0 Google Fonts)
  - **API Worker (`our-museum-api`):** `bba0b7bf-73a0-4726-9ae1-6b879196aaf5` (`https://our-museum-api.our-museum-realtime-edge.workers.dev/health` — HTTP 200, `phase: 8`, `aiConfigured: true`, `voiceConfigured: true`)
  - **Realtime Worker (`our-museum-realtime`):** Untouched
- **Live E2E Verification:** `phase8_ai_e2e.py` PASS | `phase7_wall_texts_e2e.py` 23/23 PASS | `phase6_multiplayer_e2e.py --voice-mode live` 16/16 PASS
- **Next Action:** Supervisor review of `docs/redesign/FINAL_REPORT.md`, `docs/redesign/DECISIONS_LOG.md`, `docs/redesign/PROPOSALS.md`, and physical phone verification using `docs/redesign/PHONE_TEST_CHECKLIST.md`.
- **Open BLOCKED Rows:** None (`245 DONE / 0 TODO / 0 IN PROGRESS / 0 BLOCKED / 0 DEVIATION`)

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
| Gate D Steps 2–4 | `redesign-checkpoint-gate-d` | `5767a2e` | 5 Blender Cycles theme previews (`8.3–10.4 kB` WebP via `scripts/capture-theme-previews.mjs`), `StepSize.tsx`, `StepLook.tsx`, `StepPhotos.tsx`, `console_errors=0`, `overflows=0`, `small_targets=0` |
| Gate E Steps 5–7 | `redesign-checkpoint-gate-e` | `1a104bf` | `StepArrange.tsx` + `ArtworkInspector.tsx` (architectural plan, pinch-zoom, 250ms long-press drag, keyboard parity, 3-detent mobile Inspector Sheet), `StepWords.tsx` + `WallTextPreview3D.tsx` (`frameloop="demand"`, DPR <= 1.5, 1/frame lazy Canvas2D 11 style thumbs, 9 template Canvas2D tiles Sheet, collapsed More options), `StepShare.tsx` (Summary mat card, Passcode/Expiry disclosure switches, 240ms cross-fade, Privacy Photo-AI, 64px Danger Zone), Landing shots refreshed, Mid-Task Re-Audit #2 PASS (`console_errors=0`, `overflows=0`, `small_targets=0`) |
| Gate F Guest Flow | `redesign-checkpoint-gate-f` | `abf23f7` | Blender 5.3 Cycles studio portraits (`female.webp`/`male.webp`, 4.1 kB each), redesigned `GuestVisitView.tsx` + `guest.css` (Waking + 10s slow retry, Passcode + plural remaining attempts, Invitation Reveal flat 480x320 card + 400ms CSS flap + 60ms stagger, Character Choice side-by-side >= 360px), restored 64px top bar on `#visit`, strict `R-211` placard discipline (`console_errors=0`, `overflows=0`, `small_targets=0`) |
| Gate G Walk HUD & Modals | `redesign-checkpoint-gate-g` | `68e9100` | 3D Loading Overlay + 400ms/200ms/240ms HUD reveal, quiet dark HUD (6.86% footprint < 12%, 0.02 ms/frame cost < 1 ms, 58/58 WCAG AA contrast, DL-01 touch solid 0.88, RTL-mirrored joystick), unified `HudMenuSheet`, `LookCloserModal` lightbox + neighbor arrows, `GuestbookModal` Dialog/Sheet, `RemotePartnerRig` vector icons, `PROPOSALS.md` 3D engine wins, Landing shots refreshed, Mid-Task Re-Audit #3 PASS (`console_errors=0`, `overflows=0`, `small_targets=0`) |
| Steps 8–9 Content & Copy | — | `17f3385` | Zero emoji/exclamation/banned-hype across `wallText.ts`, `aiRecommendations.ts`, `apps/ai/app.py`, `GuestbookWall3D.tsx`, `wallTextCanvas.ts`, `LayoutDebugView.tsx`, `SpikeA/B.tsx` (`100vh` -> `100dvh`), `en.json`, `ar.json` (Western digits 0-9); Groq system prompt + Zod/Pydantic emoji stripping with EN/AR & Python tests; `noEmoji.test.ts` `PENDING_REDESIGN_FILES = []`; all TS & Python tests PASS |
| Step 10 QA & Docs | — | *(this commit)* | 24/24 cross-browser Playwright PASS (`chromium`/`webkit`/`firefox`, 19 viewports `280..2560px`, 0 axe-core violations, 200% text/400% zoom/reduced-motion/forced-colors/keyboard/orientation, `-9.5%` 3x heap growth, 9 visual regression baselines), 96 `docs/redesign/after/` PNGs, Lighthouse mobile strict PASS (Perf 100/100, A11y 100/100, LCP 755/762ms, CLS 0, TBT 0/18ms), `58/58` contrast PASS, `280/280` Vitest + `10/10` pytest PASS, updated `PHONE_TEST_CHECKLIST.md`, `AGENTS.md`, `DECISIONS.md` (D32), `CREDITS.md`, `DESIGN_SYSTEM.md`, `TASKS.md` |
