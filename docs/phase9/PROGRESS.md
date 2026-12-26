# Phase 9 — Execution Progress Log (`docs/phase9/PROGRESS.md`)

Updated after every verified milestone so execution resumes cleanly across context boundaries.

- **Branch:** `phase9/themes-avatars`
- **Current Mode:** **Phase 9 Correction & Enrichment (Gemini Neon Only — Autonomous Run-to-Completion)**
- **Cancelled Decision:** `P9-D13` (fallback urn/krater/candelabrum substitutions) **VOID**; real sculpted statues mandatory in every theme.

## Correction & Enrichment Progress (Part 5.3 Order)
- `[x]` **Part 1 — Vanishing Objects Root-Cause Fix & 360° Test:** Diagnosed 5 real causes (`docs/phase9/VANISHING_FIX.md`); fixed R3F `InstancedMesh` recreation (`ArtworkLayer`, `GeneratedLayoutGeometry`), computed bounds & removed blanket `frustumCulled={false}` across all 11 instanced layers (sole justified exception: `ThemeSkyDome`), added Meshopt bounds recomputation + 11m/9m LOD hysteresis + ref-counted deferred disposal (`glbAssetLoader`, `ThemeGlbLayer`), removed 28m cutoff, cached `RoomEnvironment` PMREM, locked particle counts against adaptive step-down (`skyAndParticles`). Added `scripts/test-walk-stability-360.mjs` & `tests/playwright/walk-stability-360.spec.ts`.
- `[x]` **Part 4 — Measurable Richness Gate & All-Room Placer:** Built `scripts/verify-theme-richness.mjs` (wired in `package.json` & `.github/workflows/ci.yml`); upgraded `anchorPlacement.ts` for 100% room coverage + unobstructed entrance hero vista + flanking cultural statues; upgraded `tools/blender/phase9_lib/{pipeline.py,statues_high.py}` with `gltfpack -cc -kn -km` quantization (`~50%` smaller GLBs preserving full geometry) and grounded voxel-remeshed anatomy/quadrupeds.
- `[x]` **Theme 1/16 — `ottoman-turkish-palace` (Turkish Palace / القصر التركي, `tr_`):** **PASS ALL GATES** — `obj=25/20`, `sculp=9/7`, `hero=25,343/25k` (`tr_fountain`), `stat=8,063/8k`, `mat=25/10`, `dl=1,805.4 KB / 825.6 KB`, `entTris=170,993` (`120k..300k`), `dc=102 < 150`, `rooms=100%`, `minVis=11/4`, `preview=47.6 KB`, `lum=0.631`, 360° stability `3/3` tiers PASS (`minVis=74/74, hidden=0`). Zero calligraphy/tughra/sacred text/flags/real persons.
- `[~]` **Theme 2/16 — `greek-roman-marble` (`gr_`):** Building 13 Part 2 statues & historical objects in Blender 5.3 (real winged Nike hero `>= 26k`, discus thrower, goddess w/ owl, 2 philosopher busts, horsehead, lion, amphora rack, lyre, laurel case, mosaic medallion, marble table, oil lamp stand).
- `[ ]` **Theme 3/16 — `japanese-zen` (`jp_`):** `enrich_part2.py` authored, queued next.
- `[ ]` **Theme 4/16 — `grand-gallery` (`gg_`):** `enrich_part2.py` authored, queued next.
- `[ ]` **Themes 5–16:** `renaissance-palazzo`, `gothic-cathedral`, `islamic-geometric-courtyard`, `moroccan-riad`, `art-deco`, `scandinavian-cozy`, `industrial-loft`, `cozy-cottage`, `cherry-blossom-garden`, `starry-night`, `white-cube`, `egyptian-temple` additions.
- `[ ]` **Part 6 — Final Verification, 16-Theme Contact Sheet & Silhouettes, Ordered Deploy, Live Verification (16/16 + 360°), Merge to `main`, Final Report.**
