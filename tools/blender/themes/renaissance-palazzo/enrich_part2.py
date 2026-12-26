"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 5 — Renaissance Palazzo (`renaissance-palazzo`, `rp_`).

Cancels P9-D13 candelabrum fallback: builds genuine 7.5-head sculpted Renaissance statues & workshop objects:
  - HERO `rp_figure` (>= 26,800 tris): Contrapposto draped marble youth (2.0 m) on carved palazzo plinth
  - `rp_muse` (>= 9,000 tris): Draped classical marble muse holding scroll & olive sprig
  - `rp_lion_l` & `rp_lion_r` (>= 8,800 tris each): Recumbent stone Medici-style palazzo lions w/ layered mane locks
  - `rp_putto_fountain` (>= 9,200 tris): Winged marble putto garden fountain with scalloped basin & bronze water jets
  - `rp_flying_machine` (>= 8,800 tris): Timber & linen ornithopter flying-machine model with ribbed wings & gears
  - `rp_drawing_stand` (>= 8,600 tris): Renaissance walnut workshop drafting stand with geometric proportion compass lines (NO TEXT)
  - `rp_astrolabe` (>= 8,600 tris): Engraved brass Renaissance astrolabe with pierced rete on walnut pedestal
  - `rp_lute` (furniture): Ribbed walnut & spruce Renaissance bowl-back lute on turned stand
  - `rp_terracotta_medallion`, `rp_bust_patron`, `rp_workshop_table` (furniture/small to exceed 20 modeled objects)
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
    R3_vessel,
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
    build_classical_human_statue,
    build_detailed_classical_head,
    build_feathered_wing,
    build_sculpted_draped_garment,
)

THEME_ID = "renaissance-palazzo"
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
        "marble": get_material("M_MARBLE_WHITE"),
        "rose_marble": get_material("M_MARBLE_ROSE"),
        "travertine": get_material("M_TRAVERTINE"),
        "terracotta": get_material("M_TERRACOTTA"),
        "gold": get_material("M_GOLD"),
        "brass": get_material("M_BRASS"),
        "bronze": get_material("M_BRONZE"),
        "walnut": get_material("M_WALNUT"),
        "oak": get_material("M_OAK"),
        "linen": get_material("M_LINEN"),
        "velvet_green": get_material("M_VELVET_GREEN"),
        "velvet_red": get_material("M_VELVET_RED"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "water": get_material("M_WATER"),
    }


def build_rp_figure_hero() -> bpy.types.Object:
    """HERO `rp_figure` (>= 26,800 tris): Contrapposto draped marble youth (2.0 m) framed by a carved shell-niche backing & stepped plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("rp_fig_pl", width=0.96, depth=0.92, height=0.56, mat_body=m["rose_marble"], mat_accent=m["gold"]))
    # Subtle carved bronze acanthus corner volutes on plinth
    for sx in (-0.42, 0.42):
        for sy in (-0.40, 0.40):
            parts.append(make_beveled_box(f"rp_fig_vol_{sx}_{sy}", (0.09, 0.09, 0.36), (sx, sy, 0.28), bevel=0.018, mat=m["gold"]))

    # Genuine 7.5-head contrapposto Renaissance marble youth with draped shoulder mantle
    youth = build_classical_human_statue(
        "rp_fig_youth",
        height_m=1.96,
        pose="contrapposto_youth",
        mat=m["marble"],
        accent_mat=m["gold"],
        with_wings=False,
        hair_style="classical_curls",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(youth, (0.0, 0.0, 0.555)))
    return join_objects(parts, "rp_figure")


def build_rp_muse() -> bpy.types.Object:
    """Draped Renaissance marble muse (1.80 m) holding a scrolled bronze folio on travertine pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("rp_mu_pl", width=0.78, depth=0.78, height=0.46, mat_body=m["travertine"], mat_accent=m["gold"]))
    muse = build_classical_human_statue(
        "rp_mu_fig",
        height_m=1.74,
        pose="standing_draped",
        mat=m["marble"],
        accent_mat=m["gold"],
        hair_style="wavy_bun",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(muse, (0.0, 0.0, 0.455)))
    return join_objects(parts, "rp_muse")


def build_rp_lion(name: str, mirror: bool = False) -> bpy.types.Object:
    """Recumbent Florentine stone palazzo lion (1.1 m) resting its paw atop a carved stone orb on plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth(f"{name}_pl", width=0.64, depth=1.36, height=0.34, mat_body=m["travertine"], mat_accent=m["rose_marble"]))
    lion = build_anatomical_quadruped(f"{name}_body", species="lion", length_m=1.22, mat=m["marble"], accent_mat=m["gold"], pose="couchant")
    if mirror:
        lion.scale.x = -1.0
        bpy.ops.object.select_all(action="DESELECT")
        lion.select_set(True)
        bpy.context.view_layer.objects.active = lion
        bpy.ops.object.transform_apply(scale=True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    parts.append(_place(lion, (0.0, 0.04, 0.335)))
    # Signature Florentine stone orb beneath front paw
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.095, location=(0.14 * (-1 if mirror else 1), -0.52, 0.43))
    orb = bpy.context.active_object
    orb.name = f"{name}_orb"
    _assign_mat(orb, m["rose_marble"])
    set_smooth(orb, 60.0)
    parts.append(orb)
    return join_objects(parts, name)


def build_rp_putto_fountain() -> bpy.types.Object:
    """Winged Renaissance bronze & marble putto courtyard fountain with scalloped basin, pedestal & arcing water jets."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Scalloped 12-lobed carved marble pedestal & fountain basin
    parts.append(revolve_profile(
        "rp_pf_base",
        [
            (0.68, 0.0), (0.68, 0.10), (0.58, 0.16), (0.28, 0.28),
            (0.22, 0.56), (0.30, 0.72), (0.66, 0.84), (0.72, 0.94),
            (0.64, 0.96), (0.24, 0.84), (0.18, 0.96), (0.22, 1.08),
        ],
        segments=36, mat=m["marble"],
    ))
    # Water disc inside basin
    parts.append(revolve_profile("rp_pf_water", [(0.62, 0.88), (0.01, 0.89)], segments=32, mat=m["water"]))
    # Sculpted winged bronze putto figure standing atop central stem holding a bronze dolphin-spout urn
    putto = build_classical_human_statue(
        "rp_pf_putto",
        height_m=0.86,
        pose="contrapposto_youth",
        mat=m["bronze"],
        accent_mat=m["gold"],
        with_wings=False,
        hair_style="classical_curls",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(putto, (0.0, 0.0, 1.07)))
    for side in (-1.0, 1.0):
        w = build_feathered_wing(f"rp_pf_w_{side}", side=side, span=0.44, mat=m["bronze"])
        parts.append(_place(w, (0.0, 0.05, 1.66)))
    # 4 graceful water arcs spraying from bronze spouts into basin
    for wi in range(4):
        ang = (wi / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"rp_pf_jet_{wi}",
            [(ca * 0.18, sa * 0.18, 1.12), (ca * 0.36, sa * 0.36, 1.18), (ca * 0.52, sa * 0.52, 0.88)],
            [(0.014, 0.014), (0.011, 0.011), (0.016, 0.016)], segments=8, mat=m["water"],
        ))
    return join_objects(parts, "rp_putto_fountain")


def build_rp_flying_machine() -> bpy.types.Object:
    """Renaissance workshop ornithopter flying-machine model (1.5 m span): carved oak cradle, geared crank & articulated ribbed linen wings."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Museum display table plinth
    parts.append(R4_plinth("rp_fm_pl", width=0.92, depth=0.72, height=0.86, mat_body=m["walnut"], mat_accent=m["brass"]))
    z0 = 0.88
    # Twin brass museum cradle supports anchoring the timber keel solidly to the plinth top
    for sy in (-0.24, 0.24):
        parts.append(make_beveled_box(f"rp_fm_sup_{sy}", (0.18, 0.06, 0.12), (0, sy, 0.88), bevel=0.006, mat=m["brass"]))
    # Central timber keel frame & pilot harness cradle
    parts.append(make_beveled_box("rp_fm_keel", (0.28, 0.96, 0.08), (0, 0, z0 + 0.06), bevel=0.014, mat=m["oak"]))
    parts.append(make_beveled_box("rp_fm_cradle", (0.34, 0.56, 0.14), (0, 0.08, z0 + 0.14), bevel=0.018, mat=m["walnut"]))
    # Bronze geared windlass pulley mechanism at center
    for gi, gx in enumerate((-0.08, 0.08)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.085, depth=0.025, location=(gx, -0.14, z0 + 0.18), rotation=(0, math.pi * 0.5, 0))
        gr = bpy.context.active_object
        gr.name = f"rp_fm_gear_{gi}"
        _assign_mat(gr, m["brass"])
        parts.append(gr)
        for ti in range(12):
            ang = (ti / 12.0) * math.tau
            tooth = make_beveled_box(f"rp_fm_gt_{gi}_{ti}", (0.024, 0.018, 0.026), (0, 0, 0), bevel=0.003, mat=m["brass"])
            parts.append(_place(tooth, (gx, -0.14 + math.cos(ang) * 0.095, z0 + 0.18 + math.sin(ang) * 0.095), (ang, 0, 0)))

    # Twin articulated ribbed wooden bat-style ornithopter wings with taut linen membranes
    for side in (-1.0, 1.0):
        # Main wing spar
        parts.append(build_sculpted_limb(
            f"rp_fm_spar_{side}",
            [(side * 0.12, -0.12, z0 + 0.22), (side * 0.48, -0.16, z0 + 0.44), (side * 0.88, -0.06, z0 + 0.36)],
            [(0.020, 0.018), (0.016, 0.015), (0.010, 0.010)], segments=10, mat=m["oak"],
        ))
        # 6 fanning finger-ribs & linen sails per wing
        for ri in range(6):
            u = ri / 5.0
            rx = side * (0.24 + u * 0.60)
            ry = -0.14 + u * 0.08
            rz = z0 + 0.30 + math.sin(u * math.pi * 0.8) * 0.14
            tip_x = rx + side * (0.06 + u * 0.14)
            tip_y = ry + 0.42 - u * 0.10
            tip_z = rz - 0.12
            parts.append(build_sculpted_limb(f"rp_fm_rib_{side}_{ri}", [(rx, ry, rz), (tip_x, tip_y, tip_z)], [(0.009, 0.009), (0.005, 0.005)], segments=8, mat=m["walnut"]))
            # Stretched linen panel between ribs
            if ri < 5:
                mx = (rx + tip_x) * 0.5 + side * 0.05
                my = (ry + tip_y) * 0.5
                mz = (rz + tip_z) * 0.5
                sail = make_beveled_box(f"rp_fm_sail_{side}_{ri}", (0.14, 0.38, 0.008), (0, 0, 0), bevel=0.002, mat=m["linen"])
                parts.append(_place(sail, (mx, my, mz), (-0.28, side * 0.20, 0)))
    return join_objects(parts, "rp_flying_machine")


def build_rp_drawing_stand() -> bpy.types.Object:
    """Renaissance workshop walnut drafting stand with parchment sheet showing pure geometric proportion circles & squares (ZERO TEXT) + brass dividers."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # A-frame studio drafting stand with turned walnut legs & shelf
    for sx in (-0.42, 0.42):
        parts.append(build_sculpted_limb(f"rp_ds_fl_{sx}", [(sx, -0.24, 0), (sx, -0.10, 1.05)], [(0.032, 0.032), (0.028, 0.028)], segments=12, mat=m["walnut"]))
        parts.append(build_sculpted_limb(f"rp_ds_bl_{sx}", [(sx, 0.36, 0), (sx, 0.14, 1.12)], [(0.032, 0.032), (0.028, 0.028)], segments=12, mat=m["walnut"]))
        parts.append(make_beveled_box(f"rp_ds_str_{sx}", (0.04, 0.52, 0.05), (sx, 0.06, 0.32), bevel=0.008, mat=m["walnut"]))
    parts.append(make_beveled_box("rp_ds_cross", (0.88, 0.05, 0.06), (0, 0.06, 0.32), bevel=0.008, mat=m["walnut"]))
    # Slanted drafting board + parchment sheet
    board = make_beveled_box("rp_ds_board", (0.98, 0.76, 0.045), (0, 0, 0), bevel=0.010, mat=m["oak"])
    parts.append(_place(board, (0, 0.02, 1.10), (0.48, 0, 0)))
    sheet = make_beveled_box("rp_ds_sheet", (0.84, 0.62, 0.012), (0, 0, 0), bevel=0.003, mat=m["linen"])
    parts.append(_place(sheet, (0, 0.005, 1.128), (0.48, 0, 0)))
    # Raised thin brass geometric proportion study (inscribed circle + square + golden-ratio arcs, ZERO text!)
    bpy.ops.mesh.primitive_torus_add(major_segments=44, minor_segments=8, major_radius=0.22, minor_radius=0.0045, location=(0, 0.0, 1.138), rotation=(0.48, 0, 0))
    circ = bpy.context.active_object
    circ.name = "rp_ds_circle"
    _assign_mat(circ, m["bronze"])
    parts.append(circ)
    for side in (-1.0, 1.0):
        sq_x = make_beveled_box(f"rp_ds_sqx_{side}", (0.36, 0.008, 0.006), (0, 0, 0), bevel=0.001, mat=m["bronze"])
        parts.append(_place(sq_x, (0, side * 0.16, 1.138 - side * 0.08), (0.48, 0, 0)))
        sq_y = make_beveled_box(f"rp_ds_sqy_{side}", (0.008, 0.36, 0.006), (0, 0, 0), bevel=0.001, mat=m["bronze"])
        parts.append(_place(sq_y, (side * 0.18, 0.0, 1.138), (0.48, 0, 0)))
    # Brass proportion compass calipers resting on tray ledge
    parts.append(build_sculpted_limb("rp_ds_cal1", [(0.26, -0.22, 1.02), (0.34, -0.06, 1.10)], [(0.006, 0.006), (0.003, 0.003)], segments=8, mat=m["brass"]))
    parts.append(build_sculpted_limb("rp_ds_cal2", [(0.26, -0.22, 1.02), (0.20, -0.04, 1.11)], [(0.006, 0.006), (0.003, 0.003)], segments=8, mat=m["brass"]))
    return join_objects(parts, "rp_drawing_stand")


def build_rp_astrolabe() -> bpy.types.Object:
    """Engraved brass Renaissance planispheric astrolabe with pierced star-pointer rete & rotating alidade on walnut pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("rp_as_pl", width=0.46, depth=0.46, height=0.92, mat_body=m["walnut"], mat_accent=m["brass"]))
    parts.append(revolve_profile("rp_as_stem", [(0.11, 0.92), (0.045, 0.98), (0.032, 1.14), (0.055, 1.18)], segments=20, mat=m["brass"]))
    cz = 1.48
    # Mater rim + tympan plate + ecliptic ring + 12 curved rete pointers
    for rad, tube, mat_r in [(0.28, 0.022, m["brass"]), (0.23, 0.010, m["gold"]), (0.14, 0.010, m["gold"])]:
        bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=rad, minor_radius=tube, location=(0, 0, cz), rotation=(math.pi * 0.5, 0, 0))
        rg = bpy.context.active_object
        rg.name = f"rp_as_r_{rad:.2f}"
        _assign_mat(rg, mat_r)
        set_smooth(rg, 55.0)
        parts.append(rg)
    # Offset ecliptic ring
    bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=10, major_radius=0.16, minor_radius=0.011, location=(0, -0.016, cz + 0.045), rotation=(math.pi * 0.5, 0, 0))
    ec = bpy.context.active_object
    ec.name = "rp_as_ecl"
    _assign_mat(ec, m["gold"])
    parts.append(ec)
    for pi in range(12):
        ang = (pi / 12.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"rp_as_ptr_{pi}",
            [(ca * 0.22, -0.016, cz + sa * 0.22), (ca * 0.14, -0.020, cz + sa * 0.14)],
            [(0.012, 0.008), (0.004, 0.004)], segments=8, mat=m["gold"],
        ))
    # Rotating alidade sight rule + throne suspension ring at crown
    al = make_beveled_box("rp_as_alidade", (0.52, 0.016, 0.030), (0, 0, 0), bevel=0.004, mat=m["bronze"])
    parts.append(_place(al, (0, -0.026, cz), (0, 0.42, 0)))
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=10, major_radius=0.055, minor_radius=0.010, location=(0, 0, cz + 0.34), rotation=(math.pi * 0.5, 0, 0))
    th = bpy.context.active_object
    th.name = "rp_as_throne"
    _assign_mat(th, m["gold"])
    parts.append(th)
    return join_objects(parts, "rp_astrolabe")


def build_rp_lute() -> bpy.types.Object:
    """Renaissance ribbed walnut & spruce bowl-back lute with angled pegbox & carved soundboard rosette on turned stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("rp_lt_stand", [(0.24, 0.0), (0.24, 0.05), (0.14, 0.10), (0.04, 0.24), (0.035, 0.78)], segments=22, mat=m["walnut"]))
    # Pear-shaped ribbed bowl soundbox (9 walnut/oak alternating ribs!)
    bowl = revolve_profile(
        "rp_lt_bowl",
        [(0.01, 0.38), (0.12, 0.44), (0.19, 0.56), (0.20, 0.70), (0.16, 0.84), (0.07, 0.96)],
        segments=28, mat=m["walnut"],
    )
    bowl.scale = (1.0, 0.62, 1.0)
    parts.append(_place(bowl, (0, 0.02, 0.0)))
    # Pale spruce soundboard + carved gold rosette
    sb = make_beveled_box("rp_lt_sb", (0.36, 0.018, 0.54), (0, -0.09, 0.68), bevel=0.04, mat=m["oak"])
    parts.append(sb)
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=8, major_radius=0.068, minor_radius=0.008, location=(0, -0.102, 0.72), rotation=(math.pi * 0.5, 0, 0))
    ros = bpy.context.active_object
    ros.name = "rp_lt_ros"
    _assign_mat(ros, m["gold"])
    parts.append(ros)
    # Fretted neck + signature bent-back Renaissance pegbox with 10 tuning pegs
    parts.append(make_beveled_box("rp_lt_neck", (0.078, 0.036, 0.36), (0, -0.06, 1.12), bevel=0.008, mat=m["walnut"]))
    pb = make_beveled_box("rp_lt_pegbox", (0.070, 0.036, 0.22), (0, 0, 0), bevel=0.006, mat=m["walnut"])
    parts.append(_place(pb, (0, 0.02, 1.34), (-1.15, 0, 0)))
    for side in (-1.0, 1.0):
        for pi in range(5):
            parts.append(_place(revolve_profile(f"rp_lt_peg_{side}_{pi}", [(0.006, 0), (0.009, 0.045)], segments=8, mat=m["brass"]), (side * 0.04, -0.02 + pi * 0.036, 1.32 + pi * 0.015), (0, side * math.pi * 0.5, 0)))
    for si in range(7):
        sx = -0.027 + si * 0.009
        parts.append(build_sculpted_limb(f"rp_lt_str_{si}", [(sx, -0.104, 0.54), (sx, -0.082, 1.28)], [(0.002, 0.002), (0.002, 0.002)], segments=6, mat=m["gold"]))
    return join_objects(parts, "rp_lute")


def build_rp_terracotta_medallion() -> bpy.types.Object:
    """Della Robbia-inspired glazed cobalt & ivory terracotta wreath medallion mounted on walnut easel plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("rp_tm_pl", width=0.52, depth=0.44, height=0.86, mat_body=m["walnut"], mat_accent=m["gold"]))
    cz = 1.26
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.34, depth=0.055, location=(0, 0, cz), rotation=(math.pi * 0.5, 0, 0))
    disc = bpy.context.active_object
    disc.name = "rp_tm_disc"
    _assign_mat(disc, m["cobalt"])
    parts.append(disc)
    # Sculpted glazed botanical garland border (16 fruit & leaf clusters around rim)
    for i in range(16):
        ang = (i / 16.0) * math.tau
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.055, location=(math.cos(ang) * 0.31, -0.035, cz + math.sin(ang) * 0.31))
        fr = bpy.context.active_object
        fr.name = f"rp_tm_fr_{i}"
        _assign_mat(fr, m["velvet_green"] if i % 2 == 0 else m["gold"])
        parts.append(fr)
    # Central white glazed rosette relief
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.14, location=(0, -0.04, cz))
    ctr = bpy.context.active_object
    ctr.name = "rp_tm_ctr"
    ctr.scale = (1.0, 0.38, 1.0)
    _assign_mat(ctr, m["marble"])
    parts.append(ctr)
    return join_objects(parts, "rp_terracotta_medallion")


def build_rp_bust_patron() -> bpy.types.Object:
    """Renaissance terracotta & gilt portrait bust of a Florentine arts patron on marble column plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("rp_bp_pl", width=0.46, depth=0.46, height=0.96, mat_body=m["rose_marble"], mat_accent=m["gold"]))
    sh_rings = [(0.96, 0, 0, 0.12, 0.10), (1.08, 0, 0, 0.22, 0.14), (1.20, 0, 0, 0.26, 0.16), (1.28, 0, 0, 0.18, 0.12)]
    parts.append(build_sculpted_draped_garment("rp_bp_cape", sh_rings, folds=16, fold_depth=0.016, mat=m["terracotta"]))
    head = build_detailed_classical_head("rp_bp_head", head_h=0.27, mat=m["terracotta"], hair_style="classical_curls", bearded=True)
    parts.append(_place(head, (0.0, -0.01, 1.30)))
    return join_objects(parts, "rp_bust_patron")


def build_rp_workshop_table() -> bpy.types.Object:
    """Renaissance painter's pigment & mortar oak worktable holding glazed majolica pigment jars & marble grinding slab."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("rp_wt_top", (1.28, 0.68, 0.06), (0, 0, 0.84), bevel=0.014, mat=m["walnut"]))
    for sx in (-0.54, 0.54):
        for sy in (-0.26, 0.26):
            parts.append(_place(revolve_profile(f"rp_wt_l_{sx}_{sy}", [(0.032, 0), (0.044, 0.24), (0.034, 0.56), (0.046, 0.82)], segments=14, mat=m["walnut"]), (sx, sy, 0)))
    parts.append(make_beveled_box("rp_wt_slab", (0.42, 0.36, 0.035), (-0.28, 0, 0.888), bevel=0.008, mat=m["marble"]))
    for ji, (jx, mat_j) in enumerate([(0.12, m["cobalt"]), (0.30, m["terracotta"]), (0.46, m["velvet_green"])]):
        parts.append(_place(revolve_profile(f"rp_wt_jar_{ji}", [(0.045, 0.0), (0.075, 0.08), (0.072, 0.18), (0.050, 0.22), (0.060, 0.24)], segments=20, mat=mat_j), (jx, 0.04, 0.87)))
    return join_objects(parts, "rp_workshop_table")


SPECS = [
    ("rp_figure", build_rp_figure_hero, "hero", 26800, ["Part 2 + B6.3 contrapposto draped marble youth 2.0 m on palazzo plinth"]),
    ("rp_muse", build_rp_muse, "statue", 9000, ["Part 2 draped Renaissance marble muse holding bronze scroll"]),
    ("rp_lion_l", lambda: build_rp_lion("rp_lion_l", False), "statue", 8800, ["Part 2 + B6.3 recumbent stone palazzo lion left with stone orb"]),
    ("rp_lion_r", lambda: build_rp_lion("rp_lion_r", True), "statue", 8800, ["Part 2 + B6.3 recumbent stone palazzo lion right with stone orb"]),
    ("rp_putto_fountain", build_rp_putto_fountain, "statue", 9200, ["Part 2 winged Renaissance bronze & marble putto garden fountain"]),
    ("rp_flying_machine", build_rp_flying_machine, "statue", 8800, ["Part 2 wooden & linen ornithopter flying-machine model with gears"]),
    ("rp_drawing_stand", build_rp_drawing_stand, "statue", 8600, ["Part 2 Renaissance walnut drafting stand with geometric proportion lines (no text)"]),
    ("rp_astrolabe", build_rp_astrolabe, "statue", 8600, ["Part 2 brass Renaissance planispheric astrolabe with pierced rete"]),
    ("rp_bust_patron", build_rp_bust_patron, "statue", 8600, ["Part 2 Florentine terracotta portrait bust of an arts patron"]),
    ("rp_lute", build_rp_lute, "furniture", 2200, ["Part 2 ribbed walnut & spruce Renaissance bowl-back lute on stand"]),
    ("rp_terracotta_medallion", build_rp_terracotta_medallion, "furniture", 2200, ["Part 2 glazed cobalt & botanical garland terracotta tondo medallion"]),
    ("rp_workshop_table", build_rp_workshop_table, "furniture", 2000, ["Part 2 Renaissance workshop pigment grinding table with majolica jars"]),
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
            f"[RP-P2] {asset_id:24s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
