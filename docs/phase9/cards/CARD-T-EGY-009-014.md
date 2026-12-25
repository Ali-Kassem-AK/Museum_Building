```
CARD T-EGY-009..014 (Stage 2 Pilot — Batch EGY-C: Props, Palm & Frames)
Goal: Build, bake, export (LOD0/LOD1 Meshopt WebP GLB), and render studio proof turntables + 0.5 m close-ups for the remaining 10 Egyptian Temple assets.
Spec references: B6.9, B1, B2, B3, B4, B5 (R3, R5, R7, R9)
Assets:
  - T-EGY-009 egy_jars (small, <=2k/40KB, <=300/24KB): 4 lidded limestone jars (0.45 m) on cedar/sandstone tray with 4 stylized sculpted lids (falcon, jackal, baboon, human).
  - T-EGY-010 egy_brazier (furniture, <=6k/90KB, <=1.2k/40KB): 1.35 m bronze tripod brazier with curved lion-paw legs, lotus braces, wide fire bowl, glowing ember mound, layered flame plumes.
  - T-EGY-011 egy_bench (furniture, <=6k/90KB, <=1.2k/40KB): 1.55x0.55x0.48 m cedar bench with gold corner mounts, 4 lion-paw legs, woven linen seat cushion with piping.
  - T-EGY-012 egy_baskets (small), egy_offering_table (furniture), egy_boat_model (small).
  - T-EGY-013 egy_palm (furniture, <=6k/90KB, <=1.2k/40KB): 2.40 m date palm in octagonal painted sandstone planter tub with 14 arching fronds.
  - T-EGY-014 egy_frame_1 (gilded cavetto-top), egy_frame_2 (lapis gold bead), egy_frame_3 (carved sandstone) (arch class, <=3k/60KB, <=200/30KB).
Outputs:
  - tools/blender/themes/egyptian-temple/{props,frames}.py (+ build_all.py updated)
  - apps/web/public/themes/egyptian-temple/models/{egy_jars,egy_brazier,egy_bench,egy_baskets,egy_offering_table,egy_boat_model,egy_palm,egy_frame_1,egy_frame_2,egy_frame_3}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{...}_{turntable,closeup}.png + _meta.json
```
