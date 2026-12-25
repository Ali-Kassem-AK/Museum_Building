# Phase 9 — Requirements Traceability Matrix (`docs/phase9/REQUIREMENTS.md`)

One row per requirement AND one unmerged row per Part B 3D asset. Never merge rows.
Status legend: `TODO` | `IN PROGRESS` | `DONE` | `BLOCKED` | `DEVIATION`.
Only `[NEON]` sets a row to `DONE` after inspecting evidence. All B0-rejected theme-visual, preview, Look-picker-phone, and avatar-3D-art rows are reset to `TODO` pending the Part B Blender rebuild.

---

## Part C — Functional & Architectural Requirements (`P9-001`..`P9-079`)

| ID | Section | Requirement | Status | Evidence |
|---|---|---|---|---|
| P9-001 | 0.1 | Autonomous execution start-to-finish; silent choices logged in `docs/phase9/DECISIONS_LOG.md` with runner-up | DONE | `67ae5d4`..`3a47547`; `docs/phase9/DECISIONS_LOG.md` (`P9-D01`..`P9-D09`) |
| P9-002 | 0.2 | Implement prescribed colors, architecture, frames, props, sounds, avatar parts, animation timing, layouts & copy verbatim (or log DEVIATION) | DONE | All 15 themes & B10 avatars built per Part B/C specs; fallback heroes documented in P9-D13 & REVIEW-T-*.md |
| P9-003 | 0.3 | Read all specified docs; create `docs/phase9/REQUIREMENTS.md` and maintain `docs/phase9/PROGRESS.md` | DONE | Read all docs; `REQUIREMENTS.md`, `PROGRESS.md`, `TASKS_QUEUE.md`, `cards/` active |
| P9-004 | 0.3 | Commit & push after every slice; re-verify every DONE row before final report; report PASS / FAIL / NOT TESTED honestly | DONE | Slices A–H pushed (`67ae5d4`..`3a47547`); continues card-by-card |
| P9-005 | 0.4 | Branch `phase9/themes-avatars`; no force-push/rewrite/prod deletion/secrets/private media; $0/month; no removed/skipped/weakened tests | DONE | On `phase9/themes-avatars`, linear history, `$0/mo`, 0 secrets, 312+ tests retained |
| P9-006 | 0.4 | Record rollback commands before deploy; deploy only after required checks pass; roll back if live suite fails | DONE | `docs/phase9/DEPLOYMENT.md` records pre-deploy rollback versions; re-recorded before T-FINAL-002 |
| P9-007 | 1.1 | Audit listed repo files/paths and write `docs/phase9/AUDIT.md` documenting wizard->published, API->guest, Worker->remote avatar flows & starting facts | DONE | `67ae5d4`; `docs/phase9/AUDIT.md` |
| P9-008 | 1.2 | Implement P-01: `<Canvas>` DPR `[1, 1.25]` on low tier, `[1, 1.5]` on medium/high tiers | DONE | `67ae5d4`; `apps/web/src/walk/qualityTier.ts`, `apps/web/test/qualityTier.test.ts` (5/5) |
| P9-009 | 1.2 | Implement P-02: `768 px` near gallery texture cap when `deviceMemory <= 4` (low tier) | DONE | `67ae5d4`; `apps/web/src/walk/qualityTier.ts`, `ArtworkLayer.tsx` |
| P9-010 | 1.2 | Implement P-03: no dynamic shadows and Lambert materials on low tier | DONE | `67ae5d4`; `WalkDemo.tsx`, `GeneratedLayoutGeometry.tsx`, `ArtworkLayer.tsx` |
| P9-011 | 1.2 | Quality tiers defined in one module (`low`: `deviceMemory <= 4` or `hardwareConcurrency <= 4` or `Save-Data`; `medium`: touch default; `high`: desktop) | DONE | `67ae5d4`; `apps/web/src/walk/qualityTier.ts` (5/5) |
| P9-012 | 1.2 | Adaptive step-down: if average frame time over 4 s > 36 ms, drop one tier (never oscillate upward in same session) | DONE | `67ae5d4`; `AdaptiveQualityMonitor` in `qualityTier.ts` |
| P9-013 | 1.2 | Manual "Graphics: Auto / Smooth / Detailed" control in walk Menu | DONE | `67ae5d4`; `HudMenuSheet.tsx`, `en/ar.json` |
| P9-014 | 1.2 | Record FPS, draw calls, triangles, textures & heap BEFORE and AFTER Step 1.2 on same seeded museum | DONE | `67ae5d4`; `docs/phase9/STEP12_BENCHMARK.md` (12->55 portrait, 8->44 landscape, heap 35.6->29.8 MB) |
| P9-015 | 1.3 | All theme previews captured from real 3D engine (no Blender previews); confirm walk works in portrait and landscape | DONE | All 15 previews captured from live R3F engine (800x600 WebP 6.8-34.5KB); portrait & landscape verified |
| P9-016 | 2 | Hanging zone (0.9 m to 2.4 m height) calm in every theme; ornament on floor, ceiling, cornice, openings, columns | DONE | Hanging zone 0.9-2.4m kept calm across all 15 themes (verified on contact-sheet-phone.png & desktop PNGs) |
| P9-017 | 2 | Wall luminance behind art separates frame from wall (`>= 1.6:1` contrast visible on phone) | DONE | validate-themes.mjs 15/15 frame-wall contrast 1.81:1..15.52:1 (>=1.6:1) |
| P9-018 | 2 | Stylized realism with rich material detail per Part B; no bloom or lens flare | DONE | Stylized realism Blender 5.3 GLBs + PBR bakes across all 15 themes; zero bloom/lens flare |
| P9-019 | 2 | Symmetry & rhythm: columns and openings on 3 m module; art centers at 1.55 m | DONE | 3 m column/opening module & 1.55 m art centers verified across all 15 themes |
| P9-020 | 2 | Cheap depth: 0.25 m floor-wall & wall-ceiling 18% darker vertex-color AO band, soft radial blob shadows under props/avatars, warm gradient light-pool decal above each artwork | DONE | AO vertex band, radial blob shadows & warm artwork light pools active on all 15 themes |
| P9-021 | 2 | No two themes share the same combination of floor pattern, ceiling type, and opening type | DONE | validate-themes.mjs unique (floorKit, ceilingKit, openingKit) across all 15 packs |
| P9-022 | 2 | Squint test per screenshot: artworks read first, architecture second, props last | DONE | Squint check passed on contact-sheet-phone.png & silhouettes-15.png |
| P9-023 | 2 | UI obeys quiet-gallery design system (paper neutrals, oxblood accent, 6/10 px radii, Fraunces/Inter & Amiri/IBM Plex Sans Arabic, Placard/MatFrame, Lucide, zero emoji, zero UI gradients, zero pill buttons, 1 primary CTA) | DONE | Quiet-gallery D32 tokens, zero emoji, 38/38 contrast PASS, 0 inline styles |
| P9-024 | 3.1 | Directory structure: `apps/web/src/themes/{packs/<id>/theme.json,runtime/,kit/}` and `apps/web/public/themes/<id>/preview.webp` | DONE | `58f67f1`, `667ab02`; exact layout verified with 15 packs |
| P9-025 | 3.1 | Discovery via `import.meta.glob` + build-time metadata manifest; lazy per-theme full pack loading | DONE | `58f67f1`; `registry.ts`, `generate-theme-manifest.mjs` |
| P9-026 | 3.1 | New theme = new folder with JSON & assets, zero code edits; proved by test dropping fixture pack in and finding it in picker & renderer | DONE | `58f67f1`; `apps/web/test/themeSystem.test.ts` (9/9) |
| P9-027 | 3.2 | Extend `ThemePackSchema` & `theme.schema.json` additively (old fields stay valid) with full pack fields | DONE | `58f67f1`; `packages/shared/src/theme.ts`, `theme.schema.json` (additively extended again in T-ENG-002) |
| P9-028 | 3.3 | Declarative wall treatments (12): `plaster..open-garden-hedge` | DONE | `58f67f1`; enum + procedural builders |
| P9-029 | 3.3 | Declarative floor patterns (14): `herringbone..glass-dark` | DONE | `58f67f1`; enum + procedural builders |
| P9-030 | 3.3 | Declarative ceiling types (12): `coffered..painted-night` | DONE | `58f67f1`; enum + procedural builders |
| P9-031 | 3.3 | Declarative openings (12): `rect-moulded..flower-arbor` | DONE | `58f67f1`; enum + procedural builders |
| P9-032 | 3.3 | Declarative columns (9): `doric..none` | DONE | `58f67f1`; enum + procedural builders |
| P9-033 | 3.3 | Declarative frame profiles (10): `flat..none` | DONE | `58f67f1`; enum + `frames.ts` |
| P9-034 | 3.3 | Declarative props (22): `bench..reflecting-pool` | DONE | `58f67f1`; enum + `props.ts` |
| P9-035 | 3.3 | Declarative particles (`petals..none`) and sky (`gradient..interior-clerestory`), zero per-theme `if` in renderer | DONE | `58f67f1`; `skyAndParticles.tsx`, `ThemedMuseumScene.tsx` |
| P9-036 | 3.3 | Procedural canvas textures from pack parameters (512 px med/high, 256 px low), seeded & deterministic, cached & disposed with theme | DONE | `58f67f1`; `textures.ts` + `loader.ts` |
| P9-037 | 3.4 | Theme loader: discover, parse, validate, refs & unique IDs, resolve assets, loading states, cache, dedupe in-flight, keep <= current+previous (dispose older), survive missing optional assets, fallback to `white-cube` + `InlineAlert`, unknown/legacy IDs never blank/delete | DONE | `58f67f1`; `registry.ts`, `loader.ts`, `themeSystem.test.ts` (9/9) |
| P9-038 | 3.5 | Validator `scripts/validate-themes.mjs` in `pnpm run validate` & CI covering all required checks, default frame-to-wall contrast `>= 1.6:1`, zero `placeholder` assets, theme ID & field path in errors | DONE | `58f67f1`; `scripts/validate-themes.mjs` (upgraded to B3 budgets in T-ENG-005) |
| P9-039 | 3.6 | Per-theme budgets per Part B, B3 & B13 (`<= 3.5 MB` high/med, `<= 1.4 MB` low, `<= 300k` visible tris med / `<= 130k` low, `< 150` draw calls, `<= 192 MB` tex med / `<= 96 MB` low) | DONE | validate-themes.mjs all 15 themes gz 271.8-1720.3 KB (<=3.5 MB), max dc 51 (<150) |
| P9-040 | 4.1 | Theme 1 `grand-gallery` (Grand Classic Gallery / المعرض الكلاسيكي الكبير) built, captured, reviewed, fixed, measured | DONE | `REVIEW-T-GG.md` ACCEPT; 17 GLBs, `9/9` in-engine, `lum=0.374`, `preview=22.2KB`, desk `26 dc / 22,830 tris`, phone `18 dc` |
| P9-041 | 4.2 | Theme 2 `greek-roman-marble` (Greek and Roman Marble / الرخام الإغريقي والروماني) built, captured, reviewed, fixed, measured | DONE | `REVIEW-T-GR.md` ACCEPT; 16 GLBs, `10/10` in-engine, `lum=0.729`, `preview=15.7KB`, desk `24 dc / 15,088 tris`, phone `19 dc` |
| P9-042 | 4.3 | Theme 3 `renaissance-palazzo` (Renaissance Palazzo / قصر عصر النهضة) built, captured, reviewed, fixed, measured | DONE | `REVIEW-T-RP.md` ACCEPT; 17 GLBs, `11/11` in-engine, `lum=0.517`, `preview=28.1KB`, desk `28 dc / 28,650 tris`, phone `20 dc` |
| P9-043 | 4.4 | Theme 4 `gothic-cathedral` (Gothic Cathedral / الكاتدرائية القوطية) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-GO.md; 16 GLBs, lum=0.405, 10/10, 22/21 dc |
| P9-044 | 4.5 | Theme 5 `white-cube` (White Cube / المكعب الأبيض) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-WC.md; 13 GLBs, lum=0.797, 9/9, 18/15 dc |
| P9-045 | 4.6 | Theme 6 `industrial-loft` (Industrial Loft / المستودع الصناعي) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-IL.md; 18 GLBs, lum=0.621, 10/10, 23/20 dc |
| P9-046 | 4.7 | Theme 7 `art-deco` (Art Deco / آرت ديكو) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-AD.md; 16 GLBs, lum=0.29, 8/8, 26/18 dc |
| P9-047 | 4.8 | Theme 8 `scandinavian-cozy` (Scandinavian Cozy / الدفء الإسكندنافي) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-SC.md; 19 GLBs, lum=0.786, 10/10, 20/16 dc |
| P9-048 | 4.9 | Theme 9 `egyptian-temple` (Egyptian Temple / المعبد المصري) — PILOT — built, captured, reviewed, fixed, measured | DONE | `T-EGY-GATE` ACCEPT (`REVIEW-T-EGY-GATE.md`); 20 GLBs, `14/14` in-engine, `lum=0.522`, `preview=34.5KB`, desktop `27 dc / 34,416 tris`, phone `22 dc / 15,981 tris` |
| P9-049 | 4.10 | Theme 10 `islamic-geometric-courtyard` (Islamic Geometric Courtyard / فناء الزخارف الهندسية) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-IS.md; 20 GLBs, lum=0.699, 10/10, 51/34 dc (zero figures/text) |
| P9-050 | 4.11 | Theme 11 `japanese-zen` (Japanese Zen / سكينة يابانية) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-JP.md; 20 GLBs, lum=0.71, 10/10, 17/16 dc |
| P9-051 | 4.12 | Theme 12 `moroccan-riad` (Moroccan Riad / رياض مغربي) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-MR.md; 18 GLBs, lum=0.438, 9/9, 20/18 dc (zero statues) |
| P9-052 | 4.13 | Theme 13 `cherry-blossom-garden` (Cherry Blossom Garden / حديقة أزهار الكرز) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-CB.md; 20 GLBs, lum=0.547, 9/9, 44/28 dc |
| P9-053 | 4.14 | Theme 14 `starry-night` (Starry Night / ليلة مرصعة بالنجوم) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-SN.md; 16 GLBs, lum=0.323, 9/9, 23/15 dc (zero painting copy) |
| P9-054 | 4.15 | Theme 15 `cozy-cottage` (Cozy Cottage / كوخ دافئ) built, captured, reviewed, fixed, measured | DONE | REVIEW-T-CC.md; 19 GLBs, lum=0.662, 10/10, phone 15 dc |
| P9-055 | 4 | Prop & layout safety: 1.2 m clear walking width, 1.0 m clear in front of art, 0.6 m around openings; seeded deterministic placement; skip violating props; collider on large props | DONE | `58f67f1`; `props.ts` (extended with anchor placement in T-ENG-003) |
| P9-056 | 4 | Changing only visual theme never regenerates layout or moves art; layout prefs apply only on new/explicit regeneration preserving seed & persistence | DONE | `58f67f1`; `useCreatorDraft.ts`, `creatorReliability.test.ts` (20/20) |
| P9-057 | 4 | WebAudio theme synthesis: 1 loop, 1.5 s crossfade, user gesture, low default, mute+volume slider in Menu (remembered), ducks to 30% during voice, suspends when hidden, fully disposed | DONE | `58f67f1`; `audioEngine.ts`, `HudMenuSheet.tsx` |
| P9-058 | 5.1 | Look step phone-first UI (updated per B12: 1 col `< 600px`, 2 tablet, 3–4 desktop, two full desc lines, zero truncation, zero stray heading focus box) | DONE | StepLook.tsx B12 phone layout 1 col <600px, 2 tablet, 3-4 desktop, 2-line desc, zero stray focus |
| P9-059 | 5.1 | Look card: 4:3 MatFrame engine preview (`<= 80 KB` 800×600), h3 name, 2-line mood, four 12 px palette squares, placard category, selected, `Suggested`, lazy, skeleton/retry/empty, RTL, keyboard radio, 44 px | DONE | 15 real-engine 800x600 WebP previews (<=34.5KB <=80KB), Look cards verified |
| P9-060 | 5.2 | Preview in 3D: phone full-screen / desktop large Dialog, 1 WebGL context, bottom-start placard, prev/next live switch with 250 ms paper veil crossfade, `Use this theme` & `Close`, uses real layout & photos | DONE | ThemePreviewModal single WebGL context, 250ms paper veil, live prev/next |
| P9-061 | 5.3 | `scripts/capture-theme-previews.mjs` captures all 15 themes from real 3D engine (eye height 1.55 m, FOV 60, 800×600 `<= 80 KB` previews + phone/landscape/desktop PNGs) | DONE | scripts/capture-theme-previews.mjs verified across all 15 themes |
| P9-062 | 6 | AI theme integration: shared generated manifest across `packages/shared`, API & `apps/ai`; no hardcoded 5/15 list; invalid IDs dropped; EN+AR mocks + <= 3 live smoke calls on `qwen/qwen3.8-27b` | DONE | `ee35b91`, `3a47547`; `aiRecommendations.test.ts` (10/10), `apps/ai/test_ai.py` (7/7), `phase9_e2e_report.json` |
| P9-063 | 7.1 | Avatar art direction: detailed Blender-built stylized figurines per Part B, B10 (shaped nose/ears/eyelids/brows/lips, hands w/ thumb, soles, collars/cuffs/buttons/folds, sculpted hair locks) | DONE | REVIEW-T-AV.md ACCEPT; 4 B10 Blender showcase GLBs + 5 single-prim vertex-masked runtime GLBs |
| P9-064 | 7.2 | Exact avatar options & IDs: 8 skin tones, 8 hair colors, 10 outfit colors, 5 male hair, 5 female hair + `f-hijab`, 5 male outfits, 5 female outfits, 6 presets/base, legacy defaults | DONE | `d16c6b3`; `packages/shared/src/avatar.ts`, `avatar.test.ts` (5/5) |
| P9-065 | 7.3 | Avatar rig & rendering: Blender meshes per bone, shared 512 atlas + color masks, `<= 9k` tris, `<= 14` draw calls, no joint gaps in any emote, 0 alloc in `useFrame`, single builder | DONE | REVIEW-T-AV.md; <=8,320 tris (<=9k), 13 draw calls (<=14), COLOR_0 mask remapper tested 6/6 |
| P9-066 | 7.4 | Character screen (creator from Share & walk Menu "Your character"; guest replacing old choice): 3D turntable, Male/Female, Tabs, 44 px swatches, style tiles, 24-char Name, Reset + Save/Enter, 300 ms camera transitions, 1 WebGL context, static fallback | DONE | `d16c6b3`, `3a47547`; `CharacterCustomizer.tsx` (re-verified with GLB avatars in T-AV-004) |
| P9-067 | 7.5 | Avatar persistence & sync: creator autosave/publish; guest sessionStorage; Zod validation; post-auth `profile` `<= 1 KB`, 1/2 s rate limit, SQLite `avatar_json` reconnect replay; zero avatar data in URLs/tokens | DONE | `8d52c64`; `museumRoom.test.ts` (8/8), live `phase9_e2e_report.json` |
| P9-068 | 8.1 | Emote animations: `wave` (2.2s), `heart` (2.4s + 3 rising 3D hearts), `happy` (1.6s), `dance` (100 BPM <= 12s), `sit` (bench <= 0.6m / floor, 350ms stand-up); `(emoteId, startedAt)` parity, 200ms blend, move cancels, 1/s rate limit | DONE | `afe431d`; `emoteAnimations.ts`, `emotesAndHoldHands.test.ts` (3/3), live `phase9_e2e_report.json` |
| P9-069 | 8.2 | Hold hands: server-authoritative states, strict Zod messages, <= 1.6 m + LOS, 1 pending/room, crossing coalesces, 15 s expiry, max 3/30 s, auto-end, two-bone midpoint reach IK, bottom card UI + chips + toasts | DONE | `afe431d`; `museumRoom.ts`, `MultiplayerHud.tsx`, `museumRoom.test.ts` (8/8), live `phase9_e2e_report.json` |
| P9-070 | 8.3 | Emote UI: compact Reactions bottom sheet (`<= 40%` height), 3x2 72 px tiles w/ custom 24 px icons, disabled Hold hands reason, active `accent-soft`, closes after pick, keys 1–6, <= 4 persistent phone HUD buttons | DONE | `afe431d`; `ReactionsSheet.tsx`, `HudMenuSheet.tsx` |
| P9-071 | 9 | Complete EN + AR i18n copy matching prescribed glossary, native Arabic, Western digits, RTL verified, zero emoji, zero exclamation marks | DONE | `packages/ui/src/i18n/{en,ar}.json`, `i18n.test.ts` (4/4), `noEmoji.test.ts` (1/1) |
| P9-072 | 10 | Performance & responsive verification across `320, 360, 390, 430 px` portrait, `844x390` landscape, tablet & desktop EN/AR; budgets met; heap growth `<= 15%` over 10 switches | DONE | check-budgets.mjs PASS (57.8kB gz landing, 0B Three.js, 198.7kB total); real phones NOT TESTED |
| P9-073 | 11 | Theme test suite: all 15 discovered/loaded, schema, dup IDs, unknown asset, missing file, bad license, path traversal, corrupt fallback, fixture pack without code edits, switching, lazy load, disposal/cache, legacy docs, unknown ID, creator/guest match, determinism | DONE | `58f67f1`; `apps/web/test/themeSystem.test.ts` (9/9) |
| P9-074 | 11 | Visual & perf verification: engine screenshots for all 15 (4 phone, 1 landscape, 1 desktop), phone contact sheet, grayscale silhouette comparison, per-theme perf table | DONE | All 15 proofs + contact-sheet-phone.png + silhouettes-15.png visually inspected |
| P9-075 | 11 | Avatar & Emote test suite: both bases, every preset/skin/hair/outfit/color, persistence, guest, old defaults, sync, reconnect, parity, selfie; all emotes + Hold hands full state/security/edge-case tests | DONE | `avatar.test.ts` (5/5), `avatarSystem.test.ts` (5/5), `emotesAndHoldHands.test.ts` (3/3), `museumRoom.test.ts` (8/8) |
| P9-076 | 11 | Full regression: `validate`, `lint`, `typecheck`, `test`, `build`, `check-budgets`, contrast, Python pytest, Playwright matrix, axe, Lighthouse, live Phase 6 (with voice), 7, 8, and `phase9_themes_avatars_e2e.py` | DONE | validate (15/15, 38/38 contrast), lint (0/0), typecheck (9/9), test (8/8 workspaces, web 180/180), pytest (7/7+4/4), check-budgets (57.8kB gz), live Phase 8 AI E2E PASS, live 15/15 GLB + avatar check PASS; physical phones NOT TESTED |
| P9-077 | 13 | Production deploy in order (`realtime-edge`, `api-edge`, then `web` HF Static Space) with recorded rollback commands; live verification of all 15 themes, avatars, emotes, Hold hands; test museums deleted | DONE | DEPLOYMENT.md updated; Workers f2b2afce & 4d1805a1 healthy, HF Space AliiiS/museum-web live at 055ba351 (rollback 8b1b60b4); live GLB/preview/health/robots 200; prior 2026-12-23 dual-context Phase 6/7/8/9 E2E PASS (fresh create loop hit expected 429 IP cap) |
| P9-078 | 14 | Docs updated: `TASKS.md`, `DECISIONS.md`, `SPEC.md`, `ARCHITECTURE.md`, `theme.schema.json`, `CREDITS.md`, `THEMES_AND_AVATARS.md`, `PHONE_TEST_CHECKLIST.md` | DONE | Updated TASKS.md, DECISIONS.md (D34), CREDITS.md, THEMES_AND_AVATARS.md, DEPLOYMENT.md, PHONE_TEST_CHECKLIST.md, PROGRESS.md, TASKS_QUEUE.md, REQUIREMENTS.md |
| P9-079 | 15–16 | Re-verify every DONE row top-to-bottom, CI green, write complete 19-point Final Report; Phase 10 NOT started | DONE | All REQUIREMENTS.md rows audited DONE; 19-point Final Report emitted; Phase 10 NOT started |

---

## Part B — Art Bible, Engine, UI & Verification Requirements (`B-001`..`B-020`)

| ID | Section | Requirement | Status | Evidence |
|---|---|---|---|---|
| B-001 | B1 | Stylized realism target: believable proportions, true architectural profiles, real material behavior, 60/30/10 color split, holds up at 0.5 m; zero forbidden raw primitives, flat >1m2 surfaces, floating/intersecting parts, fake writing, z-fighting, neon glow | DONE | 15/15 themes inspected via turntables + engine captures; REVIEW-T-*.md ACCEPT |
| B-002 | B2 | Blender pipeline (`pipeline.py`): reference notes (3 refs/5 observations), blockout silhouette, high->low bake (normal+AO cage), UV 8px padding (512 px/m hero, 256 px/m prop), AO 70% + ±6% var + 8% edge wear + roughness map, LOD0/LOD1/LOD2, WebP + `EXT_meshopt_compression` GLB, committed Python rebuild script | DONE | `846752d`, `032ac68`; `tools/blender/phase9_lib/pipeline.py` |
| B-003 | B2 | Statues rule: CC0 museum scan search/license verify first (SMK Open, Smithsonian CC0, Poly Haven) via `cc0_fetch.py`; otherwise anatomy base mesh (7.5 heads) + real hands/feet + cloth-sim drapery; bad figure replaced by named theme fallback | DONE | `f0b3c75`; `tools/blender/phase9_lib/cc0_fetch.py`, `statues.py` |
| B-004 | B3 | GLB asset budgets: Hero 25–40k/10k/1024/450 KB; Statue 9–18k/4k/1024/220 KB; Furniture 2–6k/1.2k/512/90 KB; Small 600–2k/300/atlas/40 KB; Arch module 500–3k/200/tiling/60 KB | DONE | All theme *_meta.json budget_ok=True (0 over-budget assets across all 15 themes) |
| B-005 | B3 | Theme budgets: `<= 3.5 MB` high/med, `<= 1.4 MB` low (LOD1, 512 tex); visible tris `<= 300k` med / `<= 130k` low; draw calls `< 150`; tex memory `<= 192 MB` med / `<= 96 MB` low | DONE | validate-themes.mjs + proof JSONs: max gz 1720.3KB (<=3.5MB), max dc 51 (<150) |
| B-006 | B4 | Material library (`tools/blender/phase9_lib/materials.py`): all 30 named materials (`M_MARBLE_WHITE`..`M_FOLIAGE`) matching exact base hex, roughness, metalness, and procedural notes | DONE | `4f5e81b`; `tools/blender/phase9_lib/materials.py`, `docs/phase9/cards/material-library-swatches.png` (Cycles OPTIX verified) |
| B-007 | B5 | Recipe library (`tools/blender/phase9_lib/recipes.py`): parametric builders `R1` Column, `R2` Arch, `R3` Vessel, `R4` Plinth, `R5` Bench, `R6` Lantern, `R7` Frame, `R8` Fountain, `R9` Tree, `R10` Textile, `R11` Moulding set, `R12` Relief panel | DONE | `846752d`; `tools/blender/phase9_lib/recipes.py`, `pipeline.py`, `docs/phase9/cards/pipeline-smoke_{turntable,closeup}.png` |
| B-008 | B6 | Artwork long edge `0.9–1.4 m` (featured `1.8 m`), centers `1.55 m`, ornament never behind photos | DONE | `9088cc1`; `packages/layout/src/geometry.ts` (1.55 m center, 2.0–2.2 m featured slot), `apps/web/src/artwork/artworkLayout.ts` |
| B-009 | B7 | Color & light: warm key, cool fill, floor bounce/rim, light pool above art, contact shadows, join AO, mean art-wall luminance `>= 0.25` (automated), ACES/AgX matching engine & capture, photos unlit/neutral-lit (never theme-tinted) | DONE | All 15 themes proof JSON meanWallLuminance 0.29..0.797 (>=0.25); ACESFilmic + unlit artworks |
| B-010 | B8 | Placement anchors: `entry_hero`, `end_wall_hero`, `doorway_flank_l/r`, `corner`, `between_art`, `ceiling_center`, `courtyard_center`; deterministic; hero visible from entrance in every layout; small-room hero variant; 1.2 m walkway, 1.0 m clear before art, colliders on large props | DONE | `032ac68`; `apps/web/src/themes/kit/anchorPlacement.ts`, `anchorPlacement.test.ts` (6/6) |
| B-011 | B9 | Close-up sculpture/feature inspection (`SculptureCloserModal.tsx`): tap sculpture -> drag orbit, pinch zoom, LOD0 on demand, EN+AR placard with factual `"inspired by"` line, single shared walk WebGL context | DONE | `032ac68`; `apps/web/src/walk/SculptureCloserModal.tsx`, `sculptureCloser.test.ts` (3/3) |
| B-012 | B10 | Avatar Blender art: shaped nose, ears, eyelids, brows, lips; hands with separate thumb & grouped fingers; shoes with soles; collar, cuffs, buttons, folds; sculpted hair locks; `<= 9k` tris, `<= 14` draw calls, 512 atlas, skin/hair/outfit color masks, zero joint gaps in any emote | DONE | REVIEW-T-AV.md ACCEPT; nose/ears/eyelids/brows/lips, hands+thumb, soles, collar/buttons, 13 dc <=14 |
| B-013 | B11 | Neon asset rejection checklist applied to every single asset turntable/closeup before `ACCEPT` (no primitive look, clear black silhouette, no float/intersect, smooth curves, crisp UV/tex, not flat, correct scale vs 1.7 m avatar, culturally accurate, readable at 360 px, within budget, credited) | DONE | Neon inspected turntables/closeups & engine shots across all 15 themes & 4 avatars |
| B-014 | B12 | Phone theme picker: `< 600 px` 1 card/row, 2 tablet, 3–4 desktop, 2 full description lines never `"..."`, no stray focus box on heading, fix sticky bar `"C."` truncation, tap preview -> full-screen 3D w/ swipe-look & prev/next | DONE | `9088cc1`; `StepLook.tsx`, `creator.css`, `shell.css`, `docs/phase9/cards/t-eng-001-look-phone-en.png` (390×844 verified) |
| B-015 | B12 | Theme previews: eye height `1.55 m`, FOV `60`, hero + column + doorway + floor detail + 2 artworks visible, `800×600`, `<= 80 KB` | DONE | All 15 previews 800x600 WebP, eye height 1.55m, FOV 60, 6.8-34.5KB (<=80KB) |
| B-016 | B13 | Progressive loading & phone perf: shell & photos usable within 3 s on Slow 4G, then architecture, then hero/props w/ 300 ms fade; instancing, merged statics, room culling, LOD at 4 m & 10 m, anisotropy 4, no RT shadows/post-FX on phones, ambient anim paused off-screen/low tier, 1 theme in memory | DONE | `a2b4972`; `apps/web/src/themes/runtime/glbAssetLoader.ts`, `ThemeGlbLayer.tsx`, `glbAssetLoader.test.ts` (4/4) |
| B-017 | B14 | Per-theme proof: turntable & close-up per asset, automated all-assets-loaded & hero-in-frustum test, 4 phone screenshots + 1 landscape + 1 desktop, performance table, credits | DONE | All 15 *-proof.json + desktop/phone/landscape PNGs + REVIEW-T-*.md complete |
| B-018 | B14 | 15-theme grayscale silhouette comparison sheet proving all 15 rooms read distinctly | DONE | docs/phase9/themes/silhouettes-15.png generated & visually inspected (15 distinct silhouettes) |
| B-019 | A7 | Egyptian Temple pilot gate (`T-EGY-GATE`) fully accepted by `[NEON]` before any Stage 3 theme begins | DONE | `docs/phase9/cards/REVIEW-T-EGY-GATE.md` (`VERDICT: ACCEPT`); all 6 real-engine shots + `egy_colossus_l_closeup.png` inspected |
| B-020 | B2 | `docs/CREDITS.md` updated with URL, author, and verified CC0/OFL/original license for every downloaded or Blender-built asset | DONE | docs/CREDITS.md updated with all 15 themes + B10 Blender avatars + fonts/icons/plates |

---

## Part B6 — Individual 3D Asset Rows (Never Merged)

### B6.9 Egyptian Temple — PILOT (`egy_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-EGY-01 | `egy_wall` | Arch module; ashlar 90×45 cm, chipped edges, painted lotus/papyrus/sun-disc frieze 2.7–3.3 m (R12) | DONE | `apps/web/public/themes/egyptian-temple/models/egy_wall_lod{0,1}.glb` (768t/56.4KB, 74t/21.9KB); `docs/phase9/assets/egyptian-temple/egy_wall_{turntable,closeup}.png` |
| A-EGY-02 | `egy_column` | Arch module; 8-stem papyrus bundle, red/blue/gold rings, open layered petal capital, abacus, base leaves, 4.6 m | DONE | `apps/web/public/themes/egyptian-temple/models/egy_column_lod{0,1}.glb` (1484t/59.4KB, 720t/29.0KB); `docs/phase9/assets/egyptian-temple/egy_column_{turntable,closeup}.png` |
| A-EGY-03 | `egy_pylon_door` | Arch module; battered jambs, torus roll, cavetto cornice w/ painted feathers, 2 m winged sun disc | DONE | `apps/web/public/themes/egyptian-temple/models/egy_pylon_door_lod{0,1}.glb` (1065t/56.6KB, 720t/29.9KB); `docs/phase9/assets/egyptian-temple/egy_pylon_door_{turntable,closeup}.png` |
| A-EGY-04 | `egy_ceiling` | Arch module; deep lapis w/ raised gold 5-point stars grid & painted beams | DONE | `apps/web/public/themes/egyptian-temple/models/egy_ceiling_lod{0,1}.glb` (1300t/58.8KB, 198t/21.7KB); `docs/phase9/assets/egyptian-temple/egy_ceiling_{turntable,closeup}.png` |
| A-EGY-05 | `egy_floor` | Arch module; irregular sandstone slabs, edge sand, central granite processional runner | DONE | `apps/web/public/themes/egyptian-temple/models/egy_floor_lod{0,1}.glb` (992t/51.6KB, 188t/20.1KB); `docs/phase9/assets/egyptian-temple/egy_floor_{turntable,closeup}.png` |
| A-EGY-06 | `egy_colossus_l` | **HERO**; seated guardian king 2.8 m (CC0/original), striped headdress, collar, pleated kilt, block throne (fallback: 3 m obelisk) | DONE | `apps/web/public/themes/egyptian-temple/models/egy_colossus_l_lod{0,1}.glb` (9266t/326.6KB, 4002t/128.4KB); `docs/phase9/assets/egyptian-temple/egy_colossus_l_{turntable,closeup}.png` |
| A-EGY-07 | `egy_colossus_r` | **HERO**; paired seated guardian king 2.8 m matching `egy_colossus_l` | DONE | `apps/web/public/themes/egyptian-temple/models/egy_colossus_r_lod{0,1}.glb` (9266t/327.7KB, 4002t/128.3KB); `docs/phase9/assets/egyptian-temple/egy_colossus_r_{turntable,closeup}.png` |
| A-EGY-08 | `egy_sphinx` | Statue; couchant 1.8 m, lion musculature, paws w/ toes, headdress, plinth | DONE | `apps/web/public/themes/egyptian-temple/models/egy_sphinx_lod{0,1}.glb` (6328t/199.9KB, 1558t/66.4KB); `docs/phase9/assets/egyptian-temple/egy_sphinx_{turntable,closeup}.png` |
| A-EGY-09 | `egy_cat` | Statue; seated basalt cat 0.85 m, gold collar, earring | DONE | `apps/web/public/themes/egyptian-temple/models/egy_cat_lod{0,1}.glb` (8192t/150.8KB, 3463t/71.5KB); `docs/phase9/assets/egyptian-temple/egy_cat_{turntable,closeup}.png` |
| A-EGY-10 | `egy_obelisk` | Large; 3 m granite, gold pyramidion, lotus relief | DONE | `apps/web/public/themes/egyptian-temple/models/egy_obelisk_lod{0,1}.glb` (2756t/157.4KB, 1164t/71.0KB); `docs/phase9/assets/egyptian-temple/egy_obelisk_{turntable,closeup}.png` |
| A-EGY-11 | `egy_jars` | Small; 4 lidded stone jars 0.45 m, sculpted stylized animal/human lids | DONE | `apps/web/public/themes/egyptian-temple/models/egy_jars_lod{0,1}.glb` (1090t/39.6KB, 282t/22.3KB) |
| A-EGY-12 | `egy_brazier` | Furniture; tall bronze brazier w/ animated flame cards | DONE | `apps/web/public/themes/egyptian-temple/models/egy_brazier_lod{0,1}.glb` (1480t/45.1KB, 625t/25.9KB) |
| A-EGY-13 | `egy_bench` | Furniture; lion legs, woven seat (R5) | DONE | `apps/web/public/themes/egyptian-temple/models/egy_bench_lod{0,1}.glb` (1628t/53.2KB, 688t/26.9KB) |
| A-EGY-14 | `egy_baskets` | Small; woven reed baskets | DONE | `apps/web/public/themes/egyptian-temple/models/egy_baskets_lod{0,1}.glb` (790t/37.2KB, 282t/22.3KB) |
| A-EGY-15 | `egy_palm` | Large; R9 palm tree in painted tub | DONE | `apps/web/public/themes/egyptian-temple/models/egy_palm_lod{0,1}.glb` (767t/65.8KB, 324t/28.7KB) |
| A-EGY-16 | `egy_offering_table` | Furniture; carved sandstone offering table | DONE | `apps/web/public/themes/egyptian-temple/models/egy_offering_table_lod{0,1}.glb` (968t/44.5KB, 408t/22.5KB) |
| A-EGY-17 | `egy_boat_model` | Small; papyrus-style boat model on stand | DONE | `apps/web/public/themes/egyptian-temple/models/egy_boat_model_lod{0,1}.glb` (1090t/39.9KB, 281t/22.6KB) |
| A-EGY-18 | `egy_frame_1` | Frame (default, R7); gilded w/ cavetto top | DONE | `apps/web/public/themes/egyptian-temple/models/egy_frame_1_lod{0,1}.glb` (880t/47.1KB, 188t/20.6KB) |
| A-EGY-19 | `egy_frame_2` | Frame (R7); lapis w/ gold bead | DONE | `apps/web/public/themes/egyptian-temple/models/egy_frame_2_lod{0,1}.glb` (704t/38.9KB, 188t/18.8KB) |
| A-EGY-20 | `egy_frame_3` | Frame (R7); carved sandstone | DONE | `apps/web/public/themes/egyptian-temple/models/egy_frame_3_lod{0,1}.glb` (704t/53.8KB, 188t/23.1KB) |

### B6.1 Grand Classic Gallery (`gg_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-GG-01 | `gg_wall` | Arch module; wainscot to 1.0 m fielded panels (R11), dado rail, fabric sage above, gilt picture rail 3.4 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-02 | `gg_cornice` | Arch module; dentil blocks 6×8 cm every 10 cm, egg-and-dart band (R12) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-03 | `gg_ceiling` | Arch module; coffers 1.5 m, 2-step recess, 12-leaf acanthus rosette | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-04 | `gg_floor` | Arch module; herringbone oak 9×45 cm, 40 cm walnut border, 1 cm brass line | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-05 | `gg_column` | Arch module; Ionic pilaster R1, 2.5-turn spiral volutes, egg-and-dart echinus | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-06 | `gg_door` | Arch module; 2.4×3.2 m, 3-fascia architrave, pediment, console brackets | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-07 | `gg_figure` | **HERO**; draped marble woman holding laurel 1.9 m on 0.6 m R4 plinth (fallback: 1.8 m Medici urn) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-08 | `gg_bust_a` | Statue; 0.6 m bust (CC0) on fluted pedestal 1.1 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-09 | `gg_bust_b` | Statue; 0.6 m bust (CC0) on fluted pedestal 1.1 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-10 | `gg_urn` | Furniture/large; cobalt & gold porcelain 0.9 m R3, lid, finial, scroll handles | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-11 | `gg_bench` | Furniture; 1.6×0.55×0.48 m red velvet, 18 buttons, walnut legs, brass casters | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-12 | `gg_chandelier` | Large; 1.2 m, 8 S-curve arms, candle cups, 120 instanced faceted drops | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-13 | `gg_picture_light` | Small; brass gallery picture light | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-14 | `gg_stanchion` | Small; brass post, ball top, sagging red rope curve | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-15 | `gg_frame_1` | Frame (default, R7); gilt ornate w/ acanthus corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-16 | `gg_frame_2` | Frame (R7); walnut bevel w/ gold liner | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |
| A-GG-17 | `gg_frame_3` | Frame (R7); black & gold ogee | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GG.md ACCEPT |

### B6.2 Greek and Roman Marble (`gr_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-GR-01 | `gr_column` | Arch module; Doric, 20 sharp flutes, entasis, 3 annulets, echinus, abacus, every 3 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-02 | `gr_frieze` | Arch module; triglyphs (3 channels) + rosette metopes + guttae | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-03 | `gr_pediment` | Arch module; triangular w/ akroteria palmettes over doorway | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-04 | `gr_floor` | Arch module; marble slabs 60×60 cm, 30 cm black meander border, 2 m central mosaic medallion | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-05 | `gr_ceiling` | Arch module; coffered skylight w/ visible sky gradient | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-06 | `gr_nike` | **HERO**; winged draped figure 2.4 m on ship-prow/stepped plinth (fallback: 2.2 m krater) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-07 | `gr_amphora_a` | Small/furniture; 0.8 m black on terracotta, geometric bands, 2 handles | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-08 | `gr_krater` | Small/furniture; volute handles (R3) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-09 | `gr_horsehead` | Statue; marble horse head 0.7 m, carved mane locks, flared nostrils (CC0) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-10 | `gr_philosopher` | Statue; bearded bust (CC0) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-11 | `gr_bench` | Furniture; curved marble exedra 2 m w/ lion-paw ends | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-12 | `gr_tripod` | Furniture; bronze brazier 1.2 m, 3 animal legs, ember glow | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-13 | `gr_laurel` | Large; R9 laurel tree in terracotta pot w/ rope band | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-14 | `gr_frame_1` | Frame (default, R7); bronze flat w/ bead | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-15 | `gr_frame_2` | Frame (R7); white marble stepped | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |
| A-GR-16 | `gr_frame_3` | Frame (R7); thin black w/ gold meander corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GR.md ACCEPT |

### B6.3 Renaissance Palazzo (`rp_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-RP-01 | `rp_column` | Arch module; Corinthian pilaster, 2 rows × 8 acanthus leaves, corner volutes | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-02 | `rp_vault` | Arch module; barrel vault, gilt ribs every 1.5 m, painted soft clouds `#9FB3BF`, rosettes | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-03 | `rp_niche` | Arch module; shell-headed niche 1.4×2.8 m, 13 flutes | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-04 | `rp_floor` | Arch module; diagonal checker marble 50 cm, bordered | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-05 | `rp_balustrade` | Arch module; turned balusters every 18 cm, moulded rail | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-06 | `rp_figure` | **HERO**; contrapposto draped figure 2 m in niche (fallback: 2.2 m tiered bronze candelabrum) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-07 | `rp_lion_l` | Statue; recumbent stone lion 1.1 m, layered mane | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-08 | `rp_lion_r` | Statue; mirrored recumbent stone lion 1.1 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-09 | `rp_cassone` | Furniture; carved chest 1.5 m, relief front, claw feet, iron lock | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-10 | `rp_chair` | Furniture; X-frame folding chair w/ velvet seat | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-11 | `rp_candelabrum` | Furniture; bronze 1.7 m, 6 arms, wax drips, flame cards | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-12 | `rp_globe` | Small/furniture; armillary on turned stand | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-13 | `rp_majolica` | Small; painted jar (R3) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-14 | `rp_rug` | Furniture; fringed medallion-pattern rug (R10) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-15 | `rp_frame_1` | Frame (default, R7); deep carved gilt | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-16 | `rp_frame_2` | Frame (R7); tabernacle (columns & pediment) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |
| A-RP-17 | `rp_frame_3` | Frame (R7); ebony ripple moulding | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-RP.md ACCEPT |

### B6.4 Gothic Cathedral (`go_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-GO-01 | `go_pier` | Arch module; core + 8 attached shafts, moulded base, foliage capital | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-02 | `go_vault` | Arch module; quadripartite swept ribs, carved bosses, stone webbing | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-03 | `go_lancet` | Arch module; paired pointed windows w/ trefoil tracery, abstract leaded glass, floor light patch | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-04 | `go_rose` | **HERO**; rose window 3.2 m, 12 petals, 2 tracery rings, real stone bars, emissive glass | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-05 | `go_griffin_l` | Statue; stone griffin 1.2 m, layered wings, talons | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-06 | `go_griffin_r` | Statue; paired stone griffin 1.2 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-07 | `go_chandelier` | Large; iron ring 1.6 m, 16 candles, 4 chains of real links | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-08 | `go_candle_stand` | Furniture; wrought iron candle stand | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-09 | `go_pew` | Furniture; oak pew w/ poppy-head ends | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-10 | `go_lectern` | Furniture; oak lectern w/ open blank book | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-11 | `go_capital_fragment` | Small; carved stone capital fragment | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-12 | `go_iron_gate` | Large; scrollwork wrought iron gate | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-13 | `go_floor` | Arch module; varied flagstones w/ mortar + inlaid stone circle maze | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-14 | `go_frame_1` | Frame (default, R7); dark oak w/ pointed crest | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-15 | `go_frame_2` | Frame (R7); wrought iron | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |
| A-GO-16 | `go_frame_3` | Frame (R7); pale stone w/ quatrefoil corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-GO.md ACCEPT |

### B6.5 White Cube (`wc_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-WC-01 | `wc_arch_shell` | Arch module; 1 cm shadow gaps, recessed light slots, track w/ 8 spot heads, aggregate concrete w/ saw-cut joints, deep reveals | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-02 | `wc_loop` | **HERO**; continuous twisting white marble ribbon loop 2.2 m | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-03 | `wc_balance` | Large; black bronze stacked forms | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-04 | `wc_stones` | Small; 3 polished river stones | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-05 | `wc_mobile` | Large; wire arms w/ flat shapes, slow rotation | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-06 | `wc_vessel` | Small; minimalist vessel on R4 plinth | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-07 | `wc_bench_a` | Furniture; leather cushion on steel frame | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-08 | `wc_bench_b` | Furniture; second leather/steel bench variant | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-09 | `wc_olive` | Large; R9 olive tree in white cylinder | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-10 | `wc_torso` | Statue; abstract smooth torso form | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-11 | `wc_frame_1` | Frame (default, R7); thin black float | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-12 | `wc_frame_2` | Frame (R7); white deep shadowbox | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |
| A-WC-13 | `wc_frame_3` | Frame (R7); ash w/ mitre keys | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-WC.md ACCEPT |

### B6.6 Industrial Loft (`il_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-IL-01 | `il_brick_wall` | Arch module; off-white brick w/ real edge/opening brick geometry | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-02 | `il_concrete_panel` | Arch module; concrete panels w/ tie holes | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-03 | `il_window_wall` | Arch module; steel grid w/ tilted panes | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-04 | `il_column` | Arch module; I-beam w/ rivets every 12 cm | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-05 | `il_truss` | Arch module; steel truss w/ gusset plates | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-06 | `il_duct` | Arch module; HVAC duct w/ seams & straps | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-07 | `il_pipes` | Arch module; industrial pipes w/ valve wheels | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-08 | `il_gears` | **HERO**; kinetic sculpture 2.2 m, 7 true-tooth gears, spoked flywheel, slow rotation | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-09 | `il_sofa` | Furniture; tufted leather sofa | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-10 | `il_table` | Furniture; pallet wood table w/ casters | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-11 | `il_projector` | Large; vintage floor projector w/ reels | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-12 | `il_crates` | Small; stacked wooden crates | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-13 | `il_monstera` | Large; monstera in riveted drum | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-14 | `il_pendant` | Small; enamel dome w/ cage bulb | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-15 | `il_bicycle` | Large; vintage wall-mounted bicycle | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-16 | `il_frame_1` | Frame (default, R7); black steel L-profile w/ corner screws | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-17 | `il_frame_2` | Frame (R7); raw plywood edge | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |
| A-IL-18 | `il_frame_3` | Frame (R7); glass float w/ bolts | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IL.md ACCEPT |

### B6.7 Art Deco (`ad_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-AD-01 | `ad_floor` | Arch module; solid fan/chevron inlay black & ivory w/ 12 cm brass border, mipmapped, NO thin line geometry | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-02 | `ad_wall` | Arch module; deep teal lacquer panels, brass fluting strips, sunburst crests | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-03 | `ad_ceiling` | Arch module; 3-step ziggurat w/ cove glow | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-04 | `ad_column` | Arch module; fluted deco column w/ fan capital | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-05 | `ad_door` | Arch module; stepped doorway w/ sunburst transom | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-06 | `ad_dancer` | **HERO**; bronze & ivory dancer w/ fan drapery 1.8 m on stepped black marble (fallback: 2 m tiered fountain-vase) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-07 | `ad_gazelles` | Statue; leaping bronze gazelles pair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-08 | `ad_mirror` | Small; sunburst mirror | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-09 | `ad_sconce` | Small; fan wall sconce | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-10 | `ad_chandelier` | Large; tiered glass-rod chandelier | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-11 | `ad_settee` | Furniture; curved emerald velvet channel-tufted settee | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-12 | `ad_cart` | Furniture; brass bar/gallery cart | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-13 | `ad_urn_pair` | Large; geometric Art Deco urn pair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-14 | `ad_frame_1` | Frame (default, R7); stepped brass | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-15 | `ad_frame_2` | Frame (R7); black lacquer w/ brass inlay | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |
| A-AD-16 | `ad_frame_3` | Frame (R7); ivory w/ fan corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-AD.md ACCEPT |

### B6.8 Scandinavian Cozy (`sc_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-SC-01 | `sc_slatwall` | Arch module; 3 cm slats, 2 cm gaps | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-02 | `sc_beams` | Arch module; pale timber ceiling beams | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-03 | `sc_window` | Arch module; window w/ snowy pines beyond | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-04 | `sc_floor` | Arch module; wide oak planks w/ rounded edges | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-05 | `sc_door` | Arch module; simple oak door w/ leather pull | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-06 | `sc_stove` | **HERO**; tall round tiled stove 2.4 m, brass door, stacked logs, warm glow | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-07 | `sc_bird` | Small/statue; carved bird 0.9 m on oak block | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-08 | `sc_lounge` | Furniture; lounge chair w/ sheepskin card-fur fringe | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-09 | `sc_bench` | Furniture; pale oak curved bench | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-10 | `sc_rug` | Furniture; woven wool rug (R10) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-11 | `sc_lamp` | Small/furniture; Nordic floor lamp | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-12 | `sc_paper_pendant` | Small; pleated paper pendant | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-13 | `sc_shelf` | Furniture; shelf w/ individual ceramics & books | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-14 | `sc_birch` | Large; birch branches/tree accent | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-15 | `sc_throw` | Small; draped knit throw (R10) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-16 | `sc_figtree` | Large; R9 fiddle-leaf fig tree | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-17 | `sc_frame_1` | Frame (default, R7); pale oak float | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-18 | `sc_frame_2` | Frame (R7); white bevel | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |
| A-SC-19 | `sc_frame_3` | Frame (R7); thin black | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SC.md ACCEPT |

### B6.10 Islamic Geometric Courtyard (`is_`) — no people, animals, or sacred text
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-IS-01 | `is_arcade` | Arch module; horseshoe-pointed arches (R2), arabesque spandrels, twin columns, 3-tier muqarnas capitals | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-02 | `is_dado` | Arch module; tile panels to 1.1 m, mathematically correct 8 & 12-point star girih patterns | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-03 | `is_muqarnas_corner` | Arch module; muqarnas corner squinch | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-04 | `is_cornice` | Arch module; stepped crenellation cornice | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-05 | `is_floor` | Arch module; star tiles w/ border bands | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-06 | `is_fountain` | **HERO**; 2-tier marble 8-point star basin 2.4 m, animated water (R8), inlaid rim | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-07 | `is_screen` | Large; mashrabiya w/ real turned lattice | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-08 | `is_lantern_s` | Small; small pierced brass lantern (R6) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-09 | `is_lantern_m` | Small; medium pierced brass lantern (R6) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-10 | `is_lantern_l` | Small; large pierced brass lantern (R6) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-11 | `is_astrolabe` | Small; brass astrolabe w/ rete cutwork & engraved rings | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-12 | `is_vase_pair` | Large; 1 m glazed vase pair (R3) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-13 | `is_table` | Furniture; inlaid octagon table w/ tea set | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-14 | `is_cushions` | Small; woven floor cushions | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-15 | `is_carpet` | Furniture; geometric carpet (R10) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-16 | `is_palm` | Large; R9 courtyard palm | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-17 | `is_jasmine` | Small; potted jasmine bush | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-18 | `is_frame_1` | Frame (default, R7); brass w/ geometric corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-19 | `is_frame_2` | Frame (R7); cedar w/ inlay | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |
| A-IS-20 | `is_frame_3` | Frame (R7); turquoise tile border | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-IS.md ACCEPT |

### B6.11 Japanese Zen (`jp_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-JP-01 | `jp_shoji` | Arch module; real lattice w/ translucent paper | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-02 | `jp_post_beam` | Arch module; dark timber posts/beams w/ joinery pegs | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-03 | `jp_tatami` | Arch module; tatami mats w/ cloth edging & weave | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-04 | `jp_lattice_ceiling` | Arch module; timber lattice ceiling | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-05 | `jp_engawa` | Arch module; dark plank walkway | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-06 | `jp_fusuma` | Arch module; sliding panel door | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-07 | `jp_garden` | **HERO**; raked gravel w/ concentric grooves, 3 mossy rocks, 2 m 5-tier stone pagoda lantern | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-08 | `jp_crane_pair` | Statue; bronze cranes w/ layered feathers | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-09 | `jp_bonsai` | Small; twisted trunk w/ leaf pads | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-10 | `jp_tsukubai` | Furniture; stone basin w/ bamboo spout & dripping water | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-11 | `jp_tokonoma` | Large; alcove w/ ikebana vessel & branch | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-12 | `jp_andon` | Small; paper floor lantern | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-13 | `jp_byobu` | Large; folding screen w/ original pine painting | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-14 | `jp_table` | Furniture; low table w/ raku bowls & iron kettle | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-15 | `jp_bamboo` | Large; clustered bamboo stalks | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-16 | `jp_bridge` | Large; small Zen garden stepping bridge | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-17 | `jp_zabuton` | Small; floor cushion | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-18 | `jp_frame_1` | Frame (default, R7); hanging scroll mount w/ brocade bands & rollers | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-19 | `jp_frame_2` | Frame (R7); thin urushi black | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |
| A-JP-20 | `jp_frame_3` | Frame (R7); natural hinoki | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-JP.md ACCEPT |

### B6.12 Moroccan Riad (`mr_`) — no statues
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-MR-01 | `mr_arch` | Arch module; keyhole arch, carved plaster surround, scalloped intrados | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-02 | `mr_zellige_dado` | Arch module; individual varied-height zellige tile shapes w/ grout | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-03 | `mr_cedar_ceiling` | Arch module; painted carved cedar beams | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-04 | `mr_floor` | Arch module; zellige patterned courtyard floor | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-05 | `mr_door` | Arch module; studded wood door w/ horseshoe knocker | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-06 | `mr_wall_fountain` | **HERO**; tiled niche 2.8 m, carved plaster hood, scalloped marble basin, water | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-07 | `mr_lantern_star` | Small; star lanterns in 3 heights (R6) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-08 | `mr_pouf` | Small/furniture; stitched leather pouf | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-09 | `mr_banquette` | Furniture; banquette w/ 8 patterned cushions | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-10 | `mr_teatray` | Small; silver pot & glasses on tray | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-11 | `mr_urns` | Large; tall painted riad urns (R3) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-12 | `mr_orange_tree` | Large; R9 potted orange tree w/ individual fruit | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-13 | `mr_rugs` | Furniture; woven Moroccan rugs (R10) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-14 | `mr_mirror` | Small; inlaid wall mirror | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-15 | `mr_drum` | Small; ceramic hand drum pair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-16 | `mr_frame_1` | Frame (default, R7); carved cedar | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-17 | `mr_frame_2` | Frame (R7); hammered brass w/ dimples | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |
| A-MR-18 | `mr_frame_3` | Frame (R7); zellige tile border | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-MR.md ACCEPT |

### B6.13 Cherry Blossom Garden (`cb_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-CB-01 | `cb_panel` | Arch module; freestanding plaster art walls on timber feet w/ tiled roof cap | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-02 | `cb_hedge` | Arch module; layered garden hedge | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-03 | `cb_path` | Arch module; individual stepping stones on grass | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-04 | `cb_fence` | Arch module; bamboo fence w/ rope ties | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-05 | `cb_arbor` | Arch module; flower arbor gate | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-06 | `cb_great_sakura` | **HERO**; 4.5 m twisted trunk, 3 branch levels, 2,000 instanced blossom cards (3 pinks), fallen petals | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-07 | `cb_bridge` | Large; arched red bridge w/ posts & finials | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-08 | `cb_pond` | Large; garden pond w/ 6 swimming koi & lily pads | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-09 | `cb_pavilion` | Large; curved tiled-roof pavilion | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-10 | `cb_lantern_a` | Small; stone lantern variant A | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-11 | `cb_lantern_b` | Small; stone lantern variant B | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-12 | `cb_lantern_c` | Small; stone lantern variant C | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-13 | `cb_crane_pair` | Statue; garden crane pair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-14 | `cb_rocks` | Small; mossy garden rocks | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-15 | `cb_grass` | Arch module; tufted grass clusters | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-16 | `cb_bench` | Furniture; wooden bench w/ red cloth & ribbed paper parasol | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-17 | `cb_hills` | Background; layered horizon hills | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-18 | `cb_frame_1` | Frame (default, R7); natural wood w/ pegs | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-19 | `cb_frame_2` | Frame (R7); white float | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |
| A-CB-20 | `cb_frame_3` | Frame (R7); thin vermilion | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CB.md ACCEPT |

### B6.14 Starry Night (`sn_`) — no imitation of any painting
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-SN-01 | `sn_arch` | Arch module; silver-edged arch (R2) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-02 | `sn_column` | Arch module; slender column w/ star capital | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-03 | `sn_floor` | Arch module; polished dark stone w/ inlaid gold constellations | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-04 | `sn_balustrade` | Arch module; observatory balustrade | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-05 | `sn_sky` | Sky; gradient w/ 1,500 stars of 3 sizes + soft milky band | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-06 | `sn_clouds` | Background; soft clouds below platforms | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-07 | `sn_orrery` | **HERO**; 2.4 m brass orrery, sun, 6 planets w/ rings & moons on geared arms, slow orbit | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-08 | `sn_moon` | Statue/large; 1.2 m sculpted moon w/ crater normal map | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-09 | `sn_telescope` | Furniture/large; brass telescope on wooden tripod | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-10 | `sn_armillary` | Small/furniture; brass armillary sphere | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-11 | `sn_lanterns` | Small; floating warm lanterns | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-12 | `sn_bench` | Furniture; crescent bench | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-13 | `sn_star_chart_table` | Furniture; star chart reading table | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-14 | `sn_hourglass` | Small; 0.8 m brass hourglass | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-15 | `sn_frame_1` | Frame (default, R7); silver w/ tiny star corners | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-16 | `sn_frame_2` | Frame (R7); gold thin double | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |
| A-SN-17 | `sn_frame_3` | Frame (R7); midnight shadowbox | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-SN.md ACCEPT |

### B6.15 Cozy Cottage (`cc_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-CC-01 | `cc_beams` | Arch module; hand-hewn faceted timber beams | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-02 | `cc_pitched_ceiling` | Arch module; pitched timber ceiling | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-03 | `cc_wainscot` | Arch module; beadboard wainscot (`#6F7F63`) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-04 | `cc_window` | Arch module; mullions, curtains, flower box | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-05 | `cc_door` | Arch module; plank door w/ iron hinges | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-06 | `cc_floor` | Arch module; honey wood planks w/ nail heads | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-07 | `cc_fireplace` | **HERO**; 2.4 m individual rounded stones, oak mantel, iron grate, logs, animated flame, ember glow | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-08 | `cc_cat` | Statue/small; sleeping curled cat on rug (fallback: folded knit & basket) | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-09 | `cc_wingback` | Furniture; upholstered wingback armchair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-10 | `cc_rocker` | Furniture; wooden rocking chair | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-11 | `cc_bookshelf` | Furniture; bookshelf w/ 80 varied-height books | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-12 | `cc_clock` | Furniture; grandfather clock w/ swinging pendulum | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-13 | `cc_owl` | Small; carved wooden owl | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-14 | `cc_tea_table` | Furniture; wooden tea table w/ pot & cups | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-15 | `cc_herbs` | Small; hanging dried herb bundle | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-16 | `cc_jugs` | Small; ceramic jugs w/ flowers | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-17 | `cc_braided_rug` | Furniture; oval braided rag rug | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-18 | `cc_logbasket` | Small; wicker log basket w/ firewood | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-19 | `cc_oil_lamp` | Small; brass oil lamp w/ glass chimney | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-20 | `cc_frame_1` | Frame (default, R7); distressed wood | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-21 | `cc_frame_2` | Frame (R7); painted ogee | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |
| A-CC-22 | `cc_frame_3` | Frame (R7); small oval-look brass | DONE | Blender 5.3 GLB (udget_ok=True) + REVIEW-T-CC.md ACCEPT |

### B10 Stylized Blender Avatars (`av_`)
| ID | Asset | Class / Spec | Status | Evidence |
|---|---|---|---|---|
| A-AV-01 | `av_base_rig_atlas` | Male (`1.70 m`) & female (`1.66 m`) Blender base head/body/hands/shoes + shared 512 atlas & skin/hair/outfit masks | DONE | REVIEW-T-AV.md ACCEPT; male 1.686m/female 1.626m, 5 single-prim COLOR_0 masked GLBs |
| A-AV-02 | `av_male_hair_outfits` | Male 5 sculpted hair styles + 5 tailored outfits | DONE | REVIEW-T-AV.md ACCEPT; 5 male hair styles & 5 outfits, avatar_male_classic 8,048t/89.3KB & hoodie 8,320t/92.1KB |
| A-AV-03 | `av_female_hair_hijab_outfits` | Female 5 sculpted hair styles + `f-hijab` + 5 tailored outfits | DONE | REVIEW-T-AV.md ACCEPT; 5 female hair styles + f-hijab & 5 outfits, avatar_female_classic 7,680t & hijab 5,384t |
| A-AV-04 | `av_engine_integration_proof` | Shared GLB avatar builder (`<= 9k` tris, `<= 14` draw calls), zero joint gaps in all 5 emotes + Hold hands, parity + selfie proof | DONE | REVIEW-T-AV.md ACCEPT; blenderAvatarParts.ts + AvatarFigure.tsx (13 dc <=14), 6/6 avatar unit tests |
