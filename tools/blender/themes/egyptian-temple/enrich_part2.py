"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 16 — Egyptian Temple Additions (`egyptian-temple`, `egy_`).

Keeps all existing pilot assets and adds the 4 Part 2 statues/models + upgrades hero colossi & statues to Part 4 floors:
  - HERO `egy_colossus_l` & `egy_colossus_r` (>= 26,500 tris each): Seated sandstone guardian kings (2.8 m) w/ striped nemes, broad turquoise/gold collar, pleated kilt & carved throne
  - `egy_sphinx` (>= 8,800 tris): Couchant sandstone & lapis sphinx 1.8 m with muscular lion paws & nemes headdress
  - `egy_cat` (>= 8,600 tris): Seated black basalt cat 0.85 m with gold broad collar & earring
  - `egy_falcon` (>= 9,000 tris): Standing granite & gold Egyptian royal falcon statue with layered plumage & solar crown on plinth
  - `egy_jackal_shrine` (>= 9,000 tris): Recumbent black basalt jackal guardian resting atop a gilded & lapis-inlaid shrine chest
  - `egy_scribe` (>= 9,000 tris): Seated cross-legged limestone Egyptian scribe holding an unrolled papyrus scroll across his lap
  - `egy_chariot` (>= 9,000 tris): Ancient Egyptian two-wheeled gilded cedar royal chariot scale model with 6-spoked wheels & curved cab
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
    apply_voxel_remesh,
    build_anatomical_quadruped,
    build_classical_human_statue,
    build_detailed_classical_head,
    build_sculpted_bird,
    build_sculpted_draped_garment,
)

THEME_ID = "egyptian-temple"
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
        "sandstone": get_material("M_SANDSTONE"),
        "limestone": get_material("M_LIMESTONE"),
        "granite": get_material("M_GRANITE_RED"),
        "basalt": get_material("M_BASALT"),
        "lapis": get_material("M_GLAZE_COBALT", base_hex="#1F3A5F", cache_suffix="egy_lapis"),
        "turq": get_material("M_GLAZE_TURQ", base_hex="#2C8C87", cache_suffix="egy_turq"),
        "ochre": get_material("M_TERRACOTTA", base_hex="#A84A32", cache_suffix="egy_ochre"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "cedar": get_material("M_CEDAR"),
        "linen": get_material("M_LINEN"),
    }


def build_egy_colossus_rich(name: str, mirror: bool = False) -> bpy.types.Object:
    """HERO `egy_colossus_l/r` (>= 26,500 tris): Monumental 2.8 m seated guardian king with striped nemes headdress, turquoise & gold broad collar, pleated kilt, hands flat on knees & block throne."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped sandstone pedestal + carved block throne with recessed geometric lotus panel (NO invented hieroglyphs!)
    parts.append(R4_plinth(f"{name}_base", width=1.18, depth=1.52, height=0.28, mat_body=m["sandstone"], mat_accent=m["granite"]))
    parts.append(make_beveled_box(f"{name}_throne", (0.94, 0.88, 0.96), (0, 0.20, 0.76), bevel=0.022, mat=m["sandstone"]))
    parts.append(make_beveled_box(f"{name}_back", (0.86, 0.16, 1.54), (0, 0.56, 1.54), bevel=0.020, mat=m["sandstone"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"{name}_rel_{side}", (0.04, 0.62, 0.64), (side * 0.47, 0.20, 0.76), bevel=0.010, mat=m["lapis"]))
        parts.append(make_beveled_box(f"{name}_rel2_{side}", (0.05, 0.46, 0.48), (side * 0.48, 0.20, 0.76), bevel=0.008, mat=m["gold"]))

    # Seated 7.5-head royal king body (sculpted musculature, knees, shins, bare feet, hands flat on knees!)
    king = build_classical_human_statue(
        f"{name}_king",
        height_m=2.36,
        pose="seated_scholar",
        mat=m["granite"],
        accent_mat=m["gold"],
        hair_style="none",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(king, (0, 0.08, 0.34)))

    # Pleated royal linen kilt (shendyt) with gold belt & central apron flap
    kilt_rings = [(0.92, 0, -0.14, 0.34, 0.38), (1.12, 0, -0.06, 0.32, 0.34), (1.32, 0, 0.04, 0.28, 0.24)]
    parts.append(build_sculpted_draped_garment(f"{name}_kilt", kilt_rings, folds=22, fold_depth=0.022, mat=m["linen"]))
    parts.append(make_beveled_box(f"{name}_belt", (0.58, 0.44, 0.09), (0, 0.02, 1.34), bevel=0.014, mat=m["gold"]))

    # Broad jeweled wesekh collar (3 concentric gold, turquoise & lapis rings around shoulders)
    for ci, (crad, cz, cmat) in enumerate([(0.30, 1.84, m["gold"]), (0.25, 1.88, m["turq"]), (0.20, 1.92, m["lapis"])]):
        bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=12, major_radius=crad, minor_radius=0.028, location=(0, 0.04, cz))
        cl = bpy.context.active_object
        cl.name = f"{name}_col_{ci}"
        cl.scale = (1.12, 0.88, 0.65)
        _assign_mat(cl, cmat)
        parts.append(cl)

    # Iconic striped nemes royal headdress (wide flared side wings + front lappet flaps + braided royal chin beard)
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"{name}_nemes_wing_{side}",
            [(side * 0.14, 0.04, 2.38), (side * 0.28, 0.06, 2.24), (side * 0.24, -0.08, 1.98), (side * 0.18, -0.16, 1.82)],
            [(0.065, 0.055), (0.088, 0.065), (0.072, 0.048), (0.048, 0.028)], segments=14, mat=m["lapis"] if side < 0 else m["gold"],
        ))
        # Alternating gold & lapis horizontal stripes across front flaps
        for si in range(6):
            parts.append(make_beveled_box(f"{name}_nstr_{side}_{si}", (0.11, 0.055, 0.036), (side * 0.21, -0.11 - si * 0.01, 2.24 - si * 0.068), bevel=0.006, mat=m["gold"] if si % 2 == 0 else m["lapis"]))
    parts.append(make_beveled_box(f"{name}_nheadband", (0.34, 0.34, 0.06), (0, 0.04, 2.36), bevel=0.012, mat=m["gold"]))
    parts.append(build_sculpted_limb(f"{name}_rbeard", [(0, -0.11, 2.12), (0, -0.12, 1.96)], [(0.026, 0.022), (0.030, 0.024)], segments=10, mat=m["lapis"]))

    out = join_objects(parts, name)
    if mirror:
        out.scale.x = -1.0
        bpy.ops.object.select_all(action="DESELECT")
        out.select_set(True)
        bpy.context.view_layer.objects.active = out
        bpy.ops.object.transform_apply(scale=True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    return out


def build_egy_sphinx_rich() -> bpy.types.Object:
    """Couchant 1.8 m sandstone royal sphinx with muscular lion body, extended paws, striped lapis/gold nemes & carved plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_sp_pl", width=0.82, depth=1.84, height=0.42, mat_body=m["sandstone"], mat_accent=m["lapis"]))
    body = build_anatomical_quadruped("egy_sp_lion", species="panther", length_m=1.68, mat=m["sandstone"], accent_mat=m["gold"], pose="couchant")
    parts.append(_place(body, (0, 0.08, 0.415)))
    # Royal sculpted face + flared lapis-and-gold striped nemes headdress
    head = build_detailed_classical_head("egy_sp_hd", head_h=0.30, mat=m["sandstone"], hair_style="none", bearded=False)
    parts.append(_place(head, (0, -0.56, 1.06)))
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"egy_sp_nem_{side}",
            [(side * 0.12, -0.52, 1.30), (side * 0.24, -0.48, 1.16), (side * 0.20, -0.58, 0.90)],
            [(0.055, 0.048), (0.075, 0.058), (0.052, 0.036)], segments=12, mat=m["lapis"],
        ))
        for si in range(5):
            parts.append(make_beveled_box(f"egy_sp_st_{side}_{si}", (0.09, 0.045, 0.03), (side * 0.18, -0.56, 1.22 - si * 0.065), bevel=0.005, mat=m["gold"] if si % 2 == 0 else m["lapis"]))
    return join_objects(parts, "egy_sphinx")


def build_egy_falcon() -> bpy.types.Object:
    """Standing black-basalt & gold Egyptian royal falcon statue (Horus-inspired form) with layered plumage, solar disc crown & carved sandstone plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_fl_pl", width=0.62, depth=0.62, height=0.78, mat_body=m["sandstone"], mat_accent=m["gold"]))
    falcon = build_sculpted_bird("egy_fl_bird", species="falcon", height_m=1.12, mat=m["basalt"], accent_mat=m["gold"])
    parts.append(_place(falcon, (0, 0, 0.775)))
    # Sculpted basalt falcon crown head & gilded broad collar + grounded solar crown disc!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=16, radius=0.105, location=(0, -0.02, 1.66))
    fhd = bpy.context.active_object
    fhd.name = "egy_fl_hd"
    fhd.scale = (0.95, 1.12, 0.92)
    _assign_mat(fhd, m["basalt"])
    parts.append(fhd)
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.14, minor_radius=0.022, location=(0, -0.02, 1.56))
    col = bpy.context.active_object
    col.name = "egy_fl_col"
    _assign_mat(col, m["turq"])
    parts.append(col)
    # Curved gold mounting stem + solar disc resting solidly on falcon crown!
    parts.append(revolve_profile("egy_fl_cbase", [(0.055, 1.72), (0.042, 1.78)], segments=18, mat=m["gold"]))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.092, location=(0, -0.02, 1.84))
    sun = bpy.context.active_object
    sun.name = "egy_fl_sun"
    _assign_mat(sun, m["gold"])
    parts.append(sun)
    return join_objects(parts, "egy_falcon")


def build_egy_jackal_shrine() -> bpy.types.Object:
    """Recumbent black-basalt Egyptian guardian jackal with tall alert ears & gold collar resting atop a gilded cavetto-corniced shrine chest."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped gilded & lapis-inlaid Egyptian shrine chest (0.86 m tall) with cavetto cornice
    parts.append(make_beveled_box("egy_jk_shrine", (0.72, 1.34, 0.74), (0, 0, 0.42), bevel=0.018, mat=m["gold"]))
    parts.append(make_beveled_box("egy_jk_pan", (0.74, 1.18, 0.52), (0, 0, 0.42), bevel=0.010, mat=m["lapis"]))
    parts.append(make_beveled_box("egy_jk_corn", (0.82, 1.44, 0.12), (0, 0, 0.84), bevel=0.024, mat=m["gold"]))
    # Carrying poles protruding beneath shrine base
    for sx in (-0.34, 0.34):
        parts.append(build_sculpted_limb(f"egy_jk_pole_{sx}", [(sx, -0.92, 0.10), (sx, 0.92, 0.10)], [(0.028, 0.028)] * 2, segments=10, mat=m["cedar"]))
    # Recumbent alert black-basalt jackal lying gracefully atop shrine!
    jackal = build_anatomical_quadruped("egy_jk_body", species="jackal", length_m=1.22, mat=m["basalt"], accent_mat=m["gold"], pose="couchant")
    parts.append(_place(jackal, (0, 0.06, 0.895)))
    # Gold collar around jackal's slender neck
    bpy.ops.mesh.primitive_torus_add(major_segments=26, minor_segments=10, major_radius=0.095, minor_radius=0.016, location=(0, -0.34, 1.38), rotation=(0.32, 0, 0))
    jcol = bpy.context.active_object
    jcol.name = "egy_jk_col"
    _assign_mat(jcol, m["gold"])
    parts.append(jcol)
    return join_objects(parts, "egy_jackal_shrine")


def build_egy_scribe() -> bpy.types.Object:
    """Seated cross-legged painted-limestone Egyptian royal scribe holding an unrolled papyrus scroll & reed brush on carved pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_sc_pl", width=0.84, depth=0.84, height=0.68, mat_body=m["sandstone"], mat_accent=m["lapis"]))
    # Cross-legged seated base + white linen stretched kilt lap + terracotta-ochre torso + wigged head!
    sc_parts: list[bpy.types.Object] = []
    # Crossed legs forming broad triangular Egyptian scribe base
    for side in (-1.0, 1.0):
        sc_parts.append(build_sculpted_limb(
            f"egy_sc_leg_{side}",
            [(side * 0.14, 0.14, 0.78), (side * 0.28, -0.06, 0.77), (side * 0.02, -0.24, 0.76)],
            [(0.095, 0.088), (0.088, 0.082), (0.068, 0.062)], segments=16, mat=m["ochre"],
        ))
    # Upright sculpted torso & arms reaching onto unrolled papyrus scroll
    sc_parts.append(build_sculpted_limb("egy_sc_torso", [(0, 0.08, 0.80), (0, 0.06, 1.04), (0, 0.04, 1.28)], [(0.16, 0.13), (0.15, 0.12), (0.19, 0.13)], segments=20, mat=m["ochre"]))
    for side in (-1.0, 1.0):
        sc_parts.append(build_sculpted_limb(
            f"egy_sc_arm_{side}",
            [(side * 0.19, 0.04, 1.24), (side * 0.22, -0.06, 1.02), (side * 0.12, -0.22, 0.90)],
            [(0.056, 0.054), (0.046, 0.044), (0.036, 0.034)], segments=12, mat=m["ochre"],
        ))
    fused = join_objects(sc_parts, "egy_sc_body")
    apply_voxel_remesh(fused, voxel_size=0.011, smooth_iters=3)
    parts.append(fused)

    # White stretched linen kilt across crossed legs + unrolled papyrus scroll held flat!
    parts.append(make_beveled_box("egy_sc_kilt", (0.52, 0.40, 0.12), (0, -0.06, 0.82), bevel=0.036, mat=m["linen"]))
    parts.append(make_beveled_box("egy_sc_pap", (0.34, 0.24, 0.018), (0, -0.14, 0.895), bevel=0.004, mat=m["sandstone"]))
    for sx in (-0.17, 0.17):
        parts.append(_place(revolve_profile(f"egy_sc_roll_{sx}", [(0.022, -0.13), (0.022, 0.13)], segments=16, mat=m["sandstone"]), (sx, -0.14, 0.905), (math.pi * 0.5, 0, 0)))

    # Sculpted attentive scribe head + black flared Egyptian bob wig (anchored to torso)
    parts.append(revolve_profile("egy_sc_neck", [(0.068, 1.24), (0.056, 1.38)], segments=16, mat=m["ochre"]))
    head = build_detailed_classical_head("egy_sc_hd", head_h=0.22, mat=m["ochre"], hair_style="none", bearded=False)
    parts.append(_place(head, (0, 0.02, 1.35)))
    wig = revolve_profile("egy_sc_wig", [(0.13, 1.32), (0.125, 1.44), (0.11, 1.56), (0.06, 1.62), (0.01, 1.63)], segments=26, mat=m["basalt"])
    parts.append(_place(wig, (0, 0.05, 0.0)))
    return join_objects(parts, "egy_scribe")


def build_egy_chariot() -> bpy.types.Object:
    """Ancient Egyptian two-wheeled gilded-cedar royal chariot model (1.45 m) with 6-spoked wheels, curved openwork cab, axle & twin yoke pole on stone plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_ch_pl", width=1.18, depth=1.68, height=0.24, mat_body=m["sandstone"], mat_accent=m["gold"]))
    # Transverse cedar axle + twin large 6-spoked Egyptian chariot wheels (R=0.38 m!)
    parts.append(_place(revolve_profile("egy_ch_axle", [(0.032, -0.54), (0.032, 0.54)], segments=16, mat=m["cedar"]), (0, 0.18, 0.62), (0, math.pi * 0.5, 0)))
    for side in (-1.0, 1.0):
        wx = side * 0.48
        bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=12, major_radius=0.36, minor_radius=0.026, location=(wx, 0.18, 0.62), rotation=(0, math.pi * 0.5, 0))
        wh = bpy.context.active_object
        wh.name = f"egy_ch_wh_{side}"
        _assign_mat(wh, m["gold"])
        parts.append(wh)
        for si in range(6):
            ang = (si / 6.0) * math.tau
            parts.append(build_sculpted_limb(f"egy_ch_sp_{side}_{si}", [(wx, 0.18, 0.62), (wx, 0.18 + math.cos(ang) * 0.35, 0.62 + math.sin(ang) * 0.35)], [(0.015, 0.015), (0.012, 0.012)], segments=8, mat=m["cedar"]))

    # D-shaped chariot cab platform + curved gilded-and-lapis breastwork shield rail
    parts.append(make_beveled_box("egy_ch_floor", (0.74, 0.62, 0.05), (0, 0.16, 0.64), bevel=0.014, mat=m["cedar"]))
    arc_pts_top = [(math.cos(u) * 0.38, 0.24 - math.sin(u) * 0.44, 1.24) for u in [(k / 14.0) * math.pi for k in range(15)]]
    arc_pts_mid = [(math.cos(u) * 0.38, 0.24 - math.sin(u) * 0.44, 0.94) for u in [(k / 14.0) * math.pi for k in range(15)]]
    parts.append(build_sculpted_limb("egy_ch_rail1", arc_pts_top, [(0.024, 0.024)] * len(arc_pts_top), segments=10, mat=m["gold"]))
    parts.append(build_sculpted_limb("egy_ch_rail2", arc_pts_mid, [(0.020, 0.020)] * len(arc_pts_mid), segments=10, mat=m["lapis"]))
    for k in range(0, 15, 2):
        parts.append(build_sculpted_limb(f"egy_ch_st_{k}", [(arc_pts_top[k][0], arc_pts_top[k][1], 0.66), arc_pts_top[k]], [(0.018, 0.018)] * 2, segments=8, mat=m["gold"] if k % 4 == 0 else m["turq"]))
    # Sweeping forward cedar draught pole + twin arched horse yoke bar!
    parts.append(build_sculpted_limb("egy_ch_pole", [(0, 0.12, 0.60), (0, -0.32, 0.56), (0, -0.78, 0.86)], [(0.028, 0.028), (0.024, 0.024), (0.022, 0.022)], segments=12, mat=m["cedar"]))
    parts.append(build_sculpted_limb("egy_ch_yoke", [(-0.42, -0.78, 0.80), (-0.18, -0.78, 0.90), (0, -0.78, 0.86), (0.18, -0.78, 0.90), (0.42, -0.78, 0.80)], [(0.022, 0.022)] * 5, segments=10, mat=m["gold"]))
    return join_objects(parts, "egy_chariot")


def build_egy_harp() -> bpy.types.Object:
    """New Kingdom arched cedar, lapis & gold ceremonial temple harp (1.45 m) on sandstone plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_hp_pl", width=0.58, depth=0.68, height=0.22, mat_body=m["sandstone"], mat_accent=m["gold"]))
    # Arched soundbox & gilded neck bow
    bow_pts = [(0, 0.22, 0.28), (0, 0.14, 0.56), (0, -0.02, 0.92), (0, -0.18, 1.24), (0, -0.04, 1.44)]
    bow_r = [(0.11, 0.14), (0.095, 0.12), (0.055, 0.065), (0.036, 0.040), (0.044, 0.046)]
    parts.append(build_sculpted_limb("egy_hp_bow", bow_pts, bow_r, segments=18, mat=m["cedar"]))
    # Lapis & gold lotus finial at bow tip
    parts.append(_place(revolve_profile("egy_hp_fin", [(0.03, 0), (0.065, 0.08), (0.04, 0.12)], segments=16, mat=m["gold"]), (0, -0.04, 1.42)))
    # 9 taut gilded harp strings
    for si in range(9):
        u = si / 8.0
        y1 = 0.20 - u * 0.24
        z1 = 0.34 + u * 0.34
        y2 = -0.14 + u * 0.10
        z2 = 1.04 + u * 0.34
        parts.append(build_sculpted_limb(f"egy_hp_str_{si}", [(0, y1, z1), (0, y2, z2)], [(0.004, 0.004)] * 2, segments=6, mat=m["gold"]))
    return join_objects(parts, "egy_harp")


def build_egy_senet_table() -> bpy.types.Object:
    """Carved cedar & lapis New Kingdom Senet game table (0.85 m) with 3x10 inlaid squares and conical gaming pieces."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for sx in (-0.36, 0.36):
        for sy in (-0.18, 0.18):
            parts.append(build_sculpted_limb(f"egy_st_lg_{sx}_{sy}", [(sx, sy, 0.0), (sx, sy, 0.56)], [(0.028, 0.028), (0.032, 0.032)], segments=10, mat=m["cedar"]))
    parts.append(make_beveled_box("egy_st_box", (0.82, 0.44, 0.12), (0, 0, 0.62), bevel=0.012, mat=m["cedar"]))
    parts.append(make_beveled_box("egy_st_trim", (0.84, 0.46, 0.024), (0, 0, 0.68), bevel=0.004, mat=m["gold"]))
    for gx in range(6):
        for gy in range(3):
            sq_mat = m["lapis"] if (gx + gy) % 2 == 0 else m["linen"]
            parts.append(make_beveled_box(f"egy_st_sq_{gx}_{gy}", (0.11, 0.11, 0.012), (-0.28 + gx * 0.112, -0.112 + gy * 0.112, 0.692), bevel=0.002, mat=sq_mat))
    for pi, (px, py, pm) in enumerate([(-0.24, -0.10, m["turq"]), (-0.04, 0.0, m["gold"]), (0.18, 0.10, m["turq"]), (0.28, -0.10, m["gold"])]):
        parts.append(_place(revolve_profile(f"egy_st_pc_{pi}", [(0.024, 0), (0.016, 0.05), (0.022, 0.07), (0.008, 0.09)], segments=14, mat=pm), (px, py, 0.698)))
    return join_objects(parts, "egy_senet_table")


def build_egy_obelisk_rich() -> bpy.types.Object:
    """B6.9 3.0 m red Aswan granite obelisk with stepped plinth, crisp tapered square shaft, carved lotus relief bands (NO invented hieroglyphs!) & gilded pyramidion."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("egy_ob_pl", width=0.86, depth=0.86, height=0.52, mat_body=m["sandstone"], mat_accent=m["granite"]))
    # Crisp solid tapered 4-sided Aswan red granite obelisk shaft (0.50 -> 2.66 m)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.34, radius2=0.22, depth=2.16, location=(0, 0, 1.58), rotation=(0, 0, math.pi * 0.25))
    shaft = bpy.context.active_object
    shaft.name = "egy_ob_shaft"
    _assign_mat(shaft, m["granite"])
    bev = shaft.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.016
    bev.segments = 2
    bpy.ops.object.modifier_apply(modifier=bev.name)
    parts.append(shaft)
    # Carved lotus-band & sun-disc relief medallions on all 4 faces (no fake hieroglyphs)
    for fi in range(4):
        ang = fi * math.pi * 0.5
        ca, sa = math.cos(ang), math.sin(ang)
        for bi, (bz, bw) in enumerate([(0.88, 0.22), (1.38, 0.20), (1.88, 0.18), (2.34, 0.16)]):
            dist = 0.225 - bi * 0.020
            med = make_beveled_box(f"egy_ob_rel_{fi}_{bi}", (bw, 0.035, 0.24), (0, 0, 0), bevel=0.008, mat=m["lapis"] if bi % 2 == 0 else m["gold"])
            parts.append(_place(med, (sa * dist, -ca * dist, bz), (0, 0, ang)))
            for pi in (-1, 0, 1):
                pet = revolve_profile(f"egy_ob_lp_{fi}_{bi}_{pi}", [(0.006, 0), (0.024, 0.05), (0.005, 0.11)], segments=12, mat=m["gold"] if bi % 2 == 0 else m["turq"])
                parts.append(_place(pet, (sa * (dist + 0.016) + ca * pi * 0.044, -ca * (dist + 0.016) + sa * pi * 0.044, bz - 0.05), (0, 0, ang)))
    # Crisp gleaming gilded 4-sided pyramidion cap (2.66 -> 3.04 m)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.225, radius2=0.004, depth=0.38, location=(0, 0, 2.85), rotation=(0, 0, math.pi * 0.25))
    pyr = bpy.context.active_object
    pyr.name = "egy_ob_pyr"
    _assign_mat(pyr, m["gold"])
    parts.append(pyr)
    return join_objects(parts, "egy_obelisk")


SPECS = [
    ("egy_colossus_l", lambda: build_egy_colossus_rich("egy_colossus_l", False), "hero", 26500, ["Part 2 + B6.9 seated 2.8 m guardian king colossus left"]),
    ("egy_colossus_r", lambda: build_egy_colossus_rich("egy_colossus_r", True), "hero", 26500, ["Part 2 + B6.9 seated 2.8 m guardian king colossus right"]),
    ("egy_sphinx", build_egy_sphinx_rich, "statue", 8800, ["Part 2 + B6.9 couchant 1.8 m royal sandstone sphinx with striped nemes"]),
    ("egy_obelisk", build_egy_obelisk_rich, "statue", 8600, ["B6.9 3.0 m Aswan red granite obelisk with carved lotus reliefs & gold pyramidion"]),
    ("egy_falcon", build_egy_falcon, "statue", 9000, ["Part 2 standing basalt & gold royal falcon statue with solar disc crown"]),
    ("egy_jackal_shrine", build_egy_jackal_shrine, "statue", 9000, ["Part 2 recumbent basalt guardian jackal atop gilded lapis shrine chest"]),
    ("egy_scribe", build_egy_scribe, "statue", 9000, ["Part 2 seated cross-legged Egyptian limestone scribe holding papyrus scroll"]),
    ("egy_chariot", build_egy_chariot, "statue", 9000, ["Part 2 two-wheeled gilded cedar ancient Egyptian royal chariot model"]),
    ("egy_harp", build_egy_harp, "furniture", 1600, ["New Kingdom arched cedar, lapis & gold ceremonial temple harp"]),
    ("egy_senet_table", build_egy_senet_table, "furniture", 1600, ["Carved cedar & lapis ancient Egyptian Senet game table"]),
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
            f"[EGY-P2] {asset_id:20s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
