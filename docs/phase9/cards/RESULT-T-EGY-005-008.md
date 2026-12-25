```
RESULT T-EGY-005..008 (Rework #1)
Files:
  - tools/blender/phase9_lib/pipeline.py (256/128 LOD1 fallback + gentle LOD1 step-down, WebP quality ladder 80..16)
  - tools/blender/themes/egyptian-temple/{colossus,sphinx,cat,obelisk,build_all}.py
  - apps/web/public/themes/egyptian-temple/models/{egy_colossus_l,egy_colossus_r,egy_sphinx,egy_cat,egy_obelisk}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{egy_colossus_l,egy_colossus_r,egy_sphinx,egy_cat,egy_obelisk}_{turntable,closeup}.png + _meta.json
Commands and output:
  - blender.exe --background --python tools/blender/themes/egyptian-temple/build_all.py -- --only=egy_colossus_l,egy_colossus_r,egy_sphinx,egy_cat,egy_obelisk -> exit 0
  - GLB binary verification -> 5/5 gltf=True, meshopt=True, webp=True, budget_ok=True
Numbers:
  - egy_colossus_l (HERO):   LOD0 8,778t / 289.4 KB | LOD1 3,713t / 127.9 KB | dims 1.312 x 1.591 x 2.800 m | budget_ok=True
  - egy_colossus_r (HERO):   LOD0 8,778t / 290.2 KB | LOD1 3,713t / 127.7 KB | dims 1.312 x 1.591 x 2.800 m | budget_ok=True
  - egy_sphinx (statue):     LOD0 6,328t / 199.9 KB | LOD1 1,558t /  66.4 KB | dims 0.865 x 1.800 x 1.069 m | budget_ok=True
  - egy_cat (statue):        LOD0 8,192t / 150.8 KB | LOD1 3,463t /  71.5 KB | dims 0.406 x 0.513 x 0.850 m | budget_ok=True
  - egy_obelisk (statue):    LOD0 2,756t / 157.4 KB | LOD1 1,164t /  71.0 KB | dims 0.760 x 0.760 x 2.976 m | budget_ok=True
  - Total EGY-B: LOD0 1,087.7 KB | LOD1 464.5 KB
  - Cumulative EGY-A + EGY-B: LOD0 1,361.0 KB | LOD1 584.1 KB
Images:
  - docs/phase9/assets/egyptian-temple/egy_colossus_l_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_colossus_r_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_sphinx_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_cat_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_obelisk_{turntable,closeup}.png
Deviations: egy_cat LOD0 is 150.8 KB (passes B3 statue 220 KB cap; above A4 illustrative 120 KB example). Accepted by [NEON] under normative B3 cap.
Questions: none
Commit: (committed alongside REVIEW-T-EGY-005-008.md)
```
