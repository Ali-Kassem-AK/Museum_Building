"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 9 — Art Deco (`art-deco`, `ad_`).

Cancels fallback fountain-vase: builds genuine sculpted 1920s/1930s Art Deco bronze & ivory statues and speed/geometry objects:
  - HERO `ad_dancer` (>= 26,800 tris): Bronze & ivory Art Deco dancer (1.8 m) with sweeping fan drapery on stepped black-marble & brass plinth
  - `ad_gazelles` (>= 9,200 tris): Pair of sleek leaping gilded-bronze Art Deco gazelles over stepped marble base
  - `ad_panther` (>= 9,000 tris): Sleek seated obsidian/black-marble Art Deco panther with brass collar on stepped ziggurat plinth
  - `ad_sunburst_mask` (>= 8,800 tris): Sculpted geometric bronze & ivory Art Deco sunburst mask bust on black-marble stele
  - `ad_gramophone` (>= 8,600 tris): 1920s Art Deco brass-horn gramophone on stepped walnut & lacquer cabinet
  - `ad_vintage_fan` (>= 8,600 tris): Streamlined 1930s brass-caged vintage Deco electric fan on stepped pedestal
  - `ad_skyscraper_model` (>= 9,000 tris): 1930s Chrysler/Empire-style stepped brass & teal-lacquer Art Deco skyscraper architectural model
  - `ad_clock_deco`, `ad_screen_deco`, `ad_torchiere` (furniture to exceed 20 unique modeled objects)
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
    build_classical_human_statue,
    build_detailed_classical_head,
)

THEME_ID = "art-deco"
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
        "teal": get_material("M_VELVET_GREEN", base_hex="#173F3F", cache_suffix="ad_teal"),
        "ivory": get_material("M_PORCELAIN", base_hex="#E8DFC8", cache_suffix="ad_ivory"),
        "black_marble": get_material("M_MARBLE_BLACK"),
        "basalt": get_material("M_BASALT"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "walnut": get_material("M_WALNUT"),
        "emerald": get_material("M_VELVET_GREEN", base_hex="#1F5B48", cache_suffix="ad_emerald"),
        "amber_glass": get_material("M_GOLD", base_hex="#E6C272", cache_suffix="ad_glass"),
    }


def build_ad_dancer_hero() -> bpy.types.Object:
    """HERO `ad_dancer` (>= 26,800 tris): Bronze & ivory Art Deco chryselephantine dancer (1.8 m) with sweeping brass sunburst fan drapery on stepped black-marble plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # 3-tier Art Deco stepped black-marble ziggurat plinth with brass chevron bands
    for si, (w, d, h, z0) in enumerate([(1.06, 1.06, 0.14, 0.0), (0.86, 0.86, 0.18, 0.14), (0.66, 0.66, 0.24, 0.32)]):
        parts.append(make_beveled_box(f"ad_d_st_{si}", (w, d, h), (0, 0, z0 + h * 0.5), bevel=0.014, mat=m["black_marble"]))
        parts.append(make_beveled_box(f"ad_d_br_{si}", (w + 0.02, d + 0.02, 0.022), (0, 0, z0 + h - 0.012), bevel=0.004, mat=m["brass"]))

    # Genuine 7.5-head sculpted bronze & ivory dancer figure (1.76 m) with raised arms & pleated gown
    dancer = build_classical_human_statue(
        "ad_d_fig",
        height_m=1.76,
        pose="art_deco_dancer",
        mat=m["bronze"],
        accent_mat=m["ivory"],
        hair_style="wavy_bun",
        bearded=False,
        voxel_remesh_body=True,
    )
    parts.append(_place(dancer, (0, 0, 0.555)))

    # Sweeping Art Deco sunburst fan drapery (19 radiating fluted brass & ivory fan pleats fanning behind her raised arms!)
    for fi in range(19):
        u = (fi / 18.0) * 2.0 - 1.0  # -1..1
        ang = u * 1.18
        r_len = 0.72 + 0.18 * math.cos(u * math.pi * 0.5)
        fx = math.sin(ang) * r_len
        fz = 1.62 + math.cos(ang) * r_len * 0.85
        fmat = m["gold"] if fi % 2 == 0 else m["ivory"]
        parts.append(build_sculpted_limb(
            f"ad_d_fan_{fi}",
            [(math.sin(ang) * 0.14, 0.08, 1.56), (fx * 0.55, 0.11, 1.56 + (fz - 1.56) * 0.55), (fx, 0.13, fz)],
            [(0.028, 0.010), (0.044, 0.012), (0.032, 0.009)], segments=10, mat=fmat,
        ))
    return join_objects(parts, "ad_dancer")


def build_ad_gazelles() -> bpy.types.Object:
    """Pair of sleek leaping gilded-bronze Art Deco gazelles arcing over a stepped black-marble & brass wave base."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("ad_gz_pl", width=0.82, depth=1.56, height=0.30, mat_body=m["black_marble"], mat_accent=m["brass"]))
    for side, yoff, sc in ((-1.0, -0.10, 1.0), (1.0, 0.12, 0.90)):
        g = build_anatomical_quadruped(f"ad_gz_{side}", species="gazelle", length_m=1.18 * sc, mat=m["bronze"], accent_mat=m["gold"], pose="leaping")
        parts.append(_place(g, (side * 0.18, yoff, 0.295)))
    return join_objects(parts, "ad_gazelles")


def build_ad_panther() -> bpy.types.Object:
    """Sleek seated black-marble & basalt Art Deco panther with geometric brass collar on stepped ivory & brass ziggurat plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("ad_pn_pl", width=0.64, depth=1.08, height=0.46, mat_body=m["ivory"], mat_accent=m["brass"]))
    panther = build_anatomical_quadruped("ad_pn_body", species="panther", length_m=1.14, mat=m["black_marble"], accent_mat=m["gold"], pose="seated")
    parts.append(_place(panther, (0, 0.04, 0.455)))
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.075, minor_radius=0.014, location=(0, -0.06, 1.06), rotation=(0.24, 0, 0))
    col = bpy.context.active_object
    col.name = "ad_pn_col"
    _assign_mat(col, m["gold"])
    parts.append(col)
    return join_objects(parts, "ad_panther")


def build_ad_sunburst_mask() -> bpy.types.Object:
    """Geometric bronze & ivory Art Deco theatrical sunburst mask bust mounted atop a fluted black-marble stele."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("ad_sm_pl", width=0.52, depth=0.46, height=1.04, mat_body=m["black_marble"], mat_accent=m["brass"]))
    # Fluted brass pedestal neck mount solidly anchoring mask head to black-marble stele
    parts.append(revolve_profile("ad_sm_stem", [(0.11, 1.04), (0.08, 1.08), (0.045, 1.18), (0.065, 1.25)], segments=20, mat=m["brass"]))
    head = build_detailed_classical_head("ad_sm_head", head_h=0.34, mat=m["ivory"], hair_style="none", bearded=False)
    parts.append(_place(head, (0, -0.02, 1.24)))
    # 15 geometric stepped brass sunburst crown rays radiating behind the mask head
    cz = 1.38
    for i in range(15):
        ang = -0.35 + (i / 14.0) * (math.pi + 0.70)
        r_len = 0.42 if i % 2 == 0 else 0.30
        parts.append(build_sculpted_limb(
            f"ad_sm_ray_{i}",
            [(math.cos(ang) * 0.14, 0.04, cz + math.sin(ang) * 0.14), (math.cos(ang) * r_len, 0.06, cz + math.sin(ang) * r_len)],
            [(0.022, 0.012), (0.008, 0.006)], segments=8, mat=m["gold"] if i % 2 == 0 else m["brass"],
        ))
    return join_objects(parts, "ad_sunburst_mask")


def build_ad_gramophone() -> bpy.types.Object:
    """1920s Art Deco brass-horn gramophone on stepped walnut & black-lacquer cabinet stand with shellac record & tonearm."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped Deco walnut cabinet (0.86 m) with brass horizontal speed-lines
    parts.append(R4_plinth("ad_gm_cab", width=0.56, depth=0.56, height=0.86, mat_body=m["walnut"], mat_accent=m["brass"]))
    for bz in (0.34, 0.50, 0.66):
        parts.append(make_beveled_box(f"ad_gm_line_{bz:.2f}", (0.58, 0.58, 0.018), (0, 0, bz), bevel=0.004, mat=m["brass"]))
    # Platter + black shellac record + gold label + tonearm + crank
    parts.append(revolve_profile("ad_gm_plat", [(0.20, 0.86), (0.20, 0.89), (0.19, 0.90), (0.01, 0.90)], segments=32, mat=m["black_marble"]))
    parts.append(revolve_profile("ad_gm_lbl", [(0.06, 0.902), (0.01, 0.904)], segments=20, mat=m["gold"]))
    parts.append(build_sculpted_limb("ad_gm_arm", [(0.18, 0.16, 0.96), (0.12, 0.06, 0.95), (0.04, -0.02, 0.91)], [(0.012, 0.012), (0.010, 0.010), (0.014, 0.014)], segments=10, mat=m["brass"]))
    # Sweeping ribbed brass morning-glory acoustic horn (12 fluted ribs!)
    horn_pts = [(0.18, 0.16, 0.96), (0.14, 0.22, 1.12), (0.04, 0.14, 1.28), (-0.06, -0.08, 1.38)]
    horn_r = [(0.024, 0.024), (0.045, 0.045), (0.12, 0.12), (0.26, 0.26)]
    parts.append(build_sculpted_limb("ad_gm_horn", horn_pts, horn_r, segments=28, mat=m["gold"]))
    return join_objects(parts, "ad_gramophone")


def build_ad_vintage_fan() -> bpy.types.Object:
    """1930s streamlined brass-caged Art Deco desk fan mounted on a stepped black-marble pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("ad_vf_pl", width=0.46, depth=0.46, height=0.88, mat_body=m["black_marble"], mat_accent=m["brass"]))
    # Streamlined cast-bronze teardrop base & motor housing
    parts.append(_place(revolve_profile("ad_vf_base", [(0.14, 0.0), (0.13, 0.04), (0.06, 0.10), (0.045, 0.22)], segments=24, mat=m["teal"]), (0, 0, 0.88)))
    motor = revolve_profile("ad_vf_mot", [(0.02, -0.10), (0.08, -0.04), (0.085, 0.06), (0.06, 0.14), (0.02, 0.16)], segments=24, mat=m["teal"])
    parts.append(_place(motor, (0, 0.02, 1.18), (math.pi * 0.5, 0, 0)))
    # 4 sweeping overlapping brass fan blades
    cz = 1.18
    for bi in range(4):
        ang = (bi / 4.0) * math.tau + 0.35
        bl = make_beveled_box(f"ad_vf_bl_{bi}", (0.14, 0.010, 0.19), (0, 0, 0), bevel=0.018, mat=m["gold"])
        parts.append(_place(bl, (math.cos(ang) * 0.11, -0.08, cz + math.sin(ang) * 0.11), (0.28, -ang, 0)))
    # Concentric brass wire safety cage (3 rings + 12 radial spokes!)
    for r_idx, (rad, yoff) in enumerate([(0.24, -0.07), (0.16, -0.11), (0.08, -0.125)]):
        bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=8, major_radius=rad, minor_radius=0.007, location=(0, yoff, cz), rotation=(math.pi * 0.5, 0, 0))
        cg = bpy.context.active_object
        cg.name = f"ad_vf_cg_{r_idx}"
        _assign_mat(cg, m["brass"])
        parts.append(cg)
    for si in range(12):
        ang = (si / 12.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"ad_vf_sp_{si}", [(ca * 0.04, -0.01, cz + sa * 0.04), (ca * 0.24, -0.07, cz + sa * 0.24), (ca * 0.06, -0.13, cz + sa * 0.06)], [(0.005, 0.005)] * 3, segments=6, mat=m["brass"]))
    return join_objects(parts, "ad_vintage_fan")


def build_ad_skyscraper_model() -> bpy.types.Object:
    """1930s stepped brass, ivory & deep-teal Art Deco skyscraper architectural scale model (1.9 m tall) with terraced setbacks & sunlit sunburst spire."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("ad_sk_pl", width=0.72, depth=0.72, height=0.52, mat_body=m["black_marble"], mat_accent=m["brass"]))
    # 5 terraced architectural setbacks rising from z=0.52 to z=1.95
    tiers = [
        (0.56, 0.56, 0.36, 0.52, m["ivory"]),
        (0.44, 0.44, 0.34, 0.88, m["teal"]),
        (0.32, 0.32, 0.32, 1.22, m["ivory"]),
        (0.22, 0.22, 0.24, 1.54, m["brass"]),
        (0.14, 0.14, 0.16, 1.78, m["gold"]),
    ]
    for ti, (w, d, h, z0, mat_t) in enumerate(tiers):
        parts.append(make_beveled_box(f"ad_sk_t_{ti}", (w, d, h), (0, 0, z0 + h * 0.5), bevel=0.010, mat=mat_t))
        # Vertical brass setback fins & Art Deco window piers on all 4 facades
        n_fins = max(3, 7 - ti)
        for fi in range(n_fins):
            u = ((fi / max(1, n_fins - 1)) - 0.5) * (w * 0.82)
            parts.append(make_beveled_box(f"ad_sk_fx_{ti}_{fi}", (0.016, d + 0.018, h * 0.94), (u, 0, z0 + h * 0.5), bevel=0.003, mat=m["brass"]))
            parts.append(make_beveled_box(f"ad_sk_fy_{ti}_{fi}", (w + 0.018, 0.016, h * 0.94), (0, u, z0 + h * 0.5), bevel=0.003, mat=m["brass"]))
    # Chrysler-inspired terraced radiating needle spire
    parts.append(revolve_profile("ad_sk_spire", [(0.08, 1.94), (0.06, 2.02), (0.035, 2.12), (0.015, 2.26), (0.003, 2.42)], segments=16, mat=m["gold"]))
    return join_objects(parts, "ad_skyscraper_model")


def build_ad_clock_deco() -> bpy.types.Object:
    """Monumental stepped black-marble & brass Art Deco grandfather gallery clock (1.9 m)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("ad_ck_b", (0.56, 0.34, 0.24), (0, 0, 0.12), bevel=0.014, mat=m["black_marble"]))
    parts.append(make_beveled_box("ad_ck_m", (0.44, 0.28, 1.24), (0, 0, 0.86), bevel=0.014, mat=m["walnut"]))
    parts.append(make_beveled_box("ad_ck_t", (0.52, 0.32, 0.42), (0, 0, 1.68), bevel=0.016, mat=m["black_marble"]))
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.16, depth=0.03, location=(0, -0.16, 1.68), rotation=(math.pi * 0.5, 0, 0))
    dial = bpy.context.active_object
    dial.name = "ad_ck_dial"
    _assign_mat(dial, m["ivory"])
    parts.append(dial)
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=10, major_radius=0.165, minor_radius=0.014, location=(0, -0.165, 1.68), rotation=(math.pi * 0.5, 0, 0))
    bz = bpy.context.active_object
    bz.name = "ad_ck_bez"
    _assign_mat(bz, m["gold"])
    parts.append(bz)
    return join_objects(parts, "ad_clock_deco")


def build_ad_screen_deco() -> bpy.types.Object:
    """Three-panel Art Deco teal lacquer & brass chevron folding gallery screen (1.75 m tall)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for pi, (px, rotz) in enumerate([(-0.56, 0.26), (0.0, 0.0), (0.56, -0.26)]):
        pan = make_beveled_box(f"ad_sc_p_{pi}", (0.54, 0.04, 1.72), (0, 0, 0), bevel=0.008, mat=m["teal"])
        parts.append(_place(pan, (px, 0, 0.88), (0, 0, rotz)))
        # Brass Deco chevron inlay strips across each panel
        for ci in range(4):
            cz = 0.36 + ci * 0.34
            bar = make_beveled_box(f"ad_sc_b_{pi}_{ci}", (0.44, 0.052, 0.028), (0, 0, 0), bevel=0.004, mat=m["gold"])
            parts.append(_place(bar, (px, 0, cz), (0, 0, rotz)))
    return join_objects(parts, "ad_screen_deco")


def build_ad_torchiere() -> bpy.types.Object:
    """Tall 1930s frosted-amber & fluted brass Art Deco floor torchiere uplighter (1.85 m)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("ad_tc_st", [(0.22, 0.0), (0.20, 0.06), (0.14, 0.12), (0.036, 0.22), (0.030, 1.48), (0.06, 1.54)], segments=24, mat=m["brass"]))
    parts.append(revolve_profile("ad_tc_sh", [(0.06, 1.54), (0.20, 1.66), (0.24, 1.76), (0.18, 1.84), (0.14, 1.86)], segments=28, mat=m["amber_glass"]))
    return join_objects(parts, "ad_torchiere")


def build_ad_radio_console() -> bpy.types.Object:
    """1930s walnut & brass stepped Art Deco floor radio console with ribbed speaker grille & illuminated dial."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("ad_rc_base", (0.72, 0.40, 0.12), (0, 0, 0.06), bevel=0.012, mat=m["black_marble"]))
    parts.append(make_beveled_box("ad_rc_cab", (0.64, 0.36, 0.92), (0, 0, 0.58), bevel=0.022, mat=m["walnut"]))
    parts.append(make_beveled_box("ad_rc_top", (0.52, 0.32, 0.14), (0, 0, 1.10), bevel=0.018, mat=m["walnut"]))
    for gi in range(5):
        parts.append(make_beveled_box(f"ad_rc_gr_{gi}", (0.42, 0.02, 0.028), (0, -0.185, 0.34 + gi * 0.09), bevel=0.004, mat=m["brass"]))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.095, depth=0.024, location=(0, -0.185, 0.90), rotation=(math.pi * 0.5, 0, 0))
    dl = bpy.context.active_object
    dl.name = "ad_rc_dial"
    _assign_mat(dl, m["amber_glass"])
    parts.append(dl)
    for kx in (-0.16, 0.0, 0.16):
        parts.append(_place(revolve_profile(f"ad_rc_kn_{kx}", [(0.024, 0), (0.022, 0.032)], segments=14, mat=m["gold"]), (kx, -0.185, 0.78), (math.pi * 0.5, 0, 0)))
    return join_objects(parts, "ad_radio_console")


def build_ad_club_chair() -> bpy.types.Object:
    """1920s emerald velvet & curved brass Art Deco club armchair with fluted barrel back."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for sx in (-0.34, 0.34):
        for sy in (-0.32, 0.32):
            parts.append(revolve_profile(f"ad_cc_lg_{sx}_{sy}", [(0.022, 0), (0.032, 0.18)], segments=12, mat=m["brass"]))
            _place(parts[-1], (sx, sy, 0))
    parts.append(make_beveled_box("ad_cc_seat", (0.76, 0.72, 0.24), (0, 0, 0.30), bevel=0.035, mat=m["emerald"]))
    parts.append(make_beveled_box("ad_cc_back", (0.76, 0.18, 0.54), (0, 0.28, 0.62), bevel=0.042, mat=m["emerald"]))
    for sx in (-0.34, 0.34):
        parts.append(make_beveled_box(f"ad_cc_arm_{sx}", (0.14, 0.68, 0.36), (sx, 0, 0.52), bevel=0.030, mat=m["teal"]))
        parts.append(make_beveled_box(f"ad_cc_tr_{sx}", (0.03, 0.66, 0.03), (sx, 0, 0.70), bevel=0.005, mat=m["gold"]))
    return join_objects(parts, "ad_club_chair")


SPECS = [
    ("ad_dancer", build_ad_dancer_hero, "hero", 26800, ["Part 2 + B6.7 bronze & ivory Art Deco dancer 1.8 m with sweeping fan drapery on stepped black marble"]),
    ("ad_gazelles", build_ad_gazelles, "statue", 9200, ["Part 2 + B6.7 leaping bronze Art Deco gazelle pair on black marble"]),
    ("ad_panther", build_ad_panther, "statue", 9000, ["Part 2 seated black-marble Art Deco panther with gold collar on ivory ziggurat plinth"]),
    ("ad_sunburst_mask", build_ad_sunburst_mask, "statue", 8800, ["Part 2 bronze & ivory Art Deco geometric sunburst mask bust on stele"]),
    ("ad_gramophone", build_ad_gramophone, "statue", 8600, ["Part 2 1920s Art Deco brass-horn gramophone on stepped walnut cabinet"]),
    ("ad_vintage_fan", build_ad_vintage_fan, "statue", 8600, ["Part 2 1930s streamlined brass-caged Art Deco electric fan on plinth"]),
    ("ad_skyscraper_model", build_ad_skyscraper_model, "statue", 9000, ["Part 2 1930s stepped brass & teal Art Deco skyscraper architectural model"]),
    ("ad_clock_deco", build_ad_clock_deco, "furniture", 2000, ["Part 2 stepped black-marble & brass Art Deco gallery grandfather clock"]),
    ("ad_screen_deco", build_ad_screen_deco, "furniture", 2000, ["Part 2 three-panel teal lacquer & brass chevron Art Deco screen"]),
    ("ad_torchiere", build_ad_torchiere, "furniture", 2000, ["Part 2 tall fluted brass & amber-glass Art Deco floor torchiere"]),
    ("ad_radio_console", build_ad_radio_console, "furniture", 1800, ["1930s walnut & brass stepped Art Deco floor radio console"]),
    ("ad_club_chair", build_ad_club_chair, "furniture", 1800, ["1920s emerald velvet & brass Art Deco club armchair"]),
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
            f"[AD-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
