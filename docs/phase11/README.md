# Phase 11 — Hardening Documentation Index (`docs/phase11/`)

**Branch:** `phase11/hardening`  
**Scope:** End-to-end security, privacy, Delete Everything, backup & restore, smartphone performance, D32 gallery loading experience, WebGL context recovery, cross-browser E2E matrix, network resilience, 30-minute two-user soak test, guarded production deployment, and physical-device test guide.

---

## Deliverables

| Document | Purpose |
|---|---|
| [`FINAL_REPORT.md`](./FINAL_REPORT.md) | Executive summary, status verdict, before/after table, E2E/network/soak/security/recovery/deletion summaries, live deployment URLs/versions, manual test handoff, and top remaining risks |
| [`PROGRESS.md`](./PROGRESS.md) | Resumable checkpoint log, decisions for review, and per-task evidence status |
| [`SECURITY_REVIEW.md`](./SECURITY_REVIEW.md) | Full-stack security audit, findings register (S-01..S-08), dependency reachability, CORS/headers, KV consistency, and Git secret hygiene |
| [`DELETE_EVERYTHING_REPORT.md`](./DELETE_EVERYTHING_REPORT.md) | Verified Delete Everything cascade across D1, KV, outbox retry, Realtime/LiveKit eviction, sibling isolation, and honest provider recovery disclosures |
| [`BACKUP_RESTORE_RUNBOOK.md`](./BACKUP_RESTORE_RUNBOOK.md) | Verified Cloudflare Free D1/KV retention limits, real pre-deploy D1 backup verification, AES-256-GCM binary KV archive tool, key custody, and external Deletion Ledger |
| [`PERFORMANCE_BASELINE.md`](./PERFORMANCE_BASELINE.md) | Pre-optimization static & seeded runtime baseline (`small_12`, `large_120`, 3 tiers, 3 runs each, memory cycles, 16-theme GLB breakdown) |
| [`PERFORMANCE_REPORT.md`](./PERFORMANCE_REPORT.md) | Before/after smartphone performance comparison, unified quality tiers + adaptive hysteresis, memory/WebGL context recovery, controls audit, and P3 asset optimization decisions |
| [`LOADING_EXPERIENCE.md`](./LOADING_EXPERIENCE.md) | D32 gallery loading architecture, EN/AR phone screenshots, room-first GLB priority queue, instrumentation, and throttled 4G/3G metrics |
| [`E2E_MATRIX.md`](./E2E_MATRIX.md) | Cross-browser & viewport E2E test matrix (Chromium, WebKit, Firefox, EN/AR, accessibility, zoom, reduced motion, forced colors, Creator/Guest/2-user journeys) |
| [`NETWORK_RESILIENCE.md`](./NETWORK_RESILIENCE.md) | Throttled 4G/3G, offline/online draft recovery, API wake-up, corrupt GLB handling, upload/publish atomicity, and simulation boundaries |
| [`SOAK_TEST_REPORT.md`](./SOAK_TEST_REPORT.md) | 2-minute rehearsal, 30-minute continuous two-user multiplayer soak test, secondary theme soaks, 5 s JSONL metrics, and physical-phone soak boundary |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Pre-deploy inventory & D1 backup, rollback runbook (written pre-deploy), deployed versions/commits, and short live production smoke checks |
| [`MANUAL_TESTS.md`](./MANUAL_TESTS.md) | Plain-language phone test guide for non-programmers (Android, iPhone, two phones on different networks, screen reader, 30-min heat & battery) |

## Raw Evidence Artifacts

- `docs/phase11/baseline-raw.json` — Raw 3-run pre-optimization benchmark JSON
- `docs/phase11/after-raw.json` — Raw 3-run post-optimization benchmark JSON
- `docs/phase11/backup-restore-proof.json` — 2-pass synthetic AES-256-GCM + Deletion Ledger restore verification JSON
- `docs/phase11/screenshots/` — Captured `390×844` EN/AR loading screen & WebGL context loss recovery PNGs
- `docs/phase11/soak-rehearsal-*` & `docs/phase11/soak-30min-*` — Token-free 5 s JSONL soak samples and summaries
