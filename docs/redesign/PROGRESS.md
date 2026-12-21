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

- **Current Step:** Step 3 — Gate B: App Shell, Route-Level Code Splitting, and Landing Page
- **Last Commit:** Gate A Foundation commit + tag `redesign-checkpoint-gate-a`
- **Next Action:** Update `index.html`, `manifest.webmanifest`, brand icons, refactor `App.tsx` to lazy-load Three.js/WalkDemo/Spikes and gate debug routes behind `?debug=1`, build asymmetric `LandingView.tsx` with Blender hero + 3 real product screenshots, enforce strict `check-budgets.mjs` (<= 100 kB gz JS), save Gate B checkpoint & tag `redesign-checkpoint-gate-b`
- **Open BLOCKED Rows:** None

## Checkpoint History

| Checkpoint | Tag | Commit | Summary |
|---|---|---|---|
| Step 0 Baseline | — | `c705df5` | 96 before screenshots, BASELINE.md, emoji audit, UNDERSTANDING.md, DECISIONS_LOG.md, REQUIREMENTS.md (245 rows), self-hosted OFL fonts, CC0 plates |
| Gate 0 Art Direction | `redesign-checkpoint-gate-0` | `b5b844c` | 3x 3200x2000 16-bit Blender Cycles hero renders (`morning`, `late-afternoon`, `dusk`), chose `late-afternoon`, phone hero 13.9 kB AVIF / 16.8 kB WebP, OG card 44.8 kB, EN/AR type specimen, normal+reduced motion sheet WebM, 3-ref comparison & Slop Audit |
| Step 1 Design Spec | — | `7aa33bd` | `scripts/check-contrast.mjs` (38/38 WCAG AA PASS, DL-13 `--om-line-strong: #8C8479`), `docs/DESIGN_SYSTEM.md`, `docs/redesign/PLAN.md` |
| Gate A Foundation | `redesign-checkpoint-gate-a` | *(next commit)* | Quiet-gallery tokens, self-hosted fonts CSS, 21 token-driven primitives + 17 UI unit tests, dynamic EN/AR i18n split, `errors.ts`, `format.ts`, `noEmoji.test.ts`, `check-budgets.mjs`, `check-inline-styles.mjs`, Lighthouse & Playwright matrix configs, `#ui-gallery?debug=1` verified (`console_errors=0`, `overflows=0`, `small_targets=0`) |
