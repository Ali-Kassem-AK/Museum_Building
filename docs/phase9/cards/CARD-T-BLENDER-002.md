```
CARD T-BLENDER-002
Goal: Build the B5 Parametric Recipe Library (tools/blender/phase9_lib/recipes.py — R1..R12) and the B2/B3 Automated Baking, LOD, Meshopt WebP GLB Export & Studio Proof Pipeline (tools/blender/phase9_lib/pipeline.py), verified end-to-end by tools/blender/phase9_lib/test_pipeline.py.
Spec references: B1, B2, B3, B5, B11, P9-D09
Inputs: tools/blender/phase9_lib/materials.py (30 B4 materials), Blender 5.3.1 headless CLI (RTX 3050 OPTIX/CUDA + native EXT_meshopt_compression WebP GLB).
Exact build steps:
  1. Write tools/blender/phase9_lib/recipes.py with bevel/revolve/sweep/join/smooth helpers and R1..R12 builders.
  2. Write tools/blender/phase9_lib/pipeline.py with exact B3 BUDGET_CLASSES, configure_cycles_gpu(), Cycles Diffuse/AO/Roughness/Normal baking, LOD0/LOD1 decimation, WebP + EXT_meshopt_compression GLB export with auto quality stepping, native bpy.data.images 4-view turntable+silhouette strip (1600x400), 0.5 m closeup (720x720), and JSON metadata.
  3. Write and run tools/blender/phase9_lib/test_pipeline.py (cobalt-and-gold R3 vessel on white-marble R4 fluted plinth, furniture class).
  4. Verify GLB magic/meshopt/webp/budgets, inspect turntable & closeup PNGs, write RESULT-T-BLENDER-002.md, run pnpm run validate, commit & push, hand back to Neon.
Outputs: tools/blender/phase9_lib/{recipes.py,pipeline.py,test_pipeline.py}, docs/phase9/cards/pipeline-smoke-{turntable,closeup}.png, docs/phase9/cards/{CARD,RESULT}-T-BLENDER-002.md
Limits: Furniture smoke GLB <= 6k LOD0 tris, <= 1.2k LOD1 tris, <= 90 KB; bake + render + export fast enough for batch asset creation.
```
