```
CARD T-INIT-001
Goal: Create Part A orchestration records (docs/phase9/cards/, docs/phase9/TASKS_QUEUE.md), update docs/phase9/REQUIREMENTS.md (reset B0-rejected theme-visual & avatar-visual rows to TODO, append B-001..B-020 and one unmerged row per Part B 3D asset), update docs/phase9/PROGRESS.md and docs/phase9/DECISIONS_LOG.md.
Spec references: Run to Completion, A1-A7, B0-B14, C0.3
Inputs: Clean repo at phase9/themes-avatars (3a47547), existing docs/phase9/{REQUIREMENTS.md,PROGRESS.md,DECISIONS_LOG.md}
Exact build steps:
  1. Create docs/phase9/cards/CARD-T-INIT-001.md in A4 format.
  2. Create docs/phase9/TASKS_QUEUE.md with complete ordered granular queue (Stage 0 Blender foundation, Stage 1 engine/UI upgrades, Stage 2 Egyptian Temple pilot gate T-EGY-001..T-EGY-GATE, Stage 3 remaining 14 themes, Stage 4 B10 Blender avatars, Stage 5 Final QA/deploy/report).
  3. Update docs/phase9/REQUIREMENTS.md: preserve proven non-visual DONE rows, reset all B0-rejected theme-visual/preview/Look-UI/avatar-3D-art rows to TODO, append B-001..B-020 and one unmerged row per B6 3D asset across all 15 themes + B10 avatar assets.
  4. Update docs/phase9/PROGRESS.md noting entry into Part A/B Master Spec rebuild with Egyptian Temple as active Pilot Gate.
  5. Append P9-D09 to docs/phase9/DECISIONS_LOG.md (Blender 5.3.1 headless CLI + RTX 3050 OPTIX/CUDA Cycles baking + native EXT_meshopt_compression WebP GLB + Three.js GLTFLoader/MeshoptDecoder).
  6. Write docs/phase9/cards/RESULT-T-INIT-001.md in exact A5 format.
  7. Run pnpm run validate, commit, push to origin/phase9/themes-avatars, hand back to Neon.
Outputs: docs/phase9/cards/CARD-T-INIT-001.md, docs/phase9/cards/RESULT-T-INIT-001.md, docs/phase9/TASKS_QUEUE.md, docs/phase9/REQUIREMENTS.md, docs/phase9/PROGRESS.md, docs/phase9/DECISIONS_LOG.md
Limits: Docs/records only; zero code edits; pnpm run validate stays green.
Acceptance checks:
  - Every B6 asset across all 15 themes has its own unmerged TODO row in REQUIREMENTS.md.
  - All B0-rejected visual/preview/avatar-art rows are reset to TODO.
  - TASKS_QUEUE.md places Egyptian Temple (T-EGY-*) strictly ahead of the other 14 themes behind T-EGY-GATE.
  - pnpm run validate passes and commit is pushed to origin/phase9/themes-avatars.
```
