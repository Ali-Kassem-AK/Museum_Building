```
CARD T-BLENDER-001
Goal: Build the shared, deterministic Blender 5.3 B4 Material Library (tools/blender/phase9_lib/materials.py) implementing all 30 named PBR materials (M_MARBLE_WHITE through M_FOLIAGE) with exact B4 hex colors, roughness, metalness, procedural veins/strata/grain/patina/cavity-darkening/edge-wear/fresnel-sheen/normal variation, plus a Cycles-rendered 30-swatch verification sheet (docs/phase9/cards/material-library-swatches.png).
Spec references: B1, B2.7, B4, P9-D09
Inputs: Blender 5.3.1 headless CLI (RTX 3050 OPTIX/CUDA + CPU fallback), Pillow for label compositing.
Exact build steps:
  1. Write tools/blender/phase9_lib/__init__.py and materials.py with sRGB->linear hex helper, MATERIAL_SPECS (all 30 B4 materials), get_material(), and list_material_names().
  2. Use Blender 5.3-safe ShaderNodeMix (data_type='RGBA') and Principled BSDF sockets (Base Color, Roughness, Metallic, Alpha, Normal, Emission Color, Emission Strength).
  3. Apply B2.7 +/-6% subtle color variation, AO cavity darkening (70% multiply mix), +8% edge wear on stone/wood, roughness micro-variation, patina/fresnel/weave/strata/grain per B4 table.
  4. Write tools/blender/phase9_lib/render_material_swatches.py rendering a 6x5 grid of beveled grooved shader-balls on plinth rings with warm-key/cool-fill Cycles studio rig (AgX, 32 samples, denoised) and labeled via Pillow -> docs/phase9/cards/material-library-swatches.png (1800x1500).
  5. Run headless Blender, verify exit 0 & output PNG, write RESULT-T-BLENDER-001.md, run pnpm run validate, commit & push, hand back to Neon.
Outputs: tools/blender/phase9_lib/{__init__.py,materials.py,render_material_swatches.py}, docs/phase9/cards/material-library-swatches.png, docs/phase9/cards/{CARD,RESULT}-T-BLENDER-001.md
Limits: All 30 B4 materials exact names & values; clean Blender 5.3.1 execution; pnpm run validate passes.
```
