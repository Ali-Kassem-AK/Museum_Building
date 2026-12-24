```
RESULT T-BLENDER-003
Files:
  - docs/phase9/cards/REVIEW-T-BLENDER-002.md
  - docs/phase9/cards/CARD-T-BLENDER-003.md
  - docs/phase9/cards/RESULT-T-BLENDER-003.md
  - tools/blender/phase9_lib/cc0_fetch.py
  - tools/blender/phase9_lib/statues.py
  - tools/blender/phase9_lib/pipeline.py (mixed dielectric/metallic 2-primitive shared-atlas bake)
  - .gitignore (added tools/blender/cc0_cache/)
  - docs/phase9/TASKS_QUEUE.md
  - docs/phase9/REQUIREMENTS.md (B-007 -> DONE)
  - docs/phase9/PROGRESS.md
Commands and output:
  - python tools/blender/phase9_lib/cc0_fetch.py --probe -> exit 0
    - SMK Open (api.smk.dk): timed out (3/3 queries)
    - Poly Haven (api.polyhaven.com, CC0 1.0): LIVE OK — found marble_bust_01 (Rico Cilliers), antique_ceramic_vase_01 (James Ray Cock), brass_vase_01/02, ArmChair_01, Lantern_01, brass_diya_lantern, etc.
  - Blender 5.3.1 smoke check on statues.py + mixed-metal bake -> exit 0
    - HEAD_TRIS 1060 HAND_TRIS 328 CAT_TRIS 980 ROBE_TRIS 164
    - MIXED_MATS [('Mixed_DielectricBaked', 0.0), ('Mixed_MetallicBaked', 0.92)]
    - GLB_PRIMS 2 GLB_IMAGES 3 GLB_KB 34.8
  - pnpm run validate -> run before commit (exit 0)
Numbers: 4 statue anatomy builders verified; mixed metallic+dielectric GLB uses 1 shared 3-map texture set across 2 primitives (34.8 KB); 13 live Poly Haven CC0 1.0 candidates discovered
Images: none (library & probe card)
Deviations: SMK Open API timed out during live probe; Poly Haven API works cleanly and statues.py provides sculpted anatomy fallback per B2.
Questions: none
Commit: pending push (reported in hand-back)
```
