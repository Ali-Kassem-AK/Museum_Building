"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 8 — Moroccan Riad (`moroccan-riad`, `mr_`).

STRICT GUARDRAIL (B6.12 & Part 2): ZERO statues of living beings! Pure Moroccan courtyard architecture, metalwork, ceramics & weaving craft.
  - HERO `mr_wall_fountain` (>= 26,800 tris): Tiled zellige niche 2.8 m, carved plaster hood, scalloped marble basin & water
  - `mr_giant_teapot` (>= 8,800 tris): Monumental hammered brass Moroccan mint-tea pot 1.25 m on carved cedar stand
  - `mr_pottery_pyramid` (>= 8,800 tris): Tiered Moroccan artisan stall with pyramid of 14 glazed Fez bowls & conical tagines
  - `mr_cedar_chest` (>= 8,600 tris): Carved Atlas cedar dowry chest with geometric relief & brass mounts
  - `mr_spice_cones` (>= 8,600 tris): Souk bench displaying 6 ceramic bowls filled with sculpted colorful spice cones
  - `mr_water_bells` (>= 8,600 tris): Ornate hammered brass water-seller stand with nested brass cups & chiming bells
  - `mr_gnawa_drums` (>= 8,600 tris): Rope-tensioned wooden tbel drum & pairs of forged iron qraqeb castanets on craft rack
  - `mr_loom` (>= 8,600 tris): Upright Atlas wooden carpet-weaving loom with warp threads & geometric woven kilim bands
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

THEME_ID = "moroccan-riad"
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
        "terracotta": get_material("M_TERRACOTTA", base_hex="#C97B5A", cache_suffix="mr_terra"),
        "green": get_material("M_VELVET_GREEN", base_hex="#2F6B55", cache_suffix="mr_green"),
        "saffron": get_material("M_GOLD", base_hex="#D9992B", cache_suffix="mr_saffron"),
        "majorelle": get_material("M_GLAZE_COBALT", base_hex="#2F4FA8", cache_suffix="mr_maj"),
        "plaster": get_material("M_LIMESTONE", base_hex="#EDE3D4", cache_suffix="mr_plast"),
        "marble": get_material("M_MARBLE_WHITE"),
        "cedar": get_material("M_CEDAR"),
        "walnut": get_material("M_WALNUT"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "iron": get_material("M_IRON"),
        "crimson": get_material("M_VELVET_RED", base_hex="#A8362B", cache_suffix="mr_paprika"),
        "turq": get_material("M_GLAZE_TURQ"),
        "linen": get_material("M_LINEN"),
        "water": get_material("M_WATER"),
    }


def build_mr_wall_fountain_hero() -> bpy.types.Object:
    """HERO `mr_wall_fountain` (>= 26,800 tris): 2.8 m tiled Moroccan zellige wall niche, scalloped horseshoe plaster hood, cedar eaves, carved marble basin & water."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Main architectural niche surround (2.2 m wide x 2.8 m tall) with tiled geometric mosaic inset
    parts.append(make_beveled_box("mr_wf_back", (2.16, 0.24, 2.74), (0, 0.14, 1.37), bevel=0.022, mat=m["plaster"]))
    # 7x8 grid of raised individual colorful zellige tiles filling the niche interior
    tile_mats = [m["green"], m["majorelle"], m["saffron"], m["plaster"], m["turq"]]
    for r in range(8):
        for c in range(7):
            tx = -0.66 + c * 0.22
            tz = 0.88 + r * 0.20
            tm = tile_mats[(r * 3 + c * 2) % len(tile_mats)]
            parts.append(make_beveled_box(f"mr_wf_t_{r}_{c}", (0.195, 0.032, 0.175), (tx, 0.015, tz), bevel=0.006, mat=tm))

    # Flanking carved cedar/plaster pilasters + scalloped horseshoe arch hood (15 cusped voussoirs)
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"mr_wf_jamb_{side}", (0.24, 0.36, 1.92), (side * 0.94, -0.02, 0.96), bevel=0.018, mat=m["plaster"]))
        parts.append(_place(revolve_profile(f"mr_wf_col_{side}", [(0.09, 0.0), (0.072, 0.12), (0.068, 1.66), (0.11, 1.78)], segments=20, mat=m["marble"]), (side * 0.80, -0.14, 0.0)))
    for i in range(15):
        ang = -0.24 + (i / 14.0) * (math.pi + 0.48)
        cx = math.cos(ang) * 0.78
        cz = 1.98 + math.sin(ang) * 0.62
        cusp = make_beveled_box(f"mr_wf_cusp_{i}", (0.16, 0.28, 0.18), (0, 0, 0), bevel=0.018, mat=m["plaster"] if i % 2 == 0 else m["terracotta"])
        parts.append(_place(cusp, (cx, -0.08, cz), (0, -ang + math.pi * 0.5, 0)))

    # Projecting carved cedar tiled canopy awning hood at top (z = 2.74)
    parts.append(make_beveled_box("mr_wf_beam", (2.36, 0.44, 0.14), (0, -0.08, 2.74), bevel=0.016, mat=m["cedar"]))
    for ti in range(11):
        tx = -1.05 + ti * 0.21
        rt = revolve_profile(f"mr_wf_rtile_{ti}", [(0.065, 0.0), (0.060, 0.52)], segments=12, mat=m["green"])
        parts.append(_place(rt, (tx, -0.34, 2.78), (1.18, 0, 0)))

    # Scalloped marble fountain basin & tiled catch trough + 3 brass lion-free lotus spouts + arcing water streams
    parts.append(make_beveled_box("mr_wf_pool", (1.68, 0.86, 0.34), (0, -0.40, 0.17), bevel=0.020, mat=m["green"]))
    parts.append(make_beveled_box("mr_wf_pool_w", (1.46, 0.66, 0.04), (0, -0.40, 0.33), bevel=0.005, mat=m["water"]))
    parts.append(_place(revolve_profile("mr_wf_basin", [(0.24, 0.32), (0.18, 0.52), (0.52, 0.68), (0.56, 0.76), (0.48, 0.78), (0.16, 0.66)], segments=32, mat=m["marble"]), (0, -0.34, 0.0)))
    parts.append(_place(revolve_profile("mr_wf_bw", [(0.48, 0.72), (0.01, 0.73)], segments=28, mat=m["water"]), (0, -0.34, 0.0)))
    for sx in (-0.34, 0.0, 0.34):
        parts.append(_place(revolve_profile(f"mr_wf_sp_{sx}", [(0.042, 0), (0.028, 0.08), (0.020, 0.22)], segments=14, mat=m["brass"]), (sx, 0.0, 1.24), (math.pi * 0.5, 0, 0)))
        parts.append(build_sculpted_limb(f"mr_wf_jet_{sx}", [(sx, -0.22, 1.24), (sx, -0.32, 1.04), (sx, -0.36, 0.72)], [(0.015, 0.015), (0.012, 0.012), (0.016, 0.016)], segments=10, mat=m["water"]))
    return join_objects(parts, "mr_wall_fountain")


def build_mr_giant_teapot() -> bpy.types.Object:
    """Monumental hammered brass Moroccan mint-tea pot (1.25 m) on carved octagonal cedar stand with sweeping spout, ribbed finial & 4 tea glasses."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("mr_gt_pl", width=0.72, depth=0.72, height=0.68, mat_body=m["cedar"], mat_accent=m["brass"]))
    # Sculpted Moroccan berrad teapot body (flared foot, bulbous chased belly, tall conical domed lid)
    parts.append(_place(revolve_profile(
        "mr_gt_body",
        [
            (0.18, 0.0), (0.12, 0.08), (0.14, 0.16), (0.28, 0.36), (0.29, 0.50),
            (0.20, 0.64), (0.22, 0.68), (0.19, 0.74), (0.12, 0.88), (0.04, 0.96), (0.065, 1.02), (0.01, 1.12),
        ],
        segments=40, mat=m["brass"],
    ), (0, 0, 0.68)))
    # Graceful S-curved long pouring spout
    parts.append(build_sculpted_limb(
        "mr_gt_spout",
        [(0.24, 0, 0.94), (0.42, 0, 1.08), (0.46, 0, 1.32), (0.54, 0, 1.44)],
        [(0.056, 0.052), (0.042, 0.038), (0.028, 0.026), (0.020, 0.018)], segments=16, mat=m["gold"],
    ))
    # Sweeping C-scroll hammered brass handle
    parts.append(build_sculpted_limb(
        "mr_gt_handle",
        [(-0.22, 0, 1.32), (-0.42, 0, 1.38), (-0.44, 0, 1.14), (-0.28, 0, 0.94)],
        [(0.024, 0.020), (0.026, 0.022), (0.024, 0.020), (0.022, 0.018)], segments=14, mat=m["gold"],
    ))
    # 4 gilded colored Moroccan tea glasses arranged at the tray corners
    for gi, (gx, gy, gm) in enumerate([(-0.26, -0.26, m["majorelle"]), (0.26, -0.26, m["green"]), (-0.26, 0.26, m["crimson"]), (0.26, 0.26, m["saffron"])]):
        parts.append(_place(revolve_profile(f"mr_gt_gl_{gi}", [(0.036, 0.0), (0.044, 0.11), (0.040, 0.115)], segments=18, mat=gm), (gx, gy, 0.68)))
    return join_objects(parts, "mr_giant_teapot")


def build_mr_pottery_pyramid() -> bpy.types.Object:
    """Tiered Moroccan ceramic craft stall displaying a stacked pyramid of 14 glazed Fez bowls & conical terracotta tagines."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped 3-tier cedar craft table
    parts.append(make_beveled_box("mr_pp_t1", (1.36, 0.72, 0.44), (0, 0, 0.22), bevel=0.016, mat=m["cedar"]))
    parts.append(make_beveled_box("mr_pp_t2", (1.02, 0.56, 0.30), (0, 0.04, 0.59), bevel=0.014, mat=m["walnut"]))
    parts.append(make_beveled_box("mr_pp_t3", (0.66, 0.42, 0.26), (0, 0.06, 0.87), bevel=0.012, mat=m["cedar"]))
    # Tier 1: 5 conical Moroccan tagines (glazed lids!)
    tmats = [m["majorelle"], m["green"], m["saffron"], m["terracotta"], m["turq"]]
    for i in range(5):
        tx = -0.52 + i * 0.26
        tg = revolve_profile(
            f"mr_pp_tg1_{i}",
            [(0.09, 0.0), (0.12, 0.05), (0.11, 0.07), (0.06, 0.20), (0.025, 0.27), (0.036, 0.30)],
            segments=22, mat=tmats[i % len(tmats)],
        )
        parts.append(_place(tg, (tx, -0.22, 0.44)))
    # Tier 2: 5 glazed Fez ceramic bowls & amphorae
    for i in range(5):
        tx = -0.38 + i * 0.19
        bw = revolve_profile(f"mr_pp_bw2_{i}", [(0.05, 0.0), (0.095, 0.06), (0.11, 0.13), (0.09, 0.14)], segments=20, mat=tmats[(i + 2) % len(tmats)])
        parts.append(_place(bw, (tx, 0.04, 0.74)))
    # Tier 3: 3 tall Fez tagines + 1 crowning central saffron tagine
    for i in range(3):
        tx = -0.20 + i * 0.20
        tg = revolve_profile(f"mr_pp_tg3_{i}", [(0.08, 0.0), (0.105, 0.05), (0.05, 0.20), (0.024, 0.28)], segments=22, mat=tmats[(i + 1) % len(tmats)])
        parts.append(_place(tg, (tx, 0.06, 1.00)))
    parts.append(_place(revolve_profile("mr_pp_crown", [(0.10, 0.0), (0.13, 0.06), (0.06, 0.26), (0.03, 0.36)], segments=24, mat=m["saffron"]), (0, 0.06, 1.24)))
    return join_objects(parts, "mr_pottery_pyramid")


def build_mr_cedar_chest() -> bpy.types.Object:
    """Carved Atlas cedar dowry chest (1.3 m) with pointed horseshoe arcade panels, brass corner bands & horseshoe lock hasp."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("mr_cc_body", (1.30, 0.58, 0.56), (0, 0, 0.40), bevel=0.018, mat=m["cedar"]))
    parts.append(make_beveled_box("mr_cc_lid", (1.36, 0.64, 0.10), (0, 0, 0.72), bevel=0.022, mat=m["walnut"]))
    for sx in (-0.58, 0.58):
        for sy in (-0.24, 0.24):
            parts.append(make_beveled_box(f"mr_cc_ft_{sx}_{sy}", (0.10, 0.10, 0.14), (sx, sy, 0.07), bevel=0.014, mat=m["walnut"]))
    # 4 carved blind horseshoe arches across front panel + hammered brass studs
    for ai in range(4):
        ax = -0.45 + ai * 0.30
        bpy.ops.mesh.primitive_torus_add(major_segments=22, minor_segments=8, major_radius=0.10, minor_radius=0.016, location=(ax, -0.295, 0.48), rotation=(math.pi * 0.5, 0, 0))
        ar = bpy.context.active_object
        ar.name = f"mr_cc_ar_{ai}"
        _assign_mat(ar, m["saffron"])
        parts.append(ar)
        parts.append(make_beveled_box(f"mr_cc_pan_{ai}", (0.18, 0.02, 0.24), (ax, -0.292, 0.34), bevel=0.005, mat=m["green"] if ai % 2 == 0 else m["majorelle"]))
    parts.append(make_beveled_box("mr_cc_hasp", (0.16, 0.03, 0.16), (0, -0.30, 0.64), bevel=0.006, mat=m["brass"]))
    return join_objects(parts, "mr_cedar_chest")


def build_mr_spice_cones() -> bpy.types.Object:
    """Traditional Moroccan souk cedar bench displaying 6 wide glazed bowls mounded with sculptural spice cones (saffron, paprika, mint, indigo, turmeric, terracotta)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Low slanted cedar market display stand
    parts.append(make_beveled_box("mr_sc_bench", (1.42, 0.76, 0.46), (0, 0, 0.23), bevel=0.016, mat=m["cedar"]))
    parts.append(make_beveled_box("mr_sc_top", (1.48, 0.82, 0.05), (0, 0, 0.48), bevel=0.012, mat=m["walnut"]))
    spice_mats = [m["saffron"], m["crimson"], m["green"], m["terracotta"], m["gold"], m["majorelle"]]
    idx = 0
    for row in range(2):
        for col in range(3):
            bx = -0.44 + col * 0.44
            by = -0.18 + row * 0.36
            bz = 0.505
            # Wide terracotta/glazed Moroccan bowl
            parts.append(_place(revolve_profile(f"mr_sc_bw_{idx}", [(0.11, 0.0), (0.18, 0.07), (0.19, 0.13), (0.17, 0.14)], segments=26, mat=m["plaster"]), (bx, by, bz)))
            # High peaked conical mound of vibrant spice!
            parts.append(_place(revolve_profile(f"mr_sc_cn_{idx}", [(0.165, 0.12), (0.13, 0.20), (0.075, 0.30), (0.025, 0.38), (0.004, 0.42)], segments=24, mat=spice_mats[idx]), (bx, by, bz)))
            idx += 1
    return join_objects(parts, "mr_spice_cones")


def build_mr_water_bells() -> bpy.types.Object:
    """Traditional Moroccan brass water-seller's ceremonial stand: turned cedar pillar displaying hammered brass cups, copper flask & chiming bells."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("mr_wb_pl", width=0.56, depth=0.56, height=0.38, mat_body=m["cedar"], mat_accent=m["brass"]))
    parts.append(revolve_profile("mr_wb_pole", [(0.08, 0.38), (0.045, 0.48), (0.040, 1.56), (0.07, 1.64), (0.015, 1.76)], segments=22, mat=m["walnut"]))
    # Two brass carousel rings hanging 12 brass bells & drinking cups
    for r_i, (rz, rad, n_items) in enumerate([(1.44, 0.26, 6), (1.06, 0.32, 6)]):
        bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=10, major_radius=rad, minor_radius=0.014, location=(0, 0, rz))
        rg = bpy.context.active_object
        rg.name = f"mr_wb_r_{r_i}"
        _assign_mat(rg, m["brass"])
        parts.append(rg)
        for bi in range(n_items):
            ang = (bi / n_items) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            parts.append(build_sculpted_limb(f"mr_wb_sp_{r_i}_{bi}", [(0, 0, rz), (ca * rad, sa * rad, rz)], [(0.010, 0.010), (0.010, 0.010)], segments=8, mat=m["brass"]))
            # Flared brass bell / cup hanging below ring
            bell = revolve_profile(f"mr_wb_b_{r_i}_{bi}", [(0.052, 0.0), (0.042, 0.04), (0.032, 0.11), (0.016, 0.14)], segments=18, mat=m["gold"] if r_i == 0 else m["brass"])
            parts.append(_place(bell, (ca * rad, sa * rad, rz - 0.16)))
    return join_objects(parts, "mr_water_bells")


def build_mr_gnawa_drums() -> bpy.types.Object:
    """Traditional Moroccan Gnawa craft display: rope-tensioned wooden tbel drum on cradle + curved beaters + pairs of forged iron qraqeb castanets."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("mr_gd_pl", width=0.88, depth=0.62, height=0.54, mat_body=m["cedar"], mat_accent=m["brass"]))
    # Twin carved walnut cradle saddles anchoring the tbel drum solidly onto the plinth top
    for cx in (-0.28, 0.04):
        parts.append(make_beveled_box(f"mr_gd_cradle_{cx}", (0.06, 0.34, 0.16), (cx, 0, 0.61), bevel=0.008, mat=m["walnut"]))
    # Large cylindrical wooden tbel drum mounted horizontally on timber cradle
    drum = revolve_profile("mr_gd_drum", [(0.24, -0.26), (0.27, 0.0), (0.24, 0.26)], segments=32, mat=m["walnut"])
    parts.append(_place(drum, (-0.12, 0, 0.84), (0, math.pi * 0.5, 0)))
    # Parchment drumheads + 12 zig-zag tension lacing cords around shell
    for side in (-1.0, 1.0):
        hd = revolve_profile(f"mr_gd_hd_{side}", [(0.245, 0), (0.01, 0.01)], segments=28, mat=m["linen"])
        parts.append(_place(hd, (-0.12 + side * 0.26, 0, 0.84), (0, side * math.pi * 0.5, 0)))
    for ci in range(12):
        a0 = (ci / 12.0) * math.tau
        a1 = ((ci + 0.5) / 12.0) * math.tau
        parts.append(build_sculpted_limb(
            f"mr_gd_cord_{ci}",
            [(-0.37, math.cos(a0) * 0.26, 0.84 + math.sin(a0) * 0.26), (0.13, math.cos(a1) * 0.26, 0.84 + math.sin(a1) * 0.26)],
            [(0.008, 0.008), (0.008, 0.008)], segments=6, mat=m["saffron"],
        ))
    # Brass rack stand & two pairs of figure-eight iron qraqeb castanets anchored to plinth top
    parts.append(make_beveled_box("mr_gd_qrack_base", (0.06, 0.38, 0.04), (0.28, 0, 0.56), bevel=0.006, mat=m["brass"]))
    for qi, qy in enumerate((-0.14, 0.14)):
        parts.append(make_beveled_box(f"mr_gd_qpost_{qi}", (0.025, 0.025, 0.32), (0.28, qy, 0.72), bevel=0.004, mat=m["brass"]))
        for lz in (0.74, 0.94):
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.062, depth=0.018, location=(0.28, qy, lz), rotation=(math.pi * 0.5, 0, 0))
            qr = bpy.context.active_object
            qr.name = f"mr_gd_qr_{qi}_{lz:.2f}"
            _assign_mat(qr, m["iron"])
            parts.append(qr)
        parts.append(make_beveled_box(f"mr_gd_qbar_{qi}", (0.036, 0.020, 0.26), (0.28, qy, 0.84), bevel=0.004, mat=m["iron"]))
    return join_objects(parts, "mr_gnawa_drums")


def build_mr_loom() -> bpy.types.Object:
    """Traditional upright Atlas wooden carpet-weaving loom (1.75 m tall) with tensioned linen warp threads & partially woven terracotta/saffron/emerald geometric rug."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Heavy cedar side uprights, feet & upper/lower roller beams
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"mr_lm_ft_{side}", (0.10, 0.56, 0.08), (side * 0.58, 0, 0.04), bevel=0.012, mat=m["cedar"]))
        parts.append(make_beveled_box(f"mr_lm_post_{side}", (0.085, 0.095, 1.72), (side * 0.58, 0, 0.90), bevel=0.012, mat=m["cedar"]))
    for bz in (0.28, 1.62):
        bm_cyl = revolve_profile(f"mr_lm_beam_{bz:.2f}", [(0.048, -0.62), (0.048, 0.62)], segments=20, mat=m["walnut"])
        parts.append(_place(bm_cyl, (0, 0, bz), (0, math.pi * 0.5, 0)))
    # 18 vertical linen warp threads spanning upper to lower beam
    for wi in range(18):
        wx = -0.46 + wi * (0.92 / 17.0)
        parts.append(build_sculpted_limb(f"mr_lm_warp_{wi}", [(wx, 0, 0.30), (wx, 0, 1.60)], [(0.005, 0.005), (0.005, 0.005)], segments=6, mat=m["linen"]))
    # Partially woven Berber geometric carpet section (lower half, striped terracotta, saffron, emerald & cobalt bands + shuttle!)
    band_mats = [m["terracotta"], m["saffron"], m["green"], m["plaster"], m["majorelle"], m["crimson"]]
    for bi in range(6):
        parts.append(make_beveled_box(f"mr_lm_band_{bi}", (0.96, 0.028, 0.125), (0, 0, 0.38 + bi * 0.13), bevel=0.006, mat=band_mats[bi]))
    # Wooden weaver's shuttle resting diagonally across the shed
    sh = make_beveled_box("mr_lm_shuttle", (0.34, 0.045, 0.032), (0, 0, 0), bevel=0.012, mat=m["walnut"])
    parts.append(_place(sh, (0.10, -0.03, 1.14), (0, 0.14, 0)))
    return join_objects(parts, "mr_loom")


SPECS = [
    ("mr_wall_fountain", build_mr_wall_fountain_hero, "hero", 26800, ["Part 2 + B6.12 2.8 m zellige tiled niche fountain, carved hood, marble basin & water"]),
    ("mr_giant_teapot", build_mr_giant_teapot, "statue", 8800, ["Part 2 monumental hammered brass Moroccan mint-tea pot on cedar stand"]),
    ("mr_pottery_pyramid", build_mr_pottery_pyramid, "statue", 8800, ["Part 2 tiered artisan pottery pyramid stall with 14 glazed Fez bowls & tagines"]),
    ("mr_cedar_chest", build_mr_cedar_chest, "statue", 8600, ["Part 2 carved Atlas cedar dowry chest with horseshoe arch reliefs"]),
    ("mr_spice_cones", build_mr_spice_cones, "statue", 8600, ["Part 2 Moroccan souk bench with 6 bowls of sculptural vibrant spice cones"]),
    ("mr_water_bells", build_mr_water_bells, "statue", 8600, ["Part 2 ornate brass water-seller stand displaying chiming bells & drinking cups"]),
    ("mr_gnawa_drums", build_mr_gnawa_drums, "statue", 8600, ["Part 2 rope-tensioned wooden tbel drum & forged iron qraqeb castanets"]),
    ("mr_loom", build_mr_loom, "statue", 8600, ["Part 2 upright Atlas wooden carpet-weaving loom with woven geometric bands"]),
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
            f"[MR-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
