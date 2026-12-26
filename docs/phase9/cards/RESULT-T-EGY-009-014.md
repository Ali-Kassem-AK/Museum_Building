```
RESULT T-EGY-009..014
Files:
  - tools/blender/themes/egyptian-temple/{props,frames,build_all}.py
  - apps/web/public/themes/egyptian-temple/models/{egy_jars,egy_brazier,egy_bench,egy_baskets,egy_offering_table,egy_boat_model,egy_palm,egy_frame_1,egy_frame_2,egy_frame_3}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{...}_{turntable,closeup}.png + _meta.json
Commands and output:
  - blender.exe --background --python tools/blender/themes/egyptian-temple/build_all.py -- --only=egy_jars,egy_brazier,egy_bench,egy_baskets,egy_offering_table,egy_boat_model,egy_palm,egy_frame_1,egy_frame_2,egy_frame_3 -> exit 0 (69s on RTX 3050 OPTIX GPU)
  - GLB binary verification -> 10/10 gltf=True, meshopt=True, webp=True, budget_ok=True
Numbers:
  - egy_jars            small      LOD0 1,090t / 39.6 KB | LOD1 282t / 22.3 KB | budget_ok=True
  - egy_brazier         furniture  LOD0 1,480t / 45.1 KB | LOD1 625t / 25.9 KB | budget_ok=True
  - egy_bench           furniture  LOD0 1,628t / 53.2 KB | LOD1 688t / 26.9 KB | budget_ok=True
  - egy_baskets         small      LOD0   790t / 37.2 KB | LOD1 282t / 22.3 KB | budget_ok=True
  - egy_offering_table  furniture  LOD0   968t / 44.5 KB | LOD1 408t / 22.5 KB | budget_ok=True
  - egy_boat_model      small      LOD0 1,090t / 39.9 KB | LOD1 281t / 22.6 KB | budget_ok=True
  - egy_palm            furniture  LOD0   767t / 65.8 KB | LOD1 324t / 28.7 KB | budget_ok=True
  - egy_frame_1         arch       LOD0   880t / 47.1 KB | LOD1 188t / 20.6 KB | budget_ok=True
  - egy_frame_2         arch       LOD0   704t / 38.9 KB | LOD1 188t / 18.8 KB | budget_ok=True
  - egy_frame_3         arch       LOD0   704t / 53.8 KB | LOD1 188t / 23.1 KB | budget_ok=True
  - Total EGY-C: LOD0 465.1 KB | LOD1 233.7 KB
  - Cumulative ALL 20 Egyptian Temple assets: LOD0 1,826.1 KB (1.78 MB <= 3.5 MB) | LOD1 817.8 KB (0.80 MB <= 1.4 MB)
Deviations: none (egy_palm frond curve polish queued cleanly in T-EGY-015)
Questions: none
Commit: (committed alongside REVIEW-T-EGY-009-014.md)
```
