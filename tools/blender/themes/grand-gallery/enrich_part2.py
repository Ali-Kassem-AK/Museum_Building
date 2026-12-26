"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 4 — Grand Classic Gallery (`grand-gallery`, `gg_`).

Cancels P9-D13 Medici urn fallback: builds genuine 7.5-head sculpted classical statues & salon heritage objects:
  - HERO `gg_figure` (>= 26,500 tris): Standing draped marble woman holding a gilded laurel wreath (1.9 m on 0.6 m R4 plinth)
  - `gg_scholar` (>= 9,000 tris): Seated marble scholar reading an open book on carved bench
  - `gg_bust_a` (>= 8,800 tris): Classical draped marble portrait bust on fluted pedestal
  - `gg_bust_b` (>= 8,800 tris): Bearded neoclassical scholar bust on fluted pedestal
  - `gg_hound` (>= 8,800 tris): Sculpted white marble gallery hound on stepped plinth
  - `gg_horse_rider` (>= 10,000 tris): Bronze equestrian statue (horse & rider) on walnut/marble plinth
  - `gg_globe` (>= 8,800 tris): Monumental 18th-century brass-meridian salon globe on turned walnut stand
  - `gg_medal_case` (>= 8,600 tris): Mahogany & brass vitrine displaying 12 collector medals on red velvet
  - `gg_console_table`, `gg_easel`, `gg_candelabra`, `gg_catalog_lectern` (furniture)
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
    build_sculpted_draped_garment,
)

THEME_ID = "grand-gallery"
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
        "black_marble": get_material("M_MARBLE_BLACK"),
        "rose_marble": get_material("M_MARBLE_ROSE"),
        "gold": get_material("M_GOLD"),
        "brass": get_material("M_BRASS"),
        "bronze": get_material("M_BRONZE"),
        "walnut": get_material("M_WALNUT"),
        "oak": get_material("M_OAK"),
        "velvet_red": get_material("M_VELVET_RED"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "linen": get_material("M_LINEN"),
        "sage": get_material("M_PLASTER", base_hex="#5E6B5C", cache_suffix="gg_sage"),
    }


def build_gg_figure_hero() -> bpy.types.Object:
    """HERO `gg_figure` (>= 26,500 tris): Standing draped marble woman (1.9 m) holding a gilded laurel wreath on a 0.6 m stepped R4 plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # 0.60 m stepped marble & gilt R4 pedestal
    parts.append(R4_plinth("gg_fig_pl", width=0.92, depth=0.92, height=0.60, mat_body=m["marble"], mat_accent=m["gold"]))
    # Gilded bronze inscription tablet bezel (blank sculptural plaque, zero text)
    parts.append(make_beveled_box("gg_fig_plaque", (0.42, 0.03, 0.22), (0, -0.44, 0.30), bevel=0.008, mat=m["gold"]))

    # Genuine 7.5-head sculpted draped marble woman holding gilded laurel wreath
    woman = build_classical_human_statue(
        "gg_fig_woman",
        height_m=1.90,
        pose="standing_draped",
        mat=m["marble"],
        accent_mat=m["gold"],
        with_wings=False,
        hair_style="wavy_bun",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(woman, (0.0, 0.0, 0.595)))

    # Sculpted gilded laurel wreath (18 overlapping bay leaves) held aloft in her raised right hand
    wx, wy, wz = 0.25, -0.28, 2.02
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.11, minor_radius=0.012, location=(wx, wy, wz), rotation=(math.pi * 0.5, 0, 0.2))
    ring = bpy.context.active_object
    ring.name = "gg_fig_wreath_ring"
    _assign_mat(ring, m["gold"])
    set_smooth(ring, 55.0)
    parts.append(ring)
    for li in range(18):
        ang = (li / 18.0) * math.tau
        lf = make_beveled_box(f"gg_fig_wlf_{li}", (0.038, 0.014, 0.018), (0, 0, 0), bevel=0.004, mat=m["gold"])
        parts.append(_place(lf, (wx + math.cos(ang) * 0.115, wy, wz + math.sin(ang) * 0.115), (0, -ang, 0.2)))
    return join_objects(parts, "gg_figure")


def build_gg_scholar() -> bpy.types.Object:
    """Seated marble scholar (1.55 m total) reading an open book atop a carved neoclassical gallery bench."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gg_sch_pl", width=0.90, depth=0.96, height=0.22, mat_body=m["black_marble"], mat_accent=m["gold"]))
    # Carved marble scholar's stool
    parts.append(make_beveled_box("gg_sch_seat", (0.58, 0.52, 0.52), (0, 0.08, 0.48), bevel=0.024, mat=m["marble"]))
    scholar = build_classical_human_statue(
        "gg_sch_fig",
        height_m=1.72,
        pose="seated_scholar",
        mat=m["marble"],
        accent_mat=m["gold"],
        hair_style="classical_curls",
        bearded=True,
        voxel_remesh_body=True,
    )
    parts.append(_place(scholar, (0.0, 0.02, 0.215)))
    # Open stone folio book resting across knees
    for side in (-1.0, 1.0):
        pg = make_beveled_box(f"gg_sch_bk_{side}", (0.19, 0.26, 0.024), (0, 0, 0), bevel=0.005, mat=m["linen"])
        parts.append(_place(pg, (side * 0.095, -0.32, 0.96), (0.35, side * -0.22, 0)))
    return join_objects(parts, "gg_scholar")


def build_gg_bust(name: str, bearded: bool, hair_style: str, mat_key: str) -> bpy.types.Object:
    """Neoclassical marble gallery bust (0.6 m) on fluted pedestal (1.1 m)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth(f"{name}_b", width=0.46, depth=0.46, height=0.24, mat_body=m["black_marble"], mat_accent=m["gold"]))
    parts.append(revolve_profile(f"{name}_c", [(0.16, 0.24), (0.145, 0.68), (0.138, 1.02), (0.195, 1.08), (0.21, 1.12)], segments=28, mat=m["marble"]))
    sh_rings = [
        (1.12, 0.0, 0.0, 0.11, 0.09),
        (1.23, 0.0, 0.0, 0.21, 0.14),
        (1.35, 0.0, 0.0, 0.26, 0.16),
        (1.43, 0.0, 0.0, 0.18, 0.12),
    ]
    parts.append(build_sculpted_draped_garment(f"{name}_drape", sh_rings, folds=16, fold_depth=0.018, mat=m[mat_key]))
    head = build_detailed_classical_head(f"{name}_head", head_h=0.28, mat=m[mat_key], hair_style=hair_style, bearded=bearded)
    parts.append(_place(head, (0.0, -0.01, 1.44)))
    return join_objects(parts, name)


def build_gg_hound() -> bpy.types.Object:
    """Sculpted white marble hunting hound resting attentively on a stepped black-marble & gilt plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gg_hnd_pl", width=0.58, depth=1.08, height=0.42, mat_body=m["black_marble"], mat_accent=m["gold"]))
    hound = build_anatomical_quadruped("gg_hnd_body", species="hound", length_m=1.05, mat=m["marble"], accent_mat=m["gold"], pose="seated")
    parts.append(_place(hound, (0.0, 0.04, 0.415)))
    # Gilded bronze collar around hound's slender neck
    bpy.ops.mesh.primitive_torus_add(major_segments=26, minor_segments=10, major_radius=0.072, minor_radius=0.012, location=(0, -0.06, 0.96), rotation=(0.24, 0, 0))
    col = bpy.context.active_object
    col.name = "gg_hnd_col"
    _assign_mat(col, m["gold"])
    set_smooth(col, 50.0)
    parts.append(col)
    return join_objects(parts, "gg_hound")


def build_gg_horse_rider() -> bpy.types.Object:
    """Classical bronze equestrian statue (stallion & draped rider) on tall neoclassical marble plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gg_hr_pl", width=0.72, depth=1.42, height=0.68, mat_body=m["marble"], mat_accent=m["gold"]))
    horse = build_anatomical_quadruped("gg_hr_horse", species="horse", length_m=1.28, mat=m["bronze"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(horse, (0.0, 0.0, 0.675)))
    # Seated classical rider torso, arms, cape & detailed head atop horse's back
    rider_torso = build_sculpted_limb(
        "gg_hr_torso",
        [(0, 0.06, 1.62), (0, 0.04, 1.84), (0, 0.02, 2.04)],
        [(0.13, 0.11), (0.16, 0.12), (0.14, 0.10)], segments=18, mat=m["bronze"],
    )
    parts.append(rider_torso)
    # Flowing bronze cloak sweeping back over horse's croup
    cloak_rings = [
        (1.60, 0.0, 0.24, 0.22, 0.14),
        (1.80, 0.0, 0.16, 0.19, 0.12),
        (1.98, 0.0, 0.06, 0.16, 0.11),
    ]
    parts.append(build_sculpted_draped_garment("gg_hr_cloak", cloak_rings, folds=14, fold_depth=0.016, mat=m["bronze"]))
    # Rider legs gripping saddle flanks + arms holding reins
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"gg_hr_leg_{side}",
            [(side * 0.18, 0.04, 1.66), (side * 0.22, -0.02, 1.44), (side * 0.20, 0.04, 1.24)],
            [(0.064, 0.062), (0.052, 0.050), (0.040, 0.038)], segments=12, mat=m["bronze"],
        ))
        parts.append(build_sculpted_limb(
            f"gg_hr_arm_{side}",
            [(side * 0.16, 0.02, 1.98), (side * 0.20, -0.10, 1.82), (side * 0.10, -0.24, 1.84 if side > 0 else 1.78)],
            [(0.048, 0.046), (0.040, 0.038), (0.032, 0.030)], segments=10, mat=m["bronze"],
        ))
    rhead = build_detailed_classical_head("gg_hr_head", head_h=0.20, mat=m["bronze"], hair_style="classical_curls", bearded=False)
    parts.append(_place(rhead, (0.0, 0.0, 2.08)))
    return join_objects(parts, "gg_horse_rider")


def build_gg_globe() -> bpy.types.Object:
    """Monumental 18th-century library terrestrial globe in calibrated brass meridian ring on turned walnut tripod stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Turned walnut tripod legs + lower compass shelf
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"gg_gl_leg_{i}",
            [(ca * 0.36, sa * 0.36, 0.02), (ca * 0.28, sa * 0.28, 0.42), (ca * 0.34, sa * 0.34, 0.78)],
            [(0.030, 0.030), (0.036, 0.036), (0.028, 0.028)], segments=14, mat=m["walnut"],
        ))
    parts.append(revolve_profile("gg_gl_shelf", [(0.26, 0.26), (0.26, 0.30), (0.01, 0.30)], segments=28, mat=m["walnut"]))
    parts.append(revolve_profile("gg_gl_compass", [(0.11, 0.30), (0.11, 0.33), (0.01, 0.33)], segments=24, mat=m["brass"]))
    # Horizontal horizon ring (engraved brass & walnut)
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=14, major_radius=0.38, minor_radius=0.036, location=(0, 0, 0.80))
    hr = bpy.context.active_object
    hr.name = "gg_gl_horiz"
    hr.scale = (1.0, 1.0, 0.45)
    _assign_mat(hr, m["walnut"])
    set_smooth(hr, 50.0)
    parts.append(hr)
    # Tilted brass meridian ring
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=0.33, minor_radius=0.018, location=(0, 0, 0.84), rotation=(math.pi * 0.5, 0.41, 0))
    mer = bpy.context.active_object
    mer.name = "gg_gl_merid"
    _assign_mat(mer, m["brass"])
    set_smooth(mer, 55.0)
    parts.append(mer)
    # Sculpted globe sphere with raised brass latitude/longitude graticule bands
    bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=32, radius=0.295, location=(0, 0, 0.84))
    sp = bpy.context.active_object
    sp.name = "gg_gl_sphere"
    _assign_mat(sp, m["linen"])
    set_smooth(sp, 60.0)
    parts.append(sp)
    for gi in range(6):
        ang = (gi / 6.0) * math.pi
        bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=8, major_radius=0.298, minor_radius=0.005, location=(0, 0, 0.84), rotation=(math.pi * 0.5, 0.41, ang))
        gb = bpy.context.active_object
        gb.name = f"gg_gl_grat_{gi}"
        _assign_mat(gb, m["gold"])
        parts.append(gb)
    return join_objects(parts, "gg_globe")


def build_gg_medal_case() -> bpy.types.Object:
    """19th-century mahogany & brass museum vitrine displaying 12 collector gold & bronze medallions on crimson velvet."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Turned walnut cabriole cabinet legs & stretcher frame
    for sx in (-0.54, 0.54):
        for sy in (-0.30, 0.30):
            parts.append(revolve_profile(f"gg_mc_leg_{sx}_{sy}", [(0.022, 0.0), (0.036, 0.14), (0.026, 0.44), (0.042, 0.72), (0.036, 0.82)], segments=16, mat=m["walnut"]))
            _place(parts[-1], (sx, sy, 0.0))
    parts.append(make_beveled_box("gg_mc_tray", (1.22, 0.72, 0.10), (0, 0, 0.84), bevel=0.016, mat=m["walnut"]))
    # Sloped crimson velvet display tray
    vel = make_beveled_box("gg_mc_vel", (1.10, 0.60, 0.05), (0, 0, 0), bevel=0.012, mat=m["velvet_red"])
    parts.append(_place(vel, (0, 0, 0.91), (0.14, 0, 0)))
    # 12 sculpted circular collector medallions in 2 rows of 6 with ribbon tabs
    for row in range(2):
        for col in range(6):
            mx = -0.42 + col * 0.168
            my = -0.14 + row * 0.26
            mz = 0.945 - my * 0.14
            mmat = m["gold"] if (row + col) % 2 == 0 else m["bronze"]
            med = revolve_profile(f"gg_mc_med_{row}_{col}", [(0.050, 0.0), (0.050, 0.012), (0.038, 0.018), (0.005, 0.016)], segments=20, mat=mmat)
            parts.append(_place(med, (mx, my, mz), (0.14, 0, 0)))
            parts.append(_place(make_beveled_box(f"gg_mc_rib_{row}_{col}", (0.042, 0.06, 0.008), (0, 0, 0), bevel=0.002, mat=m["cobalt"]), (mx, my + 0.065, mz - 0.008), (0.14, 0, 0)))
    # Brass vitrine hood posts & top rail
    for sx in (-0.58, 0.58):
        for sy in (-0.33, 0.33):
            parts.append(make_beveled_box(f"gg_mc_p_{sx}_{sy}", (0.022, 0.022, 0.36), (sx, sy, 1.07), bevel=0.004, mat=m["brass"]))
    for sz in (0.90, 1.24):
        parts.append(make_beveled_box(f"gg_mc_rx1_{sz}", (1.18, 0.022, 0.022), (0, -0.33, sz), bevel=0.003, mat=m["brass"]))
        parts.append(make_beveled_box(f"gg_mc_rx2_{sz}", (1.18, 0.022, 0.022), (0, 0.33, sz), bevel=0.003, mat=m["brass"]))
        parts.append(make_beveled_box(f"gg_mc_ry1_{sz}", (0.022, 0.68, 0.022), (-0.58, 0, sz), bevel=0.003, mat=m["brass"]))
        parts.append(make_beveled_box(f"gg_mc_ry2_{sz}", (0.022, 0.68, 0.022), (0.58, 0, sz), bevel=0.003, mat=m["brass"]))
    return join_objects(parts, "gg_medal_case")


def build_gg_console_table() -> bpy.types.Object:
    """Neoclassical gilt-carved console table with veined marble top and cobalt porcelain mantle urn."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("gg_ct_top", (1.36, 0.54, 0.06), (0, 0, 0.88), bevel=0.014, mat=m["marble"]))
    parts.append(make_beveled_box("gg_ct_apron", (1.26, 0.46, 0.12), (0, 0, 0.79), bevel=0.012, mat=m["gold"]))
    for sx in (-0.56, 0.56):
        for sy in (-0.18, 0.18):
            parts.append(_place(revolve_profile(f"gg_ct_l_{sx}_{sy}", [(0.024, 0.0), (0.036, 0.16), (0.030, 0.56), (0.048, 0.74)], segments=16, mat=m["gold"]), (sx, sy, 0.0)))
    parts.append(_place(revolve_profile("gg_ct_urn", [(0.06, 0.0), (0.08, 0.05), (0.05, 0.10), (0.135, 0.24), (0.12, 0.34), (0.07, 0.38), (0.095, 0.42)], segments=24, mat=m["cobalt"]), (0.0, 0.0, 0.91)))
    return join_objects(parts, "gg_console_table")


def build_gg_easel() -> bpy.types.Object:
    """Turned walnut gallery painter's easel holding a gilded blank canvas frame."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(f"gg_es_f_{side}", [(side * 0.42, -0.18, 0.0), (side * 0.18, 0.06, 1.78)], [(0.026, 0.026), (0.024, 0.024)], segments=10, mat=m["walnut"]))
    parts.append(build_sculpted_limb("gg_es_back", [(0, 0.58, 0.0), (0, 0.08, 1.76)], [(0.026, 0.026), (0.024, 0.024)], segments=10, mat=m["walnut"]))
    parts.append(make_beveled_box("gg_es_ledge", (0.94, 0.10, 0.045), (0, -0.09, 0.76), bevel=0.008, mat=m["walnut"]))
    # Framed blank primed linen canvas resting on easel ledge
    cv = make_beveled_box("gg_es_canvas", (0.76, 0.05, 0.88), (0, 0, 0), bevel=0.010, mat=m["gold"])
    parts.append(_place(cv, (0, -0.02, 1.22), (-0.14, 0, 0)))
    li = make_beveled_box("gg_es_linen", (0.64, 0.06, 0.76), (0, 0, 0), bevel=0.004, mat=m["linen"])
    parts.append(_place(li, (0, -0.022, 1.22), (-0.14, 0, 0)))
    return join_objects(parts, "gg_easel")


def build_gg_candelabra() -> bpy.types.Object:
    """Tall gilt-bronze five-arm salon floor candelabrum (1.85 m) on marble tripod plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("gg_cd_pl", width=0.44, depth=0.44, height=0.22, mat_body=m["black_marble"], mat_accent=m["gold"]))
    parts.append(revolve_profile("gg_cd_st", [(0.14, 0.22), (0.09, 0.42), (0.045, 0.98), (0.075, 1.08), (0.036, 1.48), (0.08, 1.56)], segments=22, mat=m["gold"]))
    for ai in range(4):
        ang = (ai / 4.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"gg_cd_arm_{ai}",
            [(ca * 0.05, sa * 0.05, 1.48), (ca * 0.24, sa * 0.24, 1.44), (ca * 0.28, sa * 0.28, 1.64)],
            [(0.016, 0.016), (0.014, 0.014), (0.018, 0.018)], segments=10, mat=m["gold"],
        ))
        parts.append(_place(revolve_profile(f"gg_cd_cnd_{ai}", [(0.022, 0.0), (0.020, 0.18)], segments=12, mat=m["linen"]), (ca * 0.28, sa * 0.28, 1.64)))
    parts.append(_place(revolve_profile("gg_cd_cnd_top", [(0.024, 0.0), (0.022, 0.22)], segments=12, mat=m["linen"]), (0, 0, 1.56)))
    return join_objects(parts, "gg_candelabra")


def build_gg_catalog_lectern() -> bpy.types.Object:
    """Neoclassical walnut gallery catalogue lectern with brass lamp and open exhibition binder."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("gg_cl_base", [(0.26, 0.0), (0.26, 0.06), (0.18, 0.12), (0.065, 0.24), (0.055, 0.96), (0.12, 1.04)], segments=24, mat=m["walnut"]))
    desk = make_beveled_box("gg_cl_desk", (0.64, 0.46, 0.045), (0, 0, 0), bevel=0.010, mat=m["walnut"])
    parts.append(_place(desk, (0, 0, 1.08), (0.34, 0, 0)))
    book = make_beveled_box("gg_cl_book", (0.50, 0.34, 0.035), (0, 0, 0), bevel=0.008, mat=m["velvet_red"])
    parts.append(_place(book, (0, 0, 1.12), (0.34, 0, 0)))
    pages = make_beveled_box("gg_cl_pg", (0.46, 0.30, 0.036), (0, 0, 0), bevel=0.004, mat=m["linen"])
    parts.append(_place(pages, (0, 0, 1.132), (0.34, 0, 0)))
    return join_objects(parts, "gg_catalog_lectern")


SPECS = [
    ("gg_figure", build_gg_figure_hero, "hero", 26800, ["Part 2 + B6.1 standing draped marble woman holding gilded laurel wreath on 0.6 m R4 plinth"]),
    ("gg_scholar", build_gg_scholar, "statue", 9000, ["Part 2 seated neoclassical marble scholar holding open book"]),
    ("gg_bust_a", lambda: build_gg_bust("gg_bust_a", False, "wavy_bun", "marble"), "statue", 8800, ["Part 2 + B6.1 classical marble portrait bust on fluted pedestal"]),
    ("gg_bust_b", lambda: build_gg_bust("gg_bust_b", True, "classical_curls", "rose_marble"), "statue", 8800, ["Part 2 + B6.1 bearded scholar bust on fluted pedestal"]),
    ("gg_hound", build_gg_hound, "statue", 8800, ["Part 2 sculpted white marble gallery hound on black-marble plinth"]),
    ("gg_horse_rider", build_gg_horse_rider, "statue", 10200, ["Part 2 classical bronze horse and rider equestrian statue on marble plinth"]),
    ("gg_globe", build_gg_globe, "statue", 8800, ["Part 2 monumental 18th-century brass-meridian terrestrial globe on walnut tripod"]),
    ("gg_medal_case", build_gg_medal_case, "statue", 8600, ["Part 2 mahogany & brass vitrine displaying 12 gilded collector medals on red velvet"]),
    ("gg_console_table", build_gg_console_table, "furniture", 2200, ["Part 2 gilt-carved salon console table with marble top & porcelain urn"]),
    ("gg_easel", build_gg_easel, "furniture", 2000, ["Part 2 walnut master painter's display easel with gilded canvas"]),
    ("gg_candelabra", build_gg_candelabra, "furniture", 2200, ["Part 2 tall gilt-bronze five-arm salon floor candelabrum"]),
    ("gg_catalog_lectern", build_gg_catalog_lectern, "furniture", 2000, ["Part 2 walnut museum exhibition catalogue lectern"]),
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
            f"[GG-P2] {asset_id:20s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
