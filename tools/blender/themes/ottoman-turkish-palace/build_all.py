"""
Master Blender 5.3 build script for Theme 16 — Ottoman Turkish Palace (`ottoman-turkish-palace`, prefix `tr_`).

Builds ALL 30 Part 3 assets:
  - 8 architecture modules (tr_arch, tr_column, tr_tile_dado, tr_dome, tr_floor, tr_wood_ceiling, tr_window, tr_door)
  - 1 Hero >= 25,000 tris LOD0 (tr_fountain)
  - 8 Sculptures / Major Historical Objects >= 8,000 tris LOD0 each
  - 11 Furniture & Cultural Objects
  - 3 Frames

Usage:
  blender --background --python-exit-code 1 --python tools/blender/themes/ottoman-turkish-palace/build_all.py
  Optional env: OM_ONLY=tr_fountain,tr_hittite_lions  OM_SKIP_PROOF=1
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
sys.path.insert(0, str(THIS_DIR))

from phase9_lib.pipeline import count_tris, export_asset_pipeline  # noqa: E402
from arch_and_hero import (  # noqa: E402
    build_tr_arch,
    build_tr_column,
    build_tr_dome,
    build_tr_door,
    build_tr_floor,
    build_tr_fountain_hero,
    build_tr_tile_dado,
    build_tr_window,
    build_tr_wood_ceiling,
)
from statues_and_props import (  # noqa: E402
    build_tr_cat_van,
    build_tr_coffee,
    build_tr_fairy_chimneys,
    build_tr_frame_1,
    build_tr_frame_2,
    build_tr_frame_3,
    build_tr_galata_model,
    build_tr_gulet,
    build_tr_hittite_lions,
    build_tr_horse,
    build_tr_kilims,
    build_tr_laledan,
    build_tr_mangal,
    build_tr_mosaic_lamps,
    build_tr_saz,
    build_tr_sedef_table,
    build_tr_sedir,
    build_tr_sun_disc,
    build_tr_tea,
    build_tr_tile_plates,
    build_tr_tulip_planters,
    build_tr_whirling_dress_stand,
)

THEME_ID = "ottoman-turkish-palace"
GLB_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID

# (asset_id, builder_fn, asset_class, min_tris_floor, proof_flip_x_180, notes)
ASSET_SPECS = [
    ("tr_fountain", build_tr_fountain_hero, "hero", 26000, False, ["Part 3.3 octagonal marble sadirvan canopy fountain, tulip panels, 8 brass spouts, rippled water"]),
    ("tr_hittite_lions", build_tr_hittite_lions, "statue", 9000, False, ["Part 3.4 pair of blocky Anatolian Hittite gate lions with incised curly manes"]),
    ("tr_sun_disc", build_tr_sun_disc, "statue", 9000, False, ["Part 3.4 Hittite-inspired bronze solar disc standard with stag & rays on plinth"]),
    ("tr_horse", build_tr_horse, "statue", 9200, False, ["Part 3.4 Anatolian horse statue with draped crimson woven saddle cloth"]),
    ("tr_cat_van", build_tr_cat_van, "statue", 9000, False, ["Part 3.4 white Turkish Van cat with amber & blue heterochromia eyes on velvet cushion"]),
    ("tr_whirling_dress_stand", build_tr_whirling_dress_stand, "statue", 9200, False, ["Part 3.4 white flowing ceremonial skirt & tall felt hat on walnut stand, no figure"]),
    ("tr_fairy_chimneys", build_tr_fairy_chimneys, "statue", 9200, False, ["Part 3.4 Cappadocia tuff fairy chimney diorama with tiny floating hot-air balloons"]),
    ("tr_galata_model", build_tr_galata_model, "statue", 8800, False, ["Part 3.4 Galata-inspired stone tower scale model with balcony & conical roof"]),
    ("tr_gulet", build_tr_gulet, "statue", 8800, False, ["Part 3.4 traditional wooden Turkish sailing gulet model with billowing sails"]),
    ("tr_arch", build_tr_arch, "arch", 1600, False, ["Part 3.2 pointed Ottoman arch with alternating ivory/red voussoirs & rosettes"]),
    ("tr_column", build_tr_column, "arch", 1500, False, ["Part 3.2 slender marble column, bronze foot/head collar rings, lozenge baklava capital"]),
    ("tr_tile_dado", build_tr_tile_dado, "furniture", 2200, False, ["Part 3.2 1.4 m Iznik ceramic tile dado with tulips, carnations, saz leaves, cintemani"]),
    ("tr_dome", build_tr_dome, "furniture", 2400, True, ["Part 3.2 shallow Ottoman dome with gilt ribs & 8 drum windows"]),
    ("tr_floor", build_tr_floor, "arch", 600, False, ["Part 3.2 ivory marble slabs with red-and-ivory octagon inlay"]),
    ("tr_wood_ceiling", build_tr_wood_ceiling, "arch", 800, True, ["Part 3.2 coffered painted walnut wood ceiling with gilt bosses"]),
    ("tr_window", build_tr_window, "furniture", 2400, False, ["Part 3.2 walnut lattice window with layered Bosphorus skyline backdrop & gulls"]),
    ("tr_door", build_tr_door, "furniture", 2200, False, ["Part 3.2 kundekari walnut double door with mother-of-pearl star inlay"]),
    ("tr_sedir", build_tr_sedir, "furniture", 2400, False, ["Part 3.4 low window divan with 10 patterned cushions & bolsters"]),
    ("tr_sedef_table", build_tr_sedef_table, "furniture", 2200, False, ["Part 3.4 octagonal mother-of-pearl inlaid walnut table"]),
    ("tr_tea", build_tr_tea, "small", 900, False, ["Part 3.4 double-stacked caydanlik teapot, tulip glasses & sugar bowl"]),
    ("tr_coffee", build_tr_coffee, "small", 900, False, ["Part 3.4 copper cezve, fincan cups & lidded Turkish delight box"]),
    ("tr_mangal", build_tr_mangal, "furniture", 2200, False, ["Part 3.4 tall chased brass brazier with domed pierced lid"]),
    ("tr_mosaic_lamps", build_tr_mosaic_lamps, "furniture", 2400, False, ["Part 3.4 cluster of 9 colored Turkish mosaic glass lamps on chains"]),
    ("tr_laledan", build_tr_laledan, "small", 900, False, ["Part 3.4 tall narrow-necked Iznik tulip vases with single tulips"]),
    ("tr_saz", build_tr_saz, "furniture", 2200, False, ["Part 3.4 long-necked lute (saz) on walnut display stand"]),
    ("tr_kilims", build_tr_kilims, "furniture", 2000, False, ["Part 3.4 three patterned tasselled Anatolian kilims"]),
    ("tr_tile_plates", build_tr_tile_plates, "furniture", 2200, False, ["Part 3.4 display of 6 large Iznik plates on walnut easel rack"]),
    ("tr_tulip_planters", build_tr_tulip_planters, "furniture", 2200, False, ["Part 3.4 glazed Iznik tulip planters with sculpted tulips"]),
    ("tr_frame_1", build_tr_frame_1, "arch", 600, False, ["Part 3.5 gilt frame with tulip corner bosses"]),
    ("tr_frame_2", build_tr_frame_2, "arch", 600, False, ["Part 3.5 Iznik tile border frame"]),
    ("tr_frame_3", build_tr_frame_3, "arch", 600, False, ["Part 3.5 walnut frame with mother-of-pearl dot inlay"]),
]


def _ensure_smooth_curved_detail(obj: bpy.types.Object, min_tris: int, asset_class: str) -> None:
    """Applies Catmull-Clark smoothing to curved organic/architectural sculptures if below organic detail floor."""
    cur = count_tris(obj)
    if cur >= min_tris or asset_class not in ("hero", "statue"):
        return
    # Apply 1 level of smooth Catmull-Clark subdivision so curved drapery, wings, domes, and organic musculature stay silky-smooth at 0.5 m
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    sub = obj.modifiers.new("SmoothDetail", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)


def main() -> None:
    only_env = os.environ.get("OM_ONLY", "").strip()
    only_set = {s.strip() for s in only_env.split(",") if s.strip()} if only_env else None
    GLB_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_DIR.mkdir(parents=True, exist_ok=True)

    summary = []
    for asset_id, builder_fn, asset_class, min_tris, flip_x, notes in ASSET_SPECS:
        if only_set and asset_id not in only_set:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = builder_fn()
        _ensure_smooth_curved_detail(obj, min_tris, asset_class)
        # Bake at crisp 512 for props/arch and 512/1024 for statues/hero while keeping total theme <= 3.5 MB
        tex_override = 1024 if asset_class == "hero" else (512 if asset_class == "statue" else 256)
        meta = export_asset_pipeline(
            obj,
            asset_id=asset_id,
            theme_id=THEME_ID,
            asset_class=asset_class,
            glb_out_dir=GLB_DIR,
            proof_out_dir=PROOF_DIR,
            bake_maps=True,
            tex_size_override=tex_override,
            samples=10,
            proof_flip_x_180=flip_x,
            reference_notes=notes,
        )
        summary.append(meta)
        print(
            f"[TR] {asset_id:24s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )

    out_sum = PROOF_DIR / "_summary.json"
    out_sum.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"[TR] Complete: {len(summary)} asset(s) built -> {out_sum}", flush=True)


if __name__ == "__main__":
    main()
