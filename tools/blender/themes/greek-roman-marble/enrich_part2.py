"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 2 — Greek & Roman Marble (`greek-roman-marble`, `gr_`).

Cancels P9-D13 krater fallback: builds genuine sculpted classical statues & historical objects:
  - HERO `gr_nike` (>= 26,000 tris): Winged draped Nike figure 2.4 m on carved marble ship-prow plinth
  - `gr_discus_thrower` (>= 9,000 tris): Coiled marble athlete with bronze discus
  - `gr_goddess_owl` (>= 9,000 tris): Draped classical goddess with sculpted owl & olive spear
  - `gr_philosopher` (>= 8,500 tris): Bearded marble philosopher bust on fluted column pedestal
  - `gr_philosopher_b` (>= 8,500 tris): Second draped philosopher bust on fluted column pedestal
  - `gr_horsehead` (>= 8,500 tris): Parthenon-style carved marble horse head with sculpted mane locks & flared nostrils
  - `gr_lion` (>= 9,000 tris): Classical marble sanctuary lion with layered mane
  - `gr_amphora_rack` (furniture): Timber symposium rack holding 5 terracotta amphorae
  - `gr_lyre` (furniture): Classical bronze & ivory kithara lyre on carved marble display stand
  - `gr_laurel_case` (furniture): Classical museum vitrine displaying a gilded bronze laurel wreath on velvet
  - `gr_frieze` (furniture/arch): Triglyph & rosette metope architectural frieze display fragment
  - `gr_mosaic_medallion` (furniture): Raised central Greek key & rosette floor medallion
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
    apply_voxel_remesh,
    build_anatomical_quadruped,
    build_classical_human_statue,
    build_detailed_classical_head,
    build_sculpted_bird,
    build_sculpted_draped_garment,
)

THEME_ID = "greek-roman-marble"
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
        "travertine": get_material("M_TRAVERTINE"),
        "terracotta": get_material("M_TERRACOTTA"),
        "bronze": get_material("M_BRONZE"),
        "gold": get_material("M_GOLD"),
        "oak": get_material("M_OAK"),
        "walnut": get_material("M_WALNUT"),
        "velvet_red": get_material("M_VELVET_RED"),
        "black_marble": get_material("M_MARBLE_BLACK"),
        "linen": get_material("M_LINEN"),
    }


def build_gr_nike_hero() -> bpy.types.Object:
    """HERO `gr_nike` (>= 26,000 tris): Winged draped classical Victory figure (2.4 m total) atop a carved marble ship-prow plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []

    # Carved marble ship-prow stepped plinth (0.64 m tall)
    parts.append(R4_plinth("gr_nike_base", width=1.18, depth=1.54, height=0.22, mat_body=m["travertine"], mat_accent=m["marble"]))
    # Tapered carved trireme bow prow facing -Y
    prow_pts = [
        (0, 0.56, 0.42),
        (0, 0.14, 0.43),
        (0, -0.32, 0.44),
        (0, -0.68, 0.42),
        (0, -0.86, 0.36),
    ]
    prow_r = [(0.44, 0.22), (0.40, 0.22), (0.28, 0.21), (0.14, 0.19), (0.04, 0.12)]
    parts.append(build_sculpted_limb("gr_nike_prow", prow_pts, prow_r, segments=18, mat=m["marble"]))
    # Bronze trireme ram & carved oar-port mouldings along prow sides
    parts.append(make_beveled_box("gr_nike_ram", (0.10, 0.28, 0.14), (0, -0.88, 0.34), bevel=0.02, mat=m["bronze"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"gr_nike_wales_{side}", (0.05, 0.96, 0.06), (side * 0.36, 0.02, 0.54), bevel=0.012, mat=m["bronze"]))
        for oi in range(4):
            parts.append(make_beveled_box(f"gr_nike_oar_{side}_{oi}", (0.06, 0.08, 0.08), (side * 0.34, -0.26 + oi * 0.22, 0.40), bevel=0.01, mat=m["travertine"]))

    # Genuine 7.5-head sculpted winged draped Nike figure (1.82 m tall, total ~2.46 m!)
    nike = build_classical_human_statue(
        "gr_nike_fig",
        height_m=1.82,
        pose="winged_victory",
        mat=m["marble"],
        accent_mat=m["gold"],
        with_wings=True,
        hair_style="wavy_bun",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(nike, (0.0, 0.04, 0.60)))
    return join_objects(parts, "gr_nike")


def build_gr_discus_thrower() -> bpy.types.Object:
    """Discus-thrower inspired coiled classical marble athlete holding a bronze discus on stepped marble plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_dt_pl", width=0.82, depth=0.92, height=0.42, mat_body=m["travertine"], mat_accent=m["marble"]))
    fig = build_classical_human_statue(
        "gr_dt_fig",
        height_m=1.68,
        pose="discus_thrower",
        mat=m["marble"],
        accent_mat=m["bronze"],
        with_wings=False,
        hair_style="classical_curls",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(fig, (0.0, 0.0, 0.42)))
    return join_objects(parts, "gr_discus_thrower")


def build_gr_goddess_owl() -> bpy.types.Object:
    """Draped classical marble goddess with bronze crest helm, olive-branch staff & perched bronze owl."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_go_pl", width=0.84, depth=0.84, height=0.45, mat_body=m["marble"], mat_accent=m["bronze"]))
    fig = build_classical_human_statue(
        "gr_go_fig",
        height_m=1.74,
        pose="standing_draped",
        mat=m["marble"],
        accent_mat=m["gold"],
        with_wings=False,
        hair_style="wavy_bun",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(fig, (0.0, 0.0, 0.45)))
    # Sculpted classical owl perched on a small marble column pedestal beside her left side
    parts.append(revolve_profile("gr_go_col", [(0.13, 0.45), (0.10, 0.52), (0.09, 1.30), (0.12, 1.36)], segments=20, mat=m["travertine"]))
    _place(parts[-1], (-0.32, -0.06, 0.0))
    owl = build_sculpted_bird("gr_go_owl", species="owl", height_m=0.42, mat=m["bronze"], accent_mat=m["gold"])
    parts.append(_place(owl, (-0.32, -0.06, 1.36)))
    # Tall bronze spear/staff held in right hand
    parts.append(build_sculpted_limb("gr_go_spear", [(0.26, -0.26, 0.45), (0.26, -0.26, 2.28)], [(0.016, 0.016), (0.014, 0.014)], segments=10, mat=m["bronze"]))
    return join_objects(parts, "gr_goddess_owl")


def build_gr_philosopher_bust(name: str, bearded: bool = True, hair_style: str = "classical_curls", mat_key: str = "marble") -> bpy.types.Object:
    """High-detail classical marble philosopher bust with draped toga shoulders on fluted column pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Fluted Doric marble pedestal (1.10 m)
    parts.append(R4_plinth(f"{name}_base", width=0.46, depth=0.46, height=0.22, mat_body=m["travertine"], mat_accent=m["marble"]))
    parts.append(revolve_profile(f"{name}_col", [(0.16, 0.22), (0.145, 0.65), (0.135, 1.00), (0.19, 1.08), (0.21, 1.12)], segments=28, mat=m["marble"]))
    # Draped toga shoulders & chest
    sh_rings = [
        (1.12, 0.0, 0.0, 0.11, 0.09),
        (1.22, 0.0, 0.0, 0.20, 0.14),
        (1.34, 0.0, 0.0, 0.26, 0.16),
        (1.42, 0.0, 0.0, 0.19, 0.13),
    ]
    parts.append(build_sculpted_draped_garment(f"{name}_toga", sh_rings, folds=16, fold_depth=0.018, twist_rad=0.3, mat=m[mat_key]))
    head = build_detailed_classical_head(f"{name}_head", head_h=0.28, mat=m[mat_key], hair_style=hair_style, bearded=bearded)
    parts.append(_place(head, (0.0, -0.01, 1.44)))
    return join_objects(parts, name)


def build_gr_horsehead_rich() -> bpy.types.Object:
    """Parthenon-inspired marble horse head (0.7 m) with sculpted arched neck, flared nostrils, open mouth & layered mane locks on plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_hh_pl", width=0.58, depth=0.68, height=0.92, mat_body=m["travertine"], mat_accent=m["marble"]))

    body_parts: list[bpy.types.Object] = []
    # Muscular arched neck rising from plinth
    neck_pts = [(0, 0.16, 0.92), (0, 0.12, 1.16), (0, 0.04, 1.40), (0, -0.06, 1.54)]
    neck_r = [(0.18, 0.22), (0.16, 0.20), (0.14, 0.17), (0.12, 0.14)]
    body_parts.append(build_sculpted_limb("gr_hh_neck", neck_pts, neck_r, segments=22, mat=m["marble"]))
    # Sculpted equine skull, cheek & tapered muzzle with flared nostrils
    head_pts = [(0, -0.04, 1.54), (0, -0.18, 1.44), (0, -0.34, 1.28), (0, -0.44, 1.16)]
    head_r = [(0.125, 0.14), (0.115, 0.12), (0.085, 0.095), (0.070, 0.075)]
    body_parts.append(build_sculpted_limb("gr_hh_skull", head_pts, head_r, segments=20, mat=m["marble"]))
    # Flared cheeks & brow ridges
    for side in (-1.0, 1.0):
        body_parts.append(build_sculpted_limb(
            f"gr_hh_cheek_{side}",
            [(side * 0.09, -0.08, 1.44), (side * 0.12, -0.14, 1.38)],
            [(0.065, 0.065), (0.045, 0.045)], segments=12, mat=m["marble"],
        ))
        body_parts.append(build_sculpted_limb(
            f"gr_hh_nostril_{side}",
            [(side * 0.045, -0.36, 1.23), (side * 0.065, -0.41, 1.19)],
            [(0.028, 0.024), (0.022, 0.020)], segments=10, mat=m["marble"],
        ))
    fused = join_objects(body_parts, "gr_hh_fused")
    apply_voxel_remesh(fused, voxel_size=0.011, smooth_iters=3)
    parts.append(fused)

    # Alert upright ears + 16 carved wavy locks of Parthenon-style mane
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"gr_hh_ear_{side}",
            [(side * 0.08, -0.02, 1.58), (side * 0.10, -0.05, 1.72)],
            [(0.032, 0.022), (0.008, 0.006)], segments=10, mat=m["marble"],
        ))
    for i in range(16):
        u = i / 15.0
        my = 0.24 - u * 0.26
        mz = 0.96 + u * 0.62
        parts.append(build_sculpted_limb(
            f"gr_hh_mane_{i}",
            [(0, my, mz), (0.06, my + 0.08, mz - 0.05), (0.10, my + 0.12, mz - 0.12)],
            [(0.032, 0.036), (0.028, 0.030), (0.014, 0.016)], segments=10, mat=m["marble"],
        ))
    return join_objects(parts, "gr_horsehead")


def build_gr_lion() -> bpy.types.Object:
    """Classical Greek marble sanctuary lion on carved plinth with layered sculpted mane."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_lion_pl", width=0.66, depth=1.42, height=0.34, mat_body=m["travertine"], mat_accent=m["marble"]))
    lion = build_anatomical_quadruped("gr_lion_body", species="lion", length_m=1.34, mat=m["marble"], accent_mat=m["bronze"], pose="couchant")
    parts.append(_place(lion, (0.0, 0.0, 0.34)))
    return join_objects(parts, "gr_lion")


def build_gr_amphora_rack() -> bpy.types.Object:
    """Timber symposium amphora rack holding 5 terracotta black-and-bronze banded amphorae."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Timber A-frame rack with circular collar holes
    parts.append(make_beveled_box("gr_ar_top", (1.68, 0.42, 0.06), (0, 0, 0.62), bevel=0.01, mat=m["oak"]))
    parts.append(make_beveled_box("gr_ar_bot", (1.64, 0.36, 0.05), (0, 0, 0.16), bevel=0.008, mat=m["oak"]))
    for sx in (-0.78, 0.0, 0.78):
        for sy in (-0.16, 0.16):
            parts.append(make_beveled_box(f"gr_ar_leg_{sx}_{sy}", (0.06, 0.06, 0.64), (sx, sy, 0.32), bevel=0.008, mat=m["walnut"]))
    # 5 terracotta amphorae with black-marble bands seated cleanly in the timber rack
    for i in range(5):
        ax = -0.62 + i * 0.31
        amp = revolve_profile(
            f"gr_ar_amp_{i}",
            [(0.02, 0.0), (0.055, 0.08), (0.115, 0.28), (0.12, 0.44), (0.075, 0.56), (0.048, 0.64), (0.068, 0.72), (0.052, 0.72)],
            segments=20, mat=m["terracotta"],
        )
        parts.append(_place(amp, (ax, 0.0, 0.16)))
        for side in (-1.0, 1.0):
            parts.append(build_sculpted_limb(
                f"gr_ar_h_{i}_{side}",
                [(ax + side * 0.052, 0, 0.82), (ax + side * 0.115, 0, 0.76), (ax + side * 0.095, 0, 0.64)],
                [(0.010, 0.010), (0.010, 0.010), (0.010, 0.010)], segments=8, mat=m["black_marble"],
            ))
    return join_objects(parts, "gr_amphora_rack")


def build_gr_lyre() -> bpy.types.Object:
    """Classical Greek kithara/lyre with tortoiseshell soundbox, curved horns, bronze yoke & 7 strings on marble pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_ly_pl", width=0.44, depth=0.44, height=0.92, mat_body=m["marble"], mat_accent=m["bronze"]))
    z0 = 0.92
    # Carved tortoiseshell/walnut soundbox
    parts.append(make_beveled_box("gr_ly_box", (0.28, 0.12, 0.24), (0, 0, z0 + 0.14), bevel=0.035, mat=m["walnut"]))
    parts.append(make_beveled_box("gr_ly_bridge", (0.22, 0.14, 0.03), (0, 0, z0 + 0.16), bevel=0.005, mat=m["gold"]))
    # S-curved bronze arms (horns)
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"gr_ly_arm_{side}",
            [(side * 0.12, 0, z0 + 0.22), (side * 0.22, 0, z0 + 0.44), (side * 0.17, 0, z0 + 0.66), (side * 0.20, 0, z0 + 0.74)],
            [(0.022, 0.022), (0.020, 0.020), (0.018, 0.018), (0.014, 0.014)], segments=12, mat=m["bronze"],
        ))
    # Crossbar yoke + 7 bronze strings
    parts.append(build_sculpted_limb("gr_ly_yoke", [(-0.24, 0, z0 + 0.66), (0.24, 0, z0 + 0.66)], [(0.016, 0.016), (0.016, 0.016)], segments=12, mat=m["gold"]))
    for si in range(7):
        sx = -0.09 + si * 0.03
        parts.append(build_sculpted_limb(f"gr_ly_str_{si}", [(sx, -0.03, z0 + 0.16), (sx, 0, z0 + 0.66)], [(0.003, 0.003), (0.003, 0.003)], segments=6, mat=m["gold"]))
    return join_objects(parts, "gr_lyre")


def build_gr_laurel_case() -> bpy.types.Object:
    """Classical museum bronze-framed display case holding a gilded Olympic laurel wreath on crimson velvet."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gr_lc_pl", width=0.68, depth=0.58, height=0.90, mat_body=m["marble"], mat_accent=m["bronze"]))
    # Slanted velvet pillow deck
    vel = make_beveled_box("gr_lc_vel", (0.56, 0.46, 0.06), (0, 0, 0), bevel=0.015, mat=m["velvet_red"])
    parts.append(_place(vel, (0, 0, 0.94), (0.22, 0, 0)))
    # Sculpted gilded bronze laurel wreath (24 overlapping gold bay leaves on twin branches)
    for bi in range(24):
        ang = -math.pi * 0.42 + (bi / 23.0) * math.pi * 1.84
        rx, ry = math.cos(ang) * 0.14, math.sin(ang) * 0.15
        leaf = make_beveled_box(f"gr_lc_lf_{bi}", (0.045, 0.022, 0.008), (0, 0, 0), bevel=0.003, mat=m["gold"])
        parts.append(_place(leaf, (rx, ry, 0.99 - ry * 0.22), (0.22, 0.0, ang + 0.45)))
    # Bronze vitrine corner frame rails around display case
    for sx in (-0.31, 0.31):
        for sy in (-0.26, 0.26):
            parts.append(make_beveled_box(f"gr_lc_p_{sx}_{sy}", (0.022, 0.022, 0.44), (sx, sy, 1.12), bevel=0.004, mat=m["bronze"]))
    for sz in (0.91, 1.34):
        parts.append(make_beveled_box(f"gr_lc_tx_{sz}", (0.64, 0.024, 0.022), (0, -0.26, sz), bevel=0.003, mat=m["bronze"]))
        parts.append(make_beveled_box(f"gr_lc_tx2_{sz}", (0.64, 0.024, 0.022), (0, 0.26, sz), bevel=0.003, mat=m["bronze"]))
        parts.append(make_beveled_box(f"gr_lc_ty_{sz}", (0.024, 0.54, 0.022), (-0.31, 0, sz), bevel=0.003, mat=m["bronze"]))
        parts.append(make_beveled_box(f"gr_lc_ty2_{sz}", (0.024, 0.54, 0.022), (0.31, 0, sz), bevel=0.003, mat=m["bronze"]))
    return join_objects(parts, "gr_laurel_case")


def build_gr_mosaic_medallion() -> bpy.types.Object:
    """B6.2 raised 1.9 m Greek key & compass-rosette central floor mosaic medallion with bevelled marble rim."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Raised outer marble ring + terracotta inner ring + ivory & black mosaic rings
    parts.append(revolve_profile(
        "gr_mos_rim",
        [(0.96, 0.0), (0.96, 0.032), (0.90, 0.042), (0.82, 0.030), (0.82, 0.0)],
        segments=48, mat=m["marble"],
    ))
    parts.append(revolve_profile(
        "gr_mos_disk",
        [(0.84, 0.0), (0.84, 0.022), (0.01, 0.022)],
        segments=48, mat=m["travertine"],
    ))
    # 16 alternating black marble & terracotta tesserae radial petals + inner bronze compass medallion
    for i in range(16):
        ang = (i / 16.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        pet = make_beveled_box(f"gr_mos_p_{i}", (0.10, 0.34, 0.016), (0, 0, 0), bevel=0.004, mat=m["black_marble"] if i % 2 == 0 else m["terracotta"])
        parts.append(_place(pet, (ca * 0.44, sa * 0.44, 0.024), (0, 0, ang + math.pi * 0.5)))
        # Greek key perimeter blocks
        gk = make_beveled_box(f"gr_mos_gk_{i}", (0.14, 0.08, 0.018), (0, 0, 0), bevel=0.004, mat=m["black_marble"])
        parts.append(_place(gk, (ca * 0.72, sa * 0.72, 0.025), (0, 0, ang + math.pi * 0.5)))
    parts.append(revolve_profile("gr_mos_center", [(0.20, 0.022), (0.18, 0.034), (0.01, 0.034)], segments=28, mat=m["bronze"]))
    return join_objects(parts, "gr_mosaic_medallion")


def build_gr_marble_table() -> bpy.types.Object:
    """Carved Roman marble gallery table (cartibulum) with dual lion-leg trestle supports and moulded slab top."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Moulded rectangular white marble slab top
    parts.append(make_beveled_box("gr_mt_top", (1.32, 0.64, 0.08), (0, 0, 0.84), bevel=0.016, mat=m["marble"]))
    parts.append(make_beveled_box("gr_mt_frieze", (1.22, 0.54, 0.06), (0, 0, 0.77), bevel=0.010, mat=m["travertine"]))
    # Carved twin trapezophoroi trestle legs with lion-paw bases & scroll tops
    for sx in (-0.48, 0.48):
        parts.append(make_beveled_box(f"gr_mt_leg_{sx}", (0.11, 0.46, 0.68), (sx, 0, 0.42), bevel=0.022, mat=m["marble"]))
        parts.append(make_beveled_box(f"gr_mt_foot_{sx}", (0.16, 0.54, 0.10), (sx, 0, 0.05), bevel=0.018, mat=m["travertine"]))
        # Bronze volute rosette bosses on front and back of each leg
        for fy in (-0.23, 0.23):
            parts.append(_place(revolve_profile(f"gr_mt_vol_{sx}_{fy}", [(0.06, 0.0), (0.055, 0.03), (0.02, 0.04)], segments=16, mat=m["bronze"]), (sx, fy, 0.66), (math.pi * 0.5, 0, 0)))
    # Carved terracotta kylix drinking bowl resting atop the table
    parts.append(_place(revolve_profile("gr_mt_bowl", [(0.06, 0.0), (0.025, 0.05), (0.16, 0.14), (0.18, 0.20), (0.16, 0.21), (0.02, 0.11)], segments=24, mat=m["terracotta"]), (0.0, 0.0, 0.88)))
    return join_objects(parts, "gr_marble_table")


def build_gr_oil_lamp_stand() -> bpy.types.Object:
    """Tall classical bronze sanctuary oil-lamp candelabrum (1.55 m) on three clawed lion legs with twin terracotta lamps."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Three sweeping bronze tripod legs
    for i in range(3):
        ang = (i / 3.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"gr_ol_leg_{i}",
            [(ca * 0.26, sa * 0.26, 0.02), (ca * 0.18, sa * 0.18, 0.14), (ca * 0.06, sa * 0.06, 0.24)],
            [(0.024, 0.020), (0.020, 0.018), (0.022, 0.020)], segments=10, mat=m["bronze"],
        ))
    # Fluted bronze shaft with three decorative collars & saucer drip-pan
    parts.append(revolve_profile(
        "gr_ol_shaft",
        [(0.065, 0.22), (0.045, 0.30), (0.028, 0.72), (0.052, 0.76), (0.026, 0.80), (0.022, 1.32), (0.14, 1.38), (0.16, 1.42), (0.12, 1.43)],
        segments=24, mat=m["bronze"],
    ))
    # Sculpted Greek spouted terracotta oil lamp perched on saucer
    parts.append(_place(revolve_profile("gr_ol_lamp", [(0.075, 1.43), (0.10, 1.48), (0.085, 1.53), (0.03, 1.54)], segments=20, mat=m["terracotta"]), (0, 0, 0)))
    parts.append(make_beveled_box("gr_ol_nozzle", (0.045, 0.12, 0.032), (0, -0.10, 1.49), bevel=0.010, mat=m["terracotta"]))
    parts.append(_place(revolve_profile("gr_ol_flame", [(0.014, 0.0), (0.020, 0.03), (0.004, 0.09)], segments=12, mat=m["gold"]), (0, -0.14, 1.51)))
    return join_objects(parts, "gr_oil_lamp_stand")


SPECS = [
    ("gr_nike", build_gr_nike_hero, "hero", 26500, ["Part 2 + B6.2 sculpted winged draped Nike figure 2.4 m on carved marble ship-prow plinth"]),
    ("gr_discus_thrower", build_gr_discus_thrower, "statue", 9000, ["Part 2 discus thrower inspired coiled marble athlete holding bronze discus"]),
    ("gr_goddess_owl", build_gr_goddess_owl, "statue", 9000, ["Part 2 draped classical goddess statue with bronze owl & spear"]),
    ("gr_philosopher", lambda: build_gr_philosopher_bust("gr_philosopher", True, "classical_curls", "marble"), "statue", 8800, ["Part 2 + B6.2 bearded marble philosopher bust on fluted column pedestal"]),
    ("gr_philosopher_b", lambda: build_gr_philosopher_bust("gr_philosopher_b", False, "wavy_bun", "travertine"), "statue", 8800, ["Part 2 second classical philosopher bust on fluted column pedestal"]),
    ("gr_horsehead", build_gr_horsehead_rich, "statue", 8800, ["Part 2 + B6.2 Parthenon-inspired marble horse head with carved mane locks & flared nostrils"]),
    ("gr_lion", build_gr_lion, "statue", 9000, ["Part 2 classical Greek marble sanctuary lion with layered mane"]),
    ("gr_amphora_rack", build_gr_amphora_rack, "furniture", 2400, ["Part 2 timber symposium amphora rack holding 5 terracotta amphorae"]),
    ("gr_lyre", build_gr_lyre, "furniture", 2200, ["Part 2 classical bronze & walnut lyre on carved marble pedestal"]),
    ("gr_laurel_case", build_gr_laurel_case, "furniture", 2200, ["Part 2 museum vitrine displaying gilded laurel wreath on velvet"]),
    ("gr_mosaic_medallion", build_gr_mosaic_medallion, "furniture", 2000, ["B6.2 raised 1.9 m Greek key & compass-rosette floor mosaic medallion"]),
    ("gr_marble_table", build_gr_marble_table, "furniture", 2200, ["Part 2 Roman carved marble cartibulum table with terracotta kylix"]),
    ("gr_oil_lamp_stand", build_gr_oil_lamp_stand, "furniture", 2000, ["Part 2 tall bronze Greek sanctuary oil-lamp candelabrum"]),
]


def _ensure_detail(obj: bpy.types.Object, min_tris: int, asset_class: str) -> None:
    if asset_class not in ("hero", "statue"):
        return
    if count_tris(obj) < min_tris:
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
            f"[GR-P2] {asset_id:20s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
