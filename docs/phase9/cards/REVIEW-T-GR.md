# REVIEW T-GR — Greek and Roman Marble (`gr_`, B6.2) (`[NEON]`)

**Verdict: `ACCEPT`**

## Visual Inspection (Real Engine + Blender Turntables)
- `greek-roman-marble-desktop.png` / `landscape.png`: Warm veined marble walls, terracotta dado, crisp Doric fluted columns with bronze annulets, monumental winged volute krater hero (`P9-D13`), intact terracotta `gr_krater` (left) and `gr_laurel` pot (right) cleanly separated in front of corner columns with zero clipping or missing rim faces (`anchorPlacement.ts` corner pad fix + non-destructive LOD1 fix).
- `greek-roman-marble-phone-1..4.png`: Smoothly grounded curved marble exedra bench visible through pedimented temple portal, crisp neutral-lit artwork with bronze flat frame, bright sunlit skylight ceiling.
- Rebuilt turntables inspected cleanly: `gr_horsehead` (cheek jowls, brow, eyes, swept crest mane locks, pointed ears), `gr_philosopher` (toga sash, curly hair wreath, bearded bust), `gr_bench` (centered continuous ribbon, zero floating leg).

## Automated Proof Summary (`greek-roman-marble-proof.json`)
- **Seed `202640`, `40` photos:** `preview = 15.7 KB` (`<= 80 KB`), `lum = 0.729` (`>= 0.25`), `glb = 10/10` loaded (`0` failed), `heroPlaced = true`, `heroInFrustum = true`, `violations = []`
- **Desktop (`1280×720`):** `24` draw calls, `15,088` tris
- **Phone (`390×844`, low tier):** `19` draw calls
- **16/16 B6.2 assets** built & verified (`gr_column`, `gr_frieze`, `gr_pediment`, `gr_floor`, `gr_ceiling`, `gr_nike` krater fallback `P9-D13`, `gr_amphora_a`, `gr_krater`, `gr_horsehead`, `gr_philosopher`, `gr_bench`, `gr_tripod`, `gr_laurel`, `gr_frame_1..3`).
