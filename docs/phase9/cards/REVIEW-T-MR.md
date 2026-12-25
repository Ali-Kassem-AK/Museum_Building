# REVIEW T-MR — Moroccan Riad (`moroccan-riad`, B6.12)

- **Reviewer:** `[NEON]`
- **VERDICT:** `ACCEPT`
- **Cultural rule check (B6.12):** **PASS** — zero statues or human figures anywhere.
- **Assets built:** 18/18 GLBs (`gz=386.5 KB <= 3.5 MB`). Fixed `mr_arch` pier-to-frieze gap (`752t / 30.8 KB | LOD1 22.8 KB | ok=True`). (`mr_zellige_dado` updated to 6x2 tiles for final `budget_ok=True` rebuild alongside Stage 4 avatars; not used in runtime `models[]`.)
- **Real-engine B14 proof (`docs/phase9/themes/moroccan-riad-proof.json`):**
  - `preview`: `29.2 KB` (`800x600 WebP <= 80 KB`)
  - `meanWallLuminance`: `0.438 >= 0.25` (B7 PASS)
  - `glb`: `9/9` loaded, `0` failed; `heroInFrustum=true`, `violations=[]`
  - `desktop`: `20 dc`, `14,176 tris`
  - `phone (low)`: `18 dc`
- **Visual inspection:**
  - `desktop.png`, `phone-1.png`, `phone-4.png`, `landscape.png`: Warm terracotta-rose limewash walls, emerald/saffron/majorelle geometric zellige dado & floor, carved cedar beamed ceiling, zellige wall fountain hero (`mr_wall_fountain`) with scalloped marble basin & flowing brass spout, potted orange tree (`mr_orange_tree`), brass star hanging lantern (`mr_lantern_star`), flush keyhole archway (`mr_arch`) framing stitched leather pouf & neutral-lit artwork.
