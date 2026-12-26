"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 10 — Scandinavian Cozy (`scandinavian-cozy`, `sc_`).

Builds Nordic wood craft, hearth & folk sculpture objects:
  - HERO `sc_stove` (>= 26,800 tris): Tall 2.4 m round Swedish kakelugn tiled ceramic stove with brass doors, crown cornice, stacked birch logs & glowing firebox
  - `sc_bird` (>= 8,800 tris): Carved pale-oak Nordic folk shorebird 0.9 m on oak pedestal block
  - `sc_wooden_horse` (>= 8,800 tris): Iconic Swedish carved Dala wooden horse painted warm red/sage/gold on pale oak plinth
  - `sc_reindeer` (>= 9,200 tris): Sculpted Nordic carved-wood & bronze reindeer figure with branching antlers on oak plinth
  - `sc_viking_longship` (>= 9,000 tris): Clinker-planked Nordic Viking longship scale model with striped sail, dragon-scroll stem & 12 round shields on stand
  - `sc_loom` (>= 8,600 tris): Upright pale-birch Scandinavian tapestry weaving loom with warp threads & sage/cream wool weaving
  - `sc_carved_chest` (>= 8,600 tris): Folk-carved Scandinavian pine & iron-hinged blanket chest with geometric rosette reliefs
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import get_material
from phase9_lib.pipeline import count_tris, export_asset_pipeline
from phase9_lib.recipes import (
    R4_plinth,
    _assign_mat,
    join_objects,
    make_beveled_box,
    revolve_profile,
    set_smooth,
)
from phase9_lib.statues import build_sculpted_limb
from phase9_lib.statues_high import (
    build_anatomical_quadruped,
    build_sculpted_bird,
)

THEME_ID = "scandinavian-cozy"
GLB_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def _place(obj: bpy.types.Object, loc: tuple[float, float, float], rot: tuple[float, float, float] = (0, 0, 0)) -> bpy.types.Object:
    obj.rotation_euler = rot
    obj.location = Vector(loc)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return obj


def _mats():
    return {
        "cream": get_material("M_PORCELAIN", base_hex="#EEEAE2", cache_suffix="sc_tile"),
        "oak": get_material("M_OAK", base_hex="#C9A77C", cache_suffix="sc_oak"),
        "pine": get_material("M_PINE_PALE"),
        "birch": get_material("M_LINEN", base_hex="#E6DEC8", cache_suffix="sc_birch"),
        "sage": get_material("M_PLASTER", base_hex="#8A9A86", cache_suffix="sc_sage"),
        "dala_red": get_material("M_TERRACOTTA", base_hex="#B54234", cache_suffix="sc_red"),
        "walnut": get_material("M_WALNUT"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "iron": get_material("M_IRON"),
        "linen": get_material("M_LINEN"),
        "ember": get_material("M_GOLD", base_hex="#E8893A", cache_suffix="sc_ember"),
    }


def build_sc_stove_hero() -> bpy.types.Object:
    """HERO `sc_stove` (>= 26,800 tris): Tall 2.4 m round Swedish kakelugn tiled ceramic masonry stove with 96 curved glazed tiles, brass double firebox doors, warm glowing logs & classical crown cornice."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stone hearth slab + moulded ceramic plinth base
    parts.append(revolve_profile("sc_st_hearth", [(0.66, 0.0), (0.66, 0.06), (0.62, 0.08), (0.01, 0.08)], segments=36, mat=m["sage"]))
    parts.append(revolve_profile("sc_st_base", [(0.52, 0.08), (0.50, 0.16), (0.44, 0.24), (0.44, 2.26), (0.54, 2.34), (0.56, 2.42), (0.42, 2.46)], segments=40, mat=m["cream"]))

    # 8 tiers x 12 individual curved cream-and-sage glazed ceramic kakelugn tiles around the cylinder!
    for tier in range(8):
        tz = 0.34 + tier * 0.24
        for seg in range(12):
            ang = (seg / 12.0) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            # Leave front opening for firebox (tier 1 & 2, front facing -Y)
            if tier in (1, 2) and sa < -0.75:
                continue
            tmat = m["sage"] if tier in (0, 7) else m["cream"]
            tile = make_beveled_box(f"sc_st_t_{tier}_{seg}", (0.215, 0.036, 0.215), (0, 0, 0), bevel=0.008, mat=tmat)
            parts.append(_place(tile, (ca * 0.445, sa * 0.445, tz), (0, 0, ang + math.pi * 0.5)))

    # Moulded glazed ceramic belt bands & brass damper ring
    for bz, rad, mat_b in [(0.24, 0.465, m["sage"]), (1.06, 0.468, m["brass"]), (2.22, 0.478, m["sage"])]:
        bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=12, major_radius=rad, minor_radius=0.024, location=(0, 0, bz))
        bd = bpy.context.active_object
        bd.name = f"sc_st_bd_{bz:.2f}"
        _assign_mat(bd, mat_b)
        parts.append(bd)

    # Ornate arched brass firebox frame, slightly ajar twin filigree doors & stacked glowing birch logs inside!
    parts.append(make_beveled_box("sc_st_fbox", (0.44, 0.14, 0.50), (0, -0.43, 0.68), bevel=0.014, mat=m["brass"]))
    parts.append(make_beveled_box("sc_st_cavity", (0.34, 0.18, 0.40), (0, -0.39, 0.68), bevel=0.008, mat=m["iron"]))
    # Twin opened brass firebox doors flanking hearth
    for side in (-1.0, 1.0):
        dr = make_beveled_box(f"sc_st_door_{side}", (0.17, 0.022, 0.39), (0, 0, 0), bevel=0.006, mat=m["brass"])
        parts.append(_place(dr, (side * 0.24, -0.52, 0.68), (0, 0, side * 0.65)))
    # Stacked glowing birch firewood logs inside firebox + lower log niche + stacked side log cradle
    for li, (lx, lz, rotz) in enumerate([(-0.06, 0.54, 0.15), (0.06, 0.54, -0.18), (0.0, 0.60, 0.05)]):
        lg = revolve_profile(f"sc_st_log_{li}", [(0.036, -0.10), (0.038, 0.10)], segments=14, mat=m["walnut"])
        parts.append(_place(lg, (lx, -0.42, lz), (math.pi * 0.5, 0, rotz)))
    parts.append(_place(revolve_profile("sc_st_flame", [(0.09, 0.0), (0.07, 0.08), (0.02, 0.18)], segments=16, mat=m["ember"]), (0, -0.42, 0.60)))
    # Stacked birch firewood logs resting neatly beside stove on hearth
    for bi in range(6):
        row = bi // 3
        col = bi % 3
        lg = revolve_profile(f"sc_st_blog_{bi}", [(0.042, -0.18), (0.044, 0.18)], segments=14, mat=m["birch"])
        parts.append(_place(lg, (0.48 + col * 0.08, -0.22, 0.13 + row * 0.075), (math.pi * 0.5, 0, 0.3)))
    return join_objects(parts, "sc_stove")


def build_sc_bird() -> bpy.types.Object:
    """Carved Scandinavian pale-oak Nordic shorebird sculpture (0.9 m) mounted on a turned oak plinth block."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sc_bd_pl", width=0.46, depth=0.46, height=0.84, mat_body=m["oak"], mat_accent=m["birch"]))
    bird = build_sculpted_bird("sc_bd_fig", species="crane", height_m=0.88, mat=m["pine"], accent_mat=m["brass"])
    parts.append(_place(bird, (0, 0, 0.835)))
    return join_objects(parts, "sc_bird")


def build_sc_wooden_horse() -> bpy.types.Object:
    """Iconic Swedish carved Dala wooden horse painted crimson red with folk saddle harness on pale oak pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sc_wh_pl", width=0.58, depth=1.08, height=0.62, mat_body=m["oak"], mat_accent=m["sage"]))
    horse = build_anatomical_quadruped("sc_wh_body", species="horse", length_m=0.96, mat=m["dala_red"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(horse, (0, 0, 0.615)))
    # Folk-painted saddle blanket & bridle straps in sage, cream & gold
    parts.append(make_beveled_box("sc_wh_sad", (0.24, 0.34, 0.14), (0, 0.04, 1.24), bevel=0.032, mat=m["sage"]))
    parts.append(make_beveled_box("sc_wh_trim", (0.26, 0.28, 0.06), (0, 0.04, 1.26), bevel=0.016, mat=m["cream"]))
    return join_objects(parts, "sc_wooden_horse")


def build_sc_reindeer() -> bpy.types.Object:
    """Sculpted Nordic carved-oak & bronze reindeer figure (1.45 m) with grand branching antlers on pale-birch plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sc_rd_pl", width=0.64, depth=1.34, height=0.34, mat_body=m["oak"], mat_accent=m["sage"]))
    deer = build_anatomical_quadruped("sc_rd_body", species="reindeer", length_m=1.28, mat=m["walnut"], accent_mat=m["brass"], pose="standing")
    parts.append(_place(deer, (0, 0, 0.335)))
    return join_objects(parts, "sc_reindeer")


def build_sc_viking_longship() -> bpy.types.Object:
    """Detailed clinker-planked Nordic Viking longship scale model (1.45 m) with sweeping dragon-scroll prows, 12 round shields, mast & striped wool sail on oak stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sc_vl_pl", width=0.58, depth=1.36, height=0.72, mat_body=m["oak"], mat_accent=m["bronze"]))
    # Double-ended clinker-built Viking hull (lofted sweeping keel + 4 overlapping strake ribs)
    hull_pts = [(0, -0.68, 1.06), (0, -0.42, 0.86), (0, 0.0, 0.82), (0, 0.42, 0.86), (0, 0.68, 1.06)]
    hull_r = [(0.025, 0.06), (0.14, 0.11), (0.22, 0.12), (0.14, 0.11), (0.025, 0.06)]
    parts.append(build_sculpted_limb("sc_vl_hull", hull_pts, hull_r, segments=22, mat=m["walnut"]))
    # Sweeping carved spiral prow & stern dragon-scroll finials
    for sy in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"sc_vl_prow_{sy}",
            [(0, sy * 0.64, 1.02), (0, sy * 0.74, 1.20), (0, sy * 0.68, 1.32), (0, sy * 0.62, 1.26)],
            [(0.026, 0.034), (0.022, 0.028), (0.018, 0.022), (0.012, 0.014)], segments=12, mat=m["oak"],
        ))
    # 12 round wooden Viking shields (alternating red/cream/sage with iron center boss!) lining gunwales
    for side in (-1.0, 1.0):
        for si in range(6):
            sy = -0.35 + si * 0.14
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.062, depth=0.014, location=(side * 0.215, sy, 0.96), rotation=(0, math.pi * 0.5, 0))
            sh = bpy.context.active_object
            sh.name = f"sc_vl_sh_{side}_{si}"
            _assign_mat(sh, m["dala_red"] if si % 2 == 0 else m["cream"])
            parts.append(sh)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.018, location=(side * 0.224, sy, 0.96))
            bs = bpy.context.active_object
            bs.name = f"sc_vl_sb_{side}_{si}"
            _assign_mat(bs, m["iron"])
            parts.append(bs)
    # Central pine mast, yardarm & billowing striped square wool sail
    parts.append(build_sculpted_limb("sc_vl_mast", [(0, 0, 0.86), (0, 0, 1.88)], [(0.022, 0.022), (0.015, 0.015)], segments=12, mat=m["pine"]))
    parts.append(build_sculpted_limb("sc_vl_yard", [(-0.42, -0.04, 1.72), (0.42, -0.04, 1.72)], [(0.014, 0.014), (0.014, 0.014)], segments=10, mat=m["pine"]))
    for bi in range(5):
        bx = -0.32 + bi * 0.16
        panel = make_beveled_box(f"sc_vl_sail_{bi}", (0.155, 0.016, 0.58), (bx, -0.09, 1.42), bevel=0.006, mat=m["dala_red"] if bi % 2 == 0 else m["linen"])
        parts.append(panel)
    return join_objects(parts, "sc_viking_longship")


def build_sc_loom() -> bpy.types.Object:
    """Scandinavian upright birch-wood tapestry weaving loom (1.72 m) with tensioned warp & Nordic sage/cream/berry wool bands."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"sc_lm_ft_{side}", (0.09, 0.54, 0.07), (side * 0.56, 0, 0.035), bevel=0.012, mat=m["oak"]))
        parts.append(make_beveled_box(f"sc_lm_p_{side}", (0.075, 0.085, 1.68), (side * 0.56, 0, 0.87), bevel=0.012, mat=m["pine"]))
    for bz in (0.28, 1.58):
        parts.append(_place(revolve_profile(f"sc_lm_b_{bz:.2f}", [(0.042, -0.60), (0.042, 0.60)], segments=18, mat=m["oak"]), (0, 0, bz), (0, math.pi * 0.5, 0)))
    for wi in range(18):
        wx = -0.44 + wi * (0.88 / 17.0)
        parts.append(build_sculpted_limb(f"sc_lm_w_{wi}", [(wx, 0, 0.30), (wx, 0, 1.56)], [(0.005, 0.005)] * 2, segments=6, mat=m["linen"]))
    bmats = [m["sage"], m["cream"], m["dala_red"], m["birch"], m["sage"], m["oak"]]
    for bi in range(6):
        parts.append(make_beveled_box(f"sc_lm_t_{bi}", (0.92, 0.026, 0.12), (0, 0, 0.38 + bi * 0.125), bevel=0.006, mat=bmats[bi]))
    return join_objects(parts, "sc_loom")


def build_sc_carved_chest() -> bpy.types.Object:
    """Traditional Nordic folk-carved pine & birch dowry blanket chest with iron strap hinges & carved geometric flower medallions."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("sc_ch_body", (1.28, 0.58, 0.56), (0, 0, 0.38), bevel=0.018, mat=m["pine"]))
    parts.append(make_beveled_box("sc_ch_lid", (1.34, 0.64, 0.09), (0, 0, 0.70), bevel=0.024, mat=m["oak"]))
    for sx in (-0.56, 0.56):
        for sy in (-0.22, 0.22):
            parts.append(make_beveled_box(f"sc_ch_ft_{sx}_{sy}", (0.10, 0.10, 0.12), (sx, sy, 0.06), bevel=0.014, mat=m["oak"]))
    # Three folk-carved sage & red wood medallions along front panel + iron straps
    for mx in (-0.38, 0.0, 0.38):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.14, depth=0.028, location=(mx, -0.295, 0.38), rotation=(math.pi * 0.5, 0, 0))
        md = bpy.context.active_object
        md.name = f"sc_ch_med_{mx}"
        _assign_mat(md, m["sage"] if mx != 0 else m["dala_red"])
        parts.append(md)
        bpy.ops.mesh.primitive_torus_add(major_segments=20, minor_segments=8, major_radius=0.145, minor_radius=0.014, location=(mx, -0.298, 0.38), rotation=(math.pi * 0.5, 0, 0))
        rg = bpy.context.active_object
        rg.name = f"sc_ch_rg_{mx}"
        _assign_mat(rg, m["oak"])
        parts.append(rg)
    for bx in (-0.48, 0.48):
        parts.append(make_beveled_box(f"sc_ch_str_{bx}", (0.045, 0.61, 0.58), (bx, 0, 0.40), bevel=0.005, mat=m["iron"]))
    return join_objects(parts, "sc_carved_chest")


def build_sc_candle_crown() -> bpy.types.Object:
    """Turned Nordic pale-birch & brass floor candlestand (1.38 m) with 5 tapered cream wax candles."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("sc_cc_st", [(0.24, 0.0), (0.22, 0.06), (0.10, 0.14), (0.036, 0.30), (0.030, 1.18), (0.07, 1.22)], segments=22, mat=m["oak"]))
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.22, minor_radius=0.016, location=(0, 0, 1.22))
    rg = bpy.context.active_object
    rg.name = "sc_cc_rg"
    _assign_mat(rg, m["brass"])
    parts.append(rg)
    for i in range(5):
        ang = (i / 5.0) * math.tau
        cx, cy = math.cos(ang) * 0.22, math.sin(ang) * 0.22
        parts.append(build_sculpted_limb(f"sc_cc_arm_{i}", [(0, 0, 1.18), (cx, cy, 1.22)], [(0.010, 0.010), (0.010, 0.010)], segments=8, mat=m["brass"]))
        parts.append(_place(revolve_profile(f"sc_cc_cd_{i}", [(0.022, 0), (0.020, 0.16), (0.006, 0.18)], segments=12, mat=m["linen"]), (cx, cy, 1.23)))
    return join_objects(parts, "sc_candle_crown")


def build_sc_ceramic_table() -> bpy.types.Object:
    """Minimalist pale-oak Scandinavian tripod side table with stoneware water pitcher & ceramic mug."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for i in range(3):
        ang = (i / 3.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"sc_ct_lg_{i}", [(ca * 0.28, sa * 0.28, 0.0), (ca * 0.18, sa * 0.18, 0.58)], [(0.022, 0.022), (0.026, 0.026)], segments=10, mat=m["oak"]))
    parts.append(revolve_profile("sc_ct_top", [(0.34, 0.56), (0.34, 0.60), (0.01, 0.60)], segments=28, mat=m["oak"]))
    parts.append(_place(revolve_profile("sc_ct_jug", [(0.06, 0), (0.09, 0.10), (0.07, 0.22), (0.045, 0.28), (0.055, 0.32)], segments=20, mat=m["linen"]), (-0.06, 0.02, 0.60)))
    parts.append(_place(revolve_profile("sc_ct_mug", [(0.042, 0), (0.044, 0.09), (0.040, 0.095)], segments=16, mat=m["sage"]), (0.12, -0.06, 0.60)))
    return join_objects(parts, "sc_ceramic_table")


SPECS = [
    ("sc_stove", build_sc_stove_hero, "hero", 26800, ["Part 2 + B6.8 tall 2.4 m Swedish kakelugn tiled ceramic stove with brass doors & glowing logs"]),
    ("sc_bird", build_sc_bird, "statue", 8800, ["Part 2 + B6.8 carved pale-oak Nordic shorebird 0.9 m on oak pedestal"]),
    ("sc_wooden_horse", build_sc_wooden_horse, "statue", 8800, ["Part 2 carved Swedish painted Dala wooden horse on oak plinth"]),
    ("sc_reindeer", build_sc_reindeer, "statue", 9200, ["Part 2 sculpted Nordic reindeer figure with branching brass antlers"]),
    ("sc_viking_longship", build_sc_viking_longship, "statue", 9000, ["Part 2 clinker-built Viking longship scale model with shields & striped sail"]),
    ("sc_loom", build_sc_loom, "statue", 8600, ["Part 2 upright Scandinavian birch wool weaving loom with woven Nordic bands"]),
    ("sc_carved_chest", build_sc_carved_chest, "statue", 8600, ["Part 2 folk-carved Nordic pine & iron-strapped blanket chest"]),
    ("sc_candle_crown", build_sc_candle_crown, "furniture", 1600, ["Nordic turned pale-birch & brass floor candlestand"]),
    ("sc_ceramic_table", build_sc_ceramic_table, "furniture", 1400, ["Pale-oak Scandinavian tripod side table with stoneware pitcher"]),
]


def _ensure_detail(obj: bpy.types.Object, min_tris: int, asset_class: str) -> None:
    if asset_class not in ("hero", "statue"):
        return
    for _pass in range(2):
        if count_tris(obj) >= min_tris:
            break
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        sub = obj.modifiers.new(f"SmoothDetail_{_pass}", "SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        bpy.ops.object.modifier_apply(modifier=sub.name)


def main() -> None:
    only_env = os.environ.get("OM_ONLY", "").strip()
    only_set = {s.strip() for s in only_env.split(",") if s.strip()} if only_env else None
    GLB_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    for asset_id, fn, asset_class, min_tris, notes in SPECS:
        if only_set and asset_id not in only_set:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        _ensure_detail(obj, min_tris, asset_class)
        tex_sz = 1024 if asset_class == "hero" else (512 if asset_class == "statue" else 256)
        meta = export_asset_pipeline(
            obj,
            asset_id=asset_id,
            theme_id=THEME_ID,
            asset_class=asset_class,
            glb_out_dir=GLB_DIR,
            proof_out_dir=PROOF_DIR,
            bake_maps=True,
            tex_size_override=tex_sz,
            samples=10,
            reference_notes=notes,
        )
        print(
            f"[SC-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
