# REVIEW T-SN — Starry Night (`starry-night`, B6.14)

- **Reviewer:** `[NEON]`
- **VERDICT:** `ACCEPT`
- **Assets built:** 16/16 GLBs (`budget_ok=True`, `gz=394.7 KB <= 3.5 MB`). Proactively tuned wall `#566AA8` & lighting (`ambient 1.38`, `key 1.42`, `hemi 0.96`; `frame-wall=3.07:1 >= 1.6:1`) to keep readable celestial mood above B7 floor. Zero imitation of any painting.
- **Real-engine B14 proof (`docs/phase9/themes/starry-night-proof.json`):**
  - `preview`: `12.8 KB` (`800x600 WebP <= 80 KB`)
  - `meanWallLuminance`: `0.323 >= 0.25` (B7 PASS)
  - `glb`: `9/9` loaded, `0` failed; `heroInFrustum=true`, `violations=[]`
  - `desktop`: `23 dc`, `12,008 tris`
  - `phone (low)`: `15 dc`
- **Visual inspection:**
  - `desktop.png`, `phone-1.png`, `phone-4.png`, `landscape.png`: Open-sky starry canopy overhead, luminous indigo walls, starry tiled floor, brass celestial orrery hero (`sn_orrery`) with orbiting planets, slender star-capital indigo columns, brass telescope (`sn_telescope`), luminous hourglass (`sn_hourglass`), floating glowing lanterns (`sn_lanterns`) framing silver-trimmed indigo Roman archway and neutral-lit artworks.
