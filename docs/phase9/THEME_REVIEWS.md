# Phase 9 — Honest Visual Art-Direction Review (All 15 Themes)

Every theme below was built declaratively via `apps/web/src/themes/packs/<id>/theme.json`, captured inside the real React Three Fiber 3D engine (`apps/web/dist/`, 40-photo seeded museum `seed=202640`) at both desktop (`1280x720`) and phone (`390x844`), judged against Section 2 (calm hanging zone, frame-to-wall separation, one hero idea + two supporting details + one accent, squint test), fixed, and re-measured.

Contact sheet (all 15 at phone ratio): `docs/phase9/themes/contact-sheet-phone.png`
Per-theme metrics & pixel distinctness: `docs/phase9/themes/PERF_AND_DIFF.md`

---

## Classic

### 1. `grand-gallery` — Grand Classic Gallery
- **Weakness (v1):** Under R3F ACESFilmic tone mapping, deep sage `#5E6B5C` read almost charcoal-green on phone screens and obscured the cream wainscot break.
- **Fix:** Calibrated interior PBR ambient/key multipliers in `ThemedMuseumScene` and strengthened warm artwork light-pool decals so sage plaster, oak herringbone, coffered ceilings, and ornate brass frames read clearly.
- **What remains:** Ionic pilasters are rendered from crisp low-poly boxes rather than scrolled volute meshes to stay well below 35 draw calls and 11k triangles.

### 2. `greek-roman-marble` — Greek and Roman Marble
- **Weakness (v1):** Initial live switch dropped `InstancedMesh` matrices during material swap (`args={[geometry, material, count]}`), and initial marble floor scale was oversized.
- **Fix:** Switched all instanced layers to `args={[undefined, undefined, count]}` with JSX `geometry`/`material` props, set `border-marble` repeat to `1x1` room-framed borders, and verified Doric columns, Roman arches, terracotta dado, and bronze frames.
- **What remains:** Marble veining is intentionally quiet in the hanging zone so photographs lead in the squint test; terracotta urns and olive trees appear in larger rooms where clearance rules allow.

### 3. `renaissance-palazzo` — Renaissance Palazzo
- **Weakness (v1):** Initial spawn capture clipped into a corner pilaster, and checker-marble floor + painted ceiling appeared slightly dim under default ambient.
- **Fix:** Positioned capture cleanly in the main gallery room, lifted ambient lighting to `0.68`, kept burnished antique gilt default frame `#7E5C21` (`2.33:1` wall contrast) with `#C3A05A` highlights, and verified soft-blue ceiling with gilt ribs and Roman arches.
- **What remains:** Barrel ceiling uses flat plane + 3D gilt cross-ribs rather than curved vault mesh geometry to keep draw calls at 30 and triangles at 11.3k.

### 4. `gothic-cathedral` — Gothic Cathedral
- **Weakness (v1):** Ribbed vault ceiling `#6E6A66` and ashlar walls read slightly dark at ambient `0.50`, muting the vault geometry.
- **Fix:** Lifted ceiling tone to `#7A7671` and ambient to `0.58`, added high clerestory abstract geometric stained-glass panes (strictly non-figurative) with soft blue/ruby floor decal patches and strong warm art pools.
- **What remains:** Pointed arches use 7 segmented bevel blocks rather than curved stone tracery; stained-glass windows appear only in tall rooms (`height >= 4.0 m`).

---

## Modern

### 5. `white-cube` — White Cube
- **Weakness (v1):** Floor scale at `1.5x` hid the subtle poured-concrete seam rhythm, leaving the lower half of the room flat.
- **Fix:** Increased concrete repeat to `3.5x`, sharpened the thin black steel doorway frame (`#1B1B1B`), minimal gallery bench, and `15.52:1` thin black float frame contrast against `#F4F3F0` plaster.
- **What remains:** Deliberately restrained — minimal ornament and 18 phone draw calls make it the cleanest fallback and photography-first room.

### 6. `industrial-loft` — Industrial Loft
- **Weakness (v1):** Dark `#2B2B2B` ceiling merged visually with the `#2B2B2B` steel trusses overhead.
- **Fix:** Lightened the clerestory ceiling deck to `#45484E` so the `#2B2B2B` steel trusses, industrial pendants, smoked wide-plank floor, painted brick / concrete wall alternation, and rust-accented steel I-beams read distinctly.
- **What remains:** Ceiling-mounted pendants are batched without point lights (relying on warm key light + artwork light pools) to maintain zero-shadow phone budgets.

### 7. `art-deco` — Art Deco
- **Weakness (v1):** Wall sconces (`lamp-wall`) initially spawned at `y = 0` on the floor beside doorways, and full-ivory chevron stripes competed visually with the framed art.
- **Fix:** Mounted `lamp-wall` props cleanly at `y = 2.05 m` beside openings, softened the chevron inlay contrast while preserving black/ivory/brass rhythm, and verified stepped Deco openings, fluted columns, emerald velvet bench, and stepped brass frames.
- **What remains:** Deep teal lacquer panels (`#173F3F`) remain intentionally moody; bright sunlight mobile viewing benefits from the `1.2x` mobile ambient boost.

### 8. `scandinavian-cozy` — Scandinavian Cozy
- **Weakness (v1):** Wide-plank light oak floor repeated too coarsely at `1.5x`, and botanical plants read slightly blobby.
- **Fix:** Refined wide-plank repeat to `3.5x`, upgraded `potted-plant` geometry with terracotta rim and multi-tiered foliage, and verified limewash + warm oak feature walls, pale timber ceiling beams, wool rug, and pale oak float frames.
- **What remains:** Floor lamps are placed only in rooms whose corner slots leave `>= 1.0 m` artwork-front clearance.

---

## Cultural

### 9. `egyptian-temple` — Egyptian Temple
- **Weakness (v1):** Corner palm planter silhouette looked overly spherical and needed stronger architectural rhythm along the ceiling line.
- **Fix:** Upgraded botanical canopy silhouette, calibrated warm sunlight shafts (`#FFC873`), kept lotus/papyrus geometric frieze strictly above the hanging zone (zero invented hieroglyphic text), and verified battered pylon openings, papyrus columns with turquoise necking, lapis starry ceiling, and gilded cavetto frames (`3.28:1`).
- **What remains:** Sandstone blocks use procedural canvas masonry rather than beveled 3D stone courses to stay at 15.7k triangles.

### 10. `islamic-geometric-courtyard` — Islamic Geometric Courtyard
- **Weakness (v1):** Hanging courtyard lantern floated in open sky, and doorway lintels above `2.6 m` erroneously repeated the lower tiled dado pattern.
- **Fix:** Moved courtyard lanterns under perimeter gallery eaves, routed door lintels to plain calm limestone plaster (`wallLintels`), and verified eight-point geometric star tiles, turquoise/cobalt dado (strictly geometric, zero figures or text), pointed horseshoe arches, slender twin columns, muqarnas-lite corners, and octagonal fountain collider.
- **What remains:** Fountain water surface is matte-calm colored stone/water without realtime planar reflections to keep GPU memory flat on phones.

### 11. `japanese-zen` — Japanese Zen
- **Weakness (v1):** `secondaryWallColor: "#4A3A2C"` caused every 3rd wall to render solid dark brown instead of calm shoji plaster between dark timber slats.
- **Fix:** Removed `secondaryWallColor` and sourced slat posts from `trimColor: "#4A3A2C"`, making all four walls calm `#E9E4D8` plaster framed by dark wood slats, paired with woven tatami mats, dark timber walkways, lattice-wood ceiling, shoji transoms, bamboo, and scroll-mount frames (`8.56:1`).
- **What remains:** Raked-gravel garden is implied beyond shoji openings via calm neutral sky/screen framing rather than adding exterior terrain draw calls.

### 12. `moroccan-riad` — Moroccan Riad
- **Weakness (v1):** Doorway lintels above the keyhole arch repeated the lower green/saffron zellige dado band.
- **Fix:** Separated lintels onto plain terracotta-rose limewash (`wallLintels`), preserving crisp keyhole-arch shoulders, carved cedar lattice ceiling, slender twin columns, zellige dado + floor, majorelle-blue cushions/planters, fountain, and carved cedar frames (`3.92:1`).
- **What remains:** Intricate carved cedar lattice uses procedural texture + structural beams rather than high-poly perforated woodwork.

---

## Dreamy

### 13. `cherry-blossom-garden` — Cherry Blossom Garden
- **Weakness (v1):** Stepping stones appeared overly white and polka-dotted, sky horizon looked pale grey, and sakura trees were skipped inside artwork-dense rooms due to corner clearance.
- **Fix:** Softened stone pavers to natural muted warm stone on textured sage grass, tuned outdoor sky gradient (`#A5C7E4` -> `#F7E4E4`) into the eye-level horizon band, and placed flowering `#E6A4B4` sakura trees just beyond the perimeter hedge so pink canopies frame every outdoor gallery room alongside drifting petals, freestanding `#F6F1EA` art panels on timber feet, flower arbors, stone lanterns, and wooden benches.
- **What remains:** Low-poly stylized tree canopies trade leaf-level realism for `21` phone draw calls and `19.9k` triangles.

### 14. `starry-night` — Starry Night
- **Weakness (v1):** Canvas-drawn stars near the sky-dome pole stretched into blurry rectangles, and deep indigo walls `#1B2340` looked too close to black.
- **Fix:** Removed polar canvas dots from `gradient-stars` so the sky dome stays an artifact-free twilight gradient while `140` crisp 3D instanced star particles sparkle overhead, lifted ambient to `0.64` (`1.28x` mobile boost), and kept warm golden art pools + silver float frames (`9.08:1`) bright and legible.
- **What remains:** Dark indigo glass floor uses subtle star flecks rather than real-time mirror reflections to stay at `19` phone draw calls.

### 15. `cozy-cottage` — Cozy Cottage
- **Weakness (v1):** Honey wood floor planks looked oversized at `1.5x` repeat, and potted plants needed tighter cottage proportions.
- **Fix:** Increased wide-plank repeat to `3.5x`, refined botanical planter silhouette, and verified butter-cream limewash, muted green wainscot `#6F7F63`, pitched timber beams, cottage knee-braced doorways, rag rug, static-flicker fireplace, dust motes, and distressed wood frames (`6.47:1`).
- **What remains:** Fireplace flicker animates emissive opacity only (no dynamic point light) per Section 4 budget rules.
