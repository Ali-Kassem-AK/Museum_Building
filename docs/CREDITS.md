# Credits & Open-License Attributions (`docs/CREDITS.md`)

All visual assets, procedural geometry, icons, photography plates, and web fonts used in **Our Museum** are original or openly licensed. Zero copyrighted logos, characters, artwork, or lyrics are included.

## UI Chrome Typography — Self-Hosted Subsetted WOFF2 (SIL Open Font License 1.1)
Served statically from `apps/web/public/fonts/` with zero runtime calls to Google Fonts:
- **Fraunces** (English display & wordmark) — Undercase Type / Phaedra Charles & Flavia Zimbardi (OFL-1.1)
- **Inter** (English UI, body & tabular numerals) — Rasmus Andersson (OFL-1.1)
- **Amiri** (Arabic display) — Khaled Hosny (OFL-1.1)
- **IBM Plex Sans Arabic** (Arabic UI & body) — IBM / Bold Monday (OFL-1.1)

## 3D Wall-Text Typography — On-Demand Loader (SIL Open Font License 1.1)
Loaded lazily strictly for 3D gallery wall lettering (`apps/web/src/wallText/fontLoader.ts`):
- **Playfair Display** — Claus Eggers Sørensen (OFL-1.1)
- **Caveat** — Pablo Impallari (OFL-1.1)
- **Nunito** — Vernon Adams, Cyreal, Jacques Le Bailly (OFL-1.1)
- **Plus Jakarta Sans** — Tokotype (OFL-1.1)
- **Cairo** — Mohamed Gaber (OFL-1.1)
- **Amiri** — Khaled Hosny (OFL-1.1)
- **Aref Ruqaa** — Khaled Hosny, Abdullah Aref (OFL-1.1)
- **Marhey** — Mohamed Gaber (OFL-1.1)

## Iconography
- **Lucide Icons** (`lucide-react`, tree-shaken per-icon imports, stroke width `1.5`) — Lucide Contributors (ISC License)

## Pre-Rendered Still Imagery & CC0 Gallery Plates (Tools / Blender 5.3 Cycles)
- **Gallery Hero & Static Fallback Character Studio Portraits:** Original procedural 3D scenes authored in Python (`tools/blender/build_gallery.py`, `tools/blender/build_characters.py`, `tools/blender/render.py`, `tools/blender/export_images.mjs`) and rendered via Blender 5.3 Cycles. *(Note: As of Phase 9, all 16 Look-step theme card previews `apps/web/public/themes/<id>/preview.webp` are captured directly from the live Three.js/R3F engine — refreshed 2026-12-27 after the all-16-map layout and Egyptian statue head overhaul — replacing the earlier 5 Blender theme stills.)*
- **CC0 Framed Plates** (`tools/blender/assets/cc0_plates/`, Public Domain / CC0 1.0 via Wikimedia Commons):
  - `plate_01_coast.jpg` — *Leigh-on-Sea beach sunset* by Joshua Fuller (CC0)
  - `plate_02_mountain.jpg` — *Amazing sunset* by Alexandre Godreau (CC0)
  - `plate_03_sea.jpg` — *Beauty Of Andamans* by Luc Bennet (CC0)
  - `plate_04_floral_grey.jpg` — *Flowers in a vase with water and grey background* (CC0 / Public Domain)
  - `plate_05_floral_vase.jpg` — *Flowers in a Blue Vase* by Adolphe Monticelli, Metropolitan Museum of Art Open Access (CC0)

## 3D Geometry, Procedural Theme Packs, Avatars, Wall-Text Decorations & Audio
- All 16 declarative Phase 9 theme packs (`apps/web/src/themes/packs/*/theme.json`), procedural canvas surface textures (12 wall treatments, 14 floor patterns, 12 ceiling types), 10 frame profiles, 22 instanced architectural props, 4 skies, 6 particle styles, and declarative WebAudio soundscapes are 100% original code (`license: "original"`) authored for Our Museum.
- All stylized gallery-maquette male & female avatar geometries (11 hair styles including `f-hijab`, 10 outfits, 6 presets per base), synchronized body emote animations, 3D instanced rising heart meshes, Hold hands arm-reach IK, 11 Canvas2D wall-text visual styles, and custom Lucide-style reaction/style SVG icons are 100% original code created for Our Museum.

## Phase 9 Part B & Enrichment (Parts 2–3) — Blender 5.3 Original 3D Theme Asset Packs (16 Themes)
All 16 themes are original Blender 5.3.1 procedural/sculpted Python builds (`license: "original"`) packed via `gltfpack` with `EXT_meshopt_compression` and Cycles-baked PBR maps (`tools/blender/phase9_lib/{materials,recipes,statues,statues_high,pipeline}.py`). Earlier `P9-D13` fallback substitutions are cancelled; every hero is its true primary sculpture/landmark (`>= 25,000` tris) and every secondary sculpture is `>= 8,000` tris.
- **Ottoman Turkish Palace (`ottoman-turkish-palace`, `tr_`, 31 GLBs, `license: "original"`):** `tools/blender/themes/ottoman-turkish-palace/`. Octagonal marble şadırvan fountain hero (`tr_fountain`), İznik tile dado (`iznik_tiles.py`), Hittite gate lions, Anatolian sun disc, Anatolian horse, Van cat, whirling ceremonial dress display (no figure), Cappadocia fairy chimneys, Galata model, gulet, Bosphorus window backdrop. Zero calligraphy, tughra, sacred text, flags, or real persons.
- **Egyptian Temple (`egyptian-temple`, `egy_`, 26 GLBs, `license: "original"`):** `tools/blender/themes/egyptian-temple/`. Paired 2.8 m seated guardian king colossi heroes (`egy_colossus_l/r`), couchant sphinx, red granite obelisk, basalt cat, plus Part 2 standing basalt falcon, recumbent jackal on gilded shrine, seated cross-legged limestone scribe, gilded cedar chariot, temple harp, and Senet table. *(2026-12-27: `egy_colossus_l/r`, `egy_sphinx`, and `egy_scribe` heads rebuilt cleanly in `tools/blender/phase9_lib/statues_high.py` & `enrich_part2.py` to remove intersecting helmet/wig caps and restore clean facial geometry.)*
- **Grand Classic Gallery (`grand-gallery`, `gg_`, 27 GLBs, `license: "original"`):** `tools/blender/themes/grand-gallery/`. Standing draped marble woman hero (`gg_figure`, cancels Medici urn), seated scholar with book, two busts, marble hound, bronze equestrian rider, globe on stand, medal display case.
- **Greek and Roman Marble (`greek-roman-marble`, `gr_`, 27 GLBs, `license: "original"`):** `tools/blender/themes/greek-roman-marble/`. Winged Victory hero (`gr_nike`, cancels krater), discus thrower, draped goddess with owl, two philosopher busts, marble horse head, lion, amphora rack, lyre, laurel wreath case.
- **Renaissance Palazzo (`renaissance-palazzo`, `rp_`, 28 GLBs, `license: "original"`):** `tools/blender/themes/renaissance-palazzo/`. Contrapposto marble youth hero (`rp_figure`, cancels candelabrum), draped muse, two lions, winged putto fountain, flying-machine model, proportion drawing stand (no text), astrolabe, patron bust, lute.
- **Gothic Cathedral (`gothic-cathedral`, `go_`, 26 GLBs, `license: "original"`):** `tools/blender/themes/gothic-cathedral/`. 3.2 m stained-glass rose window hero (`go_rose`), griffin pair, corbel gargoyles, knight armor stand, heraldic lion (invented arms), stone masons' tools table, illuminated open folio (abstract ornament; zero religious figures).
- **White Cube (`white-cube`, `wc_`, 25 GLBs, `license: "original"`):** `tools/blender/themes/white-cube/`. Continuous twisting white marble ribbon loop hero (`wc_loop`), abstract Carrara torso, planar modernist standing figure, polished brass head form, balance stack, Calder-inspired standing mobile, intersecting material sphere cluster.
- **Industrial Loft (`industrial-loft`, `il_`, 28 GLBs, `license: "original"`):** `tools/blender/themes/industrial-loft/`. Vertical true-tooth kinetic foundry gears hero (`il_gears`), machine-parts automaton, welded gear horse bust, stationary steam engine, cast-iron hand printing press, 35 mm film camera, blacksmith anvil.
- **Art Deco (`art-deco`, `ad_`, 25 GLBs, `license: "original"`):** `tools/blender/themes/art-deco/`. Bronze & ivory fan dancer hero (`ad_dancer`, cancels fountain-vase), leaping bronze gazelles, seated black-marble panther, sunburst mask, gramophone, streamlined vintage fan, stepped skyscraper model.
- **Scandinavian Cozy (`scandinavian-cozy`, `sc_`, 26 GLBs, `license: "original"`):** `tools/blender/themes/scandinavian-cozy/`. Tall tiled kakelugn stove hero (`sc_stove`), carved Nordic bird, wooden Dala horse, bronze-antlered reindeer, clinker-built Viking longship model, birch tapestry loom, carved pine chest.
- **Islamic Geometric Courtyard (`islamic-geometric-courtyard`, `is_`, 28 GLBs, `license: "original"`):** `tools/blender/themes/islamic-geometric-courtyard/`. Eight-point star marble fountain hero (`is_fountain`), brass celestial globe (zero figures), water clock, astronomical quadrant, rosewater sprinklers, inlaid chest, pierced incense burners, tall glazed jars, mashrabiya model. Pure geometry only — zero people, animals, or sacred text.
- **Japanese Zen (`japanese-zen`, `jp_`, 28 GLBs, `license: "original"`):** `tools/blender/themes/japanese-zen/`. Five-tier granite pagoda & raked gravel garden hero (`jp_garden`), lacquered samurai armor stand, paired komainu guardians, bronze crane pair, leaping koi sculpture, tea set, taiko drum, sheathed sword rack, paper umbrella, porcelain maneki-neko.
- **Moroccan Riad (`moroccan-riad`, `mr_`, 26 GLBs, `license: "original"`):** `tools/blender/themes/moroccan-riad/`. Tiled zellige wall fountain hero (`mr_wall_fountain`), giant brass teapot, pottery pyramid stall, carved cedar chest, spice cones in bowls, water-seller bells, gnawa drum & qraqeb stand, upright carpet loom. Zero statues of living beings.
- **Cherry Blossom Garden (`cherry-blossom-garden`, `cb_`, 25 GLBs, `license: "original"`):** `tools/blender/themes/cherry-blossom-garden/`. Great sakura tree hero (`cb_great_sakura`), bronze/ivory crane pair, carved stone moon-rabbits, Nara sika deer, tsukimi moon-viewing stone, blossom kimono stand, stone lanterns, sculpted koi lotus basin.
- **Starry Night (`starry-night`, `sn_`, 25 GLBs, `license: "original"`):** `tools/blender/themes/starry-night/`. 2.4 m brass celestial orrery hero (`sn_orrery`), brass astronomer with telescope, armillary sphere, Aries ram & Cygnus swan constellation sculptures, iron meteorite on cradle, indigo & gold star globe. Zero painting imitation.
- **Cozy Cottage (`cozy-cottage`, `cc_`, 26 GLBs, `license: "original"`):** `tools/blender/themes/cozy-cottage/`. 2.4 m river-stone cottage hearth hero (`cc_fireplace`), sculpted sleeping ginger cat on braided rug (`cc_cat`, cancels basket fallback), carved woodland owl, fox & hare figures, Saxony spinning wheel, oak butter churn, patchwork quilt stand, wooden rocking horse, hanging cottage herb rack.
- **B10 Stylized Avatars (`apps/web/public/avatars/`, 4 showcase + 5 modular single-primitive vertex-masked GLBs, `license: "original"`):** Authored in Python (`tools/blender/avatars/build_avatars.py`, `export_modular_parts.py`, Blender 5.3.1).



