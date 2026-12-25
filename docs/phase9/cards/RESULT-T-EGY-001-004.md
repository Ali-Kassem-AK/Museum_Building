```
RESULT T-EGY-001..004 (Rework #1)
Files:
  - tools/blender/phase9_lib/pipeline.py (allow_weld=False protects LOD0, progressive weld + 256/128 downscale on LOD1, proof_flip_x_180, budget_ok checks lod1_kb)
  - tools/blender/themes/egyptian-temple/{common,wall,column,pylon_door,ceiling_floor,build_all}.py
  - apps/web/public/themes/egyptian-temple/models/{egy_wall,egy_column,egy_pylon_door,egy_ceiling,egy_floor}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{egy_wall,egy_column,egy_pylon_door,egy_ceiling,egy_floor}_{turntable,closeup}.png + _meta.json
Commands and output:
  - blender.exe --background --python tools/blender/themes/egyptian-temple/build_all.py -> exit 0 (41s on RTX 3050 OPTIX GPU)
  - GLB binary verification -> 5/5 gltf=True, meshopt=True, webp=True, budget_ok=True
Numbers (B3 arch: LOD0 <= 3,000 tris / <= 60 KB; LOD1 <= 200 tris / <= 30 KB):
  - egy_wall:       LOD0   768 tris / 56.4 KB | LOD1  74 tris / 21.9 KB | dims 3.00 x 0.50 x 3.76 m | budget_ok=True
  - egy_column:     LOD0   470 tris / 53.8 KB | LOD1 188 tris / 26.8 KB | dims 1.14 x 1.14 x 4.60 m | budget_ok=True
  - egy_pylon_door: LOD0   470 tris / 52.7 KB | LOD1 188 tris / 29.1 KB | dims 3.68 x 0.84 x 3.855 m | budget_ok=True
  - egy_ceiling:    LOD0 1,300 tris / 58.8 KB | LOD1 198 tris / 21.7 KB | dims 3.00 x 3.00 x 0.363 m | budget_ok=True
  - egy_floor:      LOD0   992 tris / 51.6 KB | LOD1 188 tris / 20.1 KB | dims 3.00 x 3.00 x 0.118 m | budget_ok=True
  - Total EGY-A: LOD0 273.3 KB | LOD1 119.6 KB
Images:
  - docs/phase9/assets/egyptian-temple/egy_wall_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_column_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_pylon_door_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_ceiling_{turntable,closeup}.png
  - docs/phase9/assets/egyptian-temple/egy_floor_{turntable,closeup}.png
Deviations: none
Questions: none
Commit: (committed alongside REVIEW-T-EGY-001-004.md)
```
