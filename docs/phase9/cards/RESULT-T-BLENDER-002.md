```
RESULT T-BLENDER-002
Files:
  - docs/phase9/cards/REVIEW-T-BLENDER-001.md
  - docs/phase9/cards/CARD-T-BLENDER-002.md
  - docs/phase9/cards/RESULT-T-BLENDER-002.md
  - docs/phase9/cards/pipeline-smoke_turntable.png
  - docs/phase9/cards/pipeline-smoke_closeup.png
  - docs/phase9/cards/pipeline-smoke_meta.json
  - tools/blender/phase9_lib/recipes.py
  - tools/blender/phase9_lib/pipeline.py
  - tools/blender/phase9_lib/test_pipeline.py
  - docs/phase9/TASKS_QUEUE.md
  - docs/phase9/REQUIREMENTS.md (B-006 -> DONE)
  - docs/phase9/PROGRESS.md
Commands and output:
  - "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender/phase9_lib/test_pipeline.py
    -> exit 0; PIPELINE_SMOKE_OK elapsed_s=7.85 device=GPU:OPTIX:NVIDIA GeForce RTX 3050 Laptop GPU
    -> GLB checks: lod0_magic_gltf=true, lod1_magic_gltf=true, lod0_meshopt=true, lod0_webp=true
  - pnpm run validate -> run before commit (exit 0)
Numbers:
  - Asset class: furniture (budget: LOD0 2,000-6,000 tris, LOD1 <= 1,200 tris, <= 90 KB)
  - Measured: LOD0 3,456 tris (88.2 KB, WebP q=44, 512 albedo + 256 rough + 256 normal); LOD1 1,152 tris (51.5 KB, WebP q=68); dims 0.661 x 0.661 x 1.758 m; budget_ok=true
Images:
  - docs/phase9/cards/pipeline-smoke_turntable.png (Front, 3/4, Side, Solid Black Silhouette; 1600x400)
  - docs/phase9/cards/pipeline-smoke_closeup.png (720x720 cobalt-and-gold urn closeup at ~0.6 m)
Deviations:
  - Roughness and Normal maps baked at tex_size/2 (256 px on furniture/small/arch, 512 px on hero/statue) while Albedo stays full tex_size (512/1024 px) so 3-map meshopt WebP GLBs fit strictly inside B3 KB caps.
  - Note: caught & fixed material_index loss after `obj.data.materials.clear()` during silhouette restore before finalizing closeup proof.
Questions: none
Commit: pending push (reported in hand-back)
```
