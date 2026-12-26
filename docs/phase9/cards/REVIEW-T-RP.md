# REVIEW T-RP — Renaissance Palazzo (`rp_`, B6.3) (`[NEON]`)

**Verdict: `ACCEPT`**

## Visual Inspection (Real Engine + Blender Turntables)
- `renaissance-palazzo-desktop.png` / `landscape.png`: Warm ochre-rose limewash walls, crisp diagonal checker marble floor, soft sky-blue ceiling with gilt ribs, rose marble Corinthian columns with gilt acanthus capitals, emerald velvet Dante X-frame chair (left), regal tiered bronze palazzo candelabrum hero (center, `P9-D13`), matching bronze candelabrum (right) cleanly separated with zero clipping.
- `renaissance-palazzo-phone-1..4.png`: Smooth swept semicircular shell-headed archway with 13 radiating gilt flutes framing the brass armillary sphere (`rp_globe`) and neutral-lit artworks cleanly with carved gilt corner-boss frame.
- Rebuilt turntables inspected cleanly: `rp_niche`, `rp_figure`, `rp_lion_l/r`, `rp_cassone`, `rp_chair` (zero floating parts, solid armrests/runners), `rp_candelabrum`, `rp_globe` (brass collar + axis rod), `rp_majolica`.

## Automated Proof Summary (`renaissance-palazzo-proof.json`)
- **Seed `202640`, `40` photos:** `preview = 28.1 KB` (`<= 80 KB`), `lum = 0.517` (`>= 0.25`), `glb = 11/11` loaded (`0` failed), `heroPlaced = true`, `heroInFrustum = true`, `violations = []`
- **Desktop (`1280×720`):** `28` draw calls, `28,650` tris
- **Phone (`390×844`, low tier):** `20` draw calls
- **17/17 B6.3 assets** built & verified (`rp_column`, `rp_vault`, `rp_niche`, `rp_floor`, `rp_balustrade`, `rp_figure` candelabrum fallback `P9-D13`, `rp_lion_l`, `rp_lion_r`, `rp_cassone`, `rp_chair`, `rp_candelabrum`, `rp_globe`, `rp_majolica`, `rp_rug`, `rp_frame_1..3`).
