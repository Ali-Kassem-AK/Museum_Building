# REVIEW T-AD — Art Deco (`art-deco`, B6.7)

- **Reviewer:** `[NEON]`
- **VERDICT:** `ACCEPT`
- **Assets built:** 16/16 GLBs (`budget_ok=True`, `gz=408.8 KB <= 3.5 MB`). Rebuilt `ad_gazelles` (`ad_gazelles_turntable.png` verified: sleek leaping bronze gazelles, tucked front leg seated cleanly into shoulder/chest, golden horns, stepped black marble & brass plinth).
- **Fixes applied:**
  - `apps/web/src/themes/kit/textures.ts`: Replaced thin-line `chevron-inlay` floor with bold solid black (`#1B1B1D`) and ivory (`#E8DFC8`) alternating chevron bands with satin brass tile border (zero moiré on phones).
  - `apps/web/src/themes/packs/art-deco/theme.json`: Lifted lacquer wall from `#173F3F` to luminous jewel emerald-teal `#316F6A` (ceiling `#1F4B47`, ambient `1.12`, key `1.28`, hemi `0.78`); `frame-wall=2.4:1 >= 1.6:1`.
- **Real-engine B14 proof (`docs/phase9/themes/art-deco-proof.json`):**
  - `preview`: `22.1 KB` (`800x600 WebP <= 80 KB`)
  - `meanWallLuminance`: `0.29 >= 0.25` (B7 PASS)
  - `glb`: `8/8` loaded, `0` failed; `heroInFrustum=true`, `violations=[]`
  - `desktop`: `26 dc`, `11,920 tris`
  - `phone (low)`: `18 dc`, `11,360 tris`
- **Visual inspection:**
  - `art-deco-desktop.png`: Striking jewel emerald-teal lacquer walls with brass pinstripes, fluted teal-and-brass columns, stepped ziggurat ceiling, stepped fountain-vase hero (`ad_dancer`), flanking emerald/brass urn pairs, bold solid black/ivory chevron floor.
  - `art-deco-phone-4.png`: Tiered alabaster-and-brass chandelier framing stepped doorway with brass sunburst transom, clean solid chevron floor extending cleanly into adjacent gallery without aliasing.
