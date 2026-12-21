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

- **Current Step:** Step 0b — GATE 0: Art direction board
- **Last Commit:** Step 0 baseline commit on `redesign/ui-ux`
- **Next Action:** Render 3 Blender Cycles hero lighting options (morning, late afternoon, dusk), build type specimen & motion sheet, select hero, save Gate 0 checkpoint & tag `redesign-checkpoint-gate-0`
- **Open BLOCKED Rows:** None

## Checkpoint History

| Checkpoint | Tag | Commit | Summary |
|---|---|---|---|
| Step 0 Baseline | — | *(see git log)* | 96 before screenshots, BASELINE.md, emoji audit, UNDERSTANDING.md, DECISIONS_LOG.md, REQUIREMENTS.md (245 rows), self-hosted OFL fonts, CC0 plates |
