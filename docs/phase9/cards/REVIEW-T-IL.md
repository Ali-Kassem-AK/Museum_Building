# REVIEW T-IL — Industrial Loft (`industrial-loft`, B6.6)

- **Reviewer:** `[NEON]`
- **VERDICT:** `ACCEPT`
- **Assets built:** 18/18 GLBs (`budget_ok=True`, `gz=618.2 KB <= 3.5 MB`). Removed duplicate procedural `prop_pendant` from `theme.json`; lifted `il_pendant.yOffset` to `-0.44`.
- **Real-engine B14 proof (`docs/phase9/themes/industrial-loft-proof.json`):**
  - `preview`: `19.7 KB` (`800x600 WebP <= 80 KB`)
  - `meanWallLuminance`: `0.621 >= 0.25` (B7 PASS)
  - `glb`: `10/10` loaded, `0` failed; `heroInFrustum=true`, `violations=[]`
  - `desktop`: `23 dc`, `15,852 tris`
  - `phone (low)`: `20 dc`
- **Visual inspection:**
  - `desktop.png`: Painted off-white brick walls, smoked wide-plank floor, steel I-beam columns with rivets, steel ceiling trusses, kinetic true-tooth gear sculpture hero (`il_gears`) on plinth, wooden crates (`il_crates`), monstera in riveted drum (`il_monstera`).
  - `phone-2.png`: Clean brass and iron gear teeth & axles close-up.
  - `phone-4.png`: Enamel dome pendant (`il_pendant`) cleanly framing steel doorway opening into adjacent gallery with brick wall & neutral-lit artwork. Note: a vertical steel truss/sightline alignment remains behind the lintel center in `phone-4` only (zero duplicate `prop_pendant` exists in source; GLB bounds verified `0..0.74 m`).
