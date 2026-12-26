```
CARD T-EGY-001..004 (Stage 2 Pilot — Batch EGY-A: Architecture)
Goal: Build, bake, export (LOD0/LOD1 Meshopt WebP GLB), and render studio proof turntables + 0.5 m close-ups for the 5 Egyptian Temple architectural modules.
Spec references: B6.9, B1, B2, B3, B4, B5
Inputs:
  - Material library: M_SANDSTONE, M_GRANITE_RED, M_GOLD, M_GLAZE_COBALT, M_GLAZE_TURQ
  - Theme pigments: EGY_OCHRE (#A84A32, rough 0.85), EGY_LAPIS (#1F3A5F, rough 0.88), EGY_SAND (#D7B882, rough 0.94), EGY_DARK_MORTAR (#5C462E, rough 0.95)
Assets:
  - T-EGY-001 egy_wall: 3.0x0.28x3.8 m ashlar blocks 90x45 cm, chipped bevelled edges, calm hanging zone 0.9-2.4 m, painted R12 lotus/papyrus/sun-disc frieze at 2.7-3.3 m, base plinth + cavetto cap.
  - T-EGY-002 egy_column: 4.6 m tall 8-stem papyrus bundle, stepped circular base + 8 painted base leaves, 5 red/blue/turq/gold binding rings, open layered petal bell capital, square abacus.
  - T-EGY-003 egy_pylon_door: 3.4x0.55x3.8 m battered pylon jambs, clear 2.2x2.8 m open doorway, torus roll moulding with lashing bands, cavetto cornice with painted vertical reeds, 2.0 m winged sun disc relief with 3 tiers of sculpted feathers.
  - T-EGY-004 egy_ceiling: 3.0x3.0x0.35 m deep lapis ceiling coffers, painted sandstone cross-beams, raised 3D five-point gold stars grid.
  - T-EGY-004 egy_floor: 3.0x3.0x0.12 m irregular sandstone slabs, recessed mortar, edge sand drift wedges, central red granite processional runner with lapis/gold inlay strips.
Outputs:
  - tools/blender/themes/egyptian-temple/{common,wall,column,pylon_door,ceiling_floor,build_all}.py
  - apps/web/public/themes/egyptian-temple/models/{egy_wall,egy_column,egy_pylon_door,egy_ceiling,egy_floor}_lod{0,1}.glb
  - docs/phase9/assets/egyptian-temple/{egy_wall,egy_column,egy_pylon_door,egy_ceiling,egy_floor}_{turntable,closeup}.png + _meta.json
Limits (B3 arch class):
  - LOD0 <= 3,000 tris, LOD1 <= 200 tris, LOD0 <= 60 KB, LOD1 <= 30 KB
  - GLB magic glTF, EXT_meshopt_compression, image/webp
  - Zero invented hieroglyphs or text
Acceptance checks:
  - Every asset budget_ok === true
  - Turntable (front, 3/4, side, black silhouette) and 0.5 m closeup inspected by [NEON]
  - Clean silhouette, zero floating/intersecting parts, crisp painted motifs
```
