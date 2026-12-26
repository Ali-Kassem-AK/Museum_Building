```
CARD T-BLENDER-003
Goal: Build tools/blender/phase9_lib/cc0_fetch.py (SMK Open + Poly Haven CC0 search/license verify/cache/credits helper), tools/blender/phase9_lib/statues.py (anatomical limb, head, hand, draped robe/kilt, seated/couchant feline builders), and upgrade pipeline.py bake_pbr_maps_for_object to preserve mixed metallic + dielectric surfaces cleanly using one shared texture set (2 primitives max).
Spec references: B1, B2 (Statues rule), B3, B4, B11, B20
Exact build steps:
  1. Create tools/blender/phase9_lib/cc0_fetch.py with SMK Open & Poly Haven API lookup, strict CC0/PD verification, caching under tools/blender/cc0_cache/ (gitignored), deduplicated docs/CREDITS.md writer, and --probe CLI.
  2. Create tools/blender/phase9_lib/statues.py with build_sculpted_limb, build_human_head, build_human_hand, build_draped_kilt_or_robe, and build_feline_body.
  3. Upgrade pipeline.py bake_pbr_maps_for_object to split dielectric (<0.5 metallic) and metallic (>=0.5) source faces into 2 baked materials sharing the single baked Albedo/Roughness/Normal texture set.
  4. Probe cc0_fetch.py --probe and run Blender 5.3 smoke check on statues.py + mixed-metal bake.
  5. Record RESULT-T-BLENDER-003.md, run pnpm run validate, commit & push, hand back to Neon.
```
