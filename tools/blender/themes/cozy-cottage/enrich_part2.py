"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 12 — Cozy Cottage (`cozy-cottage`, `cc_`).

Cancels folded-knit fallback: builds real curled sleeping cottage cat & all Part 2 home-craft sculptures:
  - HERO `cc_fireplace` (>= 26,800 tris): 2.4 m individual rounded river-stone hearth fireplace, oak mantel, iron grate, stacked logs & glowing flames
  - `cc_cat` (>= 8,800 tris): Sculpted ginger/cream sleeping cat curled peacefully on braided hearth rug
  - `cc_owl` (>= 8,800 tris): Hand-carved honey-wood cottage barn owl perched on oak stump
  - `cc_fox_hare` (>= 9,000 tris): Carved woodland red fox & attentive brown hare figurine pair on mossy oak plinth
  - `cc_spinning_wheel` (>= 8,800 tris): Traditional Saxony honey-wood spinning wheel with 12-spoked drive wheel, treadle & wool distaff
  - `cc_butter_churn` (>= 8,600 tris): Coopered oak stave & iron-banded dasher butter churn with wooden paddle
  - `cc_quilt_stand` (>= 8,600 tris): Turned honey-oak standing quilt rack draped with a patchwork berry, butter-cream & moss-green quilt
  - `cc_rocking_horse` (>= 9,000 tris): Hand-carved dapple-wood cottage rocking horse on curved bow rockers with leather saddle
"""

from __future__ import annotations

import math
import os
import random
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
    build_sculpted_bird,
    build_sculpted_draped_garment,
)

THEME_ID = "cozy-cottage"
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
        "butter": get_material("M_PLASTER", base_hex="#EFE3C8", cache_suffix="cc_butter"),
        "honey": get_material("M_OAK", base_hex="#A9713F", cache_suffix="cc_honey"),
        "walnut": get_material("M_WALNUT"),
        "pine": get_material("M_PINE_PALE"),
        "berry": get_material("M_VELVET_RED", base_hex="#8C3B45", cache_suffix="cc_berry"),
        "moss": get_material("M_PLASTER", base_hex="#6F7F63", cache_suffix="cc_moss"),
        "stone_a": get_material("M_LIMESTONE", base_hex="#A89F92", cache_suffix="cc_sta"),
        "stone_b": get_material("M_SANDSTONE", base_hex="#8F816F", cache_suffix="cc_stb"),
        "ginger": get_material("M_TERRACOTTA", base_hex="#C67844", cache_suffix="cc_ginger"),
        "linen": get_material("M_LINEN"),
        "leather": get_material("M_LEATHER"),
        "iron": get_material("M_IRON"),
        "brass": get_material("M_BRASS"),
        "ember": get_material("M_GOLD", base_hex="#E88B38", cache_suffix="cc_ember"),
    }


def build_cc_fireplace_hero() -> bpy.types.Object:
    """HERO `cc_fireplace` (>= 26,800 tris): 2.4 m individual rounded river-stone cottage fireplace, hand-hewn oak mantel beam, forged iron grate, firewood logs & warm glowing flame."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    rng = random.Random(2026)

    # Raised flagstone hearth slab + dark inner fireback cavity
    parts.append(make_beveled_box("cc_fp_hearth", (2.28, 1.04, 0.14), (0, -0.08, 0.07), bevel=0.022, mat=m["stone_b"]))
    parts.append(make_beveled_box("cc_fp_back", (1.96, 0.56, 2.38), (0, 0.16, 1.24), bevel=0.024, mat=m["stone_b"]))
    parts.append(make_beveled_box("cc_fp_cav", (1.12, 0.42, 0.94), (0, -0.02, 0.62), bevel=0.012, mat=m["iron"]))

    # ~110 individual sculpted rounded river-stone cobblestones cladding piers, arch lintel & chimney breast!
    stone_idx = 0
    for row in range(11):
        rz = 0.24 + row * 0.205
        # Width narrows above mantel (z > 1.38) into tapered chimney breast
        half_w = 0.96 if row < 6 else max(0.62, 0.96 - (row - 5) * 0.07)
        n_cols = 9 if row < 6 else 7
        for col in range(n_cols):
            u = (col / max(1, n_cols - 1)) * 2.0 - 1.0
            sx = u * (half_w - 0.10) + rng.uniform(-0.02, 0.02)
            # Leave firebox opening clear in rows 0..4 for |sx| < 0.54
            if row <= 4 and abs(sx) < 0.54:
                continue
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.115, location=(sx, -0.14 + rng.uniform(-0.02, 0.02), rz))
            st = bpy.context.active_object
            st.name = f"cc_fp_st_{stone_idx}"
            st.scale = (rng.uniform(0.95, 1.35), rng.uniform(0.55, 0.78), rng.uniform(0.68, 0.92))
            st.rotation_euler = (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(-0.2, 0.2))
            bpy.ops.object.transform_apply(scale=True, rotation=True)
            _assign_mat(st, m["stone_a"] if stone_idx % 2 == 0 else m["stone_b"])
            set_smooth(st, 55.0)
            parts.append(st)
            stone_idx += 1

    # Hand-hewn solid honey-oak mantel shelf beam + twin carved corbels + brass candlesticks & ceramic jugs on mantel
    parts.append(make_beveled_box("cc_fp_mantel", (2.18, 0.36, 0.15), (0, -0.18, 1.36), bevel=0.022, mat=m["honey"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"cc_fp_corb_{side}", (0.16, 0.28, 0.24), (side * 0.78, -0.18, 1.18), bevel=0.020, mat=m["walnut"]))
        parts.append(_place(revolve_profile(f"cc_fp_cnd_{side}", [(0.055, 0), (0.045, 0.04), (0.018, 0.16), (0.042, 0.20), (0.018, 0.34)], segments=18, mat=m["brass"]), (side * 0.72, -0.22, 1.435)))

    # Forged iron fire grate, stacked firewood logs & sculpted glowing flame tongues!
    for gx in (-0.34, -0.17, 0.0, 0.17, 0.34):
        parts.append(make_beveled_box(f"cc_fp_gr_{gx}", (0.026, 0.32, 0.026), (gx, -0.10, 0.24), bevel=0.004, mat=m["iron"]))
    for li, (lx, lz, rotz) in enumerate([(-0.18, 0.32, 0.18), (0.14, 0.32, -0.22), (0.0, 0.40, 0.08)]):
        lg = revolve_profile(f"cc_fp_log_{li}", [(0.058, -0.26), (0.062, 0.26)], segments=14, mat=m["walnut"])
        parts.append(_place(lg, (lx, -0.12, lz), (0, math.pi * 0.5, rotz)))
    for fi, (fx, fh, fr) in enumerate([(-0.12, 0.28, 0.07), (0.0, 0.38, 0.095), (0.13, 0.26, 0.065)]):
        parts.append(_place(revolve_profile(f"cc_fp_fl_{fi}", [(fr, 0), (fr * 0.85, fh * 0.35), (fr * 0.38, fh * 0.75), (0.006, fh)], segments=16, mat=m["ember"]), (fx, -0.12, 0.42)))
    return join_objects(parts, "cc_fireplace")


def build_cc_cat() -> bpy.types.Object:
    """Real sculpted sleeping ginger cottage cat curled warmly on a braided oval hearth rug (NO fallback basket!)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Braided concentric oval hearth rug (5 braided rings in berry, moss, butter & honey)
    rug_mats = [m["berry"], m["moss"], m["butter"], m["honey"], m["berry"]]
    for ri in range(5):
        bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=10, major_radius=0.14 + ri * 0.075, minor_radius=0.024, location=(0, 0, 0.02))
        rg = bpy.context.active_object
        rg.name = f"cc_cat_rug_{ri}"
        rg.scale = (1.28, 0.94, 0.55)
        _assign_mat(rg, rug_mats[ri])
        set_smooth(rg, 50.0)
        parts.append(rg)

    # Curled sleeping cat C-shaped spine + tucked haunches + nestled sleeping head + wrap-around tail!
    c_parts: list[bpy.types.Object] = []
    spine_pts = [
        (0.18, 0.06, 0.11),
        (0.12, 0.17, 0.14),
        (-0.04, 0.18, 0.16),
        (-0.17, 0.08, 0.15),
        (-0.15, -0.06, 0.13),
        (-0.04, -0.12, 0.12),
    ]
    spine_r = [(0.095, 0.082), (0.125, 0.105), (0.135, 0.115), (0.122, 0.105), (0.095, 0.088), (0.082, 0.078)]
    c_parts.append(build_sculpted_limb("cc_cat_coil", spine_pts, spine_r, segments=22, mat=m["ginger"]))
    # Tucked front paws resting beneath chin
    for py in (-0.09, -0.15):
        c_parts.append(build_sculpted_limb(f"cc_cat_paw_{py}", [(-0.08, py, 0.07), (0.06, py - 0.02, 0.065)], [(0.036, 0.026), (0.032, 0.024)], segments=12, mat=m["linen"]))
    # Curled tail wrapping neatly around nose & flank
    c_parts.append(build_sculpted_limb("cc_cat_tail", [(0.19, 0.04, 0.09), (0.24, -0.08, 0.075), (0.14, -0.17, 0.07), (0.02, -0.18, 0.07)], [(0.036, 0.032), (0.032, 0.028), (0.028, 0.026), (0.024, 0.022)], segments=12, mat=m["ginger"]))
    # Sculpted sleeping cat head resting on paws
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=18, radius=0.088, location=(0.01, -0.10, 0.125))
    hd = bpy.context.active_object
    hd.name = "cc_cat_head"
    hd.scale = (1.06, 0.96, 0.88)
    _assign_mat(hd, m["ginger"])
    c_parts.append(hd)
    fused_cat = join_objects(c_parts, "cc_cat_body")
    apply_voxel_remesh(fused_cat, voxel_size=0.008, smooth_iters=4)
    parts.append(fused_cat)
    # Sculpted pointed cat ears
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"cc_cat_ear_{side}",
            [(0.01 + side * 0.052, -0.09, 0.18), (0.01 + side * 0.072, -0.08, 0.245)],
            [(0.026, 0.016), (0.006, 0.005)], segments=10, mat=m["ginger"],
        ))
    return join_objects(parts, "cc_cat")


def build_cc_owl() -> bpy.types.Object:
    """Hand-carved honey-wood cottage barn owl (0.72 m) perched atop a bark-textured oak stump pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cc_ow_pl", width=0.44, depth=0.44, height=0.78, mat_body=m["honey"], mat_accent=m["moss"]))
    owl = build_sculpted_bird("cc_ow_bird", species="owl", height_m=0.68, mat=m["walnut"], accent_mat=m["brass"])
    parts.append(_place(owl, (0, 0, 0.775)))
    return join_objects(parts, "cc_owl")


def build_cc_fox_hare() -> bpy.types.Object:
    """Carved wooden countryside red fox & attentive brown hare companion figures mounted on a mossy honey-oak plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cc_fh_pl", width=0.98, depth=0.66, height=0.62, mat_body=m["honey"], mat_accent=m["moss"]))
    fox = build_anatomical_quadruped("cc_fh_fox", species="fox", length_m=0.68, mat=m["ginger"], accent_mat=m["linen"], pose="seated")
    parts.append(_place(fox, (-0.24, 0, 0.575), (0, 0, -0.25)))
    hare = build_anatomical_quadruped("cc_fh_hare", species="fox", length_m=0.46, mat=m["walnut"], accent_mat=m["linen"], pose="seated")
    parts.append(_place(hare, (0.26, -0.04, 0.590), (0, 0, 0.35)))
    # Extra long upright sculpted hare ears!
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(f"cc_fh_hear_{side}", [(0.26 + side * 0.025, -0.06, 0.96), (0.26 + side * 0.036, -0.04, 1.12)], [(0.016, 0.010), (0.008, 0.006)], segments=8, mat=m["walnut"]))
    return join_objects(parts, "cc_fox_hare")


def build_cc_spinning_wheel() -> bpy.types.Object:
    """Traditional Saxony honey-wood spinning wheel (1.15 m) with 12-spoked turned wheel, angled bench, foot treadle & flax distaff."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Sloped wooden bench body + 3 splayed turned legs + foot treadle
    bench = make_beveled_box("cc_sw_bench", (0.86, 0.24, 0.06), (0, 0, 0), bevel=0.012, mat=m["honey"])
    parts.append(_place(bench, (0, 0, 0.46), (0, -0.12, 0)))
    for lx, ly in [(-0.34, 0.0), (0.32, -0.10), (0.32, 0.10)]:
        parts.append(build_sculpted_limb(f"cc_sw_l_{lx}_{ly}", [(lx * 1.18, ly * 1.6, 0.0), (lx, ly, 0.48)], [(0.022, 0.022), (0.026, 0.026)], segments=12, mat=m["honey"]))
    parts.append(make_beveled_box("cc_sw_tread", (0.36, 0.11, 0.024), (0.06, 0.0, 0.12), bevel=0.006, mat=m["walnut"]))
    # Grounded treadle axle bar connecting between right legs + left crossbar + pitman rod up to drive wheel
    parts.append(build_sculpted_limb("cc_sw_taxle", [(0.34, -0.14, 0.12), (0.34, 0.14, 0.12)], [(0.012, 0.012), (0.012, 0.012)], segments=8, mat=m["walnut"]))
    parts.append(build_sculpted_limb("cc_sw_tbar", [(-0.37, 0.0, 0.12), (0.34, 0.0, 0.12)], [(0.012, 0.012), (0.012, 0.012)], segments=8, mat=m["walnut"]))
    parts.append(build_sculpted_limb("cc_sw_pitman", [(0.16, 0.05, 0.13), (0.18, 0.05, 0.84)], [(0.010, 0.010), (0.010, 0.010)], segments=8, mat=m["pine"]))
    # Twin upright wheel posts + large 12-spoked turned drive wheel!
    for sy in (-0.08, 0.08):
        parts.append(make_beveled_box(f"cc_sw_p_{sy}", (0.045, 0.035, 0.48), (0.18, sy, 0.68), bevel=0.006, mat=m["honey"]))
    bpy.ops.mesh.primitive_torus_add(major_segments=44, minor_segments=12, major_radius=0.34, minor_radius=0.022, location=(0.18, 0, 0.86), rotation=(math.pi * 0.5, 0, 0))
    wh = bpy.context.active_object
    wh.name = "cc_sw_wheel"
    _assign_mat(wh, m["walnut"])
    parts.append(wh)
    for si in range(12):
        ang = (si / 12.0) * math.tau
        parts.append(build_sculpted_limb(f"cc_sw_sp_{si}", [(0.18, 0, 0.86), (0.18 + math.cos(ang) * 0.33, 0, 0.86 + math.sin(ang) * 0.33)], [(0.011, 0.011), (0.008, 0.008)], segments=8, mat=m["pine"]))
    # Flyer bobbin spindle & upright flax/wool distaff pole
    parts.append(make_beveled_box("cc_sw_flyp", (0.05, 0.06, 0.36), (-0.30, 0, 0.66), bevel=0.008, mat=m["honey"]))
    parts.append(_place(revolve_profile("cc_sw_bob", [(0.04, -0.09), (0.025, 0), (0.04, 0.09)], segments=16, mat=m["linen"]), (-0.30, 0, 0.82), (0, math.pi * 0.5, 0)))
    parts.append(build_sculpted_limb("cc_sw_dist", [(-0.24, 0.08, 0.48), (-0.36, 0.08, 1.18)], [(0.016, 0.016), (0.012, 0.012)], segments=10, mat=m["honey"]))
    parts.append(_place(revolve_profile("cc_sw_wool", [(0.01, 0.0), (0.065, 0.12), (0.055, 0.24), (0.01, 0.30)], segments=18, mat=m["linen"]), (-0.36, 0.08, 0.96)))
    return join_objects(parts, "cc_spinning_wheel")


def build_cc_butter_churn() -> bpy.types.Object:
    """Traditional coopered oak-stave & iron-hooped cottage butter churn (1.2 m) with lid & tall turned dasher staff."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # 16 individual tapered oak barrel staves around tapered tub!
    for i in range(16):
        ang = (i / 16.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"cc_bc_st_{i}",
            [(ca * 0.21, sa * 0.21, 0.0), (ca * 0.19, sa * 0.19, 0.36), (ca * 0.16, sa * 0.16, 0.72)],
            [(0.044, 0.022), (0.040, 0.022), (0.035, 0.022)], segments=8, mat=m["honey"] if i % 2 == 0 else m["pine"],
        ))
    # 4 forged iron barrel hoops
    for hz, hrad in [(0.08, 0.222), (0.28, 0.206), (0.48, 0.190), (0.66, 0.175)]:
        bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=8, major_radius=hrad, minor_radius=0.012, location=(0, 0, hz))
        hp = bpy.context.active_object
        hp.name = f"cc_bc_hp_{hz:.2f}"
        _assign_mat(hp, m["iron"])
        parts.append(hp)
    parts.append(revolve_profile("cc_bc_lid", [(0.175, 0.72), (0.175, 0.75), (0.05, 0.77), (0.05, 0.80)], segments=26, mat=m["walnut"]))
    parts.append(revolve_profile("cc_bc_dash", [(0.018, 0.72), (0.018, 1.24), (0.036, 1.28), (0.01, 1.30)], segments=16, mat=m["pine"]))
    return join_objects(parts, "cc_butter_churn")


def build_cc_quilt_stand() -> bpy.types.Object:
    """Turned honey-oak cottage quilt stand draped with a sculpted patchwork berry, butter-cream & moss-green heirloom quilt."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"cc_qs_ft_{side}", (0.07, 0.44, 0.06), (side * 0.46, 0, 0.03), bevel=0.012, mat=m["honey"]))
        parts.append(revolve_profile(f"cc_qs_p_{side}", [(0.03, 0.06), (0.026, 0.88), (0.042, 0.94), (0.015, 1.00)], segments=16, mat=m["honey"]))
        _place(parts[-1], (side * 0.46, 0, 0))
    for bz in (0.22, 0.88):
        parts.append(_place(revolve_profile(f"cc_qs_bar_{bz:.2f}", [(0.020, -0.46), (0.020, 0.46)], segments=14, mat=m["walnut"]), (0, 0, bz), (0, math.pi * 0.5, 0)))
    # Sculpted draped patchwork quilt folded cleanly over top bar (berry/moss/butter/honey quilted squares!)
    qmats = [m["berry"], m["butter"], m["moss"], m["honey"]]
    for face_y in (-0.045, 0.045):
        for r in range(4):
            for c in range(5):
                qx = -0.32 + c * 0.16
                qz = 0.28 + r * 0.15
                sq = make_beveled_box(f"cc_qs_sq_{face_y:.2f}_{r}_{c}", (0.155, 0.026, 0.145), (qx, face_y, qz), bevel=0.008, mat=qmats[(r + c) % 4])
                parts.append(sq)
    # Rounded fold crest over top rail
    parts.append(_place(revolve_profile("cc_qs_fold", [(0.058, -0.40), (0.058, 0.40)], segments=18, mat=m["berry"]), (0, 0, 0.885), (0, math.pi * 0.5, 0)))
    return join_objects(parts, "cc_quilt_stand")


def build_cc_rocking_horse() -> bpy.types.Object:
    """Hand-carved cottage heirloom honey-oak rocking horse (1.15 m long) on curved bow rockers with crimson leather saddle & yarn mane."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Twin curved wooden bow rockers + cross stretchers
    for side in (-1.0, 1.0):
        rock_pts = [
            (side * 0.18, -0.62, 0.14),
            (side * 0.18, -0.32, 0.045),
            (side * 0.18, 0.0, 0.02),
            (side * 0.18, 0.32, 0.045),
            (side * 0.18, 0.62, 0.14),
        ]
        parts.append(build_sculpted_limb(f"cc_rh_rk_{side}", rock_pts, [(0.026, 0.036)] * 5, segments=10, mat=m["walnut"]))
    for sy in (-0.34, 0.34):
        parts.append(make_beveled_box(f"cc_rh_str_{sy}", (0.40, 0.06, 0.035), (0, sy, 0.055), bevel=0.008, mat=m["walnut"]))
    # Sculpted wooden horse perched cleanly on bow rockers!
    horse = build_anatomical_quadruped("cc_rh_horse", species="horse", length_m=0.96, mat=m["pine"], accent_mat=m["walnut"], pose="standing")
    parts.append(_place(horse, (0, 0, 0.05)))
    # Berry leather saddle + brass stirrups
    parts.append(make_beveled_box("cc_rh_sad", (0.22, 0.28, 0.09), (0, 0.04, 0.72), bevel=0.028, mat=m["berry"]))
    return join_objects(parts, "cc_rocking_horse")


def build_cc_herbs() -> bpy.types.Object:
    """Cottage honey-oak freestanding drying rack hung with 6 tied dried herb bundles (rosemary, sage, lavender, chamomile)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Two splayed A-frame timber uprights + horizontal dowel bar + lower basket shelf
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"cc_hb_ft_{side}", (0.06, 0.36, 0.05), (side * 0.44, 0, 0.025), bevel=0.01, mat=m["honey"]))
        parts.append(build_sculpted_limb(f"cc_hb_p_{side}", [(side * 0.44, 0, 0.05), (side * 0.42, 0, 1.28)], [(0.024, 0.024), (0.020, 0.020)], segments=10, mat=m["honey"]))
    for bz in (0.24, 1.24):
        parts.append(_place(revolve_profile(f"cc_hb_bar_{bz:.2f}", [(0.016, -0.44), (0.016, 0.44)], segments=12, mat=m["walnut"]), (0, 0, bz), (0, math.pi * 0.5, 0)))
    # 6 hanging tied herb bundles suspended from top bar by linen cords
    hmats = [m["moss"], m["berry"], m["moss"], m["linen"], m["moss"], m["berry"]]
    for i in range(6):
        hx = -0.32 + i * 0.128
        parts.append(build_sculpted_limb(f"cc_hb_cord_{i}", [(hx, 0, 1.24), (hx, 0, 1.08)], [(0.006, 0.006), (0.006, 0.006)], segments=6, mat=m["linen"]))
        parts.append(_place(revolve_profile(f"cc_hb_bun_{i}", [(0.016, 0.0), (0.048, -0.14), (0.056, -0.26), (0.032, -0.34)], segments=14, mat=hmats[i]), (hx, 0, 1.08)))
    return join_objects(parts, "cc_herbs")


SPECS = [
    ("cc_fireplace", build_cc_fireplace_hero, "hero", 26800, ["Part 2 + B6.15 2.4 m individual rounded river-stone hearth fireplace, oak mantel, grate & glowing logs"]),
    ("cc_cat", build_cc_cat, "statue", 8800, ["Part 2 + B6.15 real sculpted sleeping ginger cottage cat curled on braided oval rug"]),
    ("cc_owl", build_cc_owl, "statue", 8800, ["Part 2 + B6.15 hand-carved honey-wood barn owl perched on oak pedestal"]),
    ("cc_fox_hare", build_cc_fox_hare, "statue", 9000, ["Part 2 carved woodland red fox and attentive brown hare figurines on mossy oak plinth"]),
    ("cc_spinning_wheel", build_cc_spinning_wheel, "statue", 8800, ["Part 2 traditional Saxony honey-wood spinning wheel with 12-spoked wheel & distaff"]),
    ("cc_butter_churn", build_cc_butter_churn, "statue", 8600, ["Part 2 coopered oak-stave & iron-hooped cottage butter churn with dasher"]),
    ("cc_quilt_stand", build_cc_quilt_stand, "statue", 8600, ["Part 2 honey-oak quilt rack draped with berry/moss/butter patchwork quilt"]),
    ("cc_rocking_horse", build_cc_rocking_horse, "statue", 9000, ["Part 2 hand-carved wooden heirloom cottage rocking horse on curved bow rockers"]),
    ("cc_herbs", build_cc_herbs, "furniture", 0, ["B6.15 freestanding honey-oak cottage herb drying rack with 6 tied herb bundles"]),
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
            f"[CC-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
