# Phase 9 Master Spec — Ordered Task Card Queue (`docs/phase9/TASKS_QUEUE.md`)

Legend: `[ ]` todo | `[~]` active | `[x]` accepted (`DONE`) | `[!]` blocked | `[R]` rejected (rework)

**Strict gate rule (A7):** Egyptian Temple (`T-EGY-001`..`T-EGY-GATE`) is the pilot. No Stage 3 theme card may begin until `T-EGY-GATE` is marked `[x]` accepted by `[NEON]`.

---

## Stage 0 — Blender Pipeline Foundation
- `[x]` `T-INIT-001` — Initialize Part A orchestration records (`cards/`, `TASKS_QUEUE.md`, reset `REQUIREMENTS.md`, update `PROGRESS.md` & `DECISIONS_LOG.md`)
- `[x]` `T-BLENDER-001` — B4 Material Library (`tools/blender/phase9_lib/materials.py` — all 30 named PBR materials `M_MARBLE_WHITE`..`M_FOLIAGE` + rendered swatch proof sheet)
- `[x]` `T-BLENDER-002` — B5 Recipe Library (`tools/blender/phase9_lib/recipes.py` — `R1`..`R12`) + B2/B3 Pipeline (`tools/blender/phase9_lib/pipeline.py` — high->low LOD0/LOD1/LOD2, UV 8px padding, Cycles OPTIX/CUDA baking, WebP + `EXT_meshopt_compression` GLB export, 4-angle `turntable.png`, 0.5m `closeup.png`, black silhouette strip, budget verifier)
- `[x]` `T-BLENDER-003` — B2 CC0 Asset Fetcher (`tools/blender/phase9_lib/cc0_fetch.py` — SMK Open / Smithsonian CC0 / Poly Haven scripted search/verify/credit helper + anatomy base-mesh & cloth-sim statue fallback builder)

## Stage 1 — Engine & UI Upgrades for Part B
- `[x]` `T-ENG-001` — B12 Look Step phone UI (`< 600px` 1 card/row, 2 tablet, 3–4 desktop, two full description lines never `"..."`, fix sticky bar `"C."` truncation, remove stray heading focus box on `.om-h1-focusable`) + B6/B7 artwork sizing (`0.9–1.4 m` long edge, featured `1.8 m`, center `1.55 m`) & neutral/unlit artwork surface rendering (zero theme color tinting)
- `[x]` `T-ENG-002` — B3/B7/B13 GLB+Meshopt+Progressive LOD loader (`apps/web/src/themes/runtime/glbAssetLoader.ts` using Three.js `GLTFLoader` + `MeshoptDecoder`, LOD0 `< 4m` med/high, LOD1 `4–10m` / low tier, room culling, 3-stage progressive load with 300ms fade, `anisotropy = 4`, single-theme disposal) + ACESFilmic tone mapping + warm key / cool fill / floor bounce lighting + additive `ThemePackSchema` `models[]` / `anchors[]` / `inspectables[]` support
- `[x]` `T-ENG-003` — B8 Deterministic Anchor Placement (`apps/web/src/themes/kit/anchorPlacement.ts`: `entry_hero`, `end_wall_hero`, `doorway_flank_l/r`, `corner`, `between_art`, `ceiling_center`, `courtyard_center`; guaranteed hero visible from entrance in every layout with small-room variant; 1.2m walkway, 1.0m before art, colliders on large props)
- `[x]` `T-ENG-004` — B9 Close-Up Sculpture/Feature Inspection (`apps/web/src/walk/SculptureCloserModal.tsx`: tap sculpture/feature -> drag orbit, pinch zoom, LOD0 on demand, EN+AR placard with factual `"inspired by"` line, single shared walk WebGL context)
- `[x]` `T-ENG-005` — B3/B14 Validator (`scripts/validate-themes.mjs` updated to B3 budgets: `<= 3.5 MB` high/med, `<= 1.4 MB` low, `<= 300k` visible tris med / `<= 130k` low, `<= 150` draw calls, `<= 192 MB` tex med / `<= 96 MB` low, `<= 80 KB` 800×600 preview) & Capture/Proof (`scripts/capture-theme-previews.mjs`: eye height `1.55 m`, FOV `60`, 800×600 `<= 80 KB` preview, automated all-assets-loaded check, hero-in-frustum check, mean art-wall luminance `>= 0.25`, 4 phone + 1 landscape + 1 desktop captures, grayscale silhouette sheet)

## Stage 2 — PILOT GATE: B6.9 Egyptian Temple (`egy_`)
- `[x]` `T-EGY-001` — `egy_wall` (ashlar blocks 90×45 cm, chipped edges, painted lotus/papyrus/sun-disc/geometric frieze at 2.7–3.3 m via R12)
- `[x]` `T-EGY-002` — `egy_column` (papyrus bundle of 8 stems, red/blue/gold binding rings, open layered petal capital, square abacus, painted base leaves, 4.6 m)
- `[x]` `T-EGY-003` — `egy_pylon_door` (battered jambs, torus roll moulding, cavetto cornice with painted feathers, 2 m winged sun disc relief)
- `[x]` `T-EGY-004` — `egy_ceiling` (deep lapis with raised gold five-point stars grid & painted beams) + `egy_floor` (large irregular sandstone slabs, edge sand, central granite runner)
- `[x]` `T-EGY-005` — **HERO** `egy_colossus_l` & `egy_colossus_r` (2.8 m seated guardian kings, CC0 scan preferred or original anatomy + block throne; fallback: pair of 3 m obelisks)
- `[x]` `T-EGY-006` — `egy_sphinx` (couchant 1.8 m, lion musculature, paws with toes, headdress, plinth)
- `[x]` `T-EGY-007` — `egy_cat` (seated basalt cat 0.85 m, gold collar, earring)
- `[x]` `T-EGY-008` — `egy_obelisk` (3 m red granite, gold pyramidion, lotus relief)
- `[x]` `T-EGY-009` — `egy_jars` (four lidded stone jars 0.45 m, sculpted stylized animal/human lids)
- `[x]` `T-EGY-010` — `egy_brazier` (tall bronze brazier with animated flame cards)
- `[x]` `T-EGY-011` — `egy_bench` (lion legs, woven seat, R5)
- `[x]` `T-EGY-012` — `egy_baskets`, `egy_offering_table`, `egy_boat_model` (papyrus-style boat on stand)
- `[x]` `T-EGY-013` — `egy_palm` (R9 palm tree in painted tub)
- `[x]` `T-EGY-014` — `egy_frames` (3 R7 profiles: gilded cavetto-top, lapis gold bead, carved sandstone)
- `[x]` `T-EGY-015` — Egyptian Temple pack integration, real-engine captures (4 phone, 1 landscape, 1 desktop, 800×600 preview), B14 automated proof, build + tests
- `[x]` `T-EGY-GATE` — **PILOT ACCEPTANCE GATE** (Neon inspected every Egyptian asset turntable/closeup, every in-engine screenshot, luminance 0.522 >= 0.25, budgets green, tests green; **Stage 3 UNLOCKED**)

## Stage 3 — Remaining 14 Themes (Gated Behind `T-EGY-GATE`)

### 3.1 B6.1 Grand Classic Gallery (`gg_`)
- `[ ]` `T-GG-001` (`gg_wall`), `T-GG-002` (`gg_cornice`), `T-GG-003` (`gg_ceiling`), `T-GG-004` (`gg_floor`), `T-GG-005` (`gg_column`), `T-GG-006` (`gg_door`), `T-GG-007` (HERO `gg_figure`), `T-GG-008` (`gg_bust_a`, `gg_bust_b`), `T-GG-009` (`gg_urn`), `T-GG-010` (`gg_bench`), `T-GG-011` (`gg_chandelier`), `T-GG-012` (`gg_picture_light`, `gg_stanchion`), `T-GG-013` (`gg_frames`), `T-GG-014` (integration + B14 proof + build/tests)

### 3.2 B6.2 Greek & Roman Marble (`gr_`)
- `[ ]` `T-GR-001` (`gr_column`), `T-GR-002` (`gr_frieze`), `T-GR-003` (`gr_pediment`), `T-GR-004` (`gr_floor`), `T-GR-005` (`gr_ceiling`), `T-GR-006` (HERO `gr_nike`), `T-GR-007` (`gr_amphora_a`), `T-GR-008` (`gr_krater`), `T-GR-009` (`gr_horsehead`), `T-GR-010` (`gr_philosopher`), `T-GR-011` (`gr_bench`), `T-GR-012` (`gr_tripod`, `gr_laurel`), `T-GR-013` (`gr_frames`), `T-GR-014` (integration + B14 proof + build/tests)

### 3.3 B6.3 Renaissance Palazzo (`rp_`)
- `[ ]` `T-RP-001` (`rp_column`), `T-RP-002` (`rp_vault`), `T-RP-003` (`rp_niche`), `T-RP-004` (`rp_floor`), `T-RP-005` (`rp_balustrade`), `T-RP-006` (HERO `rp_figure`), `T-RP-007` (`rp_lion_l`, `rp_lion_r`), `T-RP-008` (`rp_cassone`), `T-RP-009` (`rp_chair`), `T-RP-010` (`rp_candelabrum`), `T-RP-011` (`rp_globe`), `T-RP-012` (`rp_majolica`, `rp_rug`), `T-RP-013` (`rp_frames`), `T-RP-014` (integration + B14 proof + build/tests)

### 3.4 B6.4 Gothic Cathedral (`go_`)
- `[ ]` `T-GO-001` (`go_pier`), `T-GO-002` (`go_vault`), `T-GO-003` (`go_lancet`), `T-GO-004` (HERO `go_rose`), `T-GO-005` (`go_griffin_l`, `go_griffin_r`), `T-GO-006` (`go_chandelier`), `T-GO-007` (`go_candle_stand`), `T-GO-008` (`go_pew`), `T-GO-009` (`go_lectern`), `T-GO-010` (`go_capital_fragment`, `go_iron_gate`), `T-GO-011` (`go_floor`), `T-GO-012` (`go_frames`), `T-GO-013` (integration + B14 proof + build/tests)

### 3.5 B6.5 White Cube (`wc_`)
- `[ ]` `T-WC-001` (`wc_arch_shell`), `T-WC-002` (HERO `wc_loop`), `T-WC-003` (`wc_balance`), `T-WC-004` (`wc_stones`), `T-WC-005` (`wc_mobile`), `T-WC-006` (`wc_vessel`), `T-WC-007` (`wc_bench_a`, `wc_bench_b`), `T-WC-008` (`wc_olive`), `T-WC-009` (`wc_torso`), `T-WC-010` (`wc_frames`), `T-WC-011` (integration + B14 proof + build/tests)

### 3.6 B6.6 Industrial Loft (`il_`)
- `[ ]` `T-IL-001` (`il_brick_wall`), `T-IL-002` (`il_concrete_panel`), `T-IL-003` (`il_window_wall`), `T-IL-004` (`il_column`), `T-IL-005` (`il_truss`), `T-IL-006` (`il_duct`, `il_pipes`), `T-IL-007` (HERO `il_gears`), `T-IL-008` (`il_sofa`), `T-IL-009` (`il_table`), `T-IL-010` (`il_projector`), `T-IL-011` (`il_crates`, `il_monstera`), `T-IL-012` (`il_pendant`, `il_bicycle`), `T-IL-013` (`il_frames`), `T-IL-014` (integration + B14 proof + build/tests)

### 3.7 B6.7 Art Deco (`ad_`)
- `[ ]` `T-AD-001` (`ad_floor`), `T-AD-002` (`ad_wall`), `T-AD-003` (`ad_ceiling`), `T-AD-004` (`ad_column`), `T-AD-005` (`ad_door`), `T-AD-006` (HERO `ad_dancer`), `T-AD-007` (`ad_gazelles`), `T-AD-008` (`ad_mirror`), `T-AD-009` (`ad_sconce`), `T-AD-010` (`ad_chandelier`), `T-AD-011` (`ad_settee`), `T-AD-012` (`ad_cart`, `ad_urn_pair`), `T-AD-013` (`ad_frames`), `T-AD-014` (integration + B14 proof + build/tests)

### 3.8 B6.8 Scandinavian Cozy (`sc_`)
- `[ ]` `T-SC-001` (`sc_slatwall`), `T-SC-002` (`sc_beams`), `T-SC-003` (`sc_window`), `T-SC-004` (`sc_floor`), `T-SC-005` (`sc_door`), `T-SC-006` (HERO `sc_stove`), `T-SC-007` (`sc_bird`), `T-SC-008` (`sc_lounge`), `T-SC-009` (`sc_bench`, `sc_rug`), `T-SC-010` (`sc_lamp`, `sc_paper_pendant`), `T-SC-011` (`sc_shelf`), `T-SC-012` (`sc_birch`, `sc_throw`, `sc_figtree`), `T-SC-013` (`sc_frames`), `T-SC-014` (integration + B14 proof + build/tests)

### 3.9 B6.10 Islamic Geometric Courtyard (`is_`)
- `[ ]` `T-IS-001` (`is_arcade`), `T-IS-002` (`is_dado`), `T-IS-003` (`is_muqarnas_corner`), `T-IS-004` (`is_cornice`), `T-IS-005` (`is_floor`), `T-IS-006` (HERO `is_fountain`), `T-IS-007` (`is_screen`), `T-IS-008` (`is_lantern_s`, `is_lantern_m`, `is_lantern_l`), `T-IS-009` (`is_astrolabe`), `T-IS-010` (`is_vase_pair`), `T-IS-011` (`is_table`, `is_cushions`), `T-IS-012` (`is_carpet`, `is_palm`, `is_jasmine`), `T-IS-013` (`is_frames`), `T-IS-014` (integration + B14 proof + build/tests)

### 3.10 B6.11 Japanese Zen (`jp_`)
- `[ ]` `T-JP-001` (`jp_shoji`), `T-JP-002` (`jp_post_beam`), `T-JP-003` (`jp_tatami`), `T-JP-004` (`jp_lattice_ceiling`), `T-JP-005` (`jp_engawa`, `jp_fusuma`), `T-JP-006` (HERO `jp_garden`), `T-JP-007` (`jp_crane_pair`), `T-JP-008` (`jp_bonsai`), `T-JP-009` (`jp_tsukubai`), `T-JP-010` (`jp_tokonoma`), `T-JP-011` (`jp_andon`), `T-JP-012` (`jp_byobu`), `T-JP-013` (`jp_table`, `jp_bamboo`, `jp_bridge`, `jp_zabuton`), `T-JP-014` (`jp_frames`), `T-JP-015` (integration + B14 proof + build/tests)

### 3.11 B6.12 Moroccan Riad (`mr_`)
- `[ ]` `T-MR-001` (`mr_arch`), `T-MR-002` (`mr_zellige_dado`), `T-MR-003` (`mr_cedar_ceiling`), `T-MR-004` (`mr_floor`), `T-MR-005` (`mr_door`), `T-MR-006` (HERO `mr_wall_fountain`), `T-MR-007` (`mr_lantern_star`), `T-MR-008` (`mr_pouf`), `T-MR-009` (`mr_banquette`), `T-MR-010` (`mr_teatray`), `T-MR-011` (`mr_urns`, `mr_orange_tree`), `T-MR-012` (`mr_rugs`, `mr_mirror`, `mr_drum`), `T-MR-013` (`mr_frames`), `T-MR-014` (integration + B14 proof + build/tests)

### 3.12 B6.13 Cherry Blossom Garden (`cb_`)
- `[ ]` `T-CB-001` (`cb_panel`), `T-CB-002` (`cb_hedge`), `T-CB-003` (`cb_path`), `T-CB-004` (`cb_fence`), `T-CB-005` (`cb_arbor`), `T-CB-006` (HERO `cb_great_sakura`), `T-CB-007` (`cb_bridge`), `T-CB-008` (`cb_pond`), `T-CB-009` (`cb_pavilion`), `T-CB-010` (`cb_lantern_a`, `cb_lantern_b`, `cb_lantern_c`), `T-CB-011` (`cb_crane_pair`), `T-CB-012` (`cb_rocks`, `cb_grass`), `T-CB-013` (`cb_bench`, `cb_hills`), `T-CB-014` (`cb_frames`), `T-CB-015` (integration + B14 proof + build/tests)

### 3.13 B6.14 Starry Night (`sn_`)
- `[ ]` `T-SN-001` (`sn_arch`), `T-SN-002` (`sn_column`), `T-SN-003` (`sn_floor`), `T-SN-004` (`sn_balustrade`), `T-SN-005` (`sn_sky`, `sn_clouds`), `T-SN-006` (HERO `sn_orrery`), `T-SN-007` (`sn_moon`), `T-SN-008` (`sn_telescope`), `T-SN-009` (`sn_armillary`), `T-SN-010` (`sn_lanterns`), `T-SN-011` (`sn_bench`, `sn_star_chart_table`, `sn_hourglass`), `T-SN-012` (`sn_frames`), `T-SN-013` (integration + B14 proof + build/tests)

### 3.14 B6.15 Cozy Cottage (`cc_`)
- `[ ]` `T-CC-001` (`cc_beams`), `T-CC-002` (`cc_pitched_ceiling`), `T-CC-003` (`cc_wainscot`), `T-CC-004` (`cc_window`), `T-CC-005` (`cc_door`), `T-CC-006` (`cc_floor`), `T-CC-007` (HERO `cc_fireplace`), `T-CC-008` (`cc_cat`), `T-CC-009` (`cc_wingback`, `cc_rocker`), `T-CC-010` (`cc_bookshelf`), `T-CC-011` (`cc_clock`), `T-CC-012` (`cc_owl`, `cc_tea_table`), `T-CC-013` (`cc_herbs`, `cc_jugs`, `cc_braided_rug`, `cc_logbasket`, `cc_oil_lamp`), `T-CC-014` (`cc_frames`), `T-CC-015` (integration + B14 proof + build/tests)

## Stage 4 — B10 Blender Avatars
- `[ ]` `T-AV-001` — Male & female Blender base head/body/hands/shoes + shared 512 atlas & skin/hair/outfit color masks
- `[ ]` `T-AV-002` — Male 5 hair styles + 5 outfits in Blender (sculpted locks, collars/cuffs/buttons/folds)
- `[ ]` `T-AV-003` — Female 5 hair styles + `f-hijab` + 5 outfits in Blender
- `[ ]` `T-AV-004` — Shared engine GLB avatar builder integration, joint-gap check across all 5 emotes + Hold hands, turntable & in-engine parity + selfie proof

## Stage 5 — Final QA, Ordered Deploy & Report
- `[ ]` `T-FINAL-001` — 15-theme grayscale silhouette comparison, phone contact sheet, full local/Playwright/axe/Lighthouse/pytest/Vitest matrix
- `[ ]` `T-FINAL-002` — Ordered production deploy (`realtime-edge` -> `api-edge` -> `web`), rollback record, live Phase 6 voice + 7 + 8 + 9 E2E verification, clean delete of all test museums
- `[ ]` `T-FINAL-003` — Docs & requirements final top-to-bottom audit, push, CI green, 19-point Final Report
