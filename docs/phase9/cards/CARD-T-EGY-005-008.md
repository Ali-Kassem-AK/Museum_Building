```
CARD T-EGY-005..008 (Stage 2 Pilot — Batch EGY-B: Hero Colossi, Sphinx, Cat, Obelisk)
Goal: Build, bake, export (LOD0/LOD1 Meshopt WebP GLB), and render studio proof turntables + 0.5 m close-ups for the 5 Egyptian Temple hero/statue assets.
Spec references: B6.9, B1, B2 (statues rule: CC0 checked first — SMK Open timed out, Poly Haven returned 0 Egyptian/Sphinx scans), B3, B4
Inputs:
  - Material library: M_SANDSTONE, M_BASALT, M_GRANITE_RED, M_GOLD, M_GLAZE_COBALT, M_GLAZE_TURQ
  - Theme pigments: EGY_OCHRE, EGY_LAPIS, EGY_SANDSTONE_DARK
  - Anatomy helpers: tools/blender/phase9_lib/statues.py
Assets:
  - T-EGY-005 egy_colossus_l & egy_colossus_r (HERO): 2.8 m seated guardian kings, striped nemes headdress + front lappets + chin beard, broad turquoise/gold/lapis usekh collar, pleated royal kilt, sculpted hands flat on knees (outer hand holding lotus scepter, mirrored L/R), block throne with recessed lotus-papyrus geometric side relief. Aim LOD0 <= 320 KB, LOD1 <= 115 KB.
  - T-EGY-006 egy_sphinx (statue): 1.8 m couchant lion body, muscular shoulders/haunches, paws with sculpted toes, regal human head, striped nemes headdress + collar, stepped sandstone plinth. LOD0 <= 18k tris / 220 KB, LOD1 <= 4k / 72 KB.
  - T-EGY-007 egy_cat (statue): 0.85 m seated basalt cat, gold-rimmed turquoise eyes, gold beaded collar + solar pendant, gold earring on right ear, stepped plinth. LOD0 <= 9k tris / 120 KB, LOD1 <= 3k / 65 KB.
  - T-EGY-008 egy_obelisk (statue): 3.0 m red granite tapering monolith, gold pyramidion + collar, lotus/sun-disc relief panels on 4 lower faces, stepped base. LOD0 <= 18k tris / 150 KB, LOD1 <= 4k / 65 KB.
Outputs:
  - tools/blender/themes/egyptian-temple/{colossus,sphinx,cat,obelisk}.py (+ build_all.py updated)
  - apps/web/public/themes/egyptian-temple/models/{egy_colossus_l,egy_colossus_r,egy_sphinx,egy_cat,egy_obelisk}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{...}_{turntable,closeup}.png + _meta.json
```
